(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const levels = ['EZ','HD','IN','AT'];
  function formatDateTime(value) {
    if (value == null || value === '') return '时间未知';
    const parsed = new Date(typeof value === 'number' ? value : Date.parse(value));
    if (!Number.isFinite(parsed.getTime())) return '时间未知';
    const pad = number => String(number).padStart(2, '0');
    return `${parsed.getFullYear()}年${pad(parsed.getMonth() + 1)}月${pad(parsed.getDate())}日 ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`;
  }
  const date = event => formatDateTime(event.timestamp != null && event.timestamp !== '' && Number.isFinite(Number(event.timestamp)) ? Number(event.timestamp) : event.saveTimestamp)+(event.origin==='upload'?' · 上传存档':'');
  function imageFileName(kind,when=new Date()){
    const pad=value=>String(value).padStart(2,'0');
    const timestamp=`${when.getFullYear()}${pad(when.getMonth()+1)}${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
    return `Phigros-${kind==='b30'?'B30':'Profile'}-${timestamp}.png`;
  }
  function compactData(values) {
    const units = ['KiB','MiB','GiB','TiB','PiB'];
    if (!Array.isArray(values) || values.some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) return {text:'—', approximate:false};
    let unit = 0, amount = values.reduce((sum, value, index) => sum + Number(value) * 1024 ** index, 0);
    while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit++; }
    const rounded = Number(amount.toFixed(amount >= 100 ? 0 : amount >= 10 ? 1 : 2));
    return {text:`${rounded} ${units[unit]}`, approximate:rounded !== amount};
  }
  const delta = event => event.oldRks == null ? '首份记录' : `${event.newRks - event.oldRks >= 0 ? '+' : ''}${(event.newRks - event.oldRks).toFixed(4)}`;
  const chip = (label, selected, attrs) => `<button type="button" class="secondary filter-chip" data-browse aria-pressed="${selected}" ${attrs}>${label}</button>`;
  function filterSummary(filter, catalog) {
    return [filter.levels.size===0?'未选难度':'',
      filter.min !== '' || filter.max !== '' ? `定数 ${filter.min || '不限'}–${filter.max || '不限'}` : '',
      !catalog && filter.grades.size ? [...filter.grades].join(' / ') : '',
      !catalog && filter.clear ? 'Clear' : '',
      !catalog && filter.onlyPush ? '仅看可推分' : ''].filter(Boolean).join(' · ');
  }
  function filters(filter, catalog, canPush = true) {
    const range=`<h3>定数范围</h3><div class="constant-range"><label>最低定数<input id="constant-min" type="number" min="0" step="0.1" inputmode="decimal" placeholder="不限" value="${esc(filter.min)}"></label><span aria-hidden="true">—</span><label>最高定数<input id="constant-max" type="number" min="0" step="0.1" inputmode="decimal" placeholder="不限" value="${esc(filter.max)}"></label></div><small>包含上下限，可只填写一端。</small><p id="filter-error" role="status" class="danger-text" hidden></p>`;
    const preview='<p id="filter-preview" class="supporting" role="status"></p>';
    if(catalog)return `<div class="filter-content">${range}${preview}<div class="filter-chips">${[['','不限'],['14','14.0–14.9'],['15','15.0–15.9'],['16','16.0–16.9']].map(([value, label]) => chip(label, value === '' ? filter.min === '' && filter.max === '' : filter.min === value && filter.max === (Number(value) + .9).toFixed(1), `data-band="${value}"`)).join('')}</div><button type="button" id="reset-filters" class="text-button" data-browse>重置定数表筛选</button></div>`;
    const rating=`<section class="filter-section" aria-labelledby="filter-rating-title"><h3 id="filter-rating-title">成绩评级</h3><div class="filter-grade-presets" role="group" aria-label="成绩快捷预设">${phigrosPresentation.gradePresets.map(preset=>chip(preset.label,phigrosPresentation.matchesGradePreset(filter,preset),`data-grade-preset="${preset.id}"`)).join('')}</div><div class="filter-chips" role="group" aria-label="成绩评级多选">${chip('不限',!filter.grades.size,'data-grade="any"')}${phigrosPresentation.grades.map(grade=>chip(grade,filter.grades.has(grade),`data-grade="${grade}"`)).join('')}</div><small>Phi 表示 AP；AP 同时满足 FC。</small></section>`;
    const push=`<label class="filter-switch-row"><span class="filter-switch-copy"><strong>仅看可推分</strong><small>${canPush?'按实际 RKS 增长判断，可与评级组合。':'定数未补齐，暂时无法判断可推分成绩。'}</small></span><span class="filter-switch"><input type="checkbox" role="switch" aria-label="仅看可推分" aria-checked="${!!filter.onlyPush}" data-only-push ${!canPush&&!filter.onlyPush?'disabled':''} ${filter.onlyPush?'checked':''}><span class="filter-switch-track" aria-hidden="true"></span></span></label>`;
    return `<div class="filter-content">${preview}${rating}${push}<section class="filter-section">${range}</section>${filter.clear?'<p>当前仅显示 Clear 成绩（分数 ≥ 700,000）。</p>':''}<button type="button" id="reset-filters" class="text-button" data-browse>重置成绩筛选</button></div>`;
  }
  function filterCount(filter, catalog){
    return Number(filter.min!==''||filter.max!=='')+Number(!catalog&&filter.grades.size>0)+Number(!catalog&&!!filter.onlyPush)+Number(!catalog&&filter.clear);
  }
  function searchToolbar(filter,catalog){
    const count=filterCount(filter,catalog);
    return `<section class="search-toolbar" aria-label="${catalog?'定数表':'成绩'}搜索与筛选">
      <div class="search-row"><label class="search-field"><svg class="search-symbol" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input id="record-search" type="search" value="${esc(filter.query)}" placeholder="${catalog?'搜索曲名、作曲者或 ID':'搜索曲名或 ID'}" aria-label="${catalog?'搜索曲名、作曲者或 ID':'搜索曲名或 ID'}" autocomplete="off"></label><button id="open-filters" class="filter-action" data-browse aria-label="筛选${count?'，'+count+' 项已应用':''}" title="筛选"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 5h16l-6 7v6l-4 2v-8Z"/></svg>${count?`<span class="filter-number">${count}</span>`:''}</button></div>
      <div class="search-meta"><div class="quick-levels" role="group" aria-label="谱面难度">${levels.map(level=>`<button type="button" class="secondary level-filter" data-browse data-level="${level}" aria-pressed="${filter.levels.has(level)}">${level}</button>`).join('')}</div><span id="result-count" class="supporting" aria-live="polite"></span></div>
      <p id="filter-summary" class="supporting" ${filterSummary(filter,catalog)?'':'hidden'}>${esc(filterSummary(filter,catalog))}</p></section>`;
  }
  function record(record, rank, push, effective, layout='all') {
    const grade=phigrosPresentation.grade(record),identity=phigrosRks.identity(record);
    const isBoard=layout==='b30',title=esc(record.title||record.id);
    const chart=`<span class="score-chart" data-level="${esc(record.level)}">${esc(record.level)} ${record.constant==null?'—':Number(record.constant).toFixed(1)}</span>`;
    const rating=`<span class="grade" data-rating="${grade}" aria-label="成绩评级 ${grade}">${grade}</span>`;
    const points=`<strong class="score-points" aria-label="分数 ${Number(record.score||0)}">${Number(record.score||0).toLocaleString()}</strong>`;
    const accuracy=`<span class="score-current"><small>当前 ACC</small><strong class="score-current-accuracy">${Number(record.accuracy||0).toFixed(4)}%</strong></span>`;
    const contribution=`<span class="score-contribution"><small>单曲 RKS</small><strong class="score-rks">${record.constant==null||record.rks==null?'—':Number(record.rks).toFixed(4)}</strong></span>`;
    const position=`<strong class="rank" aria-label="${isBoard?'本组':'成绩'}排名 ${esc(rank)}">${esc(rank)}</strong>`;
    const heading=isBoard?`<span class="score-heading">${position}<span class="score-main"><strong class="score-title" title="${title}">${title}</strong><span class="score-chart-line">${chart}${rating}</span></span>${contribution}</span>`:`<span class="score-heading">${position}<strong class="score-title" title="${title}">${title}</strong>${chart}</span>`;
    const result=isBoard?`<span class="score-result"><span class="score-earned"><small>分数</small>${points}</span>${accuracy}</span>`:`<span class="score-result"><span class="score-earned"><small>分数</small><span class="score-points-line">${points}${rating}</span></span>${accuracy}${contribution}</span>`;
    const effectiveText=effective?.status==='ready'?effective.targetAccuracy.toFixed(4)+'%':effective?.status==='impossible'?'无法推分':'待补齐定数';
    const effectiveMetric=isBoard?'':`<span class="score-target"><small>实际增长</small><strong class="score-effective-accuracy">${effectiveText}</strong></span>`;
    const pushMetrics=`<span class="score-push-targets" role="group" aria-label="推分 ACC"><small class="score-push-heading">推分 ACC</small><span class="score-push-values">${effectiveMetric}<span class="score-target"><small>显示增长</small><strong class="score-display-accuracy" data-push-identity="${esc(identity)}" data-score="${Number(record.score)}">${esc(push)}</strong></span></span></span>`;
    return `<article class="score-row" data-score-layout="${isBoard?'b30':'all'}"><button type="button" class="score-open song-history" data-browse data-id="${esc(record.id)}" data-level="${esc(record.level)}" data-title="${title}"><span class="score-action-label">查看谱面变化记录</span>${heading}${result}${pushMetrics}</button></article>`;
  }
  function overview(state, profile, money) {
    if (!state.save&&state.actualSave){const data=state.actualSave.profile||{},units=['KiB','MiB','GiB','TiB','PiB'],balance=(data.money||[]).map((n,i)=>n>0?`${n} ${units[i]}`:'').reverse().filter(Boolean).join(' · ')||'0 KiB';return `<section class="empty history-empty"><h2>当前没有显示的成绩</h2><p>节点已隐藏或删除，RKS、B30 与成绩列表暂不显示。</p><div class="actions"><button id="edit-history">管理时间线</button></div></section><section class="card cloud-profile-info"><h3>最新云档资料</h3><strong>${esc(data.playerId||profile?.label||'当前账号')}</strong><div class="profile-data-row"><span>Data 余额</span><strong>${esc(balance)}</strong></div>${data.selfIntro?`<p class="self-intro">${esc(data.selfIntro)}</p>`:''}<small>资料来源 · 最新云档 ${esc(formatDateTime(data.saveUpdatedAt))}</small></section>`;}
    if (!state.save) return `<div class="empty"><h2>${profile ? '等待第一次同步' : '从你的第一份存档开始'}</h2><p>${profile ? '同步云存档后，RKS、成绩和变化会保存在本机。定数表仍可独立查看。' : '添加账号，即可查看成绩与每次进步。'}</p><div class="actions">${profile && !profile.loggedOut ? '<button id="sync">同步云存档</button>' : '<button class="go-tokens">添加或登录账号</button>'}<button class="secondary open-catalog" data-browse>查看定数表</button></div></div>`;
    const data = state.save.profile || {}, points = phigrosPresentation.rksTrend(state.timeline, 30).points;
    const change = points.length > 1 ? points.at(-1).value - points[0].value : null;
    const official=typeof data.officialRks==='number'&&Number.isFinite(data.officialRks);
    return `${profile?.loggedOut ? '<div class="local-notice"><p>这个档案未登录，可继续查看本地成绩。重新登录后恢复同步。</p><button class="text-button go-tokens">重新登录</button></div>' : ''}<div class="overview-grid"><div class="overview-primary">
      <article class="card player-summary"><div class="rks-heading"><div class="rks-reading"><small>${official?'存档 RKS':'本地计算 RKS'}</small><strong class="rks-value">${official?data.officialRks.toFixed(4):state.snapshot?.overall.toFixed(4)||'—'}</strong></div><div class="player-identity"><span class="badge">${state.snapshot?.rule?state.snapshot.rule.phiLabel+' + '+state.snapshot.rule.bestLabel:'定数待补齐'}</span><h2>${esc(data.playerId || profile?.label || '当前账号')}</h2></div></div>
      <p class="rks-change">${change == null ? '历史节点不足，暂不计算近期变化' : `近 30 天 ${change >= 0 ? '+' : ''}${change.toFixed(4)}`}</p>
      <div class="overview-metrics"><div><strong>${Math.floor((data.challengeModeRank || 0)/100)} / ${(data.challengeModeRank || 0)%100}</strong><small>课题模式</small></div><div><strong>${state.save.records.filter(record => record.score > 0).length}</strong><small>有效成绩</small></div></div><div class="profile-data-row data-balance"><span>Data 余额 <small>最新云档</small></span><strong>${esc(money)}</strong></div>
      ${data.selfIntro ? `<p class="self-intro" aria-label="个人简介">${esc(data.selfIntro)}</p>` : ''}
      <div class="summary-footer"><div><small>当前成绩 · ${esc(formatDateTime(data.saveUpdatedAt))}</small>${data.cloudInfoUpdatedAt?`<small class="cloud-info-provenance">头像、简介与 Data · 最新云档 ${esc(formatDateTime(data.cloudInfoUpdatedAt))}</small>`:""}</div><button id="profile-image" class="text-button">个人信息图</button></div></article><section class="card" id="rks-trend"></section>
      </div><div class="overview-secondary"><section class="card"><div class="section-header"><h3>难度统计</h3><small>点击数量查看成绩</small></div><table class="difficulty-table" aria-label="各难度 Clear、FC、AP 数量"><thead><tr><th scope="col">完成情况</th>${levels.map(level => `<th scope="col" data-level="${level}">${level}</th>`).join('')}</tr></thead><tbody>${[['Clear',data.cleared],['FC',data.fullCombo],['AP',data.phi]].map(([label, values]) => `<tr><th scope="row">${label}</th>${levels.map((level, index) => `<td><button class="stat-link" data-browse data-level="${level}" data-stat="${label}" aria-label="查看 ${level} ${label} 成绩">${label==='FC'&&data.unknownFc?.[index]>0?'≥ ':''}${Number(values?.[index]) || 0}</button></td>`).join('')}</tr>`).join('')}</tbody></table><small>Clear、FC、AP 分别统计，不相加作为总成绩数。</small></section><p class="local-note">统计来自本地存档。更新定数后可重新核对本地历史。</p></div></div>`;
  }
  function history(events, days) {
    return `<div class="section-header"><div><h2>每一次进步，都有迹可循</h2><p>${events.length} 个历史节点 · 本地日期</p></div><label>时间范围<select id="history-days">${[7,30,90,0].map(value => `<option value="${value}" ${days === value ? 'selected' : ''}>${value ? `${value} 天` : '全部'}</option>`).join('')}</select></label></div><div class="history-list">${events.map((event, index) => `<button class="history-row" data-browse data-history-index="${index}"><small>${esc(date(event))}</small><div><strong>${Number(event.newRks || 0).toFixed(4)} RKS</strong><span class="delta ${event.newRks < event.oldRks ? 'down' : ''}">${delta(event)}</span></div><div><small>${(event.changes || []).length} 项成绩变化 · 课题 ${Math.floor((event.challengeModeRank || 0)/100)} / ${(event.challengeModeRank || 0)%100}</small><span aria-hidden="true">›</span></div></button>`).join('') || '<div class="empty"><h3>这个范围内没有变化记录</h3><p>换一个时间范围，或同步后积累历史。</p></div>'}</div>`;
  }
  function eventSummary(event) {
    return `<article class="card event-summary"><small>RKS 变化</small><div><strong>${event.oldRks == null ? '首份记录' : Number(event.oldRks).toFixed(4)}</strong><span aria-hidden="true">→</span><strong>${Number(event.newRks || 0).toFixed(4)}</strong></div><p>${delta(event)} · ${event.newRks < event.oldRks ? '本次记录出现下降，历史如实保留。' : '记录实际变化，不从当前 RKS 反推过去。'}</p></article>`;
  }
  window.phigrosStudio = {imageFileName, filters, filterSummary, filterCount, searchToolbar, record, overview, history, eventSummary, date, formatDateTime, compactData};
})();
