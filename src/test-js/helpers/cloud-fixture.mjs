import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

export function environment(){
  const context=vm.createContext({TextEncoder,TextDecoder,Uint8Array,Uint32Array,DataView,ArrayBuffer,URL,crypto,atob,btoa,Blob,Response,DecompressionStream});context.window=context;
  for(const name of ['zip','login','save-parser','cloud-saves'])vm.runInContext(readFileSync(new URL(`../../web/${name}.js`,import.meta.url),'utf8'),context);
  return context;
}
export const md5=bytes=>createHash('md5').update(bytes).digest('hex');
const key=Uint8Array.from([232,150,154,210,165,64,37,155,151,145,144,139,136,230,191,3,30,109,33,149,110,250,214,138,80,221,85,214,122,176,146,75]);
const iv=Uint8Array.from([42,79,240,138,200,13,99,7,0,87,197,149,24,200,50,83]);
export async function encrypted(bytes,version=1){
  const aes=await crypto.subtle.importKey('raw',key,'AES-CBC',false,['encrypt']);
  const payload=new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv},aes,bytes)),output=new Uint8Array(payload.length+1);output[0]=version;output.set(payload,1);return output;
}
function writer(){
  const bytes=[],byte=n=>bytes.push(n&255),varint=n=>{if(n>=128){byte((n&127)|128);byte(n>>7);}else byte(n);};
  return {bytes,byte,varint,short:n=>{byte(n);byte(n>>8);},string:value=>{const encoded=new TextEncoder().encode(value);varint(encoded.length);bytes.push(...encoded);},int:n=>{const data=new Uint8Array(4);new DataView(data.buffer).setInt32(0,n,true);bytes.push(...data);},float:n=>{const data=new Uint8Array(4);new DataView(data.buffer).setFloat32(0,n,true);bytes.push(...data);}};
}
// Test-only binary fixtures follow the versioned layouts documented in
// wms26/Phi-CloudAction-python@28b70904e728a3337543cdf1a8cd93146a48b337.
export async function archive(context,{score=980000,accuracy=98,recordLength=10,version=1,progressVersion=4,keyVersion=3,money=[1,2,3,0,0],songUpdateInfo=0,completed='',extraProgressBytes=[],omit=null}={}){
  const record=writer();record.varint(1);record.string('fixture.song.0');record.varint(recordLength);record.byte(4);record.byte(4);record.int(score);record.float(accuracy);
  const user=writer();user.byte(0);user.string('Fixture intro');user.string('Fixture avatar');user.string('Fixture background');
  const progress=writer();progress.byte(10);progress.string(completed);progress.varint(songUpdateInfo);progress.short(305);for(const n of money)progress.varint(n);
  for(const n of [3,5,9,85])progress.byte(n);
  if(progressVersion>=2)progress.byte(21); // Random unlock bits.
  if(progressVersion>=3){progress.byte(5);progress.byte(43);} // Chapter 8 flags and songs.
  if(progressVersion>=4)progress.byte(5); // Takumi unlock bits.
  if(progressVersion>=5){progress.byte(3);progress.byte(49);progress.byte(50);progress.string('fixture-chapter9');}
  if(progressVersion>=6){progress.byte(23);progress.byte(6);progress.byte(4);} // Chapter 9 phase 2.
  progress.bytes.push(...extraProgressBytes);
  const gameKey=writer();gameKey.varint(0);gameKey.byte(21);if(keyVersion>=2)gameKey.byte(66);if(keyVersion>=3){gameKey.byte(35);gameKey.byte(1);}
  const settings=writer();settings.byte(11);settings.string('Fixture device');for(const n of [0.5,1,1,1,0,1])settings.float(n);
  const files=new Map([['gameRecord',await encrypted(Uint8Array.from(record.bytes),version)],['user',await encrypted(Uint8Array.from(user.bytes))],['gameProgress',await encrypted(Uint8Array.from(progress.bytes),progressVersion)],['gameKey',await encrypted(Uint8Array.from(gameKey.bytes),keyVersion)],['settings',await encrypted(Uint8Array.from(settings.bytes))]]);
  if(omit)files.delete(omit);return context.phigrosZip.write(files);
}
export function saveSummary(profile={},records=[],saveVersion=1){
  const w=writer();w.byte(saveVersion);w.short(profile.challengeModeRank??305);w.float(profile.officialRks??15);w.varint(profile.gameVersion??154);w.string(profile.avatar??'Fixture avatar');
  for(let level=0;level<4;level++){const items=records.filter(r=>r.levelIndex===level);for(const count of [items.filter(r=>r.score>=700000).length,items.filter(r=>r.fc||r.score===1000000).length,items.filter(r=>r.score===1000000).length])w.short(count);}
  return Buffer.from(w.bytes).toString('base64');
}
export function fakeCloud(context,original,{provider='s3',failPart=false,conflict=false,loseResponse=false,badReadback=false,wrongOwner=false,changeBeforeCommit=false}={}){
  const calls=[],player={objectId:'fixture-owner',nickname:'Fixture'},oldSummary=saveSummary();
  let uploaded,record={objectId:'fixture-save',user:{__type:'Pointer',className:'_User',objectId:wrongOwner?'other-owner':player.objectId},updatedAt:'2026-10-14T00:00:00.000Z',modifiedAt:{__type:'Date',iso:'2026-10-14T00:00:00.000Z'},summary:oldSummary,gameFile:{objectId:'old-file',url:'https://files.tapapis.cn/old.zip',metaData:{_checksum:md5(original)}}};
  const response=value=>({status:200,text:JSON.stringify(value),bytes:new Uint8Array()});
  const request=async(url,options={})=>{
    calls.push({url,...options});
    if(url.endsWith('/users/me'))return response(player);
    if(url.includes('/gamesaves?')){
      if(changeBeforeCommit&&uploaded)record={...record,updatedAt:'2026-10-15T01:00:00.000Z'};
      return response({results:[JSON.parse(JSON.stringify(record))]});
    }
    if(url==='https://files.tapapis.cn/old.zip')return {status:200,bytes:original};
    if(url==='https://files.tapapis.cn/new.zip')return {status:200,bytes:badReadback?original:uploaded};
    if(url.endsWith('/fileTokens'))return response({provider,objectId:'new-file',upload_url:'https://fixture.s3.amazonaws.com/new?signature=fixture-upload-secret',token:'fixture-upload-secret',bucket:'fixture-bucket',key:'fixture-key',mime_type:'application/octet-stream'});
    if(url.startsWith('https://fixture.s3.amazonaws.com/')){if(failPart)return {status:503};uploaded=options.body;return{status:200,headers:{etag:[`"${md5(uploaded)}"`]}};}
    if(url.startsWith('https://upload.qiniup.com/')){
      if(options.method==='PUT'){if(failPart)return {status:503,text:'{}'};uploaded=options.body;return response({etag:'fixture-etag',md5:md5(uploaded)});}
      return response({uploadId:'fixture-upload'});
    }
    if(url.endsWith('/fileCallback'))return response({});
    if(url.includes('/classes/_GameSave/')){
      if(conflict)return {status:400,text:JSON.stringify({code:305,error:'fixture conflict'})};
      const body=JSON.parse(new TextDecoder().decode(options.body));
      record={...record,...body,updatedAt:'2026-10-15T02:00:00.000Z',gameFile:{objectId:'new-file',url:'https://files.tapapis.cn/new.zip',metaData:{_checksum:md5(uploaded)}}};
      if(loseResponse)throw Error('response lost with fixture-upload-secret');return response({updatedAt:record.updatedAt});
    }
    throw Error('Unexpected fixture request');
  };
  const client=context.phigrosCloudSaves.createClient(request,{appId:'fixture-app',appKey:'fixture-key',base:'https://fixture.tapapis.cn/1.1'},'fixture-session-token');
  return {client,request,calls,record:()=>record};
}
