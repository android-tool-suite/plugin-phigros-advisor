(() => {
  const base='https://raw.githubusercontent.com/Catrong/phi-plugin-ill/main/';
  function candidates(record){
    const id=String(record.id||'').trim().replace(/\.0$/,'');
    const urls=id?[base+'illLow/'+encodeURIComponent(id)+'.png',base+'ill/'+encodeURIComponent(id)+'.png']:[];
    const hint=String(record.illustrationUrl||'');
    if(/^https:\/\//i.test(hint)&&!urls.includes(hint))urls.push(hint);
    return urls;
  }
  function imageType(bytes){
    if(bytes?.length>=8&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)return 'image/png';
    if(bytes?.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
    if(bytes?.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
    return null;
  }
  async function decodeImage(bytes,type){
    const url=URL.createObjectURL(new Blob([bytes],{type})),image=new Image();
    try{image.src=url;await image.decode();if(!image.naturalWidth||!image.naturalHeight)throw Error('invalid image');return {image,url};}
    catch(error){URL.revokeObjectURL(url);throw error;}
  }
  function errorKind(error){
    const code=String(error?.code||''),message=String(error?.message||'');
    if(/PERMISSION|UNAUTHORIZED|CAPABILITY_DENIED/.test(code)||/未授权|没有.*权限|permission denied/i.test(message))return 'permission';
    if(/TIMEOUT|DEADLINE/.test(code)||/超时|timeout/i.test(message))return 'timeout';
    return 'network';
  }
  async function loadOne(record,request,decode){
    const urls=candidates(record);let failure={reason:'missing'};
    for(const url of urls){
      let response;
      try{response=await request(url,{deadlineMs:30000});}
      catch(error){return {artwork:null,reason:errorKind(error)};}
      if(response.status<200||response.status>=300){failure={reason:'http',status:response.status};if(response.status===404)continue;return {artwork:null,...failure};}
      const type=imageType(response.bytes);
      if(!type){failure={reason:'invalid-image'};continue;}
      try{return {artwork:await decode(response.bytes,type),reason:null};}
      catch(_){failure={reason:'decode'};}
    }
    return {artwork:null,...failure};
  }
  async function load(records,request,{decode=decodeImage}={}){
    const result=new Array(records.length),cache=new Map();let cursor=0;
    await Promise.all(Array.from({length:Math.min(4,records.length)},async()=>{
      while(cursor<records.length){const index=cursor++,record=records[index],key=candidates(record).join('\n');
        if(!cache.has(key))cache.set(key,loadOne(record,request,decode));
        result[index]=await cache.get(key);
      }
    }));
    return {artworks:result.map(item=>item.artwork),failures:result.filter(item=>!item.artwork),loaded:result.filter(item=>item.artwork).length,total:records.length};
  }
  function status(result){
    if(!result.failures.length)return '曲绘 '+result.loaded+'/'+result.total+' 张已加载，确认预览后选择保存位置。';
    const reasons=[...new Set(result.failures.map(item=>item.reason==='permission'?'网络请求未授权，请在插件详情允许后重新生成':item.reason==='timeout'?'图源请求超时':item.reason==='http'?'图源返回 HTTP '+item.status:item.reason==='network'?'图源网络连接失败':item.reason==='missing'?'记录缺少曲目 ID':'图源未返回可解码的图片'))];
    return '曲绘 '+result.loaded+'/'+result.total+' 张已加载；'+reasons.join('；')+'。未取得曲绘的卡片保留成绩文字。';
  }
  function release(artworks){for(const url of new Set(artworks.filter(Boolean).map(item=>item.url)))URL.revokeObjectURL(url);}
  globalThis.phigrosArtworks={candidates,imageType,load,status,release};
})();
