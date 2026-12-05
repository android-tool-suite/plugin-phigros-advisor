(() => {
  const epsilon=1e-8,tolerance=0.0001,algorithm='version-rks-2';
  const identity=r=>phigrosRks.identity(r),finite=v=>typeof v==='number'&&Number.isFinite(v);
  const raw=r=>({id:r.id,title:r.title||r.id,level:r.level,score:r.score,accuracy:r.accuracy,fc:r.fc??null});
  const source=save=>({gameVersion:save.profile?.gameVersion??null,officialRks:finite(save.profile?.officialRks)?save.profile.officialRks:null,saveUpdatedAt:save.profile?.saveUpdatedAt||null,challengeModeRank:save.profile?.challengeModeRank??null});
  function cleanSave(save){
    const copy={...save,profile:{...save.profile}};
    for(const key of ['analysisRevisions','legacy','rksSource','versionProvenance','historyReconstructed','reconstructionSource']){delete copy[key];delete copy.profile[key];}
    return copy;
  }
  function inferVersions(saves,store,localRks=[]) {
    const codes=[...store.versions.keys()].sort((a,b)=>a-b);let lower=0;
    return saves.map((save,index)=>{
      if(save.profile?.gameVersion!=null){lower=Number(save.profile.gameVersion);return save;}
      const upper=saves.slice(index+1).find(s=>s.profile?.gameVersion!=null)?.profile.gameVersion??Infinity;
      const candidates=codes.filter(code=>code>=lower&&code<=upper).filter(code=>evaluate({...save,profile:{...save.profile,gameVersion:code}},store).snapshot);
      if(!candidates.length)throw Error('历史版本没有合法候选，请检查曲库或已知版本边界');
      const expected=finite(save.profile?.officialRks)?save.profile.officialRks:localRks[index];
      const matches=finite(expected)?candidates.filter(code=>Math.abs(evaluate({...save,profile:{...save.profile,gameVersion:code}},store).snapshot.overall-expected)<=tolerance):[];
      // Old local RKS may use stale constants. Chart availability and explicit versions take precedence.
      const gameVersion=(matches.length?matches:candidates)[0];lower=gameVersion;
      return {...save,profile:{...save.profile,gameVersion}};
    });
  }
  function evaluate(save,store) {
    const version=Number(save.profile?.gameVersion),{catalog,exact}=phigrosCatalogs.resolve(store,version),records=phigrosCatalogs.enrich(save.records||[],catalog,version),missing=records.filter(r=>r.score>0&&r.constant==null).map(identity);
    const snapshot=catalog&&!missing.length?phigrosRks.calculate(records,version<122?'p1-b19':'p3-b27'):null;
    const official=finite(save.profile?.officialRks)?save.profile.officialRks:null,delta=snapshot&&official!==null?snapshot.overall-official:null;
    const status=!catalog?'missing-catalog':missing.length?'missing-charts':official!==null&&Math.abs(delta)>tolerance?'mismatch':!exact?'estimated':official===null?'unverified':'verified';
    return {records,snapshot,catalog,analysis:{algorithm,catalogKey:catalog?phigrosCatalogs.key(catalog):null,versionLabel:catalog?.label||null,catalogCode:catalog?.code??null,catalogSource:catalog?phigrosCatalogs.sourceName(catalog):null,catalogFallback:!!catalog&&!exact,status,missing,officialRks:official,calculatedRks:snapshot?.overall??null,delta}};
  }
  function changes(before,after) {
    const a=new Map((before||[]).map(r=>[identity(r),raw(r)])),b=new Map((after||[]).map(r=>[identity(r),raw(r)]));
    return [...new Set([...a.keys(),...b.keys()])].sort().flatMap(key=>{
      const old=a.get(key)||null,next=b.get(key)||null;
      if(old&&next&&old.score===next.score&&old.accuracy===next.accuracy&&old.fc===next.fc)return [];
      return [{key,old,next}];
    });
  }
  function phase(before,after,kind) {
    const groups=[];
    const beforeRecords=new Map((before.records||before.sorted).map(r=>[identity(r),r])),afterRecords=new Map((after.records||after.sorted).map(r=>[identity(r),r]));
    for(const group of ['phi','best27']) {
      const a=new Map(before[group].map((r,i)=>[identity(r),{...r,rank:i+1}])),b=new Map(after[group].map((r,i)=>[identity(r),{...r,rank:i+1}]));
      const rows=[...new Set([...a.keys(),...b.keys()])].flatMap(key=>{
        const old=a.get(key)||null,next=b.get(key)||null,delta=(next?.rks||0)/after.rule.divisor-(old?.rks||0)/before.rule.divisor;
        if(Math.abs(delta)<=epsilon)return [];
        return [{key,old:old||beforeRecords.get(key)||null,next:next||afterRecords.get(key)||null,oldRank:old?.rank??null,newRank:next?.rank??null,oldContribution:(old?.rks||0)/before.rule.divisor,newContribution:(next?.rks||0)/after.rule.divisor,delta,kind:!old?'enter':!next?'exit':'retained'}];
      });
      groups.push({group,beforeLabel:group==='phi'?before.rule.phiLabel:before.rule.bestLabel,afterLabel:group==='phi'?after.rule.phiLabel:after.rule.bestLabel,rows,delta:rows.reduce((s,r)=>s+r.delta,0)});
    }
    return {kind,delta:after.overall-before.overall,groups};
  }
  function compare(previous,next,store) {
    const b=evaluate(next,store),a=previous?evaluate(previous,store):null;
    const officialDelta=a&&a.analysis.officialRks!==null&&b.analysis.officialRks!==null?b.analysis.officialRks-a.analysis.officialRks:null;
    const phases=[];
    if(a?.snapshot&&b.snapshot) {
      // Known removals belong to the catalog stage. Unmapped endpoint records stay unverified.
      const changed=phigrosCatalogs.enrich(previous.records,b.catalog).filter(r=>r.constant!==null);
      const constants=phigrosRks.calculate(changed,a.snapshot.rule.id),rules=phigrosRks.calculate(changed,b.snapshot.rule.id);
      phases.push(phase(a.snapshot,constants,'catalog'),phase(constants,rules,'rule'),phase(rules,b.snapshot,'scores'));
    }
    const calculatedDelta=a?.snapshot&&b.snapshot?b.snapshot.overall-a.snapshot.overall:null;
    return {before:a?.analysis||null,after:b.analysis,phases,officialDelta,calculatedDelta,
      unexplained:officialDelta!==null&&calculatedDelta!==null?officialDelta-calculatedDelta:null,
      status:!b.snapshot||previous&&!a?.snapshot?'pending':b.analysis.status==='mismatch'||a?.analysis.status==='mismatch'?'mismatch':!previous?'baseline':a.analysis.status==='verified'&&b.analysis.status==='verified'?'verified':'calculated'};
  }
  function event(previous,next,store) {
    const analysis=compare(previous,next,store),s=source(next),oldSource=previous?source(previous):null;
    const rawChanges=changes(previous?.records,next.records);
    return {schemaVersion:2,timestamp:Date.parse(s.saveUpdatedAt)||Date.now(),saveTimestamp:s.saveUpdatedAt,source:s,previousSource:oldSource,rawChanges,analysis,
      oldRks:analysis.before?.officialRks??analysis.before?.calculatedRks??null,newRks:analysis.after.officialRks??analysis.after.calculatedRks,
      challengeModeRank:s.challengeModeRank,
      changes:projectChanges(rawChanges)};
  }
  function projectChanges(rawChanges){return rawChanges.map(c=>({id:(c.next||c.old).id,title:(c.next||c.old).title,level:(c.next||c.old).level,oldScore:c.old?.score??null,newScore:c.next?.score??null,oldAccuracy:c.old?.accuracy??null,newAccuracy:c.next?.accuracy??null,oldFc:c.old?.fc??null,newFc:c.next?.fc??null,tag:!c.old?'新成绩':!c.next?'成绩移除':c.next.score<c.old.score||c.next.accuracy<c.old.accuracy?'成绩下降':c.next.score===c.old.score&&c.next.accuracy===c.old.accuracy?'FC 状态变化':'成绩变化'}));}
  function meaningful(e) {return !e.previousSource || e.rawChanges.length>0 || e.source.gameVersion!==e.previousSource.gameVersion || e.source.officialRks!==e.previousSource.officialRks || e.source.challengeModeRank!==e.previousSource.challengeModeRank;}
  function append(events,e) {
    if(!meaningful(e))return events;
    if(events.some(x=>x.schemaVersion===2&&JSON.stringify([x.source,x.rawChanges,x.origin||null])===JSON.stringify([e.source,e.rawChanges,e.origin||null])))return events;
    return [e,...events];
  }
  function isPush(e) {
    if(e.schemaVersion!==2)return e.oldRks!=null&&Math.abs(e.newRks-e.oldRks)>epsilon;
    if(!e.previousSource)return false;
    if(e.origin==='upload'&&e.rawChanges?.length)return true;
    return Math.abs(e.analysis.officialDelta||0)>epsilon||e.analysis.phases.some(p=>p.groups.some(g=>g.rows.some(r=>Math.abs(r.delta)>epsilon)));
  }
  function recheck(events,store) {
    let previous=null;const rebuilt=[],report={checked:0,resolved:0,changed:0,pending:0,mismatched:0,legacy:0},ordered=[...events].sort((a,b)=>a.timestamp-b.timestamp);
    for(const [index,old] of ordered.entries()) {
      if(old.schemaVersion!==2){rebuilt.push(old);previous=null;report.legacy++;continue;}
      if(old.baseline)previous=JSON.parse(JSON.stringify(old.baseline));
      if(old.previousSource&&!previous)throw Error('历史缺少起始快照，无法安全重新计算');
      const records=new Map((previous?.records||[]).map(r=>[identity(r),raw(r)]));
      for(const change of old.rawChanges) {
        const current=records.get(change.key);
        if(change.old&&(!current||current.score!==change.old.score||Math.abs(current.accuracy-change.old.accuracy)>1e-6))throw Error('历史成绩不连续，已保留原始数据');
        if(!change.old&&current)throw Error('历史包含重复的新成绩');
        if(change.next)records.set(change.key,change.next);else records.delete(change.key);
      }
      let next={profile:source({profile:old.source}),records:[...records.values()]};
      if(next.profile.gameVersion==null){
        const future=ordered.slice(index+1).find(e=>e.source?.gameVersion!=null);
        const candidates=[...(previous?[previous]:[]),next,...(future?[{profile:future.source,records:[]}]:[])];
        const hints=candidates.map(s=>s===next?old.newRks:null);
        next=inferVersions(candidates,store,hints)[previous?1:0];
      }
      // Raw evidence and original timestamps are immutable, including migrated unknown FC states.
      const updated=event(previous,next,store);
      // A save between events may have established FC without creating an achievement node.
      // Keep the actual old/new evidence rather than reconstructing it from unknown historical FC.
      updated.rawChanges=old.rawChanges.map(c=>({key:c.key,old:c.old?raw(c.old):null,next:c.next?raw(c.next):null}));
      updated.changes=projectChanges(updated.rawChanges);
      updated.timestamp=old.timestamp;updated.saveTimestamp=old.saveTimestamp;
      if(old.origin==='upload')updated.origin='upload';
      if(old.baseline)updated.baseline={profile:source(old.baseline),records:old.baseline.records.map(raw)};
      updated.oldRks=updated.analysis.before?.officialRks??updated.analysis.before?.calculatedRks??null;
      updated.newRks=updated.analysis.after.officialRks??updated.analysis.after.calculatedRks;
      report.checked++;
      if(JSON.stringify(old.analysis)!==JSON.stringify(updated.analysis)) {
        report.changed++;
        if(['missing-catalog','missing-charts','mismatch'].includes(old.analysis.after.status)&&updated.analysis.after.status==='verified')report.resolved++;
      }
      if(updated.analysis.status==='pending')report.pending++;
      if(updated.analysis.status==='mismatch')report.mismatched++;
      rebuilt.push(updated);previous=next;
    }
    return {events:rebuilt.reverse(),report};
  }
  function convertLegacy(events,store,latest,anchors=[],versions=new Map()) {
    const ordered=[...events].sort((a,b)=>a.timestamp-b.timestamp),state=new Map(),snapshots=[];
    if(!ordered.length)return [];
    if(ordered[0].oldRks!=null)throw Error('历史缺少起始快照，无法安全重新计算');
    const anchored=new Map([...anchors,latest].filter(Boolean).map(s=>[s.profile.saveUpdatedAt,s]));
    for(const old of ordered){
      for(const c of old.changes||[]){
        const key=identity(c),before=state.get(key);
        if(c.oldScore==null?!!before:!before||before.score!==c.oldScore||Math.abs(before.accuracy-c.oldAccuracy)>1e-6)throw Error('历史成绩不连续，已保留原始数据');
        if(before&&(c.newScore<before.score||c.newAccuracy<before.accuracy))throw Error('历史包含最好成绩回退，已保留原始数据');
        state.set(key,{id:c.id,title:c.title||c.id,level:c.level,score:c.newScore,accuracy:c.newAccuracy,fc:null});
      }
      const anchor=anchored.get(old.saveTimestamp);
      if(anchor&&(anchor.records.length!==state.size||anchor.records.some(r=>{const v=state.get(identity(r));return !v||v.score!==r.score||Math.abs(v.accuracy-r.accuracy)>1e-6;})))throw Error('存档快照与历史成绩不一致');
      snapshots.push({profile:{gameVersion:anchor?.profile.gameVersion??versions.get(old.saveTimestamp)??null,officialRks:anchor?.profile.officialRks??null,saveUpdatedAt:old.saveTimestamp,challengeModeRank:old.challengeModeRank},records:[...state.values()].map(raw)});
    }
    if(latest&&(latest.records.length!==state.size||latest.records.some(r=>{const v=state.get(identity(r));return !v||v.score!==r.score||Math.abs(v.accuracy-r.accuracy)>1e-6;})))throw Error('最新成绩与历史回放不一致');
    const inferred=inferVersions(snapshots,store,ordered.map(e=>e.newRks));let previous=null;
    return inferred.map((save,i)=>{const e=event(previous,save,store);e.timestamp=ordered[i].timestamp;e.saveTimestamp=ordered[i].saveTimestamp;previous=save;return e;}).reverse();
  }
  const date=(value,timeZone)=>{const time=typeof value==='number'?value:Date.parse(value);return Number.isFinite(time)?new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',...(timeZone?{timeZone}:{})}).format(new Date(time)):'时间未知';};
  const catalogNote=analysis=>analysis?.catalogFallback?`缺少对应版本定数，暂用 ${analysis.versionLabel}（${analysis.catalogCode}）定数估算`:'';
  const statusText={verified:'已与存档核对',estimated:'使用较早版本定数估算',unverified:'缺少官方 RKS，未校验',mismatch:'与存档 RKS 不一致，请更新定数后重新核对','missing-catalog':'没有可用的对应或更早版本定数表，计算已暂停','missing-charts':'部分成绩缺少定数，计算已暂停'};
  globalThis.phigrosHistory={algorithm,tolerance,raw,source,cleanSave,inferVersions,evaluate,changes,phase,compare,event,meaningful,append,isPush,recheck,convertLegacy,date,statusText,catalogNote};
})();
