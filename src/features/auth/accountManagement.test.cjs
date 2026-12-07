const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'../../..');
function load(file,resolve){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,{exports,require:resolve,console,URL});return exports;}
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function cleanupHarness(owner){const values=new Map([[`modu-work.user.${A}.memos`,'A'],[`modu-work.user.${B}.memos`,'B'],['main-auth','session']]);const effects=[];let failRemove=false;
 const storage={getItem:async k=>values.get(k)??null,getAllKeys:async()=>[...values.keys()],setItem:async(k,v)=>values.set(k,v),removeItem:async k=>values.delete(k),multiRemove:async keys=>{if(failRemove){failRemove=false;throw Error('disk')};keys.forEach(k=>values.delete(k))}};
 const supabase={auth:{getSession:async()=>({data:{session:owner?{user:{id:owner}}:null},error:null}),signOut:async()=>{effects.push('signout');owner=null;return {error:null}}}};
 const mod=load('src/features/auth/deletedAccountCleanup.ts',n=>{
  if(n==='@react-native-async-storage/async-storage')return storage;
  if(n.endsWith('/supabase'))return {supabase,SUPABASE_AUTH_STORAGE_KEY:'main-auth'};
  if(n==='./passwordRecovery')return {PASSWORD_RECOVERY_STORAGE_KEY:'modu-work.password-recovery.v1'};
  if(n.endsWith('/notificationRuntime'))return {setNotificationOwner:async()=>effects.push('notifications')};
  if(n.endsWith('/widgetBridge'))return {syncMonthlyWidgetSnapshot:async()=>effects.push('widget')};
  if(n.endsWith('/monthlyWidgetSnapshot'))return {createEmptyMonthlyWidgetSnapshot:()=>({months:[]})};
  throw Error(n);
 });return {mod,values,effects,setOwner:v=>owner=v,failNextRemove:()=>failRemove=true};}
test('deleted A cleanup preserves B session, data, widget and notifications',async()=>{
 const h=cleanupHarness(B);await h.mod.cleanupDeletedAccount(A);
 assert(!h.values.has(`modu-work.user.${A}.memos`));assert.equal(h.values.get(`modu-work.user.${B}.memos`),'B');assert.equal(h.values.get('main-auth'),'session');assert.deepEqual(h.effects,[]);
});
test('local cleanup failure remains retryable; after switching to B only A is retried',async()=>{
 const h=cleanupHarness(A);h.failNextRemove();await assert.rejects(h.mod.cleanupDeletedAccount(A),/pending/);
 assert(h.values.has('modu-work.deletion-cleanup.'+A));assert(!h.values.has('main-auth'));assert(h.effects.includes('signout'));
 h.setOwner(B);h.values.set('main-auth','B session');const before=h.effects.length;
 await h.mod.resumeDeletedAccountCleanup();assert(!h.values.has(`modu-work.user.${A}.memos`));assert.equal(h.values.get('main-auth'),'B session');assert.equal(h.effects.length,before);assert(!h.values.has('modu-work.deletion-cleanup.'+A));
});
test('support links open exact policy/email URLs and report failures',async()=>{
 const opened=[],alerts=[];
 const mod=load('src/features/support/supportLinks.ts',n=>{assert.equal(n,'react-native');return {Linking:{openURL:async u=>{opened.push(u);if(u.startsWith('mailto:'))throw Error('no mail app')}},Alert:{alert:(...x)=>alerts.push(x)}}});
 await mod.openSupportLink('privacy');await mod.openSupportLink('contact');
 assert.deepEqual(opened,['https://moduwork09-ops.github.io/modu-work/privacy.html','mailto:moduwork09@gmail.com']);assert.equal(alerts.length,1);
});
function authHarness(pendingDeleted=false){let state=[],idx=0,effects=[],callback;const calls=[];let signedIn={user:{id:A},access_token:'test-jwt'};let signOutError=null;let rpcError=null;
 const jsx=(type,props)=>({type,props});
 const hooks={createContext:()=>({Provider:'Provider'}),use:()=>null,useState:initial=>{const i=idx++;if(!(i in state))state[i]=initial;return [state[i],v=>state[i]=v]},useRef:initial=>{const i=idx++;return state[i]??(state[i]={current:initial})},useMemo:f=>f(),useEffect:f=>effects.push(f)};
 const supabase={auth:{getSession:async()=>({data:{session:signedIn}}),onAuthStateChange:f=>{callback=f;return {data:{subscription:{unsubscribe(){}}}}},signInWithPassword:async x=>{calls.push(['signin',x]);return {error:null}},signUp:async x=>{calls.push(['signup',x]);return {error:null}},signOut:async()=>{calls.push(['signout']);if(!signOutError){signedIn=null;callback?.('SIGNED_OUT',null)}return {error:signOutError}}},rpc:async(n,p)=>{calls.push(['rpc',n,p]);return {data:{status:'deleted',user_id:A},error:rpcError}}};
 const pure=load('src/features/auth/accountDeletion.ts',n=>{throw Error(n)});
 const module=load('src/features/auth/AuthContext.tsx',n=>{
  if(n==='react')return hooks;if(n==='react/jsx-runtime')return {jsx,jsxs:jsx};
  if(n==='@react-native-async-storage/async-storage')return {multiRemove:async()=>calls.push(['clearAuth'])};
  if(n==='./accountDeletion')return pure;
  if(n==='./deletedAccountCleanup')return {cleanupDeletedAccount:async()=>calls.push(['cleanup']),resumeDeletedAccountCleanup:async()=>{},hasPendingDeletedAccount:async()=>pendingDeleted,isKnownDeletedAccount:()=>pendingDeleted};
  if(n.endsWith('/supabase'))return {supabase,SUPABASE_AUTH_STORAGE_KEY:'main-auth'};
  if(n.endsWith('/notificationRuntime'))return {setNotificationOwner:async x=>calls.push(['notificationOwner',x])};
  if(n.endsWith('/togetherPushClient'))return {unregisterTogetherPushBeforeSignOut:async()=>calls.push(['unregister']),refreshTogetherPushRegistration:async()=>{}};
  throw Error(n);
 });
 const render=()=>{idx=0;return module.AuthProvider({children:null}).props.value};
 return {calls,start:async()=>{render();const f=effects.shift();f();await new Promise(setImmediate);return render()},setOwner:id=>{signedIn={user:{id}};callback('SIGNED_IN',signedIn)},setSignOutError:e=>signOutError=e,setRpcError:e=>rpcError=e,render,state:()=>state};
}
test('existing login/signup normalize email and normal logout unregisters first',async()=>{
 const h=authHarness();let api=await h.start();await api.signIn(' a@example.test ','pw');await api.signUp(' b@example.test ','pw');await api.signOut();
 assert.equal(h.calls.find(x=>x[0]==='signin')[1].email,'a@example.test');assert.equal(h.calls.find(x=>x[0]==='signup')[1].email,'b@example.test');assert(h.calls.findIndex(x=>x[0]==='unregister')<h.calls.findIndex(x=>x[0]==='signout'));
});
test('failed server deletion retains session; success clears only after RPC confirmation',async()=>{
 const h=authHarness();let api=await h.start();h.setRpcError({message:'shared_data_review_required'});
 await assert.rejects(api.deleteAccount(A));assert.equal(h.state()[0].user.id,A);assert(!h.calls.some(x=>x[0]==='cleanup'));
 h.setRpcError(null);await api.deleteAccount(A);assert.equal(h.state()[0],null);assert(h.calls.findIndex(x=>x[0]==='rpc')<h.calls.findIndex(x=>x[0]==='cleanup'));
});
test('changed account refuses an old screen deletion request',async()=>{
 const h=authHarness();const api=await h.start();h.setOwner(B);await assert.rejects(api.deleteAccount(A),/account_changed/);assert(!h.calls.some(x=>x[0]==='rpc'));
});
test('privacy is available before/after login and deletion has typed plus final confirmation',()=>{
 const read=f=>fs.readFileSync(path.join(root,f),'utf8');const form=read('src/features/auth/AuthFormScreen.tsx');const my=read('app/(tabs)/my.tsx'),account=read('app/account.tsx'),del=read('app/delete-account.tsx'),layout=read('app/_layout.tsx');
 assert.match(form,/openSupportLink\('privacy'\)/);assert.match(read('app/auth.tsx'),/openSupportLink\('privacy'\)/);assert.match(my,/title: '고객지원'/);assert.match(my,/openSupportLink\('contact'\)/);assert.match(account,/router.push\('\/delete-account'/);
 assert.match(del,/confirmation !== '탈퇴'/);assert.match(del,/계정 영구 삭제/);assert.match(del,/lock.current = true/);assert.match(layout,/<Stack.Screen name="reset-password"/);assert.match(form,/forgot-password/);
 assert.match(read('src/features/auth/passwordRecovery.ts'),/PASSWORD_RECOVERY_STORAGE_KEY = 'modu-work.password-recovery.v1'/);assert.match(read('src/lib/supabase.ts'),/persistSession: true/);
});

test('restart never hydrates a confirmed-deleted account when local cleanup remains pending',async()=>{const h=authHarness(true);await h.start();assert.equal(h.state()[0],null);});

test('cleanup removes A recovery session while retaining B recovery credentials',async()=>{
 const key='modu-work.password-recovery.v1';const a=cleanupHarness(B);a.values.set(key,JSON.stringify({user:{id:A},access_token:'fixture-A'}));await a.mod.cleanupDeletedAccount(A);assert(!a.values.has(key));
 const b=cleanupHarness(B);const value=JSON.stringify({user:{id:B},access_token:'fixture-B'});b.values.set(key,value);await b.mod.cleanupDeletedAccount(A);assert.equal(b.values.get(key),value);
});
