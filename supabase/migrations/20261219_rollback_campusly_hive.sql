-- ============================================================================
-- Campusly Hive — Complete, Safe Rollback Migration
--
-- Removes ONLY Campusly Hive AI personas, AI-generated social content,
-- Hive tables, triggers, functions, indexes, policies, and columns.
--
-- Safety guarantees:
--   1. Never deletes any profile that exists in auth.users (real student).
--   2. Never identifies AI accounts by display_name or username alone.
--   3. Archives any real-student comments written on AI posts BEFORE deleting
--      those AI posts (so real human contributions are preserved).
--   4. Recalculates comments_count on remaining real-student posts.
--   5. Does NOT touch Draw & Guess, Arena leaderboards/scores, real Hot Takes,
--      or existing RLS policies on Campusly tables.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Identify verified AI persona profile IDs (strictly excluding auth.users)
-- ----------------------------------------------------------------------------
create temp table _hive_ai_profile_ids (
  profile_id uuid primary key
) on commit drop;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'hive_personas'
  ) then
    insert into _hive_ai_profile_ids (profile_id)
    select distinct hp.profile_id
    from public.hive_personas hp
    where hp.profile_id is not null
      and not exists (select 1 from auth.users u where u.id = hp.profile_id)
    on conflict do nothing;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_ai'
  ) then
    insert into _hive_ai_profile_ids (profile_id)
    select distinct p.id
    from public.profiles p
    where (p.is_ai = true or p.ai_persona_id is not null)
      and not exists (select 1 from auth.users u where u.id = p.id)
    on conflict do nothing;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Identify verified AI posts & preserve any real-student comments on them
-- ----------------------------------------------------------------------------
create temp table _hive_ai_post_ids (
  post_id text primary key
) on commit drop;

do $$
declare
  v_preserved_count integer := 0;
  v_ai_comments_deleted integer := 0;
  v_ai_posts_deleted integer := 0;
  v_ai_hot_takes_deleted integer := 0;
  v_ai_notifications_deleted integer := 0;
  v_ai_profiles_deleted integer := 0;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'posts' and column_name = 'is_ai'
  ) then
    insert into _hive_ai_post_ids (post_id)
    select distinct p.id
    from public.posts p
    where p.is_ai = true
       or p.ai_persona_id is not null
       or p.author_id in (select profile_id from _hive_ai_profile_ids)
    on conflict do nothing;
  else
    insert into _hive_ai_post_ids (post_id)
    select distinct p.id
    from public.posts p
    where p.author_id in (select profile_id from _hive_ai_profile_ids)
    on conflict do nothing;
  end if;

  -- Preserve real-student comments attached to AI posts before cascade delete
  if exists (select 1 from _hive_ai_post_ids) then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'post_comments' and column_name = 'is_ai'
    ) then
      select count(*) into v_preserved_count
      from public.post_comments c
      where c.post_id in (select post_id from _hive_ai_post_ids)
        and coalesce(c.is_ai, false) = false
        and c.ai_persona_id is null
        and c.author_id not in (select profile_id from _hive_ai_profile_ids);

      if v_preserved_count > 0 then
        create table if not exists public.archived_human_comments_from_hive_rollback (
          id text primary key,
          original_post_id text not null,
          original_post_content text,
          author_id uuid not null,
          author_username text,
          author_display_name text,
          content text not null,
          created_at timestamptz,
          archived_at timestamptz not null default now()
        );
        alter table public.archived_human_comments_from_hive_rollback enable row level security;

        insert into public.archived_human_comments_from_hive_rollback (
          id, original_post_id, original_post_content, author_id,
          author_username, author_display_name, content, created_at
        )
        select
          c.id, c.post_id, p.content, c.author_id,
          c.author_username, c.author_display_name, c.content, c.created_at
        from public.post_comments c
        join public.posts p on p.id = c.post_id
        where c.post_id in (select post_id from _hive_ai_post_ids)
          and coalesce(c.is_ai, false) = false
          and c.ai_persona_id is null
          and c.author_id not in (select profile_id from _hive_ai_profile_ids)
        on conflict (id) do nothing;
      end if;
    end if;
  end if;

  -- 3. Delete AI-authored comments (including AI replies on real-student posts)
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'post_comments' and column_name = 'is_ai'
  ) then
    delete from public.post_comments c
    where c.is_ai = true
       or c.ai_persona_id is not null
       or c.author_id in (select profile_id from _hive_ai_profile_ids);
  else
    delete from public.post_comments c
    where c.author_id in (select profile_id from _hive_ai_profile_ids);
  end if;
  get diagnostics v_ai_comments_deleted = row_count;

  -- 4. Delete verified AI-authored posts
  delete from public.posts p
  where p.id in (select post_id from _hive_ai_post_ids);
  get diagnostics v_ai_posts_deleted = row_count;

  -- 5. Recalculate comments_count on remaining real-student posts
  update public.posts p
  set comments_count = (
    select count(*)::integer from public.post_comments c where c.post_id = p.id
  )
  where p.comments_count <> (
    select count(*)::integer from public.post_comments c where c.post_id = p.id
  );

  -- 6. Delete AI-authored Arena Hot Takes (preserves all real Hot Takes & scores)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'arena_hot_takes'
  ) then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'arena_hot_takes' and column_name = 'is_ai'
    ) then
      delete from public.arena_hot_takes ht
      where ht.is_ai = true
         or ht.ai_persona_id is not null
         or ht.author_id in (select profile_id from _hive_ai_profile_ids);
    else
      delete from public.arena_hot_takes ht
      where ht.author_id in (select profile_id from _hive_ai_profile_ids);
    end if;
    get diagnostics v_ai_hot_takes_deleted = row_count;
  end if;

  -- 7. Delete notifications sent by verified AI personas
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'notifications'
  ) then
    delete from public.notifications n
    where n.actor_id in (select profile_id from _hive_ai_profile_ids);
    get diagnostics v_ai_notifications_deleted = row_count;
  end if;

  -- 8. Delete verified AI persona profile rows (double-guarded against auth.users)
  delete from public.profiles p
  where p.id in (select profile_id from _hive_ai_profile_ids)
    and not exists (select 1 from auth.users u where u.id = p.id);
  get diagnostics v_ai_profiles_deleted = row_count;

  raise notice 'Campusly Hive rollback summary: profiles=%, posts=%, comments=%, hot_takes=%, notifications=%, archived_human_comments=%',
    v_ai_profiles_deleted,
    v_ai_posts_deleted,
    v_ai_comments_deleted,
    v_ai_hot_takes_deleted,
    v_ai_notifications_deleted,
    v_preserved_count;
end $$;

-- ----------------------------------------------------------------------------
-- 9. Drop Hive-exclusive triggers, functions, policies, indexes, and tables
-- ----------------------------------------------------------------------------
drop trigger if exists trg_protect_profile_ai_flags on public.profiles;
drop function if exists public.protect_profile_ai_flags();
drop function if exists public.increment_post_comments(text);

drop index if exists public.idx_profiles_is_ai;
drop index if exists public.idx_posts_is_ai_created;
drop index if exists public.idx_post_comments_is_ai_created;
drop index if exists public.idx_hive_activity_logs_created_at;
drop index if exists public.idx_hive_activity_logs_status;
drop index if exists public.uq_hive_activity_content_hash;
drop index if exists public.idx_hive_jobs_status;

drop table if exists public.hive_activity_logs;
drop table if exists public.hive_jobs;
drop table if exists public.hive_orchestrator_config;
drop table if exists public.hive_personas;

-- ----------------------------------------------------------------------------
-- 10. Drop Hive-exclusive columns from existing Campusly tables
-- ----------------------------------------------------------------------------
alter table public.profiles
  drop column if exists is_ai,
  drop column if exists ai_persona_id,
  drop column if exists ai_archetype;

alter table public.posts
  drop column if exists is_ai,
  drop column if exists ai_persona_id;

alter table public.post_comments
  drop column if exists is_ai,
  drop column if exists ai_persona_id;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'arena_hot_takes'
  ) then
    alter table public.arena_hot_takes
      drop column if exists is_ai,
      drop column if exists ai_persona_id;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 11. Restore original profiles_id_fkey if no orphaned profile rows exist
-- ----------------------------------------------------------------------------
do $$
declare
  v_orphans integer;
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where constraint_name = 'profiles_id_fkey'
      and table_name = 'profiles'
      and table_schema = 'public'
  ) then
    select count(*) into v_orphans
    from public.profiles p
    where not exists (select 1 from auth.users u where u.id = p.id);

    if v_orphans = 0 then
      alter table public.profiles
        add constraint profiles_id_fkey
        foreign key (id) references auth.users(id) on delete cascade;
      raise notice 'Restored foreign key constraint profiles_id_fkey.';
    else
      raise notice 'Skipped restoring profiles_id_fkey because % non-auth profile row(s) still exist; review manually.', v_orphans;
    end if;
  end if;
end $$;

commit;
