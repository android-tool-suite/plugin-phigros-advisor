async function readDataset(ats, datasetId, maxBytes) {
  const opened = await ats.call('storage.dataset.openRead', {datasetId});
  if (!opened.found) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await ats.call('storage.dataset.read', {
        handle: opened.handle,
        offset: size,
        maxBytes: Math.min(131072, maxBytes - size)
      });
      const bytes = ats.decodeBase64(part.bytes);
      chunks.push(bytes);
      size += bytes.length;
      if (size > maxBytes) throw Object.assign(new Error('Dataset exceeds worker limit'), {code:'RESOURCE_LIMIT'});
      if (part.eof) break;
    }
  } finally {
    await ats.call('storage.dataset.abort', {handle: opened.handle}).catch(() => {});
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

// Read only the selected profile's entries; other profiles can make the outer ZIP very large.
async function summaryReadRange(ats,opened,offset,length){
  if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||offset+length>opened.size)throw Error('存档条目范围无效');
  const output=new Uint8Array(length);let read=0;
  while(read<length){const count=Math.min(131072,length-read),part=await ats.call('storage.dataset.read',{handle:opened.handle,offset:offset+read,maxBytes:count}),bytes=ats.decodeBase64(part.bytes);if(bytes.length!==count||(part.offset!=null&&part.offset!==offset+read))throw Error('存档分块不完整');output.set(bytes,read);read+=count;}
  return output;
}
function summaryInflate(input,size){
  const out=new Uint8Array(size);let position=0,bits=0,available=0,written=0;
  const take=count=>{while(available<count){if(position>=input.length)throw Error('压缩存档不完整');bits|=input[position++]<<available;available+=8;}const value=bits&((1<<count)-1);bits>>>=count;available-=count;return value;};
  const table=lengths=>{const counts=new Uint16Array(16),next=new Uint16Array(16),codes=new Map();let max=0,code=0;for(const length of lengths){if(length<0||length>15)throw Error('压缩编码无效');if(length){counts[length]++;max=Math.max(max,length);}}for(let length=1;length<=15;length++){code=(code+counts[length-1])<<1;next[length]=code;}lengths.forEach((length,symbol)=>{if(length){let value=next[length]++,reversed=0;for(let bit=0;bit<length;bit++){reversed=(reversed<<1)|(value&1);value>>>=1;}codes.set(length*65536+reversed,symbol);}});return{codes,max};};
  const symbol=tree=>{let code=0;for(let length=1;length<=tree.max;length++){code|=take(1)<<(length-1);const found=tree.codes.get(length*65536+code);if(found!==undefined)return found;}throw Error('压缩编码不完整');};
  const lengthBase=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258],lengthBits=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0],distanceBase=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577],distanceBits=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  let final=0;
  do{final=take(1);const type=take(2);if(type===0){bits=0;available=0;const length=take(16),inverse=take(16);if((length^inverse)!==65535||written+length>size)throw Error('压缩块长度无效');for(let i=0;i<length;i++)out[written++]=take(8);continue;}if(type===3)throw Error('压缩块类型无效');
    let literals,distances;
    if(type===1){literals=table(Array.from({length:288},(_,i)=>i<144?8:i<256?9:i<280?7:8));distances=table(Array(32).fill(5));}
    else{const literalCount=take(5)+257,distanceCount=take(5)+1,count=take(4)+4;const codeOrder=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15],codeLengths=Array(19).fill(0);for(let i=0;i<count;i++)codeLengths[codeOrder[i]]=take(3);const codeTree=table(codeLengths),lengths=[];while(lengths.length<literalCount+distanceCount){const item=symbol(codeTree);if(item<16)lengths.push(item);else{if(item===16&&!lengths.length)throw Error('压缩重复编码无效');const repeats=item===16?take(2)+3:item===17?take(3)+3:take(7)+11,value=item===16?lengths[lengths.length-1]:0;for(let n=0;n<repeats;n++)lengths.push(value);if(lengths.length>literalCount+distanceCount)throw Error('压缩编码长度无效');}}literals=table(lengths.slice(0,literalCount));distances=table(lengths.slice(literalCount));}
    while(true){const item=symbol(literals);if(item===256)break;if(item<256){if(written>=size)throw Error('存档展开超过声明大小');out[written++]=item;continue;}const index=item-257;if(index<0||index>=lengthBase.length)throw Error('压缩长度无效');const length=lengthBase[index]+take(lengthBits[index]),distanceSymbol=symbol(distances);if(distanceSymbol>=distanceBase.length)throw Error('压缩距离无效');const distance=distanceBase[distanceSymbol]+take(distanceBits[distanceSymbol]);if(distance>written||written+length>size)throw Error('压缩引用越界');for(let i=0;i<length;i++){out[written]=out[written-distance];written++;}}
  }while(!final);
  if(written!==size)throw Error('存档展开长度不匹配');return out;
}
function summaryCrc(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;}return(crc^0xffffffff)>>>0;}
async function profileEntries(ats,profileId){
  const opened=await ats.call('storage.dataset.openRead',{datasetId:'analysis-data'});if(!opened.found)return{};
  try{if(!Number.isSafeInteger(opened.size)||opened.size<22)throw Error('分析存档大小无效');
    const tail=await summaryReadRange(ats,opened,Math.max(0,opened.size-65557),Math.min(opened.size,65557)),tailView=new DataView(tail.buffer);let end=-1;for(let i=tail.length-22;i>=0;i--)if(tailView.getUint32(i,true)===0x06054b50){end=i;break;}if(end<0)throw Error('分析存档缺少目录');
    const count=tailView.getUint16(end+10,true),centralSize=tailView.getUint32(end+12,true),centralOffset=tailView.getUint32(end+16,true);if(count>4096||centralSize>1048576)throw Error('分析存档目录过大');
    const central=await summaryReadRange(ats,opened,centralOffset,centralSize),view=new DataView(central.buffer),scope=String(profileId).replace(/[^A-Za-z0-9._-]/g,'_').slice(0,80),names=new Map([[`saves/save-${scope}.json`,'save'],[`timeline-${scope}.json`,'exchange'],[`history/timeline-${scope}.json`,'timeline'],[`history/facts-${scope}.json`,'facts'],[`history/revisions-${scope}.json`,'revisions'],[`history/state-${scope}.json`,'historyState'],[`history/projection-${scope}.json`,'projection'],[`history/deletions-${scope}.json`,'deletions']]),result={};let cursor=0;
    for(let i=0;i<count;i++){if(cursor+46>central.length||view.getUint32(cursor,true)!==0x02014b50)throw Error('分析存档目录损坏');const method=view.getUint16(cursor+10,true),crc=view.getUint32(cursor+16,true),packed=view.getUint32(cursor+20,true),size=view.getUint32(cursor+24,true),nameLength=view.getUint16(cursor+28,true),extra=view.getUint16(cursor+30,true),comment=view.getUint16(cursor+32,true),local=view.getUint32(cursor+42,true),name=ats.decodeUtf8(central.subarray(cursor+46,cursor+46+nameLength));cursor+=46+nameLength+extra+comment;if(!names.has(name))continue;if(packed>8*1024*1024||size>8*1024*1024)throw Error('单个账号摘要超过读取限制');
      const header=await summaryReadRange(ats,opened,local,30),localView=new DataView(header.buffer);if(localView.getUint32(0,true)!==0x04034b50)throw Error('分析存档条目损坏');const start=local+30+localView.getUint16(26,true)+localView.getUint16(28,true),compressed=await summaryReadRange(ats,opened,start,packed),bytes=method===0?compressed:method===8?summaryInflate(compressed,size):null;if(!bytes||bytes.length!==size||summaryCrc(bytes)!==crc)throw Error('分析存档校验失败');result[names.get(name)]=JSON.parse(ats.decodeUtf8(bytes));
    }return result;
  }finally{await ats.call('storage.dataset.abort',{handle:opened.handle}).catch(()=>{});}
}
function summaryRks(save){
  const official=save.profile?.officialRks;
  if(typeof official==='number'&&Number.isFinite(official)&&official>=0)return official;
  const calculated=save.analysis?.calculatedRks;
  return typeof calculated==='number'&&Number.isFinite(calculated)&&calculated>=0?calculated:null;
}
async function summary(ats,configuration){
  const raw=await readDataset(ats,'profiles',262144);if(!raw)return{title:'尚未添加账号',detail:'打开工具添加账号',value:'—',state:'empty'};
  const root=JSON.parse(ats.decodeUtf8(raw)),profile=(root.profiles||[]).find(item=>item.id===(configuration ? configuration.profileId : root.selectedProfile));if(!profile)return{title:configuration?.profileId?'档案已移除':'尚未选择账号',detail:'长按卡片配置本地档案',value:'—',state:'empty'};
  const entries=await profileEntries(ats,profile.id);let save=entries.save;if(!save||!Array.isArray(save.records))return{title:profile.label,detail:'同步或恢复成绩后显示',value:'—',state:'empty'};
  const organized=!!(entries.historyState||entries.facts||entries.projection);let valid=true,timeline=entries.exchange||[];
  if(organized){
    const state=entries.historyState;if(!state||state.profileId!==profile.id||state.server!==(profile.server||'CN'))throw Error('时间线与当前档案不匹配');
    valid=Array.isArray(entries.timeline)&&phigrosHistoryModel.projectionValid(entries.facts,entries.revisions,state,entries.projection,save,entries.exchange||[],entries.deletions||[]);
    const personal=phigrosHistoryModel.workerPresentation(entries.facts,entries.revisions,state,save,valid?entries.timeline||[]:[],entries.deletions||[]);
    if(!personal.current)return{title:profile.label,detail:'当前没有显示的成绩，打开时间线管理可显示隐藏节点',value:'—',state:'empty',points:[]};
    const current=valid&&entries.projection.current?entries.projection.current:personal.current;
    save={profile:{...save.profile,...current.profile},records:[],analysis:{...current.analysis,calculatedRks:current.analysis?.calculatedRks??current.calculatedRks??null}};timeline=personal.timeline;
  }
  const now=Date.now(),cutoff=new Date(now);cutoff.setHours(0,0,0,0);const days=configuration&&[0,7,30,90].includes(Number(configuration.days))?Number(configuration.days):30;cutoff.setDate(cutoff.getDate()-(days-1));const unique=new Map();for(const event of timeline){const time=Number(event.timestamp)||Date.parse(event.saveTimestamp||''),value=event.newRks==null?NaN:Number(event.newRks);if(Number.isFinite(time)&&Number.isFinite(value)&&value>=0&&(!days||time>=cutoff.getTime())&&time<=now&&!unique.has(time))unique.set(time,value);}const points=[...unique].sort((a,b)=>a[0]-b[0]),delta=points.length>1?points[points.length-1][1]-points[0][1]:null;
  const verification=save.analysis?.status,range=days?`近${days}天`:'全部历史',sample=points.length<=512?points:points.filter((_,i)=>i===0||i===points.length-1||i%Math.ceil(points.length/510)===0);const warning=['missing-catalog','missing-charts','mismatch'].includes(verification)||!save.analysis?' · RKS 待核对':'',fallback=save.analysis?.catalogFallback?` · 暂用 ${save.analysis.versionLabel} 定数估算`:'';return{title:profile.label||save.profile?.playerId||'本地档案',detail:(delta==null?`${range}历史不足`:`${range} ${delta>=0?'+':''}${delta.toFixed(4)}`)+(!valid&&organized?' · 有历史待核对':'')+fallback+warning,value:summaryRks(save)==null?'—':summaryRks(save).toFixed(4),state:summaryRks(save)==null?'empty':'ready',points:sample.map(([timestamp,value])=>({timestamp,value}))};
}

async function configureWidget(ats,payload={}) {
  const raw=await readDataset(ats,'profiles',262144),root=raw?JSON.parse(ats.decodeUtf8(raw)):{};
  const draft=payload.configuration||{},profileId=Object.hasOwn(draft,'profileId')?String(draft.profileId):String(root.selectedProfile||'');
  const days=[0,7,30,90].includes(Number(draft.days))?String(draft.days):'30';
  return {configuration:{profileId,days},fields:[
    {key:'profileId',label:'固定档案',type:'select',options:(root.profiles||[]).map(p=>({value:p.id,label:p.label||p.id})),description:'工具内切换档案不会改变这张卡片。'},
    {key:'days',label:'历史范围',type:'select',options:[7,30,90,0].map(d=>({value:String(d),label:d?`近 ${d} 天`:'全部历史'}))}]};
}

async function readCapabilityBlob(ats, blobId, maxBytes) {
  const opened = await ats.call('storage.blob.openRead', {id:blobId});
  if (!opened.found) throw Object.assign(new Error('网络响应文件不存在'), {code:'NOT_FOUND'});
  const chunks=[];let offset=0;
  try {
    if(opened.size>maxBytes)throw Object.assign(new Error('网络响应超过大小限制'),{code:'RESOURCE_LIMIT'});
    while(true){const part=await ats.call('storage.blob.read',{handle:opened.handle,offset,maxBytes:131072});const bytes=ats.decodeBase64(part.bytes);chunks.push(bytes);offset+=bytes.length;if(part.eof)break;}
  } finally { await ats.call('storage.blob.close',{handle:opened.handle}).catch(()=>{}); }
  const output=new Uint8Array(offset);let cursor=0;for(const chunk of chunks){output.set(chunk,cursor);cursor+=chunk.length;}return output;
}

async function responseBytes(ats,response,maxBytes) {
  const blobId=response.bodyBlob?.id||response.blobId;
  try {
    const bytes=typeof response.body==='string'?ats.decodeBase64(response.body):blobId?await readCapabilityBlob(ats,blobId,maxBytes):new Uint8Array();
    if(bytes.length>maxBytes)throw Object.assign(new Error('网络响应超过大小限制'),{code:'RESOURCE_LIMIT'});
    return bytes;
  }finally{if(blobId)await ats.call('storage.blob.delete',{id:blobId}).catch(()=>{});}
}

async function responseJson(ats,response) {
  const raw=ats.decodeUtf8(await responseBytes(ats,response,2*1024*1024));
  let value={};try{value=raw?JSON.parse(raw):{};}catch(_){throw Object.assign(new Error(`服务器返回无法识别的数据（HTTP ${response.status}）`),{code:'INVALID_RESULT'});}
  if(response.status<200||response.status>=300)throw Object.assign(new Error(value.error||value.message||`HTTP ${response.status}`),{code:'NETWORK_ERROR',retryable:response.status>=500});
  return value;
}

async function writeBlob(ats,id,bytes){const opened=await ats.call('storage.blob.openWrite',{id});try{for(let offset=0;offset<bytes.length;offset+=131072)await ats.call('storage.blob.write',{handle:opened.handle,bytes:btoaBytes(bytes.subarray(offset,offset+131072))});return await ats.call('storage.blob.close',{handle:opened.handle});}catch(error){await ats.call('storage.blob.close',{handle:opened.handle}).catch(()=>{});throw error;}}
function btoaBytes(bytes){const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';let out='';for(let i=0;i<bytes.length;i+=3){const a=bytes[i],b=i+1<bytes.length?bytes[i+1]:0,c=i+2<bytes.length?bytes[i+2]:0,n=(a<<16)|(b<<8)|c;out+=chars[n>>>18&63]+chars[n>>>12&63]+(i+1<bytes.length?chars[n>>>6&63]:'=')+(i+2<bytes.length?chars[n&63]:'=');}return out;}

async function acquireCloudSave(ats,root){const profile=(root.profiles||[]).find(item=>item.id===root.selectedProfile);if(!profile)return{status:'skipped',reason:'no-selection'};const secret=await ats.call('storage.secret.get',{datasetId:'session-tokens',key:`token:${profile.id}`});if(!secret.found)return{status:'skipped',reason:'no-token'};const config=profile.server==='GLOBAL'?{appId:'kviehleldgxsagpozb',appKey:'tG9CTm0LDD736k9HMM9lBZrbeBGRmUkjSfNLDNib',base:'https://kviehlel.cloud.ap-sg.tapapis.com/1.1'}:{appId:'rAK3FfdieFob2Nn8Am',appKey:'Qr9AEqtuoSVS3zeD6iVbM4ZC0AtkJcQ89tywVyi0',base:'https://rak3ffdi.cloud.tds1.tapapis.cn/1.1'},headers={'X-LC-Id':config.appId,'X-LC-Key':config.appKey,'X-LC-Session':String(secret.value),'User-Agent':'LeanCloud-CSharp-SDK/1.0.3'};const player=await responseJson(ats,await ats.call('network.request',{url:`${config.base}/users/me`,method:'GET',headers}));if(!player.objectId)throw Object.assign(new Error('SessionToken 无法读取玩家信息'),{code:'UNAUTHORIZED'});const where=encodeURIComponent(JSON.stringify({user:{__type:'Pointer',className:'_User',objectId:player.objectId}})),saves=await responseJson(ats,await ats.call('network.request',{url:`${config.base}/gamesaves?skip=0&limit=100&where=${where}&include=cover,gameFile`,method:'GET',headers})),candidates=(saves.results||[]).filter(item=>item.gameFile&&item.gameFile.url);if(!candidates.length)throw Object.assign(new Error('没有找到可下载的云存档'),{code:'NOT_FOUND'});candidates.sort((a,b)=>String(b.modifiedAt?.iso||b.updatedAt||'').localeCompare(String(a.modifiedAt?.iso||a.updatedAt||'')));const saveInfo=candidates[0],download=await ats.call('network.request',{url:saveInfo.gameFile.url,method:'GET',headers:{}}),bytes=await responseBytes(ats,download,8*1024*1024),blobId=`pending.cloud.${profile.id}`;await writeBlob(ats,blobId,bytes);await ats.call('storage.kv.set',{key:'pending-cloud-sync',value:{profileId:profile.id,blobId,player,saveInfo,acquiredAt:Date.now()}});return{status:'acquired',profileId:profile.id,size:bytes.length};}

globalThis.atsWorkerMain = async function (input, ats) {
  if(input?.kind==='capability'&&input.method==='phigros.summary.configure')return configureWidget(ats,input.payload);
  if (input?.kind === 'capability' && input?.method === 'phigros.summary.get') {
    return summary(ats,input.payload?.configuration);
  }
  const profiles = await readDataset(ats, 'profiles', 262144);
  if (!profiles) return {status:'skipped', reason:'no-profile'};
  return acquireCloudSave(ats,JSON.parse(ats.decodeUtf8(profiles)));
};
