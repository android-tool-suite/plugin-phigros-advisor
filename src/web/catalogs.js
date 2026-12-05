(() => {
  const levels = ['EZ','HD','IN','AT'];
  const normalize = id => String(id).replace(/\.0$/, '');
  const validate = value => {
    if (!value || !Number.isSafeInteger(value.code) || value.code <= 0 || typeof value.label !== 'string' || !/^[a-f0-9]{64}$/.test(value.revision) || !/^[a-f0-9]{40}$/.test(value.sourceRef) || !Array.isArray(value.songs) || !value.songs.length) throw Error('版本定数快照无效');
    const ids = new Set();
    for (const song of value.songs) {
      if (!song.id || ids.has(song.id) || !Array.isArray(song.constants) || song.constants.length !== 4 || song.constants.some(n => !Number.isFinite(n) || n < 0 || n > 20)) throw Error('定数表包含重复谱面或无效定数');
      ids.add(song.id);
    }
    return value;
  };
  const key = c => `${c.code}:${c.revision}`;
  const primarySource='Catrong/phi-plugin',secondarySource='7aGiven/Phigros_Resource';
  const sourceName=c=>c?.source||primarySource;
  function resolve(store,code){
    code=Number(code);
    if(!Number.isSafeInteger(code)||code<=0)return {catalog:null,exact:false};
    const matched=store.versions.has(code)?code:previous(store,code);
    return {catalog:store.versions.get(matched)||null,exact:matched===code};
  }
  function create(extra = []) {
    const versions = new Map(), snapshots = new Map();
    for (const c of [...(globalThis.phigrosCatalogBundle?.snapshots || []), ...extra]) {validate(c); snapshots.set(key(c),c); versions.set(c.code,c);}
    return {versions,snapshots};
  }
  function parse(raw, code, label, revision, sourceRef) {
    const lines = raw.replace(/^\uFEFF/,'').trim().split(/\r?\n/), header = lines.shift().split('\t');
    if (['id',...levels].some(k => !header.includes(k))) throw Error('定数表缺少必要列');
    const songs = lines.filter(Boolean).map(line => {
      const fields = line.split('\t'), field = k => fields[header.indexOf(k)] || '', id = normalize(field('id'));
      return {id,title:field('song') || id,composer:field('composer'),constants:levels.map(level => Number(field(level) || 0))};
    });
    if (songs.length <= 100) throw Error('定数表内容不完整');
    return validate({code,label,revision,sourceRef,songs});
  }
  function enrich(records, catalog, gameVersion=catalog?.code) {
    const songs = new Map((catalog?.songs || []).map(s => [s.id,s]));
    return records.map(record => {
      const song = songs.get(normalize(record.id)), index = levels.indexOf(record.level), constant = song?.constants[index];
      return {...record,id:normalize(record.id),title:song?.title && song.title !== song.id ? song.title : record.title || record.id,
        ...(song?.composer?{composer:song.composer}:{}),constant:constant > 0 ? constant : null,rksRule:gameVersion < 122 ? 'p1-b19' : 'p3-b27'};
    });
  }
  function diff(before, after) {
    const flatten = c => new Map((c?.songs || []).flatMap(song => song.constants.map((constant,i) => ({...song,level:levels[i],constant}))).filter(r => r.constant > 0).map(r => [r.id+'|'+r.level,r]));
    const a = flatten(before), b = flatten(after);
    return [...new Set([...a.keys(),...b.keys()])].map(id => {
      const old = a.get(id), next = b.get(id), delta = (next?.constant || 0)-(old?.constant || 0);
      return {...(next || old),before:old?.constant ?? null,after:next?.constant ?? null,delta,change:!old?'added':!next?'removed':delta>0?'up':delta<0?'down':'same'};
    }).sort((x,y) => Math.abs(y.delta)-Math.abs(x.delta) || x.id.localeCompare(y.id) || x.level.localeCompare(y.level));
  }
  function readGitHubTree(html,path,branch,pinnedRef=null) {
    for(const match of html.matchAll(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
      let data;try{data=JSON.parse(match[1]);}catch{continue;}
      const route=data?.payload?.codeViewTreeRoute;
      if(route?.path!==path||(pinnedRef?route.refInfo?.currentOid!==pinnedRef:route.refInfo?.name!==branch))continue;
      if(!/^[a-f0-9]{40}$/.test(route.refInfo.currentOid||'')||!Array.isArray(route.tree?.items)||route.tree.totalCount!==route.tree.items.length)throw Error('备用版本目录不完整');
      return {ref:route.refInfo.currentOid,items:route.tree.items};
    }
    throw Error('无法读取备用版本目录');
  }
  function directory(html,pinnedRef=null) {
    const {ref,items}=readGitHubTree(html,'resources/info/oldInfo','main',pinnedRef);
    const codes=items.filter(entry=>entry.contentType==='directory'&&/^[1-9]\d*$/.test(entry.name)).map(entry=>Number(entry.name));
    return {ref,codes};
  }
  async function updatePrimary(request,existing=[],pinnedRef=null) {
    const get = async url => {const response = await request(url,{deadlineMs:60000});if(response.status < 200 || response.status >= 300)throw Error(`定数源请求失败（HTTP ${response.status}），已保留本地数据`);return response;};
    let ref,codes;
    try {
      ref=pinnedRef||JSON.parse((await get('https://api.github.com/repos/Catrong/phi-plugin/git/ref/heads/main')).text).object?.sha;
      if(!/^[a-f0-9]{40}$/.test(ref || ''))throw Error('定数源提交无效');
      const entries=JSON.parse((await get(`https://api.github.com/repos/Catrong/phi-plugin/contents/resources/info/oldInfo?ref=${ref}`)).text);
      if(!Array.isArray(entries))throw Error('定数版本列表无效');
      codes=entries.filter(e=>e.type==='dir'&&/^[1-9]\d*$/.test(e.name)).map(e=>Number(e.name));
    }catch(apiError){
      try{({ref,codes}=directory((await get(`https://github.com/Catrong/phi-plugin/tree/${pinnedRef||'main'}/resources/info/oldInfo`)).text,pinnedRef));}
      catch(error){throw Error(`${apiError.message}；${error.message}`);}
    }
    if(!codes.length)throw Error('定数版本列表为空');
    const cached=new Map(existing.filter(c=>sourceName(c)===primarySource).map(c=>[c.code,c]));
    if(codes.length===cached.size&&codes.every(code=>cached.get(code)?.sourceRef===ref))return codes.sort((a,b)=>a-b).map(code=>cached.get(code));
    const metadataResponse=await get(`https://raw.githubusercontent.com/Catrong/phi-plugin/${ref}/resources/info/info.csv`);
    const metadataLines=metadataResponse.text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),metadataHeader=metadataLines.shift().split('\t');
    if(!metadataHeader.includes('id'))throw Error('曲目信息缺少 ID');
    const metadata=new Map(metadataLines.map(line=>{const parts=line.split('\t'),get=name=>parts[metadataHeader.indexOf(name)]||'';return [normalize(get('id')),{title:get('song'),composer:get('composer')}];}));
    const result = [];let cursor=0;
    await Promise.all(Array.from({length:4},async()=>{while(cursor<codes.length){const code=codes[cursor++],base=`https://raw.githubusercontent.com/Catrong/phi-plugin/${ref}/resources/info/oldInfo/${code}/`;
      const meta=JSON.parse((await get(base+'info.json')).text),response=await get(base+'change.csv');
      if(Number(meta.version_code)!==code)throw Error('存档版本与定数源版本不一致');
      const bytes=response.bytes || new TextEncoder().encode(response.text),revision=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      const catalog=parse(response.text,code,meta.version_label,revision,ref);
      catalog.source=primarySource;
      for(const song of catalog.songs){const info=metadata.get(song.id);if(song.title===song.id&&info?.title)song.title=info.title;if(!song.composer&&info?.composer)song.composer=info.composer;}
      result.push(catalog);
    }}));
    return result.sort((a,b)=>a.code-b.code);
  }
  function releaseCode(html,label){
    for(const match of html.matchAll(/<script\b[^>]*\bid=["']__NUXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/g)){
      const data=JSON.parse(match[1]);if(!Array.isArray(data))continue;
      const codes=new Set(data.filter(v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'version_name')&&Object.hasOwn(v,'version_code')).flatMap(v=>data[v.version_name]===label&&Number.isSafeInteger(data[v.version_code])&&data[v.version_code]>0?[data[v.version_code]]:[]));
      if(codes.size===1)return [...codes][0];
    }
    throw Error('补充源版本尚无可核实的存档编号');
  }
  async function updateSecondary(request,known=[],pinnedRef=null){
    const get=async (url,step,headers)=>{
      try {
        const response=await request(url,{deadlineMs:60000,...(headers?{headers}:{})});
        if(response.status<200||response.status>=300)throw Error(`HTTP ${response.status}`);
        return response;
      } catch(error) {
        throw Error(`${step}失败（${error.message}）`);
      }
    };
    let ref=pinnedRef;
    if(!ref){
      try {
        const response=await get('https://api.github.com/repos/7aGiven/Phigros_Resource/git/ref/heads/info','GitHub API 查询 info 分支');
        ref=JSON.parse(response.text).object?.sha;
        if(!/^[a-f0-9]{40}$/.test(ref||''))throw Error('GitHub API 返回的提交无效');
      } catch(apiError) {
        try {
          const response=await get('https://github.com/7aGiven/Phigros_Resource/tree/info','读取 GitHub info 分支页');
          ref=readGitHubTree(response.text,'/','info').ref;
        } catch(pageError) {
          throw Error(`${apiError.message}；${pageError.message}`);
        }
      }
    }
    if(!/^[a-f0-9]{40}$/.test(ref||''))throw Error('补充定数源提交无效');
    const cached=known.find(c=>sourceName(c)===secondarySource&&c.sourceRef===ref);if(cached)return [cached];
    const base=`https://raw.githubusercontent.com/7aGiven/Phigros_Resource/${ref}/`;
    const label=(await get(base+'version.txt','读取 GitHub version.txt')).text.trim();
    if(!/^\d+(?:\.\d+){1,3}$/.test(label))throw Error('补充定数源版本无效');
    const matches=known.filter(c=>c.label===label);
    const code=matches.length?Math.max(...matches.map(c=>c.code)):releaseCode((await get('https://www.taptap.cn/app/165287','查询 TapTap 版本编号',{'User-Agent':'Mozilla/5.0'})).text,label);
    const response=await get(base+'difficulty.tsv','下载 GitHub difficulty.tsv');
    const metadata=(await get(base+'info.tsv','下载 GitHub info.tsv')).text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    const info=new Map(metadata.map(line=>{const [id,title,composer]=line.split('\t');return [normalize(id),{title,composer}];}));
    const rows=response.text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(line=>{const fields=line.split('\t');if(fields.length<2||fields.length>5)throw Error('补充定数表列数无效');while(fields.length<5)fields.push('0');return fields.join('\t');});
    const bytes=response.bytes||new TextEncoder().encode(response.text),revision=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const catalog=parse('id\tEZ\tHD\tIN\tAT\n'+rows.join('\n'),code,label,revision,ref);catalog.source=secondarySource;
    for(const song of catalog.songs){const m=info.get(song.id);if(m?.title)song.title=m.title;if(m?.composer)song.composer=m.composer;}
    return [catalog];
  }
  async function update(request,existing=[],{primaryRef=null,secondaryRef=null}={}){
    const warnings=[],result=new Map(existing.map(c=>[c.code,c]));let successes=0;
    try{for(const c of await updatePrimary(request,existing,primaryRef))result.set(c.code,c);successes++;}catch(error){warnings.push(`${primarySource}：${error.message}`);}
    try{for(const c of await updateSecondary(request,[...result.values()],secondaryRef))if(!result.has(c.code)||sourceName(result.get(c.code))===secondarySource)result.set(c.code,c);successes++;}catch(error){warnings.push(`${secondarySource}：${error.message}`);}
    if(!successes)throw Error(warnings.join('；')+'；已保留本地数据');
    const snapshots=[...result.values()].sort((a,b)=>a.code-b.code);snapshots.warnings=warnings;return snapshots;
  }
  const previous=(store,code)=>[...store.versions.keys()].filter(c=>c<code).sort((a,b)=>b-a)[0]??null;
  function displayVersions(store){
    const groups=[];
    for(const catalog of [...store.versions.values()].sort((a,b)=>a.code-b.code)){
      const last=groups.at(-1);
      if(last&&last.catalog.label===catalog.label&&last.catalog.revision===catalog.revision)last.codes.push(catalog.code);
      else groups.push({catalog,codes:[catalog.code]});
    }
    return groups;
  }
  function previousDistinct(store,code){
    const current=store.versions.get(code);
    return [...store.versions.values()].filter(c=>c.code<code&&!(c.label===current?.label&&c.revision===current?.revision)).sort((a,b)=>b.code-a.code)[0]?.code??null;
  }
  function overview(store) {
    return displayVersions(store).flatMap(({catalog:c})=>{
      const before=store.versions.get(previousDistinct(store,c.code));if(!before)return [];
      const rows=diff(before,c),oldSongs=new Set(before.songs.map(s=>s.id));
      return [{code:c.code,label:c.label,before:before.code,beforeLabel:before.label,up:rows.filter(r=>r.change==='up').length,down:rows.filter(r=>r.change==='down').length,added:rows.filter(r=>r.change==='added').length,removed:rows.filter(r=>r.change==='removed').length,songs:c.songs.filter(s=>!oldSongs.has(s.id)).length}];
    });
  }
  globalThis.phigrosCatalogs={create,validate,key,parse,enrich,diff,previous,resolve,sourceName,displayVersions,previousDistinct,overview,directory,releaseCode,update};
})();
