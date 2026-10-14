(() => {
  const chart = (accuracy, constant) => !Number.isFinite(accuracy) || !Number.isFinite(constant) || accuracy < 70 ? 0 : constant * ((Math.min(100,accuracy) - 55) / 45) ** 2;
  const identity = record => `${record.id}|${record.level}`;
  function calculate(records, ruleId = records[0]?.rksRule || 'p3-b27') {
    const rule = ruleId === 'p1-b19' ? {id:ruleId,phi:1,best:19,divisor:20,phiLabel:'P1',bestLabel:'B19'} : {id:'p3-b27',phi:3,best:27,divisor:30,phiLabel:'P3',bestLabel:'B27'};
    const normalized = records.map(item => ({...item,rks:chart(Number(item.accuracy),Number(item.constant)),identity:identity(item)}));
    const sorted = [...normalized].filter(item => item.rks > 0).sort((a,b) => b.rks-a.rks || a.identity.localeCompare(b.identity));
    const phi = sorted.filter(item => item.score >= 1000000).slice(0,rule.phi);
    const best27 = sorted.slice(0,rule.best);
    const overall = (phi.reduce((sum,item)=>sum+item.rks,0)+best27.reduce((sum,item)=>sum+item.rks,0))/rule.divisor;
    return {phi,best27,sorted,overall,rule,records:normalized};
  }
  const nextDisplayedThreshold=overall=>{let delta=Math.floor(overall*100)/100+.005-overall;if(delta<0)delta+=.01;return overall+delta;};
  function pushTarget(record,records,baseline=calculate(records)){if(record.accuracy>=100-1e-7||record.constant<=0)return{targetAccuracy:null,resultingRks:baseline.overall};const target=nextDisplayedThreshold(baseline.overall),replace=accuracy=>records.map(item=>identity(item)===identity(record)?{...item,accuracy,score:accuracy>=100?1000000:item.score,fc:item.fc||accuracy>=100}:item),perfect=calculate(replace(100)).overall;if(perfect+1e-8<target)return{targetAccuracy:null,resultingRks:perfect};let low=record.accuracy,high=100;for(let index=0;index<42;index++){const mid=(low+high)/2;if(calculate(replace(mid)).overall>=target)high=mid;else low=mid;}return{targetAccuracy:high,resultingRks:calculate(replace(high)).overall};}
  const pushTargets=(records,snapshot=calculate(records))=>Object.fromEntries(snapshot.records.map(record=>[record.identity,pushTarget(record,records,snapshot)]));
  function scoreList(snapshot){return [...(snapshot?.records||[])].sort((a,b)=>b.rks-a.rks||identity(a).localeCompare(identity(b)));}
  function effectiveTarget(record,snapshot){
    const constant=Number(record.constant),id=identity(record),boardSize=snapshot?.rule?.divisor||30;
    if(!snapshot?.rule||!Number.isFinite(constant)||constant<=0)return {status:'unavailable',targetAccuracy:null,boardSize,inBoard:false};
    const inBoard=[...snapshot.phi,...snapshot.best27].some(item=>identity(item)===id);
    if(inBoard)return {status:'ready',targetAccuracy:Number(record.accuracy),boardSize,inBoard,route:'current'};
    const others=snapshot.sorted.filter(item=>identity(item)!==id),cutoff=others[snapshot.rule.best-1];
    // Winning an equal-RKS tie only changes membership; it cannot increase the sum.
    const beats=(rks,border)=>rks>0&&(!border||rks>border.rks);
    if(beats(chart(100,constant),cutoff)){
      let low=700000,high=1000000;
      while(low<high){const mid=Math.floor((low+high)/2);if(beats(chart(mid/10000,constant),cutoff))high=mid;else low=mid+1;}
      return {status:'ready',targetAccuracy:low/10000,boardSize,inBoard,route:'best'};
    }
    const phiCutoff=others.filter(item=>Number(item.score)>=1000000)[snapshot.rule.phi-1];
    if(beats(constant,phiCutoff))return {status:'ready',targetAccuracy:100,boardSize,inBoard,route:'phi'};
    return {status:'impossible',targetAccuracy:null,boardSize,inBoard};
  }
  function canIncreaseRks(record,snapshot){
    const accuracy=Number(record.accuracy);
    return record.accuracy!=null&&Number.isFinite(accuracy)&&accuracy>=0&&accuracy<100&&Number(record.score)<1000000&&effectiveTarget(record,snapshot).status==='ready';
  }
  globalThis.phigrosRks = {chart,calculate,identity,nextDisplayedThreshold,pushTarget,pushTargets,scoreList,effectiveTarget,canIncreaseRks};
})();
