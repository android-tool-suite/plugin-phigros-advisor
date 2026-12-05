import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {environment,archive,fakeCloud,md5} from './helpers/cloud-fixture.mjs';

async function fixture(){
  const c=environment(),datasets=new Map(),profile={id:'fixture-local',server:'CN'},raw=await archive(c),cloud=fakeCloud(c,raw),{player,save}=await cloud.client.latest();let fail=false;
  const client={readDataset:async id=>datasets.get(id),writeDataset:async(id,bytes)=>{if(fail)throw Error('disk full');datasets.set(id,bytes);}},store=c.phigrosCloudSaves.backups(client);
  const add=async(index,{target=profile,bytes=raw,kind='download',before=null}={})=>{const when=`2026-10-${String(index).padStart(2,'0')}T00:00:00Z`;return store.keep(bytes,player,{...save,updatedAt:when,modifiedAt:{__type:'Date',iso:when},gameFile:{...save.gameFile,objectId:`fixture-file-${index}`,metaData:{_checksum:md5(bytes)}}},target,kind,before);};
  return {c,datasets,profile,player,raw,client,store,add,setFailure:value=>{fail=value;}};
}

test('local names persist without changing save identity, encrypted bytes or upload provenance',async()=>{
  const f=await fixture(),before=await f.add(1),id=await f.add(2,{kind:'upload',before});
  await f.store.rename(id,f.profile,'  旧版本存档  ');const items=await f.store.list(f.profile),item=items.find(v=>v.id===id);
  assert.equal(item.label,'旧版本存档');assert.equal(item.beforeUploadId,before);assert.deepEqual(Array.from((await f.store.get(id,f.profile,f.player.objectId)).bytes),Array.from(f.raw));
  assert.equal(await f.add(2,{kind:'upload',before}),id);assert.equal((await f.store.list(f.profile)).find(v=>v.id===id).label,'旧版本存档');
  await f.store.rename(id,f.profile,'');assert.equal((await f.store.list(f.profile)).find(v=>v.id===id).label,undefined);
  await assert.rejects(f.store.rename(id,f.profile,'x'.repeat(41)),/40/);await assert.rejects(f.store.rename(id,f.profile,'line\nbreak'),/控制字符/);
});

test('names and deletion remain bound to their profile and server, with no partial cross-account removal',async()=>{
  const f=await fixture(),id=await f.add(1),other={id:'fixture-other',server:'CN'},otherId=await f.add(2,{target:other}),original=f.datasets.get('cloud-save-backups');
  await assert.rejects(f.store.rename(id,{...f.profile,server:'GLOBAL'},'wrong'),/不匹配/);
  await assert.rejects(f.store.remove([id,otherId],f.profile),/不匹配/);assert.equal(f.datasets.get('cloud-save-backups'),original);
  assert.equal((await f.store.list(f.profile)).length,1);assert.equal((await f.store.list(other)).length,1);
});

test('deletion previews the full chain of dependent upload receipts and requires explicit inclusion',async()=>{
  const f=await fixture(),a=await f.add(1),b=await f.add(2,{kind:'upload',before:a}),c=await f.add(3,{kind:'upload',before:b});
  const plan=await f.store.planRemove([a],f.profile);assert.deepEqual(new Set(plan.ids),new Set([a,b,c]));assert.equal(plan.relatedCount,2);assert.equal(plan.totalBytes,3*f.raw.length);
  const original=f.datasets.get('cloud-save-backups');await assert.rejects(f.store.remove([a],f.profile),/重新确认/);assert.equal(f.datasets.get('cloud-save-backups'),original);
  assert.equal((await f.store.remove(plan.ids,f.profile)).removed,3);assert.equal((await f.store.list(f.profile)).length,0);
});

test('a new reference after confirmation stops deletion instead of silently cascading',async()=>{
  const f=await fixture(),a=await f.add(1),b=await f.add(2,{kind:'upload',before:a}),plan=await f.store.planRemove([a],f.profile);
  await f.add(3,{kind:'upload',before:b});const original=f.datasets.get('cloud-save-backups');
  await assert.rejects(f.store.remove(plan.ids,f.profile),/关联已变化/);assert.equal(f.datasets.get('cloud-save-backups'),original);assert.equal((await f.store.list(f.profile)).length,3);
});

test('failed rename and delete retain the original Dataset and can be retried',async()=>{
  const f=await fixture(),id=await f.add(1),original=f.datasets.get('cloud-save-backups');f.setFailure(true);
  await assert.rejects(f.store.rename(id,f.profile,'保留'),/disk full/);assert.equal(f.datasets.get('cloud-save-backups'),original);
  await assert.rejects(f.store.remove([id],f.profile),/disk full/);assert.equal(f.datasets.get('cloud-save-backups'),original);
  f.setFailure(false);await f.store.rename(id,f.profile,'可重试');assert.equal((await f.store.list(f.profile))[0].label,'可重试');
});

test('separate backup controllers serialize read-modify-write operations for the same client',async()=>{
  const f=await fixture(),second=f.c.phigrosCloudSaves.backups(f.client),first=f.add(1),next=f.add(2);
  const [a,b]=await Promise.all([first,next]);await Promise.all([f.store.rename(a,f.profile,'A'),second.rename(b,f.profile,'B'),f.add(3)]);
  const items=await f.store.list(f.profile);assert.equal(items.length,3);assert.equal(items.find(v=>v.id===a).label,'A');assert.equal(items.find(v=>v.id===b).label,'B');
});

test('damaged archive bytes can be removed locally without touching other saved originals',async()=>{
  const f=await fixture(),id=await f.add(1),other=await f.add(2),files=await f.c.phigrosZip.read(f.datasets.get('cloud-save-backups'));
  files.set(`${id}.zip`,Uint8Array.of(0));f.datasets.set('cloud-save-backups',f.c.phigrosZip.write(files));await assert.rejects(f.store.get(id,f.profile,f.player.objectId),/校验/);
  await f.store.remove([id],f.profile);assert.equal((await f.store.list(f.profile))[0].id,other);
});

test('local presentation escapes names, supports metadata search and preserves comparison direction',async()=>{
  const f=await fixture();for(const name of ['catalogs','rks','history','history-model','history-views','history-editor','local-saves'])vm.runInContext(readFileSync(new URL(`../web/${name}.js`,import.meta.url),'utf8'),f.c);
  const a=await f.add(1),b=await f.add(2,{bytes:await archive(f.c,{score:960000,accuracy:96})});await f.store.rename(a,f.profile,'<img src=x onerror=alert(1)>');
  const items=await f.store.list(f.profile),V=f.c.phigrosLocalSaves,first=items.find(m=>m.id===a),second=items.find(m=>m.id===b);
  assert.match(V.row(first),/&lt;img/);assert.doesNotMatch(V.row(first),/<img/);assert.equal(V.filter(items,'2026/10/01').length,1);assert.equal(V.filter(items,'','upload').length,0);
  const old=await V.inspect(f.store,first,f.profile),next=await V.inspect(f.store,second,f.profile),comparison=V.compare(old,next);
  assert.equal(comparison.changed,1);assert.match(V.comparison(comparison).html,/980000 → 960000/);assert.match(V.comparison(V.compare(next,old)).html,/960000 → 980000/);
  assert.equal(V.compare(old,old).identical,true);assert.throws(()=>V.compare(old,{...next,meta:{...next.meta,objectId:'other'}}),/不同的游戏账号/);
});
