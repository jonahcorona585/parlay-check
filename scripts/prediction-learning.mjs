// Pure, dependency-free forecasting and calibration helpers.
export const MODEL_VERSION = "walk-forward-v2";
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const average = xs => xs.reduce((sum,x)=>sum+x,0)/xs.length;
function weighted(values, decay, limit) {
  let sum=0, total=0;
  values.slice(0,limit).forEach((v,i)=>{const w=decay**i;sum+=w*v;total+=w;});
  return total?sum/total:null;
}
const forecasters = [
  xs=>weighted(xs,.80,8),
  xs=>weighted(xs,.94,20),
  xs=>.65*weighted(xs,.97,40)+.35*average(xs)
];
// Weight three competing forecasting horizons by strictly older, walk-forward
// absolute errors. Shrink toward a fixed prior when there are few tests.
export function adaptiveForecast(input) {
  const xs=input.filter(Number.isFinite);
  if(xs.length<6)return null;
  const errors=[0,0,0]; let tests=0;
  for(let i=0;i<Math.min(24,xs.length-6);i++){
    const prior=xs.slice(i+1);
    for(let k=0;k<forecasters.length;k++)errors[k]+=Math.abs(forecasters[k](prior)-xs[i]);
    tests++;
  }
  const priorWeights=[.4,.4,.2];
  const scale=tests?Math.max(.5, errors.reduce((a,b)=>a+b,0)/(tests*3)):1;
  const scores=errors.map((e,k)=>priorWeights[k]*Math.exp(-e/Math.max(1,tests)/scale));
  const total=scores.reduce((a,b)=>a+b,0);
  const learned=tests/(tests+12);
  const weights=priorWeights.map((w,k)=>(1-learned)*w+learned*scores[k]/total);
  const projection=weights.reduce((sum,w,k)=>sum+w*forecasters[k](xs),0);
  const mae=tests?weights.reduce((sum,w,k)=>sum+w*errors[k]/tests,0):null;
  return {projection,weights,tests,mae};
}

export function weightedHitRate(values,line,side,decay=.96){
  let wins=0,total=0,squared=0;
  values.forEach((v,i)=>{
    if(!Number.isFinite(v)||v===line)return;
    const weight=decay**i;
    total+=weight;squared+=weight*weight;
    if(side==="Over"?v>line:v<line)wins+=weight;
  });
  const effective=total?total*total/squared:0;
  const observed=total?wins/total:.5;
  return {rate:(observed*effective+2)/(effective+4),effective};
}

export function eligibleForecast(row,asOf=Infinity){
  if(row.modelVersion!==MODEL_VERSION || !["win","loss"].includes(row.result))return false;
  const p=row.rawProbability, start=Date.parse(row.commenceTime), recorded=Date.parse(row.recordedAt), graded=Date.parse(row.gradedAt);
  return typeof p==="number"&&p>0&&p<1&&Number.isFinite(start)&&
    Number.isFinite(recorded)&&recorded<start&&Number.isFinite(graded)&&graded>=start&&graded<=asOf&&
    !!row.playerId&&!!row.eventId&&!!row.market;
}
// One independent observation per athlete/game/market. First qualifying
// forecast is retained; revisions and alternate lines cannot multiply evidence.
export function calibrationRows(predictions,asOf=Infinity){
  const seen=new Set(), rows=[];
  for(const row of [...predictions].sort((a,b)=>Date.parse(a.recordedAt)-Date.parse(b.recordedAt))){
    if(!eligibleForecast(row,asOf))continue;
    const key=[row.sportKey,row.eventId,row.playerId,row.market].join("|");
    if(seen.has(key))continue;
    seen.add(key);rows.push(row);
  }
  return rows;
}

export function calibrateProbability(raw,sport,market,side,rows){
  const group=rows.filter(r=>r.sportKey===sport&&r.market===market&&r.side===side);
  const neighbors=group.filter(r=>Math.abs(r.rawProbability-raw)<=.10);
  if(neighbors.length<20)return {probability:raw,sampleSize:neighbors.length,applied:false};
  // Correct historical residuals instead of fitting an already-calibrated
  // probability. A neutral prior and smooth local weights limit overfitting.
  let sum=0,weight=0;
  for(const r of neighbors){
    const w=1-Math.abs(r.rawProbability-raw)/.11;
    sum+=w*((r.result==="win"?1:0)-r.rawProbability);weight+=w;
  }
  const correction=clamp(sum/(weight+30),-.15,.15);
  return {probability:clamp(raw+correction,.01,.97),sampleSize:neighbors.length,applied:true};
}
export function calibrationMetrics(rows){
  let raw=0,forecast=0,n=0;
  for(const row of rows){
    const p=row.predictedProbability;
    if(typeof p!=="number"||p<0||p>1||!Number.isFinite(p))continue;
    const y=row.result==="win"?1:0;
    raw+=(row.rawProbability-y)**2;
    forecast+=(p-y)**2;n++;
  }
  return {sampleSize:n,rawBrier:n?raw/n:null,forecastBrier:n?forecast/n:null};
}
