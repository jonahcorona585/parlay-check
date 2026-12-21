import React,{useEffect,useMemo,useState} from "react";
import ShowdownOptimizer from "./ShowdownOptimizer.jsx";

const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(n||0));
const pct=n=>Number.isFinite(Number(n))?(Number(n)*100).toFixed(1)+"%":"—";
const odds=n=>Number(n)>0?"+"+n:String(n??"—");
const time=n=>n?new Date(n).toLocaleString():"—";
const label=s=>String(s??"").replaceAll("_"," ").replace(/^player /,"");
function Metric({label,value,detail}){return <div className="metric"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>}
function Helmet({team}){
 const giants=team==="giants";
 return <div className={"hero-helmet "+(giants?"helmet-giants":"helmet-49ers")} aria-label={giants?"New York Giants helmet":"San Francisco 49ers helmet"}>
  <svg viewBox="0 0 220 150" role="img" aria-hidden="true">
   <defs><linearGradient id={giants?"blueShell":"goldShell"} x1="0" y1="0" x2="1" y2="1"><stop stopColor={giants?"#4b8fff":"#fff0a1"}/><stop offset=".48" stopColor={giants?"#0750b8":"#d8a63e"}/><stop offset="1" stopColor={giants?"#061c58":"#76501a"}/></linearGradient></defs>
   <path d="M24 91C17 42 59 14 116 18c46 3 78 28 79 67l-9 19-37 12H54C37 114 27 105 24 91Z" fill={"url(#"+(giants?"blueShell":"goldShell")+")"} stroke="#dce7f5" strokeWidth="3"/>
   <path d="M57 24c23-10 51-9 72-1l-5 14c-24-7-42-6-61 2Z" fill="#fff" opacity=".8"/>
   <path d="M111 20l14 3 20 87h-17Z" fill={giants?"#fff":"#fff4cf"}/>
   <path d="M132 21l10 4 21 77-13 5Z" fill="#c62836"/>
   <path d="M26 79c-8 23 7 46 30 48h89c-3 8-11 13-24 14H62c-30-2-48-21-47-46 0-8 4-14 11-16Z" fill="#d9e1ea" stroke="#9ba9b9" strokeWidth="3"/>
   <path d="M37 91h113c25 0 40 11 43 24-17 10-34 15-56 15H63c-20 0-31-13-26-39Z" fill="none" stroke="#e8edf4" strokeWidth="7" strokeLinecap="round"/>
   <path d="M44 96l-7 31m44-31-2 35m45-34 9 31m34-29 15 19" stroke="#f3f6fa" strokeWidth="5" strokeLinecap="round"/>
   <rect x="78" y="51" width="70" height="35" rx="17" fill={giants?"#fff":"#9e1825"} stroke={giants?"#d51f36":"#fff0c1"} strokeWidth="3"/>
   <text x="113" y="75" textAnchor="middle" fontSize={giants?"23":"25"} fontWeight="900" fontFamily="Arial" fill={giants?"#0b3478":"#fff"}>{giants?"ny":"SF"}</text>
  </svg>
 </div>;
}

function ResearchSchedule({events=[],players=[],sportLabel}){
 const upcoming=(events??[]).filter(event=>Date.parse(event.commence_time)>Date.now()).sort((a,b)=>Date.parse(a.commence_time)-Date.parse(b.commence_time)).slice(0,20);
 if(!upcoming.length)return null;
 const key=value=>String(value??"").toLowerCase().replace(/[^a-z0-9]/g,"");
 return <section className="research-schedule"><div className="section-heading subhead"><div><div className="eyebrow">LIVE SCHEDULE + PLAYER DATA</div><h2>{sportLabel} games and available projections</h2></div><span className="count">{upcoming.length} upcoming games</span></div><div className="cards">{upcoming.map(event=>{
  const matchupPlayers=(players??[]).filter(player=>key(player.team)===key(event.home_team)||key(player.team)===key(event.away_team)).sort((a,b)=>Number(b.projection)-Number(a.projection)).slice(0,8);
  return <article className="game-card" key={event.id}><div className="game-head"><div><div className="kicker">{event.source??"SCHEDULE FEED"} · {time(event.commence_time)}</div><h3>{event.away_team} <i>@</i> {event.home_team}</h3></div><span className="state open">SCHEDULE</span></div><div className="forecast-list">{matchupPlayers.length?matchupPlayers.map((player,index)=><div className="forecast-row" key={player.name+"-"+index}><div className="forecast-index">{String(index+1).padStart(2,"0")}</div><div className="forecast-main"><b>{player.name}</b><div className="forecast-number">{Number(player.projection).toFixed(1)} <span>DraftKings fantasy points</span></div><small>{player.team} · L5 {player.last5??"—"} · L10 {player.last10??"—"} · L20 {player.last20??"—"} · {player.sampleSize??0} games</small></div><div className="forecast-side"><strong>{player.confidence??"—"}</strong><small>Confidence</small></div></div>):<div className="muted">Game schedule is available. Player projections are waiting for the next verified player-history refresh.</div>}</div></article>;
 })}</div></section>;
}

function QuickDrawPage({quickDraw}){
 const draws=(quickDraw?.latestDraws??[]).slice(0,10);
 return <section className="quickdraw-page">
  <div className="intro"><div className="eyebrow">NEW YORK QUICK DRAW · OFFICIAL RESULTS</div><h1>Recent <em>results.</em></h1><p>The ten most recent winning draws published in the New York State Open Data feed.</p><div className="intro-tags"><span>LAST 10 DRAWS</span><span>OFFICIAL DATA SOURCE</span></div></div>
  <div className="quickdraw-toolbar"><div><div className="eyebrow">LATEST PUBLISHED RESULTS</div><h2>{draws.length} of 10 draws available</h2></div><div className="quickdraw-updated">{quickDraw?.latestDrawDate?"Latest draw · "+new Date(quickDraw.latestDrawDate).toLocaleString():"Waiting for published results"}</div></div>
  {quickDraw?.lastError&&<div className="feed-alert"><b>Source refresh warning</b><span>{quickDraw.lastError}. Previously published results are shown until the next successful refresh.</span></div>}
  {draws.length?<div className="quickdraw-results">{draws.map((draw,index)=><article className="quickdraw-result" key={draw.drawNumber??index}><div className="quickdraw-result-head"><div><span className="quickdraw-index">{String(index+1).padStart(2,"0")}</span><b>Draw #{draw.drawNumber}</b></div><time>{draw.drawDate?new Date(draw.drawDate).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"}):"Date unavailable"}{draw.drawTime?" · "+draw.drawTime:""}</time></div><div className="draw-balls">{(draw.winningNumbers??[]).map((number,i)=><span key={i}>{String(number).padStart(2,"0")}</span>)}</div>{draw.extraMultiplier&&<div className="quickdraw-extra">Extra multiplier: <b>{draw.extraMultiplier}</b></div>}</article>)}</div>:<div className="empty">No recent draw results are available in the published dataset yet. Try reloading the published snapshots or check the official New York Lottery results page.</div>}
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
function FeaturedParlay({legs,title,subtitle,tag,legCount,stakeAmount=10}) {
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
function GameCard({bet,live=false,legCount=5,stakeAmount=5,selectedLegs=null}){
 const pool=live?(bet.latestLiveUpdate?.availableLegs??bet.availableLegs??bet.legs??[]):(bet.availableLegs??bet.legs??[]);
 const legs=selectedLegs??pool.slice(0,legCount);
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
 const [ledger,setLedger]=useState(null),[quickDraw,setQuickDraw]=useState(null),[dfsSnapshot,setDfsSnapshot]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[sport,setSport]=useState("NFL"),[minProbability,setMinProbability]=useState(50),[minPayout,setMinPayout]=useState(0),[legCount,setLegCount]=useState(10),[stakeAmount,setStakeAmount]=useState(5),[lastRefresh,setLastRefresh]=useState(null),[refreshMessage,setRefreshMessage]=useState(""),[featuredMode,setFeaturedMode]=useState("separate"),[page,setPage]=useState("dashboard");
 const load=async(show=true)=>{if(show)setLoading(true);const stamp=Date.now();const readFeed=async(path)=>{try{const response=await fetch("./data/"+path+"?ts="+stamp,{cache:"no-store"});if(!response.ok)throw new Error("HTTP "+response.status);return await response.json();}catch(error){return {__feedError:error.message};}};try{const [d,q,dfs]=await Promise.all([readFeed("ledger.json"),readFeed("quickdraw.json"),readFeed("dfs-projections.json")]);if(d.__feedError)throw new Error("Sports ledger unavailable ("+d.__feedError+").");setLedger(d);if(!q.__feedError)setQuickDraw(q);if(!dfs.__feedError)setDfsSnapshot(dfs);setError("");setLastRefresh(new Date().toISOString());const describe=(name,value,date)=>name+": "+(value?.__feedError?"unavailable ("+value.__feedError+")":date?new Date(date).toLocaleString():"loaded; timestamp missing");const latestRun=d.runs?.at(-1);const engineErrors=[...(latestRun?.errors??[]),...Object.values(latestRun?.sports??{}).map(s=>s.error).filter(Boolean)];const engineStatus=engineErrors.length?" Last engine cycle warnings: "+engineErrors.join("; "):" Last engine cycle reported no errors.";const quickStatus=q.lastError?" Quick Draw source warning: "+q.lastError:"";setRefreshMessage("Published snapshots reloaded — "+describe("Sports ledger",d,d.updatedAt)+" · "+describe("DFS research",dfs,dfs.research?.espnFetchedAt??dfs.research?.fetchedAt??dfs.generatedAt)+" · "+describe("Quick Draw check",q,q.checkedAt??q.updatedAt)+"."+engineStatus+quickStatus+" Backend research runs separately every 30 minutes.");}catch(e){setError(e.message);setRefreshMessage("Refresh failed: "+e.message);}finally{setLoading(false);}};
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
 const selectQualifiedLegs=b=>{const pool=b.latestLiveUpdate?.availableLegs??b.availableLegs??b.legs??[];const eligible=pool.filter(l=>Number.isFinite(Number(l.probability))&&Number(l.probability)>=minProbability/100&&Number.isFinite(Number(l.price))&&Number(l.price)!==0).sort((a,b)=>Number(b.probability)-Number(a.probability)||Number(b.expectedValue??-Infinity)-Number(a.expectedValue??-Infinity));const selected=eligible.slice(0,legCount);if(!selected.length||parlaySummary(selected,stakeAmount).potentialPayout<minPayout)return [];return selected;};
 const qualifies=b=>b.status==="no_bet"||(b.status==="open"||b.status==="settled")&&selectQualifiedLegs(b).length>0;
 const shownPregame=pregame.filter(qualifies),shownLive=live.filter(qualifies);
 const liveOpen=live.filter(b=>b.status==="open").length;
 const model=ledger?.model?.version??"Awaiting model run";
 const lastRun=ledger?.runs?.at(-1);
 const sportsFeedWarnings=Object.entries(lastRun?.sports??{}).filter(([,v])=>v.error).map(([k,v])=>`${k.replace("_"," ").toUpperCase()}: ${v.error}`);
 const todayKey=new Date().toLocaleDateString();
 const featuredPool=(ledger?.bets??[]).filter(b=>b.status==="open"&&b.commenceTime&&new Date(b.commenceTime)>new Date()&&new Date(b.commenceTime).toLocaleDateString()===todayKey).flatMap(b=>(b.availableLegs??b.legs??[]).map(leg=>({...leg,awayTeam:b.awayTeam,homeTeam:b.homeTeam,commenceTime:b.commenceTime,sportKey:b.sportKey,sportLabel:b.sportKey==="football_nfl"?"NFL":"NBA"}))).filter(l=>Number(l.probability)>=minProbability/100&&Number(l.expectedValue)>0&&Number.isFinite(Number(l.price))&&Number(l.price)!==0);
 const rankFeatured=(pool,count=legCount)=>{const chosen=[],players=new Set();for(const l of [...pool].sort((x,y)=>Number(y.probability)-Number(x.probability)||Number(y.expectedValue)-Number(x.expectedValue))){const key=String(l.player??"").toLowerCase().replace(/[^a-z0-9]/g,"");if(!key||players.has(key))continue;chosen.push(l);players.add(key);if(chosen.length===count)break;}if(chosen.length!==count)return [];return parlaySummary(chosen,10).potentialPayout>=minPayout?chosen:[];};
 const featuredNba=rankFeatured(featuredPool.filter(l=>l.sportKey==="basketball_nba"),legCount);
 const featuredNfl=rankFeatured(featuredPool.filter(l=>l.sportKey==="football_nfl"),legCount);
 const featuredCombined=rankFeatured(featuredPool,legCount);
 return <main className="app-shell">
  <header className="header">
   <a className="wordmark" href="./"><span className="logo-mark">P</span><span>PARLAY<span>CHECK</span><small>AI SPORTS RESEARCH LAB</small></span></a>
   <div className="header-right"><span className="live-indicator"></span><b>PAPER TRADING ONLY</b><span className="header-divider">·</span><span>NBA / NFL / LIVE</span></div>
  </header>
  <nav className="main-nav" aria-label="Main pages"><button className={page==="dashboard"?"active":""} onClick={()=>setPage("dashboard")}>Parlay Builder</button><button className={page==="quickdraw"?"active":""} onClick={()=>setPage("quickdraw")}>QuickDraw</button><button className={page==="showdown"?"active":""} onClick={()=>setPage("showdown")}>DraftKings Showdown</button></nav>
  {page==="dashboard"?<>
  <section className="builder-hero">
   <div className="hero-glow"/>
   <div className="hero-topline"><span className="hero-dot"/> NFL + NBA INTELLIGENCE <span className="hero-live">DATA-DRIVEN BUILDER</span></div>
   <div className="hero-matchup"><Helmet team="giants"/><div className="hero-title"><span>BUILD YOUR EDGE</span><h1>Parlay <em>Builder</em></h1><p>Build smarter combinations with player research, market data and model confidence.</p><div className="hero-tags"><span>LIVE + UPCOMING</span><span>FREE DATA</span><span>PAPER TRACKING</span></div></div><Helmet team="49ers"/></div>
   <div className="hero-bottom"><span>NEW YORK GIANTS</span><span className="hero-vs">VS</span><span>SAN FRANCISCO 49ERS</span></div>
  </section>
  <section className="featured-controls">
   <div><div className="eyebrow">DAILY TOP PARLAYS</div><h2>Choose your featured lineup</h2><p>Each featured selection uses a fixed $10 stake and exactly {legCount} unique players.</p></div>
   <div className="featured-mode" role="group" aria-label="Featured parlay format">
    <button className={featuredMode==="separate"?"active":""} onClick={()=>setFeaturedMode("separate")}>Separate NBA + NFL</button>
    <button className={featuredMode==="combined"?"active":""} onClick={()=>setFeaturedMode("combined")}>Combined NBA + NFL</button>
   </div>
  </section>
  {featuredMode==="separate"?<div className="featured-stack">
   <FeaturedParlay legs={featuredNba} legCount={legCount} stakeAmount={stakeAmount} title="Today’s top NBA Parlay" subtitle="NBA only" tag={`NBA · TOP ${legCount}-LEG DAILY PICK`}/>
   <FeaturedParlay legs={featuredNfl} legCount={legCount} stakeAmount={stakeAmount} title="Today’s top NFL Parlay" subtitle="NFL only" tag={`NFL · TOP ${legCount}-LEG DAILY PICK`}/>
  </div>:<FeaturedParlay legs={featuredCombined} legCount={legCount} stakeAmount={stakeAmount} title="Today’s top Combined Parlay" subtitle="NBA + NFL" tag={`NBA + NFL · TOP ${legCount}-LEG DAILY PICK`}/>}
  <section className="metrics">
   <Metric label="PAPER BANKROLL" value={money((ledger?.bankrollStart??100)+profit)} detail={"Starting balance "+money(ledger?.bankrollStart??100)}/>
   <Metric label="TOTAL WAGERED" value={money(wagered)} detail={open.length+" open · "+settled.length+" settled"}/>
   <Metric label="PARLAY RECORD" value={wins+"–"+losses} detail={settled.length?pct(wins/settled.length)+" win rate":"No settled results yet"}/>
   <Metric label="NET PROFIT" value={(profit>=0?"+":"")+money(profit)} detail={settled.length?"ROI "+pct(profit/(wagered||1)):"ROI unavailable"}/>
  </section>
  <section className="section-heading"><div><div className="eyebrow">PICK BOARD</div><h2>Player stat predictions</h2></div><div className="refresh-actions"><a className="refresh" href="https://github.com/jonahcorona585/parlay-check/actions/workflows/autonomous-cycle.yml" target="_blank" rel="noreferrer">↻ Open research workflow</a><button className="refresh" onClick={()=>load()} disabled={loading}>{loading?"Reloading snapshots…":"Reload published snapshots"}</button></div></section>
  {refreshMessage&&<p className="refresh-status" role="status">{refreshMessage}</p>}
  <nav className="sport-tabs" aria-label="Sports"><button className={sport==="NFL"?"selected":""} onClick={()=>setSport("NFL")}>NFL <span>PARLAYS</span></button><button className={sport==="NBA"?"selected":""} onClick={()=>setSport("NBA")}>NBA <span>PARLAYS</span></button></nav>
  <section className="filters">
   <div className="filter-title"><b>Pick filters</b><small>Adjust which model picks are displayed</small></div>
   <label>Minimum player probability <strong>{minProbability}%</strong><input type="range" min="50" max="85" step="1" value={minProbability} onChange={e=>setMinProbability(Number(e.target.value))}/></label>
   <label>Minimum potential return <strong>{money(minPayout)}</strong><input type="range" min="0" max="500" step="5" value={minPayout} onChange={e=>setMinPayout(Number(e.target.value))}/></label>
   <label>Parlay legs <strong>{legCount} legs</strong><input type="range" min="1" max="10" step="1" value={legCount} onChange={e=>setLegCount(Number(e.target.value))}/><small>Default: 5 · Adjustable from 1 to 10</small></label>
   <label>Bet amount <strong>{money(stakeAmount)}</strong><input type="number" min="1" max="1000" step="1" value={stakeAmount} onChange={e=>setStakeAmount(Math.min(1000,Math.max(1,Number(e.target.value)||1)))}/><small>Adjustable from $1 to $1,000 · Default: $5</small></label>
   <button className="reset-filter" onClick={()=>{setMinProbability(50);setMinPayout(0);setLegCount(5);setStakeAmount(5);}}>Reset</button>
  </section>
  {loading&&<div className="empty">Loading the latest player research…</div>}
  {!loading&&error&&<div className="empty error"><b>Research feed unavailable</b><p>{error}. The site will display picks after the autonomous GitHub research workflow publishes its ledger.</p></div>}
  {!loading&&!error&&<><div className="section-heading subhead"><div><div className="eyebrow">LIVE RESEARCH · FIRST</div><h2>In-game forecasts</h2></div><span className="count">{liveOpen} open live cards</span></div>
   {shownLive.length?<div className="cards">{shownLive.map(b=><GameCard key={b.id} bet={b} live legCount={legCount} stakeAmount={stakeAmount} selectedLegs={selectQualifiedLegs(b)}/>)}</div>:<div className="empty"><b>No qualifying live {sport} forecasts.</b><p>Live forecasts require a live score, current player stats, fresh in-play prices and enough recent player history. The system does not recycle pregame prices.</p></div>}
   <div className="section-heading subhead"><div><div className="eyebrow">UPCOMING GAMES</div><h2>{sport} pregame predictions</h2></div><span className="count">{shownPregame.length} shown / {pregame.length} total</span></div>
   {shownPregame.length?<div className="cards">{shownPregame.map(b=><GameCard key={b.id} bet={b} legCount={legCount} stakeAmount={stakeAmount} selectedLegs={selectQualifiedLegs(b)}/>)}</div>:<div className="empty"><b>No qualifying upcoming {sport} picks right now.</b><p>The model waits for fresh prices and enough verified player game history. Lower the filters or wait for the next research cycle.</p></div>}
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
