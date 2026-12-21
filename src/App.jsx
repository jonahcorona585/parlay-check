import React,{useEffect,useMemo,useState} from "react";
import ShowdownOptimizer from "./ShowdownOptimizer.jsx";

const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(n||0));
const pct=n=>Number.isFinite(Number(n))?(Number(n)*100).toFixed(1)+"%":"—";
const odds=n=>Number(n)>0?"+"+n:String(n??"—");
const time=n=>n?new Date(n).toLocaleString():"—";
const label=s=>String(s??"").replaceAll("_"," ").replace(/^player /,"");
function Metric({label,value,detail}){return <div className="metric"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>}
function GamesAndPlayers({events=[],rosters=[],players=[],sportLabel}){
 const upcoming=(events??[]).filter(event=>Date.parse(event.commence_time)>Date.now()).sort((a,b)=>Date.parse(a.commence_time)-Date.parse(b.commence_time)).slice(0,30);
 const key=value=>String(value??"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const projectionMap=new Map((players??[]).map(player=>[key(player.name),player]));
 if(!upcoming.length)return <section className="research-schedule"><div className="empty"><b>{sportLabel} schedule is not available yet.</b><p>The hourly ESPN schedule refresh will populate this section when the public scoreboard publishes upcoming games.</p></div></section>;
 return <section className="research-schedule"><div className="section-heading subhead"><div><div className="eyebrow">ESPN PUBLIC SCHEDULE + TEAM ROSTERS</div><h2>{sportLabel} games and players</h2></div><span className="count">{upcoming.length} upcoming games</span></div><div className="cards">{upcoming.map(event=>{
  const sidePlayers=team=> (rosters??[]).filter(player=>key(player.team)===key(team)).sort((a,b)=>String(a.position??"").localeCompare(String(b.position??""))||String(a.name).localeCompare(String(b.name))).slice(0,8);
  const home=sidePlayers(event.home_team),away=sidePlayers(event.away_team);
  const rosterRows=(list,team)=><div className="forecast-list"><div className="kicker">{team} · {list.length} roster players</div>{list.length?list.map((player,index)=>{const projection=projectionMap.get(key(player.name));return <div className="forecast-row" key={player.player_id??player.name}><div className="forecast-index">{String(index+1).padStart(2,"0")}</div><div className="forecast-main"><b>{player.name}</b><small>{player.position||"Player"} · {player.status??"Roster"}{projection?" · historical DK baseline "+Number(projection.projection).toFixed(1)+" FP":""}</small></div><div className="forecast-side"><strong>{projection?Number(projection.projection).toFixed(1):"—"}</strong><small>{projection?"DK FP baseline":"No projection"}</small></div></div>; }):<div className="muted">Roster data is not available for this team yet.</div>}</div>;
  return <article className="game-card" key={event.id}><div className="game-head"><div><div className="kicker">{event.source??"SCHEDULE FEED"} · {time(event.commence_time)}</div><h3>{event.away_team} <i>@</i> {event.home_team}</h3></div><span className="state open">SCHEDULE</span></div><div className="matchup-rosters">{rosterRows(away,event.away_team)}{rosterRows(home,event.home_team)}</div><div className="muted roster-note">Roster and historical fantasy-point data only. These are not current prop lines or sportsbook prices.</div></article>;
 })}</div></section>;
}

function QuickDrawPage({quickDraw}){
 const draws=(quickDraw?.latestDraws??[]).slice(0,10);
 return <section className="quickdraw-page">
  <div className="intro"><div className="eyebrow">NEW YORK QUICK DRAW · OFFICIAL RESULTS</div><h1>Recent <em>results.</em></h1><p>The ten most recent winning draws published in the New York State Open Data feed.</p><div className="intro-tags"><span>LAST 10 DRAWS</span><span>OFFICIAL DATA SOURCE</span></div></div>
  <div className="quickdraw-toolbar"><div><div className="eyebrow">LATEST PUBLISHED RESULTS</div><h2>{draws.length} of 10 draws available</h2></div><div className="quickdraw-updated">{quickDraw?.latestDrawDate?"Latest draw · "+new Date(quickDraw.latestDrawDate).toLocaleString():"Waiting for published results"}</div></div>
  {quickDraw?.lastError&&<div className="feed-alert"><b>Source refresh warning</b><span>{quickDraw.lastError}. Previously published results are shown until the next successful refresh.</span></div>}
  {draws.length?<div className="quickdraw-results">{draws.map((draw,index)=><article className="quickdraw-result" key={draw.drawNumber??index}><div className="quickdraw-result-head"><div><span className="quickdraw-index">{String(index+1).padStart(2,"0")}</span><b>Draw #{draw.drawNumber}</b></div><time>{draw.drawDate?new Date(draw.drawDate).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"}):"Date unavailable"}{draw.drawTime?" · "+draw.drawTime:""}</time></div><div className="draw-balls">{(draw.winningNumbers??[]).map((number,i)=><span key={i}>{String(number).padStart(2,"0")}</span>)}</div>{draw.extraMultiplier&&<div className="quickdraw-extra">Extra multiplier: <b>{draw.extraMultiplier}</b></div>}</article>)}</div>:<div className="empty">No recent draw results are available in the published dataset yet. Try reloading the published snapshots or check the official New York Lottery results page.</div>}
  {(quickDraw?.leaders??[]).length>0&&<><section className="section-heading subhead"><div><div className="eyebrow">365-DAY DRAW HISTORY</div><h2>Most frequent numbers</h2></div><span className="count">{Number(quickDraw.totalDraws??0).toLocaleString()} draws analyzed</span></section><div className="metrics">{quickDraw.leaders.map(item=><Metric key={item.number} label={"NUMBER "+item.number} value={Number(item.frequencyPercent).toFixed(2)+"%"} detail={Number(item.draws).toLocaleString()+" appearances in sample"}/>)}</div><p className="muted">Historical frequency is descriptive only; past draws do not predict future winning numbers.</p></>}
  <footer><span>Data source: NY Open Data · refreshed by the free research workflow</span><span>Published snapshot calculated: {quickDraw?.updatedAt?new Date(quickDraw.updatedAt).toLocaleString():"—"}</span><a href="https://nylottery.ny.gov/draw-game/?game=quickdraw" target="_blank" rel="noreferrer">Official New York Lottery results</a></footer>
 </section>;
}

function Forecast({leg,index,live=false}){
 const p=leg.aiProjection??{};
 return <div className="forecast-row">
  <div className="forecast-index">{String(index+1).padStart(2,"0")}</div>
  <div className="forecast-main">
   <b>{leg.player}</b>
   <div className="forecast-number">{Number.isFinite(Number(leg.projectedStat))?Number(leg.projectedStat).toFixed(1):"—"} <span>{leg.marketLabel??label(leg.market)}</span></div>
   <small>Last 5: {p.last5??"—"} · Last 10: {p.last10??"—"} · Last 20: {p.last20??"—"} · Sample: {p.sampleSize??"—"} games · {p.confidence??"unrated"} confidence</small>
   {live&&<div className="live-progress">
    {leg.liveStatValue!==null&&leg.liveStatValue!==undefined&&Number.isFinite(Number(leg.liveStatValue))?(()=>{
     const current=Number(leg.liveStatValue),line=Number(leg.point),target=Number.isFinite(line)&&line>0?line:null;
     const progress=target===null?0:Math.max(0,Math.min(100,current/target*100));
     return <><div className="live-progress-label"><span>LIVE {label(leg.market)}</span><b>{current} <i>/ {target===null?"—":target}</i></b></div>
      <div className="live-progress-track" role="progressbar" aria-label={label(leg.market)+" progress toward line"} aria-valuemin="0" aria-valuemax={target??100} aria-valuenow={current}><span style={{width:progress+"%"}}/></div>
      <div className="live-progress-foot"><span>{target===null?"Current stat":Math.round(current/target*100)+"% of line"}</span><span>{p.liveAdjusted&&Number.isFinite(Number(leg.projectedStat))?"Projected finish "+Number(leg.projectedStat).toFixed(1):"Line "+(target??"unavailable")}</span></div></>;
    })():<small className="live-stat">Live stat not yet available from the official box score</small>}
   </div>}
  </div>
  <div className="forecast-side">
   <strong>{pct(leg.probability)}</strong>
   <small>Model probability</small>
   <span>{leg.bookTitle??"Market"} · {odds(leg.price)}</span>
  </div>
 </div>;
}
function decimalOdds(price){return Number(price)>0?1+Number(price)/100:1+100/Math.abs(Number(price));}
function parlaySummary(legs,stake=5){
 const dec=legs.reduce((v,l)=>v*decimalOdds(l.price),1);
 const probability=legs.reduce((v,l)=>v*(Number(l.probability)||0),1);
 return {potentialPayout:stake*dec,estimatedHitProbability:probability,americanOdds:dec>=2?Math.round((dec-1)*100):-Math.round(100/(dec-1))};
}
function MarketConsensusParlay({propsData,sportKey,legCount,stakeAmount}){
 const source=propsData?.sports?.[sportKey];
 const currentTime=Date.now();
 const feedAge=currentTime-Date.parse(propsData?.generatedAt??"");
 const inWindow=p=>{const t=Date.parse(p.commenceTime??"");return t>currentTime&&t<=currentTime+48*60*60*1000;};
 const fresh=source?.status==="fresh"&&Number.isFinite(feedAge)&&feedAge>=0&&feedAge<=15*60*1000;
 const props=fresh?(source.props??[]):[];
 const allPool=props.filter(p=>inWindow(p)&&Number(p.maxAgeSeconds)<=900);
 const marketPool=allPool.filter(p=>Number(p.bookCount)>=2).map(p=>({...p,displaySide:p.side,displayProbability:p.probability,displayPrice:p.price,displayBookmaker:p.bookmaker,displayProjection:null}));
 const modelPool=allPool.filter(p=>p.model&&Number(p.model.probability)>=.52&&Number.isFinite(Number(p.model.price))&&Math.abs(Number(p.model.price))<=500&&p.model.bookmaker).map(p=>({...p,displaySide:p.model.side,displayProbability:Number(p.model.probability),displayPrice:Number(p.model.price),displayBookmaker:p.model.bookmaker,displayProjection:Number(p.model.projectedStat)}));
 const uniqueCount=pool=>new Set(pool.map(p=>String(p.player).toLowerCase().replace(/[^a-z0-9]/g,""))).size;
 const usingModel=uniqueCount(modelPool)>=legCount;
 const pool=usingModel?modelPool:marketPool;
 const choose=items=>{
  const chosen=[],players=new Set();
  for(const p of [...items].sort((a,b)=>b.displayProbability-a.displayProbability)){
   const k=String(p.player).toLowerCase().replace(/[^a-z0-9]/g,"");
   if(!k||players.has(k))continue;
   chosen.push(p);players.add(k);
   if(chosen.length===legCount)break;
  }
  return chosen;
 };
 const chosen=choose(pool);
 if(chosen.length!==legCount&&source?.status==="fresh"&&feedAge>15*60*1000){
  const historical=(source.props??[]).filter(p=>inWindow(p)&&Number(p.maxAgeSeconds)<=900);
  const historicalMarket=historical.filter(p=>Number(p.bookCount)>=2).map(p=>({...p,displaySide:p.side,displayProbability:p.probability,displayProjection:null}));
  const historicalModel=historical.filter(p=>p.model&&Number(p.model.probability)>=.52).map(p=>({...p,displaySide:p.model.side,displayProbability:Number(p.model.probability),displayProjection:Number(p.model.projectedStat)}));
  const expiredUsingModel=uniqueCount(historicalModel)>=legCount;
  const expiredChosen=choose(expiredUsingModel?historicalModel:historicalMarket);
  if(expiredChosen.length===legCount)return <section className="featured-parlay featured-unavailable"><div className="featured-top"><div><div className="eyebrow">EXPIRED SNAPSHOT · {sportKey==="football_nfl"?"NFL":"NBA"}</div><h2>Last {legCount}-leg {expiredUsingModel?"ESPN model":"market"} shortlist</h2><p>Snapshot from {time(propsData.generatedAt)} · historical reference only · sportsbook prices hidden</p></div><div className="featured-stake"><small>STATUS</small><strong>Not live</strong></div></div><div className="featured-legs">{expiredChosen.map((p,i)=><div className="featured-leg" key={p.id}><span className="featured-number">{String(i+1).padStart(2,"0")}</span><div><b>{p.player}</b><small>{label(p.market)} {p.displaySide} vs snapshot line {p.point} · {p.bookCount} {p.bookCount===1?"book":"books"}{p.displayProjection!==null?" · projected "+p.displayProjection+" · L5 "+(p.model.hit5?.total?p.model.hit5.hits+"/"+p.model.hit5.total:"n/a")+" · L10 "+(p.model.hit10?.total?p.model.hit10.hits+"/"+p.model.hit10.total:"n/a")+" · L20 "+(p.model.hit20?.total?p.model.hit20.hits+"/"+p.model.hit20.total:"n/a")+" · n="+p.model.sampleSize:""}</small></div><div className="featured-leg-odds"><b>{pct(p.displayProbability)}</b><small>Historical estimate</small></div></div>)}</div><p className="featured-disclaimer">These are archived projections against the line captured at the timestamp above. Lines and prices may have changed; do not use this as a current bet slip. Verify the live line and odds at the sportsbook. Fresh prices are scheduled at 7 AM, noon and 5 PM Eastern.</p></section>;
 }
 if(chosen.length!==legCount)return <section className="featured-parlay featured-unavailable"><div className="eyebrow">SPORTSBOOK MARKET CONSENSUS</div><h2>Market-based {sportKey==="football_nfl"?"NFL":"NBA"} picks</h2><p>{source?.status==="incomplete"?"The provider marked this feed incomplete; picks are withheld.":feedAge>15*60*1000?"The latest snapshot from "+time(propsData?.generatedAt)+" has expired. Quotes are not presented as current until a fresh refresh completes.":"Waiting for "+legCount+" distinct players with fresh priced quotes. Distinct players available: "+uniqueCount(pool)+" across "+pool.length+" qualifying props."}</p></section>;
 const summary=parlaySummary(chosen.map(p=>({price:p.displayPrice,probability:p.displayProbability})),stakeAmount);
 return <section className="featured-parlay"><div className="featured-top"><div><div className="eyebrow">{usingModel?"ESPN RECENT-GAME MODEL":"FRESH SPORTSBOOK MARKET CONSENSUS"} · {sportKey==="football_nfl"?"NFL":"NBA"}</div><h2>Top {legCount}-leg {usingModel?"model":"market"} parlay</h2><p>{usingModel?"Weighted recent-game projection · "+chosen.length+" unique players":"Average no-vig market probability · "+chosen.length+" unique players"} · {money(stakeAmount)} paper stake</p></div><div className="featured-stake"><small>DATA AS OF</small><strong>{time(propsData.generatedAt)}</strong></div></div><div className="featured-metrics"><div><span>Estimated return</span><b>{money(summary.potentialPayout)}</b></div><div><span>Potential profit</span><b>{money(summary.potentialPayout-stakeAmount)}</b></div><div><span>{usingModel?"Model estimate":"Combined market estimate"}</span><b>{pct(summary.estimatedHitProbability)}</b></div><div><span>Market odds</span><b>{odds(summary.americanOdds)}</b></div></div><div className="featured-legs">{chosen.map((p,i)=><div className="featured-leg" key={p.id}><span className="featured-number">{String(i+1).padStart(2,"0")}</span><div><b>{p.player}</b><small>{label(p.market)} {p.displaySide} {p.point} · {p.bookCount} {p.bookCount===1?"book":"books"} · {p.displayBookmaker}{p.model?" · projected "+p.displayProjection+" · L5 "+(p.model.hit5?.total?p.model.hit5.hits+"/"+p.model.hit5.total:"n/a")+" · L10 "+(p.model.hit10?.total?p.model.hit10.hits+"/"+p.model.hit10.total:"n/a")+" · L20 "+(p.model.hit20?.total?p.model.hit20.hits+"/"+p.model.hit20.total:"n/a")+" · n="+p.model.sampleSize:""}</small></div><div className="featured-leg-odds"><b>{pct(p.displayProbability)}</b><small>{odds(p.displayPrice)}</small></div></div>)}</div><p className="featured-disclaimer">{usingModel?"ESPN recent-game estimates are based on weighted player game logs and are not calibrated hit rates or positive-EV claims. Some selections may have only one sportsbook quote; the source count is shown for each leg. Recent performance may not capture injuries, role changes or matchup effects. ":"Market-implied consensus only—not an independent player projection, positive-EV signal, or calibrated hit-rate forecast. " }The combined probability assumes independence and can materially overstate or understate a correlated parlay.</p></section>;
}
function FeaturedParlay({legs,title,subtitle,tag,legCount=10,stakeAmount=10}) {
 if(legs.length!==legCount)return <section className="featured-parlay featured-unavailable">
  <div className="eyebrow">{tag}</div><h2>{title}</h2>
  <p>Not enough qualifying picks today. This parlay requires {legCount} unique-player forecasts with positive estimated value and valid odds. The app will not invent or duplicate legs.</p>
 </section>;
 const summary=parlaySummary(legs,stakeAmount);
 return <section className="featured-parlay">
  <div className="featured-top">
   <div><div className="eyebrow">{tag}</div><h2>{title}</h2><p>{subtitle} · exactly {legCount} legs · {money(stakeAmount)} paper stake</p></div>
   <div className="featured-stake"><small>BET AMOUNT</small><strong>{money(stakeAmount)}</strong></div>
  </div>
  <div className="featured-metrics">
   <div><span>Estimated return</span><b>{money(summary.potentialPayout)}</b></div>
   <div><span>Potential profit</span><b>{money(summary.potentialPayout-stakeAmount)}</b></div>
   <div><span>Combined hit estimate</span><b>{pct(summary.estimatedHitProbability)}</b></div>
   <div><span>Model odds</span><b>{odds(summary.americanOdds)}</b></div>
  </div>
  <div className="featured-legs">{legs.map((leg,i)=><div className="featured-leg" key={leg.id??(leg.player+"-"+leg.market+"-"+i)}>
   <span className="featured-number">{String(i+1).padStart(2,"0")}</span>
   <div><b>{leg.player}</b><small>{leg.sportLabel} · {leg.awayTeam} @ {leg.homeTeam} · {label(leg.market)} {leg.side} {leg.point}</small></div>
   <div className="featured-leg-odds"><b>{pct(leg.probability)}</b><small>{odds(leg.price)}</small></div>
  </div>)}</div>
  <p className="featured-disclaimer">Ranked by model probability, then estimated value. Combined hit probability assumes independent legs; actual outcomes, market prices and correlation can differ. Research estimate only—not a guaranteed result.</p>
 </section>;
}
function GameCard({bet,live=false,legCount=10,stakeAmount=5,selectedLegs=null}){
 const pool=live?(bet.latestLiveUpdate?.availableLegs??bet.availableLegs??bet.legs??[]):(bet.availableLegs??bet.legs??[]);
 const legs=(selectedLegs??pool.slice(0,legCount)).slice(0,legCount);
 const displayOdds=legs.length?parlaySummary(legs,stakeAmount):(bet.odds??{});
 return <article className={"game-card"+(live?" is-live":"")}>
  <div className="game-head">
   <div><div className="kicker">{live?"LIVE MODEL SNAPSHOT":"PREGAME MODEL"} · {time(bet.commenceTime)}</div><h3>{bet.awayTeam} <i>@</i> {bet.homeTeam}</h3></div>
   <span className={"state "+bet.status}>{bet.status==="open"?"OPEN":bet.status==="settled"?(bet.result??"SETTLED").toUpperCase():"NO PICK"}</span>
  </div>
  {bet.status==="no_bet"?<p className="muted">{bet.reason}</p>:<>
   <div className="game-stats">
    <div><span>Builder stake</span><b>{money(stakeAmount)}</b></div>
    <div><span>Estimated return</span><b>{money(displayOdds.potentialPayout)}</b></div>
    <div><span>Parlay probability</span><b>{pct(displayOdds.estimatedHitProbability)}</b></div>
    <div><span>Model odds</span><b>{odds(displayOdds.americanOdds)}</b></div>
   </div>
   {live&&bet.gameContext&&<div className="score-strip"><strong>{bet.gameContext.awayScore??"—"} – {bet.gameContext.homeScore??"—"}</strong><span>{bet.gameContext.period??"In progress"} {bet.gameContext.clock??""}</span><small>Live feed {time(bet.gameContext.updatedAt)}</small></div>}
   <div className="forecast-list">{legs.map((leg,i)=><Forecast key={leg.id??i} leg={leg} index={i} live={live}/>)}</div>
   {live&&bet.latestLiveUpdate?.at&&<div className="latest-block"><div className="kicker">LATEST LIVE UPDATE · {time(bet.latestLiveUpdate.at)}</div><small>Forecasts above use the latest available live player data.</small></div>}
   {bet.status==="settled"&&<div className="settlement">Final result: <b>{bet.result?.toUpperCase()}</b> · Return {money(bet.payout)} · Net {money(bet.net)}</div>}
   <div className="card-foot"><span>{legs.length} player forecasts</span><span>EV {pct(legs.reduce((s,l)=>s+(l.expectedValue??0),0)/Math.max(1,legs.length))} avg. per leg</span></div>
  </>}
 </article>;
}
export default function App(){
 const [ledger,setLedger]=useState(null),[quickDraw,setQuickDraw]=useState(null),[dfsSnapshot,setDfsSnapshot]=useState(null),[propsFeed,setPropsFeed]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[sport,setSport]=useState("NFL"),[stakeAmount,setStakeAmount]=useState(5),[lastRefresh,setLastRefresh]=useState(null),[refreshMessage,setRefreshMessage]=useState(""),[page,setPage]=useState("dashboard"),[legCount,setLegCount]=useState(10);
 const load=async(show=true)=>{if(show)setLoading(true);const stamp=Date.now();const readFeed=async(path)=>{try{const response=await fetch("./data/"+path+"?ts="+stamp,{cache:"no-store"});if(!response.ok)throw new Error("HTTP "+response.status);return await response.json();}catch(error){return {__feedError:error.message};}};try{const [d,q,dfs,props]=await Promise.all([readFeed("ledger.json"),readFeed("quickdraw.json"),readFeed("dfs-projections.json"),readFeed("player-props.json")]);if(d.__feedError)throw new Error("Sports ledger unavailable ("+d.__feedError+").");setLedger(d);if(!q.__feedError)setQuickDraw(q);if(!dfs.__feedError)setDfsSnapshot(dfs);if(!props.__feedError)setPropsFeed(props);setError("");setLastRefresh(new Date().toISOString());const describe=(name,value,date)=>name+": "+(value?.__feedError?"unavailable ("+value.__feedError+")":date?new Date(date).toLocaleString():"loaded; timestamp missing");const latestRun=d.runs?.at(-1);const engineErrors=[...(latestRun?.errors??[]),...Object.values(latestRun?.sports??{}).map(s=>s.error).filter(Boolean)];const engineStatus=engineErrors.length?" Last engine cycle warnings: "+engineErrors.join("; "):" Last engine cycle reported no errors.";const quickStatus=q.lastError?" Quick Draw source warning: "+q.lastError:"";const usage=d.providerUsage;const quotaStatus=usage?" PropLine app usage today: "+usage.used+"/"+usage.dailyLimit+" local requests; provider reports "+(usage.providerUsedReported??"not reported")+"/"+(usage.providerLimitReported??"not reported")+" total, "+(usage.remainingReported??"unknown")+" remaining; last run "+(usage.lastRunRequests??"—")+"/"+(usage.perRunLimit??"—")+".": " PropLine request usage will appear after the next scheduled research cycle.";const staleCount=Array.isArray(d.staleBets)?d.staleBets.length:(d.bets??[]).filter(b=>b.status==="stale").length+(d.liveBets??[]).filter(b=>b.status==="stale").length;const staleStatus=staleCount?" "+staleCount+" historical slips are archived as stale and excluded from current picks.":"";setRefreshMessage("Published snapshots reloaded — "+describe("Sports ledger",d,d.updatedAt)+" · "+describe("DFS research",dfs,dfs.research?.espnFetchedAt??dfs.research?.fetchedAt??dfs.generatedAt)+" · "+describe("Quick Draw check",q,q.checkedAt??q.updatedAt)+"."+engineStatus+quickStatus+quotaStatus+staleStatus+" ParlayAPI market feed refreshes at 7 AM and noon Eastern; Quick Draw refreshes hourly.");}catch(e){setError(e.message);setRefreshMessage("Refresh failed: "+e.message);}finally{setLoading(false);}};
 const loadQuick=async()=>{try{const r=await fetch("./data/quickdraw.json?ts="+Date.now(),{cache:"no-store"});if(r.ok)setQuickDraw(await r.json());}catch{}};
 useEffect(()=>{load();const a=setInterval(()=>load(false),60000),b=setInterval(loadQuick,3600000);return()=>{clearInterval(a);clearInterval(b);};},[]);
 const all=[...(ledger?.bets??[]),...(ledger?.liveBets??[])].filter(b=>["open","settled","no_bet"].includes(b.status));
 const settled=all.filter(b=>b.status==="settled"),open=all.filter(b=>b.status==="open");
 const wins=settled.filter(b=>b.result==="won").length,losses=settled.filter(b=>b.result==="lost").length;
 const profit=settled.reduce((s,b)=>s+(b.net??0),0),payout=settled.reduce((s,b)=>s+(b.payout??0),0);
 const wagered=settled.reduce((s,b)=>s+(b.stake??5),0)+open.reduce((s,b)=>s+(b.stake??5),0);
 const decided=settled.flatMap(b=>b.legResults??[]).filter(x=>["won","lost"].includes(x.result));
 const accuracy=decided.length?decided.filter(x=>x.result==="won").length/decided.length:null;
 const sportKey=sport==="NFL"?"football_nfl":"basketball_nba";
 const pregame=useMemo(()=>[...(ledger?.bets??[])].filter(b=>b.sportKey===sportKey&&["open","settled","no_bet"].includes(b.status)).sort((a,b)=>new Date(a.commenceTime)-new Date(b.commenceTime)),[ledger,sportKey]);
 const live=useMemo(()=>[...(ledger?.liveBets??[])].filter(b=>b.sportKey===sportKey&&["open","settled","no_bet"].includes(b.status)).sort((a,b)=>new Date(b.liveSnapshotAt??b.createdAt)-new Date(a.liveSnapshotAt??a.createdAt)),[ledger,sportKey]);
 const selectQualifiedLegs=b=>{const pool=b.latestLiveUpdate?.availableLegs??b.availableLegs??b.legs??[];const eligible=pool.filter(l=>Number.isFinite(Number(l.probability))&&Number.isFinite(Number(l.price))&&Number(l.price)!==0).sort((a,b)=>Number(b.probability)-Number(a.probability)||Number(b.expectedValue??-Infinity)-Number(a.expectedValue??-Infinity));return eligible.length>=legCount?eligible.slice(0,legCount):[];};
 const qualifies=b=>b.status==="no_bet"||(b.status==="open"||b.status==="settled")&&selectQualifiedLegs(b).length>0;
 const shownPregame=pregame.filter(qualifies),shownLive=live.filter(qualifies);
 const liveOpen=live.filter(b=>b.status==="open").length;
 const model=ledger?.model?.version??"Awaiting model run";
 const lastRun=ledger?.runs?.at(-1);
 const sportsFeedWarnings=Object.entries(lastRun?.sports??{}).filter(([,v])=>v.error).map(([k,v])=>`${k.replace("_"," ").toUpperCase()}: ${v.error}`);
 const featuredPool=(ledger?.bets??[]).filter(b=>b.status==="open"&&b.commenceTime&&Date.parse(b.commenceTime)>Date.now()&&Date.parse(b.commenceTime)<=Date.now()+48*60*60*1000).flatMap(b=>(b.availableLegs??b.legs??[]).map(leg=>({...leg,awayTeam:b.awayTeam,homeTeam:b.homeTeam,commenceTime:b.commenceTime,sportKey:b.sportKey,sportLabel:b.sportKey==="football_nfl"?"NFL":"NBA"}))).filter(l=>Number(l.expectedValue)>0&&Number.isFinite(Number(l.price))&&Number(l.price)!==0);
 const rankFeatured=(pool,count=10)=>{const chosen=[],players=new Set();for(const l of [...pool].sort((x,y)=>Number(y.probability)-Number(x.probability)||Number(y.expectedValue)-Number(x.expectedValue))){const key=String(l.player??"").toLowerCase().replace(/[^a-z0-9]/g,"");if(!key||players.has(key))continue;chosen.push(l);players.add(key);if(chosen.length===count)break;}if(chosen.length!==count)return [];return chosen;};
 const featuredNba=rankFeatured(featuredPool.filter(l=>l.sportKey==="basketball_nba"),legCount);
 const featuredNfl=rankFeatured(featuredPool.filter(l=>l.sportKey==="football_nfl"),legCount);
 const researchSport=dfsSnapshot?.research?.sports?.[sportKey]??{};
 const scheduleEvents=researchSport.events??[];
 const scheduleRosters=researchSport.rosters??[];
 const playerProjections=dfsSnapshot?.sports?.[sportKey]??[];
 return <main className="app-shell">
  <header className="header">
   <a className="wordmark" href="./"><span className="logo-mark">P</span><span>PARLAY<span>CHECK</span><small>AI SPORTS RESEARCH LAB</small></span></a>
   <div className="header-right"><span className="live-indicator"></span><b>PAPER TRADING ONLY</b><span className="header-divider">·</span><span>NFL + NBA · SEPARATE BUILDERS</span></div>
  </header>
  <nav className="main-nav" aria-label="Main pages"><button className={page==="dashboard"?"active":""} onClick={()=>setPage("dashboard")}>Parlay Builder</button><button className={page==="quickdraw"?"active":""} onClick={()=>setPage("quickdraw")}>QuickDraw</button><button className={page==="showdown"?"active":""} onClick={()=>setPage("showdown")}>DraftKings Showdown</button></nav>
  {page==="dashboard"?<>
  <section className="builder-hero">
   <div className="hero-glow"/>
   <div className="hero-topline"><span className="hero-dot"/> SPORT-SPECIFIC INTELLIGENCE <span className="hero-live">DATA-DRIVEN BUILDER</span></div>
   <div className="hero-matchup hero-matchup-clean"><div className="hero-title"><span>BUILD YOUR EDGE</span><h1>Parlay <em>Builder</em></h1><p>Build smarter combinations with player research, market data and model confidence.</p><div className="hero-tags"><span>LIVE + UPCOMING</span><span>FREE DATA</span><span>PAPER TRACKING</span></div></div></div>
  </section>
  <section className="featured-controls">
   <div><div className="eyebrow">DAILY TOP PARLAYS · {sport}</div><h2>{sport} featured parlay</h2><p>This builder only selects {sport} players. NFL and NBA picks are kept completely separate.</p></div>
  </section>
  <div className="featured-stack">
   {sport==="NBA"
    ?(featuredNba.length===legCount?<FeaturedParlay legs={featuredNba} legCount={legCount} stakeAmount={stakeAmount} title="Today’s top NBA Parlay" subtitle="NBA only" tag={`NBA · TOP ${legCount}-LEG DAILY PICK`}/>:<MarketConsensusParlay propsData={propsFeed} sportKey="basketball_nba" legCount={legCount} stakeAmount={stakeAmount}/>)
    :(featuredNfl.length===legCount?<FeaturedParlay legs={featuredNfl} legCount={legCount} stakeAmount={stakeAmount} title="Today’s top NFL Parlay" subtitle="NFL only" tag={`NFL · TOP ${legCount}-LEG DAILY PICK`}/>:<MarketConsensusParlay propsData={propsFeed} sportKey="football_nfl" legCount={legCount} stakeAmount={stakeAmount}/>)}
  </div>
  <section className="metrics">
   <Metric label="PAPER BANKROLL" value={money((ledger?.bankrollStart??100)+profit)} detail={"Starting balance "+money(ledger?.bankrollStart??100)}/>
   <Metric label="TOTAL WAGERED" value={money(wagered)} detail={open.length+" open · "+settled.length+" settled"}/>
   <Metric label="PARLAY RECORD" value={wins+"–"+losses} detail={settled.length?pct(wins/settled.length)+" win rate":"No settled results yet"}/>
   <Metric label="NET PROFIT" value={(profit>=0?"+":"")+money(profit)} detail={settled.length?"ROI "+pct(profit/(wagered||1)):"ROI unavailable"}/>
  </section>
  <section className="section-heading"><div><div className="eyebrow">PICK BOARD</div><h2>Player stat predictions</h2></div><div className="refresh-actions"><a className="refresh" href="https://github.com/jonahcorona585/parlay-check/actions/workflows/autonomous-cycle.yml" target="_blank" rel="noreferrer">↻ Open research workflow</a><button className="refresh" onClick={()=>load()} disabled={loading}>{loading?"Reloading snapshots…":"Reload published snapshots"}</button></div></section>
  {refreshMessage&&<p className="refresh-status" role="status">{refreshMessage}</p>}
  {sportsFeedWarnings.length>0&&<div className="feed-alert"><b>Sportsbook feed is paused</b><span>{sportsFeedWarnings.join(" · ")} Current odds cannot be verified, so the builder is withholding new parlays instead of showing stale prices.</span></div>}
  <nav className="sport-tabs" aria-label="Sports"><button className={sport==="NFL"?"selected":""} onClick={()=>setSport("NFL")}>NFL <span>PARLAYS</span></button><button className={sport==="NBA"?"selected":""} onClick={()=>setSport("NBA")}>NBA <span>PARLAYS</span></button></nav>
  <GamesAndPlayers events={scheduleEvents} rosters={scheduleRosters} players={playerProjections} sportLabel={sport}/>
  <section className="parlay-settings"><div><div className="eyebrow">ADJUSTABLE PARLAY FORMAT</div><h2>{legCount}-leg parlays</h2><p>Choose between 5 and 20 unique-player picks. Games with fewer than your selected number of verified picks are held back.</p></div><label>Leg count <strong>{legCount}</strong><select value={legCount} onChange={e=>setLegCount(Number(e.target.value))}><option value="5">5 legs</option><option value="10">10 legs</option><option value="15">15 legs</option><option value="20">20 legs</option></select></label><label>Bet amount <strong>{money(stakeAmount)}</strong><input type="number" min="1" max="1000" step="1" value={stakeAmount} onChange={e=>setStakeAmount(Math.min(1000,Math.max(1,Number(e.target.value)||1)))}/></label></section>
  {loading&&<div className="empty">Loading the latest player research…</div>}
  {!loading&&error&&<div className="empty error"><b>Research feed unavailable</b><p>{error}. The site will display picks after the autonomous GitHub research workflow publishes its ledger.</p></div>}
  {!loading&&!error&&<><div className="section-heading subhead"><div><div className="eyebrow">LIVE RESEARCH · FIRST</div><h2>In-game forecasts</h2></div><span className="count">{liveOpen} open live cards</span></div>
   {shownLive.length?<div className="cards">{shownLive.map(b=><GameCard key={b.id} bet={b} live legCount={legCount} stakeAmount={stakeAmount} selectedLegs={selectQualifiedLegs(b)}/>)}</div>:<div className="empty"><b>No complete {legCount}-pick live {sport} parlays.</b><p>Live forecasts require a live score, current player stats, fresh in-play prices and enough recent player history. The system does not recycle pregame prices.</p></div>}
   <div className="section-heading subhead"><div><div className="eyebrow">UPCOMING GAMES</div><h2>{sport} pregame predictions</h2></div><span className="count">{shownPregame.length} shown / {pregame.length} total</span></div>
   {shownPregame.length?<div className="cards">{shownPregame.map(b=><GameCard key={b.id} bet={b} legCount={legCount} stakeAmount={stakeAmount} selectedLegs={selectQualifiedLegs(b)}/>)}</div>:<div className="empty"><b>No complete {legCount}-pick upcoming {sport} parlays right now.</b><p>The model waits until a game has ten verified picks with valid prices. It will not pad a parlay with duplicates or unverified selections.</p></div>}
  </>}
  <section className="section-heading subhead"><div><div className="eyebrow">MODEL PERFORMANCE</div><h2>Accuracy & research health</h2></div></section>
  <section className="metrics performance">
   <Metric label="PLAYER-LEG ACCURACY" value={accuracy===null?"—":pct(accuracy)} detail={decided.length+" graded player forecasts"}/>
   <Metric label="SETTLED PAYOUTS" value={money(payout)} detail="Returns from settled paper bets"/>
   <Metric label="NO-PICK GAMES" value={String(all.filter(b=>b.status==="no_bet").length)} detail="Insufficient verified data or price"/>
   <Metric label="MODEL VERSION" value={model} detail="Recent box-score forecast"/>
  </section>

  <footer><span>Last checked: {lastRefresh?new Date(lastRefresh).toLocaleTimeString():"—"}</span><span>Sports ledger updated: {ledger?.updatedAt?time(ledger.updatedAt):"—"}</span><span>DFS research source updated: {(dfsSnapshot?.research?.espnFetchedAt??dfsSnapshot?.research?.fetchedAt)?time(dfsSnapshot.research.espnFetchedAt??dfsSnapshot.research.fetchedAt):"—"}</span><span>Last engine run: {lastRun?.at?time(lastRun.at):"—"}</span><span>Automated paper research · No real-money wagers</span></footer>
  </>:page==="quickdraw"?<QuickDrawPage quickDraw={quickDraw}/>:<ShowdownOptimizer/>}
 </main>;
}
