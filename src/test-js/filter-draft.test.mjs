import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture(){
  const elements=new Map();
  const node=()=>({dataset:{},style:{},attributes:{},buttons:[],checked:false,classList:{toggle(){}},open:false,hidden:false,listeners:{},closest:()=>null,querySelector:()=>null,
    querySelectorAll(selector){const attribute=/^\[([^\]]+)\]$/.exec(selector)?.[1];return attribute?this.buttons.filter(button=>attribute in button.attributes):[];},
    setAttribute(name,value){this.attributes[name]=value;},replaceChildren(){},scrollIntoView(){},
    set innerHTML(html){this.html=html;this.buttons=[...html.matchAll(/<(?:button|input)\b([^>]*)>/g)].map(match=>{const button=node();for(const attr of match[1].matchAll(/([\w-]+)(?:="([^"]*)")?/g)){button.setAttribute(attr[1],attr[2]??'');if(attr[1].startsWith('data-'))button.dataset[attr[1].slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=attr[2]??'';if(attr[1]==='disabled')button.disabled=true;if(attr[1]==='checked')button.checked=true;}return button;});},get innerHTML(){return this.html||'';},
    addEventListener(name,callback){(this.listeners[name]??=[]).push(callback);},showModal(){this.open=true;},close(){this.open=false;for(const listener of this.listeners.close||[])listener();}});
  const get=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id);};
  const context=vm.createContext({console,TextEncoder,TextDecoder,Uint8Array,queueMicrotask,setTimeout,clearTimeout,setInterval:()=>0,MutationObserver:class{observe(){}disconnect(){}},
    document:{getElementById:get,querySelectorAll:()=>[],createElement:node,head:node(),body:node(),documentElement:{dataset:{}}},getComputedStyle:()=>({colorScheme:'light'}),
    ats:{ready:new Promise(()=>{}),onEvent:()=>()=>{},call:async()=>({})},phigrosCatalogs:{create:()=>({versions:new Map()})},
    createLoadingFeedback:()=>()=>{},createFeedback:()=>()=>{},createPhigrosOperations:()=>({}),createPluginBackNavigation:()=>({sync(){}}),createTabPager:()=>({root:node,refresh(){},syncTabs(){},goTo(){}})
  });context.window=context;
  for(const file of ['rks','presentation','studio','local-saves','history-editor'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.controller={state,currentFilters,openFilters,filteredRecords,filterValidation,selectStat,applyFilters};})();'),context);
  const app=context.controller;app.state.page='成绩';app.state.snapshot=context.phigrosRks.calculate([{id:'a',level:'IN',title:'A',constant:14.5,score:950000,accuracy:96,fc:false},{id:'b',level:'AT',title:'B',constant:16.5,score:1000000,accuracy:100,fc:true}]);
  const input=(name,value)=>get(name).oninput({target:{value,validity:{badInput:false}}});
  const button=(attribute,value)=>get('filter-content').buttons.find(button=>button.attributes[attribute]===(value??''));
  const changePush=()=>{const control=button('data-only-push');control.checked=!control.checked;control.onchange();};
  return {app,get,input,button,changePush};
}
test('an invalid draft never replaces the active filters and closing it retains results',()=>{
  const f=fixture();f.app.openFilters();f.input('constant-min','16');f.input('constant-max','14');
  assert.equal(f.get('filter-close').disabled,true);assert.match(f.get('filter-error').textContent,/最低定数不能大于/);
  assert.equal(f.app.currentFilters().min,'');assert.equal(f.app.filteredRecords(f.app.currentFilters()).length,2);
  f.get('filter-close').onclick();assert.equal(f.get('filter-dialog').open,true);
  f.get('filter-dialog').close();assert.equal(f.app.currentFilters().max,'');assert.equal(f.app.filteredRecords(f.app.currentFilters()).length,2);
});
test('a valid draft applies the range only after the user applies it',()=>{
  const f=fixture();f.app.openFilters();f.input('constant-min','14');f.input('constant-max','15');
  assert.equal(f.app.currentFilters().min,'');assert.match(f.get('filter-preview').textContent,/1 条成绩/);
  f.get('filter-close').onclick();assert.equal(f.get('filter-dialog').open,false);
  assert.equal(f.app.currentFilters().min,'14');assert.equal(f.app.currentFilters().max,'15');assert.equal(f.app.filteredRecords(f.app.currentFilters())[0].id,'a');
});
test('a delayed close event cannot clear a newly opened draft or revive cancelled edits',()=>{
  const f=fixture();f.app.openFilters();f.button('data-grade-preset','ap').onclick();
  const dialog=f.get('filter-dialog');dialog.open=false;f.app.openFilters();
  for(const listener of dialog.listeners.close)listener();
  assert.equal(f.button('data-grade','any').attributes['aria-pressed'],'true');
  f.button('data-grade-preset','not-ap').onclick();f.get('filter-close').onclick();
  assert.equal(dialog.open,false);assert.deepEqual([...f.app.currentFilters().grades],['FC','V','S','A','B','C','F']);
});
test('presets replace only the draft rating, preserve the browsing range and cancel safely',()=>{
  const expected={fc:['FC','Phi'],'not-fc':['A','B','C','F','S','V'],ap:['Phi'],'not-ap':['A','B','C','F','FC','S','V']};
  for(const [preset,grades] of Object.entries(expected)){
    const f=fixture(),active=f.app.currentFilters();Object.assign(active,{query:'A',min:'14',max:'16',clear:true,onlyPush:true});active.grades.add('F');
    f.app.openFilters();f.button('data-grade-preset',preset).onclick();
    assert.equal(f.button('data-grade-preset',preset).attributes['aria-pressed'],'true');
    assert.equal(f.app.currentFilters().clear,true);assert.deepEqual([...active.grades],['F']);
    f.get('filter-dialog').close();assert.equal(active.onlyPush,true);assert.deepEqual([...active.grades],['F']);
    f.app.openFilters();f.button('data-grade-preset',preset).onclick();f.button('data-grade-preset',preset).onclick();f.get('filter-close').onclick();
    assert.deepEqual([...f.app.currentFilters().grades].sort(),grades);assert.equal(f.app.currentFilters().clear,false);
    assert.equal(f.app.currentFilters().query,'A');assert.equal(f.app.currentFilters().min,'14');assert.equal(f.app.currentFilters().max,'16');
    assert.deepEqual([...f.app.currentFilters().levels],['IN','AT']);assert.equal(f.app.currentFilters().onlyPush,true);
  }
});
test('manual rating edits update preset highlighting while the pushable toggle remains independent',()=>{
  const f=fixture();f.app.openFilters();f.button('data-grade-preset','fc').onclick();
  f.button('data-grade','FC').onclick();assert.equal(f.button('data-grade-preset','fc').attributes['aria-pressed'],'false');assert.equal(f.button('data-grade-preset','ap').attributes['aria-pressed'],'true');
  f.changePush();assert.match(f.get('filter-preview').textContent,/0 条成绩/);assert.equal(f.get('filter-close').disabled,false);
  f.button('data-grade','any').onclick();assert.equal(f.button('data-only-push').attributes['aria-checked'],'true');assert.match(f.get('filter-preview').textContent,/1 条成绩/);
  f.changePush();assert.match(f.get('filter-preview').textContent,/2 条成绩/);
  assert.equal(f.app.currentFilters().onlyPush,false);assert.equal(f.app.currentFilters().grades.size,0);
});
test('pushable previews and applied results use the full snapshot independently of display-target status',()=>{
  const f=fixture();f.app.state.pushStatus='error';f.app.openFilters();f.button('data-grade-preset','not-ap').onclick();f.changePush();
  assert.match(f.get('filter-preview').textContent,/1 条成绩/);f.get('filter-close').onclick();
  assert.equal(f.app.currentFilters().onlyPush,true);assert.deepEqual(Array.from(f.app.filteredRecords(f.app.currentFilters()),record=>record.id),['a']);
});
test('reset edits the draft and restores all defaults only after applying',()=>{
  const f=fixture(),active=f.app.currentFilters();Object.assign(active,{query:'A',min:'14',max:'16',clear:true,onlyPush:true});active.levels.clear();active.levels.add('EZ');active.grades.add('Phi');
  f.app.openFilters();f.get('reset-filters').onclick();assert.equal(active.onlyPush,true);assert.equal(active.query,'A');
  assert.equal(f.button('data-only-push').attributes['aria-checked'],'false');assert.equal(f.button('data-grade','any').attributes['aria-pressed'],'true');f.get('filter-close').onclick();
  const current=f.app.currentFilters();assert.equal(current.onlyPush,false);assert.equal(current.clear,false);assert.equal(current.query,'');assert.equal(current.min,'');assert.equal(current.max,'');assert.equal(current.grades.size,0);assert.deepEqual([...current.levels],['IN','AT']);
});
test('missing calculation snapshots cannot enable pushable filtering and an active condition can be switched off',()=>{
  const f=fixture();f.app.state.save={records:f.app.state.snapshot.records};f.app.state.snapshot=null;f.app.openFilters();
  assert.equal(f.button('data-only-push').disabled,true);f.changePush();assert.equal(f.button('data-only-push').attributes['aria-checked'],'false');
  f.get('filter-dialog').close();f.app.currentFilters().onlyPush=true;f.app.applyFilters();
  assert.equal(f.get('result-count').textContent,'暂时无法判断');assert.match(f.get('results').innerHTML,/暂时无法判断/);assert.doesNotMatch(f.get('results').innerHTML,/没有符合条件/);
  f.app.openFilters();assert.equal(f.button('data-only-push').disabled,false);assert.equal(f.get('filter-close').disabled,true);assert.match(f.get('filter-error').textContent,/暂时无法判断/);
  f.changePush();assert.equal(f.get('filter-close').disabled,false);assert.match(f.get('filter-preview').textContent,/2 条成绩/);f.get('filter-close').onclick();assert.equal(f.app.currentFilters().onlyPush,false);
});
test('overview shortcuts reset the score range and select inclusive completion grades',()=>{
  const f=fixture();
  for(const [stat,grades] of [['FC',['FC','Phi']],['AP',['Phi']],['Clear',[]]]){
    const active=f.app.currentFilters();Object.assign(active,{query:'old',min:'16',onlyPush:true});active.grades.add('F');
    f.app.selectStat('EZ',stat);const current=f.app.currentFilters();
    assert.deepEqual([...current.grades].sort(),grades);assert.deepEqual([...current.levels],['EZ']);assert.equal(current.clear,stat==='Clear');assert.equal(current.onlyPush,false);assert.equal(current.query,'');assert.equal(current.min,'');assert.equal(f.app.state.scoresPage,'全部成绩');
  }
});
