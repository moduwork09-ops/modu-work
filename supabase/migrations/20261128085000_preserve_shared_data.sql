begin;
set local lock_timeout = '5s';

alter table public.shared_events
  drop constraint shared_events_created_by_fkey,
  alter column created_by drop not null,
  add foreign key (created_by) references public.profiles(id) on delete set null;

-- Preserve groups with remaining third-party records in place and prevent re-entry.
alter table public.together_spaces alter column created_by drop not null;
create function public.reject_frozen_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.together_spaces where id=new.space_id and created_by is not null for share;
  if not found then raise exception 'Group is closed' using errcode='42501'; end if;
  return new;
end;
$$;
revoke all on function public.reject_frozen_membership() from public,anon,authenticated,service_role;
create trigger reject_frozen_membership before insert or update of space_id,role,status
on public.together_memberships for each row execute function public.reject_frozen_membership();

-- Existing consumed codes already have a timestamp. Keep it when the recipient leaves.
alter table public.shift_preset_shares
  drop constraint shift_preset_shares_check,
  add constraint claimed_identity_requires_timestamp check (claimed_by is null or claimed_at is not null);

-- Older single-use codes can predate the receipt table. Preserve the original
-- consumption timestamp before their source or claimant can be disconnected.
insert into public.shift_preset_share_claims(share_id,user_id,claimed_at)
select id,claimed_by,claimed_at from public.shift_preset_shares
where mode='single' and claimed_by is not null and claimed_by<>created_by
on conflict (share_id,user_id) do nothing;

-- Separate the recipient's receipt identity from the lifetime of its source.
alter table public.shift_preset_share_claims
  drop constraint shift_preset_share_claims_pkey,
  add column receipt_id uuid default gen_random_uuid() primary key,
  add unique (share_id, user_id),
  drop constraint shift_preset_share_claims_share_id_fkey,
  alter column share_id drop not null,
  add foreign key (share_id) references public.shift_preset_shares(id) on delete set null;

alter table public.preset_verifications
  drop constraint preset_verifications_pkey,
  add column receipt_id uuid default gen_random_uuid() primary key,
  add unique (preset_id, user_id),
  drop constraint preset_verifications_preset_id_fkey,
  alter column preset_id drop not null,
  add foreign key (preset_id) references public.shift_presets(id) on delete set null,
  drop constraint preset_verifications_share_id_fkey,
  alter column share_id drop not null,
  add foreign key (share_id) references public.shift_preset_shares(id) on delete set null;

create or replace function public.update_shared_event(
  p_space_id uuid,
  p_event_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_memo text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_created_by uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_space_id is null or p_event_id is null then
    raise exception 'Invalid shared event identity' using errcode = '22023';
  end if;
  if public.is_together_member(p_space_id) is not true then
    raise exception 'Active membership required' using errcode = '42501';
  end if;

  select created_by into v_created_by
  from public.shared_events
  where id = p_event_id and space_id = p_space_id
  for update;

  if not found then
    raise exception 'Shared event not found' using errcode = 'P0002';
  end if;
  if v_created_by is distinct from v_user_id
     and (v_created_by is not null or public.is_together_owner(p_space_id) is not true) then
    raise exception 'Shared event management denied' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 100
    or p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'Invalid shared event input' using errcode = '22023';
  end if;

  update public.shared_events
  set title = btrim(p_title),
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      memo = nullif(btrim(p_memo), ''),
      updated_at = now()
  where id = p_event_id and space_id = p_space_id;
end;
$$;

create or replace function public.delete_shared_event(p_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  event_space uuid;
  author uuid;
begin
  if caller is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select space_id,created_by into event_space,author
    from public.shared_events where id=p_event_id
      and public.is_together_member(space_id) is true for update;
  if not found or (author is distinct from caller
      and (author is not null or public.is_together_owner(event_space) is not true)) then
    raise exception 'Shared event management denied' using errcode='42501';
  end if;
  delete from public.shared_events where id=p_event_id and space_id=event_space;
end;
$$;

create or replace function public.resolve_shift_preset_share(p_code text)
returns table(id uuid, name text, organization_name text, payload jsonb, code text, mode text, claimed_by_current_user boolean)
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid(); v_share public.shift_preset_shares;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_share from public.shift_preset_shares s where s.code=upper(btrim(p_code)) and s.revoked_at is null;
  if not found then raise exception 'Share not found' using errcode='PT404'; end if;
  if v_share.mode='single' and v_share.claimed_at is not null and v_share.claimed_by is distinct from v_user and v_share.created_by<>v_user then raise exception 'Share already claimed' using errcode='PT409'; end if;
  return query select p.id,p.name,p.organization_name,p.payload,v_share.code,v_share.mode,coalesce(v_share.claimed_by=v_user,false) from public.shift_presets p where p.id=v_share.preset_id and p.revoked_at is null;
  if not found then raise exception 'Share not found' using errcode='PT404'; end if;
end; $$;

create or replace function public.claim_shift_preset_share(p_code text)
returns table(id uuid, name text, organization_name text, payload jsonb, code text, mode text, claimed_by_current_user boolean)
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid(); v_share public.shift_preset_shares;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_share from public.shift_preset_shares s where s.code=pg_catalog.upper(pg_catalog.btrim(p_code)) and s.revoked_at is null for update;
  if not found then raise exception 'Share not found' using errcode='PT404'; end if;
  if v_share.mode='single' and v_share.created_by=v_user then raise exception 'Share creator cannot claim own code' using errcode='42501'; end if;
  if v_share.mode='single' and v_share.claimed_at is null then update public.shift_preset_shares set claimed_by=v_user,claimed_at=now() where shift_preset_shares.id=v_share.id;
  elsif v_share.mode='single' and v_share.claimed_by is distinct from v_user then raise exception 'Share already claimed' using errcode='PT409'; end if;
  return query select p.id,p.name,p.organization_name,p.payload,v_share.code,v_share.mode,true from public.shift_presets p where p.id=v_share.preset_id and p.revoked_at is null;
  if not found then raise exception 'Share not found' using errcode='PT404'; end if;
  if v_share.created_by<>v_user then
    insert into public.shift_preset_share_claims(share_id,user_id) values(v_share.id,v_user) on conflict do nothing;
  end if;
end; $$;

create or replace function public.confirm_shift_preset_application(p_code text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_user uuid := auth.uid(); v_share public.shift_preset_shares;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_share from public.shift_preset_shares s where s.code=pg_catalog.upper(pg_catalog.btrim(p_code)) and s.revoked_at is null;
  if not found or v_share.created_by=v_user then raise exception 'Valid colleague share required' using errcode='42501'; end if;
  if not exists(select 1 from public.shift_preset_share_claims c where c.share_id=v_share.id and c.user_id=v_user)
    or not exists(select 1 from public.shift_presets p where p.id=v_share.preset_id and p.revoked_at is null)
    or (v_share.mode='single' and v_share.claimed_by is distinct from v_user) then raise exception 'Claim required' using errcode='42501'; end if;
  insert into public.preset_verifications(preset_id,user_id,share_id) values(v_share.preset_id,v_user,v_share.id)
  on conflict(preset_id,user_id) do nothing;
  return true;
end; $$;

revoke execute on function public.update_shared_event(uuid,uuid,text,timestamptz,timestamptz,text), public.delete_shared_event(uuid),
  public.resolve_shift_preset_share(text), public.claim_shift_preset_share(text), public.confirm_shift_preset_application(text) from public, anon;
grant execute on function public.update_shared_event(uuid,uuid,text,timestamptz,timestamptz,text), public.delete_shared_event(uuid),
  public.resolve_shift_preset_share(text), public.claim_shift_preset_share(text), public.confirm_shift_preset_application(text) to authenticated, service_role;
commit;
