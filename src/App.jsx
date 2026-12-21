import React,{useEffect,useMemo,useState} from "react";
import {Activity,BrainCircuit,CalendarDays,CheckCircle2,CircleAlert,Clock3,DollarSign,History,RefreshCw,ShieldCheck,Trophy,TrendingUp} from "lucide-react";

const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(n||0));
const pct=n=>Number.isFinite(n)?(n*100).toFixed(1)+"%":"—";
const odds=n=>n>0?"+"+n:String(n);
function Stat({label,value,sub,icon:Icon}){return <section className="metric"><div className="metric-top"><span>{label}</span><Icon size={17}/></div><strong>{value}</strong><small>{sub}</small></section>}
function App(){
 const [ledger,setLedger]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 const load=()=>{setLoading(true);fetch("./data/ledger.json?ts="+Date.now()).then(r=>{if(!r.ok)throw new Error("Ledger not published yet");return r.json()}).then(setLedger).catch(e=>setError(e.message)).finally(()=>setLoading(false));};
 useEffect(()=>{load();},[]);
 const bets=ledger?.bets??[];
 const settled=bets.filter(b=>b.status==="settled"),open=bets.filter(b=>b.status==="open"),noBet=bets.filter(b=>b.status==="no_bet");
 const wins=settled.filter(b=>b.result==="won").length,losses=settled.filter(b=>b.result==="lost").length;
 const wagered=settled.reduce((s,b)=>s+(b.stake??5),0)+open.reduce((s,b)=>s+(b.stake??5),0);
 const payout=settled.reduce((s,b)=>s+(b.payout??0),0);
 const profit=settled.reduce((s,b)=>s+(b.net??0),0);
 const bankroll=(ledger?.bankrollStart??100)+profit;
 const allLegs=settled.flatMap(b=>b.legResults??[]);
 const decided=allLegs.filter(x=>["won","lost"].includes(x.result));
 const legWins=decided.filter(x=>x.result==="won").length;
 const legAccuracy=decided.length?legWins/decided.length:null;
 const lastRun=ledger?.runs?.at(-1);
 const sorted=[...bets].sort((a,b)=>new Date(a.commenceTime)-new Date(b.commenceTime));
 const bySport=useMemo(()=>["NBA","NFL"].map(s=>{const xs=bets.filter(b=>(s==="NBA"?"basketball_nba":"football_nfl")===b.sportKey);const done=xs.filter(b=>b.status==="settled");return {sport:s,total:xs.length,open:xs.filter(b=>b.status==="open").length,wins:done.filter(b=>b.result==="won").length,losses:done.filter(b=>b.result==="lost").length,profit:done.reduce((a,b)=>a+(b.net??0),0)}}),[bets]);
 return <main className="shell">
  <header className="topbar"><a className="brand" href="#"><span className="brand-mark"><BrainCircuit size={22}/></span><span>PARLAY<span className="brand-accent">CHECK</span><small>AUTONOMOUS SPORTS RESEARCH</small></span></a><div className="top-status"><span className="pulse"></span> PAPER TRADING <span className="divider">/</span> NBA + NFL</div></header>
  <section className="hero"><div className="eyebrow"><Activity size={14}/> AUTONOMOUS BETTING MODEL</div><h1>Every game.<br/><em>One $5 decision.</em></h1><p>Five verified player-prop legs per eligible game. The model shops multiple books, records its picks before tipoff or kickoff, grades official box scores, and calibrates from its own settled history.</p><div className="hero-tags"><span><ShieldCheck size={14}/> No real-money wagers</span><span><CalendarDays size={14}/> Scheduled hourly</span><span><BrainCircuit size={14}/> Outcome calibration</span></div></section>
  <section className="metrics">
   <Stat label="PAPER BANKROLL" value={money(bankroll)} sub={"Starting balance "+money(ledger?.bankrollStart??100)} icon={DollarSign}/>
   <Stat label="TOTAL WAGERED" value={money(wagered)} sub={open.length+" open · "+settled.length+" settled"} icon={TrendingUp}/>
   <Stat label="PARLAY RECORD" value={wins+"–"+losses} sub={settled.length?pct(wins/settled.length)+" parlay win rate":"No settled parlays"} icon={Trophy}/>
   <Stat label="NET PROFIT" value={(profit>=0?"+":"")+money(profit)} sub={settled.length?"ROI "+pct(profit/(settled.reduce((s,b)=>s+(b.stake??5),0)||1)):"ROI unavailable"} icon={Activity}/>
  </section>
  <section className="section-head"><div><div className="eyebrow">PORTFOLIO</div><h2>Game-by-game paper bets</h2></div><button className="refresh" onClick={load}><RefreshCw size={14}/> Refresh</button></section>
  {loading&&<div className="empty-state">Loading published ledger…</div>}
  {!loading&&error&&<div className="empty-state"><CircleAlert size={22}/><h3>Waiting for first deployment</h3><p>{error}. The GitHub Actions workflow must finish its first run before the live dashboard is available.</p></div>}
  {!loading&&ledger&&<>{sorted.length===0?<div className="empty-state"><div className="empty-icon"><Clock3 size={22}/></div><h3>No games recorded yet</h3><p>The scheduled research job will add a $5 five-leg paper bet only when it finds five fresh, two-sided player props from one or more approved sportsbooks. Otherwise it records a no-bet reason.</p></div>:<div className="bet-list">{sorted.map(b=><article className="bet-card" key={b.id}><div className="bet-head"><div><div className="eyebrow">{b.sportKey==="basketball_nba"?"NBA":"NFL"} · {new Date(b.commenceTime).toLocaleString()}</div><h3>{b.awayTeam} <span>@</span> {b.homeTeam}</h3></div><div className={"status "+b.status}>{b.status==="open"?"OPEN":b.status==="settled"?(b.result??"SETTLED").toUpperCase():"NO BET"}</div></div>
   {b.status==="no_bet"?<p className="muted">{b.reason}</p>:<><div className="bet-meta"><span>Stake <b>{money(b.stake)}</b></span><span>Est. parlay odds <b>{odds(b.odds?.americanOdds??0)}</b></span><span>Est. hit probability <b>{pct(b.odds?.estimatedHitProbability)}</b></span><span>Potential return <b>{money(b.odds?.potentialPayout)}</b></span><span>Model expected net <b>{money(b.odds?.expectedNet ?? ((b.odds?.estimatedHitProbability??0)*(b.odds?.potentialPayout??0)-(b.stake??5)))}</b></span></div><div className="legs">{b.legs?.map((l,i)=><div className="leg" key={l.id}><span className="leg-num">{i+1}</span><div className="leg-main"><b>{l.player}</b><small>{l.market.replaceAll("_"," ")} · {l.side} {l.point} · {l.bookTitle} · {l.books} book quote{l.books===1?"":"s"}</small></div><div className="leg-price"><b>{odds(l.price)}</b><small>{pct(l.probability)} model · EV {((l.expectedValue??0)*100).toFixed(1)}%</small></div>{b.legResults?.[i]?.result&&<span className={"leg-result "+b.legResults[i].result}>{b.legResults[i].result}</span>}</div>)}</div>{b.status==="settled"&&<div className="settlement">Final: <b>{b.result?.toUpperCase()}</b> · Return {money(b.payout)} · Net {money(b.net)}</div>}<p className="disclaimer">{b.priceMethod}</p></>}</article>)}</div>}</>}
  <section className="section-head"><div><div className="eyebrow">PERFORMANCE</div><h2>Accuracy & learning</h2></div></section>
  <section className="metrics"><Stat label="LEG ACCURACY" value={legAccuracy===null?"—":pct(legAccuracy)} sub={decided.length+" graded legs"} icon={CheckCircle2}/><Stat label="NO-BET GAMES" value={String(noBet.length)} sub="Insufficient verified markets" icon={CircleAlert}/><Stat label="TOTAL PAYOUTS" value={money(payout)} sub="Settled returns" icon={DollarSign}/><Stat label="MODEL VERSION" value={ledger?.model?.version??"—"} sub="Market consensus + calibration" icon={BrainCircuit}/></section>
  <div className="sport-summary">{bySport.map(x=><div key={x.sport}><b>{x.sport}</b><span>{x.total} games · {x.wins}–{x.losses}</span><strong>{x.profit>=0?"+":""}{money(x.profit)}</strong></div>)}</div>
  <section className="learning"><div className="learning-icon"><BrainCircuit size={22}/></div><div><div className="eyebrow">SELF-IMPROVEMENT</div><h3>Calibration from settled outcomes</h3><p>The first version uses median no-vig probabilities from at least two books, filters stale prices, and avoids repeating a player within a parlay. As legs settle, it stores win rates in probability buckets and shrinks future estimates toward the market prior. This is measured calibration—not a claim that an AI can guarantee profit.</p><p className="muted">Last run: {lastRun?.at?new Date(lastRun.at).toLocaleString():"Not yet run"} · {lastRun?.errors?.length?lastRun.errors.join(" | "):"No recorded provider errors"}</p></div></section>
  <div className="warning-note">Combined odds and hit probability are theoretical independent-leg estimates. Same-game correlations can materially change true parlay probability and sportsbook payout; this is a paper simulation, not a quoted SGP price. Picks with fewer than five verified legs are skipped.</div>
  <footer><span>PARLAYCHECK <b>v0.2.0</b></span><span><History size={13}/> Predictions and settled records are retained in the repository</span></footer>
 </main>;
}
export default App;
