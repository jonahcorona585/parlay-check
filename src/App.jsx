import React from "react";
import { Activity, ArrowUpRight, BrainCircuit, CalendarDays, CircleAlert, Clock3, DollarSign, History, ShieldCheck, Trophy } from "lucide-react";

const rules = [
  "One five-leg parlay for every eligible NBA and NFL game",
  "Exactly $5 simulated stake per game",
  "Only verified player props, current lines, and book odds",
  "Automatic grading after official results are available",
  "Model adjustments based on settled historical performance"
];

function Metric({ label, value, note, icon: Icon }) {
  return <section className="metric">
    <div className="metric-top"><span>{label}</span><Icon size={17} /></div>
    <strong>{value}</strong>
    <small>{note}</small>
  </section>;
}

function App() {
  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark"><BrainCircuit size={22}/></span><span>PARLAY<span className="brand-accent">CHECK</span><small>SPORTS RESEARCH LAB</small></span></a>
      <div className="top-status"><span className="pulse"></span> PAPER TRADING <span className="divider">/</span> NBA + NFL</div>
    </header>

    <section className="hero">
      <div className="eyebrow"><Activity size={14}/> AUTONOMOUS BETTING MODEL</div>
      <h1>Make every pick<br/><em>earn its place.</em></h1>
      <p>Research every matchup. Build five-leg parlays from verified markets. Track every $5 paper bet and learn from every settled result.</p>
      <div className="hero-tags"><span><ShieldCheck size={14}/> No real-money wagering</span><span><CalendarDays size={14}/> Daily game coverage</span><span><BrainCircuit size={14}/> Feedback-driven model</span></div>
    </section>

    <section className="metrics">
      <Metric label="PAPER BANKROLL" value="$100.00" note="Starting simulation balance" icon={DollarSign}/>
      <Metric label="TOTAL WAGERED" value="$0.00" note="No bets recorded yet" icon={ArrowUpRight}/>
      <Metric label="PARLAY RECORD" value="0–0" note="Settled wins – losses" icon={Trophy}/>
      <Metric label="NET PROFIT" value="$0.00" note="ROI unavailable until settled" icon={Activity}/>
    </section>

    <section className="section-head">
      <div><div className="eyebrow">TODAY'S SLATE</div><h2>Game-by-game portfolio</h2></div>
      <span className="date-chip"><Clock3 size={14}/> Awaiting live data</span>
    </section>

    <section className="empty-state">
      <div className="empty-icon"><CircleAlert size={23}/></div>
      <h3>Market data is not connected</h3>
      <p>ParlayCheck will not invent player props, betting lines, odds, or probabilities. It will only create a $5 paper bet when a game has five valid, current, verifiable selections.</p>
      <div className="data-checks">
        <div><span className="check-dot pending"></span><span>NBA / NFL schedules and final results</span><b>Needs data adapter</b></div>
        <div><span className="check-dot pending"></span><span>Player-prop markets and sportsbook odds</span><b>Provider key required</b></div>
        <div><span className="check-dot pending"></span><span>Persistent bet ledger and model history</span><b>Storage required</b></div>
      </div>
    </section>

    <section className="section-head lower-head">
      <div><div className="eyebrow">SYSTEM RULES</div><h2>How the model operates</h2></div>
    </section>
    <section className="rules-grid">
      {rules.map((rule, i) => <div className="rule" key={rule}><span>0{i+1}</span><p>{rule}</p></div>)}
    </section>

    <section className="learning">
      <div className="learning-icon"><BrainCircuit size={22}/></div>
      <div><div className="eyebrow">MODEL IMPROVEMENT</div><h3>Learn from outcomes, not guesses.</h3><p>Every prediction is snapshotted before tipoff/kickoff. Once official results settle, the app measures leg accuracy, parlay hit rate, calibration, ROI, and performance by sport and market. Model changes are versioned and evaluated against a baseline.</p></div>
    </section>

    <footer><span>PARLAYCHECK <b>v0.1.0</b></span><span><History size={13}/> Historical records must remain immutable</span></footer>
  </main>;
}

export default App;
