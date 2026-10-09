import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import vm from 'node:vm';

const context=vm.createContext({crypto:{randomUUID}});
vm.runInContext(readFileSync(new URL('../web/operations.js',import.meta.url),'utf8'),context);
const create=context.createPhigrosOperations,tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const plain=value=>JSON.parse(JSON.stringify(value));

test('the business completes without waiting for reporting, while finish stays after start acknowledgement',async()=>{
  const started=deferred(),reports=[];
  const operations=create({call(method,payload){assert.equal(method,'app.reportOperation');reports.push(plain(payload));return payload.status==='running'?started.promise:Promise.resolve({});}});
  const result={saved:true};assert.equal(await operations.run('image-save',async()=>result),result);
  assert.deepEqual(reports.map(r=>r.status),['running']);
  started.resolve({taskId:'host-task'});await tick();assert.deepEqual(reports.map(r=>r.status),['running','success']);
  assert.equal(reports[0].id,reports[1].id);assert.equal(reports[0].label,reports[1].label);
});

test('success is never reported before the actual asynchronous operation has completed',async()=>{
  const operation=deferred(),reports=[],operations=create({call:async(_,payload)=>reports.push(plain(payload))});
  const running=operations.run('sync',()=>operation.promise);await tick();assert.deepEqual(reports.map(r=>r.status),['running']);
  operation.resolve('complete');assert.equal(await running,'complete');await tick();assert.equal(reports.at(-1).status,'success');
});

test('failure and cancellation report only fixed safe text and preserve the original error for the plugin',async()=>{
  for(const code of ['NETWORK_ERROR','CANCELLED']){
    const reports=[],operations=create({call:async(_,payload)=>reports.push(plain(payload))});
    const error=Object.assign(new Error('SessionToken=private-token https://private.example/path?auth=secret'),{code,payload:{cookie:'private-cookie'}});
    await assert.rejects(operations.run('image-save',async()=>{throw error;}),value=>value===error);await tick();
    assert.equal(reports.at(-1).status,code==='CANCELLED'?'cancelled':'failed');
    assert.equal(reports.at(-1).detail,code==='CANCELLED'?'操作已取消':'未完成，请返回插件查看详情');
    assert.doesNotMatch(JSON.stringify(reports),/SessionToken|private|https:|cookie|payload/);
  }
});

test('synchronous and asynchronous reporting failures never alter a successful save',async()=>{
  for(const fail of [()=>{throw Error('report failed');},()=>Promise.reject(Error('report failed'))]){
    let saved=false;const operations=create({call:fail});
    assert.equal(await operations.run('delete-profile',async()=>{saved=true;return 17;}),17);assert.equal(saved,true);await tick();
  }
});

test('each session operation has a bounded unique ID and immutable allowlisted metadata',async()=>{
  const reports=[],client={call:async(_,payload)=>reports.push(plain(payload))},first=create(client),second=create(client);
  for(const kind of ['sync','catalog','profile-image','b30-image','image-save','delete-profile','logout'])await first.run(kind,async()=>{});
  await second.run('sync',async()=>{});await tick();
  const starts=reports.filter(r=>r.status==='running');assert.equal(new Set(starts.map(r=>r.id)).size,8);
  for(const report of reports){assert.ok(report.id.length<=96);assert.ok(report.label.length<=80);assert.ok(report.detail.length<=240);assert.deepEqual(Object.keys(report).sort(),['detail','id','label','status']);}
  const before=reports.length;await assert.rejects(first.run('unknown-user-provided-label',async()=>{}),/未知/);assert.equal(reports.length,before);
});
