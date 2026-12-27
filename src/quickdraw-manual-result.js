// User-entered live-board checks are provisional. They are never used as
// official draws, never added to training data, and never settle the public ledger.
export function parseManualQuickDrawNumbers(text){
 const tokens=String(text??"").trim().split(/[\s,;]+/);
 if(tokens.length!==20||tokens.some(t=>!/^\d{1,2}$/.test(t)))return null;
 const numbers=tokens.map(Number).sort((a,b)=>a-b);
 return new Set(numbers).size===20&&numbers.every(n=>n>=1&&n<=80)?numbers:null;
}
const signature=numbers=>Array.isArray(numbers)?[...numbers].sort((a,b)=>a-b).join(","):"";
export function makeProvisionalQuickDrawResult({prediction,drawNumber,winningNumbers,now=Date.now()}={}){
 const target=Date.parse(prediction?.targetTimestamp??""),created=Date.parse(prediction?.createdAt??"");
 const id=String(drawNumber??"").trim();
 const numbers=parseManualQuickDrawNumbers(winningNumbers);
 if(!prediction||prediction.resultDrawId||!Number.isFinite(target)||!Number.isFinite(created)||created>=target||target>now||
   !Array.isArray(prediction.numbers)||prediction.numbers.length!==5||new Set(prediction.numbers).size!==5||
   prediction.numbers.some(n=>!Number.isInteger(n)||n<1||n>80)||!/^\d{1,12}$/.test(id)||Number(id)===0||!numbers)return null;
 return {targetTimestamp:new Date(target).toISOString(),predictionSignature:signature(prediction.numbers),drawNumber:id,numbers,
   enteredAt:new Date(now).toISOString(),source:"user-entered live-board result",provisional:true};
}
export function provisionalQuickDrawMatches(prediction,entry){
 if(!entry?.provisional||prediction?.resultDrawId||Date.parse(prediction?.targetTimestamp)!==Date.parse(entry.targetTimestamp)||
   signature(prediction.numbers)!==entry.predictionSignature||!Array.isArray(entry.numbers)||entry.numbers.length!==20||
   new Set(entry.numbers).size!==20||entry.numbers.some(n=>!Number.isInteger(n)||n<1||n>80))return null;
 const winners=new Set(entry.numbers),matchedNumbers=prediction.numbers.filter(n=>winners.has(n));
 return {matchedNumbers,hits:matchedNumbers.length,drawNumber:entry.drawNumber,provisional:true};
}
