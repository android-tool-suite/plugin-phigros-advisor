import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context=vm.createContext({console});context.window=context;
for(const file of ['rks','presentation','studio','rks-trend'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);

test('range changes keep fixed plot margins and real temporal distances without padding absent history',()=>{
  const now=new Date(2026,9,7,12).getTime();
  const events=[1,3,6,20,80].map((days,index)=>({timestamp:now-days*86400000,newRks:15+index*.01}));
  for(const range of [7,30,90,0]){
    const model=context.phigrosPresentation.rksTrend(events,range,now),g=context.phigrosTrend.geometryFor(model.points,360);
    assert.equal(g.x[0],g.left);assert.equal(g.x.at(-1),360-g.right);
    assert.equal(g.start,model.points[0].time);assert.equal(g.end,model.points.at(-1).time);
    for(let i=1;i<g.x.length;i++)assert.ok(Math.abs((g.x[i]-g.x[0])/(g.x.at(-1)-g.x[0])-(model.points[i].time-g.start)/g.span)<1e-10);
  }
  const single=context.phigrosTrend.geometryFor([{time:now,value:0}],360);
  assert.equal(single.x[0],(single.left+360-single.right)/2);assert.ok(Number.isFinite(single.y[0]));assert.equal(single.start,single.end);
});

test('search keeps quick difficulty controls outside the advanced panel and represents active conditions',()=>{
  const filter={query:'<曲目>',levels:new Set(['IN','AT']),min:'14',max:'',grades:new Set(['Phi']),fc:'any',ap:'any',clear:false};
  const toolbar=context.phigrosStudio.searchToolbar(filter,false),advanced=context.phigrosStudio.filters(filter,false);
  assert.match(toolbar,/&lt;曲目&gt;/);assert.match(toolbar,/aria-label="筛选，2 项已应用"/);assert.match(toolbar,/class="filter-number">2<\/span>/);
  assert.equal((toolbar.match(/class="secondary level-filter"/g)||[]).length,4);
  assert.doesNotMatch(toolbar,/constant-min|data-grade/);assert.doesNotMatch(advanced,/level-filter|<details/);
  assert.match(advanced,/id="constant-min"/);assert.match(advanced,/data-grade="Phi"/);
  assert.doesNotMatch(context.phigrosStudio.filters(filter,true),/data-grade|data-completion/);
});
