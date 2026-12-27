import fs from "node:fs/promises";
import { fetchQuickDrawArchive, QUICKDRAW_OFFICIAL_BOARD_URL, quickDrawSourceStatus } from "../src/quickdraw-feed.js";
import { backtestQuickDrawModel } from "../src/quickdraw-model.js";
import { refreshQuickDrawLedger } from "./quickdraw-ledger.mjs";

const OUT="public/data/quickdraw.json",WINDOW_HOURS=1,now=()=>new Date().toISOString();
function frequencyLeaders(draws){
 const counts=Array(81).fill(0);
 for(const draw of draws)for(const n of draw.numbers)counts[n]++;
 return Array.from({length:80},(_,i)=>({number:i+1,draws:counts[i+1],frequencyPercent:draws.length?Number((100*counts[i+1]/draws.length).toFixed(2)):0}))
  .sort((a,b)=>b.draws-a.draws||a.number-b.number).slice(0,4);
}
async function run(){
 await fs.mkdir("public/data",{recursive:true});
 let previous=null;try{previous=JSON.parse(await fs.readFile(OUT,"utf8"));}catch{}
 try{
  const archive=await fetchQuickDrawArchive({signal:AbortSignal.timeout(45000)});
  if(Date.parse(previous?.latestDrawDate??"")>Date.parse(archive.latestDrawDate))throw new Error("Official API returned an older result than the last verified snapshot");
  const currentEnd=Date.now(),currentStart=currentEnd-WINDOW_HOURS*3600000;
  let selected=archive.modelDraws.filter(draw=>Date.parse(draw.timestamp)>=currentStart&&Date.parse(draw.timestamp)<=currentEnd);
  let windowMode="trailing-hour",windowStart=currentStart,windowEnd=currentEnd;
  if(!selected.length){
   const latest=Date.parse(archive.latestDrawDate);windowStart=Math.floor(latest/3600000)*3600000;windowEnd=windowStart+3600000;
   selected=archive.modelDraws.filter(draw=>Date.parse(draw.timestamp)>=windowStart&&Date.parse(draw.timestamp)<windowEnd);windowMode="latest-available-hour";
  }
  if(!selected.length)throw new Error("No verified Quick Draw results for latest hourly sample");
  const result={...archive,windowHours:WINDOW_HOURS,windowMode,windowStart:new Date(windowStart).toISOString(),windowEnd:new Date(windowEnd).toISOString(),
   totalDraws:selected.length,leaders:frequencyLeaders(selected),modelEvidence:backtestQuickDrawModel(archive.modelDraws),serverLedger:refreshQuickDrawLedger(archive.modelDraws,previous?.serverLedger?.predictions),
   note:"Official NY Open Data archive posts daily, not every drawing. Four historical frequency leaders are descriptive only. Open the official New York Lottery live board for current results. The research model uses a separate holdout gate against random chance and does not establish a future edge."};
  await fs.writeFile(OUT,JSON.stringify(result,null,2)+"\n");
  console.log("Quick Draw verified archive snapshot:",JSON.stringify({windowMode,totalDraws:result.totalDraws,latestDrawDate:result.latestDrawDate,checkedAt:result.checkedAt,sourceStatus:result.sourceStatus,selectedModel:result.modelEvidence.selectedModel,holdoutDraws:result.modelEvidence.holdoutDraws}));
 }catch(error){
  if(previous?.windowHours===WINDOW_HOURS&&previous?.leaders?.length===4&&previous?.latestDraws?.length){
   const checkedAt=now(),result={...previous,checkedAt,lastError:String(error.message??error).slice(0,240),
    officialBoardUrl:QUICKDRAW_OFFICIAL_BOARD_URL,publicationCadence:"daily",sourceStatus:quickDrawSourceStatus(previous.latestDrawDate,Date.parse(checkedAt)),serverLedger:refreshQuickDrawLedger(previous.modelDraws??previous.latestDraws,previous.serverLedger?.predictions)};
   await fs.writeFile(OUT,JSON.stringify(result,null,2)+"\n");
   console.warn("Quick Draw refresh failed; retained last verified archive snapshot:",error.message);return;
  }
  throw error;
 }
}
run().catch(error=>{console.error("Quick Draw refresh failed:",error);process.exit(1);});
