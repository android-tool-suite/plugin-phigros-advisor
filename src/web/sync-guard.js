(() => {
  const time=s=>Date.parse(s?.profile?.saveUpdatedAt),key=r=>phigrosRks.identity(r);
  async function fingerprint(save) {
    const records=(save.records||[]).map(r=>[key(r),r.score,r.accuracy,r.fc??null]).sort((a,b)=>a[0].localeCompare(b[0]));
    const bytes=new TextEncoder().encode(JSON.stringify([save.profile?.objectId||'',save.profile?.gameVersion??null,save.profile?.officialRks??null,save.profile?.challengeModeRank??null,records]));
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function check(previous,next) {
    if(!Number.isFinite(time(next)))throw Error('云存档时间无效，已保留本地数据');
    if(!previous)return 'new';
    if(previous.profile?.objectId&&next.profile?.objectId!==previous.profile.objectId)throw Error('云存档账号冲突，已保留本地数据');
    if(Number.isFinite(time(previous))&&time(next)<time(previous))throw Error('云存档早于本地存档，已保留本地数据');
    const same=await fingerprint(previous)===await fingerprint(next);
    if(time(next)===time(previous)&&!same)throw Error('相同时间的存档内容冲突，已保留本地数据');
    const records=new Map((next.records||[]).map(r=>[key(r),r]));
    for(const old of previous.records||[]){const r=records.get(key(old));if(!r||r.score<old.score||r.accuracy<old.accuracy)throw Error('云存档最好成绩回退，已保留本地数据');}
    return same?'duplicate':'new';
  }
  function pendingMatches(value,profileId,player,latest) {
    const stamp=s=>s?.modifiedAt?.iso||s?.updatedAt;
    return value?.profileId===profileId&&value.player?.objectId===player.objectId&&!!stamp(latest)&&stamp(value.saveInfo)===stamp(latest)&&value.saveInfo?.gameFile?.url===latest.gameFile?.url&&value.saveInfo?.summary===latest.summary;
  }
  globalThis.phigrosSyncGuard={fingerprint,check,pendingMatches};
})();
