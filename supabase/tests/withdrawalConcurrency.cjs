const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');

// Only use a disposable cluster on loopback. Each run creates a fresh database.
function database() {
  const { Client } = require(process.env.WITHDRAWAL_QA_PG || 'pg');
  const options = { host: '127.0.0.1', port: Number(process.env.WITHDRAWAL_QA_PORT || 54783),
    user: 'qa', password: fs.readFileSync(process.env.WITHDRAWAL_QA_PASSWORD_FILE,'utf8').trim() };
  const name = 'withdrawal_qa_' + randomUUID().replaceAll('-','');
  const admin = new Client({ ...options, database: 'postgres' });
  const connection = () => new Client({ ...options, database: name, statement_timeout: 15000 });
  const client = connection();
  let created = false;
  return {
    connection, client,
    async start() {
      await admin.connect();
      await admin.query('create database ' + name);
      created = true;
      await client.connect();
    },
    query: (...args) => client.query(...args),
    exec: sql => client.query(sql.replace(/create role (anon|authenticated|service_role);/g,
      (_, r) => "do $$begin if not exists(select from pg_roles where rolname='"+r+"') then create role "+r+"; end if; end$$;")),
    async close() {
      await client.end();
      if (created) await admin.query('drop database ' + name);
      await admin.end();
    }
  };
}
async function identity(client, user) {
  await client.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)",[user]);
}
async function overlap(holder, waiter, operation) {
  const pending = operation().then(value=>({value}),error=>({error}));
  let blocked = false;
  try {
    for(let i=0;i<150 && !blocked;i++) {
      blocked = (await holder.query('select pg_backend_pid()=any(pg_blocking_pids($1)) blocked',[waiter.processID])).rows[0].blocked;
      if(!blocked) await new Promise(done=>setTimeout(done,10));
    }
    assert.ok(blocked,'expected a server-observed lock wait');
  } finally { await holder.query(blocked?'commit':'rollback'); }
  const result = await pending;
  if(result.error) throw result.error;
  return result.value;
}
async function race(db) {
  const holder=db.client, waiter=db.connection();
  await waiter.connect();
  assert.notEqual(holder.processID,waiter.processID);
  const del=(client,user)=>client.query('select delete_my_account($1)',[user]);
  const gid=randomUUID(),event=randomUUID();
  async function users(n) {
    const ids=Array.from({length:n},()=>randomUUID());
    await holder.query('insert into auth.users select unnest($1::uuid[])',[ids]);
    await holder.query('insert into profiles select unnest($1::uuid[])',[ids]);
    return ids;
  }
  try {
    const [a,b,c,outside]=await users(4);
    await holder.query('insert into together_spaces values ($1,$2)',[gid,b]);
    for(const id of [a,b,c]) await holder.query('insert into together_memberships(id,space_id,user_id,role) values ($1,$2,$3,$4)',[randomUUID(),gid,id,id===b?'owner':'member']);
    // The audited create RPC body is unavailable. Exercise its FK write with a real concurrent deletion.
    await holder.query('begin');
    await holder.query('insert into shared_events(id,space_id,created_by) values ($1,$2,$3)',[event,gid,a]);
    await identity(waiter,a);
    await overlap(holder,waiter,()=>del(waiter,a));
    assert.equal((await holder.query('select created_by from shared_events where id=$1',[event])).rows[0].created_by,null);
    await holder.query("alter table shared_events enable row level security; grant select on shared_events to authenticated; create policy member_read on shared_events for select to authenticated using(public.is_together_member(space_id)); set role authenticated");
    const edit=()=>holder.query("select update_shared_event($1,$2,'kept',now(),now()+interval '1 hour',null)",[gid,event]);
    const remove=()=>holder.query('select delete_shared_event($1)',[event]);
    for(const id of [outside,c]) {
      await identity(holder,id);
      assert.equal((await holder.query('select id from shared_events where id=$1',[event])).rowCount,id===outside?0:1);
      await assert.rejects(edit,e=>e.code==='42501');
      await assert.rejects(remove,e=>e.code==='42501');
    }
    await identity(holder,b); await edit(); await remove(); await holder.query("reset role");
    console.log('PASS event insert vs withdrawal; owner-only orphan edit/delete');
    const [maker,recipient,next]=await users(3), preset=randomUUID(),share=randomUUID();
    await holder.query("insert into shift_presets(id,created_by,visibility) values($1,$2,'unlisted')",[preset,maker]);
    await holder.query("insert into shift_preset_shares(id,preset_id,created_by,code,mode) values ($1,$2,$3,'TEST','single')",[share,preset,maker]);
    const claim=client=>client.query("select * from claim_shift_preset_share('TEST')");
    await identity(holder,recipient); await holder.query('begin'); await claim(holder);
    await identity(waiter,next);
    await assert.rejects(()=>overlap(holder,waiter,()=>claim(waiter)),e=>e.code==='PT409');
    await holder.query('begin'); await claim(holder);
    await identity(waiter,recipient);
    await overlap(holder,waiter,()=>del(waiter,recipient));
    await identity(holder,next);
    await assert.rejects(()=>claim(holder),e=>e.code==='PT409');
    await assert.rejects(()=>holder.query("select * from resolve_shift_preset_share('TEST')"),e=>e.code==='PT409');
    console.log('PASS concurrent claims and claim vs recipient withdrawal; spent code remains closed');
    const [owner,successor,last]=await users(3), group=randomUUID();
    await holder.query('insert into together_spaces values($1,$2)',[group,owner]);
    for(const [n,id] of [owner,successor,last].entries()) await holder.query("insert into together_memberships(id,space_id,user_id,role,joined_at) values($1,$2,$3,$4,date '2026-01-01'+$5::int)",[randomUUID(),group,id,n?'member':'owner',n]);
    await identity(holder,owner); await identity(waiter,successor);
    await holder.query('begin'); await del(holder,owner);
    await overlap(holder,waiter,()=>del(waiter,successor));
    assert.deepEqual((await holder.query('select created_by from together_spaces where id=$1',[group])).rows,[{created_by:last}]);
    assert.deepEqual((await holder.query('select user_id,role from together_memberships where space_id=$1',[group])).rows,[{user_id:last,role:'owner'}]);
    console.log('PASS owner vs successor withdrawal; last active member owns group');
  } finally { await waiter.end(); }
}
module.exports={database,race};
