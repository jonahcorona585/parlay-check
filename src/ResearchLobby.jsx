import React from "react";
import { Activity, CircleDot, Layers, Trophy, Wallet, ArrowUpRight, RotateCw } from "lucide-react";
import "./research-lobby.css";

const icons={quickdraw:CircleDot,prizepicks:Layers,showdown:Trophy,wallet:Wallet};
const easternTime=value=>value?new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(value))+" ET":"Time not published";
const easternStamp=value=>value?new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(value))+" ET":"Waiting for data";

function SportSlate({sport,data,onNavigate}) {
 const isNBA=sport==="NBA";
 const Icon=isNBA?Activity:CircleDot;
 const items=data?.games??[];
 const total=data?.total??items.length;
 return <article className={"slate-card "+(isNBA?"nba":"nfl")}>
  <div className="slate-top"><span className="sport-mark"><Icon size={20}/></span><span className="slate-name">{sport}</span><span className="slate-count">{data?.scope??"Upcoming"} · {total} {total===1?"game":"games"}</span></div>
  <div className="slate-games">
   {items.length?items.map((game,index)=><article className="slate-matchup" key={game.id}>
    <div className="slate-game">
     <div><strong>{game.awayTeam} <i>@</i> {game.homeTeam}</strong><small>{easternTime(game.commenceTime)}</small></div>
     <span className={game.legs?.length===10?"leg-ready":"leg-wait"}>{game.legs?.length===10?"10 picks":(game.legs?.length??0)+"/10 picks"}</span>
    </div>
    {game.legs?.length?<details className="slate-picks" open={index===0&&game.legs.length===10}>
     <summary>{game.legs.length===10?"View 10-pick projection":"View available picks"}</summary>
     <ol>{game.legs.map((leg,legIndex)=><li key={leg.id}><span>{leg.player}</span><b>{String(leg.side??"").toUpperCase()} {leg.point} {String(leg.market??"Player stat").replace(/^player_/,"").replaceAll("_"," ")}</b><small>{(Number(leg.model?.probability??leg.probability)*100).toFixed(0)}%</small></li>)}</ol>
    </details>:null}
   </article>):<div className="slate-empty">No upcoming games are in the published schedule.</div>}
  </div>
  <button className="slate-open" onClick={()=>onNavigate(sport.toLowerCase())}>Open {sport} projections <ArrowUpRight size={16}/></button>
 </article>;
}

export default function ResearchLobby({items,onNavigate,forecast,sports=[],checkedAt,refreshing=false,onRefresh}) {
 const secondary=items.filter(item=>!["nba","nfl"].includes(item.key));
 return <section className="research-lobby" aria-label="ParlayIQ sports dashboard">
  <div className="overview-heading">
   <div><h1>Today’s board</h1></div>
   <div className="overview-status"><span className="status-dot"/><span><b>Projection data</b><small>{forecast}</small></span><button type="button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh sports data"><RotateCw size={15} className={refreshing?"refreshing":""}/>{refreshing?"Updating":"Refresh"}</button></div>
  </div>
  <div className="slate-grid">
   <SportSlate sport="NBA" data={sports.find(row=>row.sport==="NBA")} onNavigate={onNavigate}/>
   <SportSlate sport="NFL" data={sports.find(row=>row.sport==="NFL")} onNavigate={onNavigate}/>
  </div>
  <div className="overview-foot">Last checked {easternStamp(checkedAt)}</div>
  <div className="tools-heading"><h2>Quick tools</h2></div>
  <div className="tools-grid">{secondary.map(item=>{
   const Icon=icons[item.key]||Layers;
   return <button key={item.key} className="tool-card" onClick={()=>onNavigate(item.key)}>
    <span className="tool-icon"><Icon size={18}/></span><b>{item.label}</b><ArrowUpRight size={15} className="tool-arrow"/>
   </button>;
  })}</div>
 </section>;
}
