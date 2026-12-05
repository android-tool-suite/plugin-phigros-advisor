(() => {
  // The RPC envelope is limited to 256 KiB; reserve room for base64, URL and headers.
  const maxUploadBytes=176*1024,maxBackupBytes=32*1024*1024,datasetId='cloud-save-backups';
  const encode=value=>new TextEncoder().encode(JSON.stringify(value));
  const decode=bytes=>JSON.parse(new TextDecoder().decode(bytes));
  const digest=bytes=>phigrosLogin.md5(bytes);
  const mutations=new WeakMap();
  const stamp=save=>save.modifiedAt?.iso||save.updatedAt||'';
  const same=(a,b)=>a?.objectId===b?.objectId&&a?.updatedAt===b?.updatedAt&&stamp(a||{})===stamp(b||{})&&a?.gameFile?.objectId===b?.gameFile?.objectId&&a?.summary===b?.summary;
  function bounded(bytes){if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>maxUploadBytes)throw Error('原始存档无效或超过当前 176 KiB 上传上限');}
  function metadata(player,save,profile,kind){
    return {formatVersion:1,profileId:profile.id,server:profile.server||'CN',objectId:player.objectId,kind,capturedAt:new Date().toISOString(),saveInfo:{objectId:save.objectId,updatedAt:save.updatedAt,modifiedAt:save.modifiedAt,summary:save.summary,gameFile:{objectId:save.gameFile?.objectId,metaData:save.gameFile?.metaData}}};
  }
  function backups(client,writeDataset=client.writeDataset){
    const readRaw=async()=>{const bytes=await client.readDataset(datasetId,maxBackupBytes);return bytes?phigrosZip.read(bytes,{maxEntries:4096,maxExpandedBytes:maxBackupBytes}):new Map();};
    const read=async()=>{await mutations.get(client)?.catch(()=>{});return readRaw();};
    const write=async files=>{const packed=phigrosZip.write(files);if(packed.length>maxBackupBytes)throw Error('原始存档备份已达 32 MiB，请先在本地存档中清理，或在数据管理中导出备份');await writeDataset(datasetId,packed);};
    function mutate(action){const operation=(mutations.get(client)||Promise.resolve()).catch(()=>{}).then(async()=>action(await readRaw()));mutations.set(client,operation);return operation;}
    const owned=(meta,profile)=>meta.profileId===profile.id&&meta.server===(profile.server||'CN');
    function entries(files){return [...files].flatMap(([name,bytes])=>/^[a-f0-9]{64}\.json$/.test(name)&&files.has(name.replace('.json','.zip'))?[{...decode(bytes),id:name.slice(0,-5)}]:[]);}
    function entry(files,id,profile){
      if(!/^[a-f0-9]{64}$/.test(id))throw Error('备份编号无效');
      const raw=files.get(`${id}.zip`),data=files.get(`${id}.json`);if(!raw||!data)throw Error('原始存档备份不存在，请重新选择');
      const meta=decode(data);if(!owned(meta,profile))throw Error('此备份与目标账号不匹配');return {bytes:raw,meta};
    }
    function keep(bytes,player,save,profile,kind='download',beforeUploadId=null){return mutate(async files=>{
      const meta=metadata(player,save,profile,kind),checksum=digest(bytes);
      if(beforeUploadId!==null){if(kind!=='upload'||!/^[a-f0-9]{64}$/.test(beforeUploadId))throw Error('覆盖前备份编号无效');meta.beforeUploadId=beforeUploadId;}
      const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode([meta.profileId,meta.server,meta.objectId,meta.saveInfo,checksum]))),byte=>byte.toString(16).padStart(2,'0')).join('');
      if(files.has(`${id}.zip`)){
        const stored=files.get(`${id}.zip`),storedMeta=files.get(`${id}.json`);
        if(!storedMeta||stored.length!==bytes.length||digest(stored)!==checksum||decode(storedMeta).checksum!==checksum)throw Error('已有原始存档备份校验失败，请先导出检查，已停止写入云端');
        return id;
      }
      files.set(`${id}.zip`,bytes);files.set(`${id}.json`,encode({...meta,checksum,size:bytes.length}));
      await write(files);return id;
    });}
    async function list(profile){
      return entries(await read()).filter(meta=>owned(meta,profile)).sort((a,b)=>String(b.capturedAt||'').localeCompare(String(a.capturedAt||''))||a.id.localeCompare(b.id));
    }
    async function get(id,profile,playerId){
      const {bytes:raw,meta}=entry(await read(),id,profile);if(meta.objectId!==playerId)throw Error('此备份与目标账号不匹配');
      if(digest(raw)!==meta.checksum||raw.length!==meta.size)throw Error('原始存档备份校验失败');
      return {bytes:raw,meta};
    }
    function rename(id,profile,label){return mutate(async files=>{
      const {meta}=entry(files,id,profile),value=String(label).trim();
      if(Array.from(value).length>40||/[\x00-\x1f\x7f]/.test(value))throw Error('名称最多 40 个字符，不能包含换行或控制字符');
      const updated={...meta};if(value)updated.label=value;else delete updated.label;
      files.set(`${id}.json`,encode(updated));await write(files);return {...updated,id};
    });}
    function removal(files,ids,profile){
      if(!Array.isArray(ids)||!ids.length||ids.length>4096)throw Error('请先选择要删除的存档');
      const requested=new Set(ids);for(const id of requested)entry(files,id,profile);
      const all=entries(files),selected=new Set(requested);let changed;
      do{changed=false;for(const meta of all)if(meta.beforeUploadId&&selected.has(meta.beforeUploadId)&&!selected.has(meta.id)){
        if(!owned(meta,profile))throw Error('存档关联到其他档案，已停止删除');selected.add(meta.id);changed=true;
      }}while(changed);
      const items=all.filter(meta=>selected.has(meta.id));
      return {items,ids:items.map(meta=>meta.id),relatedCount:items.length-requested.size,totalBytes:items.reduce((sum,meta)=>sum+(Number(meta.size)||0),0)};
    }
    const planRemove=async(ids,profile)=>removal(await read(),ids,profile);
    function remove(ids,profile){return mutate(async files=>{
      const plan=removal(files,ids,profile);if(plan.relatedCount)throw Error('本地存档关联已变化，请重新确认需一并删除的上传记录');
      for(const id of plan.ids){files.delete(`${id}.json`);files.delete(`${id}.zip`);}await write(files);return {removed:plan.ids.length};
    });}
    function removeProfile(profileId){return mutate(async files=>{
      let changed=false;
      for(const [name,bytes] of files)if(name.endsWith('.json')&&decode(bytes).profileId===profileId){files.delete(name);files.delete(name.replace('.json','.zip'));changed=true;}
      if(changed)await write(files);
    });}
    async function confirmation(bytes,player,save,profile){
      return (await list(profile)).find(meta=>meta.kind==='upload'&&meta.objectId===player.objectId&&meta.checksum===digest(bytes)&&same(meta.saveInfo,save))||null;
    }
    const confirmed=async(...args)=>!!await confirmation(...args);
    return {keep,list,get,rename,planRemove,remove,removeProfile,confirmed,confirmation};
  }
  function createClient(request,config,sessionToken){
    const headers={'X-LC-Id':config.appId,'X-LC-Key':config.appKey,'X-LC-Session':sessionToken,'User-Agent':'LeanCloud-CSharp-SDK/1.0.3'};
    async function json(url,options={},label='云存档请求'){
      let response;try{response=await request(url,options);}catch(_){throw Error(`${label}失败，请检查网络或功能权限后重试`);}
      let value={};try{value=response.text?JSON.parse(response.text):{};}catch(_){throw Error(`${label}返回无效数据（HTTP ${response.status}）`);}
      if(response.status<200||response.status>=300){const error=Error(value.code===305?'云端存档已变化，请重新预览后上传':`${label}失败（HTTP ${response.status}）`);error.code=value.code;throw error;}
      return value;
    }
    const api=(path,method='GET',body)=>json(config.base+path,{method,headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},body:body?encode(body):null});
    async function latest(){
      const player=await api('/users/me');if(!player.objectId)throw Error('当前登录无法读取玩家信息，请重新登录');
      const where=encodeURIComponent(JSON.stringify({user:{__type:'Pointer',className:'_User',objectId:player.objectId}}));
      const result=await api(`/gamesaves?skip=0&limit=100&where=${where}&include=gameFile&order=-updatedAt`);
      const saves=(result.results||[]).filter(save=>save.gameFile?.url).sort((a,b)=>stamp(b).localeCompare(stamp(a)));
      const save=saves[0];if(!save)throw Error('请先在游戏内创建一次云存档，再使用上传功能');
      if(save.user?.objectId!==player.objectId||!save.objectId||!save.gameFile.objectId||!save.updatedAt)throw Error('云端存档归属或版本信息不完整，已停止上传');
      return {player,save};
    }
    async function download(save){
      let response;try{response=await request(save.gameFile.url);}catch(_){throw Error('下载云存档失败，请检查网络或功能权限');}
      if(response.status<200||response.status>=300)throw Error(`下载云存档失败（HTTP ${response.status}）`);
      const expected=save.gameFile.metaData?._checksum;
      if(expected&&digest(response.bytes)!==String(expected).toLowerCase())throw Error('下载的云存档校验失败，已停止上传');
      return response.bytes;
    }
    async function upload(expected,bytes,summary,beforeWrite,onCandidate=async()=>{}){
      bounded(bytes);await phigrosSaveParser.inspectUpload(bytes);
      let current=await latest();if(current.player.objectId!==expected.player.objectId||!same(current.save,expected.save))throw Error('云端存档已变化，请重新预览后上传');
      const original=await download(current.save);await beforeWrite(original,current.player,current.save);
      const checksum=digest(bytes),owner=current.player.objectId,acl={[owner]:{read:true,write:true}};
      const token=await api('/fileTokens','POST',{name:'.save',__type:'File',ACL:acl,prefix:'gamesaves',metaData:{size:bytes.length,_checksum:checksum,prefix:'gamesaves'}});
      if(!token.objectId)throw Error('云端未返回有效的文件编号，原云存档保持不变');
      let callbackToken=token.token;
      if(token.provider==='s3'){
        let url;try{url=new URL(token.upload_url);}catch(_){throw Error('云端上传地址无效');}
        if(url.protocol!=='https:'||url.username||url.password||!url.hostname.endsWith('.amazonaws.com'))throw Error('云端上传地址不受支持');
        let response;try{response=await request(url.href,{method:'PUT',headers:{'Content-Type':token.mime_type||'application/octet-stream','Cache-Control':'public, max-age=31536000'},body:bytes});}catch(_){throw Error('上传存档文件失败，原云存档保持不变');}
        if(response.status<200||response.status>=300)throw Error(`上传存档文件失败（HTTP ${response.status}），原云存档保持不变`);
        const etag=String(response.headers?.etag?.[0]||'').replace(/"/g,'').toLowerCase();if(etag&&etag!==checksum)throw Error('上传文件校验失败，原云存档保持不变');
      }else if(token.provider==='qiniu'&&token.bucket&&token.key&&token.token){
        const key=btoa(String.fromCharCode(...new TextEncoder().encode(token.key))).replace(/\+/g,'-').replace(/\//g,'_');
        const base=`https://upload.qiniup.com/buckets/${encodeURIComponent(token.bucket)}/objects/${key}/uploads`,auth={Authorization:`UpToken ${token.token}`};
        const begin=await json(base,{method:'POST',headers:auth},'创建上传');if(!begin.uploadId)throw Error('云端未返回上传编号');
        const partUrl=`${base}/${encodeURIComponent(begin.uploadId)}`;
        const part=await json(`${partUrl}/1`,{method:'PUT',headers:{...auth,'Content-Type':'application/octet-stream'},body:bytes},'上传存档文件');
        if(!part.etag||part.md5&&String(part.md5).toLowerCase()!==checksum)throw Error('上传文件校验失败，原云存档保持不变');
        await json(partUrl,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:encode({parts:[{partNumber:1,etag:part.etag}]})},'完成上传');
        callbackToken=btoa(String.fromCharCode(...new TextEncoder().encode(token.key)));
      }else throw Error('暂不支持此云端存储服务，原云存档保持不变');
      if(!callbackToken)throw Error('上传回执无效，原云存档保持不变');
      await api('/fileCallback','POST',{result:true,token:callbackToken});
      current=await latest();if(current.player.objectId!==owner||!same(current.save,expected.save))throw Error('云端存档已变化，请重新预览后上传');
      await onCandidate({candidateFileId:token.objectId});
      // LeanCloud's conditional update rejects code 305 if another client changes the record.
      const where=encodeURIComponent(JSON.stringify({updatedAt:{__type:'Date',iso:expected.save.updatedAt},gameFile:{__type:'Pointer',className:'_File',objectId:expected.save.gameFile.objectId},user:{__type:'Pointer',className:'_User',objectId:owner}}));
      let updateError;try{await api(`/classes/_GameSave/${encodeURIComponent(expected.save.objectId)}?where=${where}`,'PUT',{summary,modifiedAt:{__type:'Date',iso:new Date().toISOString()},gameFile:{__type:'Pointer',className:'_File',objectId:token.objectId}});}catch(error){if(error.code===305)throw error;updateError=error;}
      try{
        const verified=await latest();if(verified.save.objectId!==expected.save.objectId||verified.save.gameFile.objectId!==token.objectId||verified.save.summary!==summary)throw Error('云端记录不匹配');
        const received=await download(verified.save);if(received.length!==bytes.length||received.some((value,index)=>value!==bytes[index]))throw Error('云端文件不匹配');
        return {...verified,bytes:received};
      }catch(_){throw Error(updateError?'云端写入结果暂无法确认；请重新预览核对，原存档已备份，请勿连续重试':'云端已写入，但回读核对未完成；请重新预览核对，原存档已备份');}
    }
    return {latest,download,upload};
  }
  globalThis.phigrosCloudSaves={maxUploadBytes,datasetId,backups,createClient,bounded,digest};
})();
