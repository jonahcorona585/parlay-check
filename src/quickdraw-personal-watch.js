import {nextQuickDrawTime} from "./quickdraw-model.js";
import {makeProvisionalQuickDrawResult} from "./quickdraw-manual-result.js";

export const PERSONAL_BOARD_ORIGIN="https://nylottery.ny.gov";
export const PERSONAL_BOARD_URL=PERSONAL_BOARD_ORIGIN+"/live-drawings/quickdraw/";
export const PERSONAL_APP_ORIGIN="https://jonahcorona585.github.io";
export const PERSONAL_PROTOCOL="parlayiq.quickdraw.personal.v1";
// Parse only the UI's displayed latest-result text. No hidden API, cookies,
// network calls, Money Dots, or assumed draw times.
export function parsePersonalBoardText(navText,resultText,nextText,observedAt=Date.now()){
 if(typeof navText!=="string"||typeof resultText!=="string"||typeof nextText!=="string"||
   !/\bLATEST\s+DRAW\b/i.test(navText)||!Number.isFinite(observedAt))return null;
 const last=navText.match(/\bDraw\s+#\s*(\d{1,12})\b/i);
 const date=navText.match(/\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\b/i);
 const upcoming=nextText.match(/(?:^|\s|Drawing)\s*#(\d{1,12})\s+(\d{1,2}):(\d{2})\b/);
 const winners=resultText.match(/\bWinning numbers:\s*([\d,\s]+)\./i);
 if(!last||!date||!upcoming||!winners)return null;
 const numbers=winners[1].split(",").map(v=>v.trim());
 if(numbers.length!==20||numbers.some(v=>!/^\d{1,2}$/.test(v)))return null;
 const ints=numbers.map(Number).sort((a,b)=>a-b);
 if(new Set(ints).size!==20||ints.some(n=>n<1||n>80))return null;
 const latestId=last[1],nextId=upcoming[1],seconds=Number(upcoming[2])*60+Number(upcoming[3]);
 // Ignore transient frames where the countdown or ID moved before the result.
 if(Number(latestId)<=0||Number(nextId)!==Number(latestId)+1||Number(upcoming[3])>=60||seconds<=0||seconds>1800)return null;
 return {latestId,nextId,date:date[1],numbers:ints,countdownSeconds:seconds,observedAt};
}
const signature=values=>Array.isArray(values)?[...values].sort((a,b)=>a-b).join(","):"";
const validObservation=(o,now)=>o&&typeof o==="object"&&Number.isFinite(o.observedAt)&&Math.abs(now-o.observedAt)<=15000&&
 /^\d{1,12}$/.test(o.latestId??"")&&/^\d{1,12}$/.test(o.nextId??"")&&Number(o.latestId)>0&&Number(o.nextId)===Number(o.latestId)+1&&
 /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(o.date??"")&&Number.isInteger(o.countdownSeconds)&&o.countdownSeconds>0&&o.countdownSeconds<=1800&&
 Array.isArray(o.numbers)&&o.numbers.length===20&&new Set(o.numbers).size===20&&o.numbers.every(n=>Number.isInteger(n)&&n>=1&&n<=80);
export function readPersonalWatchMessage(event,{source,nonce,now=Date.now()}={}){
 if(!source||!event||event.origin!==PERSONAL_BOARD_ORIGIN||event.source!==source)return null;
 const data=event.data;if(!data||typeof data!=="object"||data.protocol!==PERSONAL_PROTOCOL)return null;
 if(data.type==="HELLO")return {type:"HELLO"};
 if(typeof nonce!=="string"||nonce.length<16||data.nonce!==nonce)return null;
 if(data.type==="BYE")return {type:"BYE"};
 if(data.type!=="OBSERVATION"||!validObservation(data.observation,now))return null;
 const o=data.observation;
 return {type:"OBSERVATION",observation:{latestId:String(o.latestId),nextId:String(o.nextId),date:o.date,numbers:[...o.numbers].sort((a,b)=>a-b),countdownSeconds:o.countdownSeconds,observedAt:o.observedAt}};
}
const targetOf=p=>Date.parse(p?.targetTimestamp??"");
const createdOf=p=>Date.parse(p?.createdAt??"");
const validSaved=(p,target,observed)=>p&&targetOf(p)===target&&Number.isFinite(createdOf(p))&&createdOf(p)<target&&createdOf(p)<=observed&&
 Array.isArray(p.numbers)&&p.numbers.length===5&&new Set(p.numbers).size===5&&p.numbers.every(n=>Number.isInteger(n)&&n>=1&&n<=80)&&!p.resultDrawId;
export function advancePersonalWatch(previous,observation,predictions,now=Date.now()){
 const state=previous??{latest:null,pending:null};
 if(!validObservation(observation,now))return {state,entry:null};
 const latest=state.latest,obs={...observation,numbers:[...observation.numbers].sort((a,b)=>a-b)};
 if(latest&&(obs.observedAt<=latest.observedAt||Number(obs.latestId)<Number(latest.latestId)))return {state,entry:null};
 // A same-ID conflict or apparently reused older result is not eligible.
 if(latest&&((obs.latestId===latest.latestId&&signature(obs.numbers)!==signature(latest.numbers))||
  (obs.latestId!==latest.latestId&&signature(obs.numbers)===signature(latest.numbers))))return {state:{latest,pending:null},entry:null};
 let entry=null,pending=state.pending;
 const records=Array.isArray(predictions)?predictions:[];
 if(pending&&Number(obs.latestId)>=Number(pending.drawId)){
  // Only grade a pre-observed next draw ID, for the exact previously scheduled
  // slot, with observations before AND after that slot. Time is provisional:
  // the official page displays a countdown, not a certified draw timestamp.
  const prediction=records.find(p=>validSaved(p,pending.target,pending.observedAt)&&signature(p.numbers)===pending.signature);
  if(prediction&&obs.latestId===pending.drawId&&pending.observedAt<pending.target&&obs.observedAt>=pending.target&&obs.observedAt-pending.target<=120000){
   const result=makeProvisionalQuickDrawResult({prediction,drawNumber:obs.latestId,winningNumbers:obs.numbers.join(" "),now:obs.observedAt});
   if(result)entry={...result,source:"personal official-board observation",provisional:true,observedPreDrawAt:new Date(pending.observedAt).toISOString(),
    observedResultAt:new Date(obs.observedAt).toISOString(),estimatedScheduleAt:new Date(pending.target).toISOString()};
  }
  pending=null;
 }
 const target=nextQuickDrawTime(obs.observedAt),estimated=obs.observedAt+obs.countdownSeconds*1000;
 const prediction=records.find(p=>validSaved(p,target,obs.observedAt));
 // The displayed countdown must agree closely with this browser's scheduled
 // pre-draw slot. We never assign by a guessed ID sequence or grade past draws.
 if(prediction&&obs.countdownSeconds>=5&&obs.countdownSeconds<=240&&target>obs.observedAt&&Math.abs(estimated-target)<=12000){
  if(!pending||pending.drawId===obs.nextId&&pending.target===target){
   pending={drawId:obs.nextId,target,observedAt:obs.observedAt,signature:signature(prediction.numbers)};
  }
 }
 return {state:{latest:obs,pending},entry};
}
// User explicitly installs/runs the bookmarklet in their own browser. No
// external script, network fetch, page modification, or public result posting.
// It reads only the three visibly rendered board sections.
function personalBoardBootstrap(parse,config){
 if(location.origin!==config.boardOrigin||!/^\/live-drawings\/quickdraw\/?$/.test(location.pathname)){alert("Run this bookmark only on the official NY Lottery Quick Draw live board.");return;}
 if(typeof window.__parlayIQPersonalBoardStop==="function"){window.__parlayIQPersonalBoardStop();alert("ParlayIQ personal watcher stopped.");return;}
 const opener=window.opener;if(!opener||opener.closed){alert("Open the official board using Start personal watcher in ParlayIQ first.");return;}
 let nonce=null,timer=null,lastStableKey="",lastStableAt=0,lastSentAt=0,lastSentKey="",attempts=0,stopped=false;
 const send=data=>{if(!stopped&&!opener.closed)opener.postMessage({protocol:config.protocol,...data},config.appOrigin);};
 const stop=()=>{if(stopped)return;if(nonce)send({type:"BYE",nonce});stopped=true;clearInterval(timer);window.removeEventListener("message",onMessage);delete window.__parlayIQPersonalBoardStop;};
 const onMessage=event=>{
  if(event.origin!==config.appOrigin||event.source!==opener||event.data?.protocol!==config.protocol)return;
  if(event.data.type==="PAIR"&&typeof event.data.nonce==="string"&&event.data.nonce.length>=16&&!nonce){nonce=event.data.nonce;return;}
  if(event.data.type==="STOP"&&nonce&&event.data.nonce===nonce)stop();
 };
 const getText=id=>document.getElementById(id)?.parentElement?.innerText??"";
 const tick=()=>{
  if(opener.closed){stop();return;}
  if(!nonce){if(++attempts>15){stop();alert("ParlayIQ did not connect. Keep the app open and use Start personal watcher again.");return;}send({type:"HELLO"});return;}
  const now=Date.now(),obs=parse(getText("qdls-draw-navigation-heading"),getText("qdls-draw-results-summary-heading"),getText("qdls-next-drawing-heading"),now);
  if(!obs){lastStableKey="";return;}
  const key=[obs.latestId,obs.nextId,obs.date,obs.numbers.join(",")].join("|");
  if(key!==lastStableKey){lastStableKey=key;lastStableAt=now;return;}
  if(now-lastStableAt<900)return;
  if(key!==lastSentKey||now-lastSentAt>=5000){lastSentKey=key;lastSentAt=now;send({type:"OBSERVATION",nonce,observation:obs});}
 };
 window.addEventListener("message",onMessage);window.__parlayIQPersonalBoardStop=stop;
 timer=setInterval(tick,1000);tick();
}
export function personalWatchBookmarklet(){
 const config={boardOrigin:PERSONAL_BOARD_ORIGIN,appOrigin:PERSONAL_APP_ORIGIN,protocol:PERSONAL_PROTOCOL};
 return "javascript:"+encodeURIComponent("("+personalBoardBootstrap.toString()+")("+parsePersonalBoardText.toString()+","+JSON.stringify(config)+");void 0;");
}
