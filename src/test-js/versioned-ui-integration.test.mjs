import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context=vm.createContext({console});context.window=context;
for(const file of ['rks','presentation','studio','history-views'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);
test('unknown constants remain visible without numeric bounds and never match a numeric range',()=>{
  const records=[{id:'unknown',title:'Unknown',level:'IN',constant:null,score:800000,accuracy:90,fc:null},{id:'known',title:'Known',level:'IN',constant:15,score:800000,accuracy:90,fc:false}],filter={levels:new Set(['IN']),query:'',grades:new Set(),onlyPush:false,min:'',max:''};
  assert.equal(context.phigrosPresentation.scores(records,filter).length,2);
  assert.deepEqual(Array.from(context.phigrosPresentation.scores(records,{...filter,min:'0',max:'5'})),[]);
  context.phigrosPresentation.applyGradePreset(filter,'not-fc');
  assert.equal(context.phigrosPresentation.scores(records,filter).length,2);
  assert.equal(records[0].fc,null);
  assert.deepEqual(Array.from(context.phigrosPresentation.scores(records,{...filter,onlyPush:true},context.phigrosRks.calculate(records))).map(record=>record.id),['known']);
});
test('a record with unknown FC does not claim a negative achievement or a zero constant',()=>{
  const html=context.phigrosStudio.record({id:'unknown',title:'Unknown',level:'IN',constant:null,score:800000,accuracy:90,fc:null},'01','待补齐定数');
  assert.match(html,/data-rating="C"/);assert.match(html,/IN —/);assert.doesNotMatch(html,/IN 0\.0|data-rating="FC"|非 FC|完成情况/);
});
test('official RKS stays available when the versioned calculation has no snapshot',()=>{
  const html=context.phigrosStudio.overview({save:{profile:{officialRks:15.73,gameVersion:999,money:[]},records:[]},snapshot:null,timeline:[]},{label:'Fixture'},'0 KiB');
  assert.match(html,/存档 RKS/);assert.match(html,/15\.7300/);
});
test('legacy trend and timeline details retain saved score changes without inventing contribution analysis',()=>{
  const html=context.phigrosHistoryViews.detail({oldRks:14,newRks:14.1,changes:[{id:'fixture',title:'<Fixture>',level:'IN',oldScore:900000,newScore:950000,oldAccuracy:94,newAccuracy:96}]},'push');
  assert.match(html,/旧版历史/);assert.match(html,/900000 → 950000/);assert.match(html,/94\.0000 → 96\.0000/);assert.match(html,/&lt;Fixture&gt;/);assert.doesNotMatch(html,/成绩贡献变化/);
  assert.match(context.phigrosHistoryViews.detail({oldRks:14,newRks:14.1,changes:[]},'push'),/没有保存谱面成绩变化/);
});
