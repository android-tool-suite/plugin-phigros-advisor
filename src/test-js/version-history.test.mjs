import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
globalThis.window=globalThis;
for(const name of ['catalogs','rks','history','history-model','history-views','history-editor','zip'])(0,eval)(readFileSync(new URL(`../web/${name}.js`,import.meta.url),'utf8'));
const H=phigrosHistory,C=phigrosCatalogs;
const catalog=(code,constants,revision='a')=>({code,label:String(code),revision:revision.repeat(64),sourceRef:'b'.repeat(40),songs:constants.map((constant,i)=>({id:`song${String(i).padStart(2,'0')}`,title:`Song ${i}`,constants:[0,0,constant,0]}))});
const records=constants=>constants.map((c,i)=>({id:`song${String(i).padStart(2,'0')}`,title:`Song ${i}`,level:'IN',score:980000,accuracy:98,fc:false}));
const save=(version,rs,date='2026-09-05T13:17:17.001Z',official=null)=>({profile:{gameVersion:version,saveUpdatedAt:date,officialRks:official},records:rs});
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('version selection preserves numeric identity, handles missing tables and legitimate official zero',()=>{
  const a=catalog(148,[15]),b={...catalog(149,[16]),label:a.label},store=C.create([a,b]);
  assert.notEqual(H.evaluate(save(148,records([15])),store).snapshot.overall,H.evaluate(save(149,records([15])),store).snapshot.overall);
  const fallback=H.evaluate(save(150,records([15]),undefined,0),store);
  assert.equal(fallback.catalog.code,149);assert.equal(fallback.analysis.catalogFallback,true);assert.equal(fallback.analysis.status,'mismatch');
  assert.equal(H.evaluate(save(147,records([15])),store).analysis.status,'missing-catalog');
  assert.equal(H.evaluate(save(148,[],undefined,0),store).analysis.status,'verified');
  assert.equal(H.evaluate(save(148,[{...records([15])[0],id:'unknown'}]),store).snapshot,null);
});

test('legacy P1+B19 and modern P3+B27 use different denominators and the 70 percent boundary',()=>{
  const rs=Array.from({length:30},(_,i)=>({id:String(i),level:'IN',constant:15,accuracy:100,score:1000000}));
  approx(phigrosRks.calculate(rs,'p1-b19').overall,15);approx(phigrosRks.calculate(rs,'p3-b27').overall,15);
  approx(phigrosRks.calculate(rs.slice(0,1),'p1-b19').overall,1.5);approx(phigrosRks.calculate(rs.slice(0,1),'p3-b27').overall,1);
  assert.equal(phigrosRks.chart(69.999,18),0);approx(phigrosRks.chart(70,18),2);
});

test('catalog change is counted in both occupied roles and contributions add up',()=>{
  const constants=Array(30).fill(15),store=C.create([catalog(153,constants),catalog(154,[15.3,...constants.slice(1)])]);
  const rs=records(constants).map(r=>({...r,score:1000000,accuracy:100}));
  const e=H.event(save(153,rs),save(154,rs),store);
  approx(e.analysis.phases[0].delta,.02);approx(e.analysis.phases[2].delta,0);
  for(const p of e.analysis.phases)approx(p.groups.reduce((s,g)=>s+g.delta,0),p.delta);
  assert.equal(H.isPush(e),true);
});

test('entry, exit and retained improvement are explained without losing P3 overlap',()=>{
  const constants=[17,...Array(29).fill(16)],store=C.create([catalog(154,constants)]),rs=records(constants);
  rs[0].accuracy=70;
  const next=rs.map((r,i)=>i===0?{...r,accuracy:100,score:1000000}:i===1?{...r,accuracy:99}:r);
  const e=H.event(save(154,rs),save(154,next),store),groups=e.analysis.phases[2].groups;
  assert.ok(groups[0].rows.some(r=>r.key==='song00|IN'&&r.kind==='enter'));
  assert.ok(groups[1].rows.some(r=>r.kind==='enter'));assert.ok(groups[1].rows.some(r=>r.kind==='exit'));assert.ok(groups[1].rows.some(r=>r.kind==='retained'));
  const entrant=groups[1].rows.find(r=>r.key==='song00|IN');
  assert.equal(entrant.old.accuracy,70,'an unranked prior result remains visible');assert.equal(entrant.oldRank,null);assert.equal(entrant.oldContribution,0);
  approx(groups.reduce((s,g)=>s+g.delta,0),e.newRks-e.oldRks);
});

test('zero net version/score cancellation stays in push timeline; pure score/FC changes do not',()=>{
  const old=[16.8,...Array(29).fill(16)],next=[16.6,...Array(29).fill(16)],store=C.create([catalog(153,old),catalog(154,next)]),rs=records(old);
  const improved=rs.map((r,i)=>i===0?{...r,accuracy:55+43*Math.sqrt(16.8/16.6)}:r);
  const e=H.event(save(153,rs),save(154,improved),store);approx(e.oldRks,e.newRks);assert.equal(H.isPush(e),true);
  const fc=H.event(save(153,rs),save(153,rs.map((r,i)=>i===0?{...r,score:990000,fc:true}:r)),store);
  assert.equal(H.isPush(fc),false);assert.equal(fc.changes.length,1);
});

test('rule migration is separate from constants and scores',()=>{
  const constants=Array(30).fill(15),store=C.create([catalog(121,constants),catalog(122,constants)]),rs=records(constants);
  const e=H.event(save(121,rs),save(122,rs),store);approx(e.analysis.phases[0].delta,0);approx(e.analysis.phases[2].delta,0);assert.notEqual(e.analysis.phases[1].delta,0);
});

test('recheck repairs missing or revised catalogs, preserves raw evidence and is idempotent',()=>{
  const rs=records([15]),good=C.create([catalog(154,[15])]),official=H.evaluate(save(154,rs),good).snapshot.overall;
  const initial=H.event(null,save(154,rs,undefined,official),C.create());
  const result=H.recheck([initial],good);assert.equal(result.report.resolved,1);assert.equal(result.events[0].analysis.after.status,'verified');
  assert.deepEqual(result.events[0].rawChanges,initial.rawChanges);assert.deepEqual(result.events[0].source,initial.source);
  assert.equal(H.recheck(result.events,good).report.changed,0);
  const wrong=C.create([catalog(154,[14],'c')]),bad=H.recheck(result.events,wrong);
  assert.equal(bad.events[0].analysis.after.status,'mismatch');assert.equal(bad.events.length,1);assert.equal(bad.events[0].analysis.phases.length,0);
});

test('official mismatch uses 0.0001 tolerance and residual is never forced to zero',()=>{
  const store=C.create([catalog(154,[15])]),rs=records([15]),calculated=H.evaluate(save(154,rs),store).snapshot.overall;
  assert.equal(H.evaluate(save(154,rs,undefined,calculated+.00009),store).analysis.status,'verified');
  assert.equal(H.evaluate(save(154,rs,undefined,calculated+.00011),store).analysis.status,'mismatch');
  const e=H.event(save(154,rs,undefined,calculated),save(154,rs,undefined,calculated+.01),store);approx(e.analysis.unexplained,.01);assert.equal(H.isPush(e),true);
});

test('history keeps removals, declines, unknown FC, duplicates and more than 365 nodes correctly',()=>{
  const store=C.create([catalog(154,[15,14])]),rs=records([15,14]),first=H.event(null,save(154,rs),store);
  const changed=H.event(save(154,rs),save(154,[{...rs[0],accuracy:90,fc:null}],'2026-09-06T00:00:00Z'),store);
  assert.equal(changed.changes.length,2);assert.equal(changed.changes[0].newFc,null);
  const result=H.recheck([changed,first],store);assert.equal(result.events.length,2);assert.equal(result.events[0].analysis.status,'calculated');
  assert.equal(H.append([first],first).length,1);assert.equal(H.append(Array(366).fill(first),changed).length,367);
  assert.equal(H.isPush(first),false);
  const broken=structuredClone(changed);broken.rawChanges[0].old.score=1;assert.throws(()=>H.recheck([broken,first],store),/不连续/);
});

test('catalog differences include add/remove/up/down and parsing supports both schemas',()=>{
  const rows=Array.from({length:101},(_,i)=>`s${i}\t${i===0?'15':'14'}\t0\t0\t0`).join('\n');
  const a=C.parse('id\tEZ\tHD\tIN\tAT\n'+rows,153,'a','a'.repeat(64),'b'.repeat(40));
  const full='id\tsong\tcomposer\tEZ\tHD\tIN\tAT\n'+Array.from({length:101},(_,i)=>`s${i}\tTitle\tArtist\t${i===0?'16':'13'}\t0\t0\t0`).join('\n');
  const b=C.parse(full,154,'b','c'.repeat(64),'b'.repeat(40));b.songs.pop();b.songs.push({id:'new',constants:[3,0,0,0]});
  assert.deepEqual(new Set(C.diff(a,b).map(r=>r.change)),new Set(['added','removed','up','down']));
  assert.throws(()=>C.parse('id\tIN\ns\t15',155,'bad','c'.repeat(64),'b'.repeat(40)),/必要列/);
});

test('local-time rendering converts UTC across day boundaries and escapes titles',()=>{
  assert.equal(H.date('2026-09-05T13:17:17.001Z','Asia/Shanghai'),'2026/09/05 21:17:17');
  assert.equal(H.date('2026-07-21T16:56:09.540Z','Asia/Shanghai'),'2026/07/22 00:56:09');
  const store=C.create([catalog(154,[15])]),base=save(154,records([15]));
  const first=H.event(null,base,store),e=H.event(base,save(154,[{...records([15])[0],score:990000,title:'<script>x</script>'}]),store);
  assert.ok(phigrosHistoryViews.detail(e,'all').includes('&lt;script&gt;'));assert.equal(phigrosHistoryViews.timeline([first],{days:0,mode:'all'}).events.length,0);assert.equal(phigrosHistoryViews.timeline([first],{days:0,mode:'push'}).events.length,0);
});

test('ZIP produced by the plugin passes an independent standard reader',()=>{
  const bytes=phigrosZip.write(new Map([['records.json',new TextEncoder().encode('{"ok":true}')]]));
  const result=spawnSync('python',['-c','import sys,io,zipfile,json; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; assert json.loads(z.read("records.json"))["ok"] is True'],{input:bytes,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
});

test('remote catalog refresh pins all files to one revision and rejects incomplete refreshes',async()=>{
  const sha='d'.repeat(40),urls=[];
  const tsv='id\tEZ\tHD\tIN\tAT\n'+Array.from({length:101},(_,i)=>`s${i}\t1\t4\t15\t0`).join('\n');
  const request=async url=>{urls.push(url);const text=url.includes('/git/ref/')?JSON.stringify({object:{sha}}):url.includes('/contents/')?JSON.stringify([{type:'dir',name:'154'}]):url.endsWith('info.json')?JSON.stringify({version_code:154,version_label:'3.20.0'}):tsv;return {status:200,text,bytes:new TextEncoder().encode(text)};};
  const result=await C.update(request);assert.equal(result.length,1);assert.equal(result[0].sourceRef,sha);assert.ok(urls.filter(u=>u.includes('raw.githubusercontent')).every(u=>u.includes(sha)));
  await assert.rejects(C.update(async url=>url.endsWith('change.csv')?{status:503,text:''}:request(url)),/已保留本地数据/);
});

test('public directory fallback handles API rate limiting without using a floating revision',async()=>{
  const ref='e'.repeat(40),route={path:'resources/info/oldInfo',refInfo:{name:'main',currentOid:ref},tree:{totalCount:1,items:[{name:'154',contentType:'directory'}]}};
  const html=`<script type="application/json">${JSON.stringify({payload:{codeViewTreeRoute:route}})}</script>`;
  assert.deepEqual(C.directory(html),{ref,codes:[154]});
  assert.throws(()=>C.directory(html.replace('"totalCount":1','"totalCount":2')),/不完整/);
  const calls=[],tsv='id\tEZ\tHD\tIN\tAT\n'+Array.from({length:101},(_,i)=>`s${i}\t1\t4\t15\t0`).join('\n');
  const result=await C.update(async url=>{
    calls.push(url);if(url.startsWith('https://api.github.com'))return {status:403,text:'rate limit'};
    const text=url.startsWith('https://github.com/')?html:url.endsWith('info.json')?JSON.stringify({version_code:154,version_label:'3.20.0'}):tsv;
    return {status:200,text,bytes:new TextEncoder().encode(text)};
  });
  assert.equal(result[0].sourceRef,ref);assert.ok(calls.filter(url=>url.includes('raw.githubusercontent')).every(url=>url.includes(ref)));
});
