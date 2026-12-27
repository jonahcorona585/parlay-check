import {makeQuickDrawPrediction,nextQuickDrawTime,settleQuickDrawPredictions} from "../src/quickdraw-model.js";
const LIMIT=1400;
export function refreshQuickDrawLedger(history,previous=[],now=Date.now(),horizonMs=2*3600000){
 const targetOf=row=>Date.parse(row?.targetTimestamp??"");
 const createdOf=row=>Date.parse(row?.createdAt??"");
 const valid=row=>Number.isFinite(targetOf(row))&&Number.isFinite(createdOf(row))&&createdOf(row)<targetOf(row)&&
   Array.isArray(row.numbers)&&row.numbers.length===5&&new Set(row.numbers).size===5&&row.numbers.every(n=>Number.isInteger(n)&&n>=1&&n<=80);
 const known=new Map();
 for(const record of Array.isArray(previous)?previous:[]){
  if(!valid(record)||createdOf(record)>now)continue;
  const key=targetOf(record);
  // The first published prediction for each scheduled draw is the one
  // evaluated. Never replace it with a prediction generated after its target.
  const old=known.get(key);
  if(!old||createdOf(record)<createdOf(old))known.set(key,record);
 }
 const verified=(Array.isArray(history)?history:[]).filter(draw=>Number.isFinite(Date.parse(draw.timestamp))&&Date.parse(draw.timestamp)<now);
 const graded=settleQuickDrawPredictions([...known.values()],verified,now);
 const records=new Map(graded.map(row=>[targetOf(row),row]));
 const horizon=now+horizonMs;
 let target=nextQuickDrawTime(now),created=0;
 // Look ahead two hours so an hourly CI delay doesn't manufacture missed
 // predictions retrospectively. Overlapping refreshes retain earlier picks.
 for(let guard=0;guard<40&&target>now&&target<=horizon;guard++){
  if(!records.has(target)){
   const prediction=makeQuickDrawPrediction(verified,target,[...records.values()],{now,variation:0});
   if(valid(prediction)){
    records.set(target,{...prediction,publication:"scheduled research",createdAt:new Date(now).toISOString()});
    created++;
   }
  }
  const next=nextQuickDrawTime(target+1);
  if(!Number.isFinite(next)||next<=target)break;
  target=next;
 }
 const ledger=[...records.values()].sort((a,b)=>targetOf(a)-targetOf(b)).slice(-LIMIT);
 const settled=ledger.filter(row=>row.resultDrawId&&Array.isArray(row.matchedNumbers));
 return {predictions:ledger,generatedAt:new Date(now).toISOString(),newPredictions:created,settledCount:settled.length,
  meanMatches:settled.length?settled.reduce((sum,row)=>sum+row.matchedNumbers.length,0)/settled.length:null,
  expectedRandomMatches:1.25,coverageThrough:ledger.length?ledger.at(-1).targetTimestamp:null};
}
