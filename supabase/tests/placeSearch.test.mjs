import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlaceSearch } from '../functions/place-search/handler.ts';

const config = () => ({url:'https://project.test',backendKey:'sb_secret_fake',kakaoKey:'upstream-test-only'});
const user = {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',is_anonymous:false};
const place = {id:'123', place_name:'시청', x:'126.98', y:'37.56', address_name:'서울', place_url:'http://place.map.kakao.com/123'};
function request(body={query:'  서울 시청  '}, bearer='Bearer fake.jwt.test') {
  return new Request('https://edge.test', {method:'POST',headers:{Authorization:bearer,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
async function run(responses, req=request()) {
  const calls=[];
  const result=await handlePlaceSearch(req, config, async (url,opts)=>{
    calls.push({url:String(url),...opts});
    assert.equal(opts.redirect,'error');
    const next=responses[calls.length-1];
    if(next instanceof Error)throw next;
    return next;
  });
  return {status:result.status,body:await result.json(),calls};
}
const json=Response.json.bind(Response);
test('validated caller, server quota, fixed Kakao endpoint and existing place contract',async()=>{
  const {calls,status,body}=await run([json(user),json(true),json({documents:[place,{x:'invalid'},null]})]);
  assert.equal(status,200);
  assert.equal(calls[0].headers.Authorization,'Bearer fake.jwt.test');
  assert.deepEqual(JSON.parse(calls[1].body),{p_user:user.id});
  assert.equal(calls[1].headers.apikey,config().backendKey);
  const url=new URL(calls[2].url);
  assert.equal(url.origin+url.pathname,'https://dapi.kakao.com/v2/local/search/keyword.json');
  assert.deepEqual(Object.fromEntries(url.searchParams),{query:'서울 시청',size:'15'});
  assert.deepEqual(calls[2].headers,{Authorization:'KakaoAK '+config().kakaoKey});
  assert.deepEqual(body,{places:[{id:'123',name:'시청',address:'서울',roadAddress:'서울',latitude:37.56,longitude:126.98,kakaoPlaceUrl:place.place_url}]});
});
test('empty results; only approved link and return fields',async()=>{
  const {body}=await run([json(user),json(true),json({documents:[]})]);
  assert.deepEqual(body,{places:[]});
  const masked=await run([json(user),json(true),json({documents:[{...place,place_url:'https://other.test',private_field:'hidden'}]})]);
  assert.equal(masked.body.places[0].kakaoPlaceUrl,undefined);
  assert.equal(masked.body.places[0].private_field,undefined);
});
test('invalid input makes no outbound request',async()=>{
  for(const body of [{query:' '},{query:'a'},{query:'x'.repeat(81)},{query:'a\nb'},{query:'valid',url:'https://other.test'},{query:1},{query:'x'.repeat(2000)}]) {
    const r=await run([],request(body));assert.equal(r.status,400);assert.equal(r.calls.length,0);
  }
});
test('missing/expired/anonymous auth, denied quota and outages stop before Kakao',async()=>{
  assert.equal((await run([],request({query:'서울'},''))).status,401);
  for(const [responses,status] of [
    [[new Response(null,{status:401})],401],[[json({...user,is_anonymous:true})],401],
    [[new Response(null,{status:503})],503],[[json(user),json(false)],429],
    [[json(user),new Response(null,{status:503})],503],[[json(user),json(null)],503],
  ]) {const r=await run(responses);assert.equal(r.status,status);assert.equal(r.calls.length,responses.length);}
});
test('upstream error, malformed response, network failure and timeout return safe errors',async()=>{
  for(const upstream of [new Response('sensitive details',{status:429}),new Response('private upstream failure',{status:500}),new Error('network'),json({documents:{}})]) {
    const res=await run([json(user),json(true),upstream]);assert.equal(res.status,502);assert.deepEqual(Object.keys(res.body),['error']);
    assert.doesNotMatch(JSON.stringify(res.body),/private|sensitive|upstream-test-only/);
  }
  let n=0;
  const result=await handlePlaceSearch(request(),config,async(_url,opts)=>{
    if(++n===1)return json(user);
    if(n===2)return json(true);
    return new Promise((_,reject)=>{
      const timer=setTimeout(()=>reject(new Error('test deadline missed')),500);
      opts.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(opts.signal.reason);},{once:true});
    });
  },35);
  assert.equal(result.status,504);
});
