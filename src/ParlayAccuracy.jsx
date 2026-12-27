import React from "react";

const count=value=>Number.isFinite(value)?value:0;
const pct=value=>Number.isFinite(value)?(value*100).toFixed(1)+"%":"Awaiting outcomes";
const brier=value=>Number.isFinite(value)?value.toFixed(4):"—";
function RankingAccuracy({label,stats}){
  if(!stats)return <div className="iq-secondary-intro"><b>{label}:</b> Awaiting a published track record.</div>;
  const all=stats.allRanks;
  return <div className="iq-secondary-panel" style={{padding:"12px",marginBottom:8}}>
    <div className="iq-matchup-label"><b>{label}</b><span>{count(stats.wins)}–{count(stats.losses)} settled wins–losses</span></div>
    <div className="iq-player-counts">
      <span>10-LEG WIN RATE <b>{pct(stats.winRate??(stats.sampleSize?stats.wins/stats.sampleSize:null))}</b></span>
      <span>VERIFIED TICKETS <b>{count(stats.sampleSize)}</b></span>
      <span>PENDING <b>{count(stats.pending)}</b></span>
    </div>
    <p className="iq-secondary-intro" style={{marginTop:8}}>Individual leg hit rate: {pct(stats.legWinRate)} ({count(stats.legSampleSize)} verified legs). Original ten-leg pushes / unavailable final stats: {count(stats.void)} void, {count(stats.unresolved)} unresolved{count(stats.unverified)?", "+count(stats.unverified)+" older unverified":""}.</p>
    <p className="iq-secondary-intro">Probability error (Brier; lower is better): raw {brier(stats.rawBrier)} · delivered {brier(stats.forecastBrier)}.</p>
    {all?<p className="iq-secondary-intro">All registered ranks 1–3: {count(all.sampleSize)} settled tickets, {count(all.wins)} wins, {count(all.losses)} losses, {count(all.pending)} pending. These selections can overlap and are not independent.</p>:null}
  </div>;
}
export default function ParlayAccuracy({learning,mode="pregame"}){
  const live=mode==="live",data=live?learning?.live:(learning?.pregame??learning);
  const calibration=live?learning?.liveCalibration:learning?.calibration;
  return <section className="iq-feature-panel" aria-label={live?"Live forecast accuracy":"Pregame forecast accuracy"}>
    <div className="iq-feature-heading"><div><div className="eyebrow">PROSPECTIVE PAPER RESEARCH</div><h2>{live?"Live prediction accuracy":"Parlay prediction accuracy"}</h2></div><span className="iq-count-badge">{calibration?.enabled?"Learning active":"Evidence check"}</span></div>
    <p className="iq-secondary-intro">{live?"Tracks the first verified hourly in-game combinations, not every browser refresh. Estimates are evaluated separately from pregame forecasts.":"Tracks the first hourly published combination at each rank, before kickoff. The primary figures below use rank #1 only; later model revisions cannot change an earlier forecast."}</p>
    <RankingAccuracy label="Highest estimated probability" stats={data?.probability}/>
    <RankingAccuracy label="Highest illustrative return" stats={data?.return}/>
    <div className="iq-live-notice"><b>{live?"Live calibration":calibration?.enabled?"Validated learning adjustment":"Learning verification"}.</b>{" "}
      {calibration?.reason??"Awaiting a published calibration report."}
      {!live&&calibration?<span> Independent first-rank games: {count(calibration.independentGames)} · chronological held-out forecasts: {count(calibration.holdoutSampleSize)} · held-out Brier {brier(calibration.holdoutRawBrier)} → {brier(calibration.holdoutAdjustedBrier)}. Only outcomes available before each held-out forecast may train it.</span>:null}
    </div>
    <p className="featured-disclaimer">Verified final ESPN player stats only. No real-money wagers, payout claims, or guaranteed accuracy. The model will retain unadjusted probabilities until sufficient evidence supports an improvement.</p>
  </section>;
}
