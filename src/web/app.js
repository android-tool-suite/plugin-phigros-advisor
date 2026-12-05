(() => {
  const pages = ['总览','成绩','时间线','定数表'];
  const trendViews = new Map();
  const state = {page:'总览',scoresPage:'全部成绩',trendDays:30,profiles:{formatVersion:1,profiles:[],selectedProfile:null,widget:{}},tokens:{formatVersion:1,tokens:[]},catalog:[],analysisFiles:new Map(),actualSave:null,save:null,snapshot:null,pushTargets:{},timeline:[],pushStatus:'loading',pushPromise:null,loadedProfileId:null,query:'',levels:new Set(['IN','AT']),login:null,loginTimer:null,loading:false,pendingDelete:null,listPage:0,historyDays:30,preview:null,accountEditing:null};
  const defaultFilters=()=>({query:'',levels:new Set(['IN','AT']),min:'',max:'',grades:new Set(),onlyPush:false,clear:false});
  Object.assign(state,{catalogStore:phigrosCatalogs.create(),catalogChosen:false,catalogCode:null,catalogBefore:null,catalogCompare:false,catalogOverview:false,catalogOrder:'newest',catalogAdjustedOnly:false,catalogChange:'changed',historyMode:'push',historyPage:0,recheckReport:''});
  const pageFilters={scores:defaultFilters(),catalog:defaultFilters(),diff:{...defaultFilters(),levels:new Set(['EZ','HD','IN','AT'])}};
  const filterKey=()=>state.page==='定数表'?(state.catalogCompare?'diff':'catalog'):'scores';
  let filterDraft=null,filterDraftKey=null,entryProfileId=null,handledWidgetEntry=null,pendingWidgetEntry=null;
  const cloneFilter=filter=>({...filter,levels:new Set(filter.levels),grades:new Set(filter.grades)});
  const currentFilters=()=>pageFilters[state.page==='定数表'?(state.catalogCompare?'diff':'catalog'):'scores'];
  Object.defineProperties(state,{
    query:{get:()=>currentFilters().query,set:value=>{currentFilters().query=value;}},
    levels:{get:()=>currentFilters().levels,set:value=>{currentFilters().levels=value;}}
  });
  const ui = Object.fromEntries(['subtitle','tabs','progress','message','content','refresh','token-dialog','token-form','token-label','token-server','token-value'].map(id=>[id,document.getElementById(id)]));
  const byId=id=>{const local=ui.content.querySelector(`[id="${id}"]`);if(local)return local;const global=document.getElementById(id);return global&&!global.closest('.tab-page')?global:null;};
  const all=selector=>[...ui.content.querySelectorAll(selector),...(document.getElementById('filter-dialog')?.open?document.getElementById('filter-content').querySelectorAll(selector):[])];
  const one=selector=>ui.content.querySelector(selector);
  const encode = value => new TextEncoder().encode(JSON.stringify(value));
  const text = bytes => new TextDecoder().decode(bytes);
  let datasetWrites=Promise.resolve();
  function writeDataset(id,bytes){
    // A failed operation still rejects its caller; later explicit operations can retry.
    const operation=datasetWrites.catch(()=>{}).then(async()=>{await state.pushPromise;return ats.writeDataset(id,bytes);});
    datasetWrites=operation;return operation;
  }

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const showLoading = createLoadingFeedback(ui.progress);
  function setLoading(value){
    state.loading=value;showLoading(value);
    [...document.querySelectorAll('button'),...document.querySelectorAll('#cloud-content input,#cloud-content select,#local-saves-content input,#local-saves-content select,#history-editor-content input,#history-editor-content select,#history-editor-content textarea')].forEach(button=>{
      const readOnly=button.closest('#tabs,.snackbar')||button.matches('.level-filter,.scores-tab,.trend-range,.trend-hit,.go-tokens,[data-browse]')||['accounts-open','accounts-close','history-close','cancel-login','close-image','cancel-delete-token','previous-results','next-results'].includes(button.id);
      if(readOnly)return;
      if(value){if(!button.hasAttribute('data-busy-disabled'))button.dataset.busyDisabled=String(button.disabled);button.disabled=true;}
      else if(button.hasAttribute('data-busy-disabled')){button.disabled=button.dataset.busyDisabled==='true';delete button.dataset.busyDisabled;}
    });
    for(const id of ['profile-image','b30-image']){const button=byId(id);if(button)button.disabled=value||!state.snapshot;}
    for(const id of ['sync','sync-top']){const sync=byId(id);if(sync)sync.disabled=value||!selected()||!!selected()?.loggedOut;}
    if(!value&&pendingPage){pendingPage=false;queueMicrotask(loadPage);}
    if(!value&&!initializing&&pendingWidgetEntry)queueMicrotask(applyWidgetEntry);
  }
  const message=createFeedback(ui.message);
  const operations=createPhigrosOperations(ats);
  let localData, initializing = true, pageLoad, pendingPage = false, loadRevision = 0;
  const emptyAnalysis=profileId=>({analysisFiles:new Map(),actualSave:null,save:null,snapshot:null,pushTargets:{},pushStatus:'loading',pushPromise:null,timeline:[],historyWarning:'',loadedProfileId:profileId});
  function createLocalData(target=state){
    const loader=phigrosInitialLoad.createLoader(async(id,limit)=>{try{return await ats.readDataset(id,limit);}catch(error){if(id!=='catalog-versions')throw error;target.catalogWarning='版本定数缓存读取失败，已使用内置定数；可更新定数修复。';return null;}},async(id,bytes)=>{
      if(id==='profiles'){target.profiles=bytes?JSON.parse(text(bytes)):{formatVersion:1,profiles:[],selectedProfile:null,widget:{}};if(entryProfileId&&target.profiles.profiles.some(profile=>profile.id===entryProfileId))target.profiles={...target.profiles,selectedProfile:entryProfileId};}
      else if(id==='song-catalog'){target.catalog=bytes?parseCatalog(text(bytes)):[];selectCatalog(target);}
      else if(id==='catalog-versions'){try{const cache=bytes?JSON.parse(text(bytes)):null;if(cache&&(cache.formatVersion!==1||!Array.isArray(cache.snapshots)))throw Error('缓存格式无效');target.catalogStore=phigrosCatalogs.create(cache?.snapshots||[]);}catch(error){target.catalogStore=phigrosCatalogs.create();target.catalogWarning='版本定数缓存损坏，已使用内置定数；可更新定数修复。';}selectCatalog(target);}
      else if(id==='analysis-data'){
        if(bytes)await loadAnalysis(bytes,target);
        else Object.assign(target,emptyAnalysis(target.profiles.selectedProfile));
      }else if(id==='session-tokens'){
        target.tokens=bytes?JSON.parse(text(bytes)):{formatVersion:1,tokens:[]};
        for(const item of target.tokens.tokens||[])if(item.id&&item.token)await ats.call('storage.secret.set',{datasetId:'session-tokens',key:`token:${item.id}`,value:item.token});
      }
    });
    return {...loader,activate(){target=state;}};
  }
  async function load(){
    const request=++loadRevision,previous=localData;
    // Account mutations may already have persisted a different selection. Those old
    // records must never be treated as a fallback for the new account.
    const coherent=state.loadedProfileId===state.profiles.selectedProfile||(!state.save&&!state.snapshot&&!state.timeline.length);
    const retain=coherent&&previous?.has('profiles')&&(previous.has('analysis-data')||previous.has('song-catalog'));
    if(!coherent){Object.assign(state,emptyAnalysis(null));localData=null;}
    const draft={...emptyAnalysis(null),profiles:state.profiles,catalog:[],catalogStore:phigrosCatalogs.create(),catalogWarning:''};
    const candidate=createLocalData(draft);
    const publish=()=>{Object.assign(state,draft);candidate.activate();localData=candidate;if(state.snapshot)startPushTargets();};
    initializing=true;setLoading(true);message('');
    try{
      await Promise.all([candidate.ensure('profiles'),candidate.ensure('catalog-versions'),pager.initialize({deferContent:true})]);
      let page;do{page=state.page;await candidate.page(page);}while(page!==state.page);
      if(request!==loadRevision)return;
      publish();render();
    }catch(error){
      if(request!==loadRevision)return;
      if(!retain)publish();
      initializing=false;setLoading(false);message((error.message||'读取本地数据失败')+(retain?'；已保留上次内容，可刷新重试':''),'danger');render();
    }finally{if(request===loadRevision){initializing=false;setLoading(false);document.body?.classList.remove('initializing');document.body?.removeAttribute('aria-busy');}}
  }
  async function loadPage(){if(initializing||!localData||localData.has(state.page==='定数表'?'catalog-versions':'analysis-data'))return;if(state.loading){pendingPage=true;return;}if(pageLoad)return pageLoad;pageLoad=runAction(async()=>{try{let page;do{page=state.page;await localData.page(page);}while(page!==state.page);}finally{render();}}).finally(()=>{pageLoad=null;});return pageLoad;}
  function parseCatalog(raw){return phigrosPresentation.catalog(raw);}
  async function loadAnalysis(bytes,target=state){
    const files=await phigrosZip.read(bytes,{maxEntries:4096}),next={...emptyAnalysis(target.profiles.selectedProfile),analysisFiles:files},scope=safeScope(target.profiles.selectedProfile);
    const store=phigrosCatalogs.create([...target.catalogStore.versions.values()]);
    for(const [key,catalog] of target.catalogStore.snapshots)store.snapshots.set(key,catalog);
    if(files.has('catalog-snapshots.json'))for(const c of JSON.parse(text(files.get('catalog-snapshots.json')))){phigrosCatalogs.validate(c);store.snapshots.set(phigrosCatalogs.key(c),c);if(!store.versions.has(c.code))store.versions.set(c.code,c);}
    next.catalogStore=store;
    if(scope){
      const save=files.get(`saves/save-${scope}.json`),timeline=files.get(`timeline-${scope}.json`);
      if(save)next.actualSave=JSON.parse(text(save));
      if(timeline){next.timeline=JSON.parse(text(timeline));if(!Array.isArray(next.timeline))throw Error('本地历史格式无效');}
      const profile=target.profiles.profiles.find(p=>p.id===target.profiles.selectedProfile);
      if(profile){const model=phigrosHistoryModel.readModel(files,profile,store,next.actualSave);next.historyWarning=historyNotice(model);next.timeline=phigrosHistoryModel.materializeTimeline(model,store);const personal=phigrosHistoryModel.currentSave(model,next.actualSave);if(personal){const value=phigrosHistory.evaluate(personal,store);next.save={...personal,records:value.records,analysis:value.analysis};next.snapshot=value.snapshot;next.pushStatus=value.snapshot?'loading':'unavailable';if(!state.catalogChosen)next.catalogCode=personal.profile.gameVersion;}next.visibleFactId=phigrosHistoryModel.latestEntry(model)?.id||null;}
    }
    Object.assign(target,next);selectCatalog(target);if(target===state&&target.snapshot)startPushTargets();
  }
  function selectCatalog(target=state){
    const codes=[...target.catalogStore.versions.keys()].sort((a,b)=>b-a);
    if(!target.catalogStore.versions.has(target.catalogCode))target.catalogCode=phigrosCatalogs.resolve(target.catalogStore,target.save?.profile.gameVersion).catalog?.code??codes[0];
    if(!target.catalogStore.versions.has(target.catalogBefore))target.catalogBefore=phigrosCatalogs.previousDistinct(target.catalogStore,target.catalogCode)??target.catalogCode;
    target.catalog=target.catalogStore.versions.get(target.catalogCode)?.songs||[];
  }
  function adoptSave(actual,model){const personal=phigrosHistoryModel.currentSave(model,actual);state.actualSave=actual;state.loadedProfileId=state.profiles.selectedProfile;state.pushTargets={};state.visibleFactId=phigrosHistoryModel.latestEntry(model)?.id||null;if(!personal){state.save=null;state.snapshot=null;state.pushStatus='unavailable';selectCatalog();return;}const value=phigrosHistory.evaluate(personal,state.catalogStore);state.save={...personal,records:value.records,analysis:value.analysis};if(!state.catalogChosen)state.catalogCode=personal.profile.gameVersion;state.snapshot=value.snapshot;state.pushStatus=value.snapshot?'loading':'unavailable';selectCatalog();}
  function pinCatalogs(files,store){
    const keys=new Set();const scan=value=>{if(!value||typeof value!=='object')return;if(typeof value.catalogKey==='string')keys.add(value.catalogKey);for(const child of Object.values(value))if(child&&typeof child==='object')scan(child);};
    for(const [name,bytes] of files)if(name.endsWith('.json')&&name!=='catalog-snapshots.json')scan(JSON.parse(text(bytes)));
    const pinned=files.has('catalog-snapshots.json')?JSON.parse(text(files.get('catalog-snapshots.json'))).filter(c=>keys.has(phigrosCatalogs.key(c))):[];
    const all=new Map(pinned.map(c=>[phigrosCatalogs.key(c),c]));for(const key of keys){const c=store.snapshots.get(key);if(c&&!all.has(key))all.set(key,c);}
    files.set('catalog-snapshots.json',encode([...all.values()]));
  }
  async function writeAnalysis(files){if(files.size>4096)throw Error('分析归档超过当前 4096 个条目读取上限，已保留原数据，请先导出备份');const bytes=phigrosZip.write(files);if(bytes.length>64*1024*1024)throw Error('分析数据超过当前 64 MiB 读取上限，已保留原数据，请先导出备份');await writeDataset('analysis-data',bytes);}

  const safeScope=value=>String(value||'').replace(/[^A-Za-z0-9._-]/g,'_').slice(0,80);
  const serverConfig=server=>server==='GLOBAL'?{appId:'kviehleldgxsagpozb',appKey:'tG9CTm0LDD736k9HMM9lBZrbeBGRmUkjSfNLDNib',base:'https://kviehlel.cloud.ap-sg.tapapis.com/1.1'}:{appId:'rAK3FfdieFob2Nn8Am',appKey:'Qr9AEqtuoSVS3zeD6iVbM4ZC0AtkJcQ89tywVyi0',base:'https://rak3ffdi.cloud.tds1.tapapis.cn/1.1'};
  async function requestJson(url,options){const response=await ats.request(url,options);let value={};try{value=response.text?JSON.parse(response.text):{};}catch(_){throw new Error(`服务器返回了无法识别的数据（HTTP ${response.status}）`);}if(response.status<200||response.status>=300)throw new Error(value.error||value.message||`HTTP ${response.status}`);return value;}
  function historyEvent(previous,next,snapshot){return phigrosPresentation.historyEvent(previous,next,snapshot);}
  function pushLabel(id,score){if(phigrosPresentation.isAp({score}))return '已达 Phi';if(state.pushStatus==='unavailable')return '待补齐定数';const target=state.pushTargets[id];if(target)return target.targetAccuracy!=null?Number(target.targetAccuracy).toFixed(4)+'%':'无法推分';return state.pushStatus==='error'?'计算失败':'计算中…';}
  function updatePushLabels(){document.querySelectorAll('[data-push-identity]').forEach(node=>{node.textContent=pushLabel(node.dataset.pushIdentity,Number(node.dataset.score));});document.querySelectorAll('.retry-targets').forEach(button=>{button.hidden=state.pushStatus!=='error';});}
  function startPushTargets(){
    const save=state.save,profileId=state.profiles.selectedProfile;
    state.pushTargets={};state.pushStatus='loading';
    state.pushPromise=phigrosPushTargets.get(save.records||[],profileId,save.pushTargetCache).then(result=>{
      if(state.save!==save||state.profiles.selectedProfile!==profileId)return null;
      state.pushTargets=result.cache.targets;state.pushStatus='ready';updatePushLabels();
      if(result.cacheError)message('推分已计算，但缓存保存失败，下次将重新计算','danger');
      return result.cache;
    }).catch(error=>{if(state.save===save&&state.profiles.selectedProfile===profileId){state.pushStatus='error';updatePushLabels();message(error.message||'推分计算失败，请刷新重试','danger');}return null;});
  }
  const confirmedUploads=new WeakSet(),uploadBaselines=new WeakMap(),uploadOperations=new WeakMap();
  const cloudBackups=()=>{
    const store=phigrosCloudSaves.backups(ats,writeDataset),guard=(ids,profile)=>{if(savedOperations(profile.id).some(o=>!['complete','abandoned'].includes(o.status)&&ids.some(id=>id===o.sourceBackupId||id===o.beforeUploadId)))throw Error('此原件用于尚未完成的上传，请先在上传云存档中核对并完成本机保存');};
    return{...store,planRemove:async(ids,profile)=>{const plan=await store.planRemove(ids,profile);guard(plan.ids,profile);return plan;},remove:async(ids,profile)=>{guard(ids,profile);return store.remove(ids,profile);}};
  };
  let cloudUpload=null;
  function historyContext(profileId,files=state.analysisFiles){
    const profile=state.profiles.profiles.find(p=>p.id===profileId);if(!profile)throw Error('目标档案已不存在');
    const bytes=files.get(`saves/save-${safeScope(profileId)}.json`),latest=bytes?JSON.parse(text(bytes)):null;
    return{profile,latest,model:phigrosHistoryModel.readModel(files,profile,state.catalogStore,latest),store:state.catalogStore};
  }
  async function freshHistoryContext(profileId){const bytes=await ats.readDataset('analysis-data',64*1024*1024),files=bytes?await phigrosZip.read(bytes,{maxEntries:4096}):new Map();const context=historyContext(profileId,files);state.analysisFiles=files;return context;}
  function historyNotice(model){return phigrosHistoryModel.pending(model).length?'有新导入节点暂未显示，可在已隐藏中查看。':!phigrosHistoryModel.headMatches(model)?'当前节点缺少完整成绩依据，可管理节点或重新同步云档。':'';}
  function savedOperations(profileId){const bytes=state.analysisFiles.get(phigrosHistoryModel.paths(profileId).operations);return bytes?JSON.parse(text(bytes)):[];}
  async function saveUploadOperation(operation){
    const files=new Map(state.analysisFiles),path=phigrosHistoryModel.paths(operation.profileId).operations,items=savedOperations(operation.profileId),index=items.findIndex(o=>o.id===operation.id);
    if(index<0)items.push({...operation});else items[index]={...operation};files.set(path,encode(items));await writeAnalysis(files);state.analysisFiles=files;
  }
  async function saveHistoryModel(model){
    if(savedOperations(model.profile.id).some(o=>!['complete','abandoned'].includes(o.status)))throw Error('请先完成上传云存档中的待核对操作，再管理节点');
    const {latest}=historyContext(model.profile.id);if(!latest)throw Error('请先同步云档');const files=new Map(state.analysisFiles),timeline=phigrosHistoryModel.materializeTimeline(model,state.catalogStore);
    phigrosHistoryModel.writeModel(files,model,timeline,latest,state.catalogStore);
    if(model.purgeLegacy){const path=phigrosHistoryModel.paths(model.profile.id).operations,operations=savedOperations(model.profile.id).map(o=>{if(o.status!=='complete')return o;const copy={...o};delete copy.plan;return copy;});if(operations.length)files.set(path,encode(operations));}
    pinCatalogs(files,state.catalogStore);await writeAnalysis(files);state.analysisFiles=files;
    if(model.profile.id===state.profiles.selectedProfile){adoptSave(latest,model);state.timeline=timeline;state.historyWarning=historyNotice(model);if(state.snapshot)startPushTargets();}render();
  }
  const historyEditor=phigrosHistoryEditor.create({document,context:async()=>{await localData.ensure('analysis-data');return freshHistoryContext(state.profiles.selectedProfile);},commit:saveHistoryModel,perform:action=>runAction(action),busy:()=>state.loading,notify:message});
  const localSaves=phigrosLocalSaves.createManager({document,store:cloudBackups,getProfile:id=>state.profiles.profiles.find(p=>p.id===id),version:code=>state.catalogStore.versions.get(code)?.label||String(code||'未知'),catalog:code=>phigrosCatalogs.resolve(state.catalogStore,code).catalog?.songs||[],perform:action=>runAction(action),notify:message,isBusy:()=>state.loading,syncBusy:()=>setLoading(state.loading),onUpload:async(profileId,id)=>{await openCloudSaves(profileId,id);await previewCloudBackup(id);}});
  async function commitCloudSave(next,profileId){
    const uploadOperation=uploadOperations.get(next);
    const scope=safeScope(profileId),files=new Map(state.analysisFiles),previousBytes=files.get(`saves/save-${scope}.json`),timelineBytes=files.get(`timeline-${scope}.json`),previous=previousBytes?JSON.parse(text(previousBytes)):null,oldTimeline=timelineBytes?JSON.parse(text(timelineBytes)):[];
    const uploadBaseline=uploadBaselines.get(next);
    // Only an exact, verified upload receipt may intentionally restore lower scores.
    const intentional=confirmedUploads.has(next)&&(uploadOperation&&uploadOperation.status!=='complete'||!previous||Date.parse(next.profile.saveUpdatedAt)>=Date.parse(previous.profile.saveUpdatedAt));
    const decision=intentional?previous&&await phigrosSyncGuard.fingerprint(previous)===await phigrosSyncGuard.fingerprint(next)?'duplicate':'updated':await phigrosSyncGuard.check(previous,next);
    const evaluated=phigrosHistory.evaluate(next,state.catalogStore);
    const cache=evaluated.snapshot?await phigrosPushTargets.prepare(evaluated.records,profileId):null;
    next={...next,formatVersion:3,records:evaluated.records,analysis:evaluated.analysis,pushTargetCache:cache};
    const uploadedEvent=uploadBaseline?phigrosHistory.event(uploadBaseline,next,state.catalogStore):null;
    const uploadChanged=uploadedEvent&&phigrosHistory.meaningful(uploadedEvent);
    const event=uploadChanged?{...uploadedEvent,origin:'upload'}:phigrosHistory.event(previous,next,state.catalogStore);
    const baseline=uploadChanged?uploadBaseline:previous&&!oldTimeline.some(e=>e.schemaVersion===2)?previous:null;
    if(baseline)event.baseline={profile:phigrosHistory.source(baseline),records:baseline.records.map(phigrosHistory.raw)};
    const operation=uploadOperation,context=historyContext(profileId,files);let model=context.model;
    const lastObserved=phigrosHistoryModel.replay(model).filter(f=>model.state.knownFactIds.includes(f.id)).at(-1);if(previous&&(!lastObserved?.save||phigrosHistoryModel.signature(lastObserved.save)!==phigrosHistoryModel.signature(previous)))event.baseline=phigrosHistoryModel.snapshot(previous);
    if(operation&&operation.status!=='complete'){
      event.operationId=operation.id;
      model=phigrosHistoryModel.finishUpload(model,operation.plan,event,state.catalogStore,next);
      const list=savedOperations(profileId).map(o=>o.id===operation.id?{...o,status:'complete',verifiedStamp:operation.verifiedStamp,completedAt:new Date().toISOString()}:o);files.set(phigrosHistoryModel.paths(profileId).operations,encode(list));
    }else if(!(decision==='duplicate'&&!uploadChanged)&&!operation){model=phigrosHistoryModel.addFact(model,event).model;}
    const timeline=phigrosHistoryModel.materializeTimeline(model,state.catalogStore);
    phigrosHistoryModel.writeModel(files,model,timeline,next,state.catalogStore);
    files.set(`saves/save-${scope}.json`,encode(next));files.set(`last-records-${scope}.json`,encode(next.records));pinCatalogs(files,state.catalogStore);
    await writeAnalysis(files);state.analysisFiles=files;
    if(profileId===state.profiles.selectedProfile){
      adoptSave(next,model);state.historyWarning=historyNotice(model);state.timeline=timeline;const personalCache=state.save&&state.snapshot?(phigrosHistoryModel.signature(state.save)===phigrosHistoryModel.signature(next)?cache:await phigrosPushTargets.prepare(state.save.records,profileId)):null;state.pushTargets=personalCache?.targets||{};state.pushStatus=personalCache?'ready':'unavailable';state.pushPromise=Promise.resolve(personalCache);
      const profiles={...state.profiles,widget:{rks:state.save?.profile.officialRks??null,count:state.save?.records.length||0,player:next.profile.playerId,verification:state.save?.analysis.status||'empty'}};
      await writeDataset('profiles',encode(profiles));state.profiles=profiles;
    }
    return evaluated.snapshot;
  }
  async function parseCloud(bytes,player,saveInfo,profileId=state.profiles.selectedProfile){
    const code=phigrosSaveParser.parseSummary(saveInfo?.summary).gameVersion;
    if(code&&!state.catalogStore.versions.has(code)){
      try{const snapshots=await phigrosCatalogs.update(ats.request,[...state.catalogStore.versions.values()]);await writeDataset('catalog-versions',encode({formatVersion:1,snapshots}));state.catalogStore=phigrosCatalogs.create(snapshots);state.catalogWarning=snapshots.warnings?.join('；')||'';}
      catch(error){message(error.message+'；本次仍会保存成绩','danger');}
    }
    const next=await phigrosSaveParser.parse(bytes,player,saveInfo,phigrosCatalogs.resolve(state.catalogStore,code).catalog?.songs||[]);
    const profile=state.profiles.profiles.find(item=>item.id===profileId);if(!profile)throw Error('目标档案已不存在');
    const originals=cloudBackups(),receipt=await originals.confirmation(bytes,player,saveInfo,profile);
    const verifiedStamp=phigrosHistoryModel.hash([saveInfo.objectId,saveInfo.updatedAt,saveInfo.modifiedAt?.iso||null]);
    const operation=savedOperations(profileId).find(o=>o.playerId===player.objectId&&o.expected.objectId===saveInfo.objectId&&o.candidateFileId===saveInfo.gameFile?.objectId&&o.summary===saveInfo.summary&&o.digest===phigrosCloudSaves.digest(bytes)&&o.status!=='abandoned'&&(o.status!=='complete'||o.verifiedStamp===verifiedStamp));
    if(operation){operation.verifiedStamp=verifiedStamp;confirmedUploads.add(next);uploadOperations.set(next,operation);}
    if(receipt){
      confirmedUploads.add(next);
      if(receipt.beforeUploadId&&operation?.status!=='complete'){
        const before=await originals.get(receipt.beforeUploadId,profile,player.objectId),code=phigrosSaveParser.parseSummary(before.meta.saveInfo.summary).gameVersion;
        uploadBaselines.set(next,await phigrosSaveParser.parse(before.bytes,player,before.meta.saveInfo,phigrosCatalogs.resolve(state.catalogStore,code).catalog?.songs||[]));
      }
    }
    if(operation?.beforeUploadId&&operation.status!=='complete'&&!uploadBaselines.has(next)){const before=await originals.get(operation.beforeUploadId,profile,player.objectId),version=phigrosSaveParser.parseSummary(before.meta.saveInfo.summary).gameVersion;uploadBaselines.set(next,await phigrosSaveParser.parse(before.bytes,player,before.meta.saveInfo,phigrosCatalogs.resolve(state.catalogStore,version).catalog?.songs||[]));}
    await originals.keep(bytes,player,saveInfo,profile);return next;
  }

  async function openCloudSaves(profileId,selectedId=null){
    const profile=state.profiles.profiles.find(item=>item.id===profileId);if(!profile||profile.loggedOut)throw Error('请先登录目标账号');
    await Promise.all([localData.ensure('session-tokens'),localData.ensure('catalog-versions'),localData.ensure('analysis-data')]);
    const secret=await ats.call('storage.secret.get',{datasetId:'session-tokens',key:`token:${profile.id}`});if(!secret.found)throw Error('当前账号缺少 SessionToken');
    const client=phigrosCloudSaves.createClient(ats.request,serverConfig(profile.server),String(secret.value||''));
    const expected=await client.latest(),items=(await cloudBackups().list(profile)).filter(item=>item.objectId===expected.player.objectId);
    const local=state.analysisFiles.get(`saves/save-${safeScope(profile.id)}.json`),owner=local?JSON.parse(text(local)).profile?.objectId:null;
    if(owner&&owner!==expected.player.objectId)throw Error('登录的云端账号与此档案不同，请重新登录正确账号');
    cloudUpload={profile,client,expected,items,selectedId:items.some(item=>item.id===selectedId)?selectedId:null,query:'',page:0,bytes:null,preview:null,historyMode:null,historyPlan:null};
    const unfinished=savedOperations(profileId).filter(o=>!['complete','abandoned'].includes(o.status));if(unfinished.length)cloudUpload.pendingOperation=unfinished.at(-1);renderCloudSaves();
    const dialog=document.getElementById('cloud-dialog');if(!dialog.open)dialog.showModal();
  }
  function cloudSaveBrief(save,label,selected=false){const p=save?.profile||{},rks=Number.isFinite(p.officialRks)?p.officialRks.toFixed(4):'—',version=state.catalogStore.versions.get(p.gameVersion)?.label||String(p.gameVersion||'未知');return `<article class="cloud-save-brief ${selected?'is-target':''}"><header><span>${label}</span><strong>${rks} <small>RKS</small></strong></header><dl><div><dt>游戏版本</dt><dd>${escapeHtml(version)}</dd></div><div><dt>有效成绩</dt><dd>${save?.records.length??'—'} 条</dd></div><div><dt>Data</dt><dd>${escapeHtml(formatMoney(p.money||[]))}</dd></div><div><dt>存档时间</dt><dd>${escapeHtml(phigrosHistory.date(p.saveUpdatedAt))}</dd></div></dl></article>`;}
  function renderCloudSaves(){
    const u=cloudUpload;if(!u)return;const {profile,expected,items,preview}=u,target=document.getElementById('cloud-content'),footer=document.getElementById('cloud-actions');
    const account=`<section class="cloud-account-strip"><strong>${escapeHtml(profile.label)}</strong><span>${profile.server==='GLOBAL'?'国际服':'国服'} · ${escapeHtml(expected.player.nickname||expected.player.objectId)}</span></section>`,steps=`<ol class="cloud-steps" aria-label="上传步骤"><li ${!preview?'aria-current="step"':''}><span>1</span>选择原件</li><li ${preview?'aria-current="step"':''}><span>2</span>核对上传</li></ol>`;
    if(u.pendingOperation){target.innerHTML=`${account}<section class="cloud-resume"><h3>继续核对上次上传</h3><p>已保留原来的时间线选择。先读取云端确认结果，再完成本机保存，不会重复上传。</p><small>开始于 ${escapeHtml(phigrosHistory.date(u.pendingOperation.startedAt))}</small></section>`;footer.innerHTML='<button id="cloud-resume">核对并继续</button>';document.getElementById('cloud-resume').onclick=()=>runAction(resumeCloudUpload);}
    else if(preview){
      const item=items.find(item=>item.id===u.selectedId),changed=u.cloudBefore?phigrosHistory.changes(u.cloudBefore.records,preview.records):[];
      target.innerHTML=`${steps}${account}<section class="cloud-review-title"><small>所选原件</small><h3>${escapeHtml(item?phigrosLocalSaves.title(item):'已核对的上传原件')}</h3></section>${u.verified?'<section class="cloud-resume"><h3>云端已上传并核对</h3><p>现在只补保存本机记录，不会再次上传。</p></section>':`<section class="cloud-comparison">${cloudSaveBrief(u.cloudBefore,'当前云档')}${cloudSaveBrief(preview,'将上传的存档',true)}</section>`}${cloudHistoryChoices(u)}${!u.verified?`<details class="cloud-change-details"><summary>云档内容变化 · ${changed.length} 项成绩变化</summary>${changed.map(c=>`<article><strong>${escapeHtml((c.next||c.old).title|| (c.next||c.old).id)} · ${escapeHtml((c.next||c.old).level)}</strong><p>分数 ${c.old?.score??'无'} → ${c.next?.score??'移除'}</p><p>ACC ${c.old?.accuracy??'未知'} → ${c.next?.accuracy??'无'}</p></article>`).join('')||'<p>成绩未变化，Data 与其他进度仍按整份原件恢复。</p>'}</details><section class="cloud-upload-notice"><strong>将覆盖游戏云存档</strong><p>上传前会保留当前云档原件。完成后请在游戏内下载；游戏先上传本机进度会再次覆盖云端。</p></section>`:''}`;
      footer.innerHTML=`<p class="cloud-footer-hint">${u.verified?'云端写入已完成':'先备份当前云档，再上传所选原件'}</p><div class="actions">${!u.verified?'<button id="cloud-back" class="secondary">上一步</button>':''}<button id="cloud-confirm" ${!u.historyPlan?'disabled':''}>${u.verified?'保存本机记录':'确认覆盖云存档'}</button></div>`;
      document.getElementById('cloud-back')?.addEventListener('click',()=>{u.preview=null;u.bytes=null;u.historyMode=null;u.historyPlan=null;renderCloudSaves();});document.getElementById('cloud-confirm').onclick=()=>runAction(confirmCloudUpload,'upload');
      document.querySelectorAll('[name="cloud-history-mode"]').forEach(input=>input.onchange=()=>runAction(()=>chooseCloudHistory(input.value)));
      document.getElementById('cloud-history-anchor')?.addEventListener('change',event=>runAction(()=>chooseCloudHistory('restore',event.target.value,false)));
      document.getElementById('cloud-history-hide-all')?.addEventListener('change',event=>runAction(()=>chooseCloudHistory('restore',null,event.target.checked)));
    }else{
      target.innerHTML=`${steps}${account}<div class="cloud-selection-heading"><h3>选择本地原件</h3><p>完整恢复此账号的一份云档，上传前会再次核对内容。</p></div>${items.length?'<label class="cloud-search"><span class="visually-hidden">搜索本地存档</span><input id="cloud-save-search" type="search" placeholder="搜索名称、日期或版本" autocomplete="off"></label><p id="cloud-save-count" class="supporting"></p><fieldset class="cloud-original-list" id="cloud-save-rows" aria-label="可上传的本地存档"></fieldset><div id="cloud-save-pages" class="pager"></div>':'<div class="empty"><h3>尚未保留原件</h3><p>先手动同步一次云存档，再回来选择；成绩缓存无法还原完整游戏存档。</p></div>'}`;
      footer.innerHTML=`<p id="cloud-selected-name" class="cloud-footer-hint"></p><div class="actions"><button id="cloud-manage" class="secondary">本地存档</button>${items.length?'<button id="cloud-preview-backup" disabled>核对上传内容</button>':''}</div>`;
      document.getElementById('cloud-manage').onclick=()=>runAction(async()=>{await localSaves.open(profile.id);document.getElementById('cloud-dialog').close();});document.getElementById('cloud-save-search')?.addEventListener('input',event=>{u.query=event.target.value;u.page=0;renderCloudRows();});document.getElementById('cloud-preview-backup')?.addEventListener('click',()=>runAction(()=>previewCloudBackup()));if(items.length){document.getElementById('cloud-save-search').value=u.query;renderCloudRows();}
    }
    document.getElementById('cloud-error').hidden=true;setLoading(state.loading);
  }
  function cloudHistoryChoices(u){
    const plan=u.historyPlan;if(u.verified&&plan)return `<section class="cloud-timeline-section"><h3>已选择的时间线处理</h3><p>${plan.mode==='append'?'保留本机记录':plan.hideAll||plan.newStart?'隐藏现有节点，显示上传后的成绩':'隐藏恢复位置之后的节点'}</p></section>`;
    const model=historyContext(u.profile.id).model,matches=phigrosHistoryModel.matching(model,u.preview),affected=plan?.affected||[],range=affected.length?`${phigrosHistory.date(affected[0].timestamp)} — ${phigrosHistory.date(affected.at(-1).timestamp)}`:'',hasUploadChange=u.cloudBefore&&phigrosHistory.meaningful(phigrosHistory.event(u.cloudBefore,u.preview,state.catalogStore));
    return `<section class="cloud-timeline-section"><header><h3>本机时间线</h3><p>上传成功后如何显示成绩？每次都需明确选择。</p></header><fieldset class="cloud-policy-options">${[['append','保留本机记录','上传结果作为一次采样，与前一显示节点比较。'],['restore','隐藏回档期间节点','回到对应的历史状态，隐藏其后的采样，可重新显示。']].map(([id,title,copy])=>`<label class="cloud-policy-card ${u.historyMode===id?'is-selected':''}"><input type="radio" name="cloud-history-mode" value="${id}" ${u.historyMode===id?'checked':''}><span><strong>${title}</strong><small>${copy}</small></span></label>`).join('')}</fieldset>${u.historyMode==='restore'?(matches.length?`<label class="cloud-anchor">对应的历史节点<select id="cloud-history-anchor"><option value="">请选择对应节点</option>${matches.map(f=>`<option value="${f.id}" ${plan?.anchorId===f.id?'selected':''}>${escapeHtml(phigrosHistory.date(f.event.timestamp))}${f.hidden?' · 已隐藏':''}</option>`).join('')}</select></label>`:`<label class="cloud-policy-card"><input id="cloud-history-hide-all" type="checkbox" ${plan?.hideAll||plan?.newStart?'checked':''}><span><strong>隐藏现有节点</strong><small>没有可靠对应状态。确认后只显示上传后的成绩，现有节点可在“已隐藏”中恢复。</small></span></label>`):''}${plan?`<div class="cloud-policy-result"><strong>${plan.mode==='append'?'保留全部显示记录':plan.hideAll||plan.newStart?'当前成绩将切换到上传后的存档':`将隐藏 ${plan.affected.length} 个现有节点`}</strong>${plan.mode==='restore'&&!plan.hideAll&&!plan.newStart?`<span>当前成绩将回到 ${escapeHtml(phigrosHistory.date(model.facts.find(f=>f.id===plan.anchorId).event.timestamp))}</span>`:''}${plan.mode==='restore'&&range?`<span>涉及范围 · ${escapeHtml(range)}</span>`:''}${plan.mode==='restore'&&!plan.hideAll&&!plan.newStart&&hasUploadChange?'<span>同时隐藏本次回档采样，可在已隐藏中重新显示。</span>':''}<small>只调整本机显示。永久删除请在时间线管理中操作。</small></div>`:'<p class="cloud-policy-empty">选择一种处理方式后，即可确认上传。</p>'}</section>`;
  }
  function chooseCloudHistory(mode,anchorId=null,hideAll=false){const u=cloudUpload;if(!u?.preview)throw Error('请先预览存档');const model=historyContext(u.profile.id).model,matches=phigrosHistoryModel.matching(model,u.preview);u.historyMode=mode;u.historyPlan=null;if(mode==='append'||hideAll||anchorId||matches.length===1)u.historyPlan=phigrosHistoryModel.planUploadHistory(model,u.preview,{mode,anchorId:anchorId||(matches.length===1?matches[0].id:null),hideAll},state.catalogStore);renderCloudSaves();}
  function cloudOriginalRow(item,version,selected){const summary=phigrosLocalSaves.summary(item);return `<label class="cloud-original-row ${selected?'is-selected':''}"><input type="radio" name="cloud-original" data-cloud-original="${item.id}" value="${item.id}" ${selected?'checked':''}><span class="cloud-original-copy"><strong>${escapeHtml(phigrosLocalSaves.title(item))}</strong><span class="cloud-original-reading"><b>${Number.isFinite(summary.rankingScore)?summary.rankingScore.toFixed(4):'—'} <small>RKS</small></b><small>${escapeHtml(version(summary.gameVersion))}</small></span><small>${escapeHtml(phigrosLocalSaves.kind(item))} · ${item.label?'云档':'保留'} ${escapeHtml(phigrosHistory.date(item.label?phigrosLocalSaves.savedAt(item):item.capturedAt))}</small></span><small class="cloud-original-size">${escapeHtml(phigrosLocalSaves.size(item.size))}</small></label>`;}
  function selectCloudBackup(id){
    const upload=cloudUpload;if(!upload||!upload.items.some(item=>item.id===id))throw Error('请选择此账号的本地存档');upload.selectedId=id;
    const item=upload.items.find(item=>item.id===id);document.getElementById('cloud-selected-name').textContent=`已选：${phigrosLocalSaves.title(item)}`;document.getElementById('cloud-preview-backup').disabled=false;
  }
  function renderCloudRows(){
    const upload=cloudUpload,version=code=>state.catalogStore.versions.get(code)?.label||String(code||'未知'),items=phigrosLocalSaves.filter(upload.items,upload.query,'all',version),pages=Math.max(1,Math.ceil(items.length/20));upload.page=Math.max(0,Math.min(upload.page,pages-1));
    if(upload.selectedId&&!items.some(item=>item.id===upload.selectedId))upload.selectedId=null;
    const root=document.getElementById('cloud-save-rows');root.innerHTML=items.slice(upload.page*20,(upload.page+1)*20).map(item=>cloudOriginalRow(item,version,item.id===upload.selectedId)).join('')||'<p class="supporting">没有匹配的存档，请调整搜索。</p>';
    document.getElementById('cloud-save-count').textContent=`${items.length} 份存档 · 点击一份后继续核对`;
    root.querySelectorAll('[data-cloud-original]').forEach(input=>input.onchange=()=>{selectCloudBackup(input.dataset.cloudOriginal);root.querySelectorAll('.cloud-original-row').forEach(row=>row.classList.toggle('is-selected',row.querySelector('input').value===upload.selectedId));});
    const pagination=document.getElementById('cloud-save-pages');pagination.innerHTML=pages>1?`<button id="cloud-page-prev" class="secondary" ${upload.page===0?'disabled':''}>上一页</button><span>${upload.page+1} / ${pages}</span><button id="cloud-page-next" class="secondary" ${upload.page+1===pages?'disabled':''}>下一页</button>`:'';
    document.getElementById('cloud-page-prev')?.addEventListener('click',()=>{upload.page--;renderCloudRows();});document.getElementById('cloud-page-next')?.addEventListener('click',()=>{upload.page++;renderCloudRows();});
    if(upload.selectedId)selectCloudBackup(upload.selectedId);else{document.getElementById('cloud-selected-name').textContent='请选择一份存档，再继续核对上传';document.getElementById('cloud-preview-backup').disabled=true;}setLoading(state.loading);
  }
  async function previewCloudBackup(id=cloudUpload?.selectedId){
    const upload=cloudUpload;if(!upload||!id||!upload.items.some(item=>item.id===id))throw Error('请先选择要上传的本地存档');
    const item=await cloudBackups().get(id,upload.profile,upload.expected.player.objectId);
    phigrosCloudSaves.bounded(item.bytes);await phigrosSaveParser.inspectUpload(item.bytes);
    const summary=phigrosSaveParser.parseSummary(item.meta.saveInfo.summary);if(!Number.isFinite(summary.rankingScore)||!summary.gameVersion)throw Error('原始存档备份缺少有效摘要');
    const preview=await phigrosSaveParser.parse(item.bytes,upload.expected.player,item.meta.saveInfo,phigrosCatalogs.resolve(state.catalogStore,summary.gameVersion).catalog?.songs||[]);
    const original=await upload.client.download(upload.expected.save),beforeCode=phigrosSaveParser.parseSummary(upload.expected.save.summary).gameVersion;
    const cloudBefore=await phigrosSaveParser.parse(original,upload.expected.player,upload.expected.save,phigrosCatalogs.resolve(state.catalogStore,beforeCode).catalog?.songs||[]);
    if(cloudUpload!==upload)return;upload.preview=preview;upload.cloudBefore=cloudBefore;upload.selectedId=id;upload.bytes=item.bytes;upload.summary=item.meta.saveInfo.summary;upload.historyMode=null;upload.historyPlan=null;renderCloudSaves();
  }
  async function resumeCloudUpload(){
    const upload=cloudUpload,operation=upload?.pendingOperation;if(!operation)throw Error('没有待核对的上传');const latest=await upload.client.latest();
    if(latest.player.objectId!==operation.playerId)throw Error('云端账号已变化，请重新登录原账号');
    if(operation.candidateFileId&&latest.save.gameFile.objectId===operation.candidateFileId&&latest.save.objectId===operation.expected.objectId&&latest.save.summary===operation.summary){
      const bytes=await upload.client.download(latest.save);if(phigrosCloudSaves.digest(bytes)!==operation.digest)throw Error('上传结果校验不一致，请保留原件并检查');
      const item=await cloudBackups().get(operation.sourceBackupId,upload.profile,operation.playerId);upload.selectedId=operation.sourceBackupId;upload.bytes=item.bytes;upload.summary=operation.summary;upload.verified={...latest,bytes};upload.operation=operation;upload.historyMode=operation.plan.mode;upload.historyPlan=operation.plan;
      const code=phigrosSaveParser.parseSummary(latest.save.summary).gameVersion;upload.preview=await phigrosSaveParser.parse(bytes,latest.player,latest.save,phigrosCatalogs.resolve(state.catalogStore,code).catalog?.songs||[]);upload.pendingOperation=null;
      if(operation.plan.expected!==phigrosHistoryModel.token(historyContext(upload.profile.id).model)){upload.historyPlan=null;operation.needsReplan=true;}
      renderCloudSaves();return;
    }
    // A read-only check never retries the remote mutation, even when its result is uncertain.
    const unchanged=latest.save.gameFile.objectId===operation.expected.gameFile?.objectId&&latest.save.updatedAt===operation.expected.updatedAt;
    operation.status='abandoned';operation.result=unchanged?'cloud-unchanged':'cloud-changed';await saveUploadOperation(operation);upload.pendingOperation=null;upload.expected=latest;renderCloudSaves();
    message(unchanged?'已核对：云档未被此操作覆盖，请重新预览后选择。':'当前云档已变化，原上传操作与备份已保留；请重新核对后选择。','danger');
  }
  async function confirmCloudUpload(){
    const upload=cloudUpload;if(!upload?.preview)throw Error('请先预览要上传的存档');
    if(!upload.historyPlan)throw Error('请明确选择时间线处理方式和恢复位置');
    const profile=state.profiles.profiles.find(item=>item.id===upload.profile.id);if(!profile||profile.loggedOut||profile.server!==upload.profile.server)throw Error('目标账号状态已变化，请重新打开上传入口');
    const originals=cloudBackups(),current=await freshHistoryContext(profile.id),model=current.model;
    if(current.latest?.profile.objectId&&current.latest.profile.objectId!==upload.expected.player.objectId)throw Error('本机档案的账号已变化，请重新核对');
    if(!upload.operation){phigrosHistoryModel.assertFresh(model,upload.historyPlan);upload.operation={id:phigrosHistoryModel.hash([profile.id,Date.now(),savedOperations(profile.id).length,upload.selectedId]),profileId:profile.id,server:profile.server,playerId:upload.expected.player.objectId,sourceBackupId:upload.selectedId,summary:upload.summary,digest:phigrosCloudSaves.digest(upload.bytes),expected:{objectId:upload.expected.save.objectId,updatedAt:upload.expected.save.updatedAt,gameFile:{objectId:upload.expected.save.gameFile.objectId}},plan:upload.historyPlan,status:'prepared',startedAt:new Date().toISOString()};await saveUploadOperation(upload.operation);}
    const operation=upload.operation;
    if(!savedOperations(profile.id).some(o=>o.id===operation.id))await saveUploadOperation(operation);
    if(operation.needsReplan){operation.plan=upload.historyPlan;delete operation.needsReplan;await saveUploadOperation(operation);}
    const persisted=savedOperations(profile.id).find(o=>o.id===operation.id);if(persisted?.status==='complete')operation.status='complete';
    if(operation.status!=='complete')phigrosHistoryModel.assertFresh(model,operation.plan);
    if(!upload.verified&&operation.candidateFileId){upload.pendingOperation=operation;renderCloudSaves();await resumeCloudUpload();return;}
    let verified=upload.verified;
    if(!verified)try{verified=await upload.client.upload(upload.expected,upload.bytes,upload.summary,async(bytes,player,save)=>{operation.beforeUploadId=upload.beforeUploadId=await originals.keep(bytes,player,save,profile,'before-upload');await saveUploadOperation(operation);},async candidate=>{phigrosHistoryModel.assertFresh((await freshHistoryContext(profile.id)).model,operation.plan);operation.candidateFileId=candidate.candidateFileId;operation.status='candidate';await saveUploadOperation(operation);});}
    catch(error){if(operation.candidateFileId){upload.pendingOperation=operation;renderCloudSaves();}throw error;}
    upload.verified=verified;
    try{await freshHistoryContext(profile.id);await originals.keep(verified.bytes,verified.player,verified.save,profile,'upload',operation.beforeUploadId);const next=await parseCloud(verified.bytes,verified.player,verified.save,profile.id);await commitCloudSave(next,profile.id);}catch(error){if(operation.plan.expected!==phigrosHistoryModel.token(historyContext(profile.id).model)&&!savedOperations(profile.id).some(o=>o.id===operation.id&&o.status==='complete')){operation.needsReplan=true;upload.historyPlan=null;}renderCloudSaves();throw Error('云存档已上传并核对，但本机保存失败；可重试保存本机记录，此操作不会再次上传。覆盖前备份已保留。'+(operation.needsReplan?'时间线已变化，请重新选择本机处理范围。':''));}
    await localSaves.refresh().catch(()=>localSaves.fail('上传已完成，本地列表刷新失败，请重新打开本地存档。'));
    document.getElementById('cloud-dialog').close();render();message('云存档已上传并回读核对，请在游戏内下载云存档','success');
  }

  async function consumePendingSync(profileId,player,latest){
    const pending=await ats.call('storage.kv.get',{key:'pending-cloud-sync'});if(!pending.found||pending.value?.profileId!==profileId)return false;
    const value=pending.value||{};
    if(!player||!latest)return false;
    if(!phigrosSyncGuard.pendingMatches(value,profileId,player,latest)){
      if(value.blobId)await ats.call('storage.blob.delete',{id:value.blobId});
      await ats.call('storage.kv.delete',{key:'pending-cloud-sync'});return false;
    }
    await Promise.all([localData.ensure('analysis-data'),localData.ensure('catalog-versions')]);
    const bytes=await ats.readBlob(value.blobId,8*1024*1024);if(!bytes)throw new Error('后台同步文件不存在');
    const next=await parseCloud(bytes,value.player||{},value.saveInfo||{});await commitCloudSave(next,value.profileId);
    if(value.blobId)await ats.call('storage.blob.delete',{id:value.blobId}).catch(()=>{});
    await ats.call('storage.kv.delete',{key:'pending-cloud-sync'}).catch(()=>{});message('已应用后台同步结果','success');return true;
  }
  async function syncNow(){const profile=selected();if(!profile)throw new Error('请先添加并选择账号');await Promise.all([localData.ensure('session-tokens'),localData.ensure('catalog-versions'),localData.ensure('analysis-data')]);const secret=await ats.call('storage.secret.get',{datasetId:'session-tokens',key:`token:${profile.id}`});if(!secret.found)throw new Error('当前账号缺少 SessionToken');const token=String(secret.value||'');const config=serverConfig(profile.server);const headers={'X-LC-Id':config.appId,'X-LC-Key':config.appKey,'X-LC-Session':token,'User-Agent':'LeanCloud-CSharp-SDK/1.0.3'};const player=await requestJson(`${config.base}/users/me`,{headers});if(!player.objectId)throw new Error('SessionToken 无法读取玩家信息');const where=encodeURIComponent(JSON.stringify({user:{__type:'Pointer',className:'_User',objectId:player.objectId}}));const saves=await requestJson(`${config.base}/gamesaves?skip=0&limit=100&where=${where}&include=cover,gameFile`,{headers});const candidates=(saves.results||[]).filter(item=>item.gameFile?.url);if(!candidates.length)throw new Error('没有找到可下载的云存档');candidates.sort((a,b)=>String(b.modifiedAt?.iso||b.updatedAt||'').localeCompare(String(a.modifiedAt?.iso||a.updatedAt||'')));const saveInfo=candidates[0];if(await consumePendingSync(profile.id,player,saveInfo)){render();return;}const download=await ats.request(saveInfo.gameFile.url,{deadlineMs:60000});if(download.status<200||download.status>=300)throw new Error(`下载云存档失败（HTTP ${download.status}）`);const next=await parseCloud(download.bytes,player,saveInfo);await commitCloudSave(next,profile.id);render();}
  function renderTabs(){ui.tabs.replaceChildren(...pages.map(page=>{const button=document.createElement('button');button.textContent=page;button.className=page===state.page?'active':'';button.onclick=()=>pager.goTo(page);return button;}));pager.syncTabs();}
  const listPages={};Object.defineProperty(state,'listPage',{get:()=>listPages[state.page==='成绩'?state.scoresPage:state.page]||0,set:value=>{listPages[state.page==='成绩'?state.scoresPage:state.page]=value;}});
  function drawPage(page,root){const previousPage=state.page,previousRoot=ui.content;state.page=page;ui.content=root;try{renderBody();}finally{state.page=previousPage;ui.content=previousRoot;}}
  const pager=createTabPager({host:ui.content,tabs:ui.tabs,pages,initialPage:state.page,preloadNeighbors:false,isBusy:()=>false,renderPage:drawPage,onSelect:(page,root)=>{state.page=page;ui.content=root;renderTabs();setLoading(state.loading);loadPage();}});
  ui.content=pager.root(state.page);
  function render(){
    const profile=selected();ui.subtitle.textContent=!localData?.has('profiles')?'':profile?`${profile.server==='GLOBAL'?'国际服':'国服'} · ${profile.loggedOut?'仅本地数据':'数据保存在本机'}`:'添加后可同步云存档';
    document.getElementById('account-name').textContent=profile?.label||'选择账号';document.getElementById('account-avatar').textContent=(profile?.label||'＋').slice(0,1);
    renderTabs();pager.refresh();refreshFilterDialog();if(document.getElementById('accounts-dialog').open)renderAccountsDialog();backNavigation.sync();
  }
  function renderAccountsDialog(){const managing=!!(state.accountEditing||state.addingAccount||state.reloginId||state.pendingDelete);const dialog=document.getElementById('accounts-dialog');dialog.classList.toggle('managing',managing);document.getElementById('accounts-title').textContent=managing?'管理档案':'选择档案';document.getElementById('accounts-close').textContent=managing?'完成':'关闭';const previousPage=state.page,previousRoot=ui.content;state.page='账号管理';ui.content=document.getElementById('accounts-content');try{renderBody();}finally{state.page=previousPage;ui.content=previousRoot;}}
  function openAccounts(){renderAccountsDialog();const dialog=document.getElementById('accounts-dialog');if(!dialog.open)dialog.showModal();}
  function scoresTabs(){return `<nav class="scores-tabs" aria-label="成绩视图">${['全部成绩','B30'].map(page=>`<button type="button" class="secondary scores-tab" data-page="${page}" aria-pressed="${state.scoresPage===page}">${page}</button>`).join('')}</nav><button class="text-button retry-targets" ${state.pushStatus==='error'?'':'hidden'}>重新计算推分 ACC</button>`;}

  function accountsContent(){
    const pending=state.pendingDelete,target=state.profiles.profiles.find(item=>item.id===pending?.id),relogin=state.profiles.profiles.find(item=>item.id===state.reloginId),editing=state.profiles.profiles.find(item=>item.id===state.accountEditing);
    if(pending)return `<section class="card"><h3>${pending.removeData?'删除档案与历史？':'移除登录状态？'}</h3><p>${pending.removeData?`将删除 ${escapeHtml(target?.label||'此账号')} 的档案、同步凭据、成绩和历史。删除不可撤销，请先保留需要的备份。`:'同步凭据会被移除。账号档案、成绩和历史继续保留。'}</p><div class="actions"><button id="cancel-delete-token" class="secondary">取消</button><button id="confirm-delete-token" ${pending.removeData?'class="danger-button"':''}>${pending.removeData?'删除档案与历史':'移除登录状态'}</button></div></section>`;
    if(state.login)return `<article class="card login-card"><div id="login-qr" aria-label="TapTap 登录二维码"></div><div><h3>等待 TapTap 确认</h3><p id="login-expiry"></p><div class="actions"><button id="open-login">打开登录页</button><button id="cancel-login" class="secondary">取消登录</button></div></div></article>`;
    if(state.addingAccount||relogin||!state.profiles.profiles.length)return `<section class="add-account"><button id="accounts-list" class="text-button">‹ 返回账号列表</button><h3>${relogin?`重新登录 · ${escapeHtml(relogin.label)}`:'添加账号'}</h3><label>服务器<select id="login-server" ${relogin?'disabled':''}><option value="CN" ${relogin?.server!=='GLOBAL'?'selected':''}>国服</option><option value="GLOBAL" ${relogin?.server==='GLOBAL'?'selected':''}>国际服</option></select></label><button class="tap-login">使用 TapTap 登录</button><button id="add-token" class="secondary">手动添加 SessionToken</button><p class="supporting">凭据仅在本机加密保存，页面不回显。${relogin?'重新登录会核对云端账号与原档案一致。':''}</p></section>`;
    if(editing)return `<section class="account-editor"><button id="accounts-list" class="text-button">‹ 返回账号列表</button><div class="account-heading"><span class="avatar" aria-hidden="true">${escapeHtml(editing.label.slice(0,1))}</span><div><h3>${escapeHtml(editing.label)}</h3><p>${editing.server==='GLOBAL'?'国际服':'国服'} · ${editing.loggedOut?'仅本地数据':'可同步'}</p></div></div><button class="secondary rename-token" data-id="${escapeHtml(editing.id)}">修改备注</button>${editing.loggedOut?`<button class="relogin-token" data-id="${escapeHtml(editing.id)}">重新登录</button>`:`<button class="secondary logout-token" data-id="${escapeHtml(editing.id)}">移除登录状态</button>`}<button class="secondary local-saves" data-id="${escapeHtml(editing.id)}">本地存档</button>${editing.loggedOut?'':`<button class="secondary upload-cloud" data-id="${escapeHtml(editing.id)}">上传云存档…</button>`}<p class="supporting">移除登录状态仍保留本地成绩、历史与存档原件。完整备份位于应用设置 → 数据管理。</p><button class="text-button danger-text delete-token" data-id="${escapeHtml(editing.id)}">删除档案与历史…</button></section>`;
    return `<div class="section-header account-list-heading"><p class="supporting">${state.profiles.profiles.length} 个本地档案</p><button id="add-account" class="text-button">＋ 添加账号</button></div><div class="account-directory">${state.profiles.profiles.map(item=>`<article class="account-row"><button class="account-select select-token" data-id="${escapeHtml(item.id)}" aria-pressed="${item.id===state.profiles.selectedProfile}" ${item.id===state.profiles.selectedProfile?'disabled':''}><span class="avatar" aria-hidden="true">${escapeHtml(item.label.slice(0,1))}</span><span class="account-copy"><strong>${escapeHtml(item.label)}</strong><small>${item.server==='GLOBAL'?'国际服':'国服'} · ${item.loggedOut?'仅本地数据':'可同步'}</small></span><span class="account-check">${item.id===state.profiles.selectedProfile?'✓ 当前':'切换'}</span></button><button class="text-button manage-account" data-id="${escapeHtml(item.id)}" aria-label="管理 ${escapeHtml(item.label)}">管理</button></article>`).join('')}</div>`;
  }
  function selected(){return state.profiles.profiles.find(item=>item.id===state.profiles.selectedProfile)||null;}
  function renderBody(){
    trendViews.get(ui.content)?.dispose();trendViews.delete(ui.content);
    const profile=selected(),page=state.page==='成绩'?state.scoresPage:state.page;
    const dataset=state.page==='定数表'?'catalog-versions':'analysis-data';
    if(state.page!=='账号管理'&&(!localData||!localData.has(dataset))){
      ui.content.replaceChildren();
      if(localData?.failed(dataset)||localData?.failed('profiles')){ui.content.innerHTML='<div class="empty">本页数据读取失败。<button class="secondary" id="retry-page">重试</button></div>';byId('retry-page').onclick=localData.failed('profiles')?load:loadPage;}
      setLoading(state.loading);return;
    }
    if(page==='总览'){
      const data=state.save?.profile||{};
      ui.content.innerHTML=phigrosHistoryViews.notice(state.save)+phigrosStudio.overview(state,profile,formatMoney(data.money||[]))+(state.recheckReport?`<p role="status">${escapeHtml(state.recheckReport)}</p>`:'');
    }else if(page==='账号管理'){
      ui.content.innerHTML=accountsContent();
    }else if(page==='定数表'||page==='全部成绩'){
      if(page==='定数表'&&state.catalogOverview){ui.content.innerHTML=phigrosHistoryViews.catalogControls(state.catalogStore,state.catalogCode,state.catalogBefore,state.catalogCompare,state.catalogChange,state.save?.profile.gameVersion,true)+`<div id="catalog-overview" class="list">${phigrosHistoryViews.catalogOverview(state.catalogStore,state.catalogOrder,state.catalogAdjustedOnly)}</div>`;}else {
      ui.content.innerHTML=page==='定数表'?`${phigrosHistoryViews.catalogControls(state.catalogStore,state.catalogCode,state.catalogBefore,state.catalogCompare,state.catalogChange,state.save?.profile.gameVersion,false,catalogActions())}${phigrosStudio.searchToolbar(currentFilters(),true)}<div id="results" class="list"></div><div id="result-pager" class="pager"></div>`:`${scoresTabs()}${phigrosStudio.searchToolbar(currentFilters(),false)}<div id="results" class="list"></div><div id="result-pager" class="pager"></div>`;
      }
    }else if(page==='B30'){
      ui.content.innerHTML=`${scoresTabs()}<div class="section-header score-board-header"><div><h2>${state.snapshot?state.snapshot.rule.phiLabel+' + '+state.snapshot.rule.bestLabel:'榜单暂不可用'}</h2><p>${state.snapshot?`综合 RKS ${state.snapshot.overall.toFixed(4)}`:'尚无缓存'}</p></div><button id="b30-image">生成 B30 图</button></div>${[[state.snapshot?.rule.phiLabel||'满分位',state.snapshot?.phi||[]],[state.snapshot?.rule.bestLabel||'Best',state.snapshot?.best27||[]]].map(([title,records])=>`<section class="score-board-group" aria-label="${escapeHtml(title)}"><header><h3>${escapeHtml(title)}</h3><small>${records.length} 条成绩</small></header><div class="list score-list">${records.map((record,index)=>recordCard(record,String(index+1).padStart(2,'0'))).join('')||'<div class="empty">暂无成绩</div>'}</div></section>`).join('')}`;
    }else if(page==='时间线'){
      const result=phigrosHistoryViews.timeline(state.timeline,{mode:state.historyMode,page:state.historyPage});state.historyPage=result.page;ui.content._historyEvents=result.events;ui.content.innerHTML=result.html+(state.recheckReport?`<p role="status">${escapeHtml(state.recheckReport)}</p>`:'');
    }

    if(state.historyWarning&&page!=='账号管理')ui.content.insertAdjacentHTML('afterbegin',`<p role="status">${escapeHtml(state.historyWarning)}</p>`);
    if(['全部成绩','B30'].includes(page))ui.content.insertAdjacentHTML('afterbegin',phigrosHistoryViews.catalogNote(state.save?.analysis));
    if(state.catalogWarning)ui.content.insertAdjacentHTML('afterbegin',`<p role="alert">${escapeHtml(state.catalogWarning)}</p>`);
    bind();bindExtras();applyFilters();if(page==='总览'&&state.save)trendViews.set(ui.content,phigrosTrend.mount(byId('rks-trend'),{events:state.timeline,days:state.trendDays,onRangeChange:value=>{state.trendDays=value;},onEvent:openHistoryEvent}));setLoading(state.loading);
  }
  function changeCard(item){const score=value=>value==null?'—':Number(value).toLocaleString(),acc=value=>value==null?'—':Number(value).toFixed(4)+'%';return `<div class="timeline-item"><h3>${escapeHtml(item.title||item.id)} · ${escapeHtml(item.level)}</h3><p class="change-tag">${escapeHtml(item.tag||'成绩提升')}</p><p>${score(item.oldScore)} → ${score(item.newScore)}</p><p>${acc(item.oldAccuracy)} → ${acc(item.newAccuracy)}</p></div>`;}
  function catalogActions(){return '<button id="update-catalog" class="text-button catalog-update" aria-label="更新定数表" title="更新定数表"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.09A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h8V3l-3.35 3.35Z"/></svg></button>';}
  function refreshFilterDialog(){
    const dialog=document.getElementById('filter-dialog');if(!dialog?.open)return;
    document.getElementById('filter-title').textContent=state.page==='定数表'?'筛选定数表':'筛选成绩';
    if(!filterDraft||filterDraftKey!==filterKey()){filterDraftKey=filterKey();filterDraft=cloneFilter(currentFilters());}document.getElementById('filter-content').innerHTML=phigrosStudio.filters(filterDraft,state.page==='定数表',!!state.snapshot?.rule);bindFilters();
  }
  function openFilters(){const dialog=document.getElementById('filter-dialog');if(!dialog.open){filterDraftKey=filterKey();filterDraft=cloneFilter(currentFilters());dialog.showModal();}refreshFilterDialog();backNavigation.sync();}
  function recordCard(record,rank=''){const identity=phigrosRks.identity(record),isBoard=state.scoresPage==='B30',effective=isBoard?null:phigrosRks.effectiveTarget(record,state.snapshot);return phigrosStudio.record(record,rank,pushLabel(identity,record.score),effective,isBoard?'b30':'all');}
  function bind(){byId('open-filters')?.addEventListener('click',openFilters);byId('add-account')?.addEventListener('click',()=>{state.addingAccount=true;state.accountEditing=null;renderAccountsDialog();});byId('accounts-list')?.addEventListener('click',()=>{state.addingAccount=false;state.reloginId=null;state.accountEditing=null;renderAccountsDialog();});all('.manage-account').forEach(button=>button.onclick=()=>{state.accountEditing=button.dataset.id;renderAccountsDialog();});byId('add-token')?.addEventListener('click',()=>{const profile=state.profiles.profiles.find(item=>item.id===state.reloginId);ui['token-label'].value=profile?.label||'';ui['token-server'].value=profile?.server||document.querySelector('#accounts-content #login-server')?.value||'CN';ui['token-dialog'].showModal();});all('.tap-login').forEach(button=>button.onclick=()=>startLogin(document.querySelector('#accounts-content #login-server')?.value||'CN'));byId('open-login')?.addEventListener('click',()=>ats.call('app.openExternal',{url:state.login.loginUrl}).catch(error=>message(error.message,'danger')));renderLoginQr();all('.select-token').forEach(button=>button.onclick=()=>runAction(async()=>{const next={...state.profiles,selectedProfile:button.dataset.id};state.catalogChosen=false;await writeDataset('profiles',encode(next));entryProfileId=null;state.profiles=next;state.listPage=0;state.accountEditing=null;document.getElementById('accounts-dialog').close();await load();}));all('.delete-token').forEach(button=>button.onclick=()=>{state.pendingDelete={id:button.dataset.id,removeData:true};render();});byId('confirm-delete-token')?.addEventListener('click',()=>runAction(()=>deleteToken(state.pendingDelete.id,state.pendingDelete.removeData),state.pendingDelete.removeData?'delete-profile':'logout'));byId('cancel-delete-token')?.addEventListener('click',()=>{state.pendingDelete=null;render();});byId('sync')?.addEventListener('click',manualSync);byId('profile-image')?.addEventListener('click',()=>exportImage('profile'));byId('b30-image')?.addEventListener('click',()=>exportImage('b30'));byId('record-search')?.addEventListener('input',event=>{state.query=event.target.value;state.listPage=0;applyFilters();});all('.level-filter').forEach(button=>button.onclick=()=>{const level=button.dataset.level;state.levels.has(level)?state.levels.delete(level):state.levels.add(level);button.classList.toggle('active',state.levels.has(level));button.setAttribute('aria-pressed',String(state.levels.has(level)));state.listPage=0;applyFilters();});}
  async function runAction(action,operation){setLoading(true);try{await (operation?operations.run(operation,action):action());}catch(error){message(error.message||'操作失败','danger');if(byId('image-dialog')?.open)byId('image-status').textContent=error.message||'操作失败，请重试';if(document.getElementById('cloud-dialog')?.open){const notice=document.getElementById('cloud-error');notice.textContent=error.message||'操作失败，请重试';notice.hidden=false;}else if(document.getElementById('local-saves-dialog')?.open)localSaves.fail(error.message||'操作失败，请重试');else if(document.getElementById('history-editor-dialog')?.open)historyEditor.error(error.message||'操作失败，请重试');}finally{setLoading(false);}}
  function manualSync(){return runAction(async()=>{await syncNow();message('云存档同步完成','success');},'sync');}
  async function recheckHistory(store=state.catalogStore){
    const files=new Map(state.analysisFiles),totals={checked:0,resolved:0,changed:0,pending:0,mismatched:0,legacy:0};
    for(const [name,bytes] of files){
      if(name.startsWith('timeline-')&&name.endsWith('.json')&&!files.has(phigrosHistoryModel.paths(name.slice(9,-5)).facts)){let events=JSON.parse(text(bytes));if(events.length&&events.every(e=>e.schemaVersion!==2)){const scope=name.slice(9,-5),saved=files.get(`saves/save-${scope}.json`);events=phigrosHistory.convertLegacy(events,store,saved?JSON.parse(text(saved)):null);}const result=phigrosHistory.recheck(events,store);files.set(name,encode(result.events));for(const key of Object.keys(totals))totals[key]+=result.report[key];}
      if(name.startsWith('saves/')&&name.endsWith('.json')){const saved=phigrosHistory.cleanSave(JSON.parse(text(bytes))),value=phigrosHistory.evaluate(saved,store);files.set(name,encode({...saved,formatVersion:3,records:value.records,analysis:value.analysis,pushTargetCache:null}));}
    }
    for(const profile of state.profiles.profiles){const path=phigrosHistoryModel.paths(profile.id);if(!files.has(path.facts))continue;const latestBytes=files.get(`saves/save-${safeScope(profile.id)}.json`);if(!latestBytes)continue;const latest=JSON.parse(text(latestBytes)),model=phigrosHistoryModel.readModel(files,profile,store,latest),timeline=phigrosHistoryModel.materializeTimeline(model,store);phigrosHistoryModel.writeModel(files,model,timeline,latest,store);totals.checked+=timeline.filter(e=>e.schemaVersion===2).length;totals.pending+=timeline.filter(e=>e.analysis?.status==='pending').length;totals.mismatched+=timeline.filter(e=>e.analysis?.status==='mismatch').length;}
    pinCatalogs(files,store);await writeAnalysis(files);state.catalogStore=store;await loadAnalysis(phigrosZip.write(files));
    if(state.save){const profiles={...state.profiles,widget:{rks:state.save.profile.officialRks,count:state.save.records.length,player:state.save.profile.playerId,verification:state.save.analysis.status}};await writeDataset('profiles',encode(profiles));state.profiles=profiles;}
    state.recheckReport=totals.pending||totals.mismatched?`缺少定数 ${totals.pending} 个；校验不一致 ${totals.mismatched} 个。`:'';
    render();message(state.recheckReport||'重新核对完成',totals.pending||totals.mismatched?'danger':'success');return totals;
  }
  async function updateCatalog(){await runAction(async()=>{
    await localData.ensure('analysis-data');const snapshots=await phigrosCatalogs.update(ats.request,[...state.catalogStore.versions.values()]),store=phigrosCatalogs.create(snapshots);
    for(const [key,value] of state.catalogStore.snapshots)if(!store.snapshots.has(key))store.snapshots.set(key,value);
    await writeDataset('catalog-versions',encode({formatVersion:1,snapshots}));state.catalogWarning=snapshots.warnings?.join('；')||'';await recheckHistory(store);selectCatalog();state.listPage=0;render();
  },'catalog');}

  function bindExtras(){
    const historyEvents=ui.content._historyEvents||[],historyMode=state.historyMode;
    all('.history-event').forEach(details=>details.addEventListener('toggle',()=>{if(!details.open)return;const target=details.querySelector('.history-details');if(target.dataset.loaded)return;target.innerHTML=phigrosHistoryViews.detail(historyEvents[Number(details.dataset.eventIndex)],historyMode);target.dataset.loaded='true';}));


    bindFilters();bindRecordActions();
    all('.open-catalog').forEach(button=>button.onclick=()=>pager.goTo('定数表'));
    all('.stat-link').forEach(button=>button.onclick=()=>selectStat(button.dataset.level,button.dataset.stat));
    byId('overview-b30-image')?.addEventListener('click',()=>exportImage('b30'));all('.go-tokens').forEach(button=>button.addEventListener('click',openAccounts));all('.scores-tab').forEach(button=>button.onclick=()=>{state.scoresPage=button.dataset.page;render();});
    byId('update-catalog')?.addEventListener('click',updateCatalog);
    all('.history-mode').forEach(button=>button.onclick=()=>{state.historyMode=button.dataset.mode;state.historyPage=0;render();});
    byId('history-prev')?.addEventListener('click',()=>{state.historyPage--;render();});byId('history-next')?.addEventListener('click',()=>{state.historyPage++;render();});
    byId('recheck-history')?.addEventListener('click',()=>runAction(()=>recheckHistory()));
    byId('edit-history')?.addEventListener('click',()=>runAction(()=>historyEditor.open()));
    const catalogRender=()=>{selectCatalog();state.listPage=0;render();};
    byId('catalog-version')?.addEventListener('change',e=>{state.catalogCode=Number(e.target.value);state.catalogChosen=true;catalogRender();});
    byId('catalog-before')?.addEventListener('change',e=>{state.catalogBefore=Number(e.target.value);catalogRender();});
    const diffReset=()=>{pageFilters.diff={...defaultFilters(),levels:new Set(['EZ','HD','IN','AT'])};state.catalogChange='changed';};
    all('.catalog-view').forEach(button=>button.onclick=()=>{state.catalogOverview=button.dataset.view==='overview';state.catalogCompare=button.dataset.view==='diff';catalogRender();});
    all('.catalog-version-row').forEach(button=>button.onclick=()=>{state.catalogCode=Number(button.dataset.code);state.catalogBefore=phigrosCatalogs.previousDistinct(state.catalogStore,state.catalogCode);state.catalogChosen=true;state.catalogCompare=true;state.catalogOverview=false;diffReset();catalogRender();});
    byId('catalog-order')?.addEventListener('change',e=>{state.catalogOrder=e.target.value;render();});
    byId('catalog-adjusted-only')?.addEventListener('change',e=>{state.catalogAdjustedOnly=e.target.checked;render();});
    if(byId('catalog-order'))byId('catalog-order').value=state.catalogOrder;
    if(byId('catalog-adjusted-only'))byId('catalog-adjusted-only').checked=state.catalogAdjustedOnly;
    byId('catalog-change')?.addEventListener('change',e=>{state.catalogChange=e.target.value;catalogRender();});
    byId('catalog-swap')?.addEventListener('click',()=>{[state.catalogCode,state.catalogBefore]=[state.catalogBefore,state.catalogCode];state.catalogChosen=true;catalogRender();});
    byId('cancel-login')?.addEventListener('click',()=>{clearTimeout(state.loginTimer);state.login=null;state.loginTimer=null;render();});
    all('.rename-token').forEach(button=>button.onclick=()=>{const profile=state.profiles.profiles.find(item=>item.id===button.dataset.id);const dialog=byId('rename-dialog');dialog.dataset.profileId=profile.id;byId('rename-value').value=profile.label;dialog.showModal();});
    all('.logout-token').forEach(button=>button.onclick=()=>{state.pendingDelete={id:button.dataset.id,removeData:false};render();});
    all('.upload-cloud').forEach(button=>button.onclick=()=>runAction(()=>openCloudSaves(button.dataset.id)));
    all('.local-saves').forEach(button=>button.onclick=()=>runAction(()=>localSaves.open(button.dataset.id)));
    all('.relogin-token').forEach(button=>button.onclick=()=>{state.reloginId=button.dataset.id;state.addingAccount=true;renderAccountsDialog();document.querySelector('#accounts-content .add-account')?.scrollIntoView({block:'nearest'});});
    byId('cancel-relogin')?.addEventListener('click',()=>{state.reloginId=null;state.addingAccount=false;renderAccountsDialog();});
  }
  function bindRecordActions(){
    all('.retry-targets').forEach(button=>button.onclick=()=>{if(state.pushStatus!=='loading')startPushTargets();});
    all('.song-history').forEach(button=>button.onclick=()=>{
      const events=phigrosPresentation.songHistory(state.timeline,button.dataset.id,button.dataset.level);
      document.getElementById('history-title').textContent='谱面变化记录';document.getElementById('history-subtitle').textContent=`${button.dataset.title} · ${button.dataset.level}`;
      document.getElementById('history-content').innerHTML=events.map(event=>`<article class="song-history-event"><h3>${escapeHtml(phigrosStudio.date(event))}</h3>${event.changes.map(changeCard).join('')}</article>`).join('')||'<div class="empty">这张谱面没有保存在本机的变化记录。</div>';
      document.getElementById('history-content').scrollTop=0;
      document.getElementById('history-dialog').showModal();
    });
  }
  function openHistoryEvent(event){
    if(!event)return;
    document.getElementById('history-title').textContent='当次变化';document.getElementById('history-subtitle').textContent=`${phigrosStudio.date(event)} · ${selected()?.label||'本地档案'}`;
    document.getElementById('history-content').innerHTML=phigrosHistoryViews.detail(event,'push');
    document.getElementById('history-content').scrollTop=0;
    document.getElementById('history-dialog').showModal();
  }
  function bindFilters(){
    if(!document.getElementById('filter-dialog')?.open||!byId('results'))return;
    const filter=filterDraft;
    const refresh=()=>{const error=filterValidation(filter);const errorNode=byId('filter-error');errorNode.textContent=error;errorNode.hidden=!error;document.getElementById('filter-close').disabled=!!error;byId('filter-preview').textContent=error?'':filteredRecords(filter).length+(state.page==='定数表'?' 张谱面符合条件':' 条成绩符合条件');all('[data-grade]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.grade==='any'?!filter.grades.size:filter.grades.has(button.dataset.grade))));all('[data-grade-preset]').forEach(button=>button.setAttribute('aria-pressed',String(phigrosPresentation.matchesGradePreset(filter,phigrosPresentation.gradePresets.find(preset=>preset.id===button.dataset.gradePreset)))));all('[data-only-push]').forEach(input=>{input.checked=!!filter.onlyPush;input.setAttribute('aria-checked',String(input.checked));input.disabled=!state.snapshot?.rule&&!filter.onlyPush;});all('[data-band]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.band===''?filter.min===''&&filter.max==='':filter.min===button.dataset.band&&filter.max===(Number(button.dataset.band)+.9).toFixed(1))));};
    for(const key of ['min','max'])byId(`constant-${key}`).oninput=event=>{filter[key]=event.target.validity.badInput?'invalid':event.target.value;refresh();};
    all('[data-grade]').forEach(button=>button.onclick=()=>{const grade=button.dataset.grade;if(grade==='any')filter.grades.clear();else filter.grades.has(grade)?filter.grades.delete(grade):filter.grades.add(grade);refresh();});
    all('[data-grade-preset]').forEach(button=>button.onclick=()=>{phigrosPresentation.applyGradePreset(filter,button.dataset.gradePreset);refresh();});
    all('[data-only-push]').forEach(input=>input.onchange=()=>{if(input.checked&&!state.snapshot?.rule){input.checked=!!filter.onlyPush;return;}filter.onlyPush=input.checked;refresh();});
    all('[data-band]').forEach(button=>button.onclick=()=>{filter.min=button.dataset.band;filter.max=filter.min===''?'':(Number(filter.min)+.9).toFixed(1);byId('constant-min').value=filter.min;byId('constant-max').value=filter.max;refresh();});
    byId('reset-filters').onclick=()=>{filterDraft=filterDraftKey==='diff'?{...defaultFilters(),levels:new Set(['EZ','HD','IN','AT'])}:defaultFilters();refreshFilterDialog();};refresh();
  }
  async function deleteToken(id,removeData=false){
    if(!id)return;
    await localData.ensure('session-tokens');
    if(removeData)await localData.ensure('analysis-data');
    const tokens={...state.tokens,tokens:(state.tokens.tokens||[]).filter(item=>item.id!==id)};
    const profiles={...state.profiles,profiles:removeData?state.profiles.profiles.filter(item=>item.id!==id):state.profiles.profiles.map(item=>item.id===id?{...item,loggedOut:true}:item)};
    if(removeData&&profiles.selectedProfile===id){profiles.selectedProfile=profiles.profiles[0]?.id||null;profiles.widget={};}
    if(removeData){const files=new Map(state.analysisFiles),scope=safeScope(id);for(const path of [`saves/save-${scope}.json`,`last-records-${scope}.json`,`timeline-${scope}.json`,...Object.values(phigrosHistoryModel.paths(id))])files.delete(path);pinCatalogs(files,state.catalogStore);await writeAnalysis(files);state.analysisFiles=files;await cloudBackups().removeProfile(id);}
    await ats.call('storage.secret.delete',{datasetId:'session-tokens',key:`token:${id}`});
    await ats.writeDataset('session-tokens',encode(tokens));state.tokens=tokens;
    await ats.writeDataset('profiles',encode(profiles));state.profiles=profiles;state.pendingDelete=null;state.accountEditing=null;
    await load();message(removeData?'档案、同步凭据、成绩与历史已删除':'登录状态已移除，本地成绩和历史继续保留','success');
  }
  function selectStat(level,stat){
    const filter={...defaultFilters(),levels:new Set([level]),clear:stat==='Clear'};
    if(stat==='FC'||stat==='AP')phigrosPresentation.applyGradePreset(filter,stat==='FC'?'fc':'ap');
    pageFilters.scores=filter;state.scoresPage='全部成绩';listPages['全部成绩']=0;pager.goTo('成绩');render();
  }
  function filterValidation(filter){return phigrosPresentation.constantRangeError(filter)||(state.page!=='定数表'&&filter.onlyPush&&!state.snapshot?.rule?'定数未补齐，暂时无法判断可推分成绩。':'');}
  function scoreRecords(){return state.snapshot?phigrosRks.scoreList(state.snapshot):state.save?.records||[];}
  function filteredRecords(filter){const catalog=state.page==='定数表';return catalog?(state.catalogCompare?phigrosCatalogs.diff(state.catalogStore.versions.get(state.catalogBefore),state.catalogStore.versions.get(state.catalogCode)).filter(record=>filter.levels.has(record.level)&&(!filter.query||`${record.id} ${record.title}`.toLowerCase().includes(filter.query.toLowerCase()))&&phigrosPresentation.inConstantRange(record.after??record.before,filter)&&(state.catalogChange==='all'||state.catalogChange==='changed'&&record.change!=='same'||record.change===state.catalogChange)):phigrosPresentation.charts(state.catalog,filter.levels,filter.query,filter)):phigrosPresentation.scores(scoreRecords(),filter,state.snapshot);}
  function applyFilters(){
    const target=byId('results');if(!target)return;
    const catalog=state.page==='定数表',filter=currentFilters(),pushUnavailable=!catalog&&filter.onlyPush&&!state.snapshot?.rule;
    const allScores=catalog?[]:scoreRecords();
    const records=filteredRecords(filter);
    const error=byId('filter-error');if(error){error.textContent=phigrosPresentation.constantRangeError(filter);error.hidden=!error.textContent;}
    if(byId('filter-summary')){const summary=phigrosStudio.filterSummary(filter,catalog);byId('filter-summary').textContent=summary;byId('filter-summary').hidden=!summary;}
    if(byId('open-filters')){const count=phigrosStudio.filterCount(filter,catalog);byId('open-filters').setAttribute('aria-label','筛选'+(count?'，'+count+' 项已应用':''));}
    const pages=Math.max(1,Math.ceil(records.length/40));state.listPage=Math.min(state.listPage,pages-1);
    byId('result-count').textContent=pushUnavailable?'暂时无法判断':catalog?`${records.length} 张`:`${records.length} / ${allScores.length} 条`;
    byId('result-count').title=catalog?'定数从高到低分组':state.snapshot?'保留原 RKS 排序序号':'按存档顺序展示，定数待补齐';
    const counts=new Map();if(catalog)records.forEach(record=>{const major=Math.floor(record.constant);counts.set(major,(counts.get(major)||0)+1);});
    let group=null;
    target.innerHTML=records.slice(state.listPage*40,(state.listPage+1)*40).map(record=>{
      if(!catalog){const rank=allScores.findIndex(item=>phigrosRks.identity(item)===phigrosRks.identity(record))+1;return recordCard(record,String(rank).padStart(2,'0'));}
      if(state.catalogCompare)return `<article class="catalog-row"><strong>${phigrosHistoryViews.number(record.before,1)} → ${phigrosHistoryViews.number(record.after,1)}</strong><div><strong>${escapeHtml(record.title)}</strong><p>${{up:'上调',down:'下调',added:'新增',removed:'移除',same:'未变化'}[record.change]}${record.before!==null&&record.after!==null?' '+(record.delta>=0?'+':'')+record.delta.toFixed(1):''}</p></div><strong data-level="${record.level}">${record.level}</strong></article>`;
      const major=Math.floor(record.constant),heading=major!==group?`<h3 class="catalog-group-heading">${major} · ${counts.get(major)} 张谱面</h3>`:'';group=major;
      return `${heading}<article class="catalog-row"><strong class="catalog-constant" data-level="${record.level}">${record.constant.toFixed(1)}</strong><div class="catalog-song"><strong>${escapeHtml(record.title)}</strong><small>${escapeHtml(record.composer||record.id)}</small></div><strong data-level="${record.level}">${record.level}</strong></article>`;
    }).join('')||(pushUnavailable?'<div class="empty" role="status">定数未补齐，暂时无法判断可推分成绩。可在筛选中关闭“仅看可推分”。</div>':'<div class="empty">没有符合条件的谱面或成绩。</div>');
    const pagination=byId('result-pager');pagination.hidden=pages<=1;
    pagination.innerHTML=`<button id="previous-results" class="secondary" ${state.listPage?'':'disabled'}>上一页</button><span>${state.listPage+1} / ${pages}</span><button id="next-results" class="secondary" ${state.listPage+1<pages?'':'disabled'}>下一页</button>`;
    byId('previous-results').onclick=()=>{state.listPage--;applyFilters();target.scrollIntoView({block:'start'});};byId('next-results').onclick=()=>{state.listPage++;applyFilters();target.scrollIntoView({block:'start'});};
    bindRecordActions();setLoading(state.loading);
  }
  function renderLoginQr(){const target=byId('login-qr');if(!target||!state.login||typeof qrcode!=='function')return;try{const code=qrcode(0,'M');code.addData(state.login.loginUrl);code.make();target.innerHTML=code.createSvgTag({cellSize:5,margin:2,scalable:true});}catch(error){target.textContent='二维码生成失败，可使用右侧按钮继续登录';}}
  async function saveToken(label,server,token){
    await localData.ensure('session-tokens');
    const relogin=state.profiles.profiles.find(item=>item.id===state.reloginId),existing=(state.tokens.tokens||[]).find(item=>item.token===token);
    if(relogin){
      if(server!==relogin.server)throw new Error('请选择原档案对应的服务器');
      await localData.ensure('analysis-data');
      const previous=state.analysisFiles.get(`saves/save-${safeScope(relogin.id)}.json`),objectId=previous?JSON.parse(text(previous)).profile?.objectId:null;
      if(objectId){const config=serverConfig(server),player=await requestJson(`${config.base}/users/me`,{headers:{'X-LC-Id':config.appId,'X-LC-Key':config.appKey,'X-LC-Session':token}});if(player.objectId!==objectId)throw new Error('登录的云端账号与原档案不同，请切换正确的账号或添加新档案');}
    }
    const id=relogin?.id||existing?.id||crypto.randomUUID().replace(/-/g,''),now=Date.now();
    const item=state.profiles.profiles.find(item=>item.id===id),profiles={...state.profiles,selectedProfile:id,profiles:[...state.profiles.profiles.filter(item=>item.id!==id),{...item,id,label:label||item?.label||'Phigros 账号',server,createdAt:item?.createdAt||now,lastUsedAt:now,loggedOut:false}]};
    const tokens={...state.tokens,tokens:[...(state.tokens.tokens||[]).filter(item=>item.id!==id),{id,token}]};
    await ats.call('storage.secret.set',{datasetId:'session-tokens',key:`token:${id}`,value:token});
    await ats.writeDataset('session-tokens',encode(tokens));await ats.writeDataset('profiles',encode(profiles));
    state.tokens=tokens;state.profiles=profiles;state.catalogChosen=false;state.reloginId=null;state.addingAccount=false;
  }
  async function startLogin(server){setLoading(true);try{if(state.loginTimer)clearTimeout(state.loginTimer);state.login=await phigrosLogin.request(server);render();pollLogin();message('请在浏览器中完成 TapTap 登录','');}catch(error){state.login=null;message(error.message,'danger');}finally{setLoading(false);}}
  async function pollLogin(){const session=state.login;if(!session)return;try{const result=await phigrosLogin.poll(session);if(state.login!==session)return;if(result){await saveToken(result.label,state.login.server,result.token);state.login=null;state.loginTimer=null;message('TapTap 登录完成','success');await load();return;}}catch(error){if(state.login!==session)return;state.login=null;state.loginTimer=null;message(error.message,'danger');render();return;}state.loginTimer=setTimeout(pollLogin,state.login.intervalSeconds*1000);}
  async function exportImage(kind){await runAction(async()=>{
    if(!state.save)throw new Error('请先同步或恢复成绩数据');
    await state.pushPromise;if(state.pushStatus!=='ready')throw new Error('推分计算尚未完成，请刷新后重试');
    const records=kind==='b30'?[...state.snapshot.phi,...state.snapshot.best27]:state.snapshot.sorted.slice(0,8);
    const artworkResult=await phigrosArtworks.load(records,ats.request),artworks=artworkResult.artworks;
    try{
      if(artworkResult.failures.some(item=>item.reason==='permission'))throw Error('加载曲绘需要“网络请求”权限。请点击右上角插件设置，在功能权限中允许后重试。');
      const canvas=phigrosImages.render(kind,state.save,state.snapshot,state.pushTargets,artworks,selected()?.label);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('当前 WebView 无法生成 PNG');
      clearPreview();const url=URL.createObjectURL(blob);state.preview={blob,url,kind};byId('image-preview').src=url;byId('image-status').textContent=phigrosArtworks.status(artworkResult);byId('retry-image').hidden=!artworkResult.failures.length;byId('image-content').scrollTop=0;byId('image-dialog').showModal();
    }finally{phigrosArtworks.release(artworks);}
  },kind==='b30'?'b30-image':'profile-image');}
  function clearPreview(){if(state.preview)URL.revokeObjectURL(state.preview.url);state.preview=null;byId('image-preview').removeAttribute('src');}
  function formatMoney(values){const units=['KiB','MiB','GiB','TiB','PiB'],parts=[];for(let index=values.length-1;index>=0;index--)if(Number(values[index])>0)parts.push(`${values[index]} ${units[index]||'?'}`);return parts.join(' · ')||'0 KiB';}
  const backNavigation=createPluginBackNavigation({client:ats,document});
  ui.refresh.onclick=load;
  document.getElementById('filter-close').onclick=()=>{if(!filterDraft||filterValidation(filterDraft))return;pageFilters[filterDraftKey]=cloneFilter(filterDraft);state.listPage=0;document.getElementById('filter-dialog').close();render();};document.getElementById('filter-dialog').addEventListener('close',()=>{if(document.getElementById('filter-dialog').open)return;filterDraft=null;filterDraftKey=null;});
  document.getElementById('accounts-open').onclick=openAccounts;
  document.getElementById('accounts-dialog').addEventListener('cancel',event=>{
    if(state.pendingDelete){event.preventDefault();state.pendingDelete=null;renderAccountsDialog();}
    else if(state.accountEditing||state.addingAccount||state.reloginId||state.login){event.preventDefault();clearTimeout(state.loginTimer);state.login=null;state.loginTimer=null;state.accountEditing=null;state.addingAccount=false;state.reloginId=null;renderAccountsDialog();}
  });
  document.getElementById('accounts-close').onclick=()=>document.getElementById('accounts-dialog').close();
  document.getElementById('history-close').onclick=()=>document.getElementById('history-dialog').close();
  document.getElementById('cloud-close').onclick=()=>document.getElementById('cloud-dialog').close();
    document.getElementById('cloud-dialog').addEventListener('cancel',event=>{if(state.loading)event.preventDefault();else if(cloudUpload?.preview&&!cloudUpload.verified){event.preventDefault();cloudUpload.preview=null;cloudUpload.bytes=null;cloudUpload.historyMode=null;cloudUpload.historyPlan=null;renderCloudSaves();}});
  document.getElementById('cloud-dialog').addEventListener('close',()=>{if(!document.getElementById('cloud-dialog').open)cloudUpload=null;});
  document.getElementById('sync-top').onclick=manualSync;
  ui['token-form'].addEventListener('submit',async event=>{
    if(event.submitter?.value==='cancel'){ui['token-value'].value='';return;}
    event.preventDefault();const token=ui['token-value'].value.trim();
    if(!/^[A-Za-z0-9]{25}$/.test(token)){message('SessionToken 应为 25 位字母或数字','danger');return;}
    await runAction(async()=>{await saveToken(ui['token-label'].value.trim(),ui['token-server'].value,token);ui['token-value'].value='';ui['token-dialog'].close();await load();setLoading(false);openAccounts();});
  });
  ui['token-dialog'].addEventListener('close',()=>{ui['token-value'].value='';});
  byId('rename-form').addEventListener('submit',event=>{
    if(event.submitter?.value==='cancel')return;event.preventDefault();const dialog=byId('rename-dialog'),profile=state.profiles.profiles.find(item=>item.id===dialog.dataset.profileId),label=byId('rename-value').value.trim();if(!profile||!label)return;
    runAction(async()=>{const next={...state.profiles,profiles:state.profiles.profiles.map(item=>item.id===profile.id?{...item,label}:item)};await writeDataset('profiles',encode(next));state.profiles=next;dialog.close();render();});
  });
  byId('close-image').onclick=()=>byId('image-dialog').close();
  byId('retry-image').onclick=()=>exportImage(state.preview?.kind||'b30');
  byId('image-dialog').addEventListener('close',clearPreview);
  function savePreviewImage(){const preview=state.preview;if(!preview)return;return runAction(async()=>{const blobId=`generated.${preview.kind}`;await ats.writeBlob(blobId,new Uint8Array(await preview.blob.arrayBuffer()));try{await ats.call('file.export.save',{blobId,fileName:phigrosStudio.imageFileName(preview.kind),mimeType:'image/png'},600000);message('图片已保存','success');}finally{await ats.call('storage.blob.delete',{id:blobId}).catch(()=>{});}},'image-save');}
  byId('save-image').onclick=savePreviewImage;
  setInterval(()=>{const label=document.querySelector('#accounts-content #login-expiry');if(label&&state.login)label.textContent=`${Math.max(0,Math.ceil((state.login.expiresAt-Date.now())/1000))} 秒后过期`;},1000);
  const applyDomainTheme=()=>{document.documentElement.dataset.theme=getComputedStyle(document.documentElement).colorScheme==='dark'?'dark':'light';};applyDomainTheme();new MutationObserver(applyDomainTheme).observe(document.head,{childList:true,subtree:true,characterData:true});
  function queueWidgetEntry(entry){if(!entry?.id||entry.id===handledWidgetEntry)return;pendingWidgetEntry=entry;const id=entry.configuration?.profileId;if(initializing&&typeof id==='string')entryProfileId=id;if(!initializing&&!state.loading)applyWidgetEntry();}
  async function applyWidgetEntry(force=false){const entry=pendingWidgetEntry;if(!entry||entry.id===handledWidgetEntry&&!force)return;handledWidgetEntry=entry.id;
    const rename=document.getElementById('rename-dialog'),token=document.getElementById('token-dialog'),profile=state.profiles.profiles.find(item=>item.id===rename.dataset.profileId);
    if(!force&&(rename.open&&document.getElementById('rename-value').value.trim()!==profile?.label||token.open&&document.getElementById('token-value').value.trim()||historyEditor.current()?.dirty)){document.getElementById('widget-entry-confirm').showModal();backNavigation.sync();return;}
    pendingWidgetEntry=null;for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();clearTimeout(state.loginTimer);state.login=null;state.accountEditing=null;state.addingAccount=false;state.reloginId=null;const id=entry.configuration?.profileId;if(id&&!state.profiles.profiles.some(profile=>profile.id===id)){entryProfileId=null;message('这张小部件绑定的档案已不存在，请重新配置。','danger');return;}if(id&&state.profiles.selectedProfile!==id){entryProfileId=id;await load();if(state.profiles.selectedProfile!==id)return;}const days=Number(entry.configuration?.days);if([0,7,30,90].includes(days))state.trendDays=days;pager.goTo('总览');render();}
  document.getElementById('widget-entry-cancel').onclick=()=>{pendingWidgetEntry=null;document.getElementById('widget-entry-confirm').close();};document.getElementById('widget-entry-open').onclick=()=>applyWidgetEntry(true);
  ats.onEvent('app.visibilityChanged',payload=>{if(payload.visible&&payload.widgetEntry)queueWidgetEntry(payload.widgetEntry);});
  (async()=>{try{const ready=await ats.ready;queueWidgetEntry(ready?.widgetEntry);await load();await applyWidgetEntry();}catch(error){message(error.message||'工具初始化失败','danger');setLoading(false);}})();
})();
