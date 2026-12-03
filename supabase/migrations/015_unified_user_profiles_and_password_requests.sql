-- ============================================================
-- 015_unified_user_profiles_and_password_requests.sql
-- 1. Unify user_profiles and system_users schema (email, avatar_url, scope, phone, bio)
-- 2. Backfill missing user_profiles rows from system_users
-- 3. Add password_change_requests table for admin-approved password changes
-- ============================================================

alter table public.user_profiles
  add column if not exists email text,
  add column if not exists avatar_url text,
  add column if not exists scope text,
  add column if not exists phone text,
  add column if not exists bio text;

-- Backfill user_profiles.email from matching system_users
update public.user_profiles up
set
  email = coalesce(nullif(trim(up.email), ''), su.email),
  updated_at = now()
from public.system_users su
where (up.id = su.id or lower(trim(up.name)) = lower(trim(su.full_name)))
  and coalesce(trim(up.email), '') = ''
  and coalesce(trim(su.email), '') <> '';

-- Insert any system_users missing from user_profiles so accounts stay 1:1 unified
insert into public.user_profiles (
  id,
  name,
  email,
  role_title,
  full_label,
  header_subtitle,
  department,
  can_approve_head,
  can_approve_independent,
  can_approve_cae,
  account_status,
  failed_login_count,
  is_locked,
  requires_password_change,
  last_login_date,
  account_modified_at,
  is_privileged,
  added_by,
  modified_by,
  modified_at
)
select
  su.id,
  coalesce(nullif(trim(su.full_name), ''), su.username),
  su.email,
  case
    when lower(trim(su.role)) = 'admin' then 'System administrator'
    when lower(trim(su.role)) = 'user' then 'Auditor'
    else coalesce(nullif(trim(su.role), ''), 'Auditor')
  end,
  coalesce(nullif(trim(su.full_name), ''), su.username) || ' – ' ||
  case
    when lower(trim(su.role)) = 'admin' then 'System administrator'
    when lower(trim(su.role)) = 'user' then 'Auditor'
    else coalesce(nullif(trim(su.role), ''), 'Auditor')
  end,
  case
    when lower(trim(su.role)) = 'admin' then 'System administrator'
    when lower(trim(su.role)) = 'user' then 'Auditor'
    else coalesce(nullif(trim(su.role), ''), 'Auditor')
  end,
  case
    when lower(coalesce(su.role, '')) like '%auditee%' then 'Business Unit'
    else 'Internal Audit'
  end,
  lower(coalesce(su.role, '')) like '%system administrator%'
    or lower(coalesce(su.role, '')) = 'admin'
    or lower(coalesce(su.role, '')) like '%chief audit executive%',
  lower(coalesce(su.role, '')) like '%division head%'
    or lower(coalesce(su.role, '')) like '%supervisor%'
    or lower(coalesce(su.role, '')) like '%independent reviewer%'
    or lower(coalesce(su.role, '')) like '%chief audit executive%'
    or lower(coalesce(su.role, '')) like '%system administrator%'
    or lower(coalesce(su.role, '')) = 'admin',
  lower(coalesce(su.role, '')) like '%chief audit executive%'
    or lower(coalesce(su.role, '')) like '%system administrator%'
    or lower(coalesce(su.role, '')) = 'admin',
  case when su.is_active then 'Active' else 'Inactive' end,
  coalesce(su.failed_login_count, 0),
  coalesce(su.is_locked, false),
  coalesce(su.requires_password_change, false),
  su.last_login,
  su.modified_at,
  lower(coalesce(su.role, '')) like '%system administrator%' or lower(coalesce(su.role, '')) = 'admin',
  'system-migration-015',
  'system-migration-015',
  now()
from public.system_users su
where not exists (
  select 1 from public.user_profiles up
  where up.id = su.id
);

-- Admin-approved password change request log
create table if not exists public.password_change_requests (
  id                text primary key,
  user_id           text not null references public.system_users(id) on delete cascade,
  username          text not null,
  full_name         text not null,
  email             text not null default '',
  role              text not null,
  new_password_hash text not null,
  reason            text,
  status            text not null default 'Pending' check (status in ('Pending','Approved','Rejected')),
  requested_at      timestamptz not null default now(),
  reviewed_by       text,
  reviewed_at       timestamptz,
  review_note       text
);

alter table public.password_change_requests enable row level security;
drop policy if exists "allow_all_password_change_requests" on public.password_change_requests;
create policy "allow_all_password_change_requests"
  on public.password_change_requests
  for all using (true) with check (true);
