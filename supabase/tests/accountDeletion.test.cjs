const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const native = process.env.WITHDRAWAL_QA_NATIVE === '1';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const C = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const Q = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const db = native ? require('./withdrawalConcurrency.cjs').database()
  : new (require(process.env.PGLITE_MODULE_PATH || '@electric-sql/pglite').PGlite)();
let passed = 0;
async function scenario(name, action) {
  await db.exec('begin');
  try {
    await db.exec(`insert into auth.users values ('${A}'),('${B}'); insert into public.profiles values ('${A}'),('${B}');
      set request.jwt.claim.sub='${A}'; set request.jwt.claim.role='authenticated';`);
    await action(); passed++; console.log('PASS', name);
  } finally { await db.exec('rollback'); }
}
async function call(expected = A) { return (await db.query('select public.delete_my_account($1) as result', [expected])).rows[0].result; }
async function expectFailure(pattern, action = () => call()) {
  await db.exec('savepoint failure');
  await assert.rejects(action, pattern);
  await db.exec('rollback to savepoint failure; reset role');
  assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n, 2, 'failure retains both accounts');
}
async function run() {
  if (native) await db.start();
  // Isolated schema fixture: baseline DDL is absent from the repo. This validates
  // SQL behavior, not the production project's actual FK/trigger deployment.
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role',current_setting('request.jwt.claim.role',true))$$;
    create table auth.users(id uuid primary key);
    create table auth.identities(id uuid primary key,user_id uuid references auth.users(id) on delete cascade);
    create table public.profiles(id uuid primary key references auth.users(id) on delete cascade);
    create table public.together_spaces(id uuid primary key, created_by uuid not null references public.profiles(id) on delete cascade);
    create table public.together_memberships(id uuid primary key,space_id uuid references together_spaces(id) on delete cascade,user_id uuid references profiles(id) on delete cascade,role text,status text not null default 'active',joined_at timestamptz default '2026-01-01');
    create table public.shared_events(id uuid primary key,space_id uuid references together_spaces(id) on delete cascade,created_by uuid not null references profiles(id) on delete cascade);
    alter table public.shared_events add column title text, add column starts_at timestamptz, add column ends_at timestamptz, add column memo text, add column updated_at timestamptz;
    create table public.shared_event_participants(event_id uuid references shared_events(id) on delete cascade,user_id uuid references profiles(id) on delete cascade);
    create table public.share_policies(space_id uuid references together_spaces(id) on delete cascade,owner_user_id uuid references profiles(id) on delete cascade);
    create table public.together_invitations(id uuid primary key,created_by uuid not null references profiles(id) on delete cascade);
    alter table public.together_invitations add column space_id uuid references together_spaces on delete cascade;
    create table public.shift_presets(id uuid primary key,created_by uuid not null references auth.users(id) on delete cascade,visibility text,revoked_at timestamptz);
    create table public.shift_preset_candidates(id uuid primary key,preset_id uuid references shift_presets(id) on delete cascade,created_by uuid not null references auth.users(id) on delete cascade);
    create table public.shift_preset_shares(id uuid primary key,preset_id uuid references shift_presets(id) on delete cascade,created_by uuid not null references auth.users(id) on delete cascade,claimed_by uuid references auth.users(id) on delete set null,revoked_at timestamptz);
    alter table shift_presets add column name text,add column organization_name text,add column payload jsonb;
    alter table shift_preset_shares add column code text unique,add column mode text,add column claimed_at timestamptz,
      add constraint shift_preset_shares_check check ((claimed_by is null)=(claimed_at is null));
    create function public.is_together_member(uuid) returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.together_memberships where space_id=$1 and user_id=auth.uid() and status='active') $$;
    create function public.is_together_owner(uuid) returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.together_memberships where space_id=$1 and user_id=auth.uid() and status='active' and role='owner') $$;
    create table public.together_shared_event_push_outbox(id uuid primary key,actor_id uuid,title text);
    create table public.entitlement_codes(id uuid primary key,redemption_count integer);
    create table public.preset_requests(normalized_query text primary key,request_count integer);`);
  const owned = ['user_day_off_projections','user_day_off_sync_state','user_availability_projections','user_availability_sync_state','user_shift_schedule_projections','user_shift_schedule_sync_state','beta_feedback','user_push_tokens','user_entitlements','entitlement_code_redemptions'];
  for (const t of owned) await db.exec(`create table public.${t}(id uuid primary key,user_id uuid references auth.users(id) on delete cascade)`);
  await db.exec(`create table public.shift_preset_share_claims(share_id uuid references shift_preset_shares(id) on delete cascade,user_id uuid references auth.users(id) on delete cascade,primary key(share_id,user_id));
    create table public.preset_verifications(preset_id uuid references shift_presets(id) on delete cascade,user_id uuid references auth.users(id) on delete cascade,share_id uuid references shift_preset_shares(id) on delete cascade,primary key(preset_id,user_id));
    revoke all on public.together_memberships from public,anon,authenticated;
    grant select on public.together_memberships to authenticated;`);
  await db.exec("alter table shift_preset_share_claims add column claimed_at timestamptz not null default now()");
  // Pre-migration consumed single-use code with no separate claim row.
  const legacyOwner='00000000-0000-4000-8000-000000000001',legacyUser='00000000-0000-4000-8000-000000000002';
  await db.query('insert into auth.users values($1),($2)',[legacyOwner,legacyUser]);
  await db.query('insert into shift_presets(id,created_by) values($1,$1)',[legacyOwner]);
  await db.query("insert into shift_preset_shares(id,preset_id,created_by,claimed_by,mode,claimed_at) values($1,$1,$1,$2,'single','2026-09-01T00:00:00Z')",[legacyOwner,legacyUser]);
  await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261128085000_preserve_shared_data.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261128090000_add_delete_my_account.sql'),'utf8'));
  assert.deepEqual((await db.query("select user_id,claimed_at='2026-09-01T00:00:00Z'::timestamptz as original_time from shift_preset_share_claims")).rows,[{user_id:legacyUser,original_time:true}]);
  await db.query('delete from auth.users where id=$1',[legacyOwner]);
  assert.deepEqual((await db.query('select user_id,share_id from shift_preset_share_claims')).rows,[{user_id:legacyUser,share_id:null}]);
  await db.query('delete from auth.users where id=$1',[legacyUser]);
  await scenario('anon cannot execute', async () => {
    await db.exec('set local role anon');
    await db.exec('savepoint denied');
    await assert.rejects(() => call(), /permission denied/);
    await db.exec('rollback to savepoint denied; reset role');
  });
  await scenario('missing authenticated claims rejected', async () => {
    await db.exec("set request.jwt.claim.role='anon'"); await expectFailure(/Authentication required/);
  });
  await scenario('authenticated user cannot target B', async () => {
    await db.exec('set local role authenticated'); await expectFailure(/account_changed/,() => call(B)); await db.exec('reset role');
  });
  await scenario('missing subject rejected', async () => {
    await db.exec("set request.jwt.claim.sub=''"); await expectFailure(/Authentication required/);
  });
  await scenario('owner transfers to active oldest member; other events preserved', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'),('${B}','${P}','${B}','member'); insert into shared_events values ('${P}','${P}','${B}')`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select created_by from together_spaces')).rows[0].created_by,B);
    assert.deepEqual((await db.query('select user_id,role from together_memberships')).rows,[{user_id:B,role:'owner'}]);
    assert.deepEqual((await db.query('select created_by from shared_events')).rows,[{created_by:B}]);
  });
  await scenario('ordinary member automatically leaves without changing B data', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${B}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','member'),('${B}','${P}','${B}','owner'); insert into shared_events values ('${P}','${P}','${B}'); insert into shared_event_participants values ('${P}','${A}'),('${P}','${B}'); insert into share_policies values ('${P}','${A}'),('${P}','${B}')`);
    assert.equal((await call()).status,'deleted');
    assert.deepEqual((await db.query('select user_id,role from together_memberships')).rows,[{user_id:B,role:'owner'}]);
    assert.deepEqual((await db.query('select user_id from shared_event_participants')).rows,[{user_id:B}]);
    assert.deepEqual((await db.query('select owner_user_id from share_policies')).rows,[{owner_user_id:B}]);
    assert.equal((await db.query('select count(*)::int n from shared_events')).rows[0].n,1);
  });
  await scenario('sole-member group and only its own events are deleted', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'); insert into shared_events values ('${P}','${P}','${A}')`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select count(*)::int n from together_spaces')).rows[0].n,0);
    assert.deepEqual((await db.query('select id from auth.users')).rows,[{id:B}]);
  });
  await scenario('ongoing shared event survives with NULL author', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${B}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','member'),('${B}','${P}','${B}','owner'); insert into shared_events values ('${P}','${P}','${A}')`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select created_by from shared_events')).rows[0].created_by,null);
    assert.equal((await db.query('select count(*)::int n from together_memberships')).rows[0].n,1);
  });
  await scenario('public original revoked/deleted; B independent applied copy preserved', async () => {
    await db.exec(`insert into shift_presets(id,created_by,visibility) values ('${P}','${A}','public'),('${Q}','${B}','unlisted'); insert into shift_preset_candidates values ('${P}','${P}','${A}'); insert into shift_preset_shares(id,preset_id,created_by,claimed_by) values ('${P}','${P}','${A}',null)`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query("select count(*)::int n from shift_presets where visibility='public' and revoked_at is null")).rows[0].n,0);
    assert.deepEqual((await db.query('select id,created_by from shift_presets')).rows,[{id:Q,created_by:B}]);
    assert.equal((await db.query('select count(*)::int n from shift_preset_candidates')).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int n from shift_preset_shares')).rows[0].n,0);
  });
  await scenario('cascade cannot delete another author candidate', async () => {
    await db.exec(`insert into shift_presets(id,created_by,visibility) values ('${P}','${A}','unlisted'); insert into shift_preset_candidates values ('${P}','${P}','${B}')`);
    await expectFailure(/deletion_preset_reference_conflict/);
  });
  await scenario('unknown cascade fails closed', async () => {
    await db.exec(`create table unknown_data(id uuid references auth.users(id) on delete cascade); insert into unknown_data values ('${A}')`);
    await expectFailure(/deletion_contract_unverified/);
  });
  await scenario('unlinked personal table fails closed', async () => {
    await db.exec(`create table extra_settings(user_id uuid); insert into extra_settings values ('${A}')`); await expectFailure(/deletion_contract_unverified/);
  });
  await scenario('missing profile cascade fails closed', async () => {
    await db.exec('alter table profiles drop constraint profiles_id_fkey'); await expectFailure(/deletion_contract_unverified/);
  });
  await scenario('issued share removed with original', async () => {
    await db.exec(`insert into shift_presets(id,created_by,visibility) values ('${P}','${A}','unlisted'); insert into shift_preset_shares(id,preset_id,created_by,claimed_by,claimed_at) values ('${P}','${P}','${A}','${B}',now())`);
    assert.equal((await call()).status,'deleted');
  });
  await scenario('another creator share survives recipient deletion', async () => {
    await db.exec(`insert into shift_presets(id,created_by,visibility) values ('${P}','${B}','unlisted'); insert into shift_preset_shares(id,preset_id,created_by,claimed_by,claimed_at) values ('${P}','${P}','${B}','${A}',now())`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select claimed_by from shift_preset_shares')).rows[0].claimed_by,null);
  });
  await scenario('late auth failure rolls back outbox deletion', async () => {
    await db.exec(`insert into together_shared_event_push_outbox values ('${P}','${A}','test'); create function reject_delete() returns trigger language plpgsql as $$begin raise exception 'simulated auth failure'; end$$; create trigger reject_delete before delete on auth.users for each row execute function reject_delete()`);
    await expectFailure(/simulated auth failure/);
    assert.equal((await db.query('select count(*)::int n from together_shared_event_push_outbox')).rows[0].n,1);
  });
  await scenario('atomic personal deletion; B and aggregate data preserved; retry safe', async () => {
    for (const t of owned) await db.exec(`insert into ${t} values ('${A}','${A}'),('${B}','${B}')`);
    await db.exec(`insert into shift_presets(id,created_by,visibility) values ('${P}','${A}','unlisted'); insert into shift_preset_candidates values ('${P}','${P}','${A}');
      insert into auth.identities values ('${P}','${A}'); insert into together_shared_event_push_outbox values ('${A}','${A}','A'),('${B}','${B}','B');
      insert into entitlement_codes values ('${P}',5); insert into preset_requests values ('aggregate',3); set local role authenticated`);
    assert.deepEqual(await call(),{status:'deleted',user_id:A});
    assert.deepEqual(await call(),{status:'already_deleted',user_id:A});
    await db.exec('reset role');
    assert.deepEqual((await db.query('select id from auth.users')).rows,[{id:B}]);
    for (const t of owned) assert.deepEqual((await db.query(`select user_id from ${t}`)).rows,[{user_id:B}],t);
    assert.deepEqual((await db.query('select actor_id from together_shared_event_push_outbox')).rows,[{actor_id:B}]);
    assert.equal((await db.query('select count(*)::int n from shift_preset_candidates')).rows[0].n,0);
    assert.equal((await db.query('select redemption_count from entitlement_codes')).rows[0].redemption_count,5);
    assert.equal((await db.query('select request_count from preset_requests')).rows[0].request_count,3);
  });
  await scenario('successor ties resolve by UUID; earlier joined member wins otherwise', async () => {
    await db.exec(`insert into auth.users values ('${C}'); insert into profiles values ('${C}'); insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'),('${C}','${P}','${C}','member'),('${B}','${P}','${B}','member')`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query("select user_id from together_memberships where role='owner'")).rows[0].user_id,B);
  });
  await scenario('oldest joined successor takes priority over UUID', async () => {
    await db.exec(`insert into auth.users values ('${C}'); insert into profiles values ('${C}'); insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'),('${C}','${P}','${C}','member'),('${B}','${P}','${B}','member'); update together_memberships set joined_at='2025-01-01' where user_id='${C}'`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select created_by from together_spaces')).rows[0].created_by,C);
  });
  await scenario('invited member is not promoted; group frozen in place', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'),('${B}','${P}','${B}','member'); update together_memberships set status='invited' where user_id='${B}'`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select created_by from together_spaces')).rows[0].created_by,null);
  });
  await scenario('solo group containing B authored data is not silently deleted', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'); insert into shared_events values ('${P}','${P}','${B}')`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select created_by from together_spaces')).rows[0].created_by,null);
    await db.exec('savepoint frozen');
    await assert.rejects(()=>db.query("insert into together_memberships(id,space_id,user_id,role) values($1,$2,$1,'member')",[B,P]),/Group is closed/);
    await db.exec('rollback to savepoint frozen');
    assert.equal((await db.query('select created_by from shared_events')).rows[0].created_by,B);
  });
  await scenario('multiple groups: one transferred, one left; both B events preserved', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${A}'),('${Q}','${B}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'),('${B}','${P}','${B}','member'),('${P}','${Q}','${A}','member'),('${Q}','${Q}','${B}','owner'); insert into shared_events values ('${P}','${P}','${B}'),('${Q}','${Q}','${B}')`);
    assert.equal((await call()).status,'deleted');
    assert.equal((await db.query('select count(*)::int n from together_memberships where user_id=$1',[A])).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int n from shared_events')).rows[0].n,2);
    assert.equal((await db.query('select count(*)::int n from together_spaces where created_by=$1',[B])).rows[0].n,2);
  });
  await scenario('late failure restores ownership, memberships, public preset and outbox', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${A}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','owner'),('${B}','${P}','${B}','member'); insert into shift_presets(id,created_by,visibility) values ('${P}','${A}','public'); insert into together_shared_event_push_outbox values ('${P}','${A}','test'); create function reject_delete() returns trigger language plpgsql as $$begin raise exception 'simulated auth failure'; end$$; create trigger reject_delete before delete on auth.users for each row execute function reject_delete()`);
    await expectFailure(/simulated auth failure/);
    assert.equal((await db.query('select created_by from together_spaces')).rows[0].created_by,A);
    assert.equal((await db.query("select user_id from together_memberships where role='owner'")).rows[0].user_id,A);
    assert.deepEqual((await db.query('select visibility,revoked_at from shift_presets')).rows,[{visibility:'public',revoked_at:null}]);
    assert.equal((await db.query('select count(*)::int n from together_shared_event_push_outbox')).rows[0].n,1);
  });
  await scenario('queued duplicate requests have one delete and one confirmed retry', async () => {
    const results=await Promise.all([call(),call()]);
    assert.deepEqual(results.map(r=>r.status).sort(),['already_deleted','deleted']);
    assert.deepEqual((await db.query('select id from auth.users')).rows,[{id:B}]);
    // PGlite queues a single connection; this is NOT a multi-session lock stress test.
  });
  await scenario('private helper is not callable and SECURITY DEFINER/search_path ACL is fixed', async () => {
    for(const role of ['anon','authenticated','service_role']) {
      assert.equal((await db.query("select has_function_privilege($1,'public.assert_account_deletion_cascade(regclass,uuid,uuid,text)','EXECUTE') as allowed",[role])).rows[0].allowed,false);
    }
    const row=(await db.query("select prosecdef,proconfig from pg_proc where oid='public.delete_my_account(uuid)'::regprocedure")).rows[0];
    assert.equal(row.prosecdef,true);assert(row.proconfig.some(x=>x==='search_path=\"\"'));
    assert.equal((await db.query("select has_function_privilege('authenticated','public.delete_my_account(uuid)','EXECUTE') as allowed")).rows[0].allowed,true);
    assert.equal((await db.query("select has_function_privilege('service_role','public.delete_my_account(uuid)','EXECUTE') as allowed")).rows[0].allowed,false);
  });
  await scenario('member cannot directly elevate role; authenticated self-deletion can leave', async () => {
    await db.exec(`insert into together_spaces values ('${P}','${B}'); insert into together_memberships(id,space_id,user_id,role) values ('${A}','${P}','${A}','member'),('${B}','${P}','${B}','owner'); set local role authenticated; savepoint direct`);
    await assert.rejects(()=>db.exec(`update together_memberships set role='owner' where user_id='${A}'`),/permission denied/);
    await db.exec('rollback to savepoint direct');
    assert.equal((await call()).status,'deleted');await db.exec('reset role');
    assert.deepEqual((await db.query('select user_id,role from together_memberships')).rows,[{user_id:B,role:'owner'}]);
  });
  for(const receipt of ['claim','verification']) await scenario('foreign '+receipt+' receipt preserved without source', async () => {
    await db.exec(`insert into shift_presets(id,created_by,visibility) values ('${P}','${A}','public'); insert into shift_preset_shares(id,preset_id,created_by,claimed_by) values ('${P}','${P}','${A}',null)`);
    if(receipt==='claim')await db.exec(`insert into shift_preset_share_claims values ('${P}','${B}')`);
    else await db.exec(`insert into preset_verifications values ('${P}','${B}','${P}')`);
    assert.equal((await call()).status,'deleted');
    const table=receipt==='claim'?'shift_preset_share_claims':'preset_verifications';
    assert.deepEqual((await db.query('select user_id,share_id from '+table)).rows,[{user_id:B,share_id:null}]);
    if(receipt==='verification') assert.equal((await db.query('select preset_id from preset_verifications')).rows[0].preset_id,null);
  });
  await scenario('optional push tables absent; issued invitations removed',async()=>{
    await db.exec("drop table user_push_tokens,together_shared_event_push_outbox");
    await db.query('insert into together_invitations(id,created_by) values($1,$2)',[P,A]);
    assert.equal((await call()).status,'deleted');
    assert.deepEqual((await db.query('select id from together_invitations')).rows,[]);
  });
  await scenario('installed Push migration cleans only caller token and outbox',async()=>{
    await db.exec('drop table public.user_push_tokens,public.together_shared_event_push_outbox; alter table profiles add column display_name text');
    const pushSql=fs.readFileSync(path.join(__dirname,'../migrations/20261013170000_add_together_shared_event_push.sql'),'utf8');
    await db.exec(pushSql.replace(/^begin;/mi,'').replace(/^commit;/mi,''));
    await db.query("insert into user_push_tokens(token,user_id,platform) values ('ExpoPushToken[test-a]',$1,'android'),('ExpoPushToken[test-b]',$2,'android')",[A,B]);
    await db.query("insert into together_shared_event_push_outbox(space_id,event_id,actor_id,kind,title) values ($1,$2,$3,'created','test'),($1,$2,$4,'created','test')",[P,Q,A,B]);
    assert.equal((await call()).status,'deleted');
    assert.deepEqual((await db.query('select user_id from user_push_tokens')).rows,[{user_id:B}]);
    assert.deepEqual((await db.query('select actor_id from together_shared_event_push_outbox')).rows,[{actor_id:B}]);
  });
  await scenario('present but broken outbox aborts and keeps identity',async()=>{
    await db.exec('alter table together_shared_event_push_outbox rename column actor_id to invalid_column');
    await expectFailure(/actor_id/);
  });
  if(native) await require('./withdrawalConcurrency.cjs').race(db);
  console.log(`SQL deletion tests: ${passed} PASS (isolated PostgreSQL schema fixture; no production access)`);
}
run().catch(e => { console.error(e.message, { position: e.position, where: e.where }); process.exitCode=1; }).finally(() => db.close());
