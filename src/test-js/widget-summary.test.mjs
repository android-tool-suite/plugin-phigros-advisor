import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateRawSync,constants} from 'node:zlib';
import {test} from 'node:test';
globalThis.window=globalThis;
for(const path of ['../web/catalogs.js','../web/rks.js','../web/history.js','../web/zip.js','../web/history-model.js','../workers/phigros.js'])(0,eval)(readFileSync(new URL(path,import.meta.url),'utf8'));
function zip(files,options){
  if(!options)return Buffer.from(phigrosZip.write(files));
  const local=[],central=[];let offset=0;
  for(const [name,value] of files){const bytes=Buffer.from(value),nameBytes=Buffer.from(name),packed=deflateRawSync(bytes,options),crc=Buffer.from(phigrosZip.write(new Map([[name,value]]))).readUInt32LE(14),head=Buffer.alloc(30),directory=Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(8,8);head.writeUInt32LE(crc,14);head.writeUInt32LE(packed.length,18);head.writeUInt32LE(bytes.length,22);head.writeUInt16LE(nameBytes.length,26);
    directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(20,6);directory.writeUInt16LE(8,10);directory.writeUInt32LE(crc,16);directory.writeUInt32LE(packed.length,20);directory.writeUInt32LE(bytes.length,24);directory.writeUInt16LE(nameBytes.length,28);directory.writeUInt32LE(offset,42);
    local.push(head,nameBytes,packed);central.push(directory,nameBytes);offset+=head.length+nameBytes.length+packed.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.size,8);end.writeUInt16LE(files.size,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...local,directory,end]);
}
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
test('a widget explicitly labels estimates made with an older catalog',async()=>{
  const f=fixture();f.save.analysis={status:'estimated',catalogFallback:true,versionLabel:'9.2.2'};
  f.files.set('saves/save-selected.json',encode(f.save));f.values['analysis-data']=zip(f.files);
  const result=await run(f.ats);assert.match(result.detail,/暂用 9\.2\.2 定数估算/);assert.equal(result.value,f.save.profile.officialRks.toFixed(4));
});
function fixture(options){
  const save=JSON.parse(readFileSync(new URL('../test/resources/legacy/save-cn-main.json',import.meta.url),'utf8')),now=Date.now();
  const timeline=[{timestamp:now-86400000,newRks:15.7},{timestamp:now-2*86400000,newRks:15.8},{timestamp:now-90*86400000,newRks:14}];
  const files=new Map([['saves/save-selected.json',encode(save)],['timeline-selected.json',encode(timeline)],['saves/save-other.json',new Uint8Array(500000)]]);
  const values={profiles:encode({selectedProfile:'selected',profiles:[{id:'selected',label:'当前档案'}],widget:{rks:1,player:'错误旧账号'}}),'analysis-data':zip(files,options)},reads=[],closed=[];
  const ats={decodeBase64:value=>new Uint8Array(Buffer.from(value,'base64')),decodeUtf8:value=>new TextDecoder().decode(value),call:async(method,payload)=>{
    if(method==='storage.dataset.openRead')return values[payload.datasetId]?{found:true,handle:payload.datasetId,size:values[payload.datasetId].length}:{found:false};
    if(method==='storage.dataset.read'){reads.push({id:payload.handle,length:payload.maxBytes});const bytes=values[payload.handle],part=bytes.subarray(payload.offset,payload.offset+payload.maxBytes);return{bytes:Buffer.from(part).toString('base64'),offset:payload.offset,eof:payload.offset+part.length===bytes.length};}
    if(method==='storage.dataset.abort'){closed.push(payload.handle);return{};}throw Error(method);
  }};return{save,timeline,files,values,reads,closed,ats};
}
const run=ats=>atsWorkerMain({kind:'capability',method:'phigros.summary.get'},ats);
test('widgets use the newest displayed observation and become empty when every observation is hidden',async()=>{const f=fixture(),M=phigrosHistoryModel,profile={id:'selected',server:'CN'},store=phigrosCatalogs.create(),a=structuredClone(f.save),b=structuredClone(f.save);a.profile.saveUpdatedAt=new Date(Date.now()-172800000).toISOString();a.profile.officialRks=14;b.profile.saveUpdatedAt=new Date(Date.now()-86400000).toISOString();b.profile.officialRks=15;b.records[1].score+=100;let model=M.readModel(new Map(),profile,store,null);model=M.addFact(model,phigrosHistory.event(null,a,store)).model;model=M.addFact(model,phigrosHistory.event(a,b,store)).model;f.files.set('saves/save-selected.json',encode(b));model=M.applyHistoryPlan(model,M.planHistoryEdit(model,{kind:'hide',ids:[model.facts[1].id]},store),store);M.writeModel(f.files,model,M.materializeTimeline(model,store),b,store);f.values['analysis-data']=zip(f.files);assert.equal((await run(f.ats)).value,'14.0000');model=M.applyHistoryPlan(model,M.planHistoryEdit(model,{kind:'hide',ids:[model.facts[0].id]},store),store);M.writeModel(f.files,model,[],b,store);f.values['analysis-data']=zip(f.files);const empty=await run(f.ats);assert.equal(empty.value,'—');assert.equal(empty.state,'empty');assert.deepEqual(empty.points,[]);});
test('widgets derive visible grades from observations even when a compiled projection is stale',async()=>{
  const f=fixture(),M=phigrosHistoryModel,profile={id:'selected',server:'CN'},store=phigrosCatalogs.create(),first=structuredClone(f.save);first.profile.saveUpdatedAt=new Date(Date.now()-86400000).toISOString();
  let model=M.readModel(new Map(),profile,store,null);model=M.addFact(model,phigrosHistory.event(null,first,store)).model;M.writeModel(f.files,model,M.materializeTimeline(model,store),f.save);f.values['analysis-data']=zip(f.files);assert.equal((await run(f.ats)).points.length,1);
  const p=M.paths(profile.id);f.files.set(p.projection,encode({...JSON.parse(new TextDecoder().decode(f.files.get(p.projection))),activeRevisionId:'wrong'}));f.values['analysis-data']=zip(f.files);const result=await run(f.ats);assert.equal(result.value,f.save.profile.officialRks.toFixed(4));assert.equal(result.points.length,1);assert.match(result.detail,/待核对/);
});
test('configured widgets bind profiles independently and expose real bounded history',async()=>{
  const f=fixture();
  const call=configuration=>atsWorkerMain({kind:'capability',method:'phigros.summary.get',payload:{instanceId:'one',widgetId:'rks',configuration}},f.ats);
  const recent=await call({profileId:'selected',days:'7'}),all=await call({profileId:'selected',days:'0'});
  assert.equal(recent.points.length,2);assert.equal(all.points.length,3);
  assert.ok(recent.points[0].value>recent.points[1].value,'declines are preserved');
  f.values.profiles=encode({selectedProfile:'other',profiles:[{id:'selected',label:'固定档案'},{id:'other',label:'浏览中的档案'}]});
  assert.equal((await call({profileId:'selected',days:'7'})).value,recent.value);
  assert.equal((await call({profileId:'missing',days:'30'})).state,'empty');
  assert.equal((await call({profileId:'',days:'30'})).state,'empty');
});
test('configuration snapshots the current profile only when no explicit binding exists',async()=>{
  const f=fixture();const configure=configuration=>atsWorkerMain({kind:'capability',method:'phigros.summary.configure',payload:{configuration}},f.ats);
  assert.deepEqual((await configure({})).configuration,{profileId:'selected',days:'30'});
  assert.equal((await configure({profileId:'missing',days:'90'})).configuration.profileId,'missing');
});
test('trend empty and single-node histories do not invent a line or a change',async()=>{
  const f=fixture();const call=()=>atsWorkerMain({kind:'capability',method:'phigros.summary.get',payload:{configuration:{profileId:'selected',days:'30'}}},f.ats);
  for(const points of [[],[{timestamp:Date.now(),newRks:15.8}]]){
    f.files.set('timeline-selected.json',encode(points));f.values['analysis-data']=zip(f.files);
    const result=await call();assert.equal(result.points.length,points.length);assert.match(result.detail,/历史不足/);
  }
});
for(const [name,options] of [['stored',null],['dynamic DEFLATE',{}],['fixed DEFLATE',{strategy:constants.Z_FIXED}],['uncompressed DEFLATE blocks',{level:0}]]){
  test(`selected-account RKS and declining trend use actual ${name} save entries`,async()=>{
    const f=fixture(options),result=await run(f.ats);
    assert.equal(result.value,f.save.profile.officialRks.toFixed(4));assert.equal(result.title,'当前档案');assert.equal(result.detail,'近30天 -0.1000 · RKS 待核对');
    assert.ok(f.closed.includes('analysis-data'));if(!options)assert.ok(f.reads.filter(r=>r.id==='analysis-data').reduce((sum,r)=>sum+r.length,0)<150000,'unselected profile body is not loaded');
  });
}
test('missing history or account save stays explicitly unknown instead of using a stale account widget',async()=>{
  const f=fixture();f.files.delete('timeline-selected.json');f.values['analysis-data']=zip(f.files);
  assert.equal((await run(f.ats)).detail,'近30天历史不足 · RKS 待核对');
  f.files.delete('saves/save-selected.json');f.values['analysis-data']=zip(f.files);assert.equal((await run(f.ats)).value,'—');
});
test('damaged entries and malformed DEFLATE fail with handle cleanup',async()=>{
  const f=fixture();f.values['analysis-data'][80]^=1;
  await assert.rejects(run(f.ats),/校验失败|JSON/);assert.ok(f.closed.includes('analysis-data'));
  assert.throws(()=>summaryInflate(new Uint8Array([7]),2),/压缩/);
  assert.throws(()=>summaryInflate(deflateRawSync(Buffer.from('longer')),2),/越界|超过/);
});
