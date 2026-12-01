-- Allow system_users.role to store the actual defined user_profile / RBAC role names
-- (e.g., 'System administrator', 'Auditor', 'Audit Manager', 'Chief Audit Executive', etc.)
-- instead of only 'admin' | 'user'.

alter table public.system_users
  drop constraint if exists system_users_role_check;

alter table public.system_users
  alter column role set default 'Auditor';

-- Backfill existing system_users.role from their matching user_profiles record
update public.system_users su
set
  role = coalesce(
    nullif(trim(up.header_subtitle), ''),
    nullif(trim(regexp_replace(up.role_title, '\s*\(Internal Audit\)\s*$', '', 'i')), ''),
    case when su.role = 'admin' then 'System administrator' else 'Auditor' end
  ),
  modified_at = now()
from public.user_profiles up
where
  su.id = up.id
  or lower(trim(su.full_name)) = lower(trim(up.name));

-- Ensure the primary system administrator account uses 'System administrator'
update public.system_users
set
  role = 'System administrator',
  modified_at = now()
where id = 'sys-admin-001' or lower(role) = 'admin';

-- Convert any remaining legacy 'user' values without a profile match to 'Auditor'
update public.system_users
set
  role = 'Auditor',
  modified_at = now()
where lower(role) = 'user';
