(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number=(v,d=4)=>typeof v==='number'&&Number.isFinite(v)?v.toFixed(d):'—';
  const signed=v=>typeof v==='number'&&Number.isFinite(v)?`${v>=0?'+':''}${Math.abs(v)>0&&Math.abs(v)<0.0001?v.toFixed(8):v.toFixed(4)}`:'—';
  const contribution=v=>`${v>=0?'+':''}${v.toFixed(8)}`;
  const title=r=>`${esc(r.title||r.id)} · ${esc(r.level)}`;
  const problem=status=>['missing-catalog','missing-charts','mismatch'].includes(status);
  const catalogNote=analysis=>analysis?.catalogFallback?`<p class="local-note" role="status">${esc(phigrosHistory.catalogNote(analysis))}</p>`:'';
  function notice(save) {
    const a=save?.analysis;if(!a)return '';if(!problem(a.status))return catalogNote(a);
    return `<section class="card verification" role="alert"><strong>${esc(phigrosHistory.statusText[a.status])}</strong>${catalogNote(a)}${a.status==='mismatch'?`<p>存档 RKS ${number(a.officialRks,8)} · 本地 ${number(a.calculatedRks,8)} · 差值 ${contribution(a.delta)}</p>`:''}${a.missing.length?`<p>${a.missing.length} 张谱面缺少定数</p>`:''}<div class="actions"><button id="update-catalog" class="secondary">更新定数并核对</button><button id="edit-history" class="secondary">整理时间线</button><button id="recheck-history" class="secondary">重新核对全部历史</button></div></section>`;
  }
  function changedFields(old,next,includeRks=false) {
    const fields=[...(!includeRks?[['score','分数',0]]:[]),['accuracy','ACC',4],...(includeRks?[['constant','定数',1],['rks','单曲 RKS',8]]:[])];
    return fields.filter(([key])=>old?.[key]!==next?.[key]&&(!includeRks||old?.[key]!=null&&next?.[key]!=null)).map(([key,label,d])=>`${label} ${number(old?.[key],d)} → ${number(next?.[key],d)}${key==='accuracy'?'%':''}`);
  }
  function chartMetrics(record,previous) {
    return `<dl class="history-chart-values">${[['constant','定数',1],['accuracy','ACC',4],['rks','单曲 RKS',8]].map(([key,label,d])=>{
      const changed=previous?.[key]!=null&&record?.[key]!=null&&previous[key]!==record[key];
      return `<div><dt>${label}</dt><dd>${changed?`${number(previous[key],d)} → `:''}${number(record?.[key],d)}${key==='accuracy'?'%':''}</dd></div>`;
    }).join('')}</dl>`;
  }
  function scoreChanges(e) {
    if(e.schemaVersion===2&&!e.previousSource||e.schemaVersion!==2&&e.oldRks==null)return [];
    return (e.changes||[]).filter(c=>c.oldScore==null||c.oldScore!==c.newScore||c.oldAccuracy!==c.newAccuracy||(typeof c.oldFc==='boolean'&&typeof c.newFc==='boolean'&&c.oldFc!==c.newFc));
  }
  function pairRows(rows) {
    const sort=side=>(a,b)=>(b[side]?.rks||0)-(a[side]?.rks||0)||a.key.localeCompare(b.key);
    const entered=rows.filter(r=>r.kind==='enter').sort(sort('next')),exited=rows.filter(r=>r.kind==='exit').sort(sort('old'));
    const pairs=Array.from({length:Math.min(entered.length,exited.length)},(_,i)=>({enter:entered[i],exit:exited[i],delta:entered[i].delta+exited[i].delta}));
    return {pairs,remaining:[...rows.filter(r=>r.kind==='retained'),...entered.slice(pairs.length),...exited.slice(pairs.length)]};
  }
  function detail(e,mode) {
    const annotation=(e.note?`<p class="history-node-note">${esc(e.note)}</p>`:'')+(e.members?`<p class="supporting">合并 ${e.members.length} 个节点 · ${esc(phigrosHistory.date(e.rangeStart))} 起</p>`:'');
    const names=new Map();
    const remember=r=>{if(!r)return;const name=r.title||r.id;if(!names.has(name))names.set(name,new Set());names.get(name).add(r.id);};
    (e.changes||[]).forEach(remember);
    (e.analysis?.phases||[]).forEach(p=>p.groups.forEach(g=>g.rows.forEach(r=>{remember(r.old);remember(r.next);})));
    const label=r=>title(r)+(names.get(r.title||r.id)?.size>1?` · ${esc(r.composer||r.id)}`:'');
    if(mode==='all')return annotation+scoreChanges(e).map(c=>{
      const fields=changedFields({score:c.oldScore,accuracy:c.oldAccuracy},{score:c.newScore,accuracy:c.newAccuracy});
      if(typeof c.oldFc==='boolean'&&typeof c.newFc==='boolean'&&c.oldFc!==c.newFc)fields.push(`FC ${c.oldFc?'是':'否'} → ${c.newFc?'是':'否'}`);
      return `<div class="timeline-item"><strong>${label(c)}</strong>${c.oldScore==null?'<p>新增成绩</p>':''}${fields.map(f=>`<p>${f}</p>`).join('')}</div>`;
    }).join('');
    if(e.schemaVersion!==2)return '<p role="status">旧版历史未保存完整计分依据，可查看当时的成绩变化；重新核对后可查看贡献详情。</p>'+ (detail(e,'all')||'<p>此节点没有保存谱面成绩变化。</p>');
    const a=e.analysis;let html=annotation;
    for(const [name,value] of [['前一节点',a.before],['当前节点',a.after]])if(value?.catalogFallback)html+=`<p role="status">${name} · ${esc(phigrosHistory.catalogNote(value))}</p>`;
    if(a.status==='pending'||a.status==='mismatch')html+='<p role="alert">定数缺失或 RKS 校验不一致，请重新核对。</p>';
    for(const p of a.phases){
      if(!p.groups.some(g=>g.rows.length))continue;
      html+=`<section class="history-phase"><h3>${{catalog:'定数／曲库变化',rule:'计分规则变化',scores:'成绩贡献变化'}[p.kind]} ${contribution(p.delta)}</h3>`;
      for(const g of p.groups){
        if(!g.rows.length)continue;
        html+=`<h4>${esc(g.afterLabel)} · ${contribution(g.delta)}</h4>`;
        const {pairs,remaining}=pairRows(g.rows);
        for(const pair of pairs)html+=`<div class="timeline-item history-replacement"><p class="replacement-heading">替换 · RKS ${contribution(pair.delta)}</p><section class="history-chart"><small>新榜成员</small><strong class="history-chart-title">${label(pair.enter.next)}</strong>${chartMetrics(pair.enter.next,pair.enter.old)}</section><section class="history-chart"><small>原榜成员</small><strong class="history-chart-title">${label(pair.exit.old)}</strong>${chartMetrics(pair.exit.old)}</section></div>`;
        for(const r of remaining)html+=`<div class="timeline-item"><strong class="history-chart-title">${label(r.next||r.old)}</strong><p>${{enter:'补入空位',exit:'退出',retained:'留榜变化'}[r.kind]} · RKS ${contribution(r.delta)}</p>${r.kind==='retained'?changedFields(r.old,r.next,true).map(f=>`<p>${f}</p>`).join(''):chartMetrics(r.kind==='enter'?r.next:r.old)}</div>`;
      }
      html+='</section>';
    }
    if(a.unexplained!==null&&Math.abs(a.unexplained)>phigrosHistory.tolerance)html+=`<p role="alert">未解释差值 ${contribution(a.unexplained)}，请更新定数后重新核对。</p>`;
    if(e.origin==='upload'&&scoreChanges(e).length)html+=`<section class="history-phase"><h3>上传存档导致的成绩变化</h3>${detail(e,'all')}</section>`;
    return html;
  }
  function timeline(events,{mode='push',page=0}={}) {
    const list=events.filter(e=>mode==='all'?scoreChanges(e).length:phigrosHistory.isPush(e)).sort((a,b)=>b.timestamp-a.timestamp);
    const pages=Math.max(1,Math.ceil(list.length/20));page=Math.min(page,pages-1);
    const html=`<nav class="scores-tabs" aria-label="时间线视图">${[['push','RKS 时间线'],['all','成绩时间线']].map(([id,label])=>`<button class="secondary history-mode" data-mode="${id}" aria-pressed="${mode===id}">${label}</button>`).join('')}</nav><div class="history-toolbar"><p>${list.length} 个节点 · 本机存档变化</p><div class="history-toolbar-actions"><button id="edit-history" class="secondary">整理时间线</button><button id="recheck-history" class="secondary">重新核对全部历史</button></div></div><div class="list">${list.slice(page*20,(page+1)*20).map((e,index)=>`<details data-event-index="${index}" class="card history-event"><summary><strong>${esc(phigrosHistory.date(e.saveTimestamp||e.timestamp))}${e.origin==='upload'?' · 上传存档':''}</strong><p>${mode==='all'?`${scoreChanges(e).length} 项成绩变化`:`${number(e.newRks)} RKS · 净变化 ${signed(e.schemaVersion===2?(e.analysis.officialDelta??e.analysis.calculatedDelta):e.newRks-e.oldRks)}`}</p></summary>${e.note?`<p class="history-node-note">${esc(e.note)}</p>`:""}${e.members?`<p class="supporting">合并 ${e.members.length} 个节点 · ${esc(phigrosHistory.date(e.rangeStart))} 起</p>`:""}<div class="history-details"></div></details>`).join('')||'<div class="empty">此范围内没有对应变化。</div>'}</div><div class="pager"><button id="history-prev" class="secondary" ${page===0?'disabled':''}>上一页</button><span>${page+1} / ${pages}</span><button id="history-next" class="secondary" ${page+1===pages?'disabled':''}>下一页</button></div>`;
    return {html,page,events:list.slice(page*20,(page+1)*20)};
  }
  function catalogControls(store,code,other,compare,filter,currentCode,overview=false,actions='') {
    const options=selected=>phigrosCatalogs.displayVersions(store).reverse().map(({catalog:c,codes})=>{const code=codes.includes(selected)?selected:c.code;return `<option value="${code}" ${codes.includes(selected)?'selected':''}>${esc(c.label)}${codes.includes(currentCode)&&!compare?' · 当前存档':''}</option>`;}).join('');
    const nav=`<nav class="scores-tabs" aria-label="定数视图">${[['table','定数表'],['diff','手动对比'],['overview','版本变更']].map(([id,label])=>`<button class="secondary catalog-view" data-view="${id}" aria-pressed="${overview?id==='overview':compare?id==='diff':id==='table'}">${label}</button>`).join('')}</nav>`;
    const changeFilter=compare&&!overview?`<select id="catalog-change" aria-label="变化类型">${[['changed','仅有变化'],['up','上调'],['down','下调'],['added','新增'],['removed','移除'],['all','全部']].map(([k,v])=>`<option value="${k}" ${filter===k?'selected':''}>${v}</option>`).join('')}</select>`:'';
    const fields=overview?'<div class="catalog-overview-filters"><select id="catalog-order" aria-label="版本排序"><option value="newest">新到旧</option><option value="adjusted">调整数量</option></select><label class="check"><input id="catalog-adjusted-only" type="checkbox">仅定数调整</label></div>':`<div class="catalog-version-fields${compare?' comparison':''}">${compare?`<label>基准版本${other===currentCode?' · 存档':''}<select id="catalog-before" aria-label="基准版本${other===currentCode?'（当前存档）':''}">${options(other)}</select></label><button id="catalog-swap" class="secondary" aria-label="交换基准版本与目标版本" title="交换比较方向">⇄</button>`:''}<label>${compare?'目标版本'+(code===currentCode?' · 存档':''):'查看版本'}<select id="catalog-version" aria-label="${compare?'目标版本':'查看版本'}${code===currentCode?'（当前存档）':''}">${options(code)}</select></label>${!compare?actions:''}</div>`;
    const current=phigrosCatalogs.resolve(store,currentCode),catalog=store.versions.get(code);
    const fallback=current.catalog&&!current.exact?`<p class="local-note" role="status">当前存档编号 ${esc(currentCode)} 缺少定数，成绩暂用 ${esc(current.catalog.label)}（${current.catalog.code}）定数估算</p>`:'';
    const source=catalog&&!overview?`<p class="local-note">定数来源 · ${esc(phigrosCatalogs.sourceName(catalog))}</p>`:'';
    return `<section class="catalog-toolbar">${nav}${fields}${changeFilter}${fallback}${source}</section>`;
  }
  function catalogOverview(store,order='newest',adjustedOnly=false) {
    return phigrosCatalogs.overview(store).filter(r=>!adjustedOnly||r.up+r.down).sort((a,b)=>order==='adjusted'?(b.up+b.down)-(a.up+a.down)||b.code-a.code:b.code-a.code).map(r=>`<button class="secondary catalog-version-row" data-code="${r.code}"><strong>${esc(r.label)} ← ${esc(r.beforeLabel)}</strong><span>上调 ${r.up} · 下调 ${r.down} · 新增 ${r.songs} 曲／${r.added} 谱面 · 移除 ${r.removed} 谱面</span></button>`).join('')||'<p>没有符合条件的版本。</p>';
  }
  globalThis.phigrosHistoryViews={esc,number,signed,notice,catalogNote,changedFields,chartMetrics,scoreChanges,pairRows,detail,timeline,catalogControls,catalogOverview};
})();
