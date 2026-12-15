-- ============================================================================
-- Campusly — Sync Profile Picture & Identity Everywhere
--
-- Backward-compatible, non-destructive migration.
-- Whenever a user updates their avatar_url, display_name, or username in
-- public.profiles, this trigger atomically propagates the update across all
-- denormalized tables (posts, post_comments, conversations, notifications,
-- community_members, stories, story_views, notes, quest_team_members,
-- quest_submissions, and call_sessions), and backfills existing rows.
-- ============================================================================

create or replace function public.sync_profile_identity_everywhere()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid_text text := new.id::text;
begin
  if new.avatar_url is not distinct from old.avatar_url
     and new.display_name is not distinct from old.display_name
     and new.username is not distinct from old.username then
    return new;
  end if;

  -- 1. Posts
  if to_regclass('public.posts') is not null then
    update public.posts
    set author_avatar_url = new.avatar_url,
        author_display_name = new.display_name,
        author_username = new.username
    where author_id = new.id;
  end if;

  -- 2. Post Comments
  if to_regclass('public.post_comments') is not null then
    update public.post_comments
    set author_avatar_url = new.avatar_url,
        author_display_name = new.display_name,
        author_username = new.username
    where author_id = new.id;
  end if;

  -- 3. Direct Message Conversations (participant_profiles JSONB map)
  if to_regclass('public.conversations') is not null then
    update public.conversations
    set participant_profiles = jsonb_set(
      coalesce(participant_profiles, '{}'::jsonb),
      array[v_uid_text],
      jsonb_build_object(
        'displayName', new.display_name,
        'username', new.username,
        'avatarUrl', new.avatar_url
      ),
      true
    )
    where new.id = any(participant_ids);
  end if;

  -- 4. Notifications
  if to_regclass('public.notifications') is not null then
    update public.notifications
    set actor_avatar_url = new.avatar_url,
        actor_name = new.display_name,
        actor_username = new.username
    where actor_id = new.id;
  end if;

  -- 5. Community Members
  if to_regclass('public.community_members') is not null then
    update public.community_members
    set avatar_url = new.avatar_url,
        display_name = new.display_name,
        username = new.username
    where user_id = new.id;
  end if;

  -- 6. Stories
  if to_regclass('public.stories') is not null then
    update public.stories
    set author_avatar_url = new.avatar_url,
        author_display_name = new.display_name,
        author_username = new.username
    where author_id = new.id;
  end if;

  -- 7. Story Views
  if to_regclass('public.story_views') is not null then
    update public.story_views
    set viewer_avatar_url = new.avatar_url,
        viewer_name = new.display_name,
        viewer_username = new.username
    where viewer_id = new.id;
  end if;

  -- 8. Notes
  if to_regclass('public.notes') is not null then
    update public.notes
    set author_avatar_url = new.avatar_url,
        author_display_name = new.display_name,
        author_username = new.username
    where author_id = new.id;
  end if;

  -- 9. Quest Team Members
  if to_regclass('public.quest_team_members') is not null then
    update public.quest_team_members
    set avatar_url = new.avatar_url,
        display_name = new.display_name,
        username = new.username
    where user_id = new.id;
  end if;

  -- 10. Quest Submissions
  if to_regclass('public.quest_submissions') is not null then
    update public.quest_submissions
    set author_avatar_url = new.avatar_url,
        author_display_name = new.display_name,
        author_username = new.username
    where user_id = new.id;
  end if;

  -- 11. Audio Call Sessions
  if to_regclass('public.call_sessions') is not null then
    update public.call_sessions
    set caller_avatar_url = new.avatar_url,
        caller_name = new.display_name
    where caller_id = new.id;

    update public.call_sessions
    set callee_avatar_url = new.avatar_url,
        callee_name = new.display_name
    where callee_id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_profile_identity_everywhere on public.profiles;
create trigger trg_sync_profile_identity_everywhere
  after update of avatar_url, display_name, username on public.profiles
  for each row execute function public.sync_profile_identity_everywhere();

-- ============================================================================
-- One-time Backfill: bring all existing denormalized avatars & names up to date
-- ============================================================================
do $$
begin
  if to_regclass('public.posts') is not null then
    update public.posts t
    set author_avatar_url = p.avatar_url,
        author_display_name = p.display_name,
        author_username = p.username
    from public.profiles p
    where t.author_id = p.id
      and (
        t.author_avatar_url is distinct from p.avatar_url
        or t.author_display_name is distinct from p.display_name
        or t.author_username is distinct from p.username
      );
  end if;

  if to_regclass('public.post_comments') is not null then
    update public.post_comments t
    set author_avatar_url = p.avatar_url,
        author_display_name = p.display_name,
        author_username = p.username
    from public.profiles p
    where t.author_id = p.id
      and (
        t.author_avatar_url is distinct from p.avatar_url
        or t.author_display_name is distinct from p.display_name
        or t.author_username is distinct from p.username
      );
  end if;

  if to_regclass('public.conversations') is not null then
    update public.conversations c
    set participant_profiles = (
      select coalesce(
        jsonb_object_agg(
          p.id::text,
          jsonb_build_object(
            'displayName', p.display_name,
            'username', p.username,
            'avatarUrl', p.avatar_url
          )
        ),
        c.participant_profiles
      )
      from public.profiles p
      where p.id = any(c.participant_ids)
    )
    where array_length(c.participant_ids, 1) > 0;
  end if;

  if to_regclass('public.notifications') is not null then
    update public.notifications t
    set actor_avatar_url = p.avatar_url,
        actor_name = p.display_name,
        actor_username = p.username
    from public.profiles p
    where t.actor_id = p.id
      and (
        t.actor_avatar_url is distinct from p.avatar_url
        or t.actor_name is distinct from p.display_name
        or t.actor_username is distinct from p.username
      );
  end if;

  if to_regclass('public.community_members') is not null then
    update public.community_members t
    set avatar_url = p.avatar_url,
        display_name = p.display_name,
        username = p.username
    from public.profiles p
    where t.user_id = p.id
      and (
        t.avatar_url is distinct from p.avatar_url
        or t.display_name is distinct from p.display_name
        or t.username is distinct from p.username
      );
  end if;

  if to_regclass('public.stories') is not null then
    update public.stories t
    set author_avatar_url = p.avatar_url,
        author_display_name = p.display_name,
        author_username = p.username
    from public.profiles p
    where t.author_id = p.id
      and (
        t.author_avatar_url is distinct from p.avatar_url
        or t.author_display_name is distinct from p.display_name
        or t.author_username is distinct from p.username
      );
  end if;

  if to_regclass('public.story_views') is not null then
    update public.story_views t
    set viewer_avatar_url = p.avatar_url,
        viewer_name = p.display_name,
        viewer_username = p.username
    from public.profiles p
    where t.viewer_id = p.id
      and (
        t.viewer_avatar_url is distinct from p.avatar_url
        or t.viewer_name is distinct from p.display_name
        or t.viewer_username is distinct from p.username
      );
  end if;

  if to_regclass('public.notes') is not null then
    update public.notes t
    set author_avatar_url = p.avatar_url,
        author_display_name = p.display_name,
        author_username = p.username
    from public.profiles p
    where t.author_id = p.id
      and (
        t.author_avatar_url is distinct from p.avatar_url
        or t.author_display_name is distinct from p.display_name
        or t.author_username is distinct from p.username
      );
  end if;

  if to_regclass('public.quest_team_members') is not null then
    update public.quest_team_members t
    set avatar_url = p.avatar_url,
        display_name = p.display_name,
        username = p.username
    from public.profiles p
    where t.user_id = p.id;
  end if;

  if to_regclass('public.quest_submissions') is not null then
    update public.quest_submissions t
    set author_avatar_url = p.avatar_url,
        author_display_name = p.display_name,
        author_username = p.username
    from public.profiles p
    where t.user_id = p.id;
  end if;
end;
$$;

notify pgrst, 'reload schema';
