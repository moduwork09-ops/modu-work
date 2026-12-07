-- Metadata only. Run before the rollout and after EACH separately approved step.
begin read only;
set local statement_timeout = '15s';

-- LEFT JOINs intentionally show NULL for objects that have not shipped yet.
select target.object_name, to_regclass(target.object_name) is not null as present
from (values ('public.place_search_quota'), ('public.user_push_tokens'),
             ('public.together_shared_event_push_outbox')) as target(object_name);

select target.signature, p.oid is not null as present, roles.role_name,
       has_function_privilege(roles.role_name, p.oid, 'EXECUTE') as effective_execute,
       p.prosecdef as security_definer, p.proconfig as function_settings,
       pg_get_function_result(p.oid) as result_type
from (values ('public.take_place_search_request(uuid)'), ('public.delete_my_account(uuid)'),
             ('public.assert_account_deletion_cascade(regclass,uuid,uuid,text)'),
             ('public.delete_shared_event(uuid)'), ('public.resolve_shift_preset_share(text)'),
             ('public.claim_shift_preset_share(text)')) as target(signature)
cross join (values ('anon'), ('authenticated'), ('service_role')) as roles(role_name)
left join pg_proc p on p.oid = to_regprocedure(target.signature)
order by target.signature, roles.role_name;

select roles.role_name, c.relrowsecurity as rls_enabled, privilege,
       has_table_privilege(roles.role_name, c.oid, privilege) as effective_grant
from (values ('anon'), ('authenticated'), ('service_role')) as roles(role_name)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'),
                  ('REFERENCES'), ('TRIGGER')) as privileges(privilege)
left join pg_class c on c.oid = to_regclass('public.place_search_quota')
order by roles.role_name, privilege;

select target.relation_name, target.column_name, a.attnotnull as not_null
from (values ('public.shared_events','created_by'), ('public.together_spaces','created_by'),
             ('public.shift_preset_share_claims','share_id'), ('public.shift_preset_share_claims','receipt_id'),
             ('public.preset_verifications','preset_id'), ('public.preset_verifications','share_id'),
             ('public.preset_verifications','receipt_id')) as target(relation_name,column_name)
left join pg_attribute a on a.attrelid = to_regclass(target.relation_name)
  and a.attname = target.column_name and not a.attisdropped
order by target.relation_name, target.column_name;

select c.conrelid::regclass as relation_name, c.conname, pg_get_constraintdef(c.oid) as definition
from pg_constraint c
where c.conrelid in (to_regclass('public.shared_events'), to_regclass('public.shift_preset_shares'),
                     to_regclass('public.shift_preset_share_claims'), to_regclass('public.preset_verifications'))
  and c.contype in ('c','f','p','u')
order by c.conrelid::regclass::text, c.conname;
select tgname, tgenabled, pg_get_triggerdef(oid) as definition from pg_trigger
where tgrelid = to_regclass('public.together_memberships') and tgname = 'reject_frozen_membership';
commit;
