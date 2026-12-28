import React, {useState} from "react";
import "./research-lobby.css";

function CourtArt({sport}) {
  return <svg className="lobby-court" viewBox="0 0 520 320" role="img" aria-label={sport==="nfl"?"Football field diagram":"Basketball court diagram"}>
    <defs>
      <linearGradient id="lobbyGlow" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#a5f3ca" stopOpacity=".26"/><stop offset="1" stopColor="#a5f3ca" stopOpacity="0"/></linearGradient>
      <pattern id="lobbyGrid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0H0V18" fill="none" stroke="#a7c6bd" strokeOpacity=".15" strokeWidth="1"/></pattern>
    </defs>
    <rect width="520" height="320" fill="url(#lobbyGrid)"/>
    <g transform="translate(34 28) skewY(-6)" stroke="#a6d6bd" fill="none" strokeWidth="1.5">
      <rect x="10" y="28" width="430" height="240" rx="3" fill="url(#lobbyGlow)"/>
      {sport==="nfl" ? <>
        {[50,90,130,170,210,250,290,330,370,410].map(x=><path key={x} d={`M${x} 28V268`} opacity=".68"/>)}
        {[68,118,168,218].map(y=><path key={y} d={`M10 ${y}H440`} strokeDasharray="3 10" opacity=".65"/>)}
      </> : <>
        <path d="M225 28V268M10 87H83V209H10M440 87H367V209H440"/>
        <circle cx="225" cy="148" r="42"/><path d="M10 48C155 48 155 248 10 248M440 48C295 48 295 248 440 248"/>
        <path d="M83 110A38 38 0 0 1 83 186M367 110A38 38 0 0 0 367 186"/>
      </>}
      <path d="M47 214L107 179L157 191L212 119L274 146L335 76L402 57" stroke="#b5ffb8" strokeWidth="3" strokeLinejoin="round"/>
      {[[47,214],[107,179],[157,191],[212,119],[274,146],[335,76],[402,57]].map(([x,y])=><circle key={x} cx={x} cy={y} r="5" fill="#c3ffba" stroke="#11251e" strokeWidth="2"/>)}
    </g>
  </svg>;
}

export default function ResearchLobby({items,onNavigate,forecast}) {
  const [selected,setSelected]=useState("nba");
  const sport=selected==="nfl"?"nfl":"nba";
  return <section className="research-lobby" aria-label="ParlayIQ research overview">
    <div className="lobby-feature">
      <div className="lobby-copy">
        <div className="lobby-kicker"><i/> PARLAYIQ RESEARCH DESK</div>
        <h1>Player research<br/><em>in focus.</em></h1>
        <p>Explore matchup history, model estimates and ten-leg combinations in your sport workspace.</p>
        <button className="lobby-primary" onClick={()=>onNavigate(sport)}>Open {sport.toUpperCase()} desk <span>↗</span></button>
      </div>
      <div className="lobby-visual">
        <div className="lobby-visual-top"><span>FIELD STUDY</span><span>{sport==="nba"?"BASKETBALL":"FOOTBALL"}</span></div>
        <CourtArt sport={sport}/>
        <div className="lobby-visual-bottom"><span>ILLUSTRATIVE FIELD GRAPHIC</span><div role="group" aria-label="Preview sport">
          {["nba","nfl"].map(s=><button key={s} aria-pressed={sport===s} className={sport===s?"active":""} onClick={()=>setSelected(s)}>{s.toUpperCase()}</button>)}
        </div></div>
      </div>
    </div>
    <div className="lobby-status"><span><i/> Published forecast</span><b>{forecast}</b><span>Model estimates · Research only</span></div>
    <div className="lobby-section-head"><div><div className="lobby-kicker">WORKSPACES</div><h2>Choose your desk</h2></div><span>03 available</span></div>
    <div className="lobby-desks">{items.map(item=><button key={item.key} className={"lobby-desk "+item.className} onClick={()=>onNavigate(item.key)}>
      <span className="lobby-desk-code">{item.badge}</span>
      <span className="lobby-desk-copy"><b>{item.label}</b><small>{item.detail}</small></span>
      <span className="lobby-arrow" aria-hidden="true">↗</span>
    </button>)}</div>
    <details className="lobby-method"><summary>How to read the research</summary><p>Compare probability-ranked and illustrative return-ranked combinations. Open each ticket to inspect its legs and consult the settled track record. Estimates can be wrong, and correlated legs carry additional uncertainty.</p></details>
  </section>;
}
