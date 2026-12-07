begin;
set local lock_timeout = '5s';

-- Standalone ACL hardening. No account-deletion/push prerequisites, DML,
-- function-body changes, RLS changes, or role-membership changes.
revoke truncate on table public.beta_feedback, public.profiles,
  public.share_policies, public.shared_event_participants, public.shared_events,
  public.together_spaces from public, anon, authenticated;

-- authenticated needs the owner helper when evaluating RLS. Definer callers
-- execute with their owner's privileges; PUBLIC/anon are not needed for that.
revoke execute on function public.create_together_space(text,text),
  public.is_together_owner(uuid), public.rename_together_space(uuid,text),
  public.revoke_together_invitation(uuid) from public, anon;
grant execute on function public.create_together_space(text,text),
  public.is_together_owner(uuid), public.rename_together_space(uuid,text),
  public.revoke_together_invitation(uuid) to authenticated, service_role;

-- Table-level REVOKE alone does not remove independent column-level grants.
revoke all privileges on table public.beta_feedback from public, anon, authenticated;
do $$
declare v_columns text;
begin
  select pg_catalog.string_agg(pg_catalog.quote_ident(attname), ',' order by attnum)
    into v_columns from pg_catalog.pg_attribute
    where attrelid='public.beta_feedback'::regclass and attnum>0 and not attisdropped;
  execute pg_catalog.format(
    'revoke all privileges (%s) on table public.beta_feedback from public, anon, authenticated',
    v_columns);
end;
$$;
grant select, insert on table public.beta_feedback to authenticated;

-- Check effective privileges, including PUBLIC and inherited role grants.
-- Unexpected parent-role grants or schema drift abort this whole transaction;
-- do not modify unrelated roles/tables or use REVOKE ... CASCADE to hide drift.
do $$
declare v_role text; v_proc regprocedure; v_priv text;
begin
  foreach v_role in array array['anon','authenticated'] loop
    if exists (
      select 1 from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p')
        and pg_catalog.has_table_privilege(v_role,c.oid,'TRUNCATE')
    ) then
      raise exception 'client_truncate_privilege_remains' using errcode='42501';
    end if;
  end loop;
  foreach v_proc in array array[
    'public.create_together_space(text,text)'::regprocedure,
    'public.is_together_owner(uuid)'::regprocedure,
    'public.rename_together_space(uuid,text)'::regprocedure,
    'public.revoke_together_invitation(uuid)'::regprocedure
  ] loop
    if pg_catalog.has_function_privilege('anon',v_proc,'EXECUTE') then
      raise exception 'anonymous_rpc_execute_remains' using errcode='42501';
    end if;
    foreach v_role in array array['authenticated','service_role'] loop
      if not pg_catalog.has_function_privilege(v_role,v_proc,'EXECUTE') then
        raise exception 'required_rpc_execute_missing' using errcode='42501';
      end if;
    end loop;
  end loop;
  -- Enumerate this server's table privilege kinds (including MAINTAIN where supported).
  for v_priv in select distinct x.privilege_type
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(pg_catalog.acldefault('r',c.relowner)) x
    where c.oid='public.beta_feedback'::regclass loop
    if pg_catalog.has_table_privilege('anon','public.beta_feedback',v_priv) then
      raise exception 'anonymous_feedback_privilege_remains' using errcode='42501';
    end if;
    if v_priv not in ('SELECT','INSERT')
      and pg_catalog.has_table_privilege('authenticated','public.beta_feedback',v_priv) then
      raise exception 'excess_feedback_privilege_remains' using errcode='42501';
    end if;
  end loop;
  foreach v_priv in array array['SELECT','INSERT','UPDATE','REFERENCES'] loop
    if pg_catalog.has_any_column_privilege('anon','public.beta_feedback',v_priv)
      or (v_priv in ('UPDATE','REFERENCES') and
        pg_catalog.has_any_column_privilege('authenticated','public.beta_feedback',v_priv)) then
      raise exception 'excess_feedback_column_privilege_remains' using errcode='42501';
    end if;
  end loop;
  if not pg_catalog.has_table_privilege('authenticated','public.beta_feedback','SELECT')
    or not pg_catalog.has_table_privilege('authenticated','public.beta_feedback','INSERT') then
    raise exception 'required_feedback_privilege_missing' using errcode='42501';
  end if;
end;
$$;
commit;
