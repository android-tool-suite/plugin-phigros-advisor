import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context=vm.createContext({console});context.window=context;
for(const file of ['rks','presentation','studio'])vm.runInContext(readFileSync(new URL(`../web/${file}.js`,import.meta.url),'utf8'),context);
const {phigrosStudio:studio}=context,plain=value=>JSON.parse(JSON.stringify(value));

test('Data uses a compact binary unit without changing the full stored quantity',()=>{
  const money=[269,143,2,0,0],before=[...money];
  assert.deepEqual(plain(studio.compactData(money)),{text:'2.14 GiB',approximate:true});
  assert.deepEqual(money,before);
  assert.deepEqual(plain(studio.compactData([0,0,2])),{text:'2 GiB',approximate:false});
  assert.deepEqual(plain(studio.compactData([1024])),{text:'1 MiB',approximate:false});
  assert.deepEqual(plain(studio.compactData([])),{text:'0 KiB',approximate:false});
  assert.deepEqual(plain(studio.compactData([NaN])),{text:'—',approximate:false});
});

test('Chinese dates use local calendar fields and 24 hour time including midnight',()=>{
  const afternoon=new Date(2026,8,7,16,14,11),midnight=new Date(2026,8,8,0,0,0);
  assert.equal(studio.formatDateTime(afternoon.getTime()),'2026年09月07日 16:14:11');
  assert.equal(studio.formatDateTime(midnight.getTime()),'2026年09月08日 00:00:00');
  assert.equal(studio.date({timestamp:afternoon.getTime(),saveTimestamp:midnight.toISOString()}),'2026年09月07日 16:14:11');
  assert.equal(studio.date({saveTimestamp:afternoon.toISOString()}),'2026年09月07日 16:14:11');
  assert.equal(studio.formatDateTime('invalid'),'时间未知');
  assert.equal(studio.formatDateTime(null),'时间未知');
});

test('overview keeps the complete profile and exact Data visible without altering stored values',()=>{
  const intro='A long introduction\n\n'+('完整内容 <test> & 原始换行\n'.repeat(30));
  const state={save:{profile:{playerId:'测试档案',selfIntro:intro,money:[269,143,2],challengeModeRank:442,saveUpdatedAt:new Date(2026,8,7,16,14,11).toISOString()},records:[{score:1000000}]},snapshot:{overall:15.8},timeline:[]};
  const profile={id:'fixture',label:'当前档案'},before=JSON.stringify(state);
  const html=studio.overview(state,profile,'2 GiB · 143 MiB · 269 KiB');
  assert.match(html,/class="player-identity"[^]*<h2>测试档案<\/h2>/);
  assert.match(html,/class="profile-data-row data-balance"><span>Data 余额 <small>最新云档<\/small><\/span><strong>2 GiB · 143 MiB · 269 KiB<\/strong>/);
  assert.equal((html.match(/2 GiB · 143 MiB · 269 KiB/g)||[]).length,1);
  assert.doesNotMatch(html,/<details|compact-data-value|intro-preview|Data 完整数值/);
  assert.match(html,/class="self-intro" aria-label="个人简介"/);
  assert.match(html,/id="profile-image"/);assert.match(html,/id="rks-trend"/);
  assert.ok(html.includes(intro.replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('& 原始','&amp; 原始')));
  assert.equal(JSON.stringify(state),before,'presentation must not alter the archive or score snapshot');
});
