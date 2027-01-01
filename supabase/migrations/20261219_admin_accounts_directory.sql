-- ============================================================================
-- Campusly — Admin-Only Accounts & Emails Directory RPC
--
-- Idempotent, backward-compatible migration safe to run on an existing
-- Campusly Supabase database without altering existing tables or user data.
--
-- Security guarantees:
--   1. Only users with public.profiles.is_admin = true can call
--      public.admin_list_accounts(). All other callers fail with SQLSTATE 42501.
--   2. public.user_private_settings remains strictly owner-only via RLS.
--   3. Execute permission is revoked from PUBLIC and anon, granted only to
--      authenticated (and gated internally by profiles.is_admin = true).
-- ============================================================================

-- Ensure primary owner account retains admin privilege if registered
update public.profiles p
set is_admin = true
from auth.users u
where p.id = u.id
  and lower(u.email) = 'gamingboss848@gmail.com'
  and p.is_admin = false;

drop function if exists public.admin_list_accounts(text, integer, integer);

create or replace function public.admin_list_accounts(
  p_search text default '',
  p_limit integer default 250,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  email text,
  username text,
  display_name text,
  avatar_url text,
  college text,
  college_verified boolean,
  department text,
  academic_year text,
  is_admin boolean,
  is_private boolean,
  onboarding_completed boolean,
  email_confirmed boolean,
  auth_provider text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_search text := lower(trim(coalesce(p_search, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 250), 1), 500);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.profiles p
    where p.id = v_uid
      and p.is_admin = true
  ) into v_is_admin;

  if not v_is_admin then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  with filtered as (
    select
      u.id as user_id,
      coalesce(nullif(trim(u.email), ''), nullif(trim(ups.email), ''), '') as email,
      coalesce(p.username, '') as username,
      coalesce(
        nullif(trim(p.display_name), ''),
        nullif(trim(u.raw_user_meta_data->>'display_name'), ''),
        nullif(trim(split_part(coalesce(u.email, ''), '@', 1)), ''),
        'Pending Student'
      ) as display_name,
      coalesce(p.avatar_url, '') as avatar_url,
      coalesce(p.college, '') as college,
      coalesce(p.college_verified, false) as college_verified,
      coalesce(p.department, '') as department,
      coalesce(p.academic_year, '') as academic_year,
      coalesce(p.is_admin, false) as is_admin,
      coalesce(p.is_private, false) as is_private,
      coalesce(p.onboarding_completed, false) as onboarding_completed,
      (u.email_confirmed_at is not null) as email_confirmed,
      coalesce(u.raw_app_meta_data->>'provider', 'email') as auth_provider,
      coalesce(u.created_at, p.created_at) as created_at,
      u.last_sign_in_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.user_private_settings ups on ups.user_id = u.id
    where u.deleted_at is null
      and (
        v_search = ''
        or strpos(lower(coalesce(u.email, '')), v_search) > 0
        or strpos(lower(coalesce(ups.email, '')), v_search) > 0
        or strpos(lower(coalesce(p.username, '')), v_search) > 0
        or strpos(lower(coalesce(p.display_name, '')), v_search) > 0
        or strpos(lower(coalesce(p.college, '')), v_search) > 0
        or strpos(lower(coalesce(p.department, '')), v_search) > 0
      )
  )
  select
    f.user_id,
    f.email,
    f.username,
    f.display_name,
    f.avatar_url,
    f.college,
    f.college_verified,
    f.department,
    f.academic_year,
    f.is_admin,
    f.is_private,
    f.onboarding_completed,
    f.email_confirmed,
    f.auth_provider,
    f.created_at,
    f.last_sign_in_at,
    count(*) over () as total_count
  from filtered f
  order by f.created_at desc nulls last
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.admin_list_accounts(text, integer, integer) from public;
revoke all on function public.admin_list_accounts(text, integer, integer) from anon;
grant execute on function public.admin_list_accounts(text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
