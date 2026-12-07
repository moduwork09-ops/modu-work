const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const file=require.resolve('./place-search.ts');
function load(invoke){
  const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const exports={};
  new Function('exports','require',source)(exports,(name)=>{
    assert.equal(name,'../lib/supabase');return {supabase:{functions:{invoke}}};
  });return exports;
}
test('place search cancellation, selection round trip and error states',async()=>{
  const signal=new AbortController().signal;
  const place={id:'123',name:'서울역',roadAddress:'서울',latitude:37.5,longitude:127,kakaoPlaceUrl:'https://place.map.kakao.com/123'};
  const client=load(async(name,args)=>{
    assert.equal(name,'place-search');assert.equal(args.signal,signal);assert.deepEqual(args.body,{query:'서울역'});
    return {data:{places:[place]},error:null};
  });
  assert.deepEqual(await client.searchPlaces(' '),[]);
  await assert.rejects(()=>client.searchPlaces('가'),/검색어/);
  const [result]=await client.searchPlaces(' 서울역 ',signal);
  client.setPendingPlaceSelection(result);
  const selected=client.consumePendingPlaceSelection();
  assert.deepEqual(selected,place);
  const {createSharedEventRpcArgs}=require('./together/sharedEventContract.ts');
  const payload=createSharedEventRpcArgs({
    spaceId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title:'모임',
    startsAt:'2026-11-29T10:00:00Z',endsAt:'2026-11-29T11:00:00Z',participantUserIds:[],
    placeName:selected.name,placeAddress:selected.roadAddress,placeLatitude:selected.latitude,
    placeLongitude:selected.longitude,kakaoPlaceUrl:selected.kakaoPlaceUrl,
  });
  assert.deepEqual([payload.p_place_name,payload.p_place_address,payload.p_place_latitude,payload.p_place_longitude,payload.p_kakao_place_url],
    [place.name,place.roadAddress,place.latitude,place.longitude,place.kakaoPlaceUrl]);
  assert.equal(client.consumePendingPlaceSelection(),null);
  assert.ok(client.RECOMMENDED_PLACES.length);
  for(const [status,message] of [[401,/로그인/],[429,/요청/],[504,/다시/]]) {
    const broken=load(async()=>({error:{context:{status}}}));
    await assert.rejects(()=>broken.searchPlaces('서울'),message);
  }
});
