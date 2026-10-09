import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture(){
  const elements=new Map();
  const node=()=>({dataset:{},style:{},classList:{toggle(){}},open:false,hidden:false,listeners:{},closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[],replaceChildren(){},addEventListener(name,callback){(this.listeners[name]??=[]).push(callback);},showModal(){this.open=true;},close(){this.open=false;for(const listener of this.listeners.close||[])listener();}});
  const get=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id);};
  const context=vm.createContext({console,TextEncoder,TextDecoder,Uint8Array,queueMicrotask,setTimeout,clearTimeout,setInterval:()=>0,MutationObserver:class{observe(){}disconnect(){}},
    document:{getElementById:get,querySelectorAll:()=>[],createElement:node,head:node(),body:node(),documentElement:{dataset:{}}},getComputedStyle:()=>({colorScheme:'light'}),
    ats:{ready:new Promise(()=>{}),onEvent:()=>()=>{},call:async()=>({})},phigrosCatalogs:{create:()=>({versions:new Map()})},
    createLoadingFeedback:()=>()=>{},createFeedback:()=>()=>{},createPhigrosOperations:()=>({}),createPluginBackNavigation:()=>({sync(){}}),createTabPager:()=>({root:node,refresh(){},syncTabs(){},goTo(){}})
  });context.window=context;
  for(const file of ['rks','presentation','studio'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.controller={state,currentFilters,openFilters,filteredRecords,filterValidation};})();'),context);
  const app=context.controller;app.state.page='成绩';app.state.snapshot=context.phigrosRks.calculate([{id:'a',level:'IN',title:'A',constant:14.5,score:950000,accuracy:96,fc:false},{id:'b',level:'AT',title:'B',constant:16.5,score:1000000,accuracy:100,fc:true}]);
  const input=(name,value)=>get(name).oninput({target:{value,validity:{badInput:false}}});
  return {app,get,input};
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
test('AP and explicitly non-FC are explained as conflicting conditions',()=>{
  const f=fixture();assert.match(f.app.filterValidation({...f.app.currentFilters(),ap:'yes',fc:'no'}),/AP 同时满足 FC/);
  assert.equal(f.app.filterValidation({...f.app.currentFilters(),ap:'yes',fc:'yes'}),'');
});
