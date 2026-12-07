const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require(process.env.PGLITE_MODULE_PATH || '@electric-sql/pglite');
(async()=>{
  const db=new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    await db.exec(fs.readFileSync(path.join(__dirname,'../migrations/20261130090000_limit_place_search_requests.sql'),'utf8'));
    for(const role of ['anon','authenticated']){
      const r=await db.query("select has_function_privilege($1,'public.take_place_search_request(uuid)','EXECUTE') rpc, has_table_privilege($1,'place_search_quota','UPDATE') counters",[role]);
      assert.deepEqual(r.rows,[{rpc:false,counters:false}]);
    }
    await db.exec('set role service_role');
    const take=async()=> (await db.query("select public.take_place_search_request('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') allowed")).rows[0].allowed;
    for(let i=0;i<30;i++)assert.equal(await take(),true);
    assert.equal(await take(),false);
    for(const [bucket,limit] of [[-1,300],[-2,5000]]){
      await db.exec('reset role; update place_search_quota set requests=1');
      await db.query('update place_search_quota set requests=$2 where bucket=$1',[bucket,limit]);
      await db.exec('set role service_role');assert.equal(await take(),false);
    }
    await db.exec('reset role; update place_search_quota set window_no=window_no-1; set role service_role');
    assert.equal(await take(),true);
    console.log('PASS quota ACL, user, global minute/day limits and window rollover');
  }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
