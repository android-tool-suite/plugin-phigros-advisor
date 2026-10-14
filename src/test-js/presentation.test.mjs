import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
globalThis.window=globalThis;
for(const file of ['rks','presentation']) (0,eval)(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'));
const read=file=>JSON.parse(readFileSync(new URL(`../test/resources/legacy/${file}`,import.meta.url),'utf8'));
const catalog=phigrosPresentation.catalog('id\ttitle\tcomposer\tartist\ta\tb\tc\td\tez\thd\tin\tat\nlow\tLow\t\t\t\t\t\t\t3\t8\t12\nmax\tMax\t\t\t\t\t\t\t4\t9\t15.5\t16.2\nbad\tBad\t\t\t\t\t\t\tNaN');
assert.equal(catalog.length,2);
assert.deepEqual(phigrosPresentation.charts(catalog,new Set(['IN','AT']),'').map(item=>item.constant),[16.2,15.5,12]);
assert.equal(phigrosPresentation.charts(catalog,new Set(['IN']),'low')[0].constant,12);
assert.equal(phigrosPresentation.charts(catalog,new Set(),'').length,0);
const credits=phigrosPresentation.catalog('id\ttitle\tcomposer\tartist\ta\tb\tc\td\tez\thd\tin\tat\ncredit\tSong\tComposer\t\t\t\t\t\t0\t0\t15.1\t0');
assert.equal(credits[0].composer,'Composer');
assert.equal(phigrosPresentation.charts(credits,new Set(['IN']),'credit')[0].composer,'Composer');
assert.equal(phigrosPresentation.charts(credits,new Set(['IN']),'composer').length,1);
assert.equal(phigrosPresentation.charts(catalog,new Set(['IN','AT']),'',{min:'15.5',max:'16.2'}).length,2);
assert.equal(phigrosPresentation.charts(catalog,new Set(['IN','AT']),'',{min:'17',max:'15'}).length,0);
assert.match(phigrosPresentation.constantRangeError({min:'17',max:'15'}),/最低定数/);
assert.match(phigrosPresentation.constantRangeError({min:'invalid'}),/数字/);
const filterRecords=[
  {id:'ap',title:'Perfect',level:'IN',constant:15.5,score:1000000,fc:false},
  {id:'fc',title:'Combo',level:'IN',constant:15.2,score:970000,fc:true},
  {id:'v',title:'Clear',level:'AT',constant:16.2,score:960000,fc:false},
  {id:'fail',title:'Failed',level:'IN',constant:15,score:600000,fc:false},
];
const filter={levels:new Set(['IN','AT']),query:'',grades:new Set(),onlyPush:false,min:'',max:''};
const expectedPresets={fc:['ap','fc'],'not-fc':['v','fail'],ap:['ap'],'not-ap':['fc','v','fail']};
for(const [id,expected] of Object.entries(expectedPresets)){
  const draft={...filter,grades:new Set(['F']),clear:true};phigrosPresentation.applyGradePreset(draft,id);
  assert.deepEqual(phigrosPresentation.scores(filterRecords,draft).map(r=>r.id),expected);
  assert.equal(draft.clear,false);
}
assert.deepEqual(phigrosPresentation.scores(filterRecords,{...filter,grades:new Set(['FC'])}).map(r=>r.id),['fc']);
assert.deepEqual(phigrosPresentation.scores(filterRecords,{...filter,grades:new Set(['Phi','V']),min:'15.5'}).map(r=>r.id),['ap','v']);
assert.deepEqual(phigrosPresentation.scores(filterRecords,{...filter,clear:true,levels:new Set(['IN'])}).map(r=>r.id),['ap','fc']);
assert.deepEqual(phigrosPresentation.scores(filterRecords,{...filter,query:'combo',max:'15.2'}).map(r=>r.id),['fc']);
const now=new Date(2026,8,16,12).getTime(),day=86400000;
const trendEvents=[{timestamp:now-day,newRks:15.8},{timestamp:now-3*day,newRks:15.9},{timestamp:now-35*day,newRks:15.5},{timestamp:now+day,newRks:16},{timestamp:now-2*day,newRks:'bad'},{timestamp:now-day,newRks:15.7},{timestamp:now,newRks:null}];
assert.deepEqual(phigrosPresentation.rksTrend(trendEvents,7,now).points.map(p=>p.value),[15.9,15.8]);
assert.equal(phigrosPresentation.rksTrend(trendEvents,30,now).points.length,2);
assert.equal(phigrosPresentation.rksTrend(trendEvents,30,now).points[0].event,trendEvents[1]);
assert.equal(phigrosPresentation.rksTrend(trendEvents,90,now).points.length,3);
assert.equal(phigrosPresentation.rksTrend(trendEvents,0,now).points[0].value,15.5);
assert.deepEqual(phigrosPresentation.rksTrend([],7,now).points,[]);
assert.equal(phigrosPresentation.rksTrend([{timestamp:now,newRks:0}],7,now).points[0].value,0);
const boundary=new Date(2026,8,10,0).getTime();
assert.equal(phigrosPresentation.rksTrend([{timestamp:boundary,newRks:15},{timestamp:boundary-1,newRks:14}],7,now).points.length,1);
assert.equal(phigrosPresentation.timeline([{timestamp:boundary,newRks:15,oldRks:null},{timestamp:boundary-1,newRks:14,oldRks:null}],7,now).length,1);
const songEvents=[{timestamp:now,oldRks:15,newRks:15.1,changes:[{id:'one',level:'IN'},{id:'one',level:'AT'},{id:'two',level:'IN'}]}];
assert.deepEqual(phigrosPresentation.songHistory(songEvents,'one','IN')[0].changes,[{id:'one',level:'IN'}]);
assert.equal(songEvents[0].changes.length,3,'opening song history must not modify saved events');
assert.equal(phigrosPresentation.songHistory(songEvents,'absent').length,0);
const timeline=read('timeline-cn-main.json');
assert.equal(phigrosPresentation.timeline(timeline,30,timeline[0].timestamp+31*86400000).length,0);
assert.equal(phigrosPresentation.timeline(timeline,0,Date.now()).length,timeline.length);
const next={profile:{saveUpdatedAt:'2026-09-16T00:00:00Z',challengeModeRank:523},records:[{id:'new',title:'New',level:'IN',constant:15,accuracy:100,score:1000000,fc:true}]};
const event=phigrosPresentation.historyEvent(null,next,phigrosRks.calculate(next.records));
assert.equal(event.changes[0].tag,'新成绩 · 进入 P3 · 进入 B27');
assert.equal(event.changes[0].oldScore,null);
assert.equal(phigrosPresentation.historyEvent(next,next,phigrosRks.calculate(next.records)).changes.length,0);
const unchanged=phigrosPresentation.historyEvent(next,{...next,profile:{...next.profile,saveUpdatedAt:'2026-09-17T00:00:00Z'}},phigrosRks.calculate(next.records));
const original=[event];
assert.equal(phigrosPresentation.appendHistory(original,unchanged),original);
assert.equal(phigrosPresentation.appendHistory(original,event),original);
assert.equal(phigrosPresentation.timeline([unchanged,event],0).length,1);
assert.equal(phigrosPresentation.appendHistory(original,{...unchanged,newRks:unchanged.newRks+.01}).length,2);
assert.equal(phigrosPresentation.appendHistory(original,{...unchanged,challengeModeRank:524}).length,2);
assert.equal(original.length,1);
const fcBefore={...next,records:[{...next.records[0],score:980000,accuracy:98,fc:false}]};
const fcAfter={...fcBefore,records:[{...fcBefore.records[0],fc:true}]};
const fcEvent=phigrosPresentation.historyEvent(fcBefore,fcAfter,phigrosRks.calculate(fcAfter.records));
assert.equal(phigrosPresentation.meaningfulEvent(fcEvent),true);
assert.equal(phigrosPresentation.grade(next.records[0]),'Phi');
assert.equal(phigrosPresentation.grade({score:950000,fc:false}),'S');
console.log('Phigros presentation: catalog, filters, timeline, history and grade OK');
