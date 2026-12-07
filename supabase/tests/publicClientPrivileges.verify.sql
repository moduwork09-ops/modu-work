-- Read-only metadata checks. No application rows, JWTs, or function bodies.
begin read only;
set local statement_timeout = '15s';

-- Must return zero rows. Covers all current public tables, not just the six.
select n.nspname as schema_name,c.relname as table_name,r.rolname as role_name
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid=c.relnamespace
cross join pg_catalog.pg_roles r
where n.nspname='public' and c.relkind in ('r','p')
  and r.rolname in ('anon','authenticated')
  and pg_catalog.has_table_privilege(r.oid,c.oid,'TRUNCATE');

-- Expected: anon=false; authenticated/service_role=true for every function.
select p.oid::regprocedure as function_name,r.rolname as role_name,
       pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE') as can_execute
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid=p.pronamespace
cross join pg_catalog.pg_roles r
where n.nspname='public'
  and p.oid in (
    'public.create_together_space(text,text)'::regprocedure,
    'public.is_together_owner(uuid)'::regprocedure,
    'public.rename_together_space(uuid,text)'::regprocedure,
    'public.revoke_together_invitation(uuid)'::regprocedure)
  and r.rolname in ('anon','authenticated','service_role')
order by p.oid::regprocedure::text,r.rolname;

-- Must return zero rows: no remaining PUBLIC ACLs in the hardened scope.
select 'table' as object_type,c.oid::regclass::text as object_name,a.privilege_type
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid=c.relnamespace
cross join lateral pg_catalog.aclexplode(c.relacl) a
where n.nspname='public' and a.grantee=0
  and (a.privilege_type='TRUNCATE' or c.relname='beta_feedback')
union all
select 'function',p.oid::regprocedure::text,a.privilege_type
from pg_catalog.pg_proc p
cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
where a.grantee=0 and p.oid in (
  'public.create_together_space(text,text)'::regprocedure,
  'public.is_together_owner(uuid)'::regprocedure,
  'public.rename_together_space(uuid,text)'::regprocedure,
  'public.revoke_together_invitation(uuid)'::regprocedure)
union all
select 'column',a.attrelid::regclass::text||'.'||a.attname,x.privilege_type
from pg_catalog.pg_attribute a
cross join lateral pg_catalog.aclexplode(a.attacl) x
where a.attrelid='public.beta_feedback'::regclass and x.grantee=0;

-- Expected: anon all false; authenticated SELECT/INSERT only; service unchanged.
select r.rolname as role_name,v.privilege,
       pg_catalog.has_table_privilege(r.oid,'public.beta_feedback',v.privilege) as table_privilege,
       case when v.privilege in ('SELECT','INSERT','UPDATE','REFERENCES')
            then pg_catalog.has_any_column_privilege(r.oid,'public.beta_feedback',v.privilege)
       end as any_column_privilege
from pg_catalog.pg_roles r
cross join (select distinct x.privilege_type as privilege
  from pg_catalog.pg_class c
  cross join lateral pg_catalog.aclexplode(pg_catalog.acldefault('r',c.relowner)) x
  where c.oid='public.beta_feedback'::regclass) v
where r.rolname in ('anon','authenticated','service_role')
order by role_name,v.privilege;

-- Expected unchanged: authenticated own-user SELECT/INSERT policies, RLS=true.
select c.relrowsecurity,c.relforcerowsecurity,p.policyname,p.cmd,p.roles,
       pg_catalog.md5(p.qual) as using_hash,pg_catalog.md5(p.with_check) as check_hash
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid=c.relnamespace
left join pg_catalog.pg_policies p on p.schemaname=n.nspname and p.tablename=c.relname
where n.nspname='public' and c.relname='beta_feedback';

-- Review only: future objects may inherit privileges from pre-existing defaults.
-- This migration deliberately does not change project-wide default privileges.
select pg_catalog.pg_get_userbyid(d.defaclrole) as creator_role,
       case when d.defaclnamespace=0 then '(global)'
            else d.defaclnamespace::regnamespace::text end as schema_name,
       d.defaclobjtype as object_type,
       case when a.grantee=0 then 'PUBLIC'
            else pg_catalog.pg_get_userbyid(a.grantee) end as grantee,
       a.privilege_type
from pg_catalog.pg_default_acl d
cross join lateral pg_catalog.aclexplode(d.defaclacl) a
where d.defaclobjtype in ('r','f')
  and (d.defaclnamespace=0 or d.defaclnamespace='public'::regnamespace)
  and (a.grantee=0 or a.grantee in (select oid from pg_catalog.pg_roles where rolname in ('anon','authenticated')))
order by creator_role,schema_name,object_type,grantee,a.privilege_type;
rollback;
