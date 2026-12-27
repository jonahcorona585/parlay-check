import React,{useEffect,useMemo,useState} from "react";
import ParlayAccuracy from "./ParlayAccuracy.jsx";
import {parseLiveScoreboard,buildLiveGameResearch} from "./live-parlay.js";
import {simulateGameParlay,isZeroProjectedStat} from "./parlay-engine.js";
import "./live-styles.css";

const SPORTS={football_nfl:"football/nfl",basketball_nba:"basketball/nba"};
const REFRESH_MS=60000,MAX_AGE=180000;
const baseUrl=()=>import.meta.env.BASE_URL||"./";
const fmtTime=value=>value?new Date(value).toLocaleTimeString([],{hour:"numeric",minute:"2-digit",second:"2-digit"}):"—";
const percent=p=>typeof p==="number"&&Number.isFinite(p)?(p*100).toFixed(1)+"%":"—";
const number=value=>typeof value==="number"&&Number.isFinite(value)?value.toFixed(1):"—";
const money=value=>Number.isFinite(value)?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(value):"—";
const marketName=value=>String(value??"Player stat").replace(/^player_/,"").replaceAll("_"," ");
const easternDay=ms=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms)).replaceAll("-","");
function gameScore(game){
  return game.awayScore!=null&&game.homeScore!=null?game.awayScore+" – "+game.homeScore:"Score unavailable";
}

async function getJson(url,signal){
 const controller=new AbortController();
 const abort=()=>controller.abort();
 if(signal?.aborted)abort();
 else signal?.addEventListener("abort",abort,{once:true});
 const timer=setTimeout(abort,10000);
 try{
  const response=await fetch(url,{signal:controller.signal,cache:"no-store",mode:"cors",credentials:"omit"});
  if(!response.ok)throw new Error("HTTP "+response.status);
  return await response.json();
 }finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
}
function baselineFor(game,baselines,propsData,sportKey){
 const start=Date.parse(game.commenceTime);
 if(!Number.isFinite(start))return [];
 const entry=baselines?.sports?.[sportKey]?.events?.[String(game.id??game.eventId)];
 if(entry&&Date.parse(entry.commenceTime)===start&&Array.isArray(entry.props))return entry.props.filter(row=>{
   const recorded=Date.parse(row.baselineRecordedAt??entry.recordedAt);
   return row.baselineType==="historical-as-of-kickoff"?Date.parse(row.historyCutoff)===start: Number.isFinite(recorded)&&recorded<start;
 });
 // During the first rollout or before the next published baseline update,
 // a current actual pregame snapshot can still be used if its own timestamp
 // proves it was generated before the selected game started.
 const recordedAt=propsData?.modelGeneratedAt??propsData?.generatedAt;
 const sourceMs=Date.parse(recordedAt);
 if(!Number.isFinite(sourceMs)||sourceMs>=start)return [];
 return (propsData?.sports?.[sportKey]?.props??[]).filter(row=>String(row.eventId)===String(game.id??game.eventId)).map(row=>({...row,
   baselineRecordedAt:recordedAt,model:{...row.model,dependencyOutcomes:undefined}}));
}

function LiveCombo({game,combo,index,rankType}){
 const [expanded,setExpanded]=useState(false);
 const sim=useMemo(()=>expanded?simulateGameParlay({...game,...combo,complete:true},100):null,[expanded,game,combo]);
 const probability=combo.probability;
 return <details className="iq-live-combo" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
  <summary>
   <span className="iq-live-combo-rank">{rankType==="probability"?"PROBABILITY":"RETURN"} {index+1} · 10 LEGS</span>
   <span className="iq-live-combo-values"><b>{percent(probability)}</b><b>{money(combo.modeledReturn)}</b><span aria-hidden="true">⌄</span></span>
   <span className="iq-live-combo-caption">Uncalibrated live model probability · illustrative $5 return</span>
  </summary>
  <div className="iq-live-combo-body">
   {sim?<p className="iq-live-subtle">Illustrative 100-run simulation: {sim.wins}/{sim.runs} all-leg hits. No proven live hit rate; no live sportsbook quote.</p>:null}
   <div className="iq-live-legs">{combo.legs.map((leg,i)=>{
    const actual=leg.actualStat??leg.model?.actualStat, projected=leg.projectedStat??leg.model?.projectedStat,
      remaining=leg.remainingProjection??leg.model?.remainingProjection;
    return <div className="iq-live-leg" key={leg.id??i}>
     <div className="iq-live-leg-name"><b>{leg.player}</b><span>{leg.team??""} · {marketName(leg.market)}{leg.baselineType==="historical-as-of-kickoff"?" · Pre-kickoff history":""}</span></div>
     <div className="iq-live-leg-market"><strong>{leg.side} {leg.point}</strong><small>{String(leg.lineOrigin??leg.model?.lineOrigin??"").toLowerCase().includes("reconstructed reference")?"Historical reference":String(leg.lineOrigin??leg.model?.lineOrigin??"").toLowerCase().includes("pregame reference")?"Pregame reference":"Estimated live line"}</small></div>
     <div><b>{number(actual)}</b><small>Current</small></div>
     <div><b>{number(projected)}</b><small>Projected final</small></div>
     <div><b>{number(remaining)}</b><small>Expected rest</small></div>
     <div><b>{percent(leg.model?.probability??leg.probability)}</b><small>Live estimate</small></div>
    </div>;
   })}</div>
  </div>
 </details>;
}

export default function LiveGames({sportKey,propsData,scheduleData,learning}){
 const league=SPORTS[sportKey];
 const [games,setGames]=useState([]);
 const [selectedId,setSelectedId]=useState("");
 const [scoreboardAt,setScoreboardAt]=useState(null);
 const [summary,setSummary]=useState(null);
 const [baselines,setBaselines]=useState(null);
 const [scoreboardError,setScoreboardError]=useState(null);
 const [feedMode,setFeedMode]=useState("Direct ESPN");
 const [summaryError,setSummaryError]=useState(null);
 const [baselineError,setBaselineError]=useState(null);
 const [loading,setLoading]=useState(true);
 const [refreshKey,setRefreshKey]=useState(0);
 const [clockNow,setClockNow]=useState(Date.now());
 const game=games.find(item=>String(item.id??item.eventId)===selectedId)??games[0];
 const gameId=game?String(game.id??game.eventId):"";
 const base=league?"https://site.api.espn.com/apis/site/v2/sports/"+league:null;

 useEffect(()=>{
  if(!base)return;
  const controller=new AbortController();
  let running=false,active=true;
  async function refresh(){
   if(running||!active||document.visibilityState==="hidden")return;
   running=true;
   try{
    const date=easternDay(Date.now());
    const hour=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"2-digit",hourCycle:"h23"}).format(new Date()));
    const dates=hour<5?[easternDay(Date.now()-86400000),date]:[date];
    const payloads=await Promise.allSettled([...new Set(dates)].map(day=>getJson(base+"/scoreboard?dates="+day+"&limit=100",controller.signal)));
    const valid=payloads.filter(p=>p.status==="fulfilled");
    if(!valid.length)throw new Error("ESPN scoreboard unavailable");
    const fetchedAt=new Date().toISOString();
    const unique=new Map();
    for(const item of valid) for(const row of parseLiveScoreboard({payload:item.value,fetchedAt},sportKey,Date.now()))unique.set(String(row.id??row.eventId),row);
    if(!active)return;
    const rows=[...unique.values()];
    setGames(rows);setScoreboardAt(fetchedAt);setScoreboardError(null);setFeedMode("Direct ESPN");setLoading(false);
    setSelectedId(previous=>unique.has(previous)?previous:(rows[0]?String(rows[0].id??rows[0].eventId):""));
   }catch(error){if(active&&!controller.signal.aborted){
     // A just-published server snapshot is a fallback, not a new live
     // observation. Keep its original timestamp and never refresh its age.
     try{
       const fallback=await getJson(baseUrl()+"data/live-feed-bootstrap.json",controller.signal);
       const block=fallback?.sports?.[sportKey]?.scoreboard;
       const stamp=Date.parse(block?.fetchedAt);
       if(!block||!Number.isFinite(stamp)||Date.now()-stamp>MAX_AGE)throw new Error("Stale fallback");
       const rows=parseLiveScoreboard(block,sportKey,Date.now());
       const ids=new Set(rows.map(g=>String(g.id??g.eventId)));
       if(active){
        setGames(rows);setScoreboardAt(block.fetchedAt);setScoreboardError(null);setFeedMode("Published snapshot");setLoading(false);
        setSelectedId(previous=>ids.has(previous)?previous:(rows[0]?String(rows[0].id??rows[0].eventId):""));
       }
     }catch{if(active){setScoreboardError("Current ESPN scoreboard could not be verified.");setGames([]);setScoreboardAt(null);setLoading(false);}}
   }}
   finally{running=false;}
  }
  refresh();const interval=setInterval(refresh,REFRESH_MS);
  document.addEventListener("visibilitychange",refresh);
  return()=>{active=false;controller.abort();clearInterval(interval);document.removeEventListener("visibilitychange",refresh);};
 },[base,sportKey,refreshKey]);

 useEffect(()=>{
  const controller=new AbortController();let active=true,running=false;
  const refresh=async()=>{if(running||document.visibilityState==="hidden")return;running=true;
   try{const result=await getJson(baseUrl()+"data/live-baselines.json",controller.signal);if(active){setBaselines(result);setBaselineError(null);}}
   catch(error){if(active&&!controller.signal.aborted)setBaselineError("Pregame baseline archive unavailable; using any verified current snapshot.");}
   finally{running=false;}
  };
  refresh();const timer=setInterval(refresh,5*60000);
  return()=>{active=false;controller.abort();clearInterval(timer);};
 },[refreshKey]);

 useEffect(()=>{
  if(!gameId||!scoreboardAt||!base){setSummary(null);setSummaryError(null);return;}
  const controller=new AbortController();let active=true;
  setSummaryError(null);
  (async()=>{
   try{
    const payload=await getJson(base+"/summary?event="+encodeURIComponent(gameId),controller.signal);
    if(active)setSummary({eventId:gameId,payload,fetchedAt:new Date().toISOString()});
   }catch(error){if(active&&!controller.signal.aborted){
     try{
       const fallback=await getJson(baseUrl()+"data/live-feed-bootstrap.json",controller.signal);
       const block=fallback?.sports?.[sportKey]?.summaries?.[gameId];
       const stamp=Date.parse(block?.fetchedAt);
       if(!block||!Number.isFinite(stamp)||Date.now()-stamp>MAX_AGE)throw new Error("Stale box score");
       if(active)setSummary({eventId:gameId,payload:block.payload,fetchedAt:block.fetchedAt,feedMode:"Published snapshot"});
     }catch{if(active){setSummary(null);setSummaryError("The current game box score is unavailable.");}}
   }}
  })();
  return()=>{active=false;controller.abort();};
 },[gameId,scoreboardAt,base,sportKey,refreshKey]);

 useEffect(()=>{const interval=setInterval(()=>setClockNow(Date.now()),15000);return()=>clearInterval(interval);},[]);
 const fresh=scoreboardAt&&Date.now()-Date.parse(scoreboardAt)<=MAX_AGE;
 const currentSummary=summary?.eventId===gameId?summary:null;
 const baseline=useMemo(()=>game?baselineFor(game,baselines,propsData,sportKey):[],[game,baselines,propsData,sportKey]);
 const report=useMemo(()=>{
  if(!game||!fresh||!currentSummary||summaryError)return null;
  try{return buildLiveGameResearch({game,summary:currentSummary,baselineProps:baseline,sportKey,now:Math.max(clockNow,Date.now())});}
  catch{return {eligible:false,reason:"The live box score format could not be validated.",eligiblePlayers:0,probabilityCombos:[],returnCombos:[]};}
 },[game,fresh,currentSummary,summaryError,baseline,sportKey,clockNow]);
 const probabilityCombos=report?.probabilityCombos??[],returnCombos=report?.returnCombos??[];
 const candidateRows=useMemo(()=>{
  const used=new Map();
  return (report?.liveCandidates??[]).filter(row=>{
    const projected=row.projectedStat??row.model?.projectedStat;
    if(!Number.isFinite(projected)||isZeroProjectedStat(projected))return false;
    const key=String(row.model?.playerId??row.player),count=used.get(key)??0;
    if(count>=2)return false;
    used.set(key,count+1);return true;
  }).slice(0,50);
 },[report]);
 return <section className="iq-live-page">
  <header className="iq-live-head"><div><span className="iq-live-kicker">LIVE · {sportKey==="football_nfl"?"NFL":"NBA"} RESEARCH</span><h2>In-game combinations</h2><p>Current score, game clock and completed player stats update approximately every minute while this tab is open.</p></div>
   <button className="iq-live-refresh" type="button" onClick={()=>{setLoading(true);setRefreshKey(n=>n+1);}}>↻ Refresh</button>
  </header>
  <div className="iq-live-notice"><b>Research only.</b> Live estimates are not yet calibrated, and estimated lines/returns are not live sportsbook offers. Verify the exact line and market in your app.</div>
  {scoreboardError?<div className="iq-live-empty"><b>Live feed unavailable</b><p>{scoreboardError} No current live forecasts are shown.</p></div>:loading&&!games.length?<div className="iq-live-empty">Checking ESPN's live scoreboard…</div>:!games.length?<div className="iq-live-empty"><b>No live regulation games reported</b><p>Choose Pregame to review upcoming games.</p></div>:<>
   <label className="iq-live-select"><span>Choose a live game · {games.length} currently available</span><select value={gameId} onChange={e=>{setSelectedId(e.target.value);setSummary(null);}}>{games.map(g=><option key={g.id??g.eventId} value={String(g.id??g.eventId)}>{g.awayTeam} @ {g.homeTeam}</option>)}</select></label>
   {game?<div className="iq-live-score"><div><span className="iq-live-pill">LIVE · Period {game.period??"—"}</span><h3>{game.awayTeam} <i>@</i> {game.homeTeam}</h3></div><div className="iq-live-scoretime"><b>{gameScore(game)}</b><span>{report?.clock??game.clock??"Clock unavailable"} · {feedMode} · {fmtTime(scoreboardAt)}</span></div></div>:null}
   {!fresh?<div className="iq-live-empty">Scoreboard timestamp is stale. Refresh before using a live estimate.</div>:summaryError?<div className="iq-live-empty">{summaryError} No current live forecast is shown.</div>:!currentSummary?<div className="iq-live-empty">Loading the current player box score…</div>:!report?.eligible?<div className="iq-live-empty"><b>Live research unavailable for this game</b><p>{report?.reason??"Insufficient verified current stats or pregame model data."}</p>{baselineError?<p>{baselineError}</p>:null}</div>:<>
    <div className="iq-live-metrics"><div><b>{report.eligiblePlayers??0}</b><span>Verified players</span></div><div><b>{report.availableCount??report.liveCandidates?.length??0}</b><span>Candidate lines</span></div><div><b>{fmtTime(currentSummary.fetchedAt)}</b><span>{currentSummary.feedMode??"Live feed"} checked</span></div></div>
    {[{type:"probability",title:"Highest estimated probability",rows:probabilityCombos},{type:"return",title:"Highest illustrative return",rows:returnCombos}].map(group=><section className="iq-live-ranked" key={group.type}><header><h3>{group.title}</h3><span>{group.rows.length}/3</span></header>
      {group.rows.length?<div>{group.rows.map((combo,i)=><LiveCombo key={combo.legs.map(l=>l.id).join("|")} combo={combo} game={game} index={i} rankType={group.type}/>)}</div>:<div className="iq-live-empty">Not enough distinct verified in-game players for ten legs. No selections are fabricated.</div>}
    </section>)}
    {candidateRows.length?<details className="iq-live-combo" open={!probabilityCombos.length&&!returnCombos.length?true:undefined}><summary><b>Individual live player research · {candidateRows.length} lines</b><span className="iq-live-combo-caption">Review current and projected final stats even before a full ten-leg combination is available.</span></summary><div className="iq-live-combo-body"><div className="iq-live-legs">{candidateRows.map(leg=><div className="iq-live-leg" key={leg.id}><div className="iq-live-leg-name"><b>{leg.player}</b><span>{leg.team??""} · {marketName(leg.market)}</span></div><div className="iq-live-leg-market"><strong>{leg.side} {leg.point}</strong><small>{String(leg.lineOrigin??"").toLowerCase().includes("reference")?"Reference line":"Estimated live line"}</small></div><div><b>{number(leg.actualStat??leg.model?.actualStat)}</b><small>Current</small></div><div><b>{number(leg.projectedStat??leg.model?.projectedStat)}</b><small>Projected final</small></div><div><b>{number(leg.remainingProjection??leg.model?.remainingProjection)}</b><small>Expected rest</small></div><div><b>{percent(leg.model?.probability??leg.probability)}</b><small>Live estimate</small></div></div>)}</div></div></details>:null}
    <p className="iq-live-subtle">Current player totals are source observations; final totals are estimates. Baselines may come from a recorded pregame forecast or strictly earlier historical games reconstructed as of kickoff. Completed games, unsupported player stats, and unavailable or stale feeds are excluded. Overtime projections are not supported.</p>
   </>}
  </>}
  <ParlayAccuracy learning={learning} mode="live"/>
  <footer className="iq-live-footer">Source: ESPN public scoreboard and box score · Model: conditional remaining-game estimates · No paid data or betting execution.</footer>
 </section>;
}
