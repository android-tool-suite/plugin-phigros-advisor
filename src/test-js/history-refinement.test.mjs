import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
globalThis.window=globalThis;
for(const name of ['catalogs','rks','history','history-model','history-views','history-editor','sync-guard'])(0,eval)(readFileSync(new URL(`../web/${name}.js`,import.meta.url),'utf8'));
const H=phigrosHistory,V=phigrosHistoryViews,C=phigrosCatalogs,G=phigrosSyncGuard;
const cat=(code,constants)=>({code,label:`v${code}`,revision:'a'.repeat(64),sourceRef:'b'.repeat(40),songs:constants.map((c,i)=>({id:`s${i}`,title:`Song ${i}`,constants:[0,0,c,0]}))});
const record=(id='s0',accuracy=98)=>({id,title:id,level:'IN',score:980000,accuracy,fc:null});
const save=(version,rs=[record()],day=1,officialRks=null)=>({profile:{gameVersion:version,saveUpdatedAt:`2026-09-${String(day).padStart(2,'0')}T00:00:00Z`,officialRks,objectId:'fixture'},records:rs});
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('rechecking preserves an upload origin, timestamp and anchored rollback without labeling ordinary history',()=>{
  const store=C.create([cat(154,[15])]),before=save(154,[record()],1),after=save(154,[record('s0',96)],2);
  const first=H.event(null,before,store),upload={...H.event(before,after,store),origin:'upload',baseline:before},events=H.append([first],upload);
  const rebuilt=H.recheck(events,store).events;
  assert.equal(rebuilt.length,2);assert.equal(rebuilt[0].origin,'upload');assert.equal(rebuilt[0].timestamp,upload.timestamp);assert.equal(rebuilt[1].origin,undefined);
  assert.deepEqual(H.append(rebuilt,rebuilt[0]),rebuilt);assert.deepEqual(H.recheck(rebuilt,store).events,rebuilt);
  assert.match(V.timeline(rebuilt,{mode:'all'}).html,/上传存档/);assert.doesNotMatch(V.timeline([first],{mode:'all'}).html,/上传存档/);
});

test('missing versions select oldest matching candidate; explicit versions and new charts constrain inference',()=>{
  const store=C.create([cat(153,[15]),cat(154,[15]),cat(155,[15,16]),cat(157,[15,16,17])]);
  const inferred=H.inferVersions([save(null),save(null,[record(),record('s1')]),save(157,[record(),record('s1'),record('s2')])],store);
  assert.deepEqual(inferred.map(s=>s.profile.gameVersion),[153,155,157]);
  assert.equal(H.inferVersions([save(154)],store)[0].profile.gameVersion,154);
  const stale=H.evaluate(save(153),store).snapshot.overall;
  assert.equal(H.inferVersions([save(null,[record(),record('s1')])],store,[stale])[0].profile.gameVersion,155,'new chart beats stale calculated RKS');
  assert.throws(()=>H.inferVersions([save(null,[record('unknown')])],store),/合法候选/);
  const changed=C.create([cat(153,[15]),cat(154,[16])]);
  assert.equal(H.inferVersions([save(null)],changed,[H.evaluate(save(154),changed).snapshot.overall])[0].profile.gameVersion,154);
});

test('legacy conversion preserves all raw facts and only actual anchors supply official RKS',()=>{
  const store=C.create([cat(153,[15]),cat(155,[15,16]),cat(157,[14.9,16,17])]);
  const inputs=[save(153),save(155,[record(),record('s1')],2),save(157,[record(),record('s1'),record('s2')],3)];
  const legacy=inputs.map((s,i)=>({timestamp:Date.parse(s.profile.saveUpdatedAt),saveTimestamp:s.profile.saveUpdatedAt,oldRks:i?H.evaluate(inputs[i-1],store).snapshot.overall:null,newRks:H.evaluate(s,store).snapshot.overall,changes:[{id:`s${i}`,title:`s${i}`,level:'IN',oldScore:null,newScore:980000,oldAccuracy:null,newAccuracy:98}]}));
  const latest=inputs[2];latest.profile.officialRks=H.evaluate(latest,store).snapshot.overall;
  const result=H.convertLegacy(legacy,store,latest);
  assert.equal(result.length,3);assert.deepEqual(result.map(e=>e.source.gameVersion),[157,155,153]);
  assert.equal(result[1].source.officialRks,null);approx(result[0].analysis.phases[0].delta,-.1*Math.pow(43/45,2)/30);
  assert.equal(H.recheck(result,store).report.changed,0);
  const dirty=structuredClone(result);dirty[0].analysisRevisions=[{analysis:{}}];dirty[0].legacy={};dirty[0].source.versionProvenance='old';dirty[0].rksSource='reconstructed';
  const cleaned=H.recheck(dirty,store).events;assert.equal(/analysisRevisions|versionProvenance|rksSource|"legacy"/.test(JSON.stringify(cleaned)),false);
  assert.deepEqual(H.recheck(cleaned,store).events,cleaned);
});

test('timeline projections filter unchanged fields, unknown FC and baseline, and keep known FC changes',()=>{
  const store=C.create([cat(154,[15])]),before=save(154),unknown=H.event(before,save(154,[{...record(),fc:true}],2),store);
  assert.equal(V.scoreChanges(unknown).length,0);assert.equal(V.timeline([unknown],{mode:'all',days:0}).events.length,0);
  const e=H.event(save(154,[{...record(),fc:false}]),save(154,[{...record(),score:990000,fc:true}],2),store);
  const html=V.detail(e,'all');assert.ok(html.includes('分数'));assert.ok(html.includes('FC 否 → 是'));assert.equal(html.includes('ACC'),false);assert.equal(html.includes('定数'),false);assert.equal(html.includes('RKS'),false);
  assert.equal(V.notice({analysis:{status:'verified'}}),'');assert.equal(V.notice({analysis:{status:'unverified'}}),'');
  const baseline=H.event(null,before,store);assert.equal(V.timeline([baseline],{days:0,mode:'all'}).events.length,0);
});

test('modern recheck fills missing numeric versions without persisting provenance or extra revisions',()=>{
  const store=C.create([cat(153,[15]),cat(155,[15,16])]),first=H.event(null,save(153),store),next=H.event(save(153),save(155,[record(),record('s1')],2),store);
  first.source.gameVersion=null;
  const result=H.recheck([next,first],store).events;
  assert.deepEqual(result.map(e=>e.source.gameVersion),[155,153]);
  assert.equal(H.recheck(result,store).report.changed,0);assert.equal(result.length,2);
});

test('recheck preserves confirmed FC evidence from a source save even when earlier history had unknown FC',()=>{
  const store=C.create([cat(154,[15])]),baseline=H.event(null,save(154,[record()]),store);
  const change=H.event(save(154,[{...record(),fc:false}]),save(154,[{...record(),fc:true}],2),store);
  const rebuilt=H.recheck([change,baseline],store).events;
  assert.deepEqual(rebuilt[0].rawChanges,change.rawChanges);assert.ok(V.detail(rebuilt[0],'all').includes('FC 否 → 是'));
  assert.deepEqual(H.recheck(rebuilt,store).events,rebuilt);
});

test('replacement pairs sort high to high with stable ties and their net contributions sum exactly',()=>{
  const row=(key,kind,rks,delta)=>({key,kind,old:{...record(key),rks},next:{...record(key),rks},delta});
  const rows=[row('e2','enter',16,.4),row('x1','exit',17,-.5),row('e1','enter',18,.6),row('x2','exit',15,-.3),row('stay','retained',19,.01)];
  const {pairs,remaining}=V.pairRows(rows);assert.deepEqual(pairs.map(p=>[p.enter.key,p.exit.key]),[['e1','x1'],['e2','x2']]);
  approx(pairs.reduce((s,p)=>s+p.delta,0)+remaining.reduce((s,p)=>s+p.delta,0),rows.reduce((s,r)=>s+r.delta,0));
  const tied=V.pairRows([row('b','enter',16,1),row('a','enter',16,1),row('z','exit',15,-1),row('y','exit',15,-1)]);
  assert.deepEqual(tied.pairs.map(p=>[p.enter.key,p.exit.key]),[['a','y'],['b','z']]);
});

test('RKS replacement details contain full separate chart names and original metrics without score changes',()=>{
  const old={...record('old'),title:'Original chart with a very long name',constant:15,accuracy:98,rks:14.5};
  const next={...record('new'),title:'New chart with an even longer name',constant:16,accuracy:99,rks:15.5,score:990000};
  const e={schemaVersion:2,changes:[],analysis:{status:'calculated',unexplained:null,phases:[{kind:'scores',delta:1/30,groups:[{afterLabel:'B27',delta:1/30,rows:[{key:'old|IN',kind:'exit',old,next:old,delta:-14.5/30},{key:'new|IN',kind:'enter',old:null,next,delta:15.5/30}]}]}]}};
  const html=V.detail(e,'push');assert.ok(html.includes(old.title));assert.ok(html.includes(next.title));assert.equal((html.match(/class="history-chart"/g)||[]).length,2);
  assert.ok(html.includes('原榜成员'));assert.ok(html.includes('98.0000%'));assert.ok(html.includes('14.50000000'));
  assert.equal(html.includes('分数'),false);assert.equal(html.includes('— →'),false);assert.equal(V.changedFields({...old,score:1},{...old,score:2},true).length,0);
});

test('timeline includes all dates without a time-range selector',()=>{
  const store=C.create([cat(154,[15])]),e=H.event(save(154),save(154,[record('s0',99)],2),store);
  e.timestamp=0;e.saveTimestamp='1970-01-01T00:00:00Z';
  const result=V.timeline([e]);assert.equal(result.events.length,1);assert.equal(result.html.includes('history-days'),false);
});

test('net zero contributions inside one cause still appear in the RKS timeline',()=>{
  const e={schemaVersion:2,previousSource:{},analysis:{officialDelta:0,phases:[{delta:0,groups:[{rows:[{delta:.01},{delta:-.01}]}]}]}};assert.equal(H.isPush(e),true);
});

test('catalog adjacency skips unavailable numbers and overview separates songs from charts',()=>{
  const store=C.create([cat(154,[15]),cat(155,[15,16]),cat(157,[14.9,16,17])]);
  assert.equal(C.previous(store,157),155);assert.equal(C.previous(store,154),null);
  const row=C.overview(store).find(r=>r.code===157);assert.equal(row.down,1);assert.equal(row.songs,1);assert.equal(row.added,1);
  const html=V.catalogControls(store,157,155,true,'changed',157);assert.ok(html.indexOf('基准版本')<html.indexOf('目标版本'));assert.ok(html.includes('当前存档'));assert.equal(html.includes('catalog-current'),false);assert.equal(html.includes('catalog-previous'),false);
});

test('identical named catalog aliases share one UI choice while keeping exact numeric calculations',()=>{
  const a=cat(148,[15]),b={...cat(149,[15]),label:a.label},c=cat(151,[16]),store=C.create([a,b,c]);
  assert.equal(C.displayVersions(store).length,2);assert.equal(store.versions.size,3);
  const html=V.catalogControls(store,149,148,false,'changed',149);
  assert.equal((html.match(/v148/g)||[]).length,1);assert.ok(html.includes('value="149" selected'));
  assert.equal(H.evaluate(save(149),store).catalog.code,149);
  assert.equal(C.overview(store).length,1);assert.equal(C.previousDistinct(store,151),149);
  const changed={...b,revision:'c'.repeat(64),songs:cat(149,[16]).songs};assert.equal(C.displayVersions(C.create([a,changed])).length,2,'same name with different chart constants must remain distinct');
});

test('raw-content guard rejects account/time conflicts and regression but allows constant-induced RKS drops',async()=>{
  const previous=save(155,[record()],1,15),next=save(157,[record()],2,14.9);assert.equal(await G.check(previous,next),'new');
  assert.equal(await G.check(previous,{...previous,records:[...previous.records].reverse()}),'duplicate');
  const account=structuredClone(next);account.profile.objectId='another';await assert.rejects(G.check(previous,account),/账号冲突/);
  const conflict=structuredClone(next);conflict.profile.saveUpdatedAt=previous.profile.saveUpdatedAt;await assert.rejects(G.check(previous,conflict),/内容冲突/);
  const regression=structuredClone(next);regression.records[0].accuracy=97;await assert.rejects(G.check(previous,regression),/回退/);
});
