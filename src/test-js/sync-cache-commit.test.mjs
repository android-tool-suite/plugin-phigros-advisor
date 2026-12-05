const player={objectId:'fixture-player'},latest={modifiedAt:{iso:'2026-09-19T14:59:50.423Z'},gameFile:{url:'https://fixture.invalid/save'},summary:'fixture'};
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

function application(failWrite=false,pendingProfile='fixture',options={}){
  const elements=new Map(),writes=[],calls=[],datasets=new Map(),reports=[],notices=[];
  const element=()=>({dataset:{},style:{},classList:{add(){},remove(){},toggle(){}},addEventListener(){},replaceChildren(){},querySelector:()=>null,querySelectorAll:()=>[],closest:()=>null});
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const context=vm.createContext({TextEncoder,TextDecoder,Uint8Array,DataView,ArrayBuffer,crypto,console,setTimeout,clearTimeout,
    document:{getElementById:get,createElement:element,querySelector:()=>null,querySelectorAll:()=>[],head:element(),documentElement:element()},
    MutationObserver:class{observe(){}},getComputedStyle:()=>({colorScheme:'light'}),setInterval:()=>0,
    createFeedback:()=>text=>notices.push(text),createTabPager:()=>({root:()=>element(),syncTabs(){},refresh(){},initialize:()=>{}}),
    ats:{ready:new Promise(()=>{}),onEvent:()=>()=>{},
      readDataset:async id=>options.readDataset?options.readDataset(id,datasets):datasets.get(id)||(id==='profiles'?new TextEncoder().encode(JSON.stringify({profiles:[{id:'fixture',label:'Fixture'}],selectedProfile:'fixture'})):null),
      readBlob:async()=>{calls.push('readBlob');return new Uint8Array([1]);},
      request:async url=>{calls.push(url);const value=url.includes('/users/me')?player:url.includes('/gamesaves?')?{results:[latest]}:null;return{status:200,text:value?JSON.stringify(value):'',bytes:new Uint8Array([1])};},
      writeBlob:async()=>{},
      call:async(method,payload)=>{calls.push(method);if(method==='app.reportOperation'){reports.push({...payload,committedWrites:writes.length});if(options.reportError)throw Error('report unavailable');}if(method==='file.export.save')return options.exportResult||{};return method==='storage.secret.get'?{found:true,value:'fixture-token'}:method==='storage.kv.get'&&payload.key==='pending-cloud-sync'?{found:true,value:{profileId:pendingProfile,blobId:'fixture.pending',player,saveInfo:latest}}:{};},
      writeDataset:async(id,bytes)=>{if(failWrite&&id==='analysis-data')throw Error('disk full');writes.push({id,bytes});datasets.set(id,bytes);}},
  });
  context.window=context;
  context.phigrosCatalogBundle={snapshots:[{code:104,label:'fixture',revision:'a'.repeat(64),sourceRef:'b'.repeat(40),songs:save().records.map(r=>({id:r.id,title:r.title,constants:[0,1,2,3].map(i=>i===r.levelIndex?r.constant:0)})).filter((r,i,a)=>a.findIndex(x=>x.id===r.id)===i)}]};
  for(const song of context.phigrosCatalogBundle.snapshots[0].songs)for(const r of save().records)if(r.id===song.id)song.constants[r.levelIndex]=r.constant;

  for(const file of ['login','cloud-saves','operations','back-navigation','loading-feedback','catalogs','rks','history','history-model','history-views','history-editor','local-saves','sync-guard','zip','presentation','studio','push-target-cache','initial-load'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);
  context.phigrosPushTargets={prepare:(records,id)=>context.phigrosPushCache.create(records,id),get:async(records,id)=>({cache:await context.phigrosPushCache.create(records,id)})};
  context.phigrosSaveParser={parse:async()=>save(),parseSummary:()=>({gameVersion:104})};
  const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
  vm.runInContext(source.replace(/\}\)\(\);\s*$/,'globalThis.testCommit={state,pushLabel,commitCloudSave,load,syncNow,consumePendingSync,deleteToken,saveToken,manualSync,savePreviewImage,runAction,currentLoader:()=>localData};})();'),context);
  context.testCommit.state.profiles.selectedProfile='fixture';context.testCommit.state.profiles.profiles=[{id:'fixture',server:'CN',label:'Fixture'}];
  return{...context.testCommit,writes,calls,datasets,reports,notices,zip:context.phigrosZip,cache:context.phigrosPushCache};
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
  const originals=await app.zip.read(app.datasets.get('cloud-save-backups'));assert.ok([...originals.keys()].some(name=>name.endsWith('.zip')),'manual download must retain the original archive');
  assert.ok(app.calls.includes('readBlob'));assert.ok(app.calls.includes('storage.kv.delete'));
  assert.ok(app.calls.findIndex(c=>c.includes('/gamesaves?'))<app.calls.indexOf('readBlob'),'cloud metadata must precede pending consumption');
});

test('manual sync does not consume a different account pending result',async()=>{
  const app=application(false,'other-account');await app.load();
  assert.equal(await app.consumePendingSync('fixture'),false);
  assert.equal(app.writes.length,0);assert.equal(app.calls.includes('readBlob'),false);assert.equal(app.calls.includes('storage.kv.delete'),false);
});

test('removing login retains the selected profile, score archive and history',async()=>{
  const app=application();await app.load();await app.commitCloudSave(save(),'fixture');
  const archive=app.datasets.get('analysis-data');app.writes.length=0;
  await app.deleteToken('fixture',false);
  const profiles=JSON.parse(new TextDecoder().decode(app.datasets.get('profiles')));
  assert.equal(profiles.profiles[0].loggedOut,true);assert.equal(profiles.selectedProfile,'fixture');
  assert.equal(app.datasets.get('analysis-data'),archive);assert.ok(app.state.save.records.length);
  assert.deepEqual(app.writes.map(w=>w.id),['session-tokens','profiles']);
});

test('deleting a profile removes its saved files while retaining unrelated archives',async()=>{
  const app=application();await app.load();await app.commitCloudSave(save(),'fixture');
  const original=await app.zip.read(app.datasets.get('analysis-data'));
  const unrelated=new TextEncoder().encode('{"records":[]}');original.set('saves/save-other.json',unrelated);
  app.datasets.set('analysis-data',app.zip.write(original));await app.load();
  await app.deleteToken('fixture',true);
  const remaining=await app.zip.read(app.datasets.get('analysis-data'));
  assert.deepEqual([...remaining.keys()].sort(),['catalog-snapshots.json','saves/save-other.json']);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(remaining.get('catalog-snapshots.json'))),[]);
  assert.deepEqual(remaining.get('saves/save-other.json'),unrelated);
  const profiles=JSON.parse(new TextDecoder().decode(app.datasets.get('profiles')));
  assert.equal(profiles.profiles.length,0);assert.equal(profiles.selectedProfile,null);
});

test('a failed archive deletion keeps the profile and credentials untouched',async()=>{
  const app=application(true);await app.load();const original=app.state.profiles;
  await assert.rejects(app.deleteToken('fixture',true),/disk full/);
  assert.equal(app.state.profiles,original);assert.equal(app.calls.includes('storage.secret.delete'),false);assert.equal(app.writes.length,0);
});

test('manual cloud sync reports completion only after originals, analysis and profiles commit',async()=>{
  const app=application();await app.load();assert.equal(app.reports.length,0,'opening local data is not a global task');
  await app.manualSync();await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(app.reports.map(r=>r.status),['running','success']);assert.equal(app.reports[0].committedWrites,0);assert.equal(app.reports[1].committedWrites,3);
  assert.equal(app.state.pushStatus,'ready');
});

test('a failed real cloud commit reports failure rather than a successful sync',async()=>{
  const app=application(true);await app.load();await app.manualSync();await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(app.reports.map(r=>r.status),['running','failed']);assert.deepEqual(app.writes.map(w=>w.id),['cloud-save-backups']);assert.equal(app.state.save,null,'a failed analysis commit must not adopt the downloaded scores');
  assert.equal(app.reports[1].detail,'未完成，请返回插件查看详情');
});

test('image save reports success or cancellation from the file picker result, and cleans up the blob',async()=>{
  for(const cancelled of [false,true]){
    let resolve,reject;const exportResult=new Promise((yes,no)=>{resolve=yes;reject=no;});
    const app=application(false,'fixture',{exportResult});app.state.preview={kind:'b30',blob:{arrayBuffer:async()=>new Uint8Array([1,2]).buffer}};
    const saving=app.savePreviewImage();await new Promise(done=>setTimeout(done,0));assert.deepEqual(app.reports.map(r=>r.status),['running']);
    if(cancelled)reject(Object.assign(new Error('sensitive filename'),{code:'CANCELLED'}));else resolve({saved:true});
    await saving;await new Promise(done=>setTimeout(done,0));
    assert.equal(app.reports.at(-1).status,cancelled?'cancelled':'success');assert.ok(app.calls.includes('storage.blob.delete'));assert.doesNotMatch(JSON.stringify(app.reports),/sensitive filename/);
  }
});

test('reporting failure leaves actual sync and push-cache results successful',async()=>{
  const app=application(false,'fixture',{reportError:true});await app.load();await app.manualSync();await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(app.writes.map(w=>w.id),['cloud-save-backups','analysis-data','profiles']);assert.equal(app.state.pushStatus,'ready');assert.ok(app.state.save.records.length);
});

test('a slow failed refresh retains the complete visible snapshot and can be retried',async()=>{
  const options={},app=application(false,'fixture',options);await app.load();await app.commitCloudSave(save(),'fixture');
  const original={save:app.state.save,snapshot:app.state.snapshot,timeline:app.state.timeline,profiles:app.state.profiles,targets:app.state.pushTargets},loader=app.currentLoader();
  let rejectRead;options.readDataset=async(id,datasets)=>id==='analysis-data'?new Promise((_,reject)=>{rejectRead=reject;}):datasets.get(id)||null;
  const refreshing=app.load();await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(app.state.save,original.save);assert.equal(app.state.profiles,original.profiles);assert.equal(app.currentLoader(),loader);
  rejectRead(Error('temporary read failure'));await refreshing;
  for(const key of ['save','snapshot','timeline','profiles'])assert.equal(app.state[key],original[key]);
  assert.equal(app.state.pushTargets,original.targets);assert.equal(app.currentLoader(),loader);assert.ok(app.notices.at(-1).includes('已保留上次内容'));
  delete options.readDataset;await app.load();assert.notEqual(app.currentLoader(),loader);assert.deepEqual(JSON.parse(JSON.stringify(app.state.save.records)),JSON.parse(JSON.stringify(original.save.records)));assert.equal(app.state.loadedProfileId,'fixture');
});

test('malformed history cannot partially replace valid scores during refresh',async()=>{
  const app=application();await app.load();await app.commitCloudSave(save(),'fixture');const originalSave=app.state.save,originalHistory=app.state.timeline;
  const files=await app.zip.read(app.datasets.get('analysis-data')),different=save();different.records=[];
  files.set('saves/save-fixture.json',new TextEncoder().encode(JSON.stringify(different)));files.set('timeline-fixture.json',new TextEncoder().encode('{broken'));
  app.datasets.set('analysis-data',app.zip.write(files));await app.load();
  assert.equal(app.state.save,originalSave);assert.equal(app.state.timeline,originalHistory);assert.equal(app.currentLoader().has('analysis-data'),true);
});

test('a changed saved account is published with its records, never with the retained account snapshot',async()=>{
  const app=application();await app.load();await app.commitCloudSave(save(),'fixture');const previous=app.state.save,profiles=app.state.profiles;
  const changed={...profiles,selectedProfile:'new-profile',profiles:[...profiles.profiles,{id:'new-profile',label:'New'}]};
  app.datasets.set('profiles',new TextEncoder().encode(JSON.stringify(changed)));app.datasets.set('analysis-data',new Uint8Array([1]));await app.load();
  assert.equal(app.state.profiles,profiles);assert.equal(app.state.save,previous,'failed external selection refresh keeps the coherent old account and save');
  // Account management may already have committed the new selection before asking to reload.
  app.state.profiles=changed;await app.load();
  assert.equal(app.state.profiles.selectedProfile,'new-profile');assert.equal(app.state.save,null);assert.equal(app.state.snapshot,null);assert.equal(app.state.timeline.length,0);
  assert.equal(app.currentLoader().failed('analysis-data'),true);
});

test('a superseded refresh cannot publish an older account after a newer load completes',async()=>{
  const options={},app=application(false,'fixture',options);await app.load();await app.commitCloudSave(save(),'fixture');
  const firstProfiles=app.datasets.get('profiles'),archive=app.datasets.get('analysis-data');let releaseFirst,reads=0;
  options.readDataset=async(id,datasets)=>{if(id==='profiles'&&++reads===1)return new Promise(resolve=>{releaseFirst=resolve;});return datasets.get(id)||null;};
  const older=app.load();await new Promise(resolve=>setTimeout(resolve,0));
  const profiles={profiles:[{id:'new-profile',label:'New'}],selectedProfile:'new-profile'};
  app.datasets.set('profiles',new TextEncoder().encode(JSON.stringify(profiles)));
  const files=await app.zip.read(archive);files.set('saves/save-new-profile.json',new TextEncoder().encode(JSON.stringify({...save(),records:[]})));app.datasets.set('analysis-data',app.zip.write(files));
  await app.load();releaseFirst(firstProfiles);await older;
  assert.equal(app.state.profiles.selectedProfile,'new-profile');assert.equal(app.state.loadedProfileId,'new-profile');assert.equal(app.state.save.records.length,0);
});

test('Phi remains explicit while catalog calculations are unavailable',()=>{
  const app=application();app.state.pushStatus='unavailable';
  assert.equal(app.pushLabel('fixture',1000000),'已达 Phi');
  assert.equal(app.pushLabel('fixture',999999),'待补齐定数');
  app.state.pushStatus='error';assert.equal(app.pushLabel('fixture',1000000),'已达 Phi');
});

test('an incomplete old account is never retained after a committed selection changes',async()=>{
  const options={},app=application(false,'fixture',options),incomplete=save();incomplete.profile.gameVersion=1;
  const archive=app.zip.write(new Map([['saves/save-fixture.json',new TextEncoder().encode(JSON.stringify(incomplete))]]));
  app.datasets.set('analysis-data',archive);await app.load();
  assert.ok(app.state.save);assert.equal(app.state.snapshot,null);assert.equal(app.state.timeline.length,1);assert.equal(app.state.timeline[0].source.gameVersion,1);assert.equal(app.state.loadedProfileId,'fixture');
  const selected={...app.state.profiles,selectedProfile:'new-profile',profiles:[...app.state.profiles.profiles,{id:'new-profile',label:'New'}]};
  app.state.profiles=selected;app.datasets.set('profiles',new TextEncoder().encode(JSON.stringify(selected)));
  options.readDataset=async(id,datasets)=>{if(id==='analysis-data')throw Error('new account archive unavailable');return datasets.get(id)||null;};
  await app.load();
  assert.equal(app.state.profiles.selectedProfile,'new-profile');assert.equal(app.state.save,null);assert.equal(app.state.snapshot,null);assert.equal(app.state.timeline.length,0);
  assert.equal(app.currentLoader().failed('analysis-data'),true);assert.equal(app.datasets.get('analysis-data'),archive);assert.equal(app.writes.length,0);
});

test('a failed refresh of the same incomplete account preserves its existing save',async()=>{
  const options={},app=application(false,'fixture',options),incomplete=save();incomplete.profile.gameVersion=1;
  app.datasets.set('analysis-data',app.zip.write(new Map([['saves/save-fixture.json',new TextEncoder().encode(JSON.stringify(incomplete))]])));
  await app.load();const previous=app.state.save;assert.ok(previous);assert.equal(app.state.snapshot,null);
  options.readDataset=async(id,datasets)=>{if(id==='analysis-data')throw Error('temporary read failure');return datasets.get(id)||null;};
  await app.load();assert.equal(app.state.save,previous);assert.equal(app.state.loadedProfileId,'fixture');assert.equal(app.state.profiles.selectedProfile,'fixture');assert.equal(app.writes.length,0);
});
