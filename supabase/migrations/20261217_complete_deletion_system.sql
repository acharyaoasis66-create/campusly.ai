-- ============================================================================
-- Campusly — Complete Content Deletion & Supabase Storage Cleanup Migration
--
-- Non-destructive, idempotent migration ensuring that deleting user-generated
-- content permanently removes database records, dependent records, notifications,
-- mentions, reports, and reliably deletes unreferenced Supabase Storage objects
-- from the `campusly-media` bucket via atomic triggers, RPCs, and a retryable
-- deletion queue.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Retryable Storage Deletion Queue Table & RLS
-- ----------------------------------------------------------------------------

create table if not exists public.storage_deletion_queue (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null default 'campusly-media',
  object_path text not null,
  -- Intentionally no FK to profiles(id) so queued paths survive account deletion
  owner_id uuid,
  source_table text not null default '',
  source_id text not null default '',
  status text not null default 'pending' check (
    status in ('pending', 'processing', 'deleted', 'skipped_referenced', 'failed')
  ),
  attempts integer not null default 0,
  max_attempts integer not null default 8,
  next_retry_at timestamptz not null default now(),
  last_error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (bucket_id, object_path)
);

create index if not exists idx_storage_deletion_queue_due
  on public.storage_deletion_queue (status, next_retry_at)
  where status in ('pending', 'failed');

create index if not exists idx_storage_deletion_queue_owner
  on public.storage_deletion_queue (owner_id, status);

alter table public.storage_deletion_queue enable row level security;

drop policy if exists "storage_deletion_queue_select_admin" on public.storage_deletion_queue;
create policy "storage_deletion_queue_select_admin" on public.storage_deletion_queue
  for select to authenticated
  using (public.is_quest_admin());

grant select on public.storage_deletion_queue to authenticated;
grant all on public.storage_deletion_queue to service_role;

-- Optional per-user message hiding column (delete-for-me support without
-- deleting attachments still needed by other conversation participants)
alter table public.direct_messages
  add column if not exists deleted_for_user_ids uuid[] not null default '{}';

drop policy if exists "direct_messages_select_participant" on public.direct_messages;
create policy "direct_messages_select_participant" on public.direct_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() = any(c.participant_ids)
    )
    and not (auth.uid() = any(coalesce(deleted_for_user_ids, '{}')))
  );

-- ----------------------------------------------------------------------------
-- 2. Storage Path Canonicalization, Reference Counting & Queue Helpers
-- ----------------------------------------------------------------------------

-- Extracts a safe canonical object path inside `campusly-media` from any
-- Supabase Storage URL (public/sign/authenticated) or relative storage path.
-- Returns NULL for empty strings, external URLs (e.g. Unstop/Unsplash),
-- or malformed/traversal paths.
create or replace function public.extract_campusly_media_path(p_url text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text;
  v_marker text;
  v_idx integer;
  v_path text;
begin
  if p_url is null then
    return null;
  end if;

  v_clean := trim(p_url);
  if v_clean = '' then
    return null;
  end if;

  -- Strip query string and URL hash
  v_clean := split_part(v_clean, '?', 1);
  v_clean := split_part(v_clean, '#', 1);

  -- Match Supabase Storage URL path markers for the campusly-media bucket
  if v_clean ~* '^https?://' then
    v_path := null;
    foreach v_marker in array array[
      '/storage/v1/object/public/campusly-media/',
      '/storage/v1/object/sign/campusly-media/',
      '/storage/v1/object/authenticated/campusly-media/',
      '/storage/v1/object/campusly-media/'
    ] loop
      v_idx := position(lower(v_marker) in lower(v_clean));
      if v_idx > 0 then
        v_path := substr(v_clean, v_idx + char_length(v_marker));
        exit;
      end if;
    end loop;

    if v_path is null then
      -- External URL (not stored in Supabase Storage campusly-media bucket)
      return null;
    end if;
  else
    v_path := v_clean;
    if left(v_path, 15) = 'campusly-media/' then
      v_path := substr(v_path, 16);
    end if;
  end if;

  -- Normalize common URL escapes and trim leading slashes
  v_path := replace(v_path, '%2F', '/');
  v_path := replace(v_path, '%2f', '/');
  v_path := replace(v_path, '%20', ' ');
  v_path := regexp_replace(v_path, '^/+', '');

  -- Reject traversal, backslashes, control chars, or invalid empty/short segments
  if v_path = ''
    or position('..' in v_path) > 0
    or position('\' in v_path) > 0
    or v_path ~ '[\x00-\x1F\x7F]'
    or position('/' in v_path) = 0
  then
    return null;
  end if;

  return v_path;
end;
$$;

-- Checks whether any active database record across Campusly still references
-- the given storage object path inside `campusly-media`.
create or replace function public.is_storage_object_referenced(
  p_bucket_id text,
  p_object_path text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_norm text;
  v_ref boolean := false;
begin
  if coalesce(p_bucket_id, '') <> 'campusly-media' then
    return false;
  end if;

  v_norm := public.extract_campusly_media_path(p_object_path);
  if v_norm is null then
    return false;
  end if;

  -- 1. User profiles (avatar_url, cover_url)
  select exists (
    select 1 from public.profiles
    where (avatar_url <> '' and public.extract_campusly_media_path(avatar_url) = v_norm)
       or (cover_url <> '' and public.extract_campusly_media_path(cover_url) = v_norm)
  ) into v_ref;
  if v_ref then return true; end if;

  -- 2. Communities (cover_url)
  select exists (
    select 1 from public.communities
    where cover_url <> '' and public.extract_campusly_media_path(cover_url) = v_norm
  ) into v_ref;
  if v_ref then return true; end if;

  -- 3. Posts (image_urls array)
  select exists (
    select 1 from public.posts p
    where coalesce(array_length(p.image_urls, 1), 0) > 0
      and exists (
        select 1 from unnest(p.image_urls) u
        where public.extract_campusly_media_path(u) = v_norm
      )
  ) into v_ref;
  if v_ref then return true; end if;

  -- 4. Active / surviving Stories (media_url)
  select exists (
    select 1 from public.stories
    where media_url <> '' and public.extract_campusly_media_path(media_url) = v_norm
  ) into v_ref;
  if v_ref then return true; end if;

  -- 5. Active Direct Messages (non-deleted messages only)
  select exists (
    select 1 from public.direct_messages
    where coalesce(is_deleted, false) = false
      and (
        (image_url <> '' and public.extract_campusly_media_path(image_url) = v_norm)
        or (file_url <> '' and public.extract_campusly_media_path(file_url) = v_norm)
      )
  ) into v_ref;
  if v_ref then return true; end if;

  -- 6. Conversations (group avatars)
  select exists (
    select 1 from public.conversations
    where (coalesce(group_avatar_url, '') <> '' and public.extract_campusly_media_path(group_avatar_url) = v_norm)
       or (
         coalesce(participant_profiles -> '__group_meta' ->> 'avatarUrl', '') <> ''
         and public.extract_campusly_media_path(participant_profiles -> '__group_meta' ->> 'avatarUrl') = v_norm
       )
  ) into v_ref;
  if v_ref then return true; end if;

  -- 7. Quest Submissions (media_url, file_url)
  select exists (
    select 1 from public.quest_submissions
    where (media_url <> '' and public.extract_campusly_media_path(media_url) = v_norm)
       or (file_url <> '' and public.extract_campusly_media_path(file_url) = v_norm)
  ) into v_ref;
  if v_ref then return true; end if;

  return false;
end;
$$;

-- Enqueues a single storage URL or path for guaranteed asynchronous/immediate removal
create or replace function public.enqueue_storage_deletion(
  p_url_or_path text,
  p_owner_id uuid default null,
  p_source_table text default '',
  p_source_id text default ''
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_path text;
begin
  v_path := public.extract_campusly_media_path(p_url_or_path);
  if v_path is null then
    return null;
  end if;

  insert into public.storage_deletion_queue (
    bucket_id,
    object_path,
    owner_id,
    source_table,
    source_id,
    status,
    attempts,
    next_retry_at,
    last_error,
    updated_at,
    deleted_at
  )
  values (
    'campusly-media',
    v_path,
    p_owner_id,
    left(coalesce(p_source_table, ''), 80),
    left(coalesce(p_source_id, ''), 200),
    'pending',
    0,
    now(),
    '',
    now(),
    null
  )
  on conflict (bucket_id, object_path) do update
    set owner_id = coalesce(excluded.owner_id, public.storage_deletion_queue.owner_id),
        source_table = case
          when excluded.source_table <> '' then excluded.source_table
          else public.storage_deletion_queue.source_table
        end,
        source_id = case
          when excluded.source_id <> '' then excluded.source_id
          else public.storage_deletion_queue.source_id
        end,
        status = 'pending',
        attempts = 0,
        next_retry_at = now(),
        last_error = '',
        deleted_at = null,
        updated_at = now();

  return v_path;
end;
$$;

-- Helper that cleans `public.content_mentions` safely regardless of whether
-- column names are `(content_type, content_id)` or `(source_type, source_id)`.
create or replace function public.cleanup_content_mentions_safe(
  p_types text[],
  p_ids text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_content_cols boolean := false;
  v_has_source_cols boolean := false;
begin
  if to_regclass('public.content_mentions') is null then
    return;
  end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then
    return;
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'content_mentions' and column_name = 'content_id'
  ) into v_has_content_cols;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'content_mentions' and column_name = 'source_id'
  ) into v_has_source_cols;

  if v_has_content_cols then
    execute 'delete from public.content_mentions where content_type = any($1) and content_id = any($2)'
      using p_types, p_ids;
  elsif v_has_source_cols then
    execute 'delete from public.content_mentions where source_type = any($1) and source_id = any($2)'
      using p_types, p_ids;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Automatic Triggers Enqueueing Deleted & Replaced Storage Media
-- ----------------------------------------------------------------------------

-- Posts trigger (delete or updated image_urls)
create or replace function public.trg_posts_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
begin
  if tg_op = 'DELETE' then
    if coalesce(array_length(old.image_urls, 1), 0) > 0 then
      foreach v_url in array old.image_urls loop
        perform public.enqueue_storage_deletion(v_url, old.author_id, 'posts', old.id);
      end loop;
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if old.image_urls is distinct from new.image_urls and coalesce(array_length(old.image_urls, 1), 0) > 0 then
      foreach v_url in array old.image_urls loop
        if not (v_url = any(coalesce(new.image_urls, '{}'))) then
          perform public.enqueue_storage_deletion(v_url, old.author_id, 'posts', old.id);
        end if;
      end loop;
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_posts_storage_cleanup on public.posts;
create trigger trg_posts_storage_cleanup
  after delete or update of image_urls on public.posts
  for each row execute function public.trg_posts_storage_cleanup();

-- Stories trigger (delete -> includes manual delete, cascade delete, and TTL expiration)
create or replace function public.trg_stories_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.media_url <> '' then
    perform public.enqueue_storage_deletion(old.media_url, old.author_id, 'stories', old.id);
  end if;
  return old;
end;
$$;

drop trigger if exists trg_stories_storage_cleanup on public.stories;
create trigger trg_stories_storage_cleanup
  after delete on public.stories
  for each row execute function public.trg_stories_storage_cleanup();

-- Direct Messages trigger (delete row OR unsend/replace attachments)
create or replace function public.trg_direct_messages_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(old.image_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.image_url, old.sender_id, 'direct_messages', old.id);
    end if;
    if coalesce(old.file_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.file_url, old.sender_id, 'direct_messages', old.id);
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if coalesce(old.image_url, '') <> '' and (
      new.image_url is distinct from old.image_url
      or (coalesce(new.is_deleted, false) = true and coalesce(old.is_deleted, false) = false)
    ) then
      perform public.enqueue_storage_deletion(old.image_url, old.sender_id, 'direct_messages', old.id);
    end if;
    if coalesce(old.file_url, '') <> '' and (
      new.file_url is distinct from old.file_url
      or (coalesce(new.is_deleted, false) = true and coalesce(old.is_deleted, false) = false)
    ) then
      perform public.enqueue_storage_deletion(old.file_url, old.sender_id, 'direct_messages', old.id);
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_direct_messages_storage_cleanup on public.direct_messages;
create trigger trg_direct_messages_storage_cleanup
  after delete or update of image_url, file_url, is_deleted on public.direct_messages
  for each row execute function public.trg_direct_messages_storage_cleanup();

-- Communities trigger (delete or cover replacement)
create or replace function public.trg_communities_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(old.cover_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.cover_url, old.owner_id, 'communities', old.id);
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if coalesce(old.cover_url, '') <> '' and old.cover_url is distinct from new.cover_url then
      perform public.enqueue_storage_deletion(old.cover_url, old.owner_id, 'communities', old.id);
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_communities_storage_cleanup on public.communities;
create trigger trg_communities_storage_cleanup
  after delete or update of cover_url on public.communities
  for each row execute function public.trg_communities_storage_cleanup();

-- Profiles trigger (delete or avatar/cover replacement)
create or replace function public.trg_profiles_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(old.avatar_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.avatar_url, old.id, 'profiles', old.id::text);
    end if;
    if coalesce(old.cover_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.cover_url, old.id, 'profiles', old.id::text);
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if coalesce(old.avatar_url, '') <> '' and old.avatar_url is distinct from new.avatar_url then
      perform public.enqueue_storage_deletion(old.avatar_url, old.id, 'profiles', old.id::text);
    end if;
    if coalesce(old.cover_url, '') <> '' and old.cover_url is distinct from new.cover_url then
      perform public.enqueue_storage_deletion(old.cover_url, old.id, 'profiles', old.id::text);
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_profiles_storage_cleanup on public.profiles;
create trigger trg_profiles_storage_cleanup
  after delete or update of avatar_url, cover_url on public.profiles
  for each row execute function public.trg_profiles_storage_cleanup();

-- Conversations trigger (group chat deleted or group avatar replaced)
create or replace function public.trg_conversations_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_meta_avatar text;
  v_new_meta_avatar text;
  v_owner uuid;
begin
  v_old_meta_avatar := coalesce(old.participant_profiles -> '__group_meta' ->> 'avatarUrl', '');
  v_owner := old.created_by;

  if tg_op = 'DELETE' then
    if coalesce(old.group_avatar_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.group_avatar_url, v_owner, 'conversations', old.id);
    end if;
    if v_old_meta_avatar <> '' then
      perform public.enqueue_storage_deletion(v_old_meta_avatar, v_owner, 'conversations', old.id);
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    v_new_meta_avatar := coalesce(new.participant_profiles -> '__group_meta' ->> 'avatarUrl', '');
    if coalesce(old.group_avatar_url, '') <> '' and old.group_avatar_url is distinct from new.group_avatar_url then
      perform public.enqueue_storage_deletion(old.group_avatar_url, v_owner, 'conversations', old.id);
    end if;
    if v_old_meta_avatar <> '' and v_old_meta_avatar is distinct from v_new_meta_avatar then
      perform public.enqueue_storage_deletion(v_old_meta_avatar, v_owner, 'conversations', old.id);
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_conversations_storage_cleanup on public.conversations;
create trigger trg_conversations_storage_cleanup
  after delete or update of group_avatar_url, participant_profiles on public.conversations
  for each row execute function public.trg_conversations_storage_cleanup();

-- Quest Submissions trigger (delete or resubmission replacing proof media/file)
create or replace function public.trg_quest_submissions_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(old.media_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.media_url, old.user_id, 'quest_submissions', old.id);
    end if;
    if coalesce(old.file_url, '') <> '' then
      perform public.enqueue_storage_deletion(old.file_url, old.user_id, 'quest_submissions', old.id);
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if coalesce(old.media_url, '') <> '' and old.media_url is distinct from new.media_url then
      perform public.enqueue_storage_deletion(old.media_url, old.user_id, 'quest_submissions', old.id);
    end if;
    if coalesce(old.file_url, '') <> '' and old.file_url is distinct from new.file_url then
      perform public.enqueue_storage_deletion(old.file_url, old.user_id, 'quest_submissions', old.id);
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_quest_submissions_storage_cleanup on public.quest_submissions;
create trigger trg_quest_submissions_storage_cleanup
  after delete or update of media_url, file_url on public.quest_submissions
  for each row execute function public.trg_quest_submissions_storage_cleanup();

-- ----------------------------------------------------------------------------
-- 4. Atomic Deletion RPCs (Database + Dependent Records + Storage Queue)
-- ----------------------------------------------------------------------------

-- A. Permanently Delete Post (with all image_urls, reactions, poll_votes,
--    bookmarks, comments, comment_likes, notifications, mentions, reports)
create or replace function public.delete_post_permanently(p_post_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
  v_comment_ids text[] := '{}';
  v_paths text[] := '{}';
  v_url text;
  v_p text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_post
  from public.posts
  where id = p_post_id
  for update;

  if not found then
    return jsonb_build_object('deleted', false, 'queuedPaths', '[]'::jsonb);
  end if;

  if v_post.author_id <> v_uid and not public.is_quest_admin() then
    raise exception 'You do not have permission to delete this post.';
  end if;

  select coalesce(array_agg(id), '{}') into v_comment_ids
  from public.post_comments
  where post_id = p_post_id;

  -- Clean up post & comment notifications
  delete from public.notifications
  where target_type = 'post'
    and (target_id = p_post_id or target_id like p_post_id || '::%');

  -- Clean up post & comment @mentions
  perform public.cleanup_content_mentions_safe(array['post'], array[p_post_id]);
  if coalesce(array_length(v_comment_ids, 1), 0) > 0 then
    perform public.cleanup_content_mentions_safe(array['comment'], v_comment_ids);
  end if;

  -- Clean up open/historical reports pointing to deleted post or its comments
  delete from public.reports
  where (target_type = 'post' and target_id = p_post_id)
     or (target_type = 'comment' and target_id = any(v_comment_ids));

  -- Delete post (cascades post_reactions, poll_votes, bookmarks, post_comments -> comment_likes;
  -- trg_posts_storage_cleanup enqueues image_urls into storage_deletion_queue)
  delete from public.posts where id = p_post_id;

  if coalesce(array_length(v_post.image_urls, 1), 0) > 0 then
    foreach v_url in array v_post.image_urls loop
      v_p := public.extract_campusly_media_path(v_url);
      if v_p is not null then
        v_paths := array_append(v_paths, v_p);
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'deleted', true,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- B. Permanently Delete Comment & Recursive Child Replies
create or replace function public.delete_comment_permanently(p_comment_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_comment public.post_comments%rowtype;
  v_post_author_id uuid;
  v_deleted_ids text[] := '{}';
  v_notif_targets text[] := '{}';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_comment
  from public.post_comments
  where id = p_comment_id;

  if not found then
    return jsonb_build_object('deleted', false, 'deletedCount', 0, 'deletedIds', '[]'::jsonb);
  end if;

  select author_id into v_post_author_id
  from public.posts
  where id = v_comment.post_id;

  if v_comment.author_id <> v_uid
     and v_post_author_id is distinct from v_uid
     and not public.is_quest_admin() then
    raise exception 'You do not have permission to delete this comment.';
  end if;

  -- Gather the target comment and every nested descendant reply
  with recursive comment_tree as (
    select id
    from public.post_comments
    where id = p_comment_id
    union all
    select c.id
    from public.post_comments c
    inner join comment_tree ct on c.parent_id = ct.id
    where c.post_id = v_comment.post_id
  )
  select coalesce(array_agg(id), '{}') into v_deleted_ids
  from comment_tree;

  if coalesce(array_length(v_deleted_ids, 1), 0) = 0 then
    return jsonb_build_object('deleted', false, 'deletedCount', 0, 'deletedIds', '[]'::jsonb);
  end if;

  select coalesce(array_agg(v_comment.post_id || '::' || cid), '{}') into v_notif_targets
  from unnest(v_deleted_ids) cid;

  delete from public.notifications
  where target_type = 'post'
    and target_id = any(v_notif_targets);

  perform public.cleanup_content_mentions_safe(array['comment'], v_deleted_ids);

  delete from public.reports
  where target_type = 'comment'
    and target_id = any(v_deleted_ids);

  delete from public.post_comments
  where id = any(v_deleted_ids);

  return jsonb_build_object(
    'deleted', true,
    'deletedCount', array_length(v_deleted_ids, 1),
    'deletedIds', to_jsonb(v_deleted_ids)
  );
end;
$$;

-- C. Permanently Delete Story (DB + story_views + story_reactions + notifications + Storage)
create or replace function public.delete_story_permanently(p_story_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_story public.stories%rowtype;
  v_path text;
  v_paths text[] := '{}';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_story
  from public.stories
  where id = p_story_id
  for update;

  if not found then
    return jsonb_build_object('deleted', false, 'queuedPaths', '[]'::jsonb);
  end if;

  if v_story.author_id <> v_uid and not public.is_quest_admin() then
    raise exception 'You do not have permission to delete this story.';
  end if;

  delete from public.notifications
  where target_type = 'story' and target_id = p_story_id;

  delete from public.stories where id = p_story_id;

  v_path := public.extract_campusly_media_path(v_story.media_url);
  if v_path is not null then
    v_paths := array_append(v_paths, v_path);
  end if;

  return jsonb_build_object(
    'deleted', true,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- D. Delete Direct Message ('everyone' unsend with Storage removal OR 'for_me' hide)
create or replace function public.delete_direct_message_permanently(
  p_message_id text,
  p_mode text default 'everyone'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.direct_messages%rowtype;
  v_conv public.conversations%rowtype;
  v_mode text := case when lower(trim(coalesce(p_mode, 'everyone'))) = 'for_me' then 'for_me' else 'everyone' end;
  v_next_hidden uuid[];
  v_paths text[] := '{}';
  v_p text;
  v_latest record;
  v_next_preview text := '';
  v_next_sender uuid := null;
  v_next_at timestamptz := null;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_msg
  from public.direct_messages
  where id = p_message_id
  for update;

  if not found then
    return jsonb_build_object('deleted', false, 'mode', v_mode, 'queuedPaths', '[]'::jsonb);
  end if;

  select * into v_conv
  from public.conversations
  where id = v_msg.conversation_id;

  if not found or not (v_uid = any(v_conv.participant_ids)) then
    raise exception 'You are not a participant of this conversation.';
  end if;

  if v_mode = 'for_me' then
    v_next_hidden := array(
      select distinct u from unnest(coalesce(v_msg.deleted_for_user_ids, '{}') || array[v_uid]) u
    );

    -- If every active participant has deleted this message for themselves,
    -- permanently purge the message row and free any unreferenced attachments.
    if v_next_hidden @> v_conv.participant_ids then
      delete from public.direct_messages where id = p_message_id;

      v_p := public.extract_campusly_media_path(v_msg.image_url);
      if v_p is not null then v_paths := array_append(v_paths, v_p); end if;
      v_p := public.extract_campusly_media_path(v_msg.file_url);
      if v_p is not null then v_paths := array_append(v_paths, v_p); end if;

      return jsonb_build_object(
        'deleted', true,
        'mode', 'purged',
        'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
      );
    end if;

    update public.direct_messages
    set deleted_for_user_ids = v_next_hidden,
        updated_at = now()
    where id = p_message_id;

    return jsonb_build_object('deleted', true, 'mode', 'for_me', 'queuedPaths', '[]'::jsonb);
  end if;

  -- 'everyone' (Unsend)
  if v_msg.sender_id <> v_uid then
    raise exception 'Only the sender can unsend a message for everyone.';
  end if;

  v_p := public.extract_campusly_media_path(v_msg.image_url);
  if v_p is not null then v_paths := array_append(v_paths, v_p); end if;
  v_p := public.extract_campusly_media_path(v_msg.file_url);
  if v_p is not null then v_paths := array_append(v_paths, v_p); end if;

  perform public.cleanup_content_mentions_safe(array['message'], array[p_message_id]);

  -- Update message row to tombstone (triggers trg_direct_messages_storage_cleanup)
  update public.direct_messages
  set text = '',
      image_url = '',
      file_url = '',
      file_name = '',
      file_size = 0,
      file_type = '',
      reply_to_id = null,
      reply_to_text = '',
      reply_to_sender_name = '',
      reactions = '{}'::jsonb,
      mentions = '[]'::jsonb,
      is_deleted = true,
      updated_at = now()
  where id = p_message_id;

  -- Refresh inbox preview safely so unsent text/file names do not leak in conversation list
  select id, sender_id, text, image_url, file_name, created_at
  into v_latest
  from public.direct_messages
  where conversation_id = v_msg.conversation_id
    and coalesce(is_deleted, false) = false
  order by created_at desc
  limit 1;

  if found then
    v_next_preview := case
      when trim(coalesce(v_latest.text, '')) <> '' then left(trim(v_latest.text), 120)
      when trim(coalesce(v_latest.image_url, '')) <> '' then 'Sent a photo'
      when trim(coalesce(v_latest.file_name, '')) <> '' then 'Sent file: ' || left(trim(v_latest.file_name), 60)
      else ''
    end;
    v_next_sender := v_latest.sender_id;
    v_next_at := v_latest.created_at;
  else
    v_next_preview := 'Message unsent';
    v_next_sender := v_msg.sender_id;
    v_next_at := v_conv.last_message_at;
  end if;

  update public.conversations
  set last_message_text = v_next_preview,
      last_message_sender_id = v_next_sender,
      last_message_at = v_next_at,
      updated_at = now()
  where id = v_msg.conversation_id;

  return jsonb_build_object(
    'deleted', true,
    'mode', 'everyone',
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- E. Leave Group Conversation (clean up all group attachments + invites when last participant leaves)
create or replace function public.leave_group_conversation(
  p_conversation_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_conv public.conversations%rowtype;
  v_next_ids uuid[];
  v_next_profiles jsonb;
  v_next_unread jsonb;
  v_paths text[] := '{}';
  v_p text;
  v_msg record;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id
  for update;

  if not found then
    raise exception 'Conversation not found';
  end if;

  if not (v_uid = any(v_conv.participant_ids)) then
    raise exception 'Not a participant of this conversation';
  end if;

  if not (v_conv.is_group or v_conv.id like 'grp_%' or array_length(v_conv.participant_ids, 1) > 2) then
    raise exception 'Only group conversations can be left';
  end if;

  v_next_ids := array_remove(v_conv.participant_ids, v_uid);
  v_next_profiles := coalesce(v_conv.participant_profiles, '{}'::jsonb) - v_uid::text;
  v_next_unread := coalesce(v_conv.unread_counts, '{}'::jsonb) - v_uid::text;

  if coalesce(array_length(v_next_ids, 1), 0) = 0 then
    v_p := public.extract_campusly_media_path(v_conv.group_avatar_url);
    if v_p is not null then v_paths := array_append(v_paths, v_p); end if;

    v_p := public.extract_campusly_media_path(v_conv.participant_profiles -> '__group_meta' ->> 'avatarUrl');
    if v_p is not null and not (v_p = any(v_paths)) then
      v_paths := array_append(v_paths, v_p);
    end if;

    for v_msg in
      select image_url, file_url
      from public.direct_messages
      where conversation_id = p_conversation_id
    loop
      v_p := public.extract_campusly_media_path(v_msg.image_url);
      if v_p is not null and not (v_p = any(v_paths)) then
        v_paths := array_append(v_paths, v_p);
      end if;
      v_p := public.extract_campusly_media_path(v_msg.file_url);
      if v_p is not null and not (v_p = any(v_paths)) then
        v_paths := array_append(v_paths, v_p);
      end if;
    end loop;

    if to_regclass('public.group_invites') is not null then
      delete from public.group_invites
      where target_type = 'group_chat' and target_id = p_conversation_id;
    end if;

    delete from public.notifications
    where target_type = 'conversation' and target_id = p_conversation_id;

    -- Triggers enqueue group avatar + all cascaded direct_messages attachments
    delete from public.conversations where id = p_conversation_id;

    return jsonb_build_object(
      'left', true,
      'deleted', true,
      'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
    );
  end if;

  update public.conversations
  set
    participant_ids = v_next_ids,
    participant_profiles = v_next_profiles,
    unread_counts = v_next_unread,
    updated_at = now()
  where id = p_conversation_id;

  delete from public.conversation_user_prefs
  where conversation_id = p_conversation_id and user_id = v_uid;

  return jsonb_build_object('left', true, 'deleted', false, 'queuedPaths', '[]'::jsonb);
end;
$$;

-- F. Permanently Delete Community (DB + members + invites + reports + notifications + cover)
create or replace function public.delete_community_permanently(p_community_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_comm public.communities%rowtype;
  v_p text;
  v_paths text[] := '{}';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_comm
  from public.communities
  where id = p_community_id
  for update;

  if not found then
    return jsonb_build_object('deleted', false, 'queuedPaths', '[]'::jsonb);
  end if;

  if v_comm.owner_id <> v_uid and not public.is_quest_admin() then
    raise exception 'Only the community owner can delete this community.';
  end if;

  if to_regclass('public.group_invites') is not null then
    delete from public.group_invites
    where target_type = 'community' and target_id = p_community_id;
  end if;

  delete from public.reports
  where target_type = 'community' and target_id = p_community_id;

  delete from public.notifications
  where target_type = 'community' and target_id = p_community_id;

  delete from public.communities where id = p_community_id;

  v_p := public.extract_campusly_media_path(v_comm.cover_url);
  if v_p is not null then
    v_paths := array_append(v_paths, v_p);
  end if;

  return jsonb_build_object(
    'deleted', true,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- G. Permanently Delete Quest (Admin-only; cleans submission attachments & notifications)
create or replace function public.delete_quest_permanently(p_quest_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_sub record;
  v_paths text[] := '{}';
  v_p text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_quest_admin() then
    raise exception 'Admin privileges are required to delete quests.';
  end if;

  for v_sub in
    select media_url, file_url
    from public.quest_submissions
    where quest_id = p_quest_id
  loop
    v_p := public.extract_campusly_media_path(v_sub.media_url);
    if v_p is not null then v_paths := array_append(v_paths, v_p); end if;
    v_p := public.extract_campusly_media_path(v_sub.file_url);
    if v_p is not null then v_paths := array_append(v_paths, v_p); end if;
  end loop;

  delete from public.notifications
  where target_type = 'quest' and target_id = p_quest_id;

  delete from public.quests where id = p_quest_id;

  return jsonb_build_object(
    'deleted', true,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- H. Permanently Delete 24h Note (+ obsolete notifications)
create or replace function public.delete_campus_note_permanently(
  p_author_id uuid default auth.uid()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid := coalesce(p_author_id, auth.uid());
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_target <> v_uid and not public.is_quest_admin() then
    raise exception 'You can only delete your own note.';
  end if;

  delete from public.notifications
  where target_type = 'note' and target_id = 'note_' || v_target::text;

  delete from public.notes where author_id = v_target;

  return jsonb_build_object('deleted', true);
end;
$$;

-- I. Discard Pending / Unreferenced Uploaded Files Owned by Caller
create or replace function public.request_discarded_media_cleanup(p_urls text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_url text;
  v_path text;
  v_queued text[] := '{}';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if coalesce(array_length(p_urls, 1), 0) = 0 then
    return jsonb_build_object('queuedPaths', '[]'::jsonb);
  end if;

  foreach v_url in array p_urls[1:25] loop
    v_path := public.extract_campusly_media_path(v_url);
    if v_path is not null
       and left(v_path, char_length(v_uid::text) + 1) = (v_uid::text || '/')
       and not public.is_storage_object_referenced('campusly-media', v_path) then
      perform public.enqueue_storage_deletion(v_path, v_uid, 'discarded_upload', '');
      v_queued := array_append(v_queued, v_path);
    end if;
  end loop;

  return jsonb_build_object('queuedPaths', to_jsonb(coalesce(v_queued, '{}')));
end;
$$;

-- J. Delete Own Account + Queue All User Media & Storage Folder Objects
create or replace function public.prepare_and_delete_own_account()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_paths text[] := '{}';
  v_obj record;
  v_p text;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- Capture every Storage object stored under the user's own uid folder
  for v_obj in
    select name
    from storage.objects
    where bucket_id = 'campusly-media'
      and (storage.foldername(name))[1] = v_uid::text
  loop
    v_p := public.enqueue_storage_deletion(v_obj.name, v_uid, 'account_deletion', v_uid::text);
    if v_p is not null then
      v_paths := array_append(v_paths, v_p);
    end if;
  end loop;

  -- Clean user-authored mentions, invites, reports, and notifications
  delete from public.notifications
  where recipient_id = v_uid or actor_id = v_uid;

  if to_regclass('public.group_invites') is not null then
    delete from public.group_invites where created_by = v_uid;
  end if;

  delete from public.reports
  where reporter_id = v_uid
     or (target_type = 'user' and target_id = v_uid::text);

  -- Cascade delete through auth.users -> profiles -> all dependent tables;
  -- AFTER DELETE triggers also enqueue any referenced media paths
  delete from auth.users where id = v_uid;

  return jsonb_build_object(
    'deleted', true,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.prepare_and_delete_own_account();
end;
$$;

-- K. Updated Ephemeral Cleanup (enqueues expired story media & cleans story notifications)
create or replace function public.cleanup_expired_ephemeral_content()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_story record;
  v_story_ids text[] := '{}';
  v_paths text[] := '{}';
  v_p text;
  v_stories integer := 0;
  v_notes integer := 0;
begin
  for v_story in
    delete from public.stories
    where expires_at <= now()
    returning id, media_url
  loop
    v_stories := v_stories + 1;
    v_story_ids := array_append(v_story_ids, v_story.id);
    v_p := public.extract_campusly_media_path(v_story.media_url);
    if v_p is not null then
      v_paths := array_append(v_paths, v_p);
    end if;
  end loop;

  if coalesce(array_length(v_story_ids, 1), 0) > 0 then
    delete from public.notifications
    where target_type = 'story' and target_id = any(v_story_ids);
  end if;

  delete from public.notes where expires_at <= now();
  get diagnostics v_notes = row_count;

  return jsonb_build_object(
    'deletedStories', v_stories,
    'deletedNotes', v_notes,
    'queuedPaths', to_jsonb(coalesce(v_paths, '{}'))
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Service-Role Queue Worker RPCs for `storage-cleanup` Edge Function
-- ----------------------------------------------------------------------------

create or replace function public.claim_storage_deletion_batch(p_limit integer default 100)
returns table (
  id uuid,
  bucket_id text,
  object_path text,
  owner_id uuid,
  source_table text,
  source_id text,
  attempts integer,
  max_attempts integer
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with due as (
    select q.id
    from public.storage_deletion_queue q
    where q.status in ('pending', 'failed')
      and q.attempts < q.max_attempts
      and q.next_retry_at <= now()
    order by q.next_retry_at asc, q.created_at asc
    limit greatest(1, least(coalesce(p_limit, 100), 250))
    for update skip locked
  )
  update public.storage_deletion_queue q
  set status = 'processing',
      attempts = q.attempts + 1,
      updated_at = now()
  from due
  where q.id = due.id
  returning q.id, q.bucket_id, q.object_path, q.owner_id, q.source_table, q.source_id, q.attempts, q.max_attempts;
end;
$$;

create or replace function public.complete_storage_deletion_item(
  p_id uuid,
  p_status text,
  p_error text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
  v_max integer;
  v_backoff interval;
begin
  select attempts, max_attempts into v_attempts, v_max
  from public.storage_deletion_queue
  where id = p_id;

  if not found then
    return;
  end if;

  if p_status in ('deleted', 'skipped_referenced') then
    update public.storage_deletion_queue
    set status = p_status,
        last_error = left(coalesce(p_error, ''), 500),
        deleted_at = case when p_status = 'deleted' then now() else deleted_at end,
        updated_at = now()
    where id = p_id;
  else
    v_backoff := interval '5 minutes' * power(2, least(greatest(coalesce(v_attempts, 1) - 1, 0), 6));
    update public.storage_deletion_queue
    set status = case when coalesce(v_attempts, 1) >= coalesce(v_max, 8) then 'failed' else 'pending' end,
        last_error = left(coalesce(p_error, ''), 500),
        next_retry_at = now() + v_backoff,
        updated_at = now()
    where id = p_id;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Function Grants & Optional Scheduled Queue Sweep (pg_cron + pg_net)
-- ----------------------------------------------------------------------------

revoke all on function public.is_storage_object_referenced(text, text) from public, anon, authenticated;
revoke all on function public.enqueue_storage_deletion(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.cleanup_content_mentions_safe(text[], text[]) from public, anon, authenticated;
revoke all on function public.claim_storage_deletion_batch(integer) from public, anon, authenticated;
revoke all on function public.complete_storage_deletion_item(uuid, text, text) from public, anon, authenticated;
revoke all on function public.cleanup_expired_ephemeral_content() from public, anon, authenticated;

grant execute on function public.is_storage_object_referenced(text, text) to service_role;
grant execute on function public.enqueue_storage_deletion(text, uuid, text, text) to service_role;
grant execute on function public.claim_storage_deletion_batch(integer) to service_role;
grant execute on function public.complete_storage_deletion_item(uuid, text, text) to service_role;
grant execute on function public.cleanup_expired_ephemeral_content() to service_role;

grant execute on function public.extract_campusly_media_path(text) to authenticated, service_role;
grant execute on function public.delete_post_permanently(text) to authenticated;
grant execute on function public.delete_comment_permanently(text) to authenticated;
grant execute on function public.delete_story_permanently(text) to authenticated;
grant execute on function public.delete_direct_message_permanently(text, text) to authenticated;
grant execute on function public.leave_group_conversation(text) to authenticated;
grant execute on function public.delete_community_permanently(text) to authenticated;
grant execute on function public.delete_quest_permanently(text) to authenticated;
grant execute on function public.delete_campus_note_permanently(uuid) to authenticated;
grant execute on function public.request_discarded_media_cleanup(text[]) to authenticated;
grant execute on function public.prepare_and_delete_own_account() to authenticated;
grant execute on function public.delete_own_account() to authenticated;

-- Hourly scheduled cleanup of expired ephemeral content + retry queue processing
-- (reuses `campusly_project_url` Vault secret and `campusly_storage_cleanup_cron_secret`
-- matching Edge Function secret `STORAGE_CLEANUP_CRON_SECRET`)
create or replace function public.invoke_storage_cleanup_cron()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project_url text;
  v_cron_secret text;
begin
  perform public.cleanup_expired_ephemeral_content();

  if to_regnamespace('vault') is null or to_regnamespace('net') is null then
    return;
  end if;

  execute $q$
    select decrypted_secret from vault.decrypted_secrets
    where name = 'campusly_project_url' limit 1
  $q$ into v_project_url;

  execute $q$
    select decrypted_secret from vault.decrypted_secrets
    where name = 'campusly_storage_cleanup_cron_secret' limit 1
  $q$ into v_cron_secret;

  if coalesce(trim(v_project_url), '') = '' or coalesce(trim(v_cron_secret), '') = '' then
    return;
  end if;

  execute $q$
    select net.http_post(
      url := $1,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', $2
      ),
      body := jsonb_build_object('action', 'process_queue', 'cleanupExpired', true),
      timeout_milliseconds := 55000
    )
  $q$
  using rtrim(trim(v_project_url), '/') || '/functions/v1/storage-cleanup', trim(v_cron_secret);
end;
$$;

revoke all on function public.invoke_storage_cleanup_cron() from public, anon, authenticated;
grant execute on function public.invoke_storage_cleanup_cron() to service_role;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'campusly-storage-cleanup-hourly';

    perform cron.schedule(
      'campusly-storage-cleanup-hourly',
      '15 * * * *',
      'select public.invoke_storage_cleanup_cron();'
    );
  end if;
end $$;

notify pgrst, 'reload schema';
