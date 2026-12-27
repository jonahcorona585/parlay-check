// Quick Draw is a random lottery. Research must beat a pre-declared held-out
// chance benchmark before any historical heuristic is selected, and even then
// the result is experimental evidence, not a guarantee or established edge.
const N=80,PICKS=5,DRAWN=20,EXPECTED=PICKS*DRAWN/N,VARIANCE=PICKS*(DRAWN/N)*(1-DRAWN/N)*(N-PICKS)/(N-1);
const MODELS=["recent-hot","long-hot","recent-cold"],MIN_TRAIN=40,MIN_HOLDOUT=100,MIN_SELECTION=80;
const DRAW_MS=4*60000,VERSION="held-out-chance-gated-v4";
function timestampMs(value){return typeof value==="number"?value:Date.parse(value);}
function validDraw(d){
 const numbers=(d?.numbers??[]).map(Number),timestamp=timestampMs(d?.timestamp);
 if(!Number.isFinite(timestamp)||numbers.length!==DRAWN||new Set(numbers).size!==DRAWN||numbers.some(n=>!Number.isInteger(n)||n<1||n>N))return null;
 return {...d,timestamp,numbers:[...numbers].sort((a,b)=>a-b)};
}
function chronological(history,cutoff=Infinity){
 const map=new Map(),conflicts=new Set();
 for(const raw of Array.isArray(history)?history:[]){
  const draw=validDraw(raw);if(!draw||draw.timestamp>=cutoff)continue;
  // The same official draw can arrive through archive and static cache.
  const key=String(draw.timestamp),previous=map.get(key);
  if(previous&&(previous.numbers.join(",")!==draw.numbers.join(",")||(previous.drawNumber!=null&&draw.drawNumber!=null&&String(previous.drawNumber)!==String(draw.drawNumber))))conflicts.add(key);
  else map.set(key,draw);
 }
 return [...map.entries()].filter(([key])=>!conflicts.has(key)).map(([,draw])=>draw).sort((a,b)=>a.timestamp-b.timestamp);
}
function hash32(v){let h=2166136261;for(const c of String(v)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function uniformPicks(seed){let x=hash32(seed);const random=()=>{x=(x+0x6D2B79F5)>>>0;let t=x;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
 const pool=Array.from({length:N},(_,i)=>i+1);
 for(let i=0;i<PICKS;i++){const j=i+Math.floor(random()*(N-i));[pool[i],pool[j]]=[pool[j],pool[i]];}
 return pool.slice(0,PICKS).sort((a,b)=>a-b);
}
function choose(draws,seed,model="uniform"){
 if(model==="uniform"||!draws.length)return uniformPicks(seed);
 const window=model==="long-hot"?192:48;
 const recent=draws.slice(-window),counts=new Array(N+1).fill(0);
 for(let i=0;i<recent.length;i++){const age=recent.length-1-i,w=Math.exp(-age/Math.max(8,window/2));for(const n of recent[i].numbers)counts[n]+=w;}
 const direction=model==="recent-cold"?-1:1;
 return Array.from({length:N},(_,i)=>i+1).sort((a,b)=>direction*(counts[b]-counts[a])||(hash32(seed+":"+a)-hash32(seed+":"+b))||a-b).slice(0,PICKS).sort((a,b)=>a-b);
}
function countHits(picks,actual){const winners=new Set(actual);return picks.filter(n=>winners.has(n)).length;}
function score(draws,start,end,model){
 let totalHits=0;
 for(let i=start;i<end;i++){const training=draws.slice(Math.max(0,i-500),i);totalHits+=countHits(choose(training,"qd-test:"+draws[i].timestamp,model),draws[i].numbers);}
 const evaluatedDraws=end-start;
 return {evaluatedDraws,totalHits,averageHits:evaluatedDraws?totalHits/evaluatedDraws:0};
}
let cachedKey="",cachedEvaluation=null;
function evaluate(draws){
 // Cap work for mobile; the last 100+ held-out outcomes are never used for
 // choosing the candidate heuristic. Each prediction sees only older draws.
 const key=String(draws.length)+":"+hash32(draws.map(d=>d.timestamp+":"+d.numbers.join(",")).join("|"));
 if(key===cachedKey&&cachedEvaluation)return cachedEvaluation;
 const available=Math.max(0,draws.length-MIN_TRAIN);
 const total=Math.min(280,available),start=draws.length-total;
 const testN=Math.max(0,Math.floor(total*.40)),split=draws.length-testN;
 const gatesAvailable=testN>=MIN_HOLDOUT&&split-start>=MIN_SELECTION;
 const selection=MODELS.map(model=>({model,...score(draws,start,split,model)})).sort((a,b)=>b.averageHits-a.averageHits||a.model.localeCompare(b.model));
 const candidate=selection[0]?.model??MODELS[0];
 const candidateTest=score(draws,split,draws.length,candidate),uniformTest=score(draws,split,draws.length,"uniform");
 // One-sided, approximately 99.5% threshold using the exact hypergeometric
 // per-draw variance under an independent fair draw. Gate is conservative
 // and is not a permanent claim of predictive ability.
 const requiredDelta=testN?2.58*Math.sqrt(VARIANCE/testN):null;
 const adopted=gatesAvailable&&candidateTest.averageHits>EXPECTED+requiredDelta&&candidateTest.averageHits>uniformTest.averageHits;
 const selectedModel=adopted?candidate:"uniform";
 const selectedTest=adopted?candidateTest:uniformTest;
 const reason=!gatesAvailable?"Not enough separate selection and holdout draws":adopted?"Experimental candidate met a conservative separate holdout gate":"Candidate did not clear the separate holdout chance gate";
 const result={...selectedTest,randomExpectedHits:EXPECTED,delta:testN?selectedTest.averageHits-EXPECTED:0,
  randomBaselineAverageHits:uniformTest.averageHits,selectedModel,candidateModel:candidate,adoptedCandidate:adopted,
  selectionDraws:split-start,holdoutDraws:testN,candidateAverageHits:candidateTest.averageHits,requiredDelta,
  chanceGatePassed:adopted,selection,reason,certainty:"No established future edge; draws are random"};
 cachedKey=key;cachedEvaluation=result;return result;
}
const etFormatter=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export function isQuickDrawClosed(now=Date.now()){
 const fields=Object.fromEntries(etFormatter.formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 return Number(fields.hour)===3&&Number(fields.minute)>=30;
}
export function nextQuickDrawTime(now=Date.now()){
 const a=timestampMs(now);if(!Number.isFinite(a))return null;
 let target=(Math.floor(a/DRAW_MS)+1)*DRAW_MS;while(isQuickDrawClosed(target))target+=DRAW_MS;
 return target;
}
export function makeQuickDrawPrediction(history,bucket,previousPredictions=[],options={}){
 const created=Number(options.now??Date.now()),target=timestampMs(bucket);
 const scheduled=Number.isFinite(target)&&target>=Date.UTC(2000,0,1);
 const cutoff=Math.min(Number.isFinite(created)?created:Date.now(),scheduled?target:Infinity);
 const draws=chronological(history,cutoff),research=evaluate(draws),variation=options.variation===0||options.variation==="0"?"":String(options.variation??"");
 // A manually varied ticket is a reproducible uniform alternative. It does
 // not silently alter a selected heuristic into an unevaluated strategy.
 const baseModel=variation?"uniform":research.selectedModel;
 const seed="qd-v4:"+bucket+(variation?":"+variation:"");
 let numbers=choose(draws,seed,baseModel);
 if(variation){
   const same=(previousPredictions??[]).find(p=>String(p.bucket)===String(bucket));
   if(same)for(let i=1;i<=4&&same.numbers?.join(",")===numbers.join(",");i++)numbers=uniformPicks(seed+":"+i);
 }
 return {id:"qd-"+bucket,bucket,createdAt:new Date(Number.isFinite(created)?created:Date.now()).toISOString(),
   targetTimestamp:scheduled?new Date(target).toISOString():null,targetDrawId:options.targetDrawId??null,
   numbers,basedOnDraws:draws.length,model:VERSION+"-"+baseModel,selectedModel:baseModel,
   researchModel:research.selectedModel,modelEvidence:research.reason,variation:variation||null,resultDrawId:null,matchedNumbers:null};
}
export function backtestQuickDrawModel(history){return evaluate(chronological(history,Date.now()+1));}

// Show only a verified archive ID for settled predictions. Older persisted
// ledger rows use the canonical archive composite ID (ISO timestamp + number).
const officialNumber=value=>/^\d{1,12}$/.test(String(value??""))&&Number(value)>0?String(value):null;
export function verifiedQuickDrawNumber(prediction,history=[]){
 if(!prediction?.resultDrawId||!Array.isArray(prediction.matchedNumbers))return null;
 const at=timestampMs(prediction.resultDrawAt??prediction.targetTimestamp);
 const target=timestampMs(prediction.targetTimestamp);
 if(!Number.isFinite(at)||Number.isFinite(target)&&at!==target)return null;
 const explicit=officialNumber(prediction.resultDrawNumber);
 const draw=history.find(d=>String(d.id)===String(prediction.resultDrawId)&&timestampMs(d.timestamp)===at);
 const archive=officialNumber(draw?.drawNumber);
 const prefix=new Date(at).toISOString()+"-",id=String(prediction.resultDrawId);
 const composite=id.startsWith(prefix)?officialNumber(id.slice(prefix.length)):null;
 const known=[explicit,archive,composite].filter(Boolean);
 return known.length&&known.every(n=>n===known[0])?known[0]:null;
}
export function observedQuickDrawNumber(prediction,pending){
 const target=timestampMs(prediction?.targetTimestamp),created=timestampMs(prediction?.createdAt);
 if(!pending||prediction?.resultDrawId||!Number.isFinite(target)||!Number.isFinite(created)||
  pending.target!==target||!Number.isFinite(pending.observedAt)||created>pending.observedAt||pending.observedAt>=target||
  !Array.isArray(prediction.numbers)||[...prediction.numbers].sort((a,b)=>a-b).join(",")!==pending.signature)return null;
 return officialNumber(pending.drawId);
}

export function settleQuickDrawPredictions(predictions,history,now=Date.now()){
 if(!Array.isArray(predictions))return [];
 const draws=chronological(history,Number(now)+1);
 const byTime=new Map(draws.map(d=>[d.timestamp,d]));
 let changed=false;
 const next=predictions.map(prediction=>{
  if(!prediction||prediction.resultDrawId||Array.isArray(prediction.matchedNumbers))return prediction;
  const target=timestampMs(prediction.targetTimestamp),created=timestampMs(prediction.createdAt);
  if(!Number.isFinite(created)||!Array.isArray(prediction.numbers)||prediction.numbers.length!==PICKS||new Set(prediction.numbers).size!==PICKS||prediction.numbers.some(n=>!Number.isInteger(n)||n<1||n>N))return prediction;
  const targetId=prediction.targetDrawId;
  const idMatch=d=>String(d.id??"")===String(targetId)||String(d.drawNumber??"")===String(targetId);
  const draw=Number.isFinite(target)?byTime.get(target):targetId!=null?draws.find(idMatch):null;
  // Never grade legacy 'next result' entries, a guess at a draw ID, a
  // prediction created at or after the actual draw, or a conflicting result.
  if(!draw||created>=draw.timestamp||(targetId!=null&&!idMatch(draw)))return prediction;
  const winnerSet=new Set(draw.numbers);
  changed=true;return {...prediction,resultDrawId:draw.id??(new Date(draw.timestamp).toISOString()+"-"+String(draw.drawNumber??"")),
    resultDrawNumber:officialNumber(draw.drawNumber),resultDrawAt:new Date(draw.timestamp).toISOString(),matchedNumbers:prediction.numbers.filter(n=>winnerSet.has(n)),settledAt:new Date(now).toISOString()};
 });
 return changed?next:predictions;
}
