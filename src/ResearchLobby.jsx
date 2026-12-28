import React, {useState} from "react";
import {ArrowUpRight, Activity, CircleDot, ClipboardList, Wallet, Trophy, Layers} from "lucide-react";
import "./research-lobby.css";

const icons={nba:Activity,nfl:CircleDot,quickdraw:CircleDot,prizepicks:Layers,showdown:Trophy,wallet:Wallet};

export default function ResearchLobby({items,onNavigate,forecast}) {
 const [sport,setSport]=useState("nba");
 const descriptions={prizepicks:"Six selections per game",showdown:"Captain and FLEX salary optimizer",wallet:"Simulated results and six-month goal"};
 const workspaces=items.map(item=>({...item,detail:item.detail||descriptions[item.key]}));
 return <section className="research-lobby" aria-label="ParlayIQ research overview">
  <div className="iq-cinema">
   <div className="iq-cinema-copy">
    <div className="iq-overline"><i/> PARLAYIQ · RESEARCH TERMINAL</div>
    <h1>Game day<br/><em>in focus.</em></h1>
    <p>Explore player history, matchup projections and ranked combinations in one research workspace.</p>
    <div className="iq-hero-actions">
     <div className="iq-sport-switch" role="group" aria-label="Choose sport">
      {["nba","nfl"].map(s=><button key={s} aria-pressed={sport===s} className={sport===s?"active":""} onClick={()=>setSport(s)}>{s.toUpperCase()}</button>)}
     </div>
     <button className="iq-launch" onClick={()=>onNavigate(sport)}>Open research <ArrowUpRight size={17}/></button>
    </div>
   </div>
   <div className="iq-cinema-caption"><span>FIELD STUDY · 01</span><span>MODEL RESEARCH / NO REAL WAGERS</span></div>
  </div>
  <div className="iq-feed-strip"><span><i/> Published forecast</span><b>{forecast}</b><small>Estimated lines · Verify against the actual board</small></div>
  <div className="iq-work-head"><div><div className="iq-overline">RESEARCH WORKSPACES</div><h2>Choose your desk</h2></div><span>06 tools</span></div>
  <div className="iq-work-grid">{workspaces.map(item=>{
   const Icon=icons[item.key]||ClipboardList;
   return <button key={item.key} className="iq-work-card" onClick={()=>onNavigate(item.key)}>
    <span className="iq-work-icon"><Icon size={21} strokeWidth={1.6}/></span>
    <span><b>{item.label}</b><small>{item.detail}</small></span><ArrowUpRight className="iq-work-arrow" size={18}/>
   </button>;
  })}</div>
  <details className="iq-method"><summary>Research methodology and limits</summary><p>Rankings use historical player outcomes and estimated lines. Correlation, incomplete data and late lineup changes can affect results. Paper results are hypothetical and no real wagers are placed.</p></details>
 </section>;
}
