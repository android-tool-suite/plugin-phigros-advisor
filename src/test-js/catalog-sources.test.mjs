import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
globalThis.window=globalThis;
for(const name of ['catalogs','rks','history','history-views'])(0,eval)(readFileSync(new URL(`../web/${name}.js`,import.meta.url),'utf8'));
const C=phigrosCatalogs,H=phigrosHistory;
const primaryRef='a'.repeat(40),secondaryRef='b'.repeat(40);
const catalog=(code,constant=15)=>({code,label:`Version ${code}`,sourceRef:primaryRef,revision:String(constant).padEnd(64,'a'),songs:[{id:'song',title:'Song',constants:[1,4,constant,0]}]});
const save=code=>({profile:{gameVersion:code,officialRks:1,saveUpdatedAt:'2026-10-23T14:00:00Z'},records:[{id:'song',level:'IN',score:1000000,accuracy:100,fc:true}]});
const page=(label,code)=>`<script type="application/json" id="__NUXT_DATA__">${JSON.stringify([null,{version_name:2,version_code:3},label,code])}</script>`;
function transport({failPrimary=false,failSecondary=false,secondaryCode=260,secondaryLabel='9.2.3',badSecondary=false}={}){
  const calls=[];
  const request=async(url,options)=>{
    calls.push({url,options});let text;
    if(failPrimary&&url.includes('Catrong/phi-plugin'))return {status:503,text:''};
    if(failSecondary&&url.includes('7aGiven/Phigros_Resource'))return {status:502,text:''};
    if(url.includes('/git/ref/'))text=JSON.stringify({object:{sha:url.includes('7aGiven')?secondaryRef:primaryRef}});
    else if(url.includes('/contents/'))text=JSON.stringify([{name:'250',type:'dir'}]);
    else if(url.endsWith('info.json'))text=JSON.stringify({version_code:250,version_label:'9.2.2'});
    else if(url.endsWith('/info.csv'))text='id\tsong\tcomposer\n'+Array.from({length:101},(_,i)=>`s${i}\tPrimary ${i}\tArtist`).join('\n');
    else if(url.endsWith('change.csv'))text='id\tEZ\tHD\tIN\tAT\n'+Array.from({length:101},(_,i)=>`s${i}\t1\t4\t15\t0`).join('\n');
    else if(url.endsWith('version.txt'))text=secondaryLabel+'\n';
    else if(url.startsWith('https://www.taptap.cn/'))text=page(secondaryLabel,secondaryCode);
    else if(url.endsWith('info.tsv'))text=Array.from({length:101},(_,i)=>`s${i}\tSupplement ${i}\tComposer`).join('\n');
    else if(url.endsWith('difficulty.tsv'))text=badSecondary?'bad\tNaN':Array.from({length:101},(_,i)=>`s${i}.0\t1\t4\t16`).join('\n');
    else throw Error('Unexpected URL: '+url);
    return {status:200,text,bytes:new TextEncoder().encode(text)};
  };
  return {request,calls};
}
test('missing versions choose the closest older catalog, never a newer catalog or an unknown version',()=>{
  const store=C.create([catalog(140),catalog(150),catalog(170)]),original=save(160),copy=structuredClone(original),value=H.evaluate(original,store);
  assert.equal(value.catalog.code,150);assert.equal(value.snapshot.rule.id,'p3-b27');assert.equal(value.analysis.catalogFallback,true);
  assert.equal(value.analysis.status,'estimated','matching official RKS does not establish an exact catalog');assert.deepEqual(original,copy);
  for(const version of [null,undefined,0,-1,1,139,NaN])assert.equal(C.resolve(store,version).catalog,null);
  assert.equal(C.resolve(store,150).exact,true);assert.equal(H.evaluate(save(139),store).snapshot,null);
});
test('a fallback across the scoring-rule boundary uses the save rule and leaves unmapped charts unknown',()=>{
  const store=C.create([catalog(121)]),value=H.evaluate(save(122),store);
  assert.equal(value.snapshot.rule.id,'p3-b27');assert.equal(value.records[0].rksRule,'p3-b27');assert.equal(value.snapshot.overall,1);
  const missing=save(122);missing.records.push({...missing.records[0],id:'new-song'});
  const result=H.evaluate(missing,store);assert.equal(result.analysis.status,'missing-charts');assert.equal(result.snapshot,null);assert.equal(result.records[1].constant,null);assert.equal(result.analysis.catalogFallback,true);
});
test('exact catalogs arriving later replace estimates without changing the original history evidence',()=>{
  const store=C.create([catalog(150)]),original=save(160),event=H.event(null,original,store),raw=structuredClone(event.rawChanges);
  assert.match(phigrosHistoryViews.notice({analysis:event.analysis.after}),/暂用 Version 150（150）定数估算/);
  assert.match(phigrosHistoryViews.detail(event,'push'),/当前节点.*暂用/);
  const result=H.recheck([event],C.create([catalog(150),catalog(160)])),next=result.events[0];
  assert.equal(next.analysis.after.status,'verified');assert.equal(next.analysis.after.catalogFallback,false);assert.deepEqual(next.rawChanges,raw);assert.deepEqual(next.source,event.source);assert.equal(next.timestamp,event.timestamp);assert.equal(next.saveTimestamp,event.saveTimestamp);
  assert.equal(phigrosHistoryViews.notice({analysis:next.analysis.after}),'');
});
test('supplemental catalogs map the published version to a numeric code and pin their data to one commit',async()=>{
  const {request,calls}=transport(),snapshots=await C.update(request);
  assert.deepEqual(snapshots.map(c=>c.code),[250,260]);assert.deepEqual(snapshots.warnings,[]);
  const supplement=snapshots[1];assert.equal(supplement.label,'9.2.3');assert.equal(supplement.source,'7aGiven/Phigros_Resource');assert.equal(supplement.sourceRef,secondaryRef);
  assert.equal(supplement.songs[0].id,'s0');assert.equal(supplement.songs[0].title,'Supplement 0');assert.deepEqual(supplement.songs[0].constants,[1,4,16,0]);
  assert.ok(calls.filter(c=>c.url.includes('raw.githubusercontent.com/7aGiven')).every(c=>c.url.includes(secondaryRef)));
  assert.equal(calls.find(c=>c.url.includes('www.taptap.cn')).options.headers['User-Agent'],'Mozilla/5.0');
  const cached=transport();await C.update(cached.request,snapshots);assert.equal(cached.calls.some(c=>c.url.includes('www.taptap.cn')||c.url.endsWith('difficulty.tsv')),false);
});
test('known version labels avoid an extra discovery request and the primary catalog wins same-version conflicts',async()=>{
  const {request,calls}=transport({secondaryLabel:'9.2.2'}),snapshots=await C.update(request);
  assert.deepEqual(snapshots.map(c=>c.code),[250]);assert.equal(snapshots[0].source,'Catrong/phi-plugin');assert.equal(snapshots[0].songs[0].constants[2],15);
  assert.equal(calls.some(c=>c.url.includes('www.taptap.cn')),false);
});
test('an API quota error uses the public info branch page and keeps all supplemental files pinned',async()=>{
  const {request,calls}=transport();
  const files=['version.txt','difficulty.tsv','info.tsv'].map(name=>({name,contentType:'file'}));
  const branchPage=(name,ref)=>`<script type="application/json">${JSON.stringify({payload:{codeViewTreeRoute:{path:'/',refInfo:{name,currentOid:ref},tree:{items:files,totalCount:files.length}}}})}</script>`;
  async function refresh(branch,ref){
    return C.update(async(url,options)=>{
      if(url==='https://api.github.com/repos/7aGiven/Phigros_Resource/git/ref/heads/info')return {status:403,text:'API rate limit exceeded'};
      if(url==='https://github.com/7aGiven/Phigros_Resource/tree/info')return {status:200,text:branchPage(branch,ref)};
      return request(url,options);
    });
  }
  const snapshots=await refresh('info',secondaryRef);
  assert.deepEqual(snapshots.warnings,[]);
  assert.deepEqual(snapshots.map(c=>c.code),[250,260]);
  assert.equal(snapshots[1].sourceRef,secondaryRef);
  assert.deepEqual(calls.filter(c=>c.url.includes('raw.githubusercontent.com/7aGiven')).map(c=>c.url),['version.txt','difficulty.tsv','info.tsv'].map(file=>`https://raw.githubusercontent.com/7aGiven/Phigros_Resource/${secondaryRef}/${file}`));
  const invalid=await refresh('master',primaryRef);
  assert.deepEqual(invalid.map(c=>c.code),[250]);
  assert.match(invalid.warnings[0],/GitHub API 查询 info 分支失败（HTTP 403）.*无法读取备用版本目录/);
});
test('a TapTap lookup error identifies the failed step and retains the cached supplemental table',async()=>{
  const old={...catalog(240),source:'7aGiven/Phigros_Resource'};
  const {request}=transport();
  const snapshots=await C.update((url,options)=>url.includes('www.taptap.cn')?{status:403,text:''}:request(url,options),[old]);
  assert.deepEqual(snapshots.map(c=>c.code),[240,250]);
  assert.equal(snapshots[0],old);
  assert.match(snapshots.warnings[0],/查询 TapTap 版本编号失败（HTTP 403）/);
});
test('each source fails independently and invalid or failed refreshes preserve the cached catalogs',async()=>{
  const old=catalog(240),secondaryOnly=await C.update(transport({failPrimary:true}).request,[old]);
  assert.deepEqual(secondaryOnly.map(c=>c.code),[240,260]);assert.equal(secondaryOnly[0],old);assert.match(secondaryOnly.warnings[0],/Catrong/);
  const primaryOnly=await C.update(transport({failSecondary:true}).request,secondaryOnly);
  assert.deepEqual(primaryOnly.map(c=>c.code),[240,250,260]);assert.equal(primaryOnly[2],secondaryOnly[1]);assert.match(primaryOnly.warnings[0],/7aGiven/);
  const invalid=await C.update(transport({badSecondary:true}).request);assert.deepEqual(invalid.map(c=>c.code),[250]);assert.equal(invalid.warnings.length,1);
  await assert.rejects(C.update(transport({failPrimary:true,failSecondary:true}).request,[old]),/已保留本地数据/);assert.equal(old.code,240);
});
test('version discovery rejects unrelated, ambiguous or malformed release data',()=>{
  assert.equal(C.releaseCode(page('9.2.3',260),'9.2.3'),260);
  for(const html of [page('9.2.2',250),page('9.2.3',0),page('9.2.3','260'),'<html>captcha</html>'])assert.throws(()=>C.releaseCode(html,'9.2.3'),/可核实/);
  const ambiguous='<script id="__NUXT_DATA__">'+JSON.stringify([null,{version_name:2,version_code:3},'9.2.3',260,{version_name:2,version_code:5},261])+'</script>';
  assert.throws(()=>C.releaseCode(ambiguous,'9.2.3'),/可核实/);
});
