import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

globalThis.window=globalThis;
for(const file of ['rks','push-target-cache','presentation','studio'])(0,eval)(readFileSync(new URL('../web/'+file+'.js',import.meta.url),'utf8'));
const r=(id,constant,accuracy=96,score=950000)=>({id,title:id,level:'IN',constant,accuracy,score,fc:false});
const phi=[r('phi-1',18,100,1000000),r('phi-2',17.9,100,1000000),r('phi-3',17.8,100,1000000)];
const best=Array.from({length:27},(_,i)=>r('leader-'+i,16.5-i*.02));
const simulate=(records,candidate,accuracy)=>phigrosRks.calculate(records.map(record=>record.id===candidate.id?{...record,accuracy,score:accuracy===100?1000000:record.score}:record));
const entered=(snapshot,id)=>[...snapshot.best27,...snapshot.phi].some(record=>record.id===id);

test('effective ACC is the first four-decimal target that increases the exact overall RKS',()=>{
  const candidate=r('target',15.4,80),records=[...phi,...best,candidate],before=JSON.stringify(records),snapshot=phigrosRks.calculate(records);
  const target=phigrosRks.effectiveTarget(candidate,snapshot);
  assert.equal(target.status,'ready');assert.equal(target.inBoard,false);assert.equal(target.route,'best');
  assert.ok(simulate(records,candidate,target.targetAccuracy).overall>snapshot.overall);
  assert.equal(simulate(records,candidate,Number((target.targetAccuracy-.0001).toFixed(4))).overall,snapshot.overall);
  assert.equal(JSON.stringify(records),before);
});
test('equal-RKS membership changes are not an exact RKS increase, regardless of identity order',()=>{
  const peers=Array.from({length:27},(_,i)=>r('z-'+i,12,80));
  const first=r('a-target',12,70),last=r('zz-target',12,70);
  for(const candidate of [first,last]){
    const records=[...phi,...peers,candidate],snapshot=phigrosRks.calculate(records);
    const target=phigrosRks.effectiveTarget(candidate,snapshot);
    assert.equal(target.targetAccuracy,80.0001);
    assert.equal(simulate(records,candidate,80).overall,snapshot.overall);
    assert.ok(simulate(records,candidate,target.targetAccuracy).overall>snapshot.overall);
  }
  assert.equal(entered(simulate([...phi,...peers,first],first,80),'a-target'),true);
});
test('each existing contributor uses its current ACC, including Phi-only members',()=>{
  const records=[...phi,...best],snapshot=phigrosRks.calculate(records);
  for(const member of [...snapshot.best27,...snapshot.phi]){
    const target=phigrosRks.effectiveTarget(member,snapshot);
    assert.equal(target.inBoard,true);assert.equal(target.targetAccuracy,member.accuracy);assert.equal(target.route,'current');
  }
  const lowAp=r('low-ap',10,100,1000000),high=Array.from({length:30},(_,i)=>r('high-'+i,18,99));
  const separate=phigrosRks.calculate([...high,lowAp]);
  assert.equal(separate.best27.some(record=>record.id===lowAp.id),false);
  assert.equal(phigrosRks.effectiveTarget(lowAp,separate).targetAccuracy,100);
});
test('incomplete boards start at 70 ACC and legacy rules use their actual B20 slots',()=>{
  assert.equal(phigrosRks.effectiveTarget(r('new',2,50),phigrosRks.calculate([r('one',10)])).targetAccuracy,70);
  const old=phigrosRks.calculate([phi[0],...best],'p1-b19');
  const candidate=r('legacy',15.9,70),target=phigrosRks.effectiveTarget(candidate,old);
  assert.equal(target.boardSize,20);
  const withCandidate=phigrosRks.calculate([...old.records,candidate],'p1-b19');
  assert.equal(phigrosRks.effectiveTarget(candidate,withCandidate).targetAccuracy,target.targetAccuracy);
});
test('AP can provide exact growth through Phi when Best is unreachable; equal maxima cannot grow either sum',()=>{
  const high=Array.from({length:30},(_,i)=>r('high-'+i,18,99));
  const candidate=r('low',10,90),target=phigrosRks.effectiveTarget(candidate,phigrosRks.calculate([...high,candidate]));
  assert.equal(target.route,'phi');assert.equal(target.targetAccuracy,100);
  assert.equal(phigrosRks.effectiveTarget(candidate,phigrosRks.calculate([...phi,...high,candidate])).status,'impossible');
  assert.equal(phigrosRks.effectiveTarget({...candidate,constant:null},phigrosRks.calculate(high)).status,'unavailable');
  const ties=Array.from({length:30},(_,i)=>r('z-ap-'+i,18,100,1000000)),equal=r('a-equal',18,70),records=[...ties,equal],snapshot=phigrosRks.calculate(records);
  assert.equal(entered(simulate(records,equal,100),equal.id),true);
  assert.equal(simulate(records,equal,100).overall,snapshot.overall);
  assert.equal(phigrosRks.effectiveTarget(equal,snapshot).status,'impossible');
});
test('exact RKS can grow even when the next two-decimal display change is unreachable',()=>{
  const peers=Array.from({length:27},(_,i)=>r('near-perfect-'+i,17,99.9999)),candidate=r('target',17,80);
  const records=[...phi,...peers,candidate],snapshot=phigrosRks.calculate(records),target=phigrosRks.effectiveTarget(candidate,snapshot);
  assert.equal(target.status,'ready');assert.equal(target.targetAccuracy,100);
  const result=simulate(records,candidate,target.targetAccuracy);
  assert.ok(result.overall>snapshot.overall);assert.equal(result.overall.toFixed(2),snapshot.overall.toFixed(2));
  assert.equal(phigrosRks.pushTarget(candidate,records,snapshot).targetAccuracy,null);
  assert.equal(phigrosRks.canIncreaseRks(candidate,snapshot),true);
  const filter={levels:new Set(['IN']),grades:new Set(),onlyPush:true};
  assert.ok(phigrosPresentation.scores(records,filter,snapshot).some(record=>record.id===candidate.id));
});
test('pushable membership matches actual full-score growth on full and legacy boards',()=>{
  const cases=[
    [...phi,...best,r('candidate-best',15.4,80),r('zero-rks',16,65),r('cannot-grow',2,90)],
    [...Array.from({length:30},(_,i)=>r('high-'+i,18,99)),r('candidate-phi',10,90)],
    [...Array.from({length:30},(_,i)=>r('z-ap-'+i,18,100,1000000)),r('a-equal',18,70)],
    [r('incomplete',10),r('zero-rks',2,50)],
  ];
  for(const rule of ['p3-b27','p1-b19'])for(const records of cases){
    const before=JSON.stringify(records),snapshot=phigrosRks.calculate(records,rule);
    for(const record of snapshot.records){
      const perfect=phigrosRks.calculate(records.map(item=>phigrosRks.identity(item)===phigrosRks.identity(record)?{...item,accuracy:100,score:1000000}:item),rule);
      assert.equal(phigrosRks.canIncreaseRks(record,snapshot),perfect.overall>snapshot.overall,rule+' '+record.id);
    }
    assert.equal(JSON.stringify(records),before);
  }
});
test('unknown calculation inputs and already-maximal records cannot be classified as pushable',()=>{
  const record=r('candidate',15,90),snapshot=phigrosRks.calculate([record]);
  assert.equal(phigrosRks.canIncreaseRks(record,null),false);
  for(const candidate of [{...record,constant:null},{...record,accuracy:null},{...record,accuracy:NaN},{...record,accuracy:100},{...record,score:1000000}])assert.equal(phigrosRks.canIncreaseRks(candidate,snapshot),false);
});
test('all scores retain zero-RKS plays and rebuild an older display-target cache for every chart',async()=>{
  const low=r('low-accuracy',16,65),records=[...best,low],snapshot=phigrosRks.calculate(records);
  assert.equal(snapshot.sorted.length,best.length);assert.equal(phigrosRks.scoreList(snapshot).length,records.length);
  assert.equal(phigrosRks.scoreList(snapshot).at(-1).id,low.id);
  const cache=await phigrosPushCache.create(records,'fixture');assert.ok(Object.hasOwn(cache.targets,'low-accuracy|IN'));
  assert.equal(await phigrosPushCache.valid(cache,records,'fixture',await phigrosPushCache.fingerprint(records,'fixture')),true);
  assert.equal(await phigrosPushCache.valid({...cache,algorithm:'rks-versioned-push-2'},records,'fixture',cache.fingerprint),false);
});
test('all scores separate current results from both push targets; B30 places RKS in its heading',()=>{
  const candidate=r('<title>',15.4,96,965432),snapshot=phigrosRks.calculate([...phi,...best,candidate]);
  const html=phigrosStudio.record(candidate,'09','97.5000%',phigrosRks.effectiveTarget(candidate,snapshot)),summary=html;
  assert.match(summary,/score-points[^]*965,432/);assert.match(summary,/当前 ACC/);assert.match(summary,/单曲 RKS/);
  assert.match(summary,/score-push-targets[^]*score-push-heading">推分 ACC<[^]*score-push-values[^]*实际增长[^]*显示增长/);
  assert.ok(summary.indexOf('实际增长')<summary.indexOf('显示增长'));
  assert.match(summary,/data-score-layout="all"/);assert.match(summary,/&lt;title&gt;/);
  assert.match(summary,/score-heading[^]*score-result[^]*score-rks[^]*score-push-targets/);
  assert.match(summary,/score-current-accuracy[^]*96\.0000%/);
  const board=phigrosStudio.record(candidate,'09','97.5000%',null,'b30');
  assert.match(board,/data-score-layout="b30"/);assert.match(board,/score-heading[^]*score-rks[^]*score-result[^]*score-push-targets/);
  assert.match(board,/score-push-heading">推分 ACC</);assert.match(board,/显示增长/);assert.doesNotMatch(board,/实际增长|score-effective-accuracy/);
  assert.doesNotMatch(summary+board,/起效 ACC|显示 ACC|入B30ACC/);
  assert.doesNotMatch(html+board,/<details|<summary|完成情况|score-detail|综合 RKS 的精确值增加/);
  assert.match(html,/score-open song-history[^]*data-id="&lt;title&gt;"[^]*data-level="IN"/);assert.match(html,/查看谱面变化记录/);
});
