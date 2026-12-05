import assert from 'node:assert/strict';
import {test} from 'node:test';
import {environment,archive,encrypted,md5,fakeCloud,saveSummary} from './helpers/cloud-fixture.mjs';

test('MD5 accepts binary archives as well as existing TapTap signing strings',()=>{
  const c=environment();for(const bytes of [new Uint8Array(),Uint8Array.from({length:1025},(_,i)=>i%256),new TextEncoder().encode('fixture-signature')])assert.equal(c.phigrosLogin.md5(bytes),md5(bytes));
  assert.equal(c.phigrosLogin.md5('fixture-signature'),md5(new TextEncoder().encode('fixture-signature')));
});
test('upload validation requires every encrypted original part and rejects damaged or unknown formats',async()=>{
  const c=environment();const bytes=await archive(c);const inspected=await c.phigrosSaveParser.inspectUpload(bytes);
  assert.equal(inspected.user.avatar,'Fixture avatar');assert.deepEqual(Array.from(inspected.progress.money),[1,2,3,0,0]);
  for(const options of [{omit:'settings'},{version:2},{score:1000001},{accuracy:NaN},{recordLength:9}])await assert.rejects(c.phigrosSaveParser.inspectUpload(await archive(c,options)));
  for(const options of [{progressVersion:0},{progressVersion:7},{keyVersion:0},{keyVersion:4}])await assert.rejects(c.phigrosSaveParser.inspectUpload(await archive(c,options)),/暂不支持上传/);
  const files=await c.phigrosZip.read(bytes);files.set('gameRecord',Uint8Array.of(1,2));await assert.rejects(c.phigrosSaveParser.inspectUpload(c.phigrosZip.write(files)),/解密/);
  files.set('gameRecord',await encrypted(Uint8Array.of(0,42)));await assert.rejects(c.phigrosSaveParser.inspectUpload(c.phigrosZip.write(files)),/尾部/);
  assert.throws(()=>c.phigrosCloudSaves.bounded(new Uint8Array(c.phigrosCloudSaves.maxUploadBytes+1)),/176 KiB/);
});
test('original summary parsing retains the saved version, RKS, avatar and clear/FC/Phi values',()=>{
  const c=environment(),summary='AzEB32bzQ5oBFGF2YXRhci1kZWZhdWx0';
  // Keep this parser contract independent from the fixture encoder and any upload rewrite.
  assert.equal(c.phigrosSaveParser.parseSummary(summary).gameVersion,undefined,'truncated summary must fail rather than manufacture upload metadata');
  const original=saveSummary({avatar:'玩家',gameVersion:154,officialRks:15.25,challengeModeRank:305},[{levelIndex:2,score:1000000,fc:true},{levelIndex:2,score:700000,fc:false},{levelIndex:1,score:600000,fc:true}],3);
  const parsed=c.phigrosSaveParser.parseSummary(original);
  assert.equal(parsed.rankingScore,15.25);assert.equal(parsed.gameVersion,154);assert.equal(parsed.avatar,'玩家');assert.deepEqual(Array.from(parsed.cleared),[0,0,2,0]);assert.deepEqual(Array.from(parsed.fullCombo),[0,1,1,0]);assert.deepEqual(Array.from(parsed.phi),[0,0,1,0]);
});
for(let progressVersion=1;progressVersion<=6;progressVersion++)for(const provider of ['qiniu','s3'])test(`gameProgress v${progressVersion} restores through ${provider} without rewriting versioned fields`,async()=>{
  const c=environment(),keyVersion=[1,1,1,2,3,3][progressVersion-1],money=[129,1023,3,4,5];
  const raw=await archive(c,{progressVersion,keyVersion,money,songUpdateInfo:300,completed:'fixture-已完成',extraProgressBytes:[250,206,progressVersion,90]});
  const hash=md5(raw),checked=await c.phigrosSaveParser.inspectUpload(raw);
  assert.equal(checked.versions.gameProgress,progressVersion);assert.equal(checked.versions.gameKey,keyVersion);assert.equal(checked.progress.challengeModeRank,305);assert.deepEqual(Array.from(checked.progress.money),money);
  const original=await archive(c),cloud=fakeCloud(c,original,{provider}),expected=await cloud.client.latest();
  const originalSummary=Buffer.concat([Buffer.from(saveSummary({gameVersion:157,officialRks:15.25}), 'base64'),Buffer.from([250,206,progressVersion])]).toString('base64');
  const result=await cloud.client.upload(expected,raw,originalSummary,async()=>{});
  assert.equal(result.save.summary,originalSummary);assert.deepEqual(Array.from(result.bytes),Array.from(raw));assert.equal(md5(raw),hash);
  const files=await c.phigrosZip.read(result.bytes);assert.equal(files.get('gameProgress')[0],progressVersion);assert.equal(files.get('gameKey')[0],keyVersion);
  for(const [name,bytes] of await c.phigrosZip.read(raw))assert.deepEqual(Array.from(files.get(name)),Array.from(bytes),`${name} must retain every original encrypted byte`);
});
test('unknown part versions and damaged progress prefixes stop before any remote write',async()=>{
  const c=environment(),original=await archive(c);
  for(const options of [{progressVersion:7},{keyVersion:4}]){
    const cloud=fakeCloud(c,original),expected=await cloud.client.latest();await assert.rejects(cloud.client.upload(expected,await archive(c,options),saveSummary(),async()=>{}),/暂不支持上传/);
    assert.equal(cloud.calls.some(call=>['POST','PUT'].includes(call.method)),false);
  }
  const files=await c.phigrosZip.read(original);files.set('gameProgress',await encrypted(Uint8Array.of(0),6));
  await assert.rejects(c.phigrosSaveParser.inspectUpload(c.phigrosZip.write(files)),/存档数据不完整/);
});
test('original backups are atomic, account-bound, deduplicated and exclude session/upload credentials',async()=>{
  const c=environment(),datasets=new Map(),client={readDataset:async id=>datasets.get(id),writeDataset:async(id,bytes)=>datasets.set(id,bytes)},backups=c.phigrosCloudSaves.backups(client),raw=await archive(c),profile={id:'fixture-profile',server:'CN'};
  const cloud=fakeCloud(c,raw),{player,save}=await cloud.client.latest();
  const id=await backups.keep(raw,player,save,profile);assert.equal(await backups.keep(raw,player,save,profile),id);assert.equal((await backups.list(profile)).length,1);assert.equal((await backups.list({...profile,id:'other'})).length,0);
  const item=await backups.get(id,profile,player.objectId);assert.deepEqual(Array.from(item.bytes),Array.from(raw));assert.equal(JSON.stringify(item.meta).includes('token'),false);assert.equal(JSON.stringify(item.meta).includes('https:'),false);
  await assert.rejects(backups.get(id,profile,'other-owner'),/不匹配/);
  const before=datasets.get('cloud-save-backups'),failing=c.phigrosCloudSaves.backups(client,async()=>{throw Error('disk full');});
  await assert.rejects(failing.keep(await archive(c,{score:990000}),player,{...save,updatedAt:'2026-10-15'},profile),/disk full/);assert.equal(datasets.get('cloud-save-backups'),before);
  const files=await c.phigrosZip.read(before);files.set(`${id}.zip`,Uint8Array.of(0));datasets.set('cloud-save-backups',c.phigrosZip.write(files));await assert.rejects(backups.get(id,profile,player.objectId),/校验/);
  await assert.rejects(backups.keep(raw,player,save,profile),/已有原始存档备份校验失败/,'a damaged duplicate is not a valid backup before an overwrite');
  datasets.set('cloud-save-backups',before);await backups.removeProfile('other');assert.equal((await backups.list(profile)).length,1);await backups.removeProfile(profile.id);assert.equal((await backups.list(profile)).length,0);
});
for(const provider of ['s3','qiniu'])test(`${provider} upload backs up first, conditionally switches the pointer, then verifies every byte`,async()=>{
  const c=environment(),original=await archive(c),candidate=await archive(c,{score:970000}),cloud=fakeCloud(c,original,{provider}),expected=await cloud.client.latest();
  let backed=false;const result=await cloud.client.upload(expected,candidate,'fixture-new-summary',async bytes=>{assert.deepEqual(Array.from(bytes),Array.from(original));assert.equal(cloud.calls.some(call=>call.url.endsWith('/fileTokens')),false);backed=true;});
  assert.equal(backed,true);assert.deepEqual(Array.from(result.bytes),Array.from(candidate));assert.equal(result.save.gameFile.objectId,'new-file');
  const commit=cloud.calls.find(call=>call.url.includes('/classes/_GameSave/')),condition=JSON.parse(new URL(commit.url).searchParams.get('where'));
  assert.equal(condition.updatedAt.iso,expected.save.updatedAt);assert.equal(condition.gameFile.objectId,'old-file');assert.equal(condition.user.objectId,'fixture-owner');
  for(const call of cloud.calls.filter(call=>!call.url.includes('fixture.tapapis.cn/1.1')))assert.equal(call.headers?.['X-LC-Session'],undefined,'session tokens stay on the game API origin');
});
test('backup failure stops before any remote write',async()=>{
  const c=environment(),raw=await archive(c),cloud=fakeCloud(c,raw),expected=await cloud.client.latest();
  await assert.rejects(cloud.client.upload(expected,raw,'fixture',async()=>{throw Error('disk full');}),/disk full/);assert.equal(cloud.calls.some(call=>call.method==='POST'||call.method==='PUT'),false);
});
test('ownership mismatch and a changed preview stop upload before mutation',async()=>{
  const c=environment(),raw=await archive(c);await assert.rejects(fakeCloud(c,raw,{wrongOwner:true}).client.latest(),/归属/);
  const cloud=fakeCloud(c,raw),expected=await cloud.client.latest();expected.save.updatedAt='2020-01-01';await assert.rejects(cloud.client.upload(expected,raw,'fixture',async()=>{}),/已变化/);assert.equal(cloud.calls.some(call=>call.url.endsWith('/fileTokens')),false);
});
for(const options of [{failPart:true},{conflict:true},{changeBeforeCommit:true}])test(`failed or raced upload cannot overwrite current cloud data: ${JSON.stringify(options)}`,async()=>{
  const c=environment(),raw=await archive(c),cloud=fakeCloud(c,raw,options),expected=await cloud.client.latest();await assert.rejects(cloud.client.upload(expected,raw,'fixture',async()=>{}));assert.equal(cloud.record().gameFile.objectId,'old-file');
});
test('a lost update response is resolved by verified readback; secrets never enter errors',async()=>{
  const c=environment(),raw=await archive(c),cloud=fakeCloud(c,raw,{loseResponse:true}),expected=await cloud.client.latest();const result=await cloud.client.upload(expected,raw,'fixture',async()=>{});assert.equal(result.save.gameFile.objectId,'new-file');
  const failed=fakeCloud(c,raw,{loseResponse:true,badReadback:true}),next=await failed.client.latest();await assert.rejects(failed.client.upload(next,await archive(c,{score:990000}),'fixture',async()=>{}),error=>/暂无法确认/.test(error.message)&&!error.message.includes('secret'));
});
test('readback mismatch is reported as an incomplete verification after a remote write',async()=>{
  const c=environment(),raw=await archive(c),cloud=fakeCloud(c,raw,{badReadback:true}),expected=await cloud.client.latest();await assert.rejects(cloud.client.upload(expected,await archive(c,{score:990000}),'fixture',async()=>{}),/云端已写入.*回读核对未完成/);
});
test('only an exact verified upload receipt authorizes an intentional score rollback',async()=>{
  const c=environment(),raw=await archive(c),datasets=new Map(),client={readDataset:async id=>datasets.get(id),writeDataset:async(id,bytes)=>datasets.set(id,bytes)},backups=c.phigrosCloudSaves.backups(client),profile={id:'fixture-profile',server:'CN'},{player,save}=await fakeCloud(c,raw).client.latest();
  await backups.keep(raw,player,save,profile);assert.equal(await backups.confirmed(raw,player,save,profile),false);
  await backups.keep(raw,player,{...save,updatedAt:'2026-10-15'},profile,'upload');
  assert.equal(await backups.confirmed(raw,player,{...save,updatedAt:'2026-10-15'},profile),true);assert.equal(await backups.confirmed(raw,player,save,profile),false);assert.equal(await backups.confirmed(await archive(c,{score:990000}),player,{...save,updatedAt:'2026-10-15'},profile),false);
});
test('verified upload receipts link a validated account-bound before-upload original',async()=>{
  const c=environment(),raw=await archive(c),datasets=new Map(),client={readDataset:async id=>datasets.get(id),writeDataset:async(id,bytes)=>datasets.set(id,bytes)},backups=c.phigrosCloudSaves.backups(client),profile={id:'fixture-profile',server:'CN'},{player,save}=await fakeCloud(c,raw).client.latest();
  const beforeId=await backups.keep(raw,player,save,profile,'before-upload'),after={...save,updatedAt:'2026-10-15'},candidate=await archive(c,{score:960000});
  await backups.keep(candidate,player,after,profile,'upload',beforeId);const receipt=await backups.confirmation(candidate,player,after,profile);
  assert.equal(receipt.beforeUploadId,beforeId);assert.deepEqual(Array.from((await backups.get(receipt.beforeUploadId,profile,player.objectId)).bytes),Array.from(raw));
  assert.equal(await backups.confirmation(candidate,player,after,{...profile,id:'other-profile'}),null);
  await assert.rejects(backups.keep(candidate,player,after,profile,'upload','invalid'),/覆盖前备份编号无效/);
});
