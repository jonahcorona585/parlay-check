import React,{useEffect,useMemo,useState} from "react";

const CAP=50000;
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(Number(n)||0);
const norm=s=>String(s??"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g,"");
function parseCsv(source){
 const rows=[];let row=[],cell="",quoted=false;
 for(let i=0;i<source.length;i++){const ch=source[i];if(ch==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(ch===","&&!quoted){row.push(cell);cell="";}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&source[i+1]==="\n")i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell="";}else cell+=ch;}
 row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
 if(rows.length<2)return [];
 const headers=rows[0].map(h=>h.trim().toLowerCase().replace(/[^a-z0-9]/g,""));
 const col=(...names)=>headers.findIndex(h=>names.includes(h));
 const nameCol=col("name","player","nameandid"),salaryCol=col("salary","salaryusd"),teamCol=col("teamabbrev","team","teamabbr"),idCol=col("id","playerid","draftableid"),gameCol=col("gameinfo","matchup"),rosterCol=col("rosterposition","rosterpositions"),posCol=col("position"),statusCol=col("status","injurystatus");
 if(nameCol<0||salaryCol<0||teamCol<0)return [];
 const grouped=new Map();
 for(const cells of rows.slice(1)){
  const get=i=>i>=0?String(cells[i]??"").trim():"";
  let name=get(nameCol);if(name.includes(" ("))name=name.slice(0,name.indexOf(" ("));
  if(name.includes(" + "))name=name.split(" + ")[0];
  const salary=Number(get(salaryCol).replace(/[$,]/g,""));
  const team=get(teamCol).toUpperCase(),id=get(idCol)||norm(name),gameInfo=get(gameCol),roster=get(rosterCol).toUpperCase(),position=get(posCol).toUpperCase(),status=get(statusCol).toUpperCase();
  if(!name||!team||!Number.isFinite(salary)||salary<=0||["OUT","INACTIVE","IR","SUSPENDED"].includes(status))continue;
  const key=id||norm(name),entry=grouped.get(key)??{id:key,name,team,gameInfo,position,rows:[]};
  entry.rows.push({salary,roster});entry.gameInfo||=gameInfo;entry.position||=position;grouped.set(key,entry);
 }
 return [...grouped.values()].map(p=>{
  const salaries=p.rows.map(x=>x.salary),base=Math.min(...salaries),max=Math.max(...salaries);
  const onlyCaptain=p.rows.length===1&&p.rows[0].roster==="CPT";
  return {id:p.id,name:p.name,team:p.team,gameInfo:p.gameInfo,position:p.position,salary:onlyCaptain?Math.round(base/1.5):base,captainSalary:onlyCaptain?base:(max>base?max:Math.round(base*1.5))};
 });
}
function optimize(pool,count=5){
 const players=pool.filter(p=>Number.isFinite(p.projection)&&p.projection>0&&p.salary>0);
 if(players.length<6)return [];
 const results=[];
 for(const captain of players){
  if(captain.captainSalary>CAP)continue;
  let beam=[{flex:[],salary:captain.captainSalary,points:captain.projection*1.5}];
  for(let slot=0;slot<5;slot++){
   const next=[];
   for(const state of beam)for(const p of players){
    if(p.id===captain.id||state.flex.some(x=>x.id===p.id)||state.salary+p.salary>CAP)continue;
    next.push({flex:[...state.flex,p],salary:state.salary+p.salary,points:state.points+p.projection});
   }
   next.sort((a,b)=>b.points-a.points||b.salary-a.salary);
   beam=next.slice(0,140);
   if(!beam.length)break;
  }
  for(const state of beam){
   const teams=new Set([captain.team,...state.flex.map(p=>p.team)]);
   if(teams.size<2)continue;
   results.push({captain,flex:state.flex,salary:state.salary,points:state.points});
  }
 }
 const unique=new Map();
 for(const line of results.sort((a,b)=>b.points-a.points||b.salary-a.salary)){
  const key=line.captain.id+"|"+line.flex.map(p=>p.id).sort().join("|");
  if(!unique.has(key))unique.set(key,line);
 }
 return [...unique.values()].slice(0,count);
}
function PlayerLine({player,captain=false}){
 const status=player.injury?.official_status??player.injury?.status??"";
 const lineup=player.lineup?.role??"";
 return <div className="showdown-player"><span className={captain?"captain-chip":""}>{captain?"CPT":"FLEX"}</span><b>{player.name}</b><small>{player.team} · {player.position||"—"}{lineup?" · "+lineup:""}</small>{status&&<small className="showdown-player-status">{status}{player.injury?.official_reason||player.injury?.detail?" · "+(player.injury.official_reason||player.injury.detail):""}</small>}<strong>{player.projection.toFixed(1)} FP{captain?" ×1.5":""}</strong><em>{money(captain?player.captainSalary:player.salary)}</em></div>;
}
export default function ShowdownOptimizer(){
 const [sport,setSport]=useState("NBA"),[projectionData,setProjectionData]=useState(null),[slates,setSlates]=useState({NBA:null,NFL:null}),[game,setGame]=useState(""),[lineups,setLineups]=useState([]),[error,setError]=useState(""),[loading,setLoading]=useState(true),[fileName,setFileName]=useState("");
 useEffect(()=>{fetch("./data/dfs-projections.json?ts="+Date.now()).then(r=>{if(!r.ok)throw new Error("DFS projection snapshot is not published yet");return r.json();}).then(setProjectionData).catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
 const sportKey=sport==="NBA"?"basketball_nba":"football_nfl";
 const currentSlate=slates[sport];
 const games=useMemo(()=>[...new Set((currentSlate??[]).map(p=>p.gameInfo).filter(Boolean))], [currentSlate]);
 const selectedGame=game&&games.includes(game)?game:(games[0]??"");
 const projectionRows=projectionData?.sports?.[sportKey]??[];
 const research=projectionData?.research?.sports?.[sportKey]??{};
 const injuryRows=research.injuries??[];
 const lineupRows=(research.lineups??[]).flatMap(g=>(g.teams??[]).flatMap(t=>(t.players??[]).map(p=>({...p,team_abbr:t.team_abbr,team_status:t.status,updated_at:t.updated_at,game_date:g.game_date}))));
 const injuryMap=useMemo(()=>new Map(injuryRows.map(p=>[norm(p.player_name),p])),[injuryRows]);
 const lineupMap=useMemo(()=>new Map(lineupRows.map(p=>[norm(p.player_name),p])),[lineupRows]);
 const projectionMap=useMemo(()=>new Map(projectionRows.map(p=>[norm(p.name),p])),[projectionRows]);
 const pool=useMemo(()=>{if(!currentSlate)return [];return currentSlate.filter(p=>!selectedGame||!p.gameInfo||p.gameInfo===selectedGame).map(p=>{
  const model=projectionMap.get(norm(p.name));if(!model)return null;
  const injury=injuryMap.get(norm(p.name))??null,lineup=lineupMap.get(norm(p.name))??null;
  const status=String(injury?.official_status??injury?.status??"").toLowerCase();
  const lineupStatus=String(lineup?.status??"").toLowerCase(),role=String(lineup?.role??"").toLowerCase();
  if(["out","inactive","suspended"].includes(status)||lineupStatus==="inactive"||role==="inactive")return null;
  return {...p,...model,salary:p.salary,captainSalary:p.captainSalary,team:p.team,injury,lineup};
 }).filter(Boolean);},[currentSlate,selectedGame,projectionMap,injuryMap,lineupMap]);
 const missing=currentSlate?currentSlate.filter(p=>(!selectedGame||!p.gameInfo||p.gameInfo===selectedGame)&&!projectionMap.has(norm(p.name))).length:0;
 async function importFile(file){if(!file)return;setError("");setLineups([]);setFileName(file.name);try{const parsed=parseCsv(await file.text());if(!parsed.length)throw new Error("Could not read the file. Use the DraftKings Showdown player salary CSV with Name, Salary and Team columns.");setSlates(old=>({...old,[sport]:parsed}));setGame(parsed.find(p=>p.gameInfo)?.gameInfo??"");}catch(e){setError(e.message);}}
 function build(){const built=optimize(pool,5);setLineups(built);if(!built.length)setError("Not enough eligible players have both a valid DraftKings salary and a recent official-stat projection. No lineup was fabricated.");else setError("");}
 return <section className="showdown-page">
  <div className="showdown-hero"><div><div className="eyebrow">DRAFTKINGS · SINGLE GAME</div><h1>Showdown <em>Optimizer</em></h1><p>Captain-mode lineups built from DraftKings slate salaries and ParlayCheck’s recent official player game logs.</p></div><div className="showdown-cap"><small>SALARY CAP</small><b>$50,000</b><small>1 CPT + 5 FLEX</small></div></div>
  <div className="showdown-tabs"><button className={sport==="NBA"?"active":""} onClick={()=>{setSport("NBA");setLineups([]);setError("");setFileName("");}}>NBA SHOWDOWN</button><button className={sport==="NFL"?"active":""} onClick={()=>{setSport("NFL");setLineups([]);setError("");setFileName("");}}>NFL SHOWDOWN</button></div>
  <div className="showdown-import"><div><div className="eyebrow">01 / CURRENT SLATE SALARIES</div><h2>Import DraftKings player pool</h2><p>Open <a href="https://www.draftkings.com/lineup" target="_blank" rel="noreferrer">DraftKings Lineups</a>, choose the exact Showdown contest and use Export to CSV under its player pool. Import that salary file here; keep both CPT and FLEX rows if supplied. The app does not scrape restricted DraftKings endpoints.</p></div><label className="upload-slate">Choose {sport} CSV<input type="file" accept=".csv,text/csv" onChange={e=>importFile(e.target.files?.[0])}/></label>{fileName&&<small className="file-loaded">Loaded: {fileName}</small>}</div>
  {games.length>1&&<label className="showdown-game-select">Matchup<select value={selectedGame} onChange={e=>{setGame(e.target.value);setLineups([]);}}>{games.map(g=><option key={g} value={g}>{g}</option>)}</select></label>}
  <div className="showdown-status-grid"><div><span>Slate players</span><b>{currentSlate?.length??0}</b></div><div><span>With verified projection</span><b>{pool.length}</b></div><div><span>Out / inactive excluded</span><b>{injuryRows.filter(p=>["out","inactive","suspended"].includes(String(p.official_status??p.status??"").toLowerCase())).length}</b></div><div><span>Research refreshed</span><b>{research.fetchedAt?new Date(research.fetchedAt).toLocaleString():"Waiting"}</b></div></div>
  {loading&&<div className="empty">Loading player game-log projections…</div>}
  {!loading&&!currentSlate&&<div className="empty"><b>Import a {sport} Showdown salary CSV to begin.</b><p>Use the exact single-game Captain Mode slate so player eligibility, teams and salaries match the contest.</p></div>}
  {currentSlate&&<><div className="showdown-method"><b>Projection model</b><span>50% weighted L5 + 30% weighted L10 + 20% weighted L20</span><small>NBA and NFL DraftKings scoring applied to recent player game logs. The optimizer also cross-checks ESPN injury status, NBA official injury designations, and expected/confirmed starters or NFL inactives. Out and inactive players are excluded. At least 6 completed games required. <a href="https://www.draftkings.com/help/rules/nba/showdown-captain-mode" target="_blank" rel="noreferrer">NBA scoring</a> · <a href="https://games.draftkings.com/help/rules/nfl/showdown-captain-mode" target="_blank" rel="noreferrer">NFL scoring</a>.</small></div><button className="build-showdown" onClick={build} disabled={pool.length<6}>Build top 5 lineups <span>↗</span></button></>}
  {error&&<div className="empty error"><b>Optimizer note</b><p>{error}</p></div>}
  {lineups.length>0&&<div className="showdown-results"><div className="section-heading"><div><div className="eyebrow">MODEL RANKING</div><h2>Top projected lineups</h2></div><span className="count">Highest expected fantasy points</span></div>{lineups.map((line,i)=><article className="showdown-lineup" key={line.captain.id+"-"+i}><div className="showdown-lineup-head"><div><span>LINEUP {String(i+1).padStart(2,"0")}</span><h3>{line.captain.team} CPT · {selectedGame||"Showdown slate"}</h3></div><div><b>{line.points.toFixed(1)}</b><small>PROJECTED DK POINTS</small></div></div><div className="showdown-lineup-metrics"><div><span>Salary used</span><b>{money(line.salary)}</b></div><div><span>Remaining</span><b>{money(CAP-line.salary)}</b></div><div><span>Players</span><b>6 / 6</b></div></div><div className="showdown-roster"><PlayerLine player={line.captain} captain/>{line.flex.map(p=><PlayerLine key={p.id} player={p}/>)}</div><div className="showdown-total"><span>Captain multiplier included · Both teams represented</span><b>{line.points.toFixed(1)} FP</b></div></article>)}</div>}
  <div className="showdown-disclaimer">Lineups are projections, not guaranteed winners. The model maximizes projected DraftKings points; actual contest-winning probability also depends on opponent lineups, ownership, game outcomes and correlation. Review injuries, inactive players, salaries and contest eligibility before entering.</div>
 </section>;
}
