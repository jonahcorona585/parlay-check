// Immutable pre-draw snapshots tied to the *observed exact draw number*;
// local board observations are provisional until the daily archive confirms
// that same exact ID. Never create a forecast after the outcome is known.
const validNumbers=(a,n)=>Array.isArray(a)&&a.length===n&&new Set(a).size===n&&a.every(x=>Number.isInteger(x)&&x>=1&&x<=80);
const idOK=id=>/^\d{1,12}$/.test(String(id))&&Number(id)>0;
const iso=t=>new Date(t).toISOString();
export function normalizeLiveLedger(rows){
 const byId=new Map();
 for(const r of Array.isArray(rows)?rows:[]){if(!idOK(r?.drawNumber)||!validNumbers(r.numbers,5)||!Number.isFinite(r.savedAt)||!Number.isFinite(r.expectedAt)||r.savedAt>=r.expectedAt)continue;
  const key=String(r.drawNumber);const old=byId.get(key);if(!old||old.savedAt>r.savedAt)byId.set(key,{...r,drawNumber:key,numbers:[...r.numbers]});}
 return [...byId.values()].sort((a,b)=>Number(a.drawNumber)-Number(b.drawNumber)).slice(-500);
}
export function observeLiveLedger(rows,obs,predictions,now=Date.now()){
 let records=normalizeLiveLedger(rows);
 if(!obs||!idOK(obs.latestId)||!idOK(obs.nextId)||Number(obs.nextId)!==Number(obs.latestId)+1||!validNumbers(obs.numbers,20)||!Number.isFinite(obs.observedAt)||Math.abs(now-obs.observedAt)>15000||!Number.isInteger(obs.countdownSeconds)||obs.countdownSeconds<1||obs.countdownSeconds>1800)return records;
 const at=obs.observedAt,latestId=String(obs.latestId),nextId=String(obs.nextId);
 // Grade only an existing earlier snapshot for the exact latest board ID.
 records=records.map(r=>{
  if(r.drawNumber!==latestId||r.savedAt>=at||r.resultNumbers||r.verified)return r;
  // The next result cannot be legitimately observed before its expected time
  // beyond a brief display/clock variation; missed IDs never get matched.
  if(at<r.expectedAt-15000)return r;
  return {...r,resultNumbers:[...obs.numbers],matchedNumbers:r.numbers.filter(n=>obs.numbers.includes(n)),resultObservedAt:at,status:"provisional"};
 });
 if(obs.countdownSeconds>=5&&obs.countdownSeconds<=240&&!records.some(r=>r.drawNumber===nextId)){
  const expectedAt=at+obs.countdownSeconds*1000;
  // Save the already displayed pre-draw picks (not the previous winning set).
  // Board schedule drift does not change the ID or permit a retrospective pick.
  const candidate=(Array.isArray(predictions)?predictions:[]).filter(p=>{
   const made=Date.parse(p?.createdAt??""),target=Date.parse(p?.targetTimestamp??"");return validNumbers(p?.numbers,5)&&Number.isFinite(made)&&made<=at&&target>at&&target-at<=300000&&!p.resultDrawId;
  }).sort((a,b)=>Math.abs(Date.parse(a.targetTimestamp)-expectedAt)-Math.abs(Date.parse(b.targetTimestamp)-expectedAt))[0];
  if(candidate)records.push({drawNumber:nextId,numbers:[...candidate.numbers],savedAt:at,expectedAt,sourcePredictionId:String(candidate.id??""),sourceTarget:candidate.targetTimestamp,status:"pending"});
 }
 return normalizeLiveLedger(records);
}
export function verifyLiveLedger(rows,draws,now=Date.now()){
 const verified=new Map((Array.isArray(draws)?draws:[]).filter(d=>idOK(d.drawNumber)&&validNumbers(d.numbers,20)&&Number.isFinite(Date.parse(d.timestamp))&&Date.parse(d.timestamp)<=now).map(d=>[String(d.drawNumber),d]));
 return normalizeLiveLedger(rows).map(r=>{
  const d=verified.get(r.drawNumber);if(!d||Date.parse(d.timestamp)<=r.savedAt)return r;
  const agrees=!r.resultNumbers||r.resultNumbers.every(v=>d.numbers.includes(v));
  return {...r,verified:true,status:"verified",resultNumbers:[...d.numbers],matchedNumbers:r.numbers.filter(n=>d.numbers.includes(n)),verifiedAt:d.timestamp,boardConflict:!agrees};
 });
}
