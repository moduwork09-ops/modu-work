begin;

-- Private row-aware cascade audit. It does not grant a client any delete privilege.
create function public.assert_account_deletion_cascade(p_root regclass, p_id uuid, p_user uuid, p_conflict text)
returns oid[] language plpgsql security invoker set search_path = '' as $$
declare
  v_row record; v_exists boolean; v_foreign boolean; v_owner text;
  v_reachable oid[] := array[]::oid[];
  v_from text;
  v_owners jsonb := '{"profiles":"id","together_memberships":"user_id","together_invitations":"created_by","shared_events":"created_by","shared_event_participants":"user_id","share_policies":"owner_user_id","user_day_off_projections":"user_id","user_day_off_sync_state":"user_id","user_availability_projections":"user_id","user_availability_sync_state":"user_id","user_shift_schedule_projections":"user_id","user_shift_schedule_sync_state":"user_id","shift_presets":"created_by","shift_preset_candidates":"created_by","shift_preset_shares":"created_by","shift_preset_share_claims":"user_id","preset_verifications":"user_id","beta_feedback":"user_id","user_push_tokens":"user_id","user_entitlements":"user_id","entitlement_code_redemptions":"user_id"}'::jsonb;
begin
  if auth.uid() is distinct from p_user then raise exception 'account_changed' using errcode='42501'; end if;
  select pg_catalog.format('%I.%I as d0', n.nspname,c.relname) into v_from
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where c.oid=p_root;
  -- Walk all FKs affected by CASCADE, including SET NULL/RESTRICT leaves. Build
  -- row-aware joins, so a cascade can never silently delete somebody else's row.
  for v_row in
    with recursive paths(relid, seen, depth, joins, action, cycle) as (
      select p_root::oid, array[p_root::oid], 0,
        v_from collate "C", 'c'::"char", false
      union all
      select c.conrelid, p.seen || c.conrelid, p.depth+1,
        p.joins || pg_catalog.format(' join %I.%I as d%s on %s', n.nspname, t.relname,p.depth+1,
          (select pg_catalog.string_agg(pg_catalog.format('d%s.%I = d%s.%I',p.depth+1,a.attname,p.depth,b.attname),' and ' order by k.i)
           from pg_catalog.generate_subscripts(c.conkey,1) as k(i)
           join pg_catalog.pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[k.i]
           join pg_catalog.pg_attribute b on b.attrelid=c.confrelid and b.attnum=c.confkey[k.i])),
        c.confdeltype, c.conrelid=any(p.seen)
      from paths p join pg_catalog.pg_constraint c on c.confrelid=p.relid and c.contype='f'
      join pg_catalog.pg_class t on t.oid=c.conrelid join pg_catalog.pg_namespace n on n.oid=t.relnamespace
      where p.action='c' and not p.cycle
    )
    select p.*,n.nspname,t.relname from paths p join pg_catalog.pg_class t on t.oid=p.relid
      join pg_catalog.pg_namespace n on n.oid=t.relnamespace where p.depth>0
  loop
    if v_row.action='c' then v_reachable := pg_catalog.array_append(v_reachable,v_row.relid); end if;
    execute 'select exists(select 1 from ' || v_row.joins || ' where d0.id=$1)' into v_exists using p_id;
    if not v_exists then continue; end if;
    if v_row.cycle or v_row.action <> 'c' then
      raise exception 'deletion_contract_unverified' using errcode='P0001';
    end if;
    if v_row.nspname='auth' then continue; end if;
    v_owner := v_owners->>v_row.relname;
    if v_row.nspname <> 'public' or v_owner is null then
      raise exception 'deletion_contract_unverified' using errcode='P0001';
    end if;
    execute 'select exists(select 1 from ' || v_row.joins || pg_catalog.format(' where d0.id=$1 and d%s.%I is distinct from $2)',v_row.depth,v_owner)
      into v_foreign using p_id, p_user;
    if v_foreign then raise exception '%', p_conflict using errcode='P0001'; end if;
    if exists(select 1 from pg_catalog.pg_trigger where tgrelid=v_row.relid and not tgisinternal and tgenabled<>'D' and (tgtype::integer & 8) <> 0
      and not (tgrelid='public.shared_events'::regclass and tgname='together_shared_event_push_enqueue'
        and tgfoid is not distinct from pg_catalog.to_regprocedure('public.enqueue_together_shared_event_push()'))) then
      raise exception 'deletion_contract_unverified' using errcode='P0001';
    end if;
  end loop;


  return v_reachable;
end;
$$;
revoke all on function public.assert_account_deletion_cascade(regclass,uuid,uuid,text) from public,anon,authenticated,service_role;

-- A database transaction avoids the partial-delete gap between an Edge Function
-- deleting public data and the Auth Admin API deleting the identity. No admin key
-- is shipped to the client. PostgREST validates JWTs before calling this RPC.
create function public.delete_my_account(p_expected_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row record;
  v_exists boolean;
  v_foreign boolean;
  v_owner text;
  v_rel oid;
  v_missing boolean;
  v_group record; v_plan record; v_next uuid; v_preset record;
  v_solo uuid[] := array[]::uuid[];
  v_frozen uuid[] := array[]::uuid[];
  v_transfers jsonb := '[]'::jsonb;
  v_reachable oid[] := array[]::oid[];
  -- Only these personal ownership contracts have evidence in the repository.
  v_owners jsonb := '{"profiles":"id","user_day_off_projections":"user_id","user_day_off_sync_state":"user_id","user_availability_projections":"user_id","user_availability_sync_state":"user_id","user_shift_schedule_projections":"user_id","user_shift_schedule_sync_state":"user_id","shift_presets":"created_by","shift_preset_candidates":"created_by","shift_preset_shares":"created_by","shift_preset_share_claims":"user_id","preset_verifications":"user_id","beta_feedback":"user_id","user_push_tokens":"user_id","user_entitlements":"user_id","entitlement_code_redemptions":"user_id"}'::jsonb;
begin
  if v_user is null or auth.jwt()->>'role' is distinct from 'authenticated' then
    raise exception 'Authentication required' using errcode='28000';
  end if;
  if p_expected_user_id is null or p_expected_user_id <> v_user then
    raise exception 'account_changed' using errcode='42501';
  end if;

  -- Freeze FK descendants plus shared relations/outbox while checking. This is
  -- intentionally conservative until the initial schema has been versioned.
  -- Deterministic order and a short lock timeout make contention retryable.
  perform pg_catalog.set_config('lock_timeout', '5s', true);
  for v_row in
    with recursive linked(relid) as (
      select 'auth.users'::regclass::oid
      union
      select c.conrelid from pg_catalog.pg_constraint c join linked l on c.confrelid=l.relid where c.contype='f'
    )
    select c.oid, n.nspname, c.relname from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and (c.oid in (select relid from linked)
      or (n.nspname='public' and (v_owners ? c.relname or c.relname in ('together_spaces','together_memberships','shared_events','shared_event_participants','share_policies','together_invitations','together_shared_event_push_outbox'))))
    order by c.oid
  loop
    execute pg_catalog.format('lock table %I.%I in share row exclusive mode', v_row.nspname,v_row.relname);
  end loop;

  perform 1 from auth.users where id=v_user for update;
  v_missing := not found;
  if pg_catalog.to_regclass('public.profiles') is null then
    raise exception 'deletion_contract_unverified' using errcode='P0001';
  end if;

  -- Confirmed policy; only approved columns/roles are used. No base-schema DDL
  -- or change to RLS/creator permissions is guessed in this migration.
  foreach v_owner in array array['together_spaces','together_memberships','shared_events','shared_event_participants','share_policies','together_invitations','shift_presets','shift_preset_shares','shift_preset_share_claims','preset_verifications'] loop
    if pg_catalog.to_regclass('public.' || v_owner) is null then
      raise exception 'deletion_contract_unverified' using errcode='P0001';
    end if;
  end loop;
  -- Unknown application triggers must be reviewed before ownership updates/deletes.
  if exists(select 1 from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid=t.tgrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('together_spaces','together_memberships','shared_event_participants','share_policies','shift_presets','shift_preset_shares',
        'together_invitations','shared_events','shift_preset_share_claims','preset_verifications')
      and not t.tgisinternal and t.tgenabled<>'D' and (t.tgtype::integer & (8|16))<>0
      and not (c.relname='shared_events' and t.tgname='together_shared_event_push_enqueue'
        and t.tgfoid is not distinct from pg_catalog.to_regprocedure('public.enqueue_together_shared_event_push()'))
      and not (c.relname='together_memberships' and t.tgname='reject_frozen_membership'
        and t.tgfoid='public.reject_frozen_membership()'::regprocedure)) then
    raise exception 'deletion_contract_unverified' using errcode='P0001';
  end if;

  for v_row in select id from public.together_invitations where created_by=v_user order by id loop
    perform public.assert_account_deletion_cascade('public.together_invitations'::regclass,v_row.id,v_user,'deletion_foreign_data_conflict');
  end loop;
  delete from public.together_invitations where created_by=v_user;

  for v_group in select g.id,g.created_by from public.together_spaces g
    where g.created_by=v_user or exists(select 1 from public.together_memberships m where m.space_id=g.id and m.user_id=v_user and m.role='owner')
    order by g.id for update
  loop
    if v_group.created_by is distinct from v_user
      or (select count(*) from public.together_memberships where space_id=v_group.id and user_id=v_user and role='owner' and status='active')<>1
      or exists(select 1 from public.together_memberships where space_id=v_group.id and user_id<>v_user and role='owner') then
      raise exception 'deletion_group_successor_conflict' using errcode='P0001';
    end if;
    -- Eligible successor: active ordinary member with a real remaining account.
    -- Oldest joined_at wins, then UUID ascending; NULL dates sort last.
    select m.user_id into v_next from public.together_memberships m
      join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id
      where m.space_id=v_group.id and m.user_id<>v_user and m.role='member' and m.status='active'
      order by m.joined_at asc nulls last,m.user_id asc limit 1 for update of m;
    if v_next is not null then
      v_transfers := v_transfers || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('space_id',v_group.id,'successor',v_next));
    elsif exists(select 1 from public.together_memberships where space_id=v_group.id and user_id<>v_user) then
      v_frozen := array_append(v_frozen,v_group.id);
    else
      begin
        perform public.assert_account_deletion_cascade('public.together_spaces'::regclass,v_group.id,v_user,'deletion_single_group_foreign_data_conflict');
        v_solo := array_append(v_solo,v_group.id);
      exception when sqlstate 'P0001' then
        if sqlerrm <> 'deletion_single_group_foreign_data_conflict' then raise; end if;
        v_frozen := array_append(v_frozen,v_group.id);
      end;
    end if;
  end loop;

  update public.shared_events set created_by=null
    where created_by=v_user and not (space_id=any(v_solo));
  update public.shift_preset_shares set claimed_by=null where claimed_by=v_user;
  update public.shift_preset_share_claims c set share_id=null
    from public.shift_preset_shares s where c.share_id=s.id and s.created_by=v_user;
  update public.preset_verifications v set share_id=null
    from public.shift_preset_shares s where v.share_id=s.id and s.created_by=v_user;
  update public.preset_verifications v set preset_id=null
    from public.shift_presets p where v.preset_id=p.id and p.created_by=v_user;
  for v_preset in select id from public.shift_presets where created_by=v_user order by id for update loop
    perform public.assert_account_deletion_cascade('public.shift_presets'::regclass,v_preset.id,v_user,'deletion_preset_reference_conflict');
  end loop;

  for v_plan in select value from pg_catalog.jsonb_array_elements(v_transfers) loop
    v_next := (v_plan.value->>'successor')::uuid;
    update public.together_memberships set role='member'
      where space_id=(v_plan.value->>'space_id')::uuid and user_id=v_user and role='owner' and status='active';
    if not found then raise exception 'deletion_group_successor_conflict'; end if;
    update public.together_memberships set role='owner'
      where space_id=(v_plan.value->>'space_id')::uuid and user_id=v_next and role='member' and status='active';
    if not found then raise exception 'deletion_group_successor_conflict'; end if;
    update public.together_spaces set created_by=v_next where id=(v_plan.value->>'space_id')::uuid and created_by=v_user;
    if not found then raise exception 'deletion_group_successor_conflict'; end if;
  end loop;
  update public.together_spaces set created_by=null where id=any(v_frozen) and created_by=v_user;
  delete from public.together_spaces where id=any(v_solo) and created_by=v_user;
  -- Ordinary members leave automatically. These predicates touch only A's links;
  -- other authors' events and other members' participation/settings stay intact.
  delete from public.shared_event_participants where user_id=v_user;
  delete from public.share_policies where owner_user_id=v_user;
  delete from public.together_memberships where user_id=v_user;

  -- Revoke before deleting originals. Only code/candidate rows whose ownership
  -- and cascades were checked above may be removed; materialized copies have no FK.
  update public.shift_presets set revoked_at=pg_catalog.now(),visibility='unlisted' where created_by=v_user;
  update public.shift_preset_shares set revoked_at=pg_catalog.now() where created_by=v_user;
  delete from public.shift_presets where created_by=v_user;

  v_reachable := public.assert_account_deletion_cascade('auth.users'::regclass,v_user,v_user,'deletion_foreign_data_conflict');

  -- Detect a missing cascade rather than reporting success with orphaned personal data.
  for v_row in select key as name,value as owner_column from pg_catalog.jsonb_each_text(v_owners) loop
    v_rel := pg_catalog.to_regclass('public.' || v_row.name);
    if v_rel is null then continue; end if;
    execute pg_catalog.format('select exists(select 1 from public.%I where %I=$1)',v_row.name,v_row.owner_column)
      into v_exists using v_user;
    if v_exists and not (v_rel=any(v_reachable)) then
      raise exception 'deletion_contract_unverified' using errcode='P0001';
    end if;
  end loop;

  -- Unknown user-linked tables without an FK also require a schema review.
  for v_row in
    select distinct c.oid,n.nspname,c.relname,a.attname from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
    where n.nspname='public' and c.relkind in ('r','p') and not (v_owners ? c.relname)
      and c.relname <> 'together_shared_event_push_outbox'
      and a.attname in ('user_id','owner_user_id','created_by','actor_id','claimed_by')
  loop
    execute pg_catalog.format('select exists(select 1 from %I.%I where %I::text=$1)',v_row.nspname,v_row.relname,v_row.attname)
      into v_exists using v_user::text;
    if v_exists then raise exception 'deletion_contract_unverified' using errcode='P0001'; end if;
  end loop;

  if exists(select 1 from pg_catalog.pg_trigger where tgrelid=pg_catalog.to_regclass('public.together_shared_event_push_outbox')
    and not tgisinternal and tgenabled<>'D' and (tgtype::integer & 8) <> 0) then
    raise exception 'deletion_contract_unverified' using errcode='P0001';
  end if;
  -- Outbox deliberately has no FK. Remove only this user's actor records.
  if pg_catalog.to_regclass('public.together_shared_event_push_outbox') is not null then
    delete from public.together_shared_event_push_outbox where actor_id=v_user;
  end if;
  if v_missing then
    return pg_catalog.jsonb_build_object('status','already_deleted','user_id',v_user);
  end if;
  delete from auth.users where id=v_user;
  if not found then raise exception 'Deletion not confirmed'; end if;
  return pg_catalog.jsonb_build_object('status','deleted','user_id',v_user);
end;
$$;

revoke all on function public.delete_my_account(uuid) from public,anon,authenticated,service_role;
grant execute on function public.delete_my_account(uuid) to authenticated;
comment on function public.delete_my_account(uuid) is 'Atomic self-only deletion with deterministic group succession and preset revocation. Recipient history and ongoing events are preserved.';
commit;
