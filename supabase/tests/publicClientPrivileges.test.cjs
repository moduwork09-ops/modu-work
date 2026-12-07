const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.env.PGLITE_MODULE_PATH || '@electric-sql/pglite');
const migration = fs.readFileSync(path.join(__dirname, '../migrations/20261129090000_harden_public_client_privileges.sql'), 'utf8').replace(/^\uFEFF/, '');
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const G = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const H = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const tables = ['beta_feedback', 'profiles', 'share_policies', 'shared_event_participants', 'shared_events', 'together_spaces'];
const functions = ['create_together_space(text,text)', 'is_together_owner(uuid)', 'rename_together_space(uuid,text)', 'revoke_together_invitation(uuid)'];
let passed = 0;
async function fixture() {
  const db = new PGlite();
  // Synthetic baseline using audited column/FK/ACL/RLS contracts. Missing
  // production RPC source is represented by minimal fixtures, NOT certified as
  // production behavior. update_together_space/update_shared_event and feedback
  // DDL below use the real repository migrations (matching audited body hashes).
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create schema references_probe authorization authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to anon,authenticated,service_role;
    create table auth.users(id uuid primary key);
    create table public.profiles(id uuid primary key references auth.users on delete cascade);
    create table public.together_spaces(id uuid primary key default gen_random_uuid(),name text,type text,created_by uuid not null references profiles on delete cascade);
    create table public.together_memberships(id uuid primary key default gen_random_uuid(),space_id uuid references together_spaces on delete cascade,user_id uuid references profiles on delete cascade,role text,status text default 'active',unique(space_id,user_id));
    create table public.together_invitations(id uuid primary key,space_id uuid references together_spaces on delete cascade,created_by uuid references profiles on delete cascade,status text);
    create table public.shared_events(id uuid primary key default gen_random_uuid(),space_id uuid references together_spaces on delete cascade,created_by uuid not null references profiles on delete cascade,title text,starts_at timestamptz,ends_at timestamptz,memo text,updated_at timestamptz default now());
    create table public.shared_event_participants(id uuid primary key default gen_random_uuid(),event_id uuid references shared_events on delete cascade,user_id uuid references profiles on delete cascade);
    create table public.share_policies(id uuid primary key default gen_random_uuid(),space_id uuid references together_spaces on delete cascade,owner_user_id uuid references profiles on delete cascade);
    create function public.is_together_member(p_space_id uuid) returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.together_memberships where space_id=p_space_id and user_id=auth.uid() and status='active')
    $$;
    create function public.is_together_owner(p_space_id uuid) returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.together_memberships where space_id=p_space_id and user_id=auth.uid() and status='active' and role='owner')
    $$;
    create function public.create_together_space(p_name text,p_type text) returns uuid language plpgsql security definer set search_path='' as $$
    declare v_id uuid;
    begin
      if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
      insert into public.together_spaces(name,type,created_by) values(p_name,p_type,auth.uid()) returning id into v_id;
      insert into public.together_memberships(space_id,user_id,role) values(v_id,auth.uid(),'owner'); return v_id;
    end; $$;
    create function public.rename_together_space(p_space_id uuid,p_name text) returns void language plpgsql security definer set search_path='' as $$
    begin
      if not public.is_together_owner(p_space_id) then raise exception 'Owner required' using errcode='42501'; end if;
      update public.together_spaces set name=p_name where id=p_space_id;
    end; $$;
    create function public.revoke_together_invitation(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
    begin
      if not exists(select 1 from public.together_invitations i where i.id=p_id and public.is_together_owner(i.space_id)) then raise exception 'Owner required' using errcode='42501'; end if;
      update public.together_invitations set status='revoked' where id=p_id;
    end; $$;
    create function public.create_shared_event(p_space_id uuid,p_title text) returns uuid language plpgsql security definer set search_path='' as $$
    declare v_id uuid;
    begin
      if not public.is_together_member(p_space_id) then raise exception 'Member required' using errcode='42501'; end if;
      insert into public.shared_events(space_id,created_by,title,starts_at,ends_at) values(p_space_id,auth.uid(),p_title,'2026-11-29 01:00+00','2026-11-29 02:00+00') returning id into v_id;
      return v_id;
    end; $$;
    create function public.delete_shared_event(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
    begin
      if not exists(select 1 from public.shared_events e where e.id=p_id and e.created_by=auth.uid() and public.is_together_member(e.space_id)) then raise exception 'Creator required' using errcode='42501'; end if;
      delete from public.shared_events where id=p_id;
    end; $$;
    alter table profiles enable row level security;
    alter table together_spaces enable row level security;
    alter table together_memberships enable row level security;
    alter table together_invitations enable row level security;
    alter table shared_events enable row level security;
    alter table shared_event_participants enable row level security;
    alter table share_policies enable row level security;
    create policy profiles_select_own on profiles for select to authenticated using(id=auth.uid());
    create policy spaces_select_member on together_spaces for select to authenticated using(public.is_together_member(id));
    create policy memberships_select_member on together_memberships for select to authenticated using(public.is_together_member(space_id));
    create policy invitations_select_owner on together_invitations for select to authenticated using(public.is_together_owner(space_id));
    create policy events_select_member on shared_events for select to authenticated using(public.is_together_member(space_id));
    create policy participants_select_member on shared_event_participants for select to authenticated using(exists(select 1 from shared_events e where e.id=event_id and public.is_together_member(e.space_id)));
    create policy shares_select_member on share_policies for select to authenticated using(public.is_together_member(space_id));
  `);
  await db.exec(fs.readFileSync(path.join(__dirname, '../migrations/20260925140527_add_beta_feedback.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../migrations/20260828130000_add_update_together_space.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../migrations/20261013130000_update_shared_event.sql'), 'utf8'));
  await db.exec(`grant all on all tables in schema public to service_role;
    grant all on table ${tables.map(t => `public.${t}`).join(',')} to public,anon,authenticated;
    grant select on together_memberships,together_invitations to authenticated;
    grant update(message),references(user_id) on beta_feedback to public,anon,authenticated;
    revoke execute on function public.create_shared_event(uuid,text),public.delete_shared_event(uuid) from public,anon;
    grant execute on all functions in schema public to authenticated,service_role;
    insert into auth.users values('${A}'),('${B}'); insert into profiles values('${A}'),('${B}');
    insert into together_spaces values('${G}','A group','friend','${A}'),('${H}','B group','friend','${B}');
    insert into together_memberships(space_id,user_id,role) values('${G}','${A}','owner'),('${H}','${B}','owner');
    insert into together_invitations values('${G}','${G}','${A}','active'),('${H}','${H}','${B}','active');`);
  return db;
}
async function snapshot(db) {
  return (await db.query(`select
    (select jsonb_agg(to_jsonb(p) order by p.oid) from pg_policy p) policies,
    (select jsonb_agg(jsonb_build_array(c.oid,c.relrowsecurity,c.relforcerowsecurity) order by c.oid) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r') rls,
    (select jsonb_agg(jsonb_build_array(p.oid,p.prosrc,p.prosecdef,p.proconfig,p.proowner) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') functions,
    (select jsonb_agg(to_jsonb(d) order by d.oid) from pg_default_acl d) defaults,
    (select jsonb_agg(to_jsonb(t) order by t.oid) from pg_trigger t) triggers
  `)).rows[0];
}
async function scenario(db, name, action) {
  await db.exec(`begin; set local request.jwt.claim.sub='${A}'; set local role authenticated;`);
  try { await action(); passed++; console.log('PASS', name); }
  finally { await db.exec('rollback'); }
}
async function denied(db, sql, params = []) {
  await db.exec('savepoint denied');
  await assert.rejects(() => db.query(sql, params), error => error.code === '42501');
  await db.exec('rollback to savepoint denied');
}
async function run() {
  const db = await fixture();
  try {
    const before = await snapshot(db);
    assert.equal((await db.query("select has_table_privilege('anon','beta_feedback','TRUNCATE') yes")).rows[0].yes,true);
    await db.exec(migration);
    assert.deepEqual(await snapshot(db), before, 'RLS, function bodies/owners/config, triggers, defaults unchanged');
    passed++; console.log('PASS migration preserves RLS/function/default/trigger definitions');
    await db.exec(migration);
    assert.deepEqual(await snapshot(db), before);
    passed++; console.log('PASS reapplication is idempotent');
    await scenario(db, 'effective TRUNCATE removed from every public table for both client roles', async () => {
      const result = await db.query(`select c.relname,r.rolname from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join pg_roles r where n.nspname='public' and c.relkind in ('r','p') and r.rolname in ('anon','authenticated') and has_table_privilege(r.oid,c.oid,'TRUNCATE')`);
      assert.equal(result.rows.length,0);
      for (const role of ['anon','authenticated']) {
        await db.exec(`set local role ${role}`);
        for (const table of tables) await denied(db, `truncate public.${table}`);
      }
    });
    await scenario(db, 'PUBLIC and independent feedback column ACLs removed', async () => {
      const result = await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a where n.nspname='public' and a.grantee=0 and (a.privilege_type='TRUNCATE' or c.relname='beta_feedback')`);
      assert.equal(result.rows.length,0);
      assert.equal((await db.query(`select count(*)::int n from pg_attribute a cross join lateral aclexplode(a.attacl) x where a.attrelid='beta_feedback'::regclass and (x.grantee=0 or x.grantee in (select oid from pg_roles where rolname in ('anon','authenticated')))`)).rows[0].n,0);
    });
    await scenario(db, 'anon denied all four RPCs even with a forged subject', async () => {
      await db.exec('set local role anon');
      for (const sql of ["select create_together_space('x','friend')",`select is_together_owner('${G}')`,`select rename_together_space('${G}','x')`,`select revoke_together_invitation('${G}')`]) await denied(db,sql);
    });
    await scenario(db, 'authenticated owner helper remains usable directly and through RLS', async () => {
      assert.equal((await db.query('select is_together_owner($1) yes',[G])).rows[0].yes,true);
      assert.deepEqual((await db.query('select id from together_invitations')).rows,[{id:G}]);
    });
    await scenario(db, 'authenticated group creation fixture still works', async () => {
      const id=(await db.query("select create_together_space('new','friend') id")).rows[0].id;
      assert.equal((await db.query('select count(*)::int n from together_spaces where id=$1',[id])).rows[0].n,1);
    });
    await scenario(db, 'real update_together_space uses definer helper after revoke', async () => {
      await db.query("select update_together_space($1,'renamed','family')",[G]);
      assert.equal((await db.query('select name from together_spaces where id=$1',[G])).rows[0].name,'renamed');
      await denied(db,"select update_together_space($1,'bad','family')",[H]);
    });
    await scenario(db, 'legacy rename and invitation revocation fixtures remain self-scoped', async () => {
      await db.query("select rename_together_space($1,'legacy')",[G]);
      await db.query('select revoke_together_invitation($1)',[G]);
      await denied(db,"select rename_together_space($1,'bad')",[H]);
      await denied(db,'select revoke_together_invitation($1)',[H]);
    });
    await scenario(db, 'shared event CRUD with real update RPC and unchanged member RLS', async () => {
      const id=(await db.query("select create_shared_event($1,'event') id",[G])).rows[0].id;
      assert.equal((await db.query('select title from shared_events where id=$1',[id])).rows[0].title,'event');
      await db.query("select update_shared_event($1,$2,'updated','2026-11-29 03:00+00','2026-11-29 04:00+00',null)",[G,id]);
      assert.equal((await db.query('select title from shared_events where id=$1',[id])).rows[0].title,'updated');
      await db.exec(`set local request.jwt.claim.sub='${B}'`);
      assert.equal((await db.query('select count(*)::int n from shared_events where id=$1',[id])).rows[0].n,0);
      await denied(db,"select update_shared_event($1,$2,'bad','2026-11-29 03:00+00','2026-11-29 04:00+00',null)",[G,id]);
      await denied(db,'select delete_shared_event($1)',[id]);
      await db.exec(`set local request.jwt.claim.sub='${A}'`);
      await db.query('select delete_shared_event($1)',[id]);
      assert.equal((await db.query('select count(*)::int n from shared_events where id=$1',[id])).rows[0].n,0);
    });
    await scenario(db, 'feedback INSERT/SELECT works and other account rows stay invisible', async () => {
      await db.query("insert into beta_feedback(user_id,category,screen,message) values($1,'bug','my','test')",[A]);
      assert.equal((await db.query('select count(*)::int n from beta_feedback')).rows[0].n,1);
      await denied(db,"insert into beta_feedback(user_id,category,screen,message) values($1,'bug','my','spoof')",[B]);
      await db.exec(`set local request.jwt.claim.sub='${B}'`);
      assert.equal((await db.query('select count(*)::int n from beta_feedback')).rows[0].n,0);
    });
    await scenario(db, 'feedback UPDATE/DELETE/TRUNCATE/REFERENCES denied to authenticated', async () => {
      for(const sql of ["update beta_feedback set message='bad'",'delete from beta_feedback','truncate beta_feedback', 'create table references_probe.stolen_reference(user_id uuid references public.beta_feedback(id))']) await denied(db,sql);
    });
    await scenario(db, 'anon has no feedback table or column access', async () => {
      await db.exec('set local role anon');
      for(const sql of ['select message from beta_feedback',`insert into beta_feedback(user_id,category,screen,message) values('${A}','bug','my','bad')`,"update beta_feedback set message='bad'",'delete from beta_feedback','truncate beta_feedback']) await denied(db,sql);
    });
    await scenario(db, 'service role retains RPC and feedback maintenance privileges', async () => {
      for(const fn of functions) assert.equal((await db.query("select has_function_privilege('service_role',$1,'EXECUTE') yes",[fn])).rows[0].yes,true);
      for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) assert.equal((await db.query("select has_table_privilege('service_role','beta_feedback',$1) yes",[privilege])).rows[0].yes,true);
    });
    await db.exec(fs.readFileSync(path.join(__dirname, 'publicClientPrivileges.verify.sql'), 'utf8').replace(/^\uFEFF/, ''));
    console.log('PASS read-only verification SQL syntax');
  } finally { await db.close(); }
  for(const [name,setup,pattern] of [
    ['inherited TRUNCATE aborts and rolls back all ACL changes',"create role inherited_acl; grant inherited_acl to anon; grant truncate on profiles to inherited_acl",/client_truncate_privilege_remains/],
    ['inherited anon EXECUTE aborts and rolls back all ACL changes',"create role inherited_acl; grant inherited_acl to anon; grant execute on function public.is_together_owner(uuid) to inherited_acl",/anonymous_rpc_execute_remains/],
    ['inherited feedback column access aborts and rolls back',"create role inherited_acl; grant inherited_acl to anon; grant update(message) on beta_feedback to inherited_acl",/excess_feedback_column_privilege_remains/],
    ['another public table with TRUNCATE fails closed without changing it',"create table public.unreviewed(id integer); grant truncate on unreviewed to anon",/client_truncate_privilege_remains/]
  ]) {
    const db=await fixture();
    try {
      await db.exec(setup);
      await assert.rejects(()=>db.exec(migration),pattern);
      await db.exec('rollback');
      assert.equal((await db.query("select has_table_privilege('anon','beta_feedback','TRUNCATE') yes")).rows[0].yes,true);
      assert.equal((await db.query("select has_function_privilege('anon','is_together_owner(uuid)','EXECUTE') yes")).rows[0].yes,true);
      passed++; console.log('PASS',name);
    } finally { await db.close(); }
  }
  console.log(`${passed} security ACL scenarios passed (synthetic database; no production access)`);
}
run().catch(error=>{ console.error(error); process.exitCode=1; });
