(() => {
  const clone=value=>JSON.parse(JSON.stringify(value)),key=r=>`${r.id}|${r.level}`;
  const canonical=value=>JSON.stringify(normalize(value));
  function normalize(value){if(Array.isArray(value))return value.map(normalize);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,normalize(value[k])]));return value;}
  // Portable SHA-256: this module is also bundled into the restricted Worker.
  function hash(value){
    const input=typeof value==='string'?value:canonical(value),bytes=[];
    for(const point of input){const n=point.codePointAt(0);if(n<128)bytes.push(n);else if(n<2048)bytes.push(192|(n>>6),128|(n&63));else if(n<65536)bytes.push(224|(n>>12),128|((n>>6)&63),128|(n&63));else bytes.push(240|(n>>18),128|((n>>12)&63),128|((n>>6)&63),128|(n&63));}
    const length=bytes.length*8;bytes.push(128);while(bytes.length%64!==56)bytes.push(0);for(let i=7;i>=0;i--)bytes.push(Math.floor(length/2**(8*i))&255);
    const primes=[],initial=[],constants=[];for(let n=2;constants.length<64;n++){if(primes.some(p=>n%p===0))continue;primes.push(n);if(initial.length<8)initial.push((Math.sqrt(n)%1*2**32)|0);constants.push((Math.cbrt(n)%1*2**32)|0);}
    const rotate=(n,b)=>(n>>>b)|(n<<(32-b)),words=new Int32Array(64),state=initial.slice();
    for(let offset=0;offset<bytes.length;offset+=64){for(let i=0;i<16;i++)words[i]=(bytes[offset+4*i]<<24)|(bytes[offset+4*i+1]<<16)|(bytes[offset+4*i+2]<<8)|bytes[offset+4*i+3];for(let i=16;i<64;i++){const a=words[i-15],b=words[i-2];words[i]=(words[i-16]+(rotate(a,7)^rotate(a,18)^(a>>>3))+words[i-7]+(rotate(b,17)^rotate(b,19)^(b>>>10)))|0;}
      let [a,b,c,d,e,f,g,h]=state;for(let i=0;i<64;i++){const t=(h+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+constants[i]+words[i])|0,u=((rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c)))|0;[a,b,c,d,e,f,g,h]=[(t+u)|0,a,b,c,(d+t)|0,e,f,g];}for(const [i,n] of [a,b,c,d,e,f,g,h].entries())state[i]=(state[i]+n)|0;
    }return state.map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
  }
  const raw=r=>({id:r.id,title:r.title||r.id,level:r.level,score:r.score,accuracy:r.accuracy,fc:r.fc??null});
  const snapshot=save=>({profile:{gameVersion:save.profile?.gameVersion??null,officialRks:save.profile?.officialRks??null,saveUpdatedAt:save.profile?.saveUpdatedAt||null,challengeModeRank:save.profile?.challengeModeRank??null},records:(save.records||[]).map(raw)});
  const signature=save=>hash([save.profile?.gameVersion??null,save.profile?.officialRks??null,save.profile?.challengeModeRank??null,(save.records||[]).map(r=>[key(r),r.score,r.accuracy,r.fc??null]).sort((a,b)=>a[0].localeCompare(b[0]))]);
  const scope=id=>String(id||'').replace(/[^A-Za-z0-9._-]/g,'_').slice(0,80);
  const paths=id=>{const s=scope(id);return{facts:`history/facts-${s}.json`,revisions:`history/revisions-${s}.json`,state:`history/state-${s}.json`,projection:`history/projection-${s}.json`,legacy:`history/legacy-${s}.json`,operations:`history/operations-${s}.json`,deletions:`history/deletions-${s}.json`,timeline:`history/timeline-${s}.json`,exchange:`timeline-${s}.json`};};
  const encode=value=>new TextEncoder().encode(JSON.stringify(value)),decode=bytes=>JSON.parse(new TextDecoder().decode(bytes));
  const emptyView=()=>({hidden:[],notes:{}}),hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
  function cleanEvent(event){const e=clone(event);delete e.historyFactId;delete e.historyDigest;return e;}
  function factId(event,profile){const changes=(event.rawChanges||event.changes||[]).map(c=>c.key?{key:c.key,old:c.old?[c.old.score,c.old.accuracy,c.old.fc??null]:null,next:c.next?[c.next.score,c.next.accuracy,c.next.fc??null]:null}:{key:key(c),old:[c.oldScore??null,c.oldAccuracy??null,c.oldFc??null],next:[c.newScore??null,c.newAccuracy??null,c.newFc??null]});return hash([profile.id,profile.server||'CN',event.schemaVersion||1,event.timestamp,event.saveTimestamp,event.source||null,event.previousSource||null,changes,event.origin||null,event.operationId||null,event.baseline?signature(event.baseline):null]);}
  const observationKey=(event,profile)=>hash([profile.id,profile.server||'CN',Number(event.timestamp)||Date.parse(event.saveTimestamp||''),Date.parse(event.saveTimestamp||event.source?.saveUpdatedAt||'')||null]);
  function makeFact(event,profile){const e=cleanEvent(event),digest=factId(e,profile);return{id:hex(event.historyFactId)&&event.historyDigest===digest?event.historyFactId:digest,digest,key:observationKey(e,profile),event:e};}
  function removed(fact,deletions,profile){const identity=observationKey(fact.event,profile);return deletions.some(d=>d.id===fact.id||d.key===identity);}
  function validateFact(f,profile){const digest=factId(f.event,profile);if(!hex(f.id)||(f.digest?f.digest!==digest:f.id!==digest)||f.key&&f.key!==observationKey(f.event,profile))throw Error('历史节点校验失败，已保留原数据');}
  function readModel(files,profile,store,latest){
    const p=paths(profile.id),legacy=files.get(p.legacy)||files.get(p.exchange)||encode([]),deletions=decode(files.get(p.deletions)||encode([]));let facts,revisions,state;
    if(!Array.isArray(deletions)||deletions.some(d=>!hex(d.id)||!hex(d.key)))throw Error('历史删除标记无效');
    if(files.has(p.facts)){
      facts=decode(files.get(p.facts));revisions=decode(files.get(p.revisions)||encode([]));state=decode(files.get(p.state)||encode(null));
      if(!Array.isArray(facts)||!Array.isArray(revisions)||!state||![1,2].includes(state.formatVersion)||state.profileId!==profile.id||state.server!==(profile.server||'CN')||!Array.isArray(state.knownFactIds))throw Error('时间线数据与当前账号不匹配');
      const ids=new Set();for(const f of facts){validateFact(f,profile);if(ids.has(f.id))throw Error('历史节点编号重复');ids.add(f.id);}
      const observations=new Set(facts.map(f=>observationKey(f.event,profile)));
      const imported=files.get(p.exchange)?decode(files.get(p.exchange)):[];if(!Array.isArray(imported))throw Error('历史交换数据无效');
      for(const e of [...imported].reverse()){const f=makeFact(e,profile);if(!ids.has(f.id)&&!observations.has(f.key)){facts.push(f);ids.add(f.id);observations.add(f.key);}}
      if(state.formatVersion===1&&state.activeRevisionId&&!revisions.some(r=>r.id===state.activeRevisionId))throw Error('原整理方案缺失，请恢复完整备份');
    }else{
      let events=decode(legacy);if(!Array.isArray(events))throw Error('本地历史格式无效');
      if(events.length&&events.every(e=>e.schemaVersion!==2)){try{events=phigrosHistory.convertLegacy(events,store,latest);}catch(_){/* Opaque evidence remains visible and is never fabricated. */}}
      if(!events.length&&!deletions.length&&latest?.records)events=[phigrosHistory.event(null,latest,store)];
      facts=[...events].reverse().map(e=>makeFact(e,profile)).filter(f=>!removed(f,deletions,profile));revisions=[];state={formatVersion:2,profileId:profile.id,server:profile.server||'CN',view:emptyView(),activeRevisionId:null,knownFactIds:facts.map(f=>f.id),undo:[],redo:[]};
    }
    facts.sort((a,b)=>(a.event.timestamp||0)-(b.event.timestamp||0));
    const provisional={profile:{id:profile.id,server:profile.server||'CN'},facts,revisions,state,legacy,deletions,latest};
    if(facts.some(f=>removed(f,deletions,profile))){const known=new Set(state.knownFactIds),retained=replay(provisional).filter(f=>!removed(f,deletions,profile)).map(f=>({...f,pending:!known.has(f.id)}));facts=retained.every(f=>f.save)?rebaseFacts(retained,profile,store):retained.map(({save,error,cacheAnchor,...f})=>f);}
    return{...provisional,facts};
  }
  function view(model){
    if(model.state.view)return clone(model.state.view);
    const old=model.revisions.find(r=>r.id===model.state.activeRevisionId)?.view||{},hidden=new Set([...(old.hidden||[]),...(model.state.suppressedFactIds||[]).filter(id=>!(old.auditIncluded||[]).includes(id))]);
    const start=model.facts.findIndex(f=>f.id===old.startId);if(start>=0)for(const f of model.facts.slice(0,start))hidden.add(f.id);
    for(const group of old.groups||[])for(const id of group.slice(0,-1))hidden.add(id);
    return{hidden:[...hidden],notes:{...(old.notes||{})}};
  }
  function token(model){return model.state.formatVersion===1&&!model.deletions?.length?hash([model.profile,model.facts.map(f=>f.id),model.revisions,model.state]):hash([model.profile,model.facts.map(f=>[f.id,f.digest||factId(f.event,model.profile)]),model.state,model.deletions||[]]);}
  const cloneModel=model=>({...clone({...model,legacy:null,latest:null}),legacy:model.legacy,latest:model.latest});
  function flatten(model){const next=cloneModel(model),v=view(model);next.state={formatVersion:2,profileId:model.profile.id,server:model.profile.server,knownFactIds:model.state.knownFactIds.filter(id=>model.facts.some(f=>f.id===id)),view:v,activeRevisionId:null,undo:[],redo:[]};next.revisions=[];return next;}
  function pending(model){const known=new Set(model.state.knownFactIds);return model.facts.filter(f=>!known.has(f.id));}
  function sameSnapshot(a,b){if(!a||!b||a.records.length!==b.records.length)return false;for(const field of ['gameVersion','officialRks','challengeModeRank'])if((a.profile[field]??null)!==(b.profile[field]??null))return false;const before=new Map(a.records.map(r=>[key(r),r]));return b.records.every(r=>{const old=before.get(key(r));return old&&old.score===r.score&&old.accuracy===r.accuracy&&(old.fc??null)===(r.fc??null);});}
  function* walk(model,facts=model.facts){
    let records=null;
    for(const fact of facts){const e=fact.event;try{
      if(e.schemaVersion!==2)throw Error('旧节点缺少完整成绩依据');
      if(e.baseline)records=new Map(e.baseline.records.map(r=>[key(r),raw(r)]));else if(!e.previousSource)records=new Map();
      if(!records)throw Error('历史缺少起始快照');
      for(const c of e.rawChanges){const old=records.get(c.key);if(c.old?(!old||old.score!==c.old.score||Math.abs(old.accuracy-c.old.accuracy)>1e-6||old.fc!=null&&c.old.fc!=null&&old.fc!==c.old.fc):!!old)throw Error('历史成绩不连续');if(c.next)records.set(c.key,raw(c.next));else records.delete(c.key);}
      yield{...fact,save:{profile:{...e.source},records:[...records.values()]}};
    }catch(error){records=null;const latest=model.latest,stamp=Date.parse(e.saveTimestamp||e.source?.saveUpdatedAt||'');
      if(latest&&fact===facts.at(-1)&&Number.isFinite(stamp)&&stamp===Date.parse(latest.profile?.saveUpdatedAt||'')){const saved=snapshot(latest);records=new Map(saved.records.map(r=>[key(r),r]));yield{...fact,save:saved,cacheAnchor:true};}
      else yield{...fact,save:null,error:error.message};
    }}
  }
  function replay(model){const known=new Set(model.state.knownFactIds),result=new Map();for(const f of walk(model,model.facts.filter(f=>known.has(f.id))))result.set(f.id,f);if(pending(model).length)for(const f of walk(model))if(!known.has(f.id))result.set(f.id,f);return model.facts.map(f=>result.get(f.id)||{...f,save:null,error:'缺少完整成绩依据'});}
  function entries(model){const v=view(model),hidden=new Set(v.hidden),known=new Set(model.state.knownFactIds);return replay(model).map(f=>({...f,hidden:hidden.has(f.id)||!known.has(f.id),archived:hidden.has(f.id)||!known.has(f.id),pending:!known.has(f.id),note:v.notes?.[f.id]||''}));}
  function latestEntry(model){const known=new Set(model.state.knownFactIds),hidden=new Set(view(model).hidden);let last=null;for(const f of walk(model,model.facts.filter(f=>known.has(f.id))))if(!hidden.has(f.id))last=f;return last;}
  function currentSave(model,actual){const last=latestEntry(model);if(!last?.save)return null;const stats={cleared:[0,0,0,0],fullCombo:[0,0,0,0],phi:[0,0,0,0],unknownFc:[0,0,0,0]};for(const r of last.save.records){const i=['EZ','HD','IN','AT'].indexOf(r.level);if(i<0||r.score<=0)continue;if(r.score>=700000)stats.cleared[i]++;if(r.score>=1000000)stats.phi[i]++;if(r.score>=1000000||r.fc===true)stats.fullCombo[i]++;else if(r.fc==null)stats.unknownFc[i]++;}return{...actual,profile:{...actual?.profile,...last.save.profile,...stats,cloudInfoUpdatedAt:actual?.profile?.saveUpdatedAt||null},records:sameSnapshot(snapshot(actual||{}),last.save)&&actual?.records?actual.records:last.save.records,pushTargetCache:sameSnapshot(snapshot(actual||{}),last.save)?actual?.pushTargetCache:null,historyFactId:last.id};}
  function headMatches(model){const last=latestEntry(model);return !last||!!last.save;}
  function matching(model,target){if(target.profile?.gameVersion==null)return[];return entries(model).filter(f=>!f.pending&&f.save&&sameSnapshot(f.save,snapshot(target)));}
  function materializeTimeline(model,store){
    const rows=entries(model).filter(f=>!f.hidden),valid=rows.filter(f=>f.save);if(valid.some(f=>f.save.profile.gameVersion==null)){try{const inferred=phigrosHistory.inferVersions(valid.map(f=>f.save),store,valid.map(f=>f.event.newRks));valid.forEach((f,i)=>{f.save=inferred[i];});}catch(_){}}
    const result=[];let previous=null;for(const f of rows){const e=f.event;if(!f.save){result.push({...clone(e),factId:f.id,note:f.note});previous=null;continue;}
      const rebuilt=phigrosHistory.event(previous,f.save,store);rebuilt.timestamp=e.timestamp;rebuilt.saveTimestamp=e.saveTimestamp;rebuilt.factId=f.id;if(e.origin)rebuilt.origin=e.origin;if(f.note)rebuilt.note=f.note;
      if(phigrosHistory.meaningful(rebuilt))result.push(rebuilt);previous=f.save;
    }return result.reverse();
  }
  function cacheSummary(model,actual,store){const current=currentSave(model,actual);if(!current)return null;const value=phigrosHistory.evaluate(current,store);return{factId:current.historyFactId,profile:current.profile,count:current.records.length,analysis:value.analysis};}
  function writeModel(files,model,timeline,actual,store){const p=paths(model.profile.id);files.set(p.facts,encode(model.facts));files.set(p.revisions,encode(model.revisions));files.set(p.state,encode(model.state));files.set(p.deletions,encode(model.deletions||[]));if(!files.has(p.legacy)||model.purgeLegacy)files.set(p.legacy,model.purgeLegacy?encode([]):model.legacy);files.set(p.exchange,encode(model.facts.map(f=>({...f.event,historyFactId:f.id,historyDigest:f.digest||factId(f.event,model.profile)})).reverse()));files.set(p.timeline,encode(timeline));files.set(p.projection,encode({formatVersion:2,activeRevisionId:model.state.activeRevisionId,view:hash(view(model)),deletions:hash(model.deletions||[]),facts:hash(model.facts.map(f=>[f.id,f.digest||factId(f.event,model.profile)])),known:hash([...model.state.knownFactIds].sort()),head:signature(actual),current:store?cacheSummary(model,actual,store):null}));}
  function projectionValid(facts,revisions,state,projection,actual,exchange=[],deletions=[]){
    if(!state||!projection||projection.formatVersion!==2||state.profileId==null||(state.activeRevisionId??null)!==(projection.activeRevisionId??null))return false;
    const profile={id:state.profileId,server:state.server},model={profile,facts:facts||[],revisions:revisions||[],state,deletions,latest:actual};
    if(!Array.isArray(facts)||!Array.isArray(revisions)||!Array.isArray(state.knownFactIds)||!Array.isArray(deletions))return false;
    if(facts.some(f=>removed(f,deletions,profile)))return false;
    const observations=new Set(facts.map(f=>observationKey(f.event,profile)));if(exchange.some(e=>!removed(makeFact(e,profile),deletions,profile)&&!observations.has(observationKey(e,profile))))return false;
    return projection.known===hash([...state.knownFactIds].sort())&&projection.head===signature(actual)&&projection.view===hash(view(model))&&projection.deletions===hash(deletions)&&projection.facts===hash(facts.map(f=>[f.id,f.digest||factId(f.event,profile)]));
  }
  function workerPresentation(facts,revisions,state,actual,cache=[],deletions=[]){
    const profile={id:state.profileId,server:state.server},kept=(facts||[]).filter(f=>!removed(f,deletions,profile)),model={profile,facts:kept,revisions:revisions||[],state,deletions,latest:actual},known=new Set(state.knownFactIds),hidden=new Set(view(model).hidden),points=[];let last=null,previous=null;
    const cacheById=new Map(cache.map(e=>[e.factId,e]));for(const f of walk(model,(facts||[]).filter(f=>known.has(f.id)))){if(hidden.has(f.id)||removed(f,deletions,profile))continue;const cached=cacheById.get(f.id),official=f.save?.profile.officialRks,value=typeof official==='number'&&Number.isFinite(official)?official:cached?.newRks??f.event.newRks;
      if(!previous||!f.save||!sameSnapshot(previous,f.save))points.push({timestamp:f.event.timestamp,newRks:value});previous=f.save;last={factId:f.id,profile:{...f.save?.profile,officialRks:official??null},count:f.save?.records.length??0,analysis:cached?.analysis?.after||f.event.analysis?.after||{},calculatedRks:value};
    }return{current:last,timeline:points,pending:kept.filter(f=>!known.has(f.id)).length};
  }
  function addFact(model,event){const next=cloneModel(model),f=makeFact(event,model.profile),observation=observationKey(event,model.profile);if(removed(f,next.deletions||[],next.profile))return{model:next,id:null};const existing=next.facts.find(item=>item.id===f.id||observationKey(item.event,model.profile)===observation);if(existing)return{model:next,id:existing.id};next.facts.push(f);next.state.knownFactIds=[...new Set([...next.state.knownFactIds,f.id])];return{model:next,id:f.id};}
  function assertFresh(model,plan){if(canonical(plan.profile)!==canonical(model.profile)||plan.expected!==token(model))throw Error('时间线已变化，请重新预览，未应用旧选择');}
  function planUploadHistory(model,target,{mode,anchorId=null,newStart=false,hideAll=false}={},store){
    if(!['append','restore'].includes(mode))throw Error('请选择上传后的时间线处理方式');const all=hideAll||newStart,matches=matching(model,target);if(mode==='restore'&&!all&&!matches.some(f=>f.id===anchorId))throw Error(matches.length?'请选择对应的历史节点':'没有可靠对应节点，请确认隐藏现有记录');
    const shown=entries(model).filter(f=>!f.hidden),index=model.facts.findIndex(f=>f.id===anchorId),affected=mode==='restore'?(all?shown:shown.filter(f=>model.facts.indexOf(model.facts.find(x=>x.id===f.id))>index)):[];
    const candidate=flatten(model);if(mode==='restore')candidate.state.view.hidden=[...new Set([...view(model).hidden,...affected.map(f=>f.id)])].filter(id=>all||id!==anchorId);const projected=mode==='restore'&&!all?materializeTimeline(candidate,store):[];
    return{profile:model.profile,expected:token(model),mode,anchorId,hideAll:all,newStart:all,targetSignature:signature(target),affected:affected.map(f=>({id:f.id,timestamp:f.event.timestamp})),remaining:all?1:projected.length,preview:(all?[{timestamp:null,newRks:target.profile.officialRks}]:projected).slice(0,10).map(e=>({timestamp:e.timestamp,newRks:e.newRks}))};
  }
  function finishUpload(model,plan,event,store,after){
    assertFresh(model,plan);if(signature(after)!==plan.targetSignature)throw Error('上传结果与预览成绩不一致');const all=plan.hideAll||plan.newStart,evidence=all&&!phigrosHistory.meaningful(event)?{...phigrosHistory.event(null,after,store),origin:'upload',operationId:event.operationId}:event;
    let next=phigrosHistory.meaningful(evidence)?addFact(model,evidence).model:cloneModel(model);const added=next.facts.find(f=>f.event.operationId===event.operationId&&event.operationId)||next.facts.at(-1);
    if(plan.mode==='restore'){next=flatten(next);const index=model.facts.findIndex(f=>f.id===plan.anchorId),hidden=all?model.facts.map(f=>f.id):model.facts.slice(index+1).map(f=>f.id);if(!all&&added&&!model.facts.some(f=>f.id===added.id))hidden.push(added.id);next.state.view.hidden=[...new Set([...next.state.view.hidden,...hidden])].filter(id=>id!==(all?added?.id:plan.anchorId));if(all&&added)next.state.knownFactIds=[...new Set([...next.state.knownFactIds,added.id])];}
    return next;
  }
  function rebaseFacts(rows,profile,store){let previous=null,wasPending=false;return rows.map(f=>{const e=phigrosHistory.event(previous,f.save,store);e.timestamp=f.event.timestamp;e.saveTimestamp=f.event.saveTimestamp;if(f.event.origin)e.origin=f.event.origin;if(f.event.operationId)e.operationId=f.event.operationId;if(previous&&wasPending&&!f.pending)e.baseline=snapshot(previous);previous=f.save;wasPending=f.pending;return{id:f.id,key:observationKey(e,profile),digest:factId(e,profile),event:e};});}
  function planHistoryEdit(model,operation,store){
    const aliases={skip:'hide',keep:'show'},kind=aliases[operation.kind]||operation.kind;if(!['hide','show','delete'].includes(kind))throw Error('仅支持隐藏、显示或删除节点');const ids=[...new Set(operation.ids||[])],selected=new Set(ids),rows=entries(model);if(!ids.length||ids.some(id=>!rows.some(f=>f.id===id)))throw Error('请先选择有效节点');
    const next=flatten(model),v=next.state.view;
    if(kind==='hide')v.hidden=[...new Set([...v.hidden,...ids])];
    if(kind==='show'){v.hidden=v.hidden.filter(id=>!selected.has(id));next.state.knownFactIds=[...new Set([...next.state.knownFactIds,...ids])];}
    if(kind==='delete'){
      const survivors=rows.filter(f=>!selected.has(f.id));if(survivors.some(f=>!f.save))throw Error('剩余旧节点缺少完整成绩，无法安全重接，请同时选择缺失依据的区间或先保留备份');
      next.deletions=[...(next.deletions||[]),...rows.filter(f=>selected.has(f.id)).map(f=>({id:f.id,key:observationKey(f.event,model.profile)}))];next.facts=rebaseFacts(survivors,model.profile,store);
      next.state.knownFactIds=next.state.knownFactIds.filter(id=>!selected.has(id));v.hidden=v.hidden.filter(id=>!selected.has(id));for(const id of ids)delete v.notes[id];next.purgeLegacy=true;next.legacy=encode([]);
    }
    const visible=entries(next).filter(f=>!f.hidden);if(visible.some(f=>!f.save))throw Error('所选操作后的旧节点缺少成绩依据，无法安全重新计算');
    return{profile:model.profile,expected:token(model),kind,ids,label:kind==='hide'?'隐藏节点':kind==='show'?'显示节点':'永久删除节点',before:materializeTimeline(model,store),after:materializeTimeline(next,store),affected:rows.filter(f=>selected.has(f.id)).map(f=>({id:f.id,timestamp:f.event.timestamp,newRks:f.event.newRks})),current:latestEntry(next),next};
  }
  function applyHistoryPlan(model,plan,store){assertFresh(model,plan);const next=plan.next;if(!next)throw Error('缺少节点处理预览');materializeTimeline(next,store);return next;}
  globalThis.phigrosHistoryModel={hash,canonical,snapshot,signature,paths,readModel,writeModel,token,pending,replay,entries,latestEntry,currentSave,headMatches,matching,view,materializeTimeline,projectionValid,workerPresentation,planUploadHistory,finishUpload,planHistoryEdit,applyHistoryPlan,addFact,assertFresh};
})();
