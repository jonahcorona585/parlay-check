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
 const leaders=(quickDraw?.leaders??[]).slice(0,5);
 const start=quickDraw?.windowStart?new Date(quickDraw.windowStart):null;
 const end=quickDraw?.latestDrawDate?new Date(quickDraw.latestDrawDate):null;
 return <section className="quickdraw-page">
  <div className="intro"><div className="eyebrow">NEW YORK QUICK DRAW · HISTORICAL ANALYSIS</div><h1>Top <em>five.</em></h1><p>The five most frequently drawn numbers across every Quick Draw result in the trailing 30-day window.</p><div className="intro-tags"><span>LAST 30 DAYS</span><span>TOP 5 NUMBERS ONLY</span><span>OFFICIAL NY DATA</span></div></div>
  {quickDraw?.lastError&&<div className="feed-alert"><b>Source refresh warning</b><span>{quickDraw.lastError}. The last verified 30-day analysis is shown until the next successful refresh.</span></div>}
  {quickDraw?.windowDays===30&&leaders.length===5?<><div className="quickdraw-toolbar"><div><div className="eyebrow">30-DAY FREQUENCY LEADERS</div><h2>{Number(quickDraw.totalDraws??0).toLocaleString()} draws analyzed</h2></div><div className="quickdraw-updated">{start&&end?start.toLocaleDateString()+" – "+end.toLocaleDateString():"Trailing 30-day sample"}</div></div><div className="quickdraw-results">{leaders.map((item,index)=><article className="quickdraw-result" key={item.number}><div className="quickdraw-result-head"><div><span className="quickdraw-index">{String(index+1).padStart(2,"0")}</span><b>Number {String(item.number).padStart(2,"0")}</b></div><time>{Number(item.draws).toLocaleString()} appearances</time></div><div className="draw-balls"><span>{String(item.number).padStart(2,"0")}</span></div><div className="quickdraw-extra">Appeared in <b>{Number(item.frequencyPercent).toFixed(2)}%</b> of analyzed draws</div></article>)}</div><p className="muted">Ranked by number of distinct draws containing each number. A number appearing more often in this sample is not more likely to appear in the next random draw.</p></>:<div className="empty">The 30-day Quick Draw history is being calculated. The top five will appear after a complete history refresh.</div>}
  <footer><span>Data source: NY Open Data · complete trailing 30-day draw history</span><span>Analysis refreshed: {quickDraw?.updatedAt?new Date(quickDraw.updatedAt).toLocaleString():"—"}</span><a href="https://nylottery.ny.gov/draw-game/?game=quickdraw" target="_blank" rel="noreferrer">Official New York Lottery results</a></footer>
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
 
 const inWindow=p=>{const t=Date.parse(p.commenceTime??"");return t>currentTime&&t<=currentTime+7*24*60*60*1000;};
 const historyModelReady=propsData?.modelProvider==="ESPN public athlete gamelog"&&source?.status==="history-estimated"&&source?.estimatedLines===true;
 const allProps=(historyModelReady?source?.props??[]:[]).filter(inWindow);
 const modelPool=allProps.filter(p=>p.model&&Number(p.model.probability)>=.52&&Number.isFinite(Number(p.model.price))&&Math.abs(Number(p.model.price))<=1000).map(p=>({...p,displaySide:p.model.side,displayProbability:Number(p.model.probability),displayPrice:Number(p.model.price),displayBookmaker:p.model.bookmaker,displayProjection:Number(p.model.projectedStat)}));

 const uniqueCount=items=>new Set(items.map(p=>String(p.player).toLowerCase().replace(/\s*\([a-z]{2,3}\)\s*$/i,"").replace(/[^a-z0-9]/g,""))).size;
 const usingModel=true;
 const pool=modelPool;
 const choose=items=>{
  const chosen=[],players=new Set();
  for(const p of [...items].sort((a,b)=>b.displayProbability-a.displayProbability)){
   const k=String(p.player).toLowerCase().replace(/\s*\([a-z]{2,3}\)\s*$/i,"").replace(/[^a-z0-9]/g,"");
   if(!k||players.has(k))continue;
   chosen.push(p);players.add(k);
   if(chosen.length===legCount)break;
  }
  return chosen;
 };
 const chosen=choose(pool);
 if(chosen.length!==legCount)return <section className="featured-parlay featured-unavailable"><div className="eyebrow">ESPN PLAYER-HISTORY MODEL · {sportKey==="football_nfl"?"NFL":"NBA"}</div><h2>Building {legCount}-leg player parlay</h2><p>{uniqueCount(modelPool)} distinct players currently have a qualifying history-based projection for upcoming games. The app builds estimated prop lines and fair prices directly from recent player game logs. No live sportsbook feed is required. This slate currently has only {uniqueCount(modelPool)} distinct qualifying history-based players. Ten unique players are required; the next ESPN history refresh will update this pool.</p></section>;
 const summary=parlaySummary(chosen.map(p=>({price:p.displayPrice,probability:p.displayProbability})),stakeAmount);
 const modelAsOf=propsData?.modelGeneratedAt??chosen.map(p=>p.model?.updatedAt).filter(Boolean).sort().at(-1)??propsData?.generatedAt;
 return <section className="featured-parlay"><div className="featured-top"><div><div className="eyebrow">{usingModel?"ESPN RECENT-GAME MODEL":"FRESH SPORTSBOOK MARKET CONSENSUS"} · {sportKey==="football_nfl"?"NFL":"NBA"}</div><h2>Top {legCount}-leg history-estimated parlay</h2><p>Weighted last-5/10/20 game-log model · estimated prop lines · {chosen.length} unique players · {money(stakeAmount)} paper stake</p></div><div className="featured-stake"><small>MODEL AS OF</small><strong>{time(modelAsOf)}</strong></div></div><div className="featured-metrics"><div><span>Illustrative fair payout</span><b>{money(summary.potentialPayout)}</b></div><div><span>Illustrative fair profit</span><b>{money(summary.potentialPayout-stakeAmount)}</b></div><div><span>Model hit estimate</span><b>{pct(summary.estimatedHitProbability)}</b></div><div><span>Odds basis</span><b>Model fair odds</b></div></div><div className="featured-legs">{chosen.map((p,i)=><div className="featured-leg" key={p.id}><span className="featured-number">{String(i+1).padStart(2,"0")}</span><div><b>{p.player}</b><small>{p.team??""} · {p.awayTeam??""} @ {p.homeTeam??""} · {label(p.market)} {p.displaySide} {p.point} · {p.displayBookmaker??"model fair price"}{p.displayProjection!==null?" · projected "+p.displayProjection+" · L5 "+(p.model.hit5?.total?p.model.hit5.hits+"/"+p.model.hit5.total:"n/a")+" · L10 "+(p.model.hit10?.total?p.model.hit10.hits+"/"+p.model.hit10.total:"n/a")+" · L20 "+(p.model.hit20?.total?p.model.hit20.hits+"/"+p.model.hit20.total:"n/a")+" · n="+p.model.sampleSize:""}</small></div><div className="featured-leg-odds"><b>{pct(p.displayProbability)}</b><small>{odds(p.displayPrice)} · {p.model.priceSource??"model fair odds"}</small></div></div>)}</div><p className="featured-disclaimer">{usingModel?"Player probabilities and prop lines are estimates from recent ESPN game history (weighted L5/L10/L20 with smoothed historical hit rates). The displayed fair odds are model-derived—not live DraftKings prices—and the estimated line is not a posted sportsbook line. Confirm the actual DraftKings line and price before wagering. ":"Market-implied consensus is not an independent player projection or a positive-EV claim. " }Combined parlay probability assumes independence; correlated outcomes can materially change the true probability.</p></section>;
}
function HistoryGameParlays({propsData,sportKey,legCount=10,stakeAmount=5}){
 const source=propsData?.sports?.[sportKey];
 const ready=propsData?.modelProvider==="ESPN public athlete gamelog"&&source?.status==="history-estimated"&&source?.estimatedLines===true;
 const now=Date.now();
 const eligible=(ready?source?.props??[]:[]).filter(p=>{const start=Date.parse(p.commenceTime??"");return Number.isFinite(start)&&start>now&&start<=now+7*24*60*60*1000&&p.model&&Number(p.model.probability)>=.52&&Number.isFinite(Number(p.model.price))&&Math.abs(Number(p.model.price))<=1000;});
 const grouped=new Map();
 for(const p of eligible){const id=String(p.eventId??[p.awayTeam,p.homeTeam,p.commenceTime].join("|"));if(!grouped.has(id))grouped.set(id,{id,awayTeam:p.awayTeam??"Away",homeTeam:p.homeTeam??"Home",commenceTime:p.commenceTime,props:[]});grouped.get(id).props.push(p);}
 const build=items=>{
  const sorted=[...items].sort((a,b)=>Number(b.model.probability)-Number(a.model.probability)||Number(b.model.sampleSize)-Number(a.model.sampleSize));
  const chosen=[],playerCounts=new Map(),usedMarkets=new Set();
  for(let pass=0;pass<2&&chosen.length<legCount;pass++)for(const p of sorted){
   if(chosen.length>=legCount)break;
   const player=String(p.player??"").toLowerCase().replace(/[^a-z0-9]/g,""),market=String(p.market??""),marketKey=player+"|"+market,count=playerCounts.get(player)??0;
   if(!player||count>pass||count>=2||usedMarkets.has(marketKey))continue;
   chosen.push(p);playerCounts.set(player,count+1);usedMarkets.add(marketKey);
  }
  return chosen;
 };
 const games=[...grouped.values()].sort((a,b)=>Date.parse(a.commenceTime)-Date.parse(b.commenceTime));
 if(!ready)return <section className="research-schedule"><div className="empty"><b>{sportKey==="football_nfl"?"NFL":"NBA"} history model is unavailable.</b><p>Game parlays will appear after the ESPN player-history snapshot loads.</p></div></section>;
 if(!games.length)return <section className="research-schedule"><div className="empty"><b>No upcoming {sportKey==="football_nfl"?"NFL":"NBA"} research games were found.</b><p>The model will populate game parlays when the next schedule and player-history snapshot is available.</p></div></section>;
 return <section className="research-schedule history-game-parlays">
  <div className="section-heading subhead"><div><div className="eyebrow">HISTORY-BASED GAME BUILDERS</div><h2>{sportKey==="football_nfl"?"NFL":"NBA"} · 10-leg parlays by game</h2></div><span className="count">{games.length} upcoming games</span></div>
  <div className="cards">{games.map(game=>{
   const chosen=build(game.props),legs=chosen.map(p=>({id:p.id,player:p.player,team:p.team,awayTeam:p.awayTeam,homeTeam:p.homeTeam,market:p.market,marketLabel:label(p.market),point:p.point,projectedStat:p.model.projectedStat,probability:Number(p.model.probability),price:Number(p.model.price),bookTitle:"Model fair odds",aiProjection:{...p.model,confidence:Number(p.model.sampleSize)>=15?"medium":"low"}})),summary=parlaySummary(legs,stakeAmount);
   return <article className="game-card history-game-card" key={game.id}>
    <div className="game-head"><div><div className="kicker">ESPN PLAYER-HISTORY MODEL · {time(game.commenceTime)}</div><h3>{game.awayTeam} <i>@</i> {game.homeTeam}</h3></div><span className="state open">{chosen.length===legCount?"10-LEG PARLAY":"BUILDING"}</span></div>
    {chosen.length===legCount?<><div className="game-stats"><div><span>Paper stake</span><b>{money(stakeAmount)}</b></div><div><span>Illustrative return</span><b>{money(summary.potentialPayout)}</b></div><div><span>Combined hit estimate</span><b>{pct(summary.estimatedHitProbability)}</b></div><div><span>Odds basis</span><b>Model fair odds</b></div></div><div className="forecast-list">{legs.map((leg,index)=><Forecast key={leg.id} leg={leg} index={index}/>)}</div><p className="featured-disclaimer">All ten legs are estimated from ESPN recent-game history. Fair odds are model-derived, not live sportsbook quotes. Combined probability assumes independent outcomes.</p></>:<p className="muted">Only {chosen.length} qualifying prop legs are available for this game; the builder will not fabricate or duplicate picks to reach ten.</p>}
   </article>;
  })}</div>
 </section>;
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
 const [ledger,setLedger]=useState(null),[quickDraw,setQuickDraw]=useState(null),[dfsSnapshot,setDfsSnapshot]=useState(null),[propsFeed,setPropsFeed]=useState(null),[propsFeedError,setPropsFeedError]=useState(""),[error,setError]=useState(""),[loading,setLoading]=useState(true),[sport,setSport]=useState("NFL"),[stakeAmount,setStakeAmount]=useState(5),[lastRefresh,setLastRefresh]=useState(null),[refreshMessage,setRefreshMessage]=useState(""),[page,setPage]=useState("dashboard");
 const legCount=10;
 const load=async(show=true)=>{if(show)setLoading(true);const stamp=Date.now();const readFeed=async(path)=>{try{const response=await fetch("./data/"+path+"?ts="+stamp,{cache:"no-store"});if(!response.ok)throw new Error("HTTP "+response.status);return await response.json();}catch(error){return {__feedError:error.message};}};try{const [d,q,dfs,props]=await Promise.all([readFeed("ledger.json"),readFeed("quickdraw.json"),readFeed("dfs-projections.json"),readFeed("player-props.json")]);if(!props.__feedError){setPropsFeed(props);setPropsFeedError("");}else{setPropsFeedError("History-based player props unavailable ("+props.__feedError+").");}if(d.__feedError)throw new Error("Sports ledger unavailable ("+d.__feedError+").");setLedger(d);if(!q.__feedError)setQuickDraw(q);if(!dfs.__feedError)setDfsSnapshot(dfs);setError("");setLastRefresh(new Date().toISOString());const describe=(name,value,date)=>name+": "+(value?.__feedError?"unavailable ("+value.__feedError+")":date?new Date(date).toLocaleString():"loaded; timestamp missing");const latestRun=d.runs?.at(-1);const engineErrors=[...(latestRun?.errors??[]),...Object.values(latestRun?.sports??{}).map(s=>s.error).filter(Boolean)];const engineStatus=engineErrors.length?" Last engine cycle warnings: "+engineErrors.join("; "):" Last engine cycle reported no errors.";const quickStatus=q.lastError?" Quick Draw source warning: "+q.lastError:"";const usage=d.providerUsage;const quotaStatus=" Player prop lines and fair odds are estimated from recent ESPN game history; the parlay builder does not require sportsbook feeds or claim to show live DraftKings prices.";const staleCount=Array.isArray(d.staleBets)?d.staleBets.length:(d.bets??[]).filter(b=>b.status==="stale").length+(d.liveBets??[]).filter(b=>b.status==="stale").length;const staleStatus=staleCount?" "+staleCount+" historical slips are archived as stale and excluded from current picks.":"";setRefreshMessage("Published snapshots reloaded — "+describe("Sports ledger",d,d.updatedAt)+" · "+describe("DFS research",dfs,dfs.research?.espnFetchedAt??dfs.research?.fetchedAt??dfs.generatedAt)+" · "+describe("Quick Draw check",q,q.checkedAt??q.updatedAt)+"."+engineStatus+quickStatus+quotaStatus+staleStatus+" ESPN player-history projections refresh independently; Quick Draw refreshes hourly. Player prop lines and fair odds are model estimates, not live sportsbook quotes.");}catch(e){setError(e.message);setRefreshMessage("Refresh failed: "+e.message);}finally{setLoading(false);}};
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
    ?<MarketConsensusParlay propsData={propsFeed} sportKey="basketball_nba" legCount={legCount} stakeAmount={stakeAmount}/>
    :<MarketConsensusParlay propsData={propsFeed} sportKey="football_nfl" legCount={legCount} stakeAmount={stakeAmount}/>}
  </div>
  <section className="metrics">
   <Metric label="PAPER BANKROLL" value={money((ledger?.bankrollStart??100)+profit)} detail={"Starting balance "+money(ledger?.bankrollStart??100)}/>
   <Metric label="TOTAL WAGERED" value={money(wagered)} detail={open.length+" open · "+settled.length+" settled"}/>
   <Metric label="PARLAY RECORD" value={wins+"–"+losses} detail={settled.length?pct(wins/settled.length)+" win rate":"No settled results yet"}/>
   <Metric label="NET PROFIT" value={(profit>=0?"+":"")+money(profit)} detail={settled.length?"ROI "+pct(profit/(wagered||1)):"ROI unavailable"}/>
  </section>
  <section className="section-heading"><div><div className="eyebrow">PICK BOARD</div><h2>Player stat predictions</h2></div><div className="refresh-actions"><a className="refresh" href="https://github.com/jonahcorona585/parlay-check/actions/workflows/autonomous-cycle.yml" target="_blank" rel="noreferrer">↻ Open research workflow</a><button className="refresh" onClick={()=>load()} disabled={loading}>{loading?"Reloading snapshots…":"Reload published snapshots"}</button></div></section>
  {refreshMessage&&<p className="refresh-status" role="status">{refreshMessage}</p>}
  {sportsFeedWarnings.length>0&&<div className="feed-alert"><b>Sportsbook feed is paused</b><span>{sportsFeedWarnings.join(" · ")} This affects live sportsbook quotes only. The featured NFL and NBA parlays are generated independently from ESPN recent-game history and model-derived fair odds; no live sportsbook prices are required or displayed.</span></div>}{propsFeedError&&<div className="feed-alert"><b>Player-history model feed unavailable</b><span>{propsFeedError} The app will retry on its next snapshot refresh.</span></div>}
  <nav className="sport-tabs" aria-label="Sports"><button className={sport==="NFL"?"selected":""} onClick={()=>setSport("NFL")}>NFL <span>PARLAYS</span></button><button className={sport==="NBA"?"selected":""} onClick={()=>setSport("NBA")}>NBA <span>PARLAYS</span></button></nav>
  <GamesAndPlayers events={scheduleEvents} rosters={scheduleRosters} players={playerProjections} sportLabel={sport}/>
  <HistoryGameParlays propsData={propsFeed} sportKey={sportKey} legCount={legCount} stakeAmount={stakeAmount}/>
  {loading&&<div className="empty">Loading the latest player research…</div>}
  {!loading&&error&&<div className="empty error"><b>Research feed unavailable</b><p>{error}. The site will display picks after the autonomous GitHub research workflow publishes its ledger.</p></div>}
  {!loading&&!error&&<><div className="section-heading subhead"><div><div className="eyebrow">LIVE RESEARCH · FIRST</div><h2>In-game forecasts</h2></div><span className="count">{liveOpen} open live cards</span></div>
   {shownLive.length?<div className="cards">{shownLive.map(b=><GameCard key={b.id} bet={b} live legCount={legCount} stakeAmount={stakeAmount} selectedLegs={selectQualifiedLegs(b)}/>)}</div>:<div className="empty"><b>No complete {legCount}-pick live {sport} parlays.</b><p>Live forecasts require a live score, current player stats, fresh in-play prices and enough recent player history. The system does not recycle pregame prices.</p></div>}
   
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
