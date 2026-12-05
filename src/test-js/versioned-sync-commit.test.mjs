import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const player={objectId:'fixture-player'},latest={modifiedAt:{iso:'2026-09-19T14:59:50.423Z'},gameFile:{url:'https://fixture.invalid/save'},summary:'fixture'};
function application(failWrite=false,pendingProfile='fixture',pendingSave=latest){
  const elements=new Map(),writes=[],calls=[],failures={write:failWrite};
  const element=()=>({dataset:{},style:{},classList:{add(){},remove(){},toggle(){}},addEventListener(){},replaceChildren(){},querySelector:()=>null,querySelectorAll:()=>[],closest:()=>null});
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const context=vm.createContext({TextEncoder,TextDecoder,Uint8Array,DataView,ArrayBuffer,crypto,console,setTimeout,clearTimeout,
    document:{getElementById:get,createElement:element,querySelector:()=>null,querySelectorAll:()=>[],head:element(),documentElement:element()},
    MutationObserver:class{observe(){}},getComputedStyle:()=>({colorScheme:'light'}),setInterval:()=>0,
    createFeedback:()=>()=>{},createTabPager:()=>({root:()=>element(),syncTabs(){},refresh(){},initialize:()=>{}}),
    ats:{ready:new Promise(()=>{}),onEvent:()=>()=>{},
      readDataset:async id=>id==='profiles'?new TextEncoder().encode(JSON.stringify({profiles:[{id:'fixture',label:'Fixture'}],selectedProfile:'fixture'})):null,
      readBlob:async()=>{calls.push('readBlob');return new Uint8Array([1]);},
      request:async url=>{calls.push(url);const value=url.includes('/users/me')?player:url.includes('/gamesaves?')?{results:[latest]}:null;return {status:200,text:value?JSON.stringify(value):'',bytes:new Uint8Array([1])};},
      call:async(method,payload)=>{calls.push(method);return method==='storage.secret.get'?{found:true,value:'fixture-token'}:method==='storage.kv.get'&&payload.key==='pending-cloud-sync'?{found:true,value:{profileId:pendingProfile,blobId:'fixture.pending',player,saveInfo:pendingSave}}:{};},
      writeDataset:async(id,bytes)=>{if(failures.write&&id==='analysis-data')throw Error('disk full');writes.push({id,bytes});}},
  });
  context.window=context;
  context.phigrosCatalogBundle={snapshots:[{code:104,label:'fixture',revision:'a'.repeat(64),sourceRef:'b'.repeat(40),songs:save().records.map(r=>({id:r.id,title:r.title,constants:[0,1,2,3].map(i=>i===r.levelIndex?r.constant:0)})).filter((r,i,a)=>a.findIndex(x=>x.id===r.id)===i)}]};
  for(const song of context.phigrosCatalogBundle.snapshots[0].songs)for(const r of save().records)if(r.id===song.id)song.constants[r.levelIndex]=r.constant;
  for(const file of ['login','cloud-saves','operations','back-navigation','loading-feedback','catalogs','rks','history','history-model','history-views','history-editor','local-saves','sync-guard','zip','presentation','push-target-cache','initial-load'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);
  context.phigrosPushTargets={prepare:(records,id)=>context.phigrosPushCache.create(records,id)};
  context.phigrosSaveParser={parse:async()=>save(),parseSummary:()=>({gameVersion:104})};
  const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
  vm.runInContext(source.replace(/\}\)\(\);\s*$/,'globalThis.testCommit={state,commitCloudSave,load,syncNow,consumePendingSync,recheckHistory};})();'),context);
  context.testCommit.state.profiles.selectedProfile='fixture';context.testCommit.state.profiles.profiles=[{id:'fixture',server:'CN',label:'Fixture'}];
  return{...context.testCommit,writes,calls,failWrites:()=>{failures.write=true;},zip:context.phigrosZip,cache:context.phigrosPushCache};
}
const save=()=>{const value=JSON.parse(readFileSync(new URL('../test/resources/legacy/save-cn-main.json',import.meta.url),'utf8'));value.profile.objectId=player.objectId;value.profile.saveUpdatedAt=latest.modifiedAt.iso;value.records.forEach(r=>r.rksRule='p1-b19');return value;};

test('the actual sync commit writes records and validated push cache in one analysis archive',async()=>{
  const app=application(),next=save();await app.commitCloudSave(next,'fixture');
  assert.deepEqual(app.writes.map(w=>w.id),['analysis-data','profiles']);
  const files=await app.zip.read(app.writes[0].bytes),stored=JSON.parse(new TextDecoder().decode(files.get('saves/save-fixture.json')));
  assert.deepEqual(stored.records,next.records);
  assert.equal(await app.cache.valid(stored.pushTargetCache,stored.records,'fixture',await app.cache.fingerprint(stored.records,'fixture')),true);
  assert.equal(app.state.pushStatus,'ready');assert.ok(Object.keys(app.state.pushTargets).length);
  assert.equal(next.pushTargetCache,undefined,'caller input stays unchanged');
});

test('failed analysis commit preserves the old in-memory files and current save',async()=>{
  const app=application(true),originalFiles=app.state.analysisFiles,oldSave=save();app.state.save=oldSave;
  await assert.rejects(app.commitCloudSave(save(),'fixture'),/disk full/);
  assert.equal(app.state.analysisFiles,originalFiles);assert.equal(originalFiles.size,0);assert.equal(app.state.save,oldSave);assert.equal(app.writes.length,0);
});

test('opening a page never applies pending cloud data; the explicit sync action does',async()=>{
  const app=application();await app.load();
  assert.equal(app.writes.length,0);assert.equal(app.calls.length,0);
  await app.syncNow();assert.deepEqual(app.writes.map(w=>w.id),['cloud-save-backups','analysis-data','profiles']);
  assert.ok(app.calls.includes('readBlob'));assert.ok(app.calls.includes('storage.kv.delete'));
  assert.ok(app.calls.findIndex(c=>c.includes('/gamesaves?'))<app.calls.indexOf('readBlob'),'cloud metadata must precede pending consumption');
});

test('manual sync does not consume a different account pending result',async()=>{
  const app=application(false,'other-account');await app.load();
  assert.equal(await app.consumePendingSync('fixture'),false);
  assert.equal(app.writes.length,0);assert.equal(app.calls.includes('readBlob'),false);assert.equal(app.calls.includes('storage.kv.delete'),false);
});

test('failed history rewrite preserves the current archive, timeline and source save',async()=>{
  const app=application();await app.commitCloudSave(save(),'fixture');
  const files=app.state.analysisFiles,timeline=app.state.timeline,current=app.state.save;
  const evidence=JSON.stringify(timeline);app.failWrites();
  await assert.rejects(app.recheckHistory(),/disk full/);
  assert.equal(app.state.analysisFiles,files);assert.equal(app.state.timeline,timeline);assert.equal(app.state.save,current);
  assert.equal(JSON.stringify(timeline),evidence);assert.equal(app.writes.length,2);
});

test('failed pending sync keeps its source blob for retry',async()=>{
  const app=application(true);await app.load();
  await assert.rejects(app.consumePendingSync('fixture',player,latest),/disk full/);
  assert.equal(app.calls.includes('storage.blob.delete'),false);assert.equal(app.calls.includes('storage.kv.delete'),false);
});

test('obsolete pending package is removed and the same manual sync downloads the latest cloud save',async()=>{
  const app=application(false,'fixture',{...latest,modifiedAt:{iso:'2026-09-12T10:52:28.961Z'}});await app.load();await app.syncNow();
  assert.equal(app.calls.includes('readBlob'),false);assert.ok(app.calls.includes('storage.kv.delete'));
  assert.ok(app.calls.includes(latest.gameFile.url));assert.deepEqual(app.writes.map(w=>w.id),['cloud-save-backups','analysis-data','profiles']);
});

test('commit rejects stale or regressed snapshots and duplicate content does not create history',async()=>{
  const app=application();await app.commitCloudSave(save(),'fixture');const count=app.state.timeline.length;
  const same=save();same.profile.saveUpdatedAt='2026-09-20T00:00:00Z';await app.commitCloudSave(same,'fixture');assert.equal(app.state.timeline.length,count);
  const stale=save();await assert.rejects(app.commitCloudSave(stale,'fixture'),/早于/);
  const decline=structuredClone(same);decline.profile.saveUpdatedAt='2026-09-21T00:00:00Z';decline.records[0].score--;await assert.rejects(app.commitCloudSave(decline,'fixture'),/回退/);
  assert.equal(app.state.timeline.length,count);assert.equal(app.state.actualSave.profile.saveUpdatedAt,same.profile.saveUpdatedAt);assert.equal(app.state.save.profile.cloudInfoUpdatedAt,same.profile.saveUpdatedAt);assert.equal(app.state.save.profile.saveUpdatedAt,save().profile.saveUpdatedAt);
});

test('a missing version uses the nearest older catalog and preserves cloud scores, version and official RKS',async()=>{
  const app=application(),next=save();next.profile.gameVersion=999;
  await app.commitCloudSave(next,'fixture');
  assert.equal(app.state.save.analysis.catalogFallback,true);assert.equal(app.state.save.analysis.catalogCode,104);assert.ok(app.state.snapshot);
  assert.equal(app.state.save.profile.gameVersion,999);assert.equal(app.state.snapshot.rule.id,'p3-b27');
  assert.equal(app.state.save.profile.officialRks,next.profile.officialRks);
  assert.deepEqual(app.state.save.records.map(r=>[r.score,r.accuracy]),next.records.map(r=>[r.score,r.accuracy]));
  assert.notEqual(app.state.pushStatus,'unavailable');assert.equal(app.writes.length,2);
});

test('Dataset commits wait for derived-cache storage handles to drain',async()=>{
  const app=application();let release;
  app.state.pushPromise=new Promise(resolve=>{release=resolve;});
  const commit=app.commitCloudSave(save(),'fixture');
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(app.writes.length,0,'no generation switch while cache IO is outstanding');
  release(null);await commit;assert.deepEqual(app.writes.map(w=>w.id),['analysis-data','profiles']);
});
