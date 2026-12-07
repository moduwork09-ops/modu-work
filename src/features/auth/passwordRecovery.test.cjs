const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {parseRecoveryCode,createPasswordRecovery,PASSWORD_RESET_REDIRECT}=require('./passwordRecovery.ts');
const code='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',url=PASSWORD_RESET_REDIRECT+'?code='+code;
function setup(overrides={}){const calls=[];const t={send:async(...args)=>calls.push(['send',...args]),exchange:async()=>({userId:'A',email:'a@example.test',expiresAt:2000,recovery:true}),verifyOwner:async()=> 'A',update:async p=>calls.push(['update',p]),clear:async()=>calls.push(['clear']),...overrides};return {flow:createPasswordRecovery(t,()=>1000000),calls};}
test('only exact scheme/host/path and a single code accepted; tokens never accepted from a URL',()=>{
 assert.equal(parseRecoveryCode(url),code);
 for(const bad of ['https://evil.test/reset-password?code='+code,'teum://evil/reset-password?code='+code,'teum://reset-password/other?code='+code,url+'&code='+code,url+'&next=https://evil.test',url+'#access_token=x','teum://reset-password?error_code=otp_expired','teum://reset-password?code=short'])assert.throws(()=>parseRecoveryCode(bad));
});
test('email request normalizes address, uses fixed redirect, invalid email never sent',async()=>{
 const {flow,calls}=setup();await assert.rejects(flow.request('invalid'));
 await flow.request(' a@example.test ');assert.deepEqual(calls,[['clear'],['send','a@example.test',PASSWORD_RESET_REDIRECT]]);
});
test('valid recovery changes password only after owner verification',async()=>{
 const {flow,calls}=setup();await flow.accept(url);await assert.rejects(flow.update('short','short'));
 await assert.rejects(flow.update('longpassword','different'));
 assert.deepEqual(await flow.update('longpassword','longpassword'),{cleanupPending:false});assert.equal(calls.filter(x=>x[0]==='update').length,1);
 await assert.rejects(flow.update('longpassword','longpassword'),/invalid_recovery_link/);
});
test('non-recovery and expired exchange sessions rejected',async()=>{
 for(const row of [{userId:'A',email:'a@example.test',expiresAt:2000,recovery:false},{userId:'A',email:'a@example.test',expiresAt:1,recovery:true}]){
  const {flow,calls}=setup({exchange:async()=>row});await assert.rejects(flow.accept(url),/invalid/);assert(!calls.some(c=>c[0]==='update'));
 }
});
test('session owner mismatch and server errors never report success',async()=>{
 const {flow,calls}=setup({verifyOwner:async()=> 'B'});await flow.accept(url);await assert.rejects(flow.update('longpassword','longpassword'),/invalid/);assert(!calls.some(x=>x[0]==='update'));
 let attempts=0;const x=setup({update:async()=>{if(++attempts===1)throw Error('network')}});await x.flow.accept(url);await assert.rejects(x.flow.update('longpassword','longpassword'),/network/);await x.flow.update('longpassword','longpassword');assert.equal(attempts,2);
});
test('cancel invalidates an in-flight callback and duplicate callback exchanges once',async()=>{
 let resolve,exchanges=0;const pending=new Promise(r=>resolve=r);const {flow}=setup({exchange:async()=>{exchanges++;return pending}});
 const a=flow.accept(url),b=flow.accept(url);assert.equal(a,b);const cancelled=flow.cancel();resolve({userId:'A',email:'a@example.test',expiresAt:2000,recovery:true});await assert.rejects(a,/invalid/);await cancelled;assert.equal(exchanges,1);await assert.rejects(flow.update('longpassword','longpassword'),/invalid/);
});
test('password updates are mutually exclusive and recovery cannot switch mid-update',async()=>{
 let resolve;const p=new Promise(r=>resolve=r);const {flow}=setup({update:async()=>p});await flow.accept(url);const updating=flow.update('longpassword','longpassword');await new Promise(setImmediate);
 await assert.rejects(flow.update('longpassword','longpassword'),/처리/);assert.throws(()=>flow.accept(url),/busy/);resolve();await updating;
});
