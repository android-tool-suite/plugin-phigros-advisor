(() => {
  const pages = ['总览','成绩','时间线','定数表'];
  const trendViews = new Map();
  const state = {page:'总览',scoresPage:'RKS 列表',trendDays:30,profiles:{formatVersion:1,profiles:[],selectedProfile:null,widget:{}},tokens:{formatVersion:1,tokens:[]},catalog:[],analysisFiles:new Map(),save:null,snapshot:null,pushTargets:{},timeline:[],pushStatus:'loading',pushPromise:null,query:'',levels:new Set(['IN','AT']),login:null,loginTimer:null,loading:false,pendingDelete:null,listPage:0,preview:null};
  Object.assign(state,{catalogStore:phigrosCatalogs.create(),catalogChosen:false,catalogCode:null,catalogBefore:null,catalogCompare:false,catalogOverview:false,catalogOrder:'newest',catalogAdjustedOnly:false,catalogChange:'changed',historyMode:'push',historyPage:0,recheckReport:''});
  const pageFilters={scores:{query:'',levels:new Set(['IN','AT'])},catalog:{query:'',levels:new Set(['IN','AT'])},diff:{query:'',levels:new Set(['EZ','HD','IN','AT'])}};
  const currentFilters=()=>pageFilters[state.page==='定数表'?(state.catalogCompare?'diff':'catalog'):'scores'];
  Object.defineProperties(state,{
    query:{get:()=>currentFilters().query,set:value=>{currentFilters().query=value;}},
    levels:{get:()=>currentFilters().levels,set:value=>{currentFilters().levels=value;}}
  });
  const ui = Object.fromEntries(['subtitle','tabs','progress','message','content','refresh','token-dialog','token-form','token-label','token-server','token-value'].map(id=>[id,document.getElementById(id)]));
  const byId=id=>{const local=ui.content.querySelector(`[id="${id}"]`);if(local)return local;const global=document.getElementById(id);return global&&!global.closest('.tab-page')?global:null;};
  const all=selector=>ui.content.querySelectorAll(selector);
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
    document.querySelectorAll('button').forEach(button=>{
      const readOnly=button.closest('#tabs,.snackbar')||button.matches('.level-filter,.scores-tab,.trend-range,.trend-hit,.go-tokens')||['accounts-open','accounts-close','cancel-login','close-image','cancel-delete-token'].includes(button.id);
      if(readOnly)return;
      if(value){if(!button.hasAttribute('data-busy-disabled'))button.dataset.busyDisabled=String(button.disabled);button.disabled=true;}
      else if(button.hasAttribute('data-busy-disabled')){button.disabled=button.dataset.busyDisabled==='true';delete button.dataset.busyDisabled;}
    });
    for(const id of ['profile-image','b30-image']){const button=byId(id);if(button)button.disabled=value||!state.snapshot;}
    const sync=byId('sync');if(sync)sync.disabled=value||!selected();
    if(!value&&pendingPage){pendingPage=false;queueMicrotask(loadPage);}
  }
  const message=createFeedback(ui.message);
  let localData, initializing = true, pageLoad, pendingPage = false;
  function createLocalData(){return phigrosInitialLoad.createLoader(async(id,limit)=>{try{return await ats.readDataset(id,limit);}catch(error){if(id!=='catalog-versions')throw error;state.catalogWarning='版本定数缓存读取失败，已使用内置定数；可更新定数修复。';return null;}},async(id,bytes)=>{
    if(id==='profiles')state.profiles=bytes?JSON.parse(text(bytes)):{formatVersion:1,profiles:[],selectedProfile:null,widget:{}};
    else if(id==='song-catalog'){state.catalog=bytes?parseCatalog(text(bytes)):[];selectCatalog();}
    else if(id==='catalog-versions'){try{const cache=bytes?JSON.parse(text(bytes)):null;if(cache&&(cache.formatVersion!==1||!Array.isArray(cache.snapshots)))throw Error('缓存格式无效');state.catalogStore=phigrosCatalogs.create(cache?.snapshots||[]);}catch(error){state.catalogStore=phigrosCatalogs.create();state.catalogWarning='版本定数缓存损坏，已使用内置定数；可更新定数修复。';}selectCatalog();}
    else if(id==='analysis-data'){
      state.analysisFiles=new Map();state.save=null;state.snapshot=null;state.pushTargets={};state.pushStatus='loading';state.timeline=[];
      if(bytes)await loadAnalysis(bytes);
    }else if(id==='session-tokens'){
      state.tokens=bytes?JSON.parse(text(bytes)):{formatVersion:1,tokens:[]};
      for(const item of state.tokens.tokens||[])if(item.id&&item.token)await ats.call('storage.secret.set',{datasetId:'session-tokens',key:`token:${item.id}`,value:item.token});
    }
  });}
  async function load(){initializing=true;setLoading(true);message('');try{
    localData=createLocalData();state.catalogWarning='';state.save=null;state.snapshot=null;state.timeline=[];state.catalog=[];state.pushTargets={};
    await Promise.all([localData.ensure('profiles'),localData.ensure('catalog-versions'),pager.initialize({deferContent:true})]);
    let page;do{page=state.page;await localData.page(page);}while(page!==state.page);
    render();
  }catch(error){initializing=false;setLoading(false);message(error.message||'读取本地数据失败','danger');render();}finally{initializing=false;setLoading(false);document.body?.classList.remove('initializing');document.body?.removeAttribute('aria-busy');}}
  async function loadPage(){if(initializing||!localData||localData.has(state.page==='定数表'?'catalog-versions':'analysis-data'))return;if(state.loading){pendingPage=true;return;}if(pageLoad)return pageLoad;pageLoad=runAction(async()=>{try{let page;do{page=state.page;await localData.page(page);}while(page!==state.page);}finally{render();}}).finally(()=>{pageLoad=null;});return pageLoad;}
  function parseCatalog(raw){return phigrosPresentation.catalog(raw);}
  function selectCatalog(){
    const codes=[...state.catalogStore.versions.keys()].sort((a,b)=>b-a);
    if(!state.catalogStore.versions.has(state.catalogCode))state.catalogCode=state.catalogStore.versions.has(state.save?.profile.gameVersion)?state.save.profile.gameVersion:codes[0];
    if(!state.catalogStore.versions.has(state.catalogBefore))state.catalogBefore=phigrosCatalogs.previousDistinct(state.catalogStore,state.catalogCode)??state.catalogCode;
    state.catalog=state.catalogStore.versions.get(state.catalogCode)?.songs||[];
  }
  function adoptSave(save){const value=phigrosHistory.evaluate(save,state.catalogStore);state.save={...save,records:value.records,analysis:value.analysis};if(!state.catalogChosen)state.catalogCode=save.profile.gameVersion;state.snapshot=value.snapshot;state.pushTargets={};state.pushStatus=value.snapshot?'loading':'unavailable';selectCatalog();}
  async function loadAnalysis(bytes){
    const files=await phigrosZip.read(bytes);state.analysisFiles=files;
    if(files.has('catalog-snapshots.json'))for(const c of JSON.parse(text(files.get('catalog-snapshots.json')))){phigrosCatalogs.validate(c);state.catalogStore.snapshots.set(phigrosCatalogs.key(c),c);if(!state.catalogStore.versions.has(c.code))state.catalogStore.versions.set(c.code,c);}
    const scope=safeScope(state.profiles.selectedProfile);if(!scope)return;
    const save=files.get(`saves/save-${scope}.json`),timeline=files.get(`timeline-${scope}.json`);
    if(save)adoptSave(JSON.parse(text(save)));if(timeline)state.timeline=JSON.parse(text(timeline));if(state.snapshot)startPushTargets();
  }
  function pinCatalogs(files,store){
    const keys=new Set();const scan=value=>{if(!value||typeof value!=='object')return;if(typeof value.catalogKey==='string')keys.add(value.catalogKey);for(const child of Object.values(value))if(child&&typeof child==='object')scan(child);};
    for(const [name,bytes] of files)if(name.endsWith('.json')&&name!=='catalog-snapshots.json')scan(JSON.parse(text(bytes)));
    const pinned=files.has('catalog-snapshots.json')?JSON.parse(text(files.get('catalog-snapshots.json'))).filter(c=>keys.has(phigrosCatalogs.key(c))):[];
    const all=new Map(pinned.map(c=>[phigrosCatalogs.key(c),c]));for(const key of keys){const c=store.snapshots.get(key);if(c&&!all.has(key))all.set(key,c);}
    files.set('catalog-snapshots.json',encode([...all.values()]));
  }
  async function writeAnalysis(files){const bytes=phigrosZip.write(files);if(bytes.length>64*1024*1024)throw Error('分析数据超过当前 64 MiB 读取上限，已保留原数据，请先导出备份');await writeDataset('analysis-data',bytes);}

  const safeScope=value=>String(value||'').replace(/[^A-Za-z0-9._-]/g,'_').slice(0,80);
  const serverConfig=server=>server==='GLOBAL'?{appId:'kviehleldgxsagpozb',appKey:'tG9CTm0LDD736k9HMM9lBZrbeBGRmUkjSfNLDNib',base:'https://kviehlel.cloud.ap-sg.tapapis.com/1.1'}:{appId:'rAK3FfdieFob2Nn8Am',appKey:'Qr9AEqtuoSVS3zeD6iVbM4ZC0AtkJcQ89tywVyi0',base:'https://rak3ffdi.cloud.tds1.tapapis.cn/1.1'};
  async function requestJson(url,options){const response=await ats.request(url,options);let value={};try{value=response.text?JSON.parse(response.text):{};}catch(_){throw new Error(`服务器返回了无法识别的数据（HTTP ${response.status}）`);}if(response.status<200||response.status>=300)throw new Error(value.error||value.message||`HTTP ${response.status}`);return value;}
  function historyEvent(previous,next,snapshot){return phigrosPresentation.historyEvent(previous,next,snapshot);}
  function pushLabel(id,accuracy){if(state.pushStatus==='unavailable')return '待补齐定数';const target=state.pushTargets[id];if(target)return target.targetAccuracy!=null?Number(target.targetAccuracy).toFixed(4)+'%':accuracy>=100?'已达 Phi':'无法推分';return state.pushStatus==='error'?'计算失败':'计算中…';}
  function updatePushLabels(){document.querySelectorAll('[data-push-identity]').forEach(node=>{node.textContent=pushLabel(node.dataset.pushIdentity,Number(node.dataset.accuracy));});}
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
  async function commitCloudSave(next,profileId){
    const scope=safeScope(profileId),files=new Map(state.analysisFiles),previousBytes=files.get(`saves/save-${scope}.json`),timelineBytes=files.get(`timeline-${scope}.json`),previous=previousBytes?JSON.parse(text(previousBytes)):null,oldTimeline=timelineBytes?JSON.parse(text(timelineBytes)):[];
    const decision=await phigrosSyncGuard.check(previous,next);
    const evaluated=phigrosHistory.evaluate(next,state.catalogStore);
    const cache=evaluated.snapshot?await phigrosPushTargets.prepare(evaluated.records,profileId):null;
    next={...next,formatVersion:3,records:evaluated.records,analysis:evaluated.analysis,pushTargetCache:cache};
    const event=phigrosHistory.event(previous,next,state.catalogStore);
    if(previous&&!oldTimeline.some(e=>e.schemaVersion===2))event.baseline={profile:phigrosHistory.source(previous),records:previous.records.map(phigrosHistory.raw)};
    const timeline=decision==='duplicate'?oldTimeline:phigrosHistory.append(oldTimeline,event);
    files.set(`saves/save-${scope}.json`,encode(next));files.set(`last-records-${scope}.json`,encode(next.records));files.set(`timeline-${scope}.json`,encode(timeline));pinCatalogs(files,state.catalogStore);
    await writeAnalysis(files);state.analysisFiles=files;
    if(profileId===state.profiles.selectedProfile){
      adoptSave(next);state.timeline=timeline;state.pushTargets=cache?.targets||{};state.pushStatus=cache?'ready':'unavailable';state.pushPromise=Promise.resolve(cache);
      const profiles={...state.profiles,widget:{rks:next.profile.officialRks,count:next.records.length,player:next.profile.playerId,verification:next.analysis.status}};
      await writeDataset('profiles',encode(profiles));state.profiles=profiles;
    }
    return evaluated.snapshot;
  }
  async function parseCloud(bytes,player,saveInfo){
    const code=phigrosSaveParser.parseSummary(saveInfo?.summary).gameVersion;
    if(code&&!state.catalogStore.versions.has(code)){
      try{const snapshots=await phigrosCatalogs.update(ats.request,[...state.catalogStore.versions.values()]);await writeDataset('catalog-versions',encode({formatVersion:1,snapshots}));state.catalogStore=phigrosCatalogs.create(snapshots);}
      catch(error){message(error.message+'；本次仍会保存成绩','danger');}
    }
    return phigrosSaveParser.parse(bytes,player,saveInfo,state.catalogStore.versions.get(code)?.songs||[]);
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
    const profile=selected();ui.subtitle.textContent=!localData?.has('profiles')?'':profile?`${profile.label} · ${profile.server==='GLOBAL'?'国际服':'国服'} · 数据保存在本机`:'尚未添加账号';
    renderTabs();pager.refresh();if(document.getElementById('accounts-dialog').open)renderAccountsDialog();
  }
  function renderAccountsDialog(){const previousPage=state.page,previousRoot=ui.content;state.page='账号管理';ui.content=document.getElementById('accounts-content');try{renderBody();}finally{state.page=previousPage;ui.content=previousRoot;}}
  function openAccounts(){renderAccountsDialog();const dialog=document.getElementById('accounts-dialog');if(!dialog.open)dialog.showModal();}
  function scoresTabs(){return `<nav class="scores-tabs" aria-label="成绩视图">${['RKS 列表','B30'].map(page=>`<button type="button" class="secondary scores-tab" data-page="${page}" aria-pressed="${state.scoresPage===page}">${page}</button>`).join('')}</nav>`;}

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
      ui.content.innerHTML=state.save?`<article class="card hero player-summary"><h2>${escapeHtml(data.playerId||profile?.label||'当前账号')}</h2>${data.selfIntro?`<p class="self-intro">${escapeHtml(data.selfIntro)}</p>`:''}<div class="row"><div><small>存档 RKS</small><strong class="rks-value">${phigrosHistoryViews.number(data.officialRks)}</strong></div><div class="player-meta"><strong>课题模式 ${Math.floor((data.challengeModeRank||0)/100)} / ${(data.challengeModeRank||0)%100}</strong><p>${formatMoney(data.money||[])}</p></div></div><small>存档时间 ${escapeHtml(phigrosHistory.date(data.saveUpdatedAt))} · ${profile?.server==='GLOBAL'?'国际服':'国服'}</small><div class="actions primary-actions"><button id="sync">同步云存档</button><button id="profile-image" class="text-button">个人信息图</button></div></article>${phigrosHistoryViews.notice(state.save)}${state.recheckReport?`<p role="status">${escapeHtml(state.recheckReport)}</p>`:''}<section class="card" id="rks-trend"></section><section class="card"><h3>难度统计</h3><table class="difficulty-table" aria-label="各难度 Clear、FC、AP 数量"><thead><tr><th scope="col">难度</th>${['EZ','HD','IN','AT'].map(level=>`<th scope="col" data-level="${level}">${level}</th>`).join('')}</tr></thead><tbody>${[['Clear',data.cleared],['FC',data.fullCombo],['AP',data.phi]].map(([label,values])=>`<tr><th scope="row">${label}</th>${[0,1,2,3].map(index=>`<td>${Number(values?.[index])||0}</td>`).join('')}</tr>`).join('')}</tbody></table><small>有效成绩 ${state.save.records.filter(record=>record.score>0).length} 条 · 有定数 ${state.save.records.filter(record=>record.constant>0).length} 条</small></section>`:`<div class="empty"><h2>${profile?'还没有本地成绩':'开始使用'}</h2><p>${profile?'同步云存档后查看成绩与推分历史。':'添加账号后即可同步。成绩与历史保存在本机。'}</p>${profile?'<button id="sync">同步云存档</button>':'<button class="go-tokens">添加账号</button>'}</div>`;
    }else if(page==='账号管理'){
      ui.content.innerHTML=`<p class="supporting">凭据加密保存在本机，页面不回显。</p>${state.pendingDelete?'<div class="notice danger"><h3>确认删除这个账号？</h3><p>登录令牌会被删除，已缓存的成绩与时间线会保留。</p><div class="actions"><button id="confirm-delete-token">确认删除</button><button id="cancel-delete-token" class="secondary">取消</button></div></div>':''}${!state.login?'<section class="card"><label>服务器<select id="login-server"><option value="CN">国服</option><option value="GLOBAL">国际服</option></select></label><button class="tap-login">使用 TapTap 登录</button><details><summary>手动添加 SessionToken</summary><p class="supporting">保存后不回显明文。</p><button id="add-token" class="secondary">手动添加</button></details></section>':''}${state.login?`<article class="card login-card"><div id="login-qr" aria-label="TapTap 登录二维码"></div><div><h3>等待 TapTap 确认</h3><p id="login-expiry"></p><div class="actions"><button id="open-login">在浏览器打开登录页</button><button id="cancel-login" class="secondary">取消登录</button></div></div></article>`:''}<div class="list">${state.profiles.profiles.map(item=>`<article class="card row"><div><h3>${escapeHtml(item.label)}</h3><p>${item.server==='GLOBAL'?'国际服':'国服'} · ${item.id===state.profiles.selectedProfile?'当前使用':'未选择'}</p></div><div class="actions"><button class="secondary select-token" data-id="${escapeHtml(item.id)}" ${item.id===state.profiles.selectedProfile?'disabled':''}>选择</button><button class="secondary rename-token" data-id="${escapeHtml(item.id)}">改备注</button><button class="secondary delete-token" data-id="${escapeHtml(item.id)}">删除</button></div></article>`).join('')||'<div class="empty">还没有账号。</div>'}</div>`;
    }else if(page==='定数表'||page==='RKS 列表'){
      if(page==='定数表'&&state.catalogOverview){ui.content.innerHTML=phigrosHistoryViews.catalogControls(state.catalogStore,state.catalogCode,state.catalogBefore,state.catalogCompare,state.catalogChange,state.save?.profile.gameVersion,true)+`<div id="catalog-overview" class="list">${phigrosHistoryViews.catalogOverview(state.catalogStore,state.catalogOrder,state.catalogAdjustedOnly)}</div>`;}else {
      ui.content.innerHTML=page==='定数表'?`${phigrosHistoryViews.catalogControls(state.catalogStore,state.catalogCode,state.catalogBefore,state.catalogCompare,state.catalogChange,state.save?.profile.gameVersion)}<section class="catalog-filters"><div class="catalog-search"><input id="record-search" type="search" value="${escapeHtml(state.query)}" aria-label="搜索曲名或曲目 ID" placeholder="搜索曲名或 ID" autocomplete="off"><button id="update-catalog" class="secondary">更新</button></div><div class="catalog-filter-bar">${filterControls(false)}<p id="result-count" class="supporting"></p></div></section><div id="results" class="list"></div><div id="result-pager" class="pager"></div>`:`${scoresTabs()}<div class="catalog-search">${filterControls(true)}</div>${filterControls(false)}<p id="result-count" class="supporting"></p><div id="results" class="list"></div><div id="result-pager" class="pager"></div>`;
      }
    }else if(page==='B30'){
      ui.content.innerHTML=`${scoresTabs()}<div class="section-header"><div><h2>${state.snapshot?state.snapshot.rule.phiLabel+' + '+state.snapshot.rule.bestLabel:'榜单暂不可用'}</h2><p>${state.snapshot?`综合 RKS ${state.snapshot.overall.toFixed(4)}`:'尚无缓存'}</p></div><button id="b30-image">生成 B30 图</button></div>${[[state.snapshot?.rule.phiLabel||'满分位',state.snapshot?.phi||[]],[state.snapshot?.rule.bestLabel||'Best',state.snapshot?.best27||[]]].map(([title,records])=>`<h3>${title}</h3><div class="list">${records.map((record,index)=>recordCard(record,String(index+1).padStart(2,'0'))).join('')||'<div class="empty">暂无成绩</div>'}</div>`).join('')}`;
    }else if(page==='时间线'){
      const result=phigrosHistoryViews.timeline(state.timeline,{mode:state.historyMode,page:state.historyPage});state.historyPage=result.page;ui.content._historyEvents=result.events;ui.content.innerHTML=result.html+(state.recheckReport?`<p role="status">${escapeHtml(state.recheckReport)}</p>`:'');
    }

    if(state.catalogWarning)ui.content.insertAdjacentHTML('afterbegin',`<p role="alert">${escapeHtml(state.catalogWarning)}</p>`);
    bind();bindExtras();applyFilters();if(page==='总览'&&state.save)trendViews.set(ui.content,phigrosTrend.mount(byId('rks-trend'),{events:state.timeline,days:state.trendDays,onRangeChange:value=>{state.trendDays=value;}}));setLoading(state.loading);
  }
  function changeCard(item){const score=value=>value==null?'—':Number(value).toLocaleString(),acc=value=>value==null?'—':Number(value).toFixed(4)+'%';return `<div class="timeline-item"><h3>${escapeHtml(item.title||item.id)} · ${escapeHtml(item.level)}</h3><p class="change-tag">${escapeHtml(item.tag||'成绩提升')}</p><p>${score(item.oldScore)} → ${score(item.newScore)}</p><p>${acc(item.oldAccuracy)} → ${acc(item.newAccuracy)}</p></div>`;}
  function filterControls(search){return search?`<label class="record-search-label">搜索曲名或曲目 ID<input id="record-search" type="search" value="${escapeHtml(state.query)}" autocomplete="off"></label>`:`<div class="level-filters" aria-label="选择显示的难度">${['EZ','HD','IN','AT'].map(level=>`<button type="button" class="secondary level-filter${state.levels.has(level)?' active':''}" data-level="${level}" aria-pressed="${state.levels.has(level)}">${level}</button>`).join('')}</div>`;}
  function recordCard(record,rank=''){const identity=phigrosRks.identity(record),push=pushLabel(identity,record.accuracy);return `<article class="card record"><div class="record-heading"><strong class="rank">${escapeHtml(rank)}</strong><h3>${escapeHtml(record.title||record.id)}</h3><strong class="rating" data-rating="${phigrosPresentation.grade(record)}">${phigrosPresentation.grade(record)}</strong></div><div class="record-values"><div><small>难度</small><strong data-level="${escapeHtml(record.level)}">${escapeHtml(record.level)}</strong></div><div><small>定数</small><strong>${phigrosHistoryViews.number(record.constant,1)}</strong></div><div><small>分数</small><strong>${String(record.score||0).padStart(7,'0')}</strong></div><div><small>准确率</small><strong>${Number(record.accuracy||0).toFixed(4)}%</strong></div></div><div class="record-footer"><div class="push-value"><small>推分 ACC</small><strong data-push-identity="${escapeHtml(identity)}" data-accuracy="${Number(record.accuracy)}">${push}</strong></div><div class="chart-rks"><small>单曲 RKS</small><strong>${phigrosHistoryViews.number(record.rks)}</strong></div></div></article>`;}
  function bind(){byId('add-token')?.addEventListener('click',()=>ui['token-dialog'].showModal());all('.tap-login').forEach(button=>button.onclick=()=>startLogin(document.querySelector('#accounts-content #login-server')?.value||'CN'));byId('open-login')?.addEventListener('click',()=>ats.call('app.openExternal',{url:state.login.loginUrl}).catch(error=>message(error.message,'danger')));renderLoginQr();all('.select-token').forEach(button=>button.onclick=()=>runAction(async()=>{state.profiles.selectedProfile=button.dataset.id;state.catalogChosen=false;await writeDataset('profiles',encode(state.profiles));state.listPage=0;await load();}));all('.delete-token').forEach(button=>button.onclick=()=>{state.pendingDelete=button.dataset.id;render();});byId('confirm-delete-token')?.addEventListener('click',()=>runAction(()=>deleteToken(state.pendingDelete)));byId('cancel-delete-token')?.addEventListener('click',()=>{state.pendingDelete=null;render();});byId('sync')?.addEventListener('click',async()=>{setLoading(true);try{await syncNow();message('云存档同步完成','success');}catch(error){message(error.message,'danger');}finally{setLoading(false);}});byId('profile-image')?.addEventListener('click',()=>exportImage('profile'));byId('b30-image')?.addEventListener('click',()=>exportImage('b30'));byId('record-search')?.addEventListener('input',event=>{state.query=event.target.value;state.listPage=0;applyFilters();});all('.level-filter').forEach(button=>button.onclick=()=>{const level=button.dataset.level;state.levels.has(level)?state.levels.delete(level):state.levels.add(level);button.classList.toggle('active',state.levels.has(level));button.setAttribute('aria-pressed',String(state.levels.has(level)));state.listPage=0;applyFilters();});}
  async function runAction(action){setLoading(true);try{await action();}catch(error){message(error.message||'操作失败','danger');if(byId('image-dialog')?.open)byId('image-status').textContent=error.message||'操作失败，请重试';}finally{setLoading(false);}}
  async function recheckHistory(store=state.catalogStore){
    const files=new Map(state.analysisFiles),totals={checked:0,resolved:0,changed:0,pending:0,mismatched:0,legacy:0};
    for(const [name,bytes] of files){
      if(name.startsWith('timeline-')&&name.endsWith('.json')){let events=JSON.parse(text(bytes));if(events.length&&events.every(e=>e.schemaVersion!==2)){const scope=name.slice(9,-5),saved=files.get(`saves/save-${scope}.json`);events=phigrosHistory.convertLegacy(events,store,saved?JSON.parse(text(saved)):null);}const result=phigrosHistory.recheck(events,store);files.set(name,encode(result.events));for(const key of Object.keys(totals))totals[key]+=result.report[key];}
      if(name.startsWith('saves/')&&name.endsWith('.json')){const saved=phigrosHistory.cleanSave(JSON.parse(text(bytes))),value=phigrosHistory.evaluate(saved,store);files.set(name,encode({...saved,formatVersion:3,records:value.records,analysis:value.analysis,pushTargetCache:null}));}
    }
    pinCatalogs(files,store);await writeAnalysis(files);state.catalogStore=store;await loadAnalysis(phigrosZip.write(files));
    if(state.save){const profiles={...state.profiles,widget:{rks:state.save.profile.officialRks,count:state.save.records.length,player:state.save.profile.playerId,verification:state.save.analysis.status}};await writeDataset('profiles',encode(profiles));state.profiles=profiles;}
    state.recheckReport=totals.pending||totals.mismatched?`缺少定数 ${totals.pending} 个；校验不一致 ${totals.mismatched} 个。`:'';
    render();message(state.recheckReport||'重新核对完成',totals.pending||totals.mismatched?'danger':'success');return totals;
  }
  async function updateCatalog(){await runAction(async()=>{
    await localData.ensure('analysis-data');const snapshots=await phigrosCatalogs.update(ats.request,[...state.catalogStore.versions.values()]),store=phigrosCatalogs.create(snapshots);
    for(const [key,value] of state.catalogStore.snapshots)if(!store.snapshots.has(key))store.snapshots.set(key,value);
    await writeDataset('catalog-versions',encode({formatVersion:1,snapshots}));state.catalogWarning='';await recheckHistory(store);selectCatalog();state.listPage=0;render();
  });}

  function bindExtras(){
    const historyEvents=ui.content._historyEvents||[],historyMode=state.historyMode;
    all('.history-event').forEach(details=>details.addEventListener('toggle',()=>{if(!details.open)return;const target=details.querySelector('.history-details');if(target.dataset.loaded)return;target.innerHTML=phigrosHistoryViews.detail(historyEvents[Number(details.dataset.eventIndex)],historyMode);target.dataset.loaded='true';}));

    byId('overview-b30-image')?.addEventListener('click',()=>exportImage('b30'));all('.go-tokens').forEach(button=>button.addEventListener('click',openAccounts));all('.scores-tab').forEach(button=>button.onclick=()=>{state.scoresPage=button.dataset.page;render();});
    byId('update-catalog')?.addEventListener('click',updateCatalog);
    all('.history-mode').forEach(button=>button.onclick=()=>{state.historyMode=button.dataset.mode;state.historyPage=0;render();});
    byId('history-prev')?.addEventListener('click',()=>{state.historyPage--;render();});byId('history-next')?.addEventListener('click',()=>{state.historyPage++;render();});
    byId('recheck-history')?.addEventListener('click',()=>runAction(()=>recheckHistory()));
    const catalogRender=()=>{selectCatalog();state.listPage=0;render();};
    byId('catalog-version')?.addEventListener('change',e=>{state.catalogCode=Number(e.target.value);state.catalogChosen=true;catalogRender();});
    byId('catalog-before')?.addEventListener('change',e=>{state.catalogBefore=Number(e.target.value);catalogRender();});
    const diffReset=()=>{pageFilters.diff={query:'',levels:new Set(['EZ','HD','IN','AT'])};state.catalogChange='changed';};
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
  }
  async function deleteToken(id){if(!id)return;await localData.ensure('session-tokens');state.profiles.profiles=state.profiles.profiles.filter(item=>item.id!==id);state.tokens.tokens=(state.tokens.tokens||[]).filter(item=>item.id!==id);state.pendingDelete=null;if(state.profiles.selectedProfile===id)state.profiles.selectedProfile=state.profiles.profiles[0]?.id||null;await ats.call('storage.secret.delete',{datasetId:'session-tokens',key:`token:${id}`});await Promise.all([writeDataset('profiles',encode(state.profiles)),writeDataset('session-tokens',encode(state.tokens))]);await load();}
  function applyFilters(){
    const target=byId('results');if(!target)return;
    const catalog=state.page==='定数表',query=state.query.trim().toLowerCase();
    const records=catalog?(state.catalogCompare?phigrosCatalogs.diff(state.catalogStore.versions.get(state.catalogBefore),state.catalogStore.versions.get(state.catalogCode)).filter(r=>state.levels.has(r.level)&&(!query||`${r.id} ${r.title}`.toLowerCase().includes(query))&&(state.catalogChange==='all'||state.catalogChange==='changed'&&r.change!=='same'||r.change===state.catalogChange)):phigrosPresentation.charts(state.catalog,state.levels,query)):(state.snapshot?.sorted||state.save?.records||[]).filter(record=>state.levels.has(record.level)&&(!query||`${record.id} ${record.title}`.toLowerCase().includes(query)));
    const pages=Math.max(1,Math.ceil(records.length/40));state.listPage=Math.min(state.listPage,pages-1);
    byId('result-count').textContent=`${records.length} ${catalog?'张谱面':'条成绩'}`;
    const counts=new Map();if(catalog)records.forEach(record=>{const major=Math.floor(record.constant);counts.set(major,(counts.get(major)||0)+1);});
    let group=null;
    target.innerHTML=records.slice(state.listPage*40,(state.listPage+1)*40).map(record=>{
      if(!catalog){const rank=(state.snapshot?.sorted||state.save?.records||[]).findIndex(item=>phigrosRks.identity(item)===phigrosRks.identity(record))+1;return recordCard(record,String(rank).padStart(2,'0'));}
      if(state.catalogCompare)return `<article class="catalog-row"><strong>${phigrosHistoryViews.number(record.before,1)} → ${phigrosHistoryViews.number(record.after,1)}</strong><div><strong>${escapeHtml(record.title)}</strong><p>${{up:'上调',down:'下调',added:'新增',removed:'移除',same:'未变化'}[record.change]}${record.before!==null&&record.after!==null?' '+(record.delta>=0?'+':'')+record.delta.toFixed(1):''}</p></div><strong data-level="${record.level}">${record.level}</strong></article>`;
      const major=Math.floor(record.constant),heading=major!==group?`<h3 class="catalog-group-heading">${major} · ${counts.get(major)} 张谱面</h3>`:'';group=major;
      return `${heading}<article class="catalog-row"><strong class="catalog-constant" data-level="${record.level}">${record.constant.toFixed(1)}</strong><div class="catalog-song"><strong>${escapeHtml(record.title)}</strong><small>${escapeHtml(record.composer||record.id)}</small></div><strong data-level="${record.level}">${record.level}</strong></article>`;
    }).join('')||'<div class="empty">没有符合条件的谱面或成绩。</div>';
    const pagination=byId('result-pager');pagination.hidden=pages<=1;
    pagination.innerHTML=`<button id="previous-results" class="secondary" ${state.listPage?'':'disabled'}>上一页</button><span>${state.listPage+1} / ${pages}</span><button id="next-results" class="secondary" ${state.listPage+1<pages?'':'disabled'}>下一页</button>`;
    byId('previous-results').onclick=()=>{state.listPage--;applyFilters();};byId('next-results').onclick=()=>{state.listPage++;applyFilters();};
  }
  function renderLoginQr(){const target=byId('login-qr');if(!target||!state.login||typeof qrcode!=='function')return;try{const code=qrcode(0,'M');code.addData(state.login.loginUrl);code.make();target.innerHTML=code.createSvgTag({cellSize:5,margin:2,scalable:true});}catch(error){target.textContent='二维码生成失败，可使用右侧按钮继续登录';}}
  async function saveToken(label,server,token){await localData.ensure('session-tokens');const existing=(state.tokens.tokens||[]).find(item=>item.token===token);const id=existing?.id||crypto.randomUUID().replace(/-/g,''),now=Date.now();if(!state.profiles.profiles.some(item=>item.id===id))state.profiles.profiles.push({id,label,server,createdAt:now,lastUsedAt:now});state.profiles.selectedProfile=id;state.tokens.tokens=(state.tokens.tokens||[]).filter(item=>item.id!==id);state.tokens.tokens.push({id,token});await ats.call('storage.secret.set',{datasetId:'session-tokens',key:`token:${id}`,value:token});await Promise.all([writeDataset('profiles',encode(state.profiles)),writeDataset('session-tokens',encode(state.tokens))]);}
  async function startLogin(server){setLoading(true);try{if(state.loginTimer)clearTimeout(state.loginTimer);state.login=await phigrosLogin.request(server);render();pollLogin();message('请在浏览器中完成 TapTap 登录','');}catch(error){state.login=null;message(error.message,'danger');}finally{setLoading(false);}}
  async function pollLogin(){const session=state.login;if(!session)return;try{const result=await phigrosLogin.poll(session);if(state.login!==session)return;if(result){await saveToken(result.label,state.login.server,result.token);state.login=null;state.loginTimer=null;message('TapTap 登录完成','success');await load();return;}}catch(error){if(state.login!==session)return;state.login=null;state.loginTimer=null;message(error.message,'danger');render();return;}state.loginTimer=setTimeout(pollLogin,state.login.intervalSeconds*1000);}
  async function exportImage(kind){await runAction(async()=>{
    if(!state.save||!state.snapshot)throw new Error('请先同步或恢复成绩数据');
    await state.pushPromise;if(state.pushStatus!=='ready')throw new Error('推分计算尚未完成，请刷新后重试');
    const records=kind==='b30'?[...state.snapshot.phi,...state.snapshot.best27]:state.snapshot.sorted.slice(0,8);
    const artworks=await loadArtworks(records);
    try{
      const canvas=phigrosImages.render(kind,state.save,state.snapshot,state.pushTargets,artworks,selected()?.label);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('当前 WebView 无法生成 PNG');
      clearPreview();const url=URL.createObjectURL(blob);state.preview={blob,url,kind};byId('image-preview').src=url;byId('image-status').textContent=artworks.every(Boolean)?'确认预览后选择保存位置。':'部分曲绘未能加载，已保留对应成绩文字；可检查网络授权后重新生成。';byId('image-dialog').showModal();
    }finally{artworks.forEach(item=>{if(item)URL.revokeObjectURL(item.url);});}
  });}
  function clearPreview(){if(state.preview)URL.revokeObjectURL(state.preview.url);state.preview=null;byId('image-preview').removeAttribute('src');}
  async function loadArtworks(records){
    const results=new Array(records.length),cache=new Map();let cursor=0;
    await Promise.all(Array.from({length:Math.min(4,records.length)},async()=>{while(cursor<records.length){const index=cursor++,record=records[index],key=record.illustrationUrl||record.id;if(!cache.has(key))cache.set(key,loadArtwork(record));results[index]=await cache.get(key);}}));
    return results;
  }
  async function loadArtwork(record){if(!record.illustrationUrl)return null;try{const response=await ats.request(record.illustrationUrl,{deadlineMs:30000});if(response.status<200||response.status>=300||!response.bytes.length)return null;const url=URL.createObjectURL(new Blob([response.bytes],{type:'image/png'})),image=new Image();image.src=url;await image.decode();return{image,url};}catch(_){return null;}}
  function formatMoney(values){const units=['KiB','MiB','GiB','TiB','PiB'],parts=[];for(let index=values.length-1;index>=0;index--)if(Number(values[index])>0)parts.push(`${values[index]} ${units[index]||'?'}`);return parts.join(' · ')||'0 KiB';}
  ui.refresh.onclick=load;
  document.getElementById('accounts-open').onclick=openAccounts;
  document.getElementById('accounts-close').onclick=()=>document.getElementById('accounts-dialog').close();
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
  byId('image-dialog').addEventListener('close',clearPreview);
  byId('save-image').onclick=()=>runAction(async()=>{const preview=state.preview;if(!preview)return;const blobId=`generated.${preview.kind}`;await ats.writeBlob(blobId,new Uint8Array(await preview.blob.arrayBuffer()));try{await ats.call('file.export.save',{blobId,fileName:`Phigros-${preview.kind==='b30'?'B30':'Profile'}-${Date.now()}.png`,mimeType:'image/png'},600000);message('图片已保存','success');}finally{await ats.call('storage.blob.delete',{id:blobId}).catch(()=>{});}});
  setInterval(()=>{const label=document.querySelector('#accounts-content #login-expiry');if(label&&state.login)label.textContent=`${Math.max(0,Math.ceil((state.login.expiresAt-Date.now())/1000))} 秒后过期`;},1000);
  const applyDomainTheme=()=>{document.documentElement.dataset.theme=getComputedStyle(document.documentElement).colorScheme==='dark'?'dark':'light';};applyDomainTheme();new MutationObserver(applyDomainTheme).observe(document.head,{childList:true,subtree:true,characterData:true});
  (async()=>{try{await ats.ready;await load();}catch(error){message(error.message||'工具初始化失败','danger');setLoading(false);}})();
})();
