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
  const pushTargets=(records,snapshot=calculate(records))=>Object.fromEntries(snapshot.sorted.map(record=>[record.identity,pushTarget(record,records,snapshot)]));
  globalThis.phigrosRks = {chart,calculate,identity,nextDisplayedThreshold,pushTarget,pushTargets};
})();
