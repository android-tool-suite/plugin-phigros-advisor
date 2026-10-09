import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
(0,eval)(readFileSync(new URL('../web/artworks.js',import.meta.url),'utf8'));
const A=phigrosArtworks,png=new Uint8Array([137,80,78,71,13,10,26,10,0]);
const decode=async(bytes,type)=>{assert.equal(type,'image/png');assert.deepEqual(bytes,png);return {image:{naturalWidth:320,naturalHeight:180},url:'blob:fixture'}};
test('old saves with no artwork URL resolve from normalized song ID, including Unicode and punctuation',()=>{
  const urls=A.candidates({id:'Rrharil.TeamGrimoire.0'});
  assert.equal(urls[0],'https://raw.githubusercontent.com/Catrong/phi-plugin-ill/main/illLow/Rrharil.TeamGrimoire.png');
  assert.ok(urls[1].includes('/ill/'));
  assert.ok(A.candidates({id:'70MinutesFighters.かたぎり'})[0].includes('%E3%81%8B'));
  assert.equal(A.candidates({}).length,0);
});
test('a real-format image response is requested even without a persisted URL and shared across duplicate charts',async()=>{
  const calls=[],result=await A.load([{id:'Rrharil.TeamGrimoire.0'},{id:'Rrharil.TeamGrimoire'}],async url=>{calls.push(url);return {status:200,bytes:png};},{decode});
  assert.equal(calls.length,1);assert.equal(result.loaded,2);assert.equal(result.failures.length,0);assert.equal(result.artworks[0],result.artworks[1]);
});
test('missing small artwork falls back to the full artwork; successful data is decoded according to its actual format',async()=>{
  const calls=[],result=await A.load([{id:'song'}],async url=>{calls.push(url);return {status:calls.length===1?404:200,bytes:png};},{decode});
  assert.equal(result.loaded,1);assert.ok(calls[0].includes('/illLow/'));assert.ok(calls[1].includes('/ill/'));
  assert.equal(A.imageType(new Uint8Array([255,216,255])),'image/jpeg');
  assert.equal(A.imageType(new TextEncoder().encode('RIFF1234WEBP')),'image/webp');
  assert.equal(A.imageType(new TextEncoder().encode('<html>not an image</html>')),null);
});
test('authorization errors do not get hidden as generic missing images or leak URLs/credentials',async()=>{
  const result=await A.load([{id:'song'}],async()=>{throw Object.assign(Error('secret-bearing endpoint'),{code:'PERMISSION_DENIED'});},{decode});
  assert.equal(result.loaded,0);assert.equal(result.failures[0].reason,'permission');
  assert.match(A.status(result),/网络请求未授权/);assert.doesNotMatch(A.status(result),/secret-bearing/);
});
test('invalid bodies and decoding errors preserve text fallback with an explicit failure',async()=>{
  const invalid=await A.load([{id:'song'}],async()=>({status:200,bytes:new TextEncoder().encode('version https://git-lfs.github.com/spec/v1')}),{decode});
  assert.equal(invalid.loaded,0);assert.equal(invalid.failures[0].reason,'invalid-image');
  const failed=await A.load([{id:'song'}],async()=>({status:200,bytes:png}),{decode:async()=>{throw Error('decode')}});
  assert.equal(failed.failures[0].reason,'decode');assert.match(A.status(failed),/保留成绩文字/);
});
test('artwork acquisition caps concurrency at four and revokes each shared image URL once',async()=>{
  let active=0,peak=0;const result=await A.load(Array.from({length:9},(_,i)=>({id:'s'+i})),async()=>{
    active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,2));active--;return {status:200,bytes:png};
  },{decode});
  assert.equal(peak,4);assert.equal(result.loaded,9);
  const revoked=[],original=URL.revokeObjectURL;
  URL.revokeObjectURL=url=>revoked.push(url);
  try{A.release(result.artworks);assert.deepEqual(revoked,['blob:fixture']);}finally{URL.revokeObjectURL=original;}
});
