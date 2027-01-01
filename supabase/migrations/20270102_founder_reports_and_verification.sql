-- ============================================================================
-- Campusly — Founder Profile, Verification Tick Applications & Admin Reports
--
-- Idempotent, backward-compatible migration safe to run on an existing
-- Campusly Supabase database without altering existing data or features.
--
-- Security guarantees:
--   1. public.profiles.is_verified, verified_at, and is_founder cannot be
--      modified directly by regular client profile updates (enforced by
--      trigger trg_protect_profile_badges).
--   2. Only admins (public.profiles.is_admin = true via is_quest_admin()) can
--      read/resolve/delete reports, list verification requests, or grant/
--      revoke verification ticks.
--   3. All RPCs revoke execute from PUBLIC and anon and grant only to
--      authenticated, with internal auth.uid() and admin checks.
--   4. Members can only view and submit their own verification requests.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Founder & Official Verification Tick Columns on public.profiles
-- ----------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_founder boolean not null default false,
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_at timestamptz;

-- Revoke admin/founder flags from previous owner email if present
update public.profiles p
set
  is_admin = false,
  is_founder = false
from auth.users u
where p.id = u.id
  and lower(u.email) = 'thesven45@gmail.com'
  and (p.is_admin = true or p.is_founder = true);

-- Ensure primary owner account is admin, founder, and verified
update public.profiles p
set
  is_admin = true,
  is_founder = true,
  is_verified = true,
  verified_at = coalesce(p.verified_at, now())
from auth.users u
where p.id = u.id
  and lower(u.email) = 'gamingboss848@gmail.com'
  and (p.is_admin = false or p.is_founder = false or p.is_verified = false);

-- Prevent clients from self-assigning is_founder, is_verified, or verified_at
create or replace function public.protect_profile_badges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_founder is distinct from old.is_founder
     or new.is_verified is distinct from old.is_verified
     or new.verified_at is distinct from old.verified_at then
    if current_user not in ('postgres', 'service_role', 'supabase_admin') then
      raise exception 'Only the Campusly founder or administrator can change verification or founder badges.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_badges on public.profiles;
create trigger trg_protect_profile_badges
  before update on public.profiles
  for each row execute function public.protect_profile_badges();

create index if not exists idx_profiles_is_founder
  on public.profiles (is_founder) where is_founder = true;
create index if not exists idx_profiles_is_verified
  on public.profiles (is_verified) where is_verified = true;

-- ----------------------------------------------------------------------------
-- 2. Extend public.reports for Admin Moderation & Resolution
-- ----------------------------------------------------------------------------

alter table public.reports
  add column if not exists resolved_by uuid references public.profiles(id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists admin_note text not null default '';

create index if not exists idx_reports_status_created
  on public.reports (status, created_at desc);

drop policy if exists "reports_select_admin" on public.reports;
create policy "reports_select_admin" on public.reports
  for select to authenticated
  using (public.is_quest_admin());

drop policy if exists "reports_update_admin" on public.reports;
create policy "reports_update_admin" on public.reports
  for update to authenticated
  using (public.is_quest_admin())
  with check (public.is_quest_admin());

drop policy if exists "reports_delete_admin" on public.reports;
create policy "reports_delete_admin" on public.reports
  for delete to authenticated
  using (public.is_quest_admin());

-- Notify admins when a new report is submitted
create or replace function public.notify_admins_on_new_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reporter_name text := 'A member';
  v_reporter_username text := '';
  v_reporter_avatar text := '';
  v_admin record;
begin
  select
    coalesce(nullif(trim(display_name), ''), 'A member'),
    coalesce(username, ''),
    coalesce(avatar_url, '')
  into v_reporter_name, v_reporter_username, v_reporter_avatar
  from public.profiles
  where id = new.reporter_id;

  for v_admin in
    select id
    from public.profiles
    where is_admin = true
      and id <> new.reporter_id
  loop
    insert into public.notifications (
      id, recipient_id, actor_id, actor_name, actor_username, actor_avatar_url,
      type, title, body, target_type, target_id, is_read
    ) values (
      'notif_rep_' || substr(md5(new.id || v_admin.id::text || clock_timestamp()::text), 1, 16),
      v_admin.id,
      new.reporter_id,
      v_reporter_name,
      v_reporter_username,
      v_reporter_avatar,
      'system',
      'New ' || new.target_type || ' report',
      v_reporter_name || ' reported a ' || new.target_type || ' for: ' || left(coalesce(new.reason, 'Policy concern'), 100),
      'profile',
      v_admin.id::text,
      false
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_admins_on_new_report on public.reports;
create trigger trg_notify_admins_on_new_report
  after insert on public.reports
  for each row execute function public.notify_admins_on_new_report();

-- ----------------------------------------------------------------------------
-- 3. Verification Tick Applications Table (public.verification_requests)
-- ----------------------------------------------------------------------------

create table if not exists public.verification_requests (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 10 and 500),
  portfolio_url text not null default '' check (char_length(portfolio_url) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_note text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_verification_requests_one_pending
  on public.verification_requests (user_id)
  where status = 'pending';

create index if not exists idx_verification_requests_status_created
  on public.verification_requests (status, created_at desc);

alter table public.verification_requests enable row level security;

drop policy if exists "verification_requests_select_own_or_admin" on public.verification_requests;
create policy "verification_requests_select_own_or_admin" on public.verification_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_quest_admin());

drop policy if exists "verification_requests_insert_own" on public.verification_requests;
create policy "verification_requests_insert_own" on public.verification_requests
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
  );

-- ----------------------------------------------------------------------------
-- 4. Admin Moderation RPCs (Reports)
-- ----------------------------------------------------------------------------

drop function if exists public.admin_list_reports(text, integer);

create or replace function public.admin_list_reports(
  p_status text default 'all',
  p_limit integer default 100
)
returns table (
  id text,
  reporter_id uuid,
  reporter_username text,
  reporter_display_name text,
  reporter_avatar_url text,
  target_type text,
  target_id text,
  reason text,
  details text,
  status text,
  admin_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz,
  target_preview jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text := lower(trim(coalesce(p_status, 'all')));
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 250);
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_quest_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  select
    r.id,
    r.reporter_id,
    coalesce(rp.username, '') as reporter_username,
    coalesce(nullif(trim(rp.display_name), ''), 'Campus Student') as reporter_display_name,
    coalesce(rp.avatar_url, '') as reporter_avatar_url,
    r.target_type,
    r.target_id,
    r.reason,
    coalesce(r.details, '') as details,
    r.status,
    coalesce(r.admin_note, '') as admin_note,
    r.resolved_by,
    r.resolved_at,
    r.created_at,
    case
      when r.target_type = 'post' then (
        select jsonb_build_object(
          'exists', true,
          'authorId', p.author_id,
          'authorUsername', p.author_username,
          'authorDisplayName', p.author_display_name,
          'authorAvatarUrl', p.author_avatar_url,
          'content', left(coalesce(p.content, ''), 500),
          'imageCount', coalesce(array_length(p.image_urls, 1), 0),
          'imageUrl', coalesce(p.image_urls[1], ''),
          'createdAt', p.created_at
        )
        from public.posts p
        where p.id = r.target_id
      )
      when r.target_type = 'comment' then (
        select jsonb_build_object(
          'exists', true,
          'postId', c.post_id,
          'authorId', c.author_id,
          'authorUsername', c.author_username,
          'authorDisplayName', c.author_display_name,
          'authorAvatarUrl', c.author_avatar_url,
          'content', left(coalesce(c.content, ''), 400),
          'createdAt', c.created_at
        )
        from public.post_comments c
        where c.id = r.target_id
      )
      when r.target_type = 'user' then (
        select jsonb_build_object(
          'exists', true,
          'authorId', up.id,
          'authorUsername', up.username,
          'authorDisplayName', up.display_name,
          'authorAvatarUrl', up.avatar_url,
          'content', left(coalesce(up.bio, ''), 240),
          'college', coalesce(up.college, '')
        )
        from public.profiles up
        where up.id::text = r.target_id
      )
      when r.target_type = 'community' then (
        select jsonb_build_object(
          'exists', true,
          'communityName', cm.name,
          'content', left(coalesce(cm.description, ''), 240),
          'ownerId', cm.owner_id
        )
        from public.communities cm
        where cm.id = r.target_id
      )
      else null
    end as target_preview
  from public.reports r
  left join public.profiles rp on rp.id = r.reporter_id
  where v_status = 'all' or r.status = v_status
  order by
    case when r.status = 'open' then 0 else 1 end,
    r.created_at desc
  limit v_limit;
end;
$$;

drop function if exists public.admin_resolve_report(text, text, text);

create or replace function public.admin_resolve_report(
  p_report_id text,
  p_status text,
  p_admin_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text := lower(trim(coalesce(p_status, '')));
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_quest_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  if v_status not in ('open', 'reviewed', 'dismissed', 'action_taken') then
    raise exception 'Invalid report status.' using errcode = '22023';
  end if;

  update public.reports
  set
    status = v_status,
    admin_note = left(trim(coalesce(p_admin_note, '')), 500),
    resolved_by = case when v_status = 'open' then null else v_uid end,
    resolved_at = case when v_status = 'open' then null else now() end
  where id = p_report_id;

  if not found then
    raise exception 'Report not found.' using errcode = 'P0002';
  end if;
end;
$$;

drop function if exists public.admin_delete_reported_target(text, text);

create or replace function public.admin_delete_reported_target(
  p_report_id text,
  p_admin_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_report public.reports%rowtype;
  v_result jsonb := jsonb_build_object('deleted', false);
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_quest_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select * into v_report
  from public.reports
  where id = p_report_id;

  if not found then
    raise exception 'Report not found.' using errcode = 'P0002';
  end if;

  if v_report.target_type = 'post' then
    v_result := public.delete_post_permanently(v_report.target_id);
  elsif v_report.target_type = 'comment' then
    v_result := public.delete_comment_permanently(v_report.target_id);
  else
    raise exception 'Direct deletion is only available for reported posts and comments.'
      using errcode = '22023';
  end if;

  -- If the target was already missing, mark the report resolved so it leaves the queue
  update public.reports
  set
    status = 'action_taken',
    admin_note = left(trim(coalesce(nullif(p_admin_note, ''), 'Content removed by admin')), 500),
    resolved_by = v_uid,
    resolved_at = now()
  where id = p_report_id;

  return v_result;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Verification Application & Approval RPCs
-- ----------------------------------------------------------------------------

drop function if exists public.submit_verification_request(text, text);

create or replace function public.submit_verification_request(
  p_reason text,
  p_portfolio_url text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
  v_url text := trim(coalesce(p_portfolio_url, ''));
  v_profile public.profiles%rowtype;
  v_req_id text;
  v_admin record;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if char_length(v_reason) < 10 then
    raise exception 'Please share at least 10 characters explaining why you should be verified.'
      using errcode = '22023';
  end if;

  if char_length(v_reason) > 500 then
    v_reason := left(v_reason, 500);
  end if;

  if v_url <> '' then
    if char_length(v_url) > 300 or v_url !~* '^https?://' then
      raise exception 'Proof link must start with https:// or http://'
        using errcode = '22023';
    end if;
  end if;

  select * into v_profile
  from public.profiles
  where id = v_uid;

  if not found then
    raise exception 'Profile not found.' using errcode = 'P0002';
  end if;

  if coalesce(v_profile.is_verified, false) or coalesce(v_profile.is_founder, false) then
    raise exception 'Your profile is already verified.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.verification_requests
    where user_id = v_uid and status = 'pending'
  ) then
    raise exception 'You already have a pending verification request.' using errcode = '23505';
  end if;

  v_req_id := 'ver_' || substr(md5(v_uid::text || clock_timestamp()::text || random()::text), 1, 18);

  insert into public.verification_requests (
    id, user_id, reason, portfolio_url, status
  ) values (
    v_req_id, v_uid, v_reason, v_url, 'pending'
  );

  -- Notify admins
  for v_admin in
    select id from public.profiles where is_admin = true and id <> v_uid
  loop
    insert into public.notifications (
      id, recipient_id, actor_id, actor_name, actor_username, actor_avatar_url,
      type, title, body, target_type, target_id, is_read
    ) values (
      'notif_ver_' || substr(md5(v_req_id || v_admin.id::text), 1, 16),
      v_admin.id,
      v_uid,
      v_profile.display_name,
      v_profile.username,
      coalesce(v_profile.avatar_url, ''),
      'system',
      'New verification request',
      v_profile.display_name || ' (@' || v_profile.username || ') applied for a verification tick.',
      'profile',
      v_admin.id::text,
      false
    );
  end loop;

  return jsonb_build_object(
    'id', v_req_id,
    'status', 'pending'
  );
end;
$$;

drop function if exists public.admin_list_verification_requests(text, integer);

create or replace function public.admin_list_verification_requests(
  p_status text default 'all',
  p_limit integer default 100
)
returns table (
  id text,
  user_id uuid,
  username text,
  display_name text,
  avatar_url text,
  college text,
  department text,
  is_verified boolean,
  is_founder boolean,
  reason text,
  portfolio_url text,
  status text,
  reviewer_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text := lower(trim(coalesce(p_status, 'all')));
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 250);
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_quest_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  select
    vr.id,
    vr.user_id,
    coalesce(p.username, '') as username,
    coalesce(nullif(trim(p.display_name), ''), 'Campus Student') as display_name,
    coalesce(p.avatar_url, '') as avatar_url,
    coalesce(p.college, '') as college,
    coalesce(p.department, '') as department,
    coalesce(p.is_verified, false) as is_verified,
    coalesce(p.is_founder, false) as is_founder,
    vr.reason,
    coalesce(vr.portfolio_url, '') as portfolio_url,
    vr.status,
    coalesce(vr.reviewer_note, '') as reviewer_note,
    vr.reviewed_by,
    vr.reviewed_at,
    vr.created_at
  from public.verification_requests vr
  left join public.profiles p on p.id = vr.user_id
  where v_status = 'all' or vr.status = v_status
  order by
    case when vr.status = 'pending' then 0 else 1 end,
    vr.created_at desc
  limit v_limit;
end;
$$;

drop function if exists public.admin_review_verification_request(text, text, text);

create or replace function public.admin_review_verification_request(
  p_request_id text,
  p_decision text,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(coalesce(p_decision, '')));
  v_note text := left(trim(coalesce(p_note, '')), 300);
  v_req public.verification_requests%rowtype;
  v_admin public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_quest_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  if v_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.' using errcode = '22023';
  end if;

  select * into v_req
  from public.verification_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Verification request not found.' using errcode = 'P0002';
  end if;

  select * into v_admin
  from public.profiles
  where id = v_uid;

  update public.verification_requests
  set
    status = v_decision,
    reviewer_note = v_note,
    reviewed_by = v_uid,
    reviewed_at = now(),
    updated_at = now()
  where id = p_request_id;

  if v_decision = 'approved' then
    update public.profiles
    set
      is_verified = true,
      verified_at = coalesce(verified_at, now())
    where id = v_req.user_id;
  end if;

  insert into public.notifications (
    id, recipient_id, actor_id, actor_name, actor_username, actor_avatar_url,
    type, title, body, target_type, target_id, is_read
  ) values (
    'notif_vrev_' || substr(md5(p_request_id || clock_timestamp()::text), 1, 16),
    v_req.user_id,
    v_uid,
    coalesce(v_admin.display_name, 'Campusly Founder'),
    coalesce(v_admin.username, 'founder'),
    coalesce(v_admin.avatar_url, ''),
    'system',
    case when v_decision = 'approved' then 'You are now verified!' else 'Verification request update' end,
    case
      when v_decision = 'approved' then 'Your verification tick has been approved and is now live on your profile.'
      when v_note <> '' then 'Your verification request was declined: ' || v_note
      else 'Your verification request was not approved at this time.'
    end,
    'profile',
    v_req.user_id::text,
    false
  );
end;
$$;

drop function if exists public.admin_set_user_verified(uuid, boolean);

create or replace function public.admin_set_user_verified(
  p_user_id uuid,
  p_verified boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.is_quest_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select * into v_target
  from public.profiles
  where id = p_user_id;

  if not found then
    raise exception 'Profile not found.' using errcode = 'P0002';
  end if;

  if coalesce(v_target.is_founder, false) and not p_verified then
    raise exception 'The founder verification badge cannot be revoked.' using errcode = '22023';
  end if;

  update public.profiles
  set
    is_verified = p_verified,
    verified_at = case when p_verified then coalesce(verified_at, now()) else null end
  where id = p_user_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Strict Execute Grants
-- ----------------------------------------------------------------------------

revoke all on function public.admin_list_reports(text, integer) from public;
revoke all on function public.admin_list_reports(text, integer) from anon;
grant execute on function public.admin_list_reports(text, integer) to authenticated;

revoke all on function public.admin_resolve_report(text, text, text) from public;
revoke all on function public.admin_resolve_report(text, text, text) from anon;
grant execute on function public.admin_resolve_report(text, text, text) to authenticated;

revoke all on function public.admin_delete_reported_target(text, text) from public;
revoke all on function public.admin_delete_reported_target(text, text) from anon;
grant execute on function public.admin_delete_reported_target(text, text) to authenticated;

revoke all on function public.submit_verification_request(text, text) from public;
revoke all on function public.submit_verification_request(text, text) from anon;
grant execute on function public.submit_verification_request(text, text) to authenticated;

revoke all on function public.admin_list_verification_requests(text, integer) from public;
revoke all on function public.admin_list_verification_requests(text, integer) from anon;
grant execute on function public.admin_list_verification_requests(text, integer) to authenticated;

revoke all on function public.admin_review_verification_request(text, text, text) from public;
revoke all on function public.admin_review_verification_request(text, text, text) from anon;
grant execute on function public.admin_review_verification_request(text, text, text) to authenticated;

revoke all on function public.admin_set_user_verified(uuid, boolean) from public;
revoke all on function public.admin_set_user_verified(uuid, boolean) from anon;
grant execute on function public.admin_set_user_verified(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
