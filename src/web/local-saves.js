(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const kinds={download:'下载原件','before-upload':'覆盖前备份',upload:'已上传原件'};
  const kind=meta=>kinds[meta.kind]||'本地原件';
  const savedAt=meta=>meta.saveInfo?.modifiedAt?.iso||meta.saveInfo?.updatedAt||meta.capturedAt;
  const date=value=>phigrosHistory.date(value);
  const title=meta=>meta.label||date(savedAt(meta));
  const size=bytes=>Number(bytes)>=1024*1024?`${(bytes/1024/1024).toFixed(2)} MiB`:`${(Number(bytes||0)/1024).toFixed(1)} KiB`;
  const summary=meta=>phigrosSaveParser.parseSummary(meta.saveInfo?.summary);
  const rks=value=>Number.isFinite(value)?value.toFixed(4):'未知';
  const money=values=>{const units=['KiB','MiB','GiB','TiB','PiB'];return (values||[]).map((n,i)=>Number(n)>0?`${n} ${units[i]}`:'').reverse().filter(Boolean).join(' · ')||'0 KiB';};
  function filter(items,query='',source='all',version=String){
    const needle=query.trim().toLocaleLowerCase();
    return items.filter(item=>(source==='all'||item.kind===source)&&(!needle||[item.label,date(savedAt(item)),date(item.capturedAt),kind(item),version(summary(item).gameVersion)].join(' ').toLocaleLowerCase().includes(needle)));
  }
  function row(meta,{version=String,mode='upload',selected=false,selecting=false}={}){
    const s=summary(meta),copy=`<span class="local-save-copy"><strong>${esc(title(meta))}</strong><span>${esc(kind(meta))} · ${esc(version(s.gameVersion))} · RKS ${rks(s.rankingScore)}</span><small>${meta.label?`存档 ${esc(date(savedAt(meta)))} · `:''}${esc(size(meta.size))}</small><small>本机保留于 ${esc(date(meta.capturedAt))}</small></span>`;
    if(mode==='upload')return `<label class="local-save-row${selected?' is-selected':''}"><input type="radio" name="cloud-original" value="${meta.id}" data-cloud-original="${meta.id}" ${selected?'checked':''}>${copy}</label>`;
    return `<article class="local-save-row${selected?' is-selected':''}">${selecting?`<input type="checkbox" data-local-select="${meta.id}" aria-label="选择 ${esc(title(meta))}" ${selected?'checked':''}>`:''}<button type="button" class="local-save-open" data-local-open="${meta.id}">${copy}<span aria-hidden="true">›</span></button></article>`;
  }
  async function inspect(store,meta,profile,catalog=[]){
    try{
      const original=await store.get(meta.id,profile,meta.objectId),info=await phigrosSaveParser.inspectUpload(original.bytes);
      const parsed=await phigrosSaveParser.parse(original.bytes,{objectId:meta.objectId},meta.saveInfo,catalog),s=summary(meta);
      let uploadable=Number.isFinite(s.rankingScore)&&!!s.gameVersion;try{phigrosCloudSaves.bounded(original.bytes);}catch(_){uploadable=false;}
      return {meta,original,info,parsed,uploadable};
    }catch(error){return {meta,error:error.message||'存档读取失败',uploadable:false};}
  }
  function facts(detail,version=String){
    const {meta,parsed,info}=detail,s=summary(meta);
    return `<section class="local-save-facts"><h3>${esc(title(meta))}</h3><dl><div><dt>来源</dt><dd>${esc(kind(meta))}</dd></div><div><dt>存档时间</dt><dd>${esc(date(savedAt(meta)))}</dd></div><div><dt>本机保留</dt><dd>${esc(date(meta.capturedAt))}</dd></div><div><dt>游戏版本</dt><dd>${esc(version(s.gameVersion))}</dd></div><div><dt>存档 RKS</dt><dd>${rks(s.rankingScore)}</dd></div><div><dt>原件大小</dt><dd>${esc(size(meta.size))}</dd></div>${parsed?`<div><dt>有效成绩</dt><dd>${parsed.records.length} 条</dd></div><div><dt>Data</dt><dd>${esc(money(parsed.profile.money))}</dd></div><div><dt>课题模式</dt><dd>${Math.floor(parsed.profile.challengeModeRank/100)} / ${parsed.profile.challengeModeRank%100}</dd></div>`:''}</dl>${info?`<details><summary>查看分片版本</summary><dl>${Object.entries(info.versions).map(([name,v])=>`<div><dt>${esc(name)}</dt><dd>v${v}</dd></div>`).join('')}</dl></details>`:''}${detail.error?`<p class="notice danger" role="alert">${esc(detail.error)}。这份原件暂不能上传，仍可重命名或删除。</p>`:!detail.uploadable?'<p class="supporting">这份原件超过当前上传限制，或摘要不完整，暂不能上传。</p>':''}</section>`;
  }
  function compare(before,after){
    if(!before.parsed||!after.parsed)throw Error('请先选择两份能够正常解析的存档');
    if(before.meta.objectId!==after.meta.objectId)throw Error('两份存档属于不同的游戏账号，不能比较');
    const changes=phigrosHistory.changes(before.parsed.records,after.parsed.records);
    return {before,after,changes,added:changes.filter(c=>!c.old).length,removed:changes.filter(c=>!c.next).length,changed:changes.filter(c=>c.old&&c.next).length,
      identical:before.original.bytes.length===after.original.bytes.length&&before.original.bytes.every((v,i)=>v===after.original.bytes[i])};
  }
  function comparison(result,page=0){
    const {before,after,changes}=result,events={schemaVersion:2,previousSource:{},changes:changes.map(c=>({id:(c.next||c.old).id,title:(c.next||c.old).title,level:(c.next||c.old).level,oldScore:c.old?.score??null,newScore:c.next?.score??null,oldAccuracy:c.old?.accuracy??null,newAccuracy:c.next?.accuracy??null,oldFc:c.old?.fc??null,newFc:c.next?.fc??null}))};
    const pages=Math.max(1,Math.ceil(changes.length/20));page=Math.max(0,Math.min(page,pages-1));
    return {page,pages,html:`<div class="local-compare-heading"><strong>${esc(title(before.meta))}</strong><span>↓ 比较到</span><strong>${esc(title(after.meta))}</strong></div>${result.identical?'<p class="supporting">两份存档原件内容相同。</p>':''}<dl class="local-compare-summary"><div><dt>存档 RKS</dt><dd>${rks(before.parsed.profile.officialRks)} → ${rks(after.parsed.profile.officialRks)}</dd></div><div><dt>有效成绩</dt><dd>${before.parsed.records.length} → ${after.parsed.records.length}</dd></div><div><dt>Data</dt><dd>${esc(money(before.parsed.profile.money))} → ${esc(money(after.parsed.profile.money))}</dd></div></dl><p class="supporting">新增 ${result.added} · 移除 ${result.removed} · 变化 ${result.changed}。比较 EZ／HD／IN／AT 的有效成绩。</p><section class="local-score-diff">${changes.length?phigrosHistoryViews.detail({...events,changes:events.changes.slice(page*20,(page+1)*20)},'all'):'<p>有效成绩没有变化。</p>'}</section>`};
  }
  function createManager({document,store,getProfile,version=String,catalog=()=>[],perform=action=>action(),notify=()=>{},onUpload=()=>{},isBusy=()=>false,syncBusy=()=>{}}){
    const dialog=document.getElementById('local-saves-dialog'),content=document.getElementById('local-saves-content'),footer=document.getElementById('local-saves-actions'),error=document.getElementById('local-saves-error');
    let state=null,revision=0;
    const currentProfile=()=>{const profile=state&&getProfile(state.profile.id);if(!profile||profile.server!==state.profile.server)throw Error('目标档案已变化，请重新打开本地存档');return profile;};
    const fail=message=>{error.textContent=message;error.hidden=false;};
    const clearError=()=>{error.textContent='';error.hidden=true;};
    const bind=(id,action,direct=false)=>{const button=document.getElementById(id);if(button)button.onclick=()=>direct?action():perform(action);};
    async function open(profileId){
      const request=++revision,profile=getProfile(profileId);if(!profile)throw Error('档案不存在');
      const items=await store().list(profile);if(request!==revision)return;
      state={profile:{...profile},items,selected:new Set(),selecting:false,query:'',source:'all',page:0,mode:'list',cache:new Map()};render();if(!dialog.open)dialog.showModal();
    }
    async function refresh(){
      if(!state)return;const session=state,items=await store().list(currentProfile());if(state!==session)return;
      state.items=items;state.selected=new Set([...state.selected].filter(id=>items.some(item=>item.id===id)));state.cache.clear();if(state.mode==='list')render();
    }
    async function read(id,session=state){
      const meta=session.items.find(item=>item.id===id);if(!meta)throw Error('存档已不存在，请刷新列表');
      if(!session.cache.has(id))session.cache.set(id,await inspect(store(),meta,currentProfile(),catalog(summary(meta).gameVersion)));
      return session.cache.get(id);
    }
    async function openDetail(id){const session=state,detail=await read(id);if(state!==session)return;state.detail=detail;state.mode='detail';render();}
    function selection(id,checked){if(checked)state.selected.add(id);else state.selected.delete(id);updateFooter();}
    async function compareSelected(){
      const session=state,ids=[...state.selected];if(ids.length!==2)throw Error('请选择两份存档进行比较');
      const details=await Promise.all(ids.map(id=>read(id,session)));if(state!==session)return;details.sort((a,b)=>(Date.parse(savedAt(a.meta))||0)-(Date.parse(savedAt(b.meta))||0));
      state.comparison=compare(...details);state.diffPage=0;state.mode='compare';render();
    }
    async function planDeletion(ids,returnMode=state.mode){
      const session=state,plan=await store().planRemove(ids,currentProfile());if(state!==session)return;state.deletion=plan;state.returnMode=returnMode;state.mode='delete';render();
    }
    async function confirmDeletion(){
      if(state?.mode!=='delete')throw Error('请先确认删除范围');const session=state,result=await store().remove(state.deletion.ids,currentProfile());if(state!==session)return;
      state.mode='list';state.selected.clear();state.selecting=false;await refresh();notify(`已删除 ${result.removed} 份本地存档`,'success');
    }
    async function rename(label){
      const session=state,id=state.detail.meta.id;await store().rename(id,currentProfile(),label);if(state!==session)return;
      await refresh();if(state!==session)return;const detail=await read(id,session);if(state!==session)return;state.detail=detail;state.mode='detail';render();notify('存档名称已保存','success');
    }
    function back(){
      if(!state||isBusy())return;
      if(state.mode==='list'){dialog.close();return;}
      state.mode=state.mode==='rename'?'detail':state.mode==='delete'?state.returnMode:'list';render();
    }
    function updateFooter(){
      if(state.mode!=='list')return;
      footer.innerHTML=state.selecting?`<p class="supporting" aria-live="polite">已选 ${state.selected.size} 份</p><div class="actions"><button id="local-compare" class="secondary" ${state.selected.size!==2?'disabled':''}>比较两份</button><button id="local-delete-selected" class="danger-button" ${!state.selected.size?'disabled':''}>删除所选</button></div>`:'';
      bind('local-compare',compareSelected);bind('local-delete-selected',()=>planDeletion([...state.selected]));syncBusy();
    }
    function renderRows(){
      const items=filter(state.items,state.query,state.source,version),pages=Math.max(1,Math.ceil(items.length/20));state.page=Math.max(0,Math.min(state.page,pages-1));
      const visible=items.slice(state.page*20,(state.page+1)*20),rows=document.getElementById('local-save-rows');
      rows.innerHTML=visible.length?visible.map(meta=>row(meta,{mode:'manage',version,selected:state.selected.has(meta.id),selecting:state.selecting})).join(''):`<div class="empty"><h3>${state.items.length?'没有匹配的存档':'尚无本地存档'}</h3><p>${state.items.length?'调整搜索或来源筛选后重试。':'手动同步云存档后，会开始在本机保留完整原件。'}</p></div>`;
      document.getElementById('local-list-count').textContent=`${items.length} 份 · ${size(items.reduce((n,item)=>n+(Number(item.size)||0),0))}`;
      document.getElementById('local-save-pages').innerHTML=pages>1?`<button id="local-page-prev" class="secondary" ${state.page===0?'disabled':''}>上一页</button><span>${state.page+1} / ${pages}</span><button id="local-page-next" class="secondary" ${state.page+1===pages?'disabled':''}>下一页</button>`:'';
      rows.querySelectorAll('[data-local-open]').forEach(button=>button.onclick=()=>perform(()=>openDetail(button.dataset.localOpen)));
      rows.querySelectorAll('[data-local-select]').forEach(input=>input.onchange=()=>{selection(input.dataset.localSelect,input.checked);input.closest('.local-save-row').classList.toggle('is-selected',input.checked);});
      bind('local-page-prev',()=>{state.page--;renderRows();});bind('local-page-next',()=>{state.page++;renderRows();});
      const selectPage=document.getElementById('local-select-page');selectPage.hidden=!state.selecting||!visible.length;selectPage.onclick=()=>{const select=!visible.every(meta=>state.selected.has(meta.id));for(const meta of visible)select?state.selected.add(meta.id):state.selected.delete(meta.id);renderRows();};
      updateFooter();
    }
    function render(){
      if(!state)return;clearError();document.getElementById('local-saves-close').textContent=state.mode==='list'?'关闭':'返回';
      document.getElementById('local-saves-subtitle').textContent=`${state.profile.label} · ${state.profile.server==='GLOBAL'?'国际服':'国服'}`;
      footer.innerHTML='';
      if(state.mode==='list'){
        content.innerHTML=`<div class="local-save-tools"><label class="local-save-search">搜索本地存档<input id="local-save-search" type="search" value="${esc(state.query)}" placeholder="名称、日期或版本" autocomplete="off"></label><label>来源<select id="local-save-source"><option value="all">全部来源</option>${Object.entries(kinds).map(([id,label])=>`<option value="${id}" ${state.source===id?'selected':''}>${label}</option>`).join('')}</select></label></div><div class="local-save-toolbar"><p id="local-list-count" class="supporting"></p><button id="local-refresh" class="text-button">刷新</button><button id="local-select-toggle" class="text-button">${state.selecting?'取消选择':'选择'}</button><button id="local-select-page" class="text-button" hidden>全选／取消本页</button></div><div id="local-save-rows" class="local-save-list"></div><div id="local-save-pages" class="pager"></div><p class="supporting">删除本地原件不会删除云端存档、成绩或时间线。完整备份可在应用设置 → 数据管理中导出。</p>`;
        document.getElementById('local-save-search').oninput=e=>{state.query=e.target.value;state.page=0;renderRows();};document.getElementById('local-save-source').onchange=e=>{state.source=e.target.value;state.page=0;renderRows();};
        bind('local-refresh',refresh);bind('local-select-toggle',()=>{state.selecting=!state.selecting;state.selected.clear();render();});renderRows();
      }else if(state.mode==='detail'){
        content.innerHTML=facts(state.detail,version);footer.innerHTML=`<div class="actions"><button id="local-rename" class="secondary">重命名</button><button id="local-delete-one" class="danger-button">删除</button>${!currentProfile().loggedOut?`<button id="local-upload" ${!state.detail.uploadable?'disabled':''}>用于上传</button>`:'<p class="supporting">重新登录后可将此原件上传到云端。</p>'}</div>`;
        bind('local-rename',()=>{state.mode='rename';render();});bind('local-delete-one',()=>planDeletion([state.detail.meta.id],'detail'));bind('local-upload',()=>onUpload(currentProfile().id,state.detail.meta.id));
      }else if(state.mode==='rename'){
        content.innerHTML=`<form id="local-rename-form"><label>存档名称<input id="local-save-name" value="${esc(state.detail.meta.label||'')}" maxlength="80" autocomplete="off"></label><p class="supporting">最多 40 个字符。留空使用存档时间，不会修改游戏存档内容。</p></form>`;
        footer.innerHTML='<div class="actions"><button id="local-rename-cancel" class="secondary">取消</button><button id="local-rename-save">保存名称</button></div>';
        bind('local-rename-cancel',back,true);bind('local-rename-save',()=>rename(document.getElementById('local-save-name').value));document.getElementById('local-rename-form').onsubmit=e=>{e.preventDefault();perform(()=>rename(document.getElementById('local-save-name').value));};
      }else if(state.mode==='delete'){
        const plan=state.deletion;content.innerHTML=`<h3>删除 ${plan.items.length} 份本地存档？</h3><p>${plan.relatedCount?`其中 ${plan.relatedCount} 份是关联的上传记录，需一并删除，避免缺失覆盖前备份。`:'这些原件将从本机移除。'}云端存档、成绩和时间线仍会保留。</p><ul class="local-delete-list">${plan.items.map(meta=>`<li>${esc(title(meta))} · ${esc(kind(meta))}</li>`).join('')}</ul><p class="supporting">原件合计 ${size(plan.totalBytes)}。删除不可撤销，请先保留需要的备份。</p>`;
        footer.innerHTML=`<div class="actions"><button id="local-delete-cancel" class="secondary">取消</button><button id="local-delete-confirm" class="danger-button">删除 ${plan.items.length} 份原件</button></div>`;bind('local-delete-cancel',back,true);bind('local-delete-confirm',confirmDeletion);
      }else if(state.mode==='compare'){
        const result=comparison(state.comparison,state.diffPage);state.diffPage=result.page;content.innerHTML=result.html;
        footer.innerHTML=`<div class="actions"><button id="local-compare-swap" class="secondary">交换比较方向</button>${result.pages>1?`<button id="local-diff-prev" class="secondary" ${state.diffPage===0?'disabled':''}>上一页</button><span>${state.diffPage+1} / ${result.pages}</span><button id="local-diff-next" class="secondary" ${state.diffPage+1===result.pages?'disabled':''}>下一页</button>`:''}</div>`;
        bind('local-compare-swap',()=>{state.comparison=compare(state.comparison.after,state.comparison.before);state.diffPage=0;render();});bind('local-diff-prev',()=>{state.diffPage--;render();});bind('local-diff-next',()=>{state.diffPage++;render();});
      }
      syncBusy();
    }
    document.getElementById('local-saves-close').onclick=back;
    dialog.addEventListener('cancel',event=>{if(isBusy()||state?.mode!=='list'){event.preventDefault();if(!isBusy())back();}});
    dialog.addEventListener('close',()=>{if(!dialog.open){state=null;revision++;}});
    return {open,openDetail,refresh,selection,compareSelected,planDeletion,confirmDeletion,rename,back,fail,current:()=>state};
  }
  globalThis.phigrosLocalSaves={kind,savedAt,title,size,summary,money,filter,row,inspect,facts,compare,comparison,createManager};
})();
