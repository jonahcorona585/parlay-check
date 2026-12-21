import React,{useEffect,useMemo,useState} from "react";

const norm=s=>String(s??"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g,"");
const TEAM_ALIASES={
 "laclippers":"losangelesclippers","lakers":"losangeleslakers","lalakers":"losangeleslakers",
 "nyknicks":"newyorkknicks","gswarriors":"goldenstatewarriors","okcthunder":"oklahomacitythunder",
 "phxsuns":"phoenixsuns","saspurs":"sanantoniospurs",
 "nopelicans":"neworleanspelicans","bknets":"brooklynnets","portrailblazers":"portlandtrailblazers",
 "atl":"atlantahawks","bos":"bostonceltics","bkn":"brooklynnets","cha":"charlottehornets",
 "chi":"chicagobulls","cle":"clevelandcavaliers","dal":"dallasmavericks","den":"denvernuggets",
 "det":"detroitpistons","gsw":"goldenstatewarriors","hou":"houstonrockets","ind":"indianapacers",
 "lac":"losangelesclippers","lal":"losangeleslakers","mem":"memphisgrizzlies","mia":"miamiheat",
 "mil":"milwaukeebucks","min":"minnesotatimberwolves","nop":"neworleanspelicans","nyk":"newyorkknicks",
 "okc":"oklahomacitythunder","orl":"orlandomagic","phi":"philadelphia76ers","phx":"phoenixsuns",
 "por":"portlandtrailblazers","sac":"sacramentokings","sas":"sanantoniospurs","tor":"torontoraptors",
 "uta":"utahjazz","was":"washingtonwizards"
};
const teamKey=value=>TEAM_ALIASES[norm(value)]??norm(value);
const sameTeam=(a,b)=>teamKey(a)===teamKey(b);

function playerKey(value){
 const tokens=String(value??"").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim().split(/\s+/).filter(Boolean);
 while(tokens.length&&/^(jr|sr|ii|iii|iv|v|2nd|3rd|4th|5th)$/.test(tokens[tokens.length-1])){tokens.pop();if(tokens[tokens.length-1]==="the")tokens.pop();}
 return tokens.join("");
}
function playerIdentity(player){
 return playerKey(player?.name??player?.player_name)||String(player?.id??"");
}
const SHOWDOWN_SALARY_CAP=50000;
const SHOWDOWN_ROSTER_SIZE=6;
const SHOWDOWN_FLEX_COUNT=SHOWDOWN_ROSTER_SIZE-1;
const SHOWDOWN_CAPTAIN_MULTIPLIER=1.5;
const playerSalary=player=>Number(player.salary??player.draftkings_salary??player.dk_salary??player.salary_dk??player.draftKingsSalary??0);
function estimateDraftKingsSalary(projection,sport,position="",history={}){
 const points=Number(projection);if(!Number.isFinite(points)||points<=0)return 0;
 const pos=String(position??"").toUpperCase();
 // Blend the projection with recent DraftKings fantasy-point history to reduce one-week noise.
 const l5=Number(history.last5),l10=Number(history.last10),l20=Number(history.last20);
 const blended=[l5,l10,l20].every(Number.isFinite) ? 0.60*points+0.20*l5+0.12*l10+0.08*l20 : points;
 let base,rate;
 if(sport==="NBA"){base=2500;rate=pos==="C"?172:pos==="G"?166:164;}
 else if(pos==="QB"){base=4000;rate=142;}
 else if(pos==="RB"){base=2800;rate=190;}
 else if(pos==="WR"){base=2800;rate=178;}
 else if(pos==="TE"){base=2500;rate=172;}
 else {base=2500;rate=145;}
 const min=sport==="NBA"?3000:2500,max=sport==="NBA"?12000:10000;
 return Math.max(min,Math.min(max,Math.round((base+rate*blended)/100)*100));
}
function isValidShowdownLineup(line){
 if(!line?.captain||!Array.isArray(line.flex)||line.flex.length!==SHOWDOWN_FLEX_COUNT)return false;
 const roster=[line.captain,...line.flex];
 if(roster.length!==SHOWDOWN_ROSTER_SIZE||new Set(roster.map(playerIdentity)).size!==SHOWDOWN_ROSTER_SIZE)return false;
 const exactSalary=playerSalary(line.captain)*SHOWDOWN_CAPTAIN_MULTIPLIER+line.flex.reduce((sum,player)=>sum+playerSalary(player),0);
 return roster.every(player=>playerSalary(player)>0)&&exactSalary<=SHOWDOWN_SALARY_CAP&&Math.abs(exactSalary-line.salary)<0.001;
}
function bestProjectionLineups(pool,count=3){
 // Enumerate valid six-player combinations; Captain costs 1.5x base FLEX salary.
 const uniquePlayers=new Map();
 for(const player of pool){
  const identity=playerIdentity(player),salary=playerSalary(player);
  if(!identity||!Number.isFinite(Number(player.projection))||Number(player.projection)<=0||!Number.isFinite(salary)||salary<=0)continue;
  const existing=uniquePlayers.get(identity);
  if(!existing||Number(player.projection)>Number(existing.projection))uniquePlayers.set(identity,player);
 }
 const ranked=[...uniquePlayers.values()].sort((a,b)=>Number(b.projection)-Number(a.projection));
 const candidateSet=new Map(ranked.slice(0,24).map(player=>[playerIdentity(player),player]));
 for(const player of [...ranked].sort((a,b)=>playerSalary(a)-playerSalary(b)).slice(0,6))candidateSet.set(playerIdentity(player),player);
 const players=[...candidateSet.values()];
 if(players.length<6)return [];
 const results=[];
 for(const captain of players){
  const captainCost=playerSalary(captain)*SHOWDOWN_CAPTAIN_MULTIPLIER;
  if(captainCost>SHOWDOWN_SALARY_CAP)continue;
  const flexPool=players.filter(p=>playerIdentity(p)!==playerIdentity(captain)).sort((a,b)=>b.projection-a.projection);
  const chosen=[];
  const visit=(start,spent,points,hasOpponent)=>{
   if(chosen.length===5){
    if(!hasOpponent)return;
    const roster=[captain,...chosen];
    const lineup={captain,flex:[...chosen],salary:spent,remainingSalary:SHOWDOWN_SALARY_CAP-spent,points:captain.projection*SHOWDOWN_CAPTAIN_MULTIPLIER+points,salaryEstimated:roster.some(player=>player.salaryEstimated)};
    if(isValidShowdownLineup(lineup))results.push(lineup);
    return;
   }
   const needed=5-chosen.length;
   for(let i=start;i<=flexPool.length-needed;i++){
    const player=flexPool[i],cost=playerSalary(player),nextSpent=spent+cost;
    if(nextSpent>SHOWDOWN_SALARY_CAP)continue;
    chosen.push(player);
    visit(i+1,nextSpent,points+Number(player.projection),hasOpponent||!sameTeam(player.team,captain.team));
    chosen.pop();
   }
  };
  visit(0,captainCost,0,false);
 }
 const unique=new Map();
 for(const line of results.sort((a,b)=>b.points-a.points||a.salary-b.salary)){
  const key=[playerIdentity(line.captain),...line.flex.map(playerIdentity).sort()].join("|");
  if(!unique.has(key))unique.set(key,line);
  if(unique.size>=Math.max(count*20,count))break;
 }
 return [...unique.values()].sort((a,b)=>b.points-a.points).slice(0,count);
}
function parseDraftKingsCsv(text){
 const rows=[];let row=[],cell="",quoted=false;
 for(let i=0;i<text.length;i++){
  const code=text.charCodeAt(i),next=text[i+1];
  if(text[i]==='"'&&quoted&&next==='"'){cell+='"';i++;}
  else if(text[i]==='"')quoted=!quoted;
  else if(text[i]===","&&!quoted){row.push(cell);cell="";}
  else if((code===10||code===13)&&!quoted){
   if(code===13&&text.charCodeAt(i+1)===10)i++;
   row.push(cell);if(row.some(v=>String(v).trim()))rows.push(row);row=[];cell="";
  }else cell+=text[i];
 }
 row.push(cell);if(row.some(v=>String(v).trim()))rows.push(row);
 if(rows.length<2)throw new Error("The CSV has no player rows.");
 const headers=rows[0].map(v=>String(v).trim().toLowerCase());
 const col=(...names)=>headers.findIndex(h=>names.includes(h));
 const nameI=col("name","player","displayname","player name");
 const salaryI=col("salary","draftkings salary","dk salary");
 const teamI=col("teamabbrev","team","team abbreviation");
 const idI=col("id","player id","draftkings id");
 if(nameI<0||salaryI<0)throw new Error("CSV must contain Name and Salary columns.");
 const players=rows.slice(1).map(r=>{
  const rawName=String(r[nameI]??"").trim();
  const salary=Number(String(r[salaryI]??"").replace(/[$,]/g,""));
  return {name:rawName.replace(/\s*\(\d+\)\s*$/,"").trim(),salary,team:teamI>=0?String(r[teamI]??"").trim():"",id:idI>=0?String(r[idI]??"").trim():""};
 }).filter(p=>p.name&&Number.isFinite(p.salary)&&p.salary>0);
 if(!players.length)throw new Error("No valid player salaries were found in this CSV.");
 return players;
}
function PlayerLine({player,captain=false}){
 const status=player.injury?.official_status??player.injury?.status??"";
 return <div className="showdown-player"><span className={captain?"captain-chip":""}>{captain?"CPT":"FLEX"}</span><b>{player.name}</b><small>{player.team} · {player.position||"—"}{player.role?" · "+player.role:""}</small><small className="showdown-player-history">L5 {Number(player.last5??0).toFixed(1)} · L10 {Number(player.last10??0).toFixed(1)} · L20 {Number(player.last20??0).toFixed(1)} FP · {player.sampleSize??0} games · {player.confidence??"low"} confidence</small><strong>{player.projection.toFixed(1)} FP{captain?" ×1.5":""}</strong><small className="showdown-player-salary">{playerSalary(player)>0?`${player.salaryEstimated?"~$":"$"}${Math.round(playerSalary(player)).toLocaleString()}${captain?" → "+(player.salaryEstimated?"~$":"$")+Math.round(playerSalary(player)*1.5).toLocaleString()+" CPT":""}`:"DraftKings salary unavailable"}</small><em>{status||player.lineupStatus||"Status unknown"}</em></div>;
}
function formatGameTime(value){
 const date=new Date(value);
 return Number.isNaN(date.getTime())?"Time TBA":date.toLocaleString(undefined,{weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
}
function median(values){
 const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
 if(!sorted.length)return null;
 const middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}
function summarizeMarket(event){
 if(!event)return null;
 const spreads=new Map(),totals=[],moneylines=new Map(),books=new Map();
 for(const book of event.bookmakers??[]){
  if((book.markets??[]).some(m=>["h2h","spreads","totals"].includes(m.key)))books.set(book.key,book.title??book.key);
  for(const market of book.markets??[]){
  if(market.key==="h2h")for(const outcome of market.outcomes??[]){
   if(!Number.isFinite(Number(outcome.price)))continue;
   const team=outcome.name??outcome.description??"Team";
   if(!moneylines.has(team))moneylines.set(team,[]);
   moneylines.get(team).push(Number(outcome.price));
  }
  if(market.key==="spreads")for(const outcome of market.outcomes??[]){
   if(!Number.isFinite(Number(outcome.point)))continue;
   const team=outcome.name??outcome.description??"Team";
   if(!spreads.has(team))spreads.set(team,[]);
   spreads.get(team).push(Number(outcome.point));
  }
  if(market.key==="totals")for(const outcome of market.outcomes??[]){
   if(String(outcome.name).toLowerCase()==="over"&&Number.isFinite(Number(outcome.point)))totals.push(Number(outcome.point));
  }
  }
 }
 return {total:median(totals),spreads:[...spreads].map(([team,values])=>({team,point:median(values)})),moneylines:[...moneylines].map(([team,values])=>({team,price:median(values)})),books:[...books.values()],bookCount:books.size};
}
export default function ShowdownOptimizer(){
 const [sport,setSport]=useState("NBA"),[projectionData,setProjectionData]=useState(null),[ledgerData,setLedgerData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[refresh,setRefresh]=useState(0);
 const [salaryPool,setSalaryPool]=useState(()=>{try{return JSON.parse(localStorage.getItem("parlaycheck-dk-salaries")||"[]");}catch{return [];}});
 const [salaryMeta,setSalaryMeta]=useState(()=>{try{return JSON.parse(localStorage.getItem("parlaycheck-dk-salary-meta")||"null");}catch{return null;}});
 const [salaryError,setSalaryError]=useState("");
 const importSalaryFile=async file=>{
  if(!file)return;
  try{
   const players=parseDraftKingsCsv(await file.text());
   const importedAt=new Date().toISOString();
   setSalaryPool(players);setSalaryMeta({fileName:file.name,importedAt,count:players.length});
   setSalaryError("");
   localStorage.setItem("parlaycheck-dk-salaries",JSON.stringify(players));
   localStorage.setItem("parlaycheck-dk-salary-meta",JSON.stringify({fileName:file.name,importedAt,count:players.length}));
  }catch(e){setSalaryError(e.message);}
 };
 const salaryMap=useMemo(()=>{
  const map=new Map();
  for(const p of salaryPool){
   const key=playerKey(p.name);
   if(key){if(p.team)map.set(key+"|"+teamKey(p.team),p);if(!map.has(key))map.set(key,p);}
  }
  return map;
 },[salaryPool]);
 useEffect(()=>{
  let active=true;setLoading(true);setError("");
  Promise.all([
   fetch("./data/dfs-projections.json?ts="+Date.now()).then(r=>{if(!r.ok)throw new Error("The automatic game research snapshot is not published yet.");return r.json();}),
   fetch("./data/ledger.json?ts="+Date.now()).then(r=>r.ok?r.json():null).catch(()=>null)
  ]).then(([data,ledger])=>{if(active){setProjectionData(data);setLedgerData(ledger);}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[refresh]);
 const sportKey=sport==="NBA"?"basketball_nba":"football_nfl";
 const research=projectionData?.research?.sports?.[sportKey]??{};
 const projectionRows=projectionData?.sports?.[sportKey]??[];
 const injuryRows=research.injuries??[];
 const injuryMap=useMemo(()=>new Map(injuryRows.map(p=>[playerKey(p.player_name),p])),[injuryRows]);
 const projectionMap=useMemo(()=>new Map(projectionRows.map(p=>[playerKey(p.name),p])),[projectionRows]);
 const playerNames=useMemo(()=>{
  const names=new Map();
  for(const bet of [...(ledgerData?.bets??[]),...(ledgerData?.liveBets??[])])for(const leg of bet.legs??[])if(leg.player)names.set(playerKey(leg.player),leg.player);
  for(const player of research.rosters??[])if(player.name)names.set(playerKey(player.name),player.name);
  for(const game of research.lineups??[])for(const team of game.teams??[])for(const player of team.players??[])if(player.player_name)names.set(playerKey(player.player_name),player.player_name);
  return names;
 },[ledgerData,research.rosters,research.lineups]);
 const games=useMemo(()=>{
  const ledgerEvents=(ledgerData?.bets??[]).filter(b=>b.sportKey===sportKey&&b.eventId&&b.homeTeam&&b.awayTeam&&b.commenceTime).map(b=>({id:String(b.eventId),home_team:b.homeTeam,away_team:b.awayTeam,commence_time:b.commenceTime}));
  const sourceEvents=(research.events?.length?research.events:ledgerEvents);
  const events=sourceEvents.filter(e=>{
   const start=Date.parse(e.commence_time);
   return e.id&&Number.isFinite(start)&&start>Date.now()&&start<=Date.now()+72*60*60*1000;
  });
  const lineupGames=research.lineups??[];
  const lineupMap=new Map(lineupGames.map(g=>[String(g.event_id),g]));
  const marketMap=new Map((research.marketEvents??[]).map(e=>[String(e.id),e]));
  return events.sort((a,b)=>Date.parse(a.commence_time)-Date.parse(b.commence_time)).map(event=>{
   const localStart=new Date(event.commence_time);
   const localDate=localStart.getFullYear()+"-"+String(localStart.getMonth()+1).padStart(2,"0")+"-"+String(localStart.getDate()).padStart(2,"0");
   const exact=lineupMap.get(String(event.id));
   const lineupGame=exact??lineupGames.find(g=>{
    if(g.game_date&&g.game_date!==localDate)return false;
    const names=new Set((g.teams??[]).map(t=>norm(t.team)));
    return names.has(norm(event.home_team))&&names.has(norm(event.away_team));
   });
   const market=summarizeMarket(marketMap.get(String(event.id))),pool=[],lineupPlayers=new Map();
   for(const team of lineupGame?.teams??[])for(const player of team.players??[])lineupPlayers.set(playerKey(player.player_name),{...player,team_abbr:team.team_abbr});
   const rosterPool=(research.rosters??[]).filter(p=>[event.home_team,event.away_team].some(name=>sameTeam(name,p.team)));
   const historicalPool=projectionRows.filter(p=>[event.home_team,event.away_team].some(name=>sameTeam(name,p.team)));
   const candidates=[...rosterPool];
   for(const model of historicalPool)if(!candidates.some(p=>playerKey(p.name??p.player_name)===playerKey(model.name)))candidates.push({name:playerNames.get(playerKey(model.name))??model.name,team:model.team,position:"",source:"recent-game-history"});
   for(const team of lineupGame?.teams??[])for(const player of team.players??[])if(!candidates.some(p=>playerKey(p.name??p.player_name)===playerKey(player.player_name)))candidates.push({...player,name:player.player_name,team:team.team,team_abbr:team.team_abbr});
   for(const candidate of candidates){
    const name=candidate.name??candidate.player_name,model=projectionMap.get(playerKey(name));if(!model)continue;
    const lineup=lineupPlayers.get(playerKey(name)),injury=injuryMap.get(playerKey(name))??null;
    const status=String(injury?.official_status??injury?.status??"").toLowerCase();
    const lineupStatus=String(lineup?.status??"").toLowerCase(),role=String(lineup?.role??"").toLowerCase();
    if(["out","inactive","suspended"].includes(status)||lineupStatus==="inactive"||role==="inactive")continue;
    pool.push({id:String(candidate.player_id??candidate.espn_athlete_id??norm(name)),name,team:candidate.team_abbr??lineup?.team_abbr??model.team??"—",position:candidate.position??lineup?.position??"",role:lineup?.role??(candidate.source==="recent-game-history"?"recent history":"roster"),lineupStatus:lineup?.status??(candidate.source==="recent-game-history"?"roster verification pending":"roster"),projection:Number(model.projection),salary:Number((salaryMap.get(playerKey(name)+"|"+teamKey(candidate.team_abbr??candidate.team??model.team??""))??salaryMap.get(playerKey(name)))?.salary??0)>0?Number((salaryMap.get(playerKey(name)+"|"+teamKey(candidate.team_abbr??candidate.team??model.team??""))??salaryMap.get(playerKey(name)))?.salary):estimateDraftKingsSalary(Number(model.projection),sport,candidate.position??lineup?.position,model),salarySource:Number((salaryMap.get(playerKey(name)+"|"+teamKey(candidate.team_abbr??candidate.team??model.team??""))??salaryMap.get(playerKey(name)))?.salary??0)>0?"Official DraftKings CSV":"Estimated from recent DK fantasy points",salaryEstimated:Number((salaryMap.get(playerKey(name)+"|"+teamKey(candidate.team_abbr??candidate.team??model.team??""))??salaryMap.get(playerKey(name)))?.salary??0)<=0,last5:model.last5,last10:model.last10,last20:model.last20,sampleSize:model.sampleSize,confidence:model.confidence,injury});
   }
   return {...event,lineupGame,market,pool,lineups:bestProjectionLineups(pool,1)};
  });
 },[research.events,research.lineups,research.marketEvents,research.rosters,projectionMap,injuryMap,playerNames,ledgerData,sportKey,salaryMap]);
 const available=games.filter(g=>g.lineupGame).length,projected=games.filter(g=>g.lineups.length>0).length;
 const latestEngineRun=ledgerData?.runs?.at(-1);
 const quotaBlocked=Object.values(latestEngineRun?.sports??{}).some(s=>s.skipped&&/daily_limit_exceeded|daily request limit reached/i.test(String(s.error??"")));
 const quotaNotice=quotaBlocked?"The odds provider reached its free daily limit. ESPN schedules and rosters continue refreshing, but sportsbook prices are paused until reset; older prices are not treated as current picks.":(research.errors??[]).some(e=>/daily_limit_exceeded|daily request limit reached/i.test(String(e)))?"Some research feeds have reached the free daily request limit. Cached player history is retained, and the provider will be retried after reset.":"";
 return <section className="showdown-page">
  <div className="showdown-hero"><div><div className="eyebrow">DRAFTKINGS · CAPTAIN MODE</div><h1>Showdown <em>Optimizer</em></h1><p>Every upcoming game is discovered automatically. Player logs, starters, injuries and recent DraftKings-scoring production are combined to rank Captain + FLEX combinations.</p></div><div className="showdown-cap"><small>DRAFTKINGS SHOWDOWN CAP</small><b>$50,000</b><small>Exactly 6 players · 1 CPT + 5 FLEX · CPT salary ×1.5</small></div></div>
  <div className="showdown-tabs"><button className={sport==="NBA"?"active":""} onClick={()=>setSport("NBA")}>NBA SHOWDOWN</button><button className={sport==="NFL"?"active":""} onClick={()=>setSport("NFL")}>NFL SHOWDOWN</button></div>
  <div className="showdown-import showdown-auto"><div><div className="eyebrow">DRAFTKINGS SALARY ESTIMATES</div><h2>Automatic player-cost estimates</h2><p>Estimated salaries are calculated from recent DraftKings fantasy-point production and player position. Import an official slate CSV at any time to replace estimates with exact prices. Captain salary is always 1.5× the base FLEX salary.</p><div className="file-loaded">{salaryMeta?`${salaryMeta.count} salaries loaded · ${salaryMeta.fileName} · ${new Date(salaryMeta.importedAt).toLocaleString()}`:"Using automatic estimates; no official slate CSV imported."}</div>{salaryError&&<div className="showdown-source-warning">{salaryError}</div>}</div><label className="upload-slate">Import salary CSV<input type="file" accept=".csv,text/csv" onChange={e=>importSalaryFile(e.target.files?.[0])}/></label><button className="upload-slate" onClick={()=>setRefresh(v=>v+1)}>Refresh research</button></div>
  {quotaNotice&&<div className="showdown-source-warning">{quotaNotice}</div>}
  <div className="showdown-status-grid"><div><span>Upcoming games</span><b>{games.length}</b></div><div><span>Lineups published</span><b>{available}</b></div><div><span>Games with estimated lineups</span><b>{projected}</b></div><div><span>Research refreshed</span><b>{(research.espnFetchedAt??research.fetchedAt)?new Date(research.espnFetchedAt??research.fetchedAt).toLocaleString():"Waiting"}</b></div></div>
  {loading&&<div className="empty">Loading automatic {sport} game research…</div>}
  {!loading&&error&&<div className="empty error"><b>Research feed unavailable</b><p>{error}</p></div>}
  {!loading&&!error&&games.length===0&&<div className="empty"><b>No upcoming {sport} games were returned.</b><p>The page checks the live schedule feed automatically. Try refreshing the research snapshot shortly.</p></div>}
  {!loading&&games.map(game=><article className="showdown-game-card" key={game.id}>
   <div className="showdown-game-title"><div><div className="eyebrow">{sport} · GAME {game.id}</div><h2>{game.away_team} <span>@</span> {game.home_team}</h2><p>{formatGameTime(game.commence_time)}{game.market?.total!==null&&game.market?.total!==undefined?" · Total "+game.market.total.toFixed(1):""}</p>{game.market?.moneylines?.length>0&&<small className="showdown-market-spread">Moneyline consensus: {game.market.moneylines.map(s=>s.team+" "+(s.price>0?"+":"")+Math.round(s.price)).join(" · ")}</small>}{game.market?.spreads?.length>0&&<small className="showdown-market-spread">Consensus spread: {game.market.spreads.map(s=>s.team+" "+(s.point>0?"+":"")+s.point.toFixed(1)).join(" · ")}</small>}{game.market?.bookCount>0&&<small className="showdown-market-sources">Compared {game.market.bookCount} books: {game.market.books.join(" · ")}</small>}</div><div className="showdown-game-state">{game.lineupGame?(game.lineupGame.teams??[]).every(t=>(t.status??"").toLowerCase()==="confirmed")?"LINEUPS CONFIRMED":"LINEUPS EXPECTED":game.pool.length?(research.rosters?.length?"ACTIVE ROSTERS · STARTERS PENDING":"RECENT PLAYER DATA · STARTERS PENDING"):"ROSTER DATA PENDING"}</div></div>
    {game.lineups.filter(isValidShowdownLineup).length>0
     ? <div className="showdown-game-results">
        <div className="showdown-game-summary"><b>Exactly 6 picks · 1 Captain + 5 Flex</b><span>{game.lineupGame?"Official lineup feed · captain receives 1.5×":research.rosters?.length?"Active roster projection · starter roles not confirmed":"Recent game-log projection · roster verification pending"} · {game.lineups[0].salaryEstimated?"estimated DraftKings salaries":"official DraftKings salaries"}</span></div>
        {game.lineups.filter(isValidShowdownLineup).slice(0,1).map((line,i)=><div className="showdown-lineup" key={line.captain.id+"-"+i}>
         <div className="showdown-lineup-head"><div><span>PROJECTION {String(i+1).padStart(2,"0")}</span><h3>{line.captain.name} · CAPTAIN</h3></div><div><b>{line.points.toFixed(1)}</b><small>PROJECTED DK POINTS</small><small>${line.salaryEstimated?"~":""}${Math.round(line.salary).toLocaleString()} / $50,000 estimated cap · ~${Math.round(line.remainingSalary).toLocaleString()} remaining</small></div></div>
         <div className="showdown-roster"><PlayerLine player={line.captain} captain/>{line.flex.slice(0,5).map(p=><PlayerLine key={p.id} player={p}/>)}</div>
        </div>)}
       </div>
     : <div className="showdown-game-wait">{game.pool.length>=6?"No valid six-player lineup was found under the current salary and roster constraints. No extra player list is displayed.":game.pool.length?"Fewer than six verified player projections are available. No incomplete lineup is displayed.":"No verified player projections are available for this matchup yet."}</div>}
  </article>)}
  <div className="showdown-method"><b>How lineups are ranked</b><span>50% weighted L5 + 30% weighted L10 + 20% weighted L20</span><small>DraftKings scoring is applied to actual player game logs. Out/inactive players are removed. Players without at least six completed games are excluded. NBA and NFL active rosters and recent-game-history players are researched automatically before official starters post; confirmed lineup roles replace roster-only status when available. Captain salary is calculated at exactly 1.5× the estimated or imported base FLEX salary. Each displayed lineup is validated as exactly six unique players (one Captain and five FLEX), with the Captain charged 1.5× and the estimated total checked against the $50,000 cap. Salary estimates use position-specific DraftKings fantasy-point-to-salary curves; they are approximations, not official slate prices. Import the slate CSV to replace estimates with exact salaries.</small></div>
  <div className="showdown-disclaimer">These are model projections, not guaranteed winners. Review late injury news and DraftKings' actual player pool before entering a contest. Estimated salaries can differ from the official DraftKings slate. Verify the actual salary cap total in DraftKings before entering a contest.</div>
 </section>;
}
