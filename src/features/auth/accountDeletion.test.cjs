const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (m,f) => m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const { createAccountDeletionController, accountDeletionErrorMessage } = require('./accountDeletion.ts');
const deferred = () => { let resolve; const promise=new Promise(r=>resolve=r);return {promise,resolve}; };
test('confirmation is required before any cleanup; duplicate submit shares request',async()=>{
 const pending=deferred();let requests=0,cleaned=0;
 const c=createAccountDeletionController({currentOwner:async()=> 'A',request:async()=>{requests++;return pending.promise},cleanup:async()=>{cleaned++}});
 const one=c.run('A'),two=c.run('A');assert.equal(one,two);await assert.rejects(c.run('B'),/account_changed/);await new Promise(setImmediate);assert.equal(requests,1);assert.equal(cleaned,0);
 pending.resolve({status:'deleted',user_id:'A'});assert.deepEqual(await one,{status:'deleted',cleanupPending:false});assert.equal(cleaned,1);
});
test('account switch prevents deletion and other-user response prevents cleanup',async()=>{
 let requested=0,cleaned=0;
 const c=createAccountDeletionController({currentOwner:async()=> 'B',request:async()=>{requested++},cleanup:async()=>{cleaned++}});
 await assert.rejects(c.run('A'),/account_changed/);assert.equal(requested,0);
 const d=createAccountDeletionController({currentOwner:async()=> 'A',request:async()=>({status:'deleted',user_id:'B'}),cleanup:async()=>{cleaned++}});
 await assert.rejects(d.run('A'),/confirmation/);assert.equal(cleaned,0);
});
test('server failure is not success, can retry, and does not clean local data',async()=>{
 let attempts=0,cleaned=0;
 const c=createAccountDeletionController({currentOwner:async()=> 'A',request:async()=>{if(++attempts===1)throw Error('network');return {status:'already_deleted',user_id:'A'}},cleanup:async()=>{cleaned++}});
 await assert.rejects(c.run('A'),/network/);assert.equal(cleaned,0);
 assert.equal((await c.run('A')).status,'deleted');assert.equal(attempts,2);
});
test('malformed/nonterminal response never reports completion',async()=>{
 for(const response of [null,{}, {status:'requested',user_id:'A'},{status:'deleted'}]){
  const c=createAccountDeletionController({currentOwner:async()=> 'A',request:async()=>response,cleanup:async()=>{throw Error('must not run')}});
  await assert.rejects(c.run('A'),/confirmation/);
 }
});
test('confirmed server deletion distinguishes retryable local cleanup failure',async()=>{
 const c=createAccountDeletionController({currentOwner:async()=> 'A',request:async()=>({status:'deleted',user_id:'A'}),cleanup:async()=>{throw Error('disk')}});
 assert.deepEqual(await c.run('A'),{status:'deleted',cleanupPending:true});
 assert.match(accountDeletionErrorMessage({message:'shared_data_review_required'}),/공유/);
 assert.match(accountDeletionErrorMessage({message:'deletion_contract_unverified'}),/준비/);
});

test('confirmed policy conflicts have specific safe messages instead of blocking mere group membership',()=>{
 for(const message of ['deletion_shared_event_contract_conflict','deletion_preset_reference_conflict','deletion_single_group_foreign_data_conflict','deletion_group_successor_conflict']) {
  assert.match(accountDeletionErrorMessage({message}),/중단/);
 }
});
