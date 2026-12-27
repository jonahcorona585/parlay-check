// Pure, dependency-free forecasting and calibration helpers.
export const MODEL_VERSION = "walk-forward-v3";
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

export function eligibleForecast(row,asOf=Infinity,version=MODEL_VERSION){
  if(row.modelVersion!==version || !["win","loss"].includes(row.result))return false;
  const p=row.rawProbability, start=Date.parse(row.commenceTime), recorded=Date.parse(row.recordedAt), graded=Date.parse(row.gradedAt);
  return typeof p==="number"&&p>0&&p<1&&Number.isFinite(start)&&
    Number.isFinite(recorded)&&recorded<start&&Number.isFinite(graded)&&graded>=start&&graded<=asOf&&
    !!row.playerId&&!!row.eventId&&!!row.market;
}
// One independent observation per athlete/game/market. First qualifying
// forecast is retained; revisions and alternate lines cannot multiply evidence.
export function calibrationRows(predictions,asOf=Infinity,version=MODEL_VERSION){
  const seen=new Set(), rows=[];
  for(const row of [...predictions].sort((a,b)=>Date.parse(a.recordedAt)-Date.parse(b.recordedAt))){
    if(!eligibleForecast(row,asOf,version))continue;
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

// Estimate probabilities with genuinely held-out residuals. For each rolling
// origin, the projection and all probability inputs use only older games.
function quantile(values,fraction){
  const sorted=[...values].sort((a,b)=>a-b);
  const i=(sorted.length-1)*fraction,lo=Math.floor(i),hi=Math.ceil(i);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
}
export function modelLines(values, binary=false){
  if(binary)return [{side:"Over",line:.5}];
  const recent=values.slice(0,20);
  return [
    {side:"Over",line:Math.max(.5,Math.floor(quantile(recent,.35))+.5)},
    {side:"Under",line:Math.max(.5,Math.ceil(quantile(recent,.65))-.5)}
  ];
}
function effectiveReliability(recent,history){
  // Recency-decayed effective counts, not the raw five-season row count.
  return .7*recent.effective+.3*history.effective;
}
export function baselineProbability(values,projection,line,side,opponentValues=[],forecastMAE=null){
  const recent=weightedHitRate(values.slice(0,20),line,side,.94);
  const history=weightedHitRate(values,line,side,.98);
  const effective=effectiveReliability(recent,history);
  const opponent=opponentValues.length>=4?weightedHitRate(opponentValues,line,side,.97):null;
  const matchupWeight=opponent?Math.min(.15,opponent.effective/(opponent.effective+30)):0;
  const empirical=(1-matchupWeight)*(.7*recent.rate+.3*history.rate)+matchupWeight*(opponent?.rate??0);
  // Do not let a player's oldest seasons swamp the recent error scale.
  const recentValues=values.slice(0,40);
  let variance=0,total=0;
  recentValues.forEach((v,i)=>{const w=.96**i;variance+=w*(v-projection)**2;total+=w;});
  const sd=Math.max(.75,Math.sqrt(variance/Math.max(1,total)),(forecastMAE??0)*1.25);
  const z=(side==="Over"?projection-line:line-projection)/sd;
  const distribution=1/(1+Math.exp(-1.7*z));
  const reliability=effective/(effective+6);
  return {probability:clamp(.5+reliability*(.75*empirical+.25*distribution-.5),.01,.92),effective,sd,opponentHitRate:opponent?.rate??null};
}
function residualProbability(residuals,projection,line,side){
  const projected= residuals.map(error=>projection+error);
  return weightedHitRate(projected,line,side,.95);
}
export function prequentialProfile(input,binary=false,maxOrigins=36){
  const xs=input.filter(Number.isFinite);
  if(xs.length<6)return null;
  const current=adaptiveForecast(xs);
  const residuals=[]; let baselineLoss=0,residualLoss=0,weight=0,tests=0;
  const first=Math.min(Math.max(0,Math.floor(maxOrigins)),xs.length-6);
  let mae=0;
  for(let i=first-1;i>=0;i--){
    // Current/younger games cannot enter this forecast; the test prediction
    // uses exactly the same rolling horizon forecast as a future prediction.
    const prior=xs.slice(i+1),actual=xs[i];
    const model=adaptiveForecast(prior);
    if(!model)continue;
    if(residuals.length>=8){
      for(const {line,side} of modelLines(prior,binary)){
        if(actual===line)continue;
        const base=baselineProbability(prior,model.projection,line,side,[],model.mae).probability;
        const residual=residualProbability(residuals,model.projection,line,side).rate;
        const y=side==="Over"?Number(actual>line):Number(actual<line);
        const w=.97**i;
        baselineLoss+=w*(base-y)**2;residualLoss+=w*(residual-y)**2;weight+=w;tests++;
      }
    }
    const error=actual-model.projection;
    mae+=Math.abs(error);
    residuals.unshift(error);
  }
  const baselineBrier=weight?baselineLoss/weight:null,residualBrier=weight?residualLoss/weight:null;
  // A residual model must beat the baseline on earlier-only predictions
  // before getting weight. Small samples cannot override the conservative baseline.
  const improvement=baselineBrier===null?0:baselineBrier-residualBrier;
  const residualWeight=tests>=12?clamp(improvement/.04,0,1)*Math.min(.55,tests/(tests+24)):0;
  return {...current,residuals,prequentialMAE:residuals.length?mae/residuals.length:null,
    probabilityTests:tests,baselineBrier,residualBrier,residualWeight};
}
export function estimatePropProbability(values,profile,projection,line,side,opponentValues=[]){
  const base=baselineProbability(values,projection,line,side,opponentValues,profile.prequentialMAE??profile.mae);
  const history=profile.residuals??[];
  const residual=history.length>=8?residualProbability(history,projection,line,side):null;
  const weight=residual?profile.residualWeight:0;
  return {...base,probability:clamp((1-weight)*base.probability+weight*(residual?.rate??base.probability),.01,.92),
    baselineProbability:base.probability,residualProbability:residual?.rate??null,residualWeight:weight};
}

// Recently completed games can enter the hourly refresh without re-fetching
// an entire league. A cooldown prevents repeated pulls for a player who did
// not appear in a game or whose provider log is still delayed.
export function needsCurrentLogRefresh(saved,nowMs,{force=false,events=[],pending=[],team="",ttlMs=86400000,cooldownMs=4*3600000}={}){
  const fetched=Date.parse(saved?.fetchedAt??"");
  if(force||!Number.isFinite(fetched)||nowMs-fetched>=ttlMs)return true;
  if(nowMs-fetched<cooldownMs)return false;
  const known=new Set((saved.games??[]).map(game=>String(game.eventId)));
  const normalized=v=>String(v??"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const key=normalized(team);
  const isRecentMissing=(id,start)=>id&&Number.isFinite(start)&&start<nowMs&&start>=nowMs-2*ttlMs&&!known.has(String(id));
  for(const event of events){
    const start=Date.parse(event.commence_time??event.commenceTime??"");
    if(!key||![event.home_team,event.away_team].some(t=>normalized(t)===key))continue;
    if(/FINAL|COMPLETED/i.test(String(event.status??""))&&isRecentMissing(event.id??event.espnId,start))return true;
  }
  return pending.some(row=>{const start=Date.parse(row.commenceTime??"");
    return !row.result&&nowMs-start>=4*3600000&&isRecentMissing(row.eventId,start);
  });
}
