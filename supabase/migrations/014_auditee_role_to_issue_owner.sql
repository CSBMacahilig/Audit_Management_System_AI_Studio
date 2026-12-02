-- Replace the legacy Auditee role label with the more specific Issue Owner role.
update public.user_profiles
set
  header_subtitle = 'Issue Owner (auditee)',
  role_title = case
    when lower(trim(regexp_replace(role_title, '\s*\(Internal Audit\)\s*$', '', 'i'))) = 'auditee'
      then 'Issue Owner (auditee)'
    else role_title
  end,
  updated_at = now()
where lower(trim(regexp_replace(header_subtitle, '\s*\(Internal Audit\)\s*$', '', 'i'))) = 'auditee'
   or lower(trim(regexp_replace(role_title, '\s*\(Internal Audit\)\s*$', '', 'i'))) = 'auditee';

update public.system_users
set role = 'Issue Owner (auditee)',
    modified_at = now()
where lower(trim(role)) = 'auditee';

update public.master_data as md
set data = (
  select coalesce(jsonb_agg(
    case
      when lower(item->>'name') = 'auditee'
        then jsonb_set(item, '{name}', to_jsonb('Issue Owner (auditee)'::text))
      else item
    end
    order by ordinal
  ), '[]'::jsonb)
  from jsonb_array_elements(md.data) with ordinality as roles(item, ordinal)
  where not (
    lower(roles.item->>'name') = 'auditee'
    and exists (
      select 1
      from jsonb_array_elements(md.data) as existing(item)
      where lower(existing.item->>'name') = 'issue owner (auditee)'
    )
  )
),
updated_at = now()
where md.id = 'app_roles'
  and jsonb_typeof(md.data) = 'array';

update public.master_data as md
set data = (
  select coalesce(jsonb_agg(
    case
      when item ? 'title'
      then jsonb_set(
        jsonb_set(
          item,
          '{roles}',
          coalesce((
            select jsonb_agg(
              case when lower(role_name) = 'auditee'
                then to_jsonb('Issue Owner (auditee)'::text)
                else to_jsonb(role_name)
              end
              order by role_ordinal
            )
            from jsonb_array_elements_text(
              case when jsonb_typeof(item->'roles') = 'array' then item->'roles' else '[]'::jsonb end
            ) with ordinality as assigned(role_name, role_ordinal)
          ), '[]'::jsonb),
          true
        ),
        '{title}',
        to_jsonb(regexp_replace(
          item->>'title',
          '^Auditee([[:space:]]*[·-]|$)',
          'Issue Owner (auditee)\1'
        )),
        true
      )
      else jsonb_set(
        item,
        '{roles}',
        coalesce((
          select jsonb_agg(
            case when lower(role_name) = 'auditee'
              then to_jsonb('Issue Owner (auditee)'::text)
              else to_jsonb(role_name)
            end
            order by role_ordinal
          )
          from jsonb_array_elements_text(
            case when jsonb_typeof(item->'roles') = 'array' then item->'roles' else '[]'::jsonb end
          ) with ordinality as assigned(role_name, role_ordinal)
        ), '[]'::jsonb),
        true
      )
    end
    order by ordinal
  ), '[]'::jsonb)
  from jsonb_array_elements(md.data) with ordinality as users(item, ordinal)
),
updated_at = now()
where md.id = 'access_users_registry'
  and jsonb_typeof(md.data) = 'array';

update public.master_data as md
set data = (
  select coalesce(
    jsonb_agg(
      case
        when jsonb_typeof(base->'rolePermissionDefaults') = 'object'
          and (base->'rolePermissionDefaults') ? 'Auditee'
        then jsonb_set(
          base,
          '{rolePermissionDefaults}',
          jsonb_set(
            (base->'rolePermissionDefaults') - 'Auditee',
            '{Issue Owner (auditee)}',
            coalesce(
              base->'rolePermissionDefaults'->'Issue Owner (auditee)',
              base->'rolePermissionDefaults'->'Auditee'
            ),
            true
          ),
          true
        )
        else base
      end
      order by ordinal
    ),
    '[]'::jsonb
  )
  from (
    select
      ordinal,
      case
        when jsonb_typeof(item->'rolePermissions') = 'object'
          and (item->'rolePermissions') ? 'Auditee'
        then jsonb_set(
          item,
          '{rolePermissions}',
          jsonb_set(
            (item->'rolePermissions') - 'Auditee',
            '{Issue Owner (auditee)}',
            coalesce(
              item->'rolePermissions'->'Issue Owner (auditee)',
              item->'rolePermissions'->'Auditee'
            ),
            true
          ),
          true
        )
        else item
      end as base
    from jsonb_array_elements(md.data) with ordinality as matrix(item, ordinal)
  ) as migrated
),
updated_at = now()
where md.id = 'role_permissions_matrix'
  and jsonb_typeof(md.data) = 'array';
