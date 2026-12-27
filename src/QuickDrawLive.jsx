import React,{useCallback,useEffect,useMemo,useRef,useState} from "react";
import {makeQuickDrawPrediction,backtestQuickDrawModel,nextQuickDrawTime,settleQuickDrawPredictions,verifiedQuickDrawNumber,observedQuickDrawNumber} from "./quickdraw-model.js";
import {fetchQuickDrawArchive} from "./quickdraw-feed.js";
import {makeProvisionalQuickDrawResult,provisionalQuickDrawMatches} from "./quickdraw-manual-result.js";
import {observeLiveLedger,verifyLiveLedger,normalizeLiveLedger} from "./quickdraw-live-ledger.js";
import QuickDrawPersonalWatcher from "./QuickDrawPersonalWatcher.jsx";
import "./quickdraw-live.css";

const LEDGER_KEY="parlayiq.quickdraw-exact-ledger.v1";
const LIVE_KEY="parlayiq.quickdraw-live-id-ledger.v1";
const restoreLive=()=>{try{return normalizeLiveLedger(JSON.parse(localStorage.getItem(LIVE_KEY)||"[]"))}catch{return []}};
const MANUAL_KEY="parlayiq.quickdraw-provisional-results.v1";
const LIMIT=500;
const MODEL_MIN_DRAWS=10;
const BOARD_URL="https://nylottery.ny.gov/live-drawings/quickdraw/";
const ARCHIVE_URL="https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk";
const PAUSE_URL="https://nylottery.ny.gov/draw-game/?game=quickdraw";
const ET="America/New_York";
const numberList=(value,length)=>{
  if(!Array.isArray(value)||value.length!==length||value.some(entry=>typeof entry!=="number"&&!(typeof entry==="string"&&/^\d{1,2}$/.test(entry))))return null;
  const numbers=value.map(Number);
  return new Set(numbers).size===length&&numbers.every(number=>Number.isInteger(number)&&number>=1&&number<=80)?numbers:null;
};
const targetOf=record=>Date.parse(record?.targetTimestamp??"");
const createdOf=record=>Date.parse(record?.createdAt??"");
const validPrediction=record=>{
  const target=targetOf(record),created=createdOf(record);
  return Boolean(record?.id&&numberList(record.numbers,5)&&Number.isFinite(target)&&Number.isFinite(created)&&created<target);
};
function trimLedger(records) {
  const byTarget=new Map();
  for(const record of Array.isArray(records)?records:[]){
    if(!validPrediction(record))continue;
    const key=targetOf(record),old=byTarget.get(key);
    // A regenerated prediction replaces the previous future version; retain a
    // settled exact-target record in preference to an ungraded duplicate.
    if(!old||(!old.resultDrawId&&record.resultDrawId)||(!old.resultDrawId&&!record.resultDrawId&&createdOf(record)>createdOf(old)))byTarget.set(key,record);
  }
  return [...byTarget.values()].sort((a,b)=>targetOf(a)-targetOf(b)).slice(-LIMIT);
}
function readManualResults(){try{const saved=JSON.parse(window.localStorage.getItem(MANUAL_KEY)||"{}");return saved&&typeof saved==="object"&&!Array.isArray(saved)?saved:{}}catch{return {}}}
function readLedger() {
  try{return trimLedger(JSON.parse(window.localStorage.getItem(LEDGER_KEY)||"[]"))}catch{return []}
}
function verifiedDrawsFrom(sources,now=Date.now()) {
  const byId=new Map();
  for(const source of sources){
    for(const row of Array.isArray(source)?source:[]){
      const numbers=numberList(row?.numbers,20),timestamp=Date.parse(row?.timestamp??"");
      const id=String(row?.id??"");
      if(!numbers||!id||!Number.isFinite(timestamp)||timestamp>now)continue;
      byId.set(id,{...row,id,timestamp:new Date(timestamp).toISOString(),numbers});
    }
  }
  return [...byId.values()].sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp)).slice(0,LIMIT);
}
function sameDraws(a,b) {
  return a.length===b.length&&a.every((draw,index)=>draw.id===b[index].id&&draw.timestamp===b[index].timestamp&&draw.numbers.join(",")===b[index].numbers.join(","));
}
function formatEastern(value,showDate=true) {
  const timestamp=typeof value==="number"?value:Date.parse(value??"");
  if(!Number.isFinite(timestamp))return "Unavailable";
  return new Intl.DateTimeFormat("en-US",{timeZone:ET,...(showDate?{month:"short",day:"numeric"}:{}),hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(timestamp);
}
function inPause(ms) {
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:ET,hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).formatToParts(ms);
  const hour=Number(parts.find(part=>part.type==="hour")?.value),minute=Number(parts.find(part=>part.type==="minute")?.value);
  return hour===3&&minute>=30;
}
const targetPred=(ledger,target)=>ledger.find(record=>targetOf(record)===target)??null;

export default function QuickDrawLive({data,active=false}) {
  const [clock,setClock]=useState(()=>Date.now());
  const [liveLedger,setLiveLedger]=useState(restoreLive);
  const liveRef=useRef(liveLedger);
  const [ledger,setLedger]=useState(readLedger);
  const ledgerRef=useRef(ledger);
  const [directDraws,setDirectDraws]=useState([]);
  const [directMeta,setDirectMeta]=useState(null);
  const [polling,setPolling]=useState(false);
  const [feedError,setFeedError]=useState("");
  const [storageWarning,setStorageWarning]=useState(false);
  const [notice,setNotice]=useState("");
  const [manualResults,setManualResults]=useState(readManualResults);
  const [observedNext,setObservedNext]=useState(null);
  const [manualTarget,setManualTarget]=useState("");
  const [manualDraw,setManualDraw]=useState("");
  const [manualNumbers,setManualNumbers]=useState("");
  const [manualNotice,setManualNotice]=useState("");
  const pollRef=useRef(null);
  const lastDirectObservedDraw=useRef(0);
  const draws=useMemo(()=>verifiedDrawsFrom([data?.latestDraws,data?.modelDraws,directDraws]),[data?.latestDraws,data?.modelDraws,directDraws]);
  const latest=draws[0]??null;
  const newestTime=Date.parse(latest?.timestamp??"");
  const scheduleTarget=nextQuickDrawTime(clock);
  const serverRecords=useMemo(()=>trimLedger(data?.serverLedger?.predictions??[]),[data?.serverLedger?.predictions]);
  const verifiedServerRecords=useMemo(()=>settleQuickDrawPredictions(serverRecords,draws),[serverRecords,draws]);
  const displayLedger=useMemo(()=>{
    const combined=new Map(verifiedServerRecords.map(row=>[targetOf(row),row]));
    for(const row of ledger)combined.set(targetOf(row),row); // a local alternate applies only to this browser
    return trimLedger([...combined.values()]);
  },[verifiedServerRecords,ledger]);
  const currentPrediction=targetPred(displayLedger,scheduleTarget);
  const recordLive=useCallback(obs=>{
    const next=observeLiveLedger(liveRef.current,obs,displayLedger);
    liveRef.current=next;setLiveLedger(next);
    try{localStorage.setItem(LIVE_KEY,JSON.stringify(next))}catch{}
  },[displayLedger]);
  useEffect(()=>{
    const next=verifyLiveLedger(liveRef.current,draws);
    if(JSON.stringify(next)!==JSON.stringify(liveRef.current)){liveRef.current=next;setLiveLedger(next);try{localStorage.setItem(LIVE_KEY,JSON.stringify(next))}catch{}}
  },[draws]);
  const boardGraded=liveLedger.filter(r=>Array.isArray(r.matchedNumbers));
  const boardHits=boardGraded.reduce((n,r)=>n+r.matchedNumbers.length,0);

  const paused=inPause(clock);
  const stale=!latest||clock-newestTime>8*60*1000;
  const countdownMs=Math.max(0,scheduleTarget-clock);
  const countdown=String(Math.floor(countdownMs/60000)).padStart(2,"0")+":"+String(Math.floor(countdownMs/1000)%60).padStart(2,"0");
  const backtest=useMemo(()=>backtestQuickDrawModel(draws),[draws]);
  const commit=useCallback(records=>{
    const next=trimLedger([...readLedger(),...records]);
    ledgerRef.current=next;setLedger(next);
    try{window.localStorage.setItem(LEDGER_KEY,JSON.stringify(next));setStorageWarning(false)}catch{setStorageWarning(true)}
  },[]);

  // Foreground-only public archive polling: no API key, credentials, or iframe.
  // Never label a daily archive as a live scoreboard.
  useEffect(()=>{
    if(!active)return;
    let disposed=false,timer=null,controller=null,requestTimeout=null;
    const schedule=()=>{if(!disposed){clearTimeout(timer);timer=setTimeout(poll,60000)}};
    async function poll(full=false){
      if(disposed||document.hidden){schedule();return}
      if(controller)return;
      clearTimeout(timer);
      controller=new AbortController();
      requestTimeout=setTimeout(()=>controller?.abort(),15000);
      setPolling(true);
      try{
        let result=await fetchQuickDrawArchive({signal:controller.signal,limit:full===true?500:80});
        const prior=lastDirectObservedDraw.current,newest=Date.parse(result?.latestDrawDate??"");
        // Daily publication may deliver hundreds of records at once. Catch
        // up the whole available batch once rather than grade only its last 80.
        if(full!==true&&Number.isFinite(newest)&&newest>prior&&newest-prior>80*240000){
          result=await fetchQuickDrawArchive({signal:controller.signal,limit:500});
        }
        if(Number.isFinite(newest))lastDirectObservedDraw.current=Math.max(prior,newest);
        if(disposed)return;
        const verified=verifiedDrawsFrom([result?.modelDraws,result?.latestDraws]);
        if(!verified.length)throw Error("No valid official archive results returned.");
        setDirectDraws(previous=>{
          const next=verifiedDrawsFrom([previous,verified]);
          return sameDraws(previous,next)?previous:next;
        });
        setDirectMeta(result);
        setFeedError(result?.lastError?String(result.lastError):"");
      }catch(error){if(!disposed)setFeedError(error?.name==="AbortError"?"Archive request timed out.":String(error?.message??"Archive unavailable.").slice(0,180))}
      finally{clearTimeout(requestTimeout);controller=null;if(!disposed){setPolling(false);schedule()}}
    }
    pollRef.current=poll;
    const visibility=()=>{if(!document.hidden){setClock(Date.now());poll()}};
    document.addEventListener("visibilitychange",visibility);
    poll(true);
    return()=>{disposed=true;pollRef.current=null;clearTimeout(timer);clearTimeout(requestTimeout);controller?.abort();document.removeEventListener("visibilitychange",visibility);setPolling(false)};
  },[active]);

  useEffect(()=>{
    if(!active)return;
    setClock(Date.now());
    const timer=setInterval(()=>setClock(Date.now()),1000);
    return()=>clearInterval(timer);
  },[active]);

  useEffect(()=>{
    const sync=event=>{if(event.key===LEDGER_KEY){const records=readLedger();ledgerRef.current=records;setLedger(records)}};
    window.addEventListener("storage",sync);
    return()=>window.removeEventListener("storage",sync);
  },[]);

  // A verified result is settled only against its exact target timestamp (or
  // explicit official draw ID) by the model helper. Missed draws stay missing.
  useEffect(()=>{
    if(!active||!draws.length)return;
    const previous=ledgerRef.current;
    const graded=settleQuickDrawPredictions(previous,draws);
    if(graded!==previous)commit(graded);
  },[draws,active,commit]);

  function generate(target,replace=false) {
    const now=Date.now();
    if(!active||document.hidden||!Number.isFinite(target)||target<=now||target!==nextQuickDrawTime(now))return;
    const history=draws.filter(draw=>Date.parse(draw.timestamp)<now);
    if(history.length<MODEL_MIN_DRAWS)return;
    if(draws.some(draw=>Date.parse(draw.timestamp)===target))return;
    const local=trimLedger([...ledgerRef.current,...readLedger()]);
    const all=new Map(verifiedServerRecords.map(row=>[targetOf(row),row]));
    for(const row of local)all.set(targetOf(row),row);
    const current=trimLedger([...all.values()]);
    const existing=targetPred(current,target);
    if(existing&&(!replace||existing.resultDrawId||targetOf(existing)<=now))return;
    if(!existing&&replace)return;
    const prior=current.filter(record=>targetOf(record)!==target);
    const revision=replace?(Number(existing?.revision)||0)+1:0;
    const prediction=makeQuickDrawPrediction(history,target,replace?[...prior,existing]:prior,{variation:revision,now});
    if(!prediction||!numberList(prediction.numbers,5))return;
    if(replace&&prediction.numbers.slice().sort((a,b)=>a-b).join(",")===existing.numbers.slice().sort((a,b)=>a-b).join(",")){
      setNotice("The model returned the same five numbers. Your existing prediction was kept.");
      return;
    }
    const next={...prediction,id:"qd-"+target,targetTimestamp:new Date(target).toISOString(),createdAt:new Date(now).toISOString(),revision,resultDrawId:null,matchedNumbers:null};
    if(!validPrediction(next)||Date.now()>=target)return;
    commit([next]);
    if(replace)setNotice("Alternate five-number selection saved for the same upcoming draw.");
  }
  // Open pages generate once for the next future scheduled draw. If the browser
  // slept through an interval, do not manufacture a retrospective prediction.
  useEffect(()=>{
    if(!active||document.hidden)return;
    const target=nextQuickDrawTime(Date.now());
    if(!targetPred(displayLedger,target)&&!targetPred(ledgerRef.current,target))generate(target,false);
  },[active,clock,draws,displayLedger]);

  const settled=displayLedger.filter(record=>record.resultDrawId&&Array.isArray(record.matchedNumbers));
  const totalHits=settled.reduce((sum,record)=>sum+record.matchedNumbers.length,0);
  const pending=displayLedger.filter(record=>!record.resultDrawId&&targetOf(record)<=clock).slice().reverse();
  const awaiting=pending.length;
  const selectedManual=manualTarget?pending.find(record=>String(targetOf(record))===manualTarget):pending[0];
  const newestPending=pending[0]?String(targetOf(pending[0])):"";
  useEffect(()=>{
    if(!selectedManual||!manualTarget){
      if(manualTarget!==newestPending)setManualTarget(newestPending);
      if(manualTarget&&!selectedManual){setManualDraw("");setManualNumbers("");setManualNotice("That prediction is no longer pending; choose another past draw.");}
    }
  },[manualTarget,selectedManual?.targetTimestamp,newestPending]);
  const checkManual=event=>{
    event.preventDefault();
    const entry=makeProvisionalQuickDrawResult({prediction:selectedManual,drawNumber:manualDraw,winningNumbers:manualNumbers,now:Date.now()});
    if(!entry){setManualNotice("Enter the exact official draw number and all 20 distinct winning numbers for this past prediction.");return;}
    const key=String(Date.parse(entry.targetTimestamp)),next={...readManualResults(),...manualResults,[key]:entry};
    const limited=Object.fromEntries(Object.entries(next).sort((a,b)=>Number(b[0])-Number(a[0])).slice(0,200));
    setManualResults(limited);try{window.localStorage.setItem(MANUAL_KEY,JSON.stringify(limited));}catch{setStorageWarning(true);}
    const match=provisionalQuickDrawMatches(selectedManual,entry);
    setManualNotice("Provisional result saved: "+(match?.hits??0)+"/5 matches. Official archive confirmation is still pending.");
    setManualNumbers("");setManualDraw("");
  };
  const savePersonalObservation=entry=>{
    const key=String(Date.parse(entry?.targetTimestamp??"")),prediction=displayLedger.find(row=>String(targetOf(row))===key);
    if(!prediction||prediction.resultDrawId||entry?.source!=="personal official-board observation"||!provisionalQuickDrawMatches(prediction,entry))return;
    const saved=readManualResults(),existing=saved[key]??manualResults[key];
    // Preserve a conflicting prior provisional observation rather than overwrite
    // it silently. The archive alone can resolve the exact draw.
    if(existing&&(String(existing.drawNumber)!==String(entry.drawNumber)||existing.numbers?.join(",")!==entry.numbers?.join(",")))return;
    const next={...saved,...manualResults,[key]:entry},limited=Object.fromEntries(Object.entries(next).sort((a,b)=>Number(b[0])-Number(a[0])).slice(0,200));
    setManualResults(limited);try{window.localStorage.setItem(MANUAL_KEY,JSON.stringify(limited));}catch{setStorageWarning(true);}
  };
  useEffect(()=>setNotice(""),[scheduleTarget]);
  const canReplace=Boolean(currentPrediction&&!currentPrediction.resultDrawId&&scheduleTarget>Date.now()&&draws.length>=MODEL_MIN_DRAWS);
  const sourceChecked=directMeta?.checkedAt??data?.checkedAt??data?.updatedAt;
  const sourceError=feedError||(!directMeta?data?.lastError:null);
  const sourceStatus=!latest?"No verified results":stale?"Archive delayed":"Latest archive record";
  const gradeByDraw=new Map(settled.map(record=>[String(record.resultDrawId),record]));
  return <section className="qd-live-page" aria-label="Quick Draw research">
    <header className="qd-live-head">
      <div><div className="eyebrow">NEW YORK · FIVE-NUMBER RESEARCH</div><h1>Quick <em>Draw</em></h1><p>Official results and one five-number prediction for the next scheduled draw.</p></div>
      <a className="qd-official-link" href={BOARD_URL} target="_blank" rel="noreferrer">Official live board ↗</a>
    </header>
    <section className="qd-prediction-card" aria-labelledby="qd-next-title">
      <div className="qd-card-head"><div><span className="qd-kicker">AI QuickDraw predictions</span><h2 id="qd-next-title">Next prediction</h2></div><span className="qd-pill">{paused?"Daily pause":"5 numbers"}</span></div>
      <div className="qd-timer"><div><span>{paused?"Drawings paused until 4 AM ET":"Estimated next scheduled draw"}</span><strong>{Number.isFinite(scheduleTarget)?countdown:"—"}</strong><small>{formatEastern(scheduleTarget)}{observedQuickDrawNumber(currentPrediction,observedNext)?" · Draw #"+observedQuickDrawNumber(currentPrediction,observedNext)+" (observed, provisional)":""}</small></div><div className="qd-clock-symbol" aria-hidden="true">◷</div></div>
      {currentPrediction? <div className="qd-prediction-balls" aria-label="Five saved prediction numbers">{currentPrediction.numbers.map(number=><span key={number}>{String(number).padStart(2,"0")}</span>)}</div>:<div className="qd-empty">Waiting for enough verified draw history to generate five numbers before the next draw.</div>}
      <button type="button" className="qd-new-numbers" disabled={!canReplace} onClick={()=>generate(scheduleTarget,true)}>NEW NUMBERS</button>
      {notice?<p className="qd-selection-notice" role="status">{notice}</p>:null}
      <p className="qd-note">{currentPrediction?"Saved for "+formatEastern(currentPrediction.targetTimestamp)+" · Model used "+(currentPrediction.basedOnDraws??draws.length)+" published draws.":"A prediction is saved only before its target draw."} The hourly research agent pre-registers future draws even when this page is closed. New Numbers makes a local alternate for the current ungraded draw; it never changes the official schedule or the published record.</p>
      {currentPrediction?<p className="qd-note">Selection: {(Number(currentPrediction.variation)||0)>0?"Manual seeded alternate":currentPrediction.selectedModel==="uniform"?"Uniform chance baseline":currentPrediction.selectedModel?"Validated "+String(currentPrediction.selectedModel).replaceAll("_"," ").replaceAll("-"," ")+" strategy":"Statistical research model"}.</p>:null}
      <p className="qd-note"><a href={PAUSE_URL} target="_blank" rel="noreferrer">Official cadence</a>: every four minutes, except 3:30–4:00 AM Eastern. The displayed countdown is an estimate; check the official board for current timing.</p>
    </section>
    <section className="qd-results-card" aria-labelledby="qd-result-title">
      <div className="qd-card-head"><div><span className="qd-kicker">LATEST OFFICIAL DRAW</span><h2 id="qd-result-title">Verified winning numbers</h2></div><span className={"qd-pill "+(stale?"qd-pill-stale":"")}>{sourceStatus}</span></div>
      {latest?<div className="qd-native-board">
        <div className="qd-board-top"><span>DRAW {latest.drawNumber?"#"+latest.drawNumber:"RESULT"}</span><span>{formatEastern(latest.timestamp)}</span></div>
        <div className="qd-result-balls" aria-label="Latest twenty verified winning numbers">{latest.numbers.map(number=><span key={number}>{String(number).padStart(2,"0")}</span>)}</div>
      </div>:<div className="qd-empty">No verified winning numbers available yet. Use the official live board to watch the current drawing.</div>}
      <div className="qd-source-line"><span><a href={ARCHIVE_URL} target="_blank" rel="noreferrer">NY State Open Data</a> · Official archive posted daily</span><button type="button" className="qd-refresh" onClick={()=>pollRef.current?.(true)} disabled={polling||!active}>{polling?"Checking…":"↻ Check results"}</button></div>
      <p className="qd-note">Last source check: {formatEastern(sourceChecked)}. {stale?"The published results are delayed; they are not the current live draw.":"Latest available published result; archive publication may still lag the official board."} {sourceError?"A refresh could not complete; retaining verified records.":""}</p>
      {sourceError?<p className="qd-source-warning">Source refresh unavailable; retry later or open the official board.</p>:null}
      {stale&&awaiting>0?<div className="qd-source-warning"><b>{awaiting} past predictions awaiting official publication.</b><br/>The latest verified result is {formatEastern(latest?.timestamp)}. They will update automatically when the archive provides the exact corresponding draws. Check the official board for faster results.</div>:null}
    </section>
    <QuickDrawPersonalWatcher active={active} predictions={displayLedger} onProvisional={savePersonalObservation} onObservedNext={setObservedNext} onObservation={recordLive} stale={stale}/>
    <section className="qd-learning-card" aria-labelledby="qd-learning-title">
      <div className="qd-card-head"><div><span className="qd-kicker">OUTCOME TRACKING</span><h2 id="qd-learning-title">Model performance</h2></div><span className="qd-pill">Research only</span></div>
      <div className="qd-metrics">
        <div><span>Verified predictions</span><b>{settled.length}</b></div>
        <div><span>Actual matches</span><b>{totalHits}/{settled.length*5}</b></div>
        <div><span>Average matches</span><b>{settled.length?(totalHits/settled.length).toFixed(2):"—"}/5</b></div>
        <div><span>Awaiting results</span><b>{awaiting}</b></div>
      </div>
      <div className="qd-backtest"><div><b>Walk-forward validation</b><span>{backtest?.evaluatedDraws??0} held-out historical draws</span></div><strong>{backtest?.evaluatedDraws?Number(backtest.averageHits).toFixed(2):"—"}/5</strong></div>
      {backtest?.selectedModel?<div className="qd-strategy"><b>Adaptive selection: {backtest.selectedModel==="uniform"?"Uniform chance baseline":String(backtest.selectedModel).replaceAll("_"," ").replaceAll("-"," ")}</b><span>{backtest.reason??"Candidate strategies are tested on past draws before being selected."}</span>{Number.isFinite(backtest.candidateAverageHits)&&Number.isFinite(backtest.randomBaselineAverageHits)?<span>Candidate {backtest.candidateAverageHits.toFixed(2)} · baseline {backtest.randomBaselineAverageHits.toFixed(2)} average matches in validation.</span>:null}</div>:null}
      <p className="qd-note">Random chance averages {Number(backtest?.randomExpectedHits??1.25).toFixed(2)} matches per five picks. {backtest?.evaluatedDraws?"The model averaged "+Number(backtest.averageHits).toFixed(2)+" in its historical validation sample. ":""}Quick Draw outcomes are random; historical patterns cannot establish a reliable future advantage.</p>
      <p className="qd-note">The server pre-registers scheduled predictions even when this browser is closed. All official results are graded after the archive publishes the exact draw. Pending results are not losses, and provisional checks never enter verified performance statistics.</p>
      {storageWarning?<p className="qd-source-warning">Browser storage is unavailable. This session's prediction history may be lost when you close the page.</p>:null}
    </section>
    <details className="qd-history-panel">
      <summary><span>Prediction history <small>Latest 20 · Live viewer and exact-draw grading</small></span><span aria-hidden="true">⌄</span></summary>
      <div className="qd-note"><b>Live-viewer accuracy · {boardGraded.length} checked · {boardGraded.length?(boardHits/boardGraded.length).toFixed(2):"—"}/5 average matches</b><p>While the viewer is connected, the app saves the displayed five picks before the next observed draw, ties them to that actual draw number, and checks them automatically when that exact result arrives. These local records stay provisional until the official archive confirms that same ID. Missed results are not losses.</p></div>
      {liveLedger.length?<div className="qd-history-list">{liveLedger.slice(-20).reverse().map(r=><article key={"live-"+r.drawNumber}><div><b className="qd-history-draw">Draw #{r.drawNumber} · {r.verified?"Archive confirmed":r.status==="provisional"?"Live viewer":"Saved before draw"}</b><span className="qd-history-time">{formatEastern(r.expectedAt)} (board estimate)</span><b>{r.numbers.map(n=>String(n).padStart(2,"0")).join(" · ")}</b>{r.resultNumbers?<small className="qd-result-match">Matches: {r.matchedNumbers?.length?r.matchedNumbers.join(", "):"None"}</small>:null}{r.boardConflict?<small>Archive corrected a live observation.</small>:null}</div><span className={"qd-history-status "+(r.verified?"qd-history-graded":r.status==="provisional"?"qd-history-provisional":"")}>{Array.isArray(r.matchedNumbers)?r.matchedNumbers.length+"/5 "+(r.verified?"verified":"provisional"):"Awaiting exact result"}</span></article>)}</div>:<div className="qd-empty">Connect the live-board viewer above to start exact draw-number accuracy tracking.</div>}
      <h3>Scheduled prediction history</h3>
      {displayLedger.some(record=>targetOf(record)<=clock)?<div className="qd-history-list">{displayLedger.filter(record=>targetOf(record)<=clock).slice(-20).reverse().map(record=>{
        const provisional=provisionalQuickDrawMatches(record,manualResults[String(targetOf(record))]);
        const official=verifiedQuickDrawNumber(record,draws),observed=observedQuickDrawNumber(record,observedNext);
        const drawIdentity=record.resultDrawId?(official?"Draw #"+official+" · Verified":"Verified draw · Number unavailable"):provisional?"Draw #"+provisional.drawNumber+" · Provisional":observed?"Draw #"+observed+" · Observed, provisional":"Draw number pending";
        const status=record.resultDrawId?(record.matchedNumbers?.length??0)+"/5 verified":provisional?provisional.hits+"/5 provisional":!Number.isFinite(newestTime)||targetOf(record)>newestTime?"Awaiting archive":"Exact draw not published";
        return <article key={record.id}>
        <div><b className="qd-history-draw">{drawIdentity}</b><span className="qd-history-time">{formatEastern(record.targetTimestamp)}</span><b>{record.numbers.map(n=>String(n).padStart(2,"0")).join(" · ")}</b>{record.resultDrawId?<small className="qd-result-match">Matches: {record.matchedNumbers?.length?record.matchedNumbers.join(", "):"None"}</small>:provisional?<small className="qd-result-match">{manualResults[String(targetOf(record))]?.source==="personal official-board observation"?"Observed on board":"Entered manually"} · Matches: {provisional.matchedNumbers.length?provisional.matchedNumbers.join(", "):"None"}</small>:null}</div>
        <span className={"qd-history-status "+(record.resultDrawId?"qd-history-graded":provisional?"qd-history-provisional":"")}>{status}</span>
      </article>})}</div>:<div className="qd-empty">No eligible pre-draw predictions saved yet.</div>}
    </details>
    {awaiting>0?<details className="qd-history-panel qd-manual-panel">
      <summary><span>Check a result before archive update <small>Optional, from the official live board</small></span><span aria-hidden="true">⌄</span></summary>
      <p className="qd-note"><a href={BOARD_URL} target="_blank" rel="noreferrer">Open the official live board ↗</a> and enter the draw number and 20 winning numbers for the exact past draw. The app checks your saved picks immediately and labels the result provisional until the official archive confirms it.</p>
      <form className="qd-manual-form" onSubmit={checkManual}>
        <label>Prediction to check<select value={selectedManual?String(targetOf(selectedManual)):""} onChange={e=>{setManualTarget(e.target.value);setManualDraw("");setManualNumbers("");setManualNotice("");}}>{pending.slice(0,50).map(record=><option key={record.id} value={String(targetOf(record))}>{formatEastern(record.targetTimestamp)} · {record.numbers.join(", ")}</option>)}</select></label>
        <label>Official draw number<input type="text" inputMode="numeric" value={manualDraw} onChange={e=>setManualDraw(e.target.value)} placeholder="Draw number" maxLength={12}/></label>
        <label>20 winning numbers<textarea rows={3} value={manualNumbers} onChange={e=>setManualNumbers(e.target.value)} placeholder="01 02 … 80 (20 winning numbers only)"/></label>
        <button type="submit" className="qd-refresh">Check saved prediction</button>
        {manualNotice?<p className="qd-source-warning" role="status">{manualNotice}</p>:null}
      </form>
    </details>:null}
    <details className="qd-history-panel">
      <summary><span>Last 10 QuickDraw results <small>Verified records · newest first</small></span><span aria-hidden="true">⌄</span></summary>
      {draws.length?<div className="qd-draw-history">{draws.slice(0,10).map(draw=><article key={draw.id}><div><b>Draw {draw.drawNumber?"#"+draw.drawNumber:"result"}</b><small>{formatEastern(draw.timestamp)}{gradeByDraw.has(draw.id)?" · "+gradeByDraw.get(draw.id).matchedNumbers.length+"/5 prediction hits":""}</small></div><div className="qd-mini-balls">{draw.numbers.map(number=><span key={number}>{String(number).padStart(2,"0")}</span>)}</div></article>)}</div>:<div className="qd-empty">Waiting for published official results.</div>}
    </details>
    <footer className="qd-footer">Research only · No wagers or lottery purchases are made by this app.</footer>
  </section>;
}
