import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {environment,archive,fakeCloud,saveSummary,md5} from './helpers/cloud-fixture.mjs';

async function application({progressVersion=6,keyVersion=3}={}){
  const base=environment(),original=await archive(base,{progressVersion,keyVersion}),candidate=await archive(base,{score:960000,accuracy:96,progressVersion,keyVersion,extraProgressBytes:[250,206,progressVersion]}),cloud=fakeCloud(base,original),datasets=new Map(),calls=[],elements=new Map();let failLocal=false,failAfterCloud=false;
  const element=()=>({dataset:{},style:{},handlers:new Map(),classList:{add(){},remove(){},toggle(){}},addEventListener(name,handler){if(!this.handlers.has(name))this.handlers.set(name,[]);this.handlers.get(name).push(handler);},fire(name){for(const handler of this.handlers.get(name)||[])handler({target:this,preventDefault(){}});},replaceChildren(){},querySelector:()=>null,querySelectorAll:()=>[],closest:()=>null,open:false,showModal(){this.open=true;},close(){this.open=false;},value:'',innerHTML:'',textContent:'',hidden:false});
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const profile={id:'fixture-profile',label:'Fixture account',server:'CN'};
  datasets.set('profiles',new TextEncoder().encode(JSON.stringify({formatVersion:1,profiles:[profile],selectedProfile:profile.id})));
  const ats={ready:new Promise(()=>{}),onEvent:()=>()=>{},fromBase64:value=>Uint8Array.from(atob(value),v=>v.charCodeAt(0)),
    readDataset:async id=>datasets.get(id)||null,writeDataset:async(id,bytes)=>{if(failLocal===id&&(!failAfterCloud||cloud.record().gameFile.objectId==='new-file'))throw Error('disk full');datasets.set(id,bytes);},
    request:async(url,options)=>{
      // The application chooses its real server config; transport stays inside this fixture.
      return cloudRequest(url.replace('https://rak3ffdi.cloud.tds1.tapapis.cn/1.1','https://fixture.tapapis.cn/1.1'),options);
    },
    call:async(method,payload)=>{calls.push({method,payload});if(method==='storage.secret.get')return{found:true,value:'fixture-session-token'};if(method==='file.import.pick')throw Error('External file import must never be requested');return{};}};
  // Reuse the protocol fixture's transport, retaining its conditional-write and readback behavior.
  const cloudRequest=(url,options)=>cloud.request(url,options);
  const c=vm.createContext({TextEncoder,TextDecoder,Uint8Array,Uint32Array,DataView,ArrayBuffer,URL,crypto,atob,btoa,console,setTimeout,clearTimeout,queueMicrotask,
    document:{getElementById:get,createElement:element,querySelector:()=>null,querySelectorAll:()=>[],head:element(),documentElement:element()},MutationObserver:class{observe(){}},getComputedStyle:()=>({colorScheme:'light'}),setInterval:()=>0,createFeedback:()=>()=>{},createTabPager:()=>({root:()=>element(),syncTabs(){},refresh(){},initialize:async()=>{}}),ats});c.window=c;
  c.phigrosCatalogBundle={snapshots:[{code:154,label:'Fixture version',revision:'a'.repeat(64),sourceRef:'b'.repeat(40),songs:[{id:'fixture.song',title:'Fixture song',constants:[4,8,15,16]}]}]};
  for(const name of ['login','cloud-saves','operations','back-navigation','loading-feedback','catalogs','rks','history','history-model','history-views','history-editor','local-saves','sync-guard','zip','save-parser','presentation','studio','push-target-cache','initial-load'])vm.runInContext(readFileSync(new URL(`../web/${name}.js`,import.meta.url),'utf8'),c);
  c.phigrosPushTargets={prepare:(records,id)=>c.phigrosPushCache.create(records,id),get:async(records,id)=>({cache:await c.phigrosPushCache.create(records,id)})};
  const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');vm.runInContext(source.replace(/\}\)\(\);\s*$/,'globalThis.fixture={state,load,openCloudSaves,selectCloudBackup,previewCloudBackup,chooseCloudHistory,resumeCloudUpload,historyContext,historyEditor,recheckHistory,confirmCloudUpload,commitCloudSave,parseCloud,localSaves,upload:()=>cloudUpload};})();'),c);
  await c.fixture.load();return {app:c.fixture,c,ats,datasets,calls,cloud,get,profile,original,candidate,failLocal:(id='analysis-data',afterCloud=true)=>{failLocal=id;failAfterCloud=afterCloud;},recover:()=>{failLocal=false;}};
}
async function retainCandidate(f,overrides={}){
  const expected=await f.cloud.client.latest(),summary=saveSummary({officialRks:0.4});
  const save={...expected.save,updatedAt:'2026-10-13T00:00:00.000Z',modifiedAt:{__type:'Date',iso:'2026-10-13T00:00:00.000Z'},summary,gameFile:{objectId:'fixture-retained-file',metaData:{_checksum:md5(f.candidate),size:f.candidate.length}},...overrides};
  const id=await f.c.phigrosCloudSaves.backups(f.ats).keep(f.candidate,expected.player,save,f.profile);return{id,summary:save.summary};
}
async function previewCandidate(f,id){await f.app.openCloudSaves(f.profile.id);f.app.selectCloudBackup(id);await f.app.previewCloudBackup();f.app.chooseCloudHistory('append');}
async function ownThenGuest(f,id){const latest=await f.cloud.client.latest(),original=await f.c.phigrosCloudSaves.backups(f.ats).get(id,f.profile,latest.player.objectId);await f.app.commitCloudSave(await f.c.phigrosSaveParser.parse(original.bytes,latest.player,original.meta.saveInfo,[]),f.profile.id);await f.app.commitCloudSave(await f.c.phigrosSaveParser.parse(f.original,latest.player,latest.save,[]),f.profile.id);}

test('each upload requires an explicit timeline policy, including after reopening its preview',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await f.app.openCloudSaves(f.profile.id);await f.app.previewCloudBackup(id);assert.equal(f.app.upload().historyPlan,null);await assert.rejects(f.app.confirmCloudUpload(),/明确选择/);assert.equal(f.cloud.calls.some(c=>c.method==='POST'||c.method==='PUT'),false);
  f.app.chooseCloudHistory('append');await f.app.previewCloudBackup(id);assert.equal(f.app.upload().historyPlan,null);
});
test('upload recovery hides the interval, and showing hidden samples selects their grades without changing cloud data',async()=>{
 const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);await previewCandidate(f,id);f.app.chooseCloudHistory('restore');await f.app.confirmCloudUpload();assert.equal(f.app.state.save.records[0].score,960000);const requests=f.cloud.calls.length,editor=f.app.historyEditor;await editor.open();const guest=editor.current().model.facts[1].id;editor.preview({kind:'show',ids:[guest]});await editor.apply();assert.equal(f.app.state.save.records[0].score,980000);assert.equal(f.app.state.actualSave.records[0].score,960000);editor.preview({kind:'hide',ids:[guest]});await editor.apply();await f.app.recheckHistory();assert.equal(f.app.state.save.records[0].score,960000);assert.equal(f.app.state.timeline.length,1);assert.equal(f.cloud.calls.length,requests);
});

test('a verified restore survives closing the page and retries only local storage with its original policy',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);await previewCandidate(f,id);f.app.chooseCloudHistory('restore');f.failLocal();await assert.rejects(f.app.confirmCloudUpload(),/本机保存失败/);const remote=f.cloud.calls.filter(c=>c.method==='PUT'||c.method==='POST').length;
  f.recover();await f.app.load();f.get('cloud-dialog').close();f.get('cloud-dialog').fire('close');await f.app.openCloudSaves(f.profile.id);assert.ok(f.app.upload().pendingOperation);await f.app.resumeCloudUpload();assert.equal(f.app.upload().historyMode,'restore');await f.app.confirmCloudUpload();assert.equal(f.app.state.timeline.length,1);assert.equal(f.cloud.calls.filter(c=>c.method==='PUT'||c.method==='POST').length,remote);
});
test('failing to persist the policy stops before any remote mutation',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);f.failLocal('analysis-data',false);await assert.rejects(f.app.confirmCloudUpload(),/disk full/);assert.equal(f.cloud.calls.some(c=>c.method==='PUT'||c.method==='POST'),false);f.recover();await f.app.confirmCloudUpload();assert.equal(f.app.state.save.records[0].score,960000);
});
test('the expanded history archive refuses an unreadable entry count before writing',async()=>{const f=await application(),files=new Map(Array.from({length:4097},(_,i)=>[`unrelated-${i}.json`,new TextEncoder().encode('{}')]));f.app.state.analysisFiles=files;const latest=await f.cloud.client.latest(),next=await f.c.phigrosSaveParser.parse(f.original,latest.player,latest.save,[]);await assert.rejects(f.app.commitCloudSave(next,f.profile.id),/4096/);assert.equal(f.app.state.analysisFiles,files);assert.equal(f.datasets.has('analysis-data'),false);});
test('raw files required by an unfinished upload cannot be deleted through local management',async()=>{const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);f.failLocal();await assert.rejects(f.app.confirmCloudUpload(),/本机保存失败/);const manager=f.app.localSaves;await manager.open(f.profile.id);await assert.rejects(manager.planDeletion([id]),/尚未完成的上传/);f.recover();await f.app.confirmCloudUpload();await manager.planDeletion([id]);await manager.confirmDeletion();assert.equal((await f.c.phigrosCloudSaves.backups(f.ats).list(f.profile)).some(item=>item.id===id),false);});
test('cleaning completed raw backups does not block later sync or recreate upload nodes',async()=>{const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);await f.app.confirmCloudUpload();const backups=f.c.phigrosCloudSaves.backups(f.ats),items=await backups.list(f.profile);await backups.remove(items.map(item=>item.id),f.profile);const latest=await f.cloud.client.latest(),next=await f.app.parseCloud(f.candidate,latest.player,latest.save,f.profile.id);await f.app.commitCloudSave(next,f.profile.id);assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].origin,'upload');});
test('failing the candidate receipt stops before switching the cloud record and preserves the cloud',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);const write=f.ats.writeDataset;f.ats.writeDataset=async(key,bytes)=>{if(key==='analysis-data'){const files=await f.c.phigrosZip.read(bytes),ops=JSON.parse(new TextDecoder().decode(files.get(f.c.phigrosHistoryModel.paths(f.profile.id).operations)));if(ops.some(o=>o.status==='candidate'))throw Error('candidate disk failure');}return write(key,bytes);};
  await assert.rejects(f.app.confirmCloudUpload(),/candidate disk failure/);assert.equal(f.cloud.record().gameFile.objectId,'old-file');assert.equal(f.cloud.calls.some(c=>c.url.includes('/classes/_GameSave/')),false);
});
test('external visibility changes invalidate a preview before cloud writing',async()=>{
 const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);await previewCandidate(f,id);const M=f.c.phigrosHistoryModel,c=f.app.historyContext(f.profile.id),plan=M.planHistoryEdit(c.model,{kind:'hide',ids:[c.model.facts[0].id]},c.store),m=M.applyHistoryPlan(c.model,plan,c.store),files=new Map(f.app.state.analysisFiles);M.writeModel(files,m,M.materializeTimeline(m,c.store),c.latest,c.store);f.datasets.set('analysis-data',f.c.phigrosZip.write(files));await assert.rejects(f.app.confirmCloudUpload(),/时间线已变化/);assert.equal(f.cloud.calls.some(c=>c.method==='PUT'||c.method==='POST'),false);
});

test('failed permanent deletion preserves data and preview; cancelling selection never deletes',async()=>{
 const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);const editor=f.app.historyEditor;await editor.open();const guest=editor.current().model.facts[1].id;editor.preview({kind:'delete',ids:[guest]});f.failLocal('analysis-data',false);await assert.rejects(editor.apply(),/disk full/);assert.equal(editor.current().mode,'preview');assert.equal(f.app.historyContext(f.profile.id).model.facts.length,2);editor.back();editor.back();assert.equal(f.get('history-editor-dialog').open,false);assert.equal(f.app.state.save.records[0].score,980000);f.recover();await editor.open();editor.preview({kind:'delete',ids:[guest]});await editor.apply();assert.equal(f.app.state.save.records[0].score,960000);assert.equal(f.app.state.actualSave.records[0].score,980000);assert.equal(f.app.historyContext(f.profile.id).model.deletions.length,1);
});

test('a missing matching snapshot needs a separate new-start choice and records its confirmed time',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);f.app.chooseCloudHistory('restore');assert.equal(f.app.upload().historyPlan,null);await assert.rejects(f.app.confirmCloudUpload(),/明确选择/);f.app.chooseCloudHistory('restore',null,true);await f.app.confirmCloudUpload();assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].previousSource,null);assert.equal(f.app.state.timeline[0].saveTimestamp,f.app.state.save.profile.saveUpdatedAt);
});
test('an external visibility change after cloud success requires a fresh local plan and no second upload',async()=>{
 const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);await previewCandidate(f,id);f.app.chooseCloudHistory('restore');f.failLocal();await assert.rejects(f.app.confirmCloudUpload(),/本机保存失败/);f.recover();const M=f.c.phigrosHistoryModel,c=f.app.historyContext(f.profile.id),plan=M.planHistoryEdit(c.model,{kind:'hide',ids:[c.model.facts[1].id]},c.store),m=M.applyHistoryPlan(c.model,plan,c.store),files=new Map(f.app.state.analysisFiles);M.writeModel(files,m,M.materializeTimeline(m,c.store),c.latest,c.store);f.datasets.set('analysis-data',f.c.phigrosZip.write(files));const writes=f.cloud.calls.filter(c=>c.method==='PUT'||c.method==='POST').length;await assert.rejects(f.app.confirmCloudUpload(),/已变化/);f.get('cloud-dialog').close();f.get('cloud-dialog').fire('close');await f.app.openCloudSaves(f.profile.id);await f.app.resumeCloudUpload();assert.equal(f.app.upload().historyPlan,null);f.app.chooseCloudHistory('restore');await f.app.confirmCloudUpload();assert.equal(f.app.state.save.records[0].score,960000);assert.equal(f.cloud.calls.filter(c=>c.method==='PUT'||c.method==='POST').length,writes);
});

test('hiding every node empties all displayed grades while preserving the cloud baseline',async()=>{
 const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);const editor=f.app.historyEditor;await editor.open();editor.preview({kind:'hide',ids:editor.current().model.facts.map(f=>f.id)});await editor.apply();assert.equal(f.app.state.save,null);assert.equal(f.app.state.snapshot,null);assert.deepEqual(Array.from(f.app.state.timeline),[]);assert.equal(f.app.state.actualSave.records[0].score,980000);assert.match(f.c.phigrosStudio.overview(f.app.state,f.profile,''),/当前没有显示的成绩/);editor.preview({kind:'show',ids:[editor.current().model.facts[0].id]});await editor.apply();assert.equal(f.app.state.save.records[0].score,960000);
});
test('duplicate cloud downloads do not restore a hidden latest sample, and stale checks still use the actual cloud baseline',async()=>{const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);const editor=f.app.historyEditor;await editor.open();editor.preview({kind:'hide',ids:[editor.current().model.facts[1].id]});await editor.apply();assert.equal(f.app.state.save.records[0].score,960000);const latest=await f.cloud.client.latest(),next=await f.app.parseCloud(f.original,latest.player,latest.save,f.profile.id);await f.app.commitCloudSave(next,f.profile.id);assert.equal(f.app.state.save.records[0].score,960000);assert.equal(f.app.state.actualSave.records[0].score,980000);const stale={...next,profile:{...next.profile,saveUpdatedAt:'2020-01-01T00:00:00Z'}};await assert.rejects(f.app.commitCloudSave(stale,f.profile.id),/早于/);});
test('deleting all samples remains empty after reopening and re-reading the same cloud save',async()=>{const f=await application(),{id}=await retainCandidate(f);await ownThenGuest(f,id);const editor=f.app.historyEditor;await editor.open();editor.preview({kind:'delete',ids:editor.current().model.facts.map(f=>f.id)});await editor.apply();await f.app.load();assert.equal(f.app.state.save,null);const latest=await f.cloud.client.latest(),next=await f.app.parseCloud(f.original,latest.player,latest.save,f.profile.id);await f.app.commitCloudSave(next,f.profile.id);assert.equal(f.app.state.save,null);assert.equal(f.app.state.snapshot,null);assert.equal(f.app.historyContext(f.profile.id).model.facts.length,0);assert.equal(f.app.state.actualSave.records.length,1);});

test('the upload picker requires an explicit account-bound selection and renders readable metadata rows',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await f.app.openCloudSaves(f.profile.id);
  assert.equal(f.app.upload().selectedId,null);await assert.rejects(f.app.confirmCloudUpload(),/先预览/);
  assert.match(f.get('cloud-actions').innerHTML,/id="cloud-preview-backup" disabled/);assert.match(f.get('cloud-save-rows').innerHTML,/type="radio"/);assert.match(f.get('cloud-save-rows').innerHTML,/下载原件/);assert.match(f.get('cloud-save-rows').innerHTML,/RKS/);assert.doesNotMatch(f.get('cloud-content').innerHTML,/<select/);
  await assert.rejects(f.app.previewCloudBackup(),/先选择/);assert.throws(()=>f.app.selectCloudBackup('other-profile-original'),/此账号/);
  f.app.selectCloudBackup(id);assert.equal(f.app.upload().selectedId,id);assert.match(f.get('cloud-selected-name').textContent,/已选/);assert.equal(f.cloud.calls.some(call=>call.method==='PUT'||call.method==='POST'),false);
  f.get('cloud-save-search').value='no-such-save';f.get('cloud-save-search').fire('input');assert.equal(f.app.upload().selectedId,null);assert.equal(f.get('cloud-preview-backup').disabled,true);await assert.rejects(f.app.previewCloudBackup(),/先选择/);
});

test('the local manager can inspect, rename and compare originals while logged out without reading credentials or networking',async()=>{
  const f=await application(),expected=await f.cloud.client.latest();await f.c.phigrosCloudSaves.backups(f.ats).keep(f.original,expected.player,expected.save,f.profile);
  const {id}=await retainCandidate(f),requests=f.cloud.calls.length,calls=f.calls.length;f.app.state.profiles.profiles[0].loggedOut=true;
  const manager=f.app.localSaves;await manager.open(f.profile.id);assert.equal(f.get('local-saves-dialog').open,true);assert.equal(manager.current().items.length,2);
  await manager.openDetail(id);assert.match(f.get('local-saves-content').innerHTML,/分片版本|gameProgress/);assert.doesNotMatch(f.get('local-saves-actions').innerHTML,/id="local-upload"/);
  await manager.rename('恢复前的原件');assert.equal(manager.current().detail.meta.label,'恢复前的原件');
  manager.back();for(const item of manager.current().items)manager.selection(item.id,true);await manager.compareSelected();assert.equal(manager.current().comparison.changed,1);assert.match(f.get('local-saves-content').innerHTML,/960000 → 980000/);
  assert.equal(f.cloud.calls.length,requests);assert.equal(f.calls.length,calls);assert.equal(f.datasets.has('analysis-data'),false);
});

test('the local manager preserves confirmation and original bytes after a failed deletion, and cancel never deletes',async()=>{
  const f=await application(),{id}=await retainCandidate(f),manager=f.app.localSaves;await manager.open(f.profile.id);await manager.openDetail(id);
  await manager.planDeletion([id],'detail');manager.back();assert.equal(manager.current().mode,'detail');assert.equal((await f.c.phigrosCloudSaves.backups(f.ats).list(f.profile)).length,1);
  await manager.planDeletion([id],'detail');f.failLocal('cloud-save-backups',false);await assert.rejects(manager.confirmDeletion(),/disk full/);assert.equal(manager.current().mode,'delete');
  f.recover();await manager.confirmDeletion();assert.equal(manager.current().mode,'list');assert.equal(manager.current().items.length,0);assert.equal(f.cloud.calls.some(call=>call.method==='PUT'||call.method==='POST'),false);
});

test('native back steps through local details and stale close events cannot erase a reopened manager',async()=>{
  const f=await application(),{id}=await retainCandidate(f),manager=f.app.localSaves;await manager.open(f.profile.id);await manager.openDetail(id);
  f.app.state.loading=true;manager.back();assert.equal(manager.current().mode,'detail');f.app.state.loading=false;manager.back();assert.equal(manager.current().mode,'list');
  f.get('local-saves-dialog').close();await manager.open(f.profile.id);f.get('local-saves-dialog').fire('close');assert.ok(manager.current());
});
test('a late rename refresh cannot navigate a newly reopened local manager',async()=>{
  const f=await application(),{id}=await retainCandidate(f),manager=f.app.localSaves;await manager.open(f.profile.id);await manager.openDetail(id);
  const original=f.ats.readDataset;let reads=0,release,entered;const blocked=new Promise(resolve=>{release=resolve;}),waiting=new Promise(resolve=>{entered=resolve;});
  f.ats.readDataset=async key=>{const bytes=await original(key);if(key==='cloud-save-backups'&&++reads===2){entered();await blocked;}return bytes;};
  const saving=manager.rename('名称已提交');await waiting;f.get('local-saves-dialog').close();f.get('local-saves-dialog').fire('close');await manager.open(f.profile.id);release();await saving;
  assert.equal(manager.current().mode,'list');assert.equal(manager.current().items[0].label,'名称已提交');
});
test('retained original selection previews without remote writes, then uploads and adopts the verified archive',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);
  assert.ok(f.app.upload().preview);assert.equal(f.cloud.calls.some(call=>call.method==='PUT'||call.method==='POST'),false);assert.equal(f.datasets.has('analysis-data'),false);
  assert.equal(f.calls.some(call=>call.method==='file.import.pick'),false);
  assert.ok(f.get('cloud-content').innerHTML.includes('将上传的存档'));assert.ok(f.get('cloud-actions').innerHTML.includes('确认覆盖云存档'));
  await f.app.confirmCloudUpload();assert.equal(f.app.state.save.records[0].score,960000);assert.equal(f.app.state.save.profile.gameVersion,154);assert.equal(f.get('cloud-dialog').open,false);
  const event=f.app.state.timeline[0];assert.equal(event.origin,'upload');assert.equal(event.previousSource,null);assert.equal(event.rawChanges[0].next.score,960000);assert.equal(f.app.historyContext(f.profile.id).model.facts.at(-1).event.baseline.records[0].score,980000);
  const originals=await f.c.phigrosCloudSaves.backups(f.ats).list(f.profile);assert.equal(originals.length,3);assert.ok(originals.some(item=>item.kind==='before-upload'));assert.ok(originals.some(item=>item.kind==='upload'));
});
test('saved originals use their exact bytes and original summary, including deliberate rollback',async()=>{
  const f=await application(),expected=await f.cloud.client.latest();
  const newer=await f.c.phigrosSaveParser.parse(f.original,expected.player,expected.save,[{id:'fixture.song',constants:[4,8,15,16]}]);await f.app.commitCloudSave(newer,f.profile.id);
  const opaque=Buffer.concat([Buffer.from(saveSummary({...newer.profile,officialRks:0.4}), 'base64'),Buffer.from([250,206,1,2])]).toString('base64');
  const {id,summary}=await retainCandidate(f,{summary:opaque});
  await f.app.openCloudSaves(f.profile.id);f.app.selectCloudBackup(id);await f.app.previewCloudBackup();f.app.chooseCloudHistory('append');assert.equal(f.app.upload().summary,summary);assert.deepEqual(Array.from(f.app.upload().bytes),Array.from(f.candidate));
  await f.app.confirmCloudUpload();assert.equal(f.app.state.save.records[0].score,960000);assert.ok(f.app.state.timeline[0].rawChanges.some(change=>change.old?.score===980000&&change.next?.score===960000));
});
test('failed local commit after a verified upload retries local persistence without another upload',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);f.failLocal();
  await assert.rejects(f.app.confirmCloudUpload(),/云存档已上传并核对.*本机保存失败/);assert.match(f.get('cloud-actions').innerHTML,/id="cloud-confirm"\s*>保存本机记录/);assert.doesNotMatch(f.get('cloud-actions').innerHTML,/id="cloud-back"/);
  const writes=f.cloud.calls.filter(call=>call.method==='PUT').length;f.recover();await f.app.confirmCloudUpload();assert.equal(f.cloud.calls.filter(call=>call.method==='PUT').length,writes);assert.equal(f.app.state.save.records[0].score,960000);
  assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].origin,'upload');
});
test('an upload equal to the displayed grades does not create a false decline while its cloud receipt remains intact',async()=>{
 const f=await application(),{id}=await retainCandidate(f),expected=await f.cloud.client.latest(),retained=await f.c.phigrosCloudSaves.backups(f.ats).get(id,f.profile,expected.player.objectId);await f.app.commitCloudSave(await f.c.phigrosSaveParser.parse(retained.bytes,expected.player,retained.meta.saveInfo,[]),f.profile.id);await previewCandidate(f,id);await f.app.confirmCloudUpload();assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].origin,undefined);const raw=f.app.historyContext(f.profile.id).model.facts.at(-1).event;assert.equal(raw.origin,'upload');assert.equal(raw.rawChanges[0].old.score,980000);assert.equal(raw.rawChanges[0].next.score,960000);
});

test('a score-only upload stays visible with its origin even when neither official nor calculated RKS changes',async()=>{
  const f=await application(),expected=await f.cloud.client.latest();await f.app.commitCloudSave(await f.c.phigrosSaveParser.parse(f.original,expected.player,expected.save,[]),f.profile.id);f.candidate=await archive(f.c,{score:970000,accuracy:98});
  const {id}=await retainCandidate(f,{summary:expected.save.summary});await previewCandidate(f,id);await f.app.confirmCloudUpload();
  const event=f.app.state.timeline[0];assert.equal(event.analysis.officialDelta,0);assert.equal(event.analysis.calculatedDelta,0);
  for(const mode of ['all','push']){const result=f.c.phigrosHistoryViews.timeline(f.app.state.timeline,{mode});assert.equal(result.events.length,1);assert.match(result.html,/<strong>[^<]* · 上传存档<\/strong>/);}
  assert.match(f.c.phigrosHistoryViews.detail(event,'push'),/上传存档导致的成绩变化/);assert.match(f.c.phigrosHistoryViews.detail(event,'push'),/980000 → 970000/);
  assert.match(f.c.phigrosStudio.date(event),/ · 上传存档$/);
});
test('a Data-only upload with unchanged scores and RKS does not manufacture a timeline node',async()=>{
  const f=await application(),expected=await f.cloud.client.latest(),before=await f.c.phigrosSaveParser.parse(f.original,expected.player,expected.save,[]);await f.app.commitCloudSave(before,f.profile.id);
  f.candidate=await archive(f.c,{money:[2,2,3,0,0],progressVersion:6});const {id}=await retainCandidate(f,{summary:expected.save.summary});await previewCandidate(f,id);await f.app.confirmCloudUpload();
  assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].origin,undefined);assert.equal(f.app.state.save.profile.money[0],2);
});
test('a successful analysis commit followed by a profile failure retries without duplicating the upload node',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);f.failLocal('profiles');
  await assert.rejects(f.app.confirmCloudUpload(),/本机保存失败/);assert.equal(f.app.state.timeline.length,1);const writes=f.cloud.calls.filter(call=>call.method==='PUT').length;
  f.recover();await f.app.confirmCloudUpload();assert.equal(f.cloud.calls.filter(call=>call.method==='PUT').length,writes);assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].origin,'upload');
});
test('a later sync recovers the upload baseline from its persisted receipt and remains idempotent',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await previewCandidate(f,id);f.failLocal();await assert.rejects(f.app.confirmCloudUpload(),/本机保存失败/);f.recover();
  const latest=await f.cloud.client.latest();for(let i=0;i<2;i++){const next=await f.app.parseCloud(f.candidate,latest.player,latest.save,f.profile.id);await f.app.commitCloudSave(next,f.profile.id);}
  assert.equal(f.app.state.timeline.length,1);assert.equal(f.app.state.timeline[0].origin,'upload');assert.equal(f.app.historyContext(f.profile.id).model.facts.at(-1).event.rawChanges[0].old.score,980000);
});
test('missing original summary stops preview without manufacturing replacement metadata or writing remotely',async()=>{
  const f=await application(),{id}=await retainCandidate(f,{summary:''});await f.app.openCloudSaves(f.profile.id);f.app.selectCloudBackup(id);
  await assert.rejects(f.app.previewCloudBackup(),/缺少有效摘要/);assert.equal(f.app.upload().preview,null);assert.equal(f.cloud.calls.some(call=>call.method==='PUT'||call.method==='POST'),false);
});
test('a late close event from the previous dialog cannot clear a newly opened upload',async()=>{
  const f=await application(),{id}=await retainCandidate(f);await f.app.openCloudSaves(f.profile.id);f.get('cloud-dialog').close();await f.app.openCloudSaves(f.profile.id);
  f.get('cloud-dialog').fire('close');assert.ok(f.app.upload(),'the reopened dialog must retain its target and client');
  f.app.selectCloudBackup(id);await f.app.previewCloudBackup();f.app.chooseCloudHistory('append');await f.app.confirmCloudUpload();assert.equal(f.app.state.save.records[0].score,960000);
});
test('empty originals explain manual sync and expose no external ZIP controls',async()=>{
  const f=await application();await f.app.openCloudSaves(f.profile.id);const html=f.get('cloud-content').innerHTML;
  assert.match(html,/手动同步.*云存档/);assert.doesNotMatch(html,/cloud-pick|cloud-game-version|选择外部|type="file"/);assert.equal(f.calls.some(call=>call.method==='file.import.pick'),false);assert.equal(f.c.phigrosSaveParser.encodeSummary,undefined);
});
test('a retained original without local version constants still restores its original summary and scores',async()=>{
  const f=await application(),summary=saveSummary({gameVersion:1,officialRks:15.25}),{id}=await retainCandidate(f,{summary});
  await previewCandidate(f,id);assert.equal(f.app.upload().preview.profile.gameVersion,1);await f.app.confirmCloudUpload();
  assert.equal(f.cloud.record().summary,summary);assert.equal(f.app.state.save.profile.officialRks,15.25);assert.equal(f.app.state.save.records[0].score,960000);assert.equal(f.app.state.save.analysis.status,'missing-catalog');
});
for(let progressVersion=1;progressVersion<=6;progressVersion++)test(`the application restores retained gameProgress v${progressVersion} with exact archive and summary`,async()=>{
  const f=await application({progressVersion,keyVersion:[1,1,1,2,3,3][progressVersion-1]}),{id,summary}=await retainCandidate(f);
  await previewCandidate(f,id);assert.equal(f.app.upload().preview.profile.challengeModeRank,305);assert.deepEqual(Array.from(f.app.upload().preview.profile.money),[1,2,3,0,0]);
  await f.app.confirmCloudUpload();assert.equal(f.cloud.record().summary,summary);assert.equal(f.app.state.save.records[0].score,960000);
  const uploaded=f.cloud.calls.find(call=>call.url.startsWith('https://fixture.s3.amazonaws.com/')&&call.method==='PUT').body;
  assert.deepEqual(Array.from(uploaded),Array.from(f.candidate));assert.equal((await f.c.phigrosZip.read(uploaded)).get('gameProgress')[0],progressVersion);
});
