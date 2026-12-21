import fs from "node:fs/promises";

const API="https://api.prop-line.com/v1";
const STAKE=5;
const MAX_AGE_SECONDS=15*60;
const MAX_LIVE_AGE_SECONDS=600;
const SPORT_CONFIG={
  basketball_nba:{label:"NBA",markets:["player_points","player_rebounds","player_assists","player_threes","player_steals","player_blocks","player_turnovers","player_points_rebounds_assists","player_blocks_steals"]},
  football_nfl:{label:"NFL",markets:["player_pass_yds","player_pass_tds","player_pass_completions","player_rush_yds","player_rush_tds","player_reception_yds","player_receptions","player_reception_tds","player_pass_interceptions","player_pass_attempts","player_longest_completion","player_rush_attempts","player_rush_longest","player_reception_longest","player_pass_rush_yds","player_rush_reception_yds","player_sacks","player_field_goals_made","player_extra_points_made","player_fumbles_lost","player_kicking_points"]}
};
const ALLOWED_BOOKS=new Set(["draftkings","fanduel","betmgm","betrivers","bovada","pinnacle"]);
const STAT_ALIASES={
  player_points:["points"], player_rebounds:["rebounds"], player_assists:["assists"],
  player_threes:["three_pointers_made","three_pointers","threes"], player_steals:["steals"],
  player_blocks:["blocks"], player_turnovers:["turnovers"],
  player_points_rebounds_assists:["points_rebounds_assists","pra"],
  player_pass_yds:["passing_yards","pass_yds"], player_pass_tds:["passing_tds"],
  player_pass_completions:["passing_completions"], player_rush_yds:["rushing_yards","rush_yds"],
  player_rush_tds:["rushing_tds"], player_reception_yds:["receiving_yards","reception_yds"],
  player_receptions:["receptions"], player_reception_tds:["receiving_tds"],
  player_pass_interceptions:["interceptions"], player_pass_attempts:["passing_attempts"],
  player_longest_completion:["longest_completion"], player_rush_attempts:["rushing_attempts"],
  player_rush_longest:["longest_rush"], player_reception_longest:["longest_reception"],
  player_pass_rush_yds:["pass_rush_yds"], player_rush_reception_yds:["rush_reception_yds"],
  player_sacks:["sacks"], player_field_goals_made:["field_goals_made"],
  player_extra_points_made:["extra_points_made"], player_fumbles_lost:["fumbles_lost"],
  player_kicking_points:["kicking_points"]
};
const STAT_LABELS={player_points:"points",player_rebounds:"rebounds",player_assists:"assists",player_threes:"three-pointers made",player_steals:"steals",player_blocks:"blocks",player_turnovers:"turnovers",player_points_rebounds_assists:"points + rebounds + assists",player_pass_yds:"passing yards",player_pass_tds:"passing touchdowns",player_pass_completions:"pass completions",player_rush_yds:"rushing yards",player_rush_tds:"rushing touchdowns",player_reception_yds:"receiving yards",player_receptions:"receptions",player_reception_tds:"receiving touchdowns",player_pass_interceptions:"interceptions",player_pass_attempts:"pass attempts",player_longest_completion:"longest completion (yards)",player_rush_attempts:"rush attempts",player_rush_longest:"longest rush (yards)",player_reception_longest:"longest reception (yards)",player_pass_rush_yds:"passing + rushing yards",player_rush_reception_yds:"rushing + receiving yards",player_sacks:"sacks",player_field_goals_made:"field goals made",player_extra_points_made:"extra points made",player_fumbles_lost:"fumbles lost",player_kicking_points:"kicking points",player_blocks_steals:"blocks + steals"};

const MARKET_STAT={player_points:"points",player_rebounds:"rebounds",player_assists:"assists",player_threes:"threes",player_steals:"steals",player_blocks:"blocks",player_turnovers:"turnovers",player_points_rebounds_assists:"points_rebounds_assists",player_blocks_steals:null,player_pass_yds:"passing_yards",player_pass_tds:"passing_tds",player_pass_completions:"passing_completions",player_rush_yds:"rushing_yards",player_rush_tds:"rushing_tds",player_reception_yds:"receiving_yards",player_receptions:"receptions",player_reception_tds:"receiving_tds",player_pass_interceptions:"interceptions",player_pass_attempts:"passing_attempts",player_longest_completion:"longest_completion",player_rush_attempts:"rushing_attempts",player_rush_longest:"longest_rush",player_reception_longest:"longest_reception",player_pass_rush_yds:"pass_rush_yds",player_rush_reception_yds:"rush_reception_yds",player_sacks:"sacks",player_field_goals_made:"field_goals_made",player_extra_points_made:"extra_points_made",player_fumbles_lost:"fumbles_lost",player_kicking_points:"kicking_points"};
function statFromGame(game,market){const s=game?.stats??{};if(market==="player_blocks_steals")return Number(s.blocks??0)+Number(s.steals??0);if(s[MARKET_STAT[market]]!==undefined)return Number(s[MARKET_STAT[market]]);for(const key of (STAT_ALIASES[market]??[])){if(s[key]!==undefined)return Number(s[key]);}return null;}
function weightedMean(values){const valid=values.filter(Number.isFinite);if(!valid.length)return null;let total=0,weight=0;valid.forEach((v,i)=>{const w=Math.pow(.92,i);total+=v*w;weight+=w;});return total/weight;}
function logisticProbability(z){return 1/(1+Math.exp(-1.7*z));}
function liveElapsedFraction(sportKey,score){
 const periodMatch=String(score?.period??"1").match(/\d+/);
 const period=periodMatch?Number(periodMatch[0]):NaN;
 const clock=String(score?.clock??"");
 const match=clock.match(/(\d+):(\d{2})/);
 if(!Number.isFinite(period)||!match)return null;
 const remaining=Number(match[1])+Number(match[2])/60;
 const quarterLength=15,totalLength=sportKey==="basketball_nba"?48:60;
 let elapsed;
 if(sportKey==="basketball_nba")elapsed=(Math.min(period-1,4)*12)+(12-Math.min(12,remaining));
 else elapsed=(Math.min(period-1,4)*quarterLength)+(quarterLength-Math.min(quarterLength,remaining));
 if(!Number.isFinite(elapsed))return null;
 return Math.max(.03,Math.min(.97,elapsed/totalLength));
}
function liveStatForLeg(leg,liveStats){
 const rows=liveStats.filter(row=>(leg.playerId&&row.player_id?leg.playerId===row.player_id:normalize(row.player_name)===normalize(leg.player)));
 if(leg.market==="player_blocks_steals"){
  const b=rows.find(row=>normalize(row.stat_type)==="blocks"),s=rows.find(row=>normalize(row.stat_type)==="steals");
  return b&&s?Number(b.stat_value)+Number(s.stat_value):null;
 }
 const aliases=STAT_ALIASES[leg.market]??[];
 const row=rows.find(item=>aliases.includes(normalize(item.stat_type)));
 return row?Number(row.stat_value):null;
}
const MAX_PLAYER_GAME_LOG_REQUESTS_PER_RUN=12;
let playerGameLogRequestsThisRun=0;
async function playerGames(sportKey,player,cache,key){const cacheKey=sportKey+":"+normalize(player),cached=cache[cacheKey];if(cached&&Date.now()-Date.parse(cached.fetchedAt)<12*60*60*1000){cached.playerName??=player;return cached.games??[];}if(playerGameLogRequestsThisRun>=MAX_PLAYER_GAME_LOG_REQUESTS_PER_RUN)return [];playerGameLogRequestsThisRun++;const path="/sports/"+sportKey+"/players/"+encodeURIComponent(player)+"/games?limit=20";try{const {data}=await api(path,key);const games=Array.isArray(data.games)?data.games.filter(g=>g.status==="final"&&g.stats&&typeof g.stats==="object"):[];cache[cacheKey]={fetchedAt:now(),playerName:data.player_name??player,games};return games;}catch(error){cache[cacheKey]={fetchedAt:new Date(Date.now()-7*60*60*1000).toISOString(),games:[],error:error.message};return [];}}
async function projectCandidate(candidate,sportKey,homeTeam,awayTeam,cache,key){
 const games=await playerGames(sportKey,candidate.player,cache,key);
 const rows=games.map(g=>({game:g,value:statFromGame(g,candidate.market)})).filter(x=>Number.isFinite(x.value));
 if(rows.length<6)return null;
 const values=rows.map(x=>x.value),a5=weightedMean(values.slice(0,5)),a10=weightedMean(values.slice(0,10)),a20=weightedMean(values.slice(0,20));
 if(a5===null||a10===null||a20===null)return null;
 let projection=.50*a5+.30*a10+.20*a20;
 const minutes=rows.map(x=>Number(x.game.stats?.minutes)).filter(Number.isFinite);
 if(minutes.length>=8){const m5=weightedMean(minutes.slice(0,5)),m20=weightedMean(minutes.slice(0,20));if(m5>0&&m20>0)projection*=Math.max(.85,Math.min(1.15,m5/m20));}
 const playerTeam=rows[0]?.game.player_team,opponent=normalize(playerTeam)===normalize(homeTeam)?awayTeam:homeTeam;
 const h2h=rows.filter(x=>normalize(x.game.opponent)===normalize(opponent));
 if(h2h.length>=3)projection=.85*projection+.15*weightedMean(h2h.map(x=>x.value));
 const sd=Math.sqrt(values.reduce((sum,v)=>sum+(v-a20)**2,0)/values.length)||1;
 const z=(projection-candidate.point)/Math.max(sd,.5),pOver=logisticProbability(z);
 const historicalOver=(values.reduce((n,v,i)=>n+(v>candidate.point?Math.pow(.92,i):0),0)+2.5)/(values.reduce((n,v,i)=>n+Math.pow(.92,i),0)+5);
 const overProb=.65*historicalOver+.35*pOver,side=projection>=candidate.point?"Over":"Under",probability=side==="Over"?overProb:1-overProb;
 if(probability<.52)return null;
 const priceKey=side==="Over"?"overPrice":"underPrice";
 const best=[...(candidate.quotes??[])].sort((a,b)=>americanToDecimal(b[priceKey])-americanToDecimal(a[priceKey]))[0];
 if(!best||!Number.isFinite(best[priceKey])||Math.abs(best[priceKey])>500)return null;
 candidate.side=side;candidate.price=best[priceKey];candidate.bookmaker=best.book;candidate.bookTitle=best.bookTitle;
 candidate.projectedStat=Number(projection.toFixed(1));candidate.probability=probability;candidate.rawProbability=probability;
 candidate.expectedValue=probability*americanToDecimal(candidate.price)-1;
 candidate.id=[candidate.market,normalize(candidate.player),candidate.point,side].join(":");
 candidate.aiProjection={method:"weighted_recent_box_score_model_v1",sampleSize:rows.length,last5:Number(a5.toFixed(1)),last10:Number(a10.toFixed(1)),last20:Number(a20.toFixed(1)),opponentGames:h2h.length,confidence:rows.length>=15?"medium":"low",updatedAt:now()};
 delete candidate.quotes;
 return candidate;
}
async function applyPlayerModel(candidates,sportKey,homeTeam,awayTeam,cache,key){
 const out=[];
 // Keep within the free provider's five-requests-per-second sustained limit.
 for(let i=0;i<candidates.length;i+=5){
  const batch=await Promise.all(candidates.slice(i,i+5).map(candidate=>projectCandidate(candidate,sportKey,homeTeam,awayTeam,cache,key)));
  out.push(...batch.filter(Boolean));
 }
 return out.sort((a,b)=>b.probability-a.probability||b.expectedValue-a.expectedValue);
}

const now=()=>new Date().toISOString();
const normalize=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const americanToDecimal=p=>p>0?1+p/100:1+100/Math.abs(p);
const implied=p=>p>0?100/(p+100):Math.abs(p)/(Math.abs(p)+100);
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor((s.length-1)/2)]:null;};
const safeArray=x=>Array.isArray(x)?x:Array.isArray(x?.events)?x.events:Array.isArray(x?.data)?x.data:[];

function numStat(stats,...keys){for(const key of keys){const n=Number(stats?.[key]);if(Number.isFinite(n))return n;}return 0;}
function draftKingsFantasyPoints(game,sportKey){
 const s=game?.stats??{};
 if(sportKey==="basketball_nba"){
  const pts=numStat(s,"points"),reb=numStat(s,"rebounds"),ast=numStat(s,"assists"),stl=numStat(s,"steals"),blk=numStat(s,"blocks"),tov=numStat(s,"turnovers"),threes=numStat(s,"three_pointers_made","three_pointers","threes");
  const categories=[pts,reb,ast,blk,stl].filter(v=>v>=10).length;
  return pts+.5*threes+1.25*reb+1.5*ast+2*stl+2*blk-.5*tov+(categories>=3?3:categories>=2?1.5:0);
 }
 const passYds=numStat(s,"passing_yards","pass_yds"),passTd=numStat(s,"passing_tds","passing_touchdowns"),ints=numStat(s,"interceptions"),rushYds=numStat(s,"rushing_yards","rush_yds"),rushTd=numStat(s,"rushing_tds"),recYds=numStat(s,"receiving_yards","reception_yds"),rec=numStat(s,"receptions"),recTd=numStat(s,"receiving_tds"),fum=numStat(s,"fumbles_lost");
 return passYds*.04+passTd*4-ints+rushYds*.1+rushTd*6+recYds*.1+rec+recTd*6-fum+(passYds>=300?3:0)+(rushYds>=100?3:0)+(recYds>=100?3:0);
}
async function fetchDfsResearch(key,cache,remainingQuota=0){
 const path="public/data/dfs-projections.json";
 let previousResearch=null;
 try{
  const previous=JSON.parse(await fs.readFile(path,"utf8"));
  previousResearch=previous.research??null;
  const age=Date.now()-Date.parse(previous?.research?.fetchedAt??"");
  const researchErrors=Object.values(previous.research?.sports??{}).flatMap(s=>s.errors??[]);
  const quotaBlocked=researchErrors.some(e=>/daily_limit_exceeded|daily request limit reached/i.test(String(e)));
  for(const sport of Object.values(previous.research?.sports??{})){
   sport.errors=(sport.errors??[]).map(e=>String(e).includes("daily_limit_exceeded")?"Free provider daily request limit reached; retry after UTC reset.":String(e).replace(/([?&]email=)[^&\\s"]+/gi,"$1redacted").slice(0,180));
  }
  const nextUtcReset=Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),new Date().getUTCDate()+1);
  const complete=["basketball_nba","football_nfl"].every(k=>Array.isArray(previous.research?.sports?.[k]?.events)&&Array.isArray(previous.research?.sports?.[k]?.lineups)&&Array.isArray(previous.research?.sports?.[k]?.marketEvents));
  if(complete&&((Number.isFinite(age)&&age>=0&&age<12*60*60*1000)||(quotaBlocked&&Date.now()<nextUtcReset)||Number(remainingQuota)<150))return previous.research;
 }catch{}
 const sports={};
 const sourceResults=await Promise.all(Object.keys(SPORT_CONFIG).map(async sportKey=>({
  sportKey,
  results:await Promise.allSettled([
   api("/sports/"+sportKey+"/injuries",key),
   api("/sports/"+sportKey+"/lineups",key),
   api("/sports/"+sportKey+"/events",key),
   api("/sports/"+sportKey+"/odds?markets=h2h,spreads,totals&bookmakers=draftkings,fanduel,betmgm,betrivers,bovada,pinnacle,unibet,ballybet,betparx,polymarket_us",key),
   api("/sports/"+sportKey+"/players/ids",key)
  ])
 })));
 for(const {sportKey,results} of sourceResults){
  const [injuryResult,lineupResult,eventResult,marketResult,rosterResult]=results;
  const previousSport=previousResearch?.sports?.[sportKey]??{};
  const quotaError=result=>result.status==="rejected"&&/daily_limit_exceeded/i.test(String(result.reason?.message??""));
  const injuries=injuryResult.status==="fulfilled"?(injuryResult.value.data.players??[]):(quotaError(injuryResult)?previousSport.injuries??[]:[]);
  const games=lineupResult.status==="fulfilled"?(lineupResult.value.data.games??[]):(quotaError(lineupResult)?previousSport.lineups??[]:[]);
  const events=eventResult.status==="fulfilled"?safeArray(eventResult.value.data):(quotaError(eventResult)?previousSport.events??[]:[]);
  const marketEvents=marketResult.status==="fulfilled"?normalizeOddsRows(marketResult.value.data):(quotaError(marketResult)?previousSport.marketEvents??[]:[]);
  const rosterPayload=rosterResult.status==="fulfilled"?rosterResult.value.data:[];
  const freshRosters=Array.isArray(rosterPayload)?rosterPayload:(Array.isArray(rosterPayload?.players)?rosterPayload.players:(Array.isArray(rosterPayload?.data?.players)?rosterPayload.data.players:safeArray(rosterPayload)));
  const rosters=rosterResult.status==="fulfilled"?freshRosters:(quotaError(rosterResult)?previousSport.rosters??[]:[]);
  for(const player of rosters){const entry=cache[sportKey+":"+normalize(player.name)];if(entry)entry.playerName??=player.name;}
  for(const game of games)for(const team of game.teams??[])for(const player of team.players??[]){const entry=cache[sportKey+":"+normalize(player.player_name)];if(entry)entry.playerName??=player.player_name;}
  const seen=new Set(),eligible=[];
  const addPlayer=name=>{const playerName=String(name??"").trim(),keyName=normalize(playerName);if(playerName&&keyName&&!seen.has(keyName)){seen.add(keyName);eligible.push(playerName);}};
  const upcoming=events.filter(e=>Date.parse(e.commence_time)>Date.now()&&Date.parse(e.commence_time)<=Date.now()+48*60*60*1000);
  const matchingLineups=games.filter(game=>upcoming.some(event=>{
   if(String(game.event_id)===String(event.id))return true;
   const teams=new Set((game.teams??[]).map(team=>normalize(team.team)));
   return teams.has(normalize(event.home_team))&&teams.has(normalize(event.away_team));
  }));
  for(const game of matchingLineups)for(const team of game.teams??[])for(const player of team.players??[]){
   const role=String(player.role??"").toLowerCase(),position=String(player.position??"").toUpperCase();
   const relevant=sportKey==="basketball_nba"?role==="starter":["QB","RB","WR","TE","K"].includes(position)&&role!=="inactive";
   if(relevant)addPlayer(player.player_name);
  }
  const perPosition=sportKey==="football_nfl"?{QB:1,RB:2,WR:3,TE:2,K:1}:{};
  for(const event of upcoming)for(const teamName of [event.home_team,event.away_team]){
   let teamPlayers=rosters.filter(p=>normalize(p.team)===normalize(teamName));
   teamPlayers.sort((a,b)=>Number(Boolean(cache[sportKey+":"+normalize(b.name)]))-Number(Boolean(cache[sportKey+":"+normalize(a.name)])));
   if(sportKey==="basketball_nba"){
    for(const player of teamPlayers.slice(0,5))addPlayer(player.name);
   }else{
    for(const [position,limit] of Object.entries(perPosition)){
     for(const player of teamPlayers.filter(p=>String(p.position??"").toUpperCase()===position).slice(0,limit))addPlayer(player.name);
    }
   }
  }
  // Player game logs are already fetched by the main forecast engine. Do not spend the remaining free API quota duplicating them here.
  const playerLogsWarmed=0;
  sports[sportKey]={
   injurySource:"ESPN injury feed; NBA rows also include official NBA designations",
   injuries,lineups:games,events,marketEvents,rosters,
   injuryFetchedAt:injuryResult.status==="fulfilled"?now():null,
   lineupFetchedAt:lineupResult.status==="fulfilled"?now():null,
   eventsFetchedAt:eventResult.status==="fulfilled"?now():null,
   marketContextFetchedAt:marketResult.status==="fulfilled"?now():null,
   rosterFetchedAt:rosterResult.status==="fulfilled"?now():null,
   playerLogsWarmed,
   errors:[
    ...(injuryResult.status==="rejected"?[quotaError(injuryResult)?"Free provider daily request limit reached; using last available injury report.":"Injury feed unavailable."]:[]),
    ...(lineupResult.status==="rejected"?[quotaError(lineupResult)?"Free provider daily request limit reached; using last available lineups.":"Lineup feed unavailable."]:[]),
    ...(eventResult.status==="rejected"?[quotaError(eventResult)?"Free provider daily request limit reached; using last available schedule.":"Schedule feed unavailable."]:[]),
    ...(marketResult.status==="rejected"?[quotaError(marketResult)?"Free provider daily request limit reached; using last available game markets.":"Game market context unavailable."]:[]),
    ...(rosterResult.status==="rejected"?[quotaError(rosterResult)?"Free provider daily request limit reached; using last available active rosters.":"Active roster feed unavailable."]:[])
   ]
  };
 }
 return {fetchedAt:now(),provider:"PropLine free research feeds",sports};
}

async function fetchEspnFallback(sportKey,previousSport={}){
 const config=sportKey==="basketball_nba"?{sport:"basketball",league:"nba"}:{sport:"football",league:"nfl"};
 const base="https://site.api.espn.com/apis/site/v2/sports/"+config.sport+"/"+config.league;
 const dateKeys=[];
 for(let offset=0;offset<3;offset++){const d=new Date(Date.now()+offset*86400000);dateKeys.push(d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0"));}
 const responses=await Promise.allSettled(dateKeys.map(async date=>{
  const response=await fetch(base+"/scoreboard?dates="+date+"&limit=100",{headers:{Accept:"application/json","User-Agent":"ParlayCheck-free-research/1.0"},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("ESPN scoreboard HTTP "+response.status);
  return response.json();
 }));
 const eventsById=new Map();
 for(const result of responses)if(result.status==="fulfilled"){
  for(const event of result.value.events??[]){
   const competition=event.competitions?.[0],competitors=competition?.competitors??[];
   const home=competitors.find(team=>team.homeAway==="home"),away=competitors.find(team=>team.homeAway==="away");
   const homeName=home?.team?.displayName,awayName=away?.team?.displayName,commence=event.date??competition?.date;
   if(!event.id||!homeName||!awayName||!commence)continue;
   eventsById.set(String(event.id),{id:String(event.id),espnId:String(event.id),home_team:homeName,away_team:awayName,commence_time:commence,source:"ESPN public scoreboard",status:event.status?.type?.name??null});
  }
 }
 const events=[...eventsById.values()].sort((a,b)=>Date.parse(a.commence_time)-Date.parse(b.commence_time));
 const target=events.filter(event=>Date.parse(event.commence_time)>Date.now()-2*60*60*1000&&Date.parse(event.commence_time)<=Date.now()+48*60*60*1000);
 const rosterCache={...(previousSport.espnRosterCache??{})};
 const teams=new Map();
 for(const event of target){
  const result=responses.find(x=>x.status==="fulfilled"&&(x.value.events??[]).some(e=>String(e.id)===event.id));
  const sourceEvent=result?.value.events?.find(e=>String(e.id)===event.id);
  for(const competitor of sourceEvent?.competitions?.[0]?.competitors??[]){
   const team=competitor.team;
   if(team?.id&&team?.displayName)teams.set(String(team.id),team.displayName);
  }
 }
 const rosterResults=await Promise.allSettled([...teams].map(async([teamId,teamName])=>{
  const cached=rosterCache[teamId];
  if(cached?.fetchedAt&&Date.now()-Date.parse(cached.fetchedAt)<24*60*60*1000)return cached;
  const response=await fetch(base+"/teams/"+encodeURIComponent(teamId)+"/roster",{headers:{Accept:"application/json","User-Agent":"ParlayCheck-free-research/1.0"},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("ESPN roster "+teamName+" HTTP "+response.status);
  const payload=await response.json();
  const groups=Array.isArray(payload.athletes)?payload.athletes:[];
  const athletes=groups.flatMap(group=>Array.isArray(group.items)?group.items:[group]).filter(player=>player&&player.id);
  const players=athletes.map(player=>({
   name:player.fullName??player.displayName??[player.firstName,player.lastName].filter(Boolean).join(" "),
   player_name:player.fullName??player.displayName??[player.firstName,player.lastName].filter(Boolean).join(" "),
   player_id:"espn:"+String(player.id),espn_athlete_id:String(player.id),
   team:teamName,team_abbr:null,position:player.position?.abbreviation??"",
   status:player.status?.type??player.status?.name??"active",
   role:"roster",source:"ESPN public roster"
  })).filter(player=>player.name);
  return {fetchedAt:now(),team:teamName,players};
 }));
 const rosterErrors=[];
 rosterResults.forEach((result,index)=>{
  const teamId=[...teams.keys()][index];
  if(result.status==="fulfilled")rosterCache[teamId]=result.value;
  else rosterErrors.push(String(result.reason?.message??result.reason).slice(0,180));
 });
 const rosters=Object.values(rosterCache).flatMap(entry=>entry.players??[]);
 return {events,rosters,rosterCache,fetchedAt:now(),errors:[...responses.filter(x=>x.status==="rejected").map(x=>String(x.reason?.message??x.reason).slice(0,180)),...rosterErrors]};
}

function buildDfsProjectionSnapshot(cache,research=null,previous=null){
 const sports={};
 for(const sportKey of Object.keys(SPORT_CONFIG)){
  const players=[];
  for(const [cacheKey,entry] of Object.entries(cache??{})){
   if(!cacheKey.startsWith(sportKey+":"))continue;
   const games=(entry.games??[]).filter(g=>g.status==="final"&&g.stats&&typeof g.stats==="object");
   const rows=games.map(g=>({game:g,fp:draftKingsFantasyPoints(g,sportKey)})).filter(x=>Number.isFinite(x.fp));
   if(rows.length<6)continue;
   const values=rows.map(x=>x.fp),a5=weightedMean(values.slice(0,5)),a10=weightedMean(values.slice(0,10)),a20=weightedMean(values.slice(0,20));
   if(a5===null||a10===null||a20===null)continue;
   const projection=.5*a5+.3*a10+.2*a20;
   players.push({name:entry.playerName??rows[0].game.player_name??cacheKey.slice(sportKey.length+1),team:rows[0].game.player_team??null,opponent:rows[0].game.opponent??null,projection:Number(projection.toFixed(2)),last5:Number(a5.toFixed(2)),last10:Number(a10.toFixed(2)),last20:Number(a20.toFixed(2)),sampleSize:rows.length,confidence:rows.length>=15?"medium":"low",updatedAt:entry.fetchedAt??null,method:"DK scoring applied to official PropLine game logs"});
  }
  const merged=new Map();
  for(const player of previous?.sports?.[sportKey]??[]){
   const age=Date.now()-Date.parse(player.updatedAt??"");
   if(player.name&&Number.isFinite(Number(player.projection))&&Number.isFinite(age)&&age>=0&&age<=14*24*60*60*1000)merged.set(normalize(player.name),player);
  }
  for(const player of players)merged.set(normalize(player.name),player);
  const rosterByName=new Map((research?.sports?.[sportKey]?.rosters??[]).map(p=>[normalize(p.name),p]));
  sports[sportKey]=[...merged.values()].map(player=>{
   const roster=rosterByName.get(normalize(player.name));
   return roster?.team?{...player,team:roster.team,teamAbbr:roster.team_abbr??player.teamAbbr}:player;
  }).sort((a,b)=>Number(b.updatedAt?Date.parse(b.updatedAt):0)-Number(a.updatedAt?Date.parse(a.updatedAt):0));
 }
 return {generatedAt:now(),source:"PropLine player game logs; DraftKings scoring rules; recent verified snapshot retained during provider outages",scoringVersion:"draftkings-showdown-v1",research,sports};
}

async function api(path,key){
  const r=await fetch(API+path,{headers:{"X-API-Key":key,"Accept":"application/json","Accept-Encoding":"gzip"},signal:AbortSignal.timeout(12000)});
  if(!r.ok){const body=await r.text();let code="";try{const parsed=JSON.parse(body);code=parsed?.detail?.error??parsed?.error??"";}catch{}throw new Error("PropLine "+r.status+(code?": "+code:" request failed"));}
  return {data:await r.json(),headers:r.headers};
}
function normalizeOddsRows(payload){
  const rows=safeArray(payload);
  if(rows.length)return rows;
  return payload&&typeof payload==="object"&&payload.id?[payload]:[];
}
function buildCandidates(event,sportKey,adjustments={},mode="pregame"){
  const liveOnly=mode==="live";
  const cfg=SPORT_CONFIG[sportKey], groups=new Map();
  for(const book of event.bookmakers??[]){
    if(!ALLOWED_BOOKS.has(book.key))continue;
    if(liveOnly&&book.pregame_only===true)continue;
    for(const market of book.markets??[]){
      if(!cfg.markets.includes(market.key))continue;
      if(market.period!=null)continue;
      const outcomes=market.outcomes??[];
      const pairs=new Map();
      for(const o of outcomes){
        if(!["Over","Under"].includes(o.name)||!Number.isFinite(Number(o.point))||!Number.isFinite(Number(o.price)))continue;
        const seenAt=o.last_seen_at??o.last_update??market.last_update??null;
        const marketUpdate=market.last_update??o.last_update??null;
        if(liveOnly&&(!seenAt||!Number.isFinite(Date.parse(seenAt))||Date.parse(seenAt)<Date.parse(event.commence_time)||(marketUpdate&&Date.parse(seenAt)<Date.parse(marketUpdate))))continue;
        const player=String(o.description??"").replace(/\s*\([^)]*\)\s*$/,"").trim();
        if(!player)continue;
        const k=[market.key,normalize(player),Number(o.point)].join("|");
        if(!pairs.has(k))pairs.set(k,{market:market.key,player,playerId:o.player_id??null,point:Number(o.point),outcomes:{}});
        pairs.get(k).playerId??=o.player_id??null;
        pairs.get(k).outcomes[o.name]={price:Number(o.price),last_update:market.last_update??o.last_update??null,last_seen_at:seenAt,line_moved_in_play:liveOnly,book:book.key,bookTitle:book.title??book.key};
      }
      for(const [k,pair] of pairs){
        if(!pair.outcomes.Over||!pair.outcomes.Under)continue;
        const freshnessTimes=[pair.outcomes.Over.last_seen_at??pair.outcomes.Over.last_update??market.last_update,pair.outcomes.Under.last_seen_at??pair.outcomes.Under.last_update??market.last_update].map(Date.parse);
        const ages=freshnessTimes.map(t=>Number.isFinite(t)?(Date.now()-t)/1000:Infinity);
        const age=Math.max(...ages);
        if(ages.some(a=>a<0||a>(liveOnly?MAX_LIVE_AGE_SECONDS:MAX_AGE_SECONDS)))continue;
        if(market.line_type&&market.line_type!=="main")continue;
        const over=implied(pair.outcomes.Over.price),under=implied(pair.outcomes.Under.price),sum=over+under;
        if(!sum)continue;
        const key=[pair.market,normalize(pair.player),pair.point].join("|");
        if(!groups.has(key))groups.set(key,{...pair,quotes:[]});
        groups.get(key).quotes.push({book:book.key,bookTitle:book.title??book.key,overPrice:pair.outcomes.Over.price,underPrice:pair.outcomes.Under.price,overFair:over/sum,underFair:under/sum,age,lineMovedInPlay:pair.outcomes.Over.line_moved_in_play&&pair.outcomes.Under.line_moved_in_play});
      }
    }
  }
  const out=[];
  for(const g of groups.values()){
    const books=new Set(g.quotes.map(q=>q.book));
    if(books.size<1)continue;
    const pOver=median(g.quotes.map(q=>q.overFair)),pUnder=1-pOver;
    const side=pOver>=pUnder?"Over":"Under";
    const rawProb=Math.max(pOver,pUnder);
    const bucket=String(Math.round(rawProb*20)/20);
    const history=adjustments[bucket]??{n:0,wins:0};
    const prob=(rawProb*20+history.wins)/(20+history.n);
    if(prob<0.515)continue;
    const priceKey=side==="Over"?"overPrice":"underPrice";
    const best=[...g.quotes].sort((a,b)=>americanToDecimal(b[priceKey])-americanToDecimal(a[priceKey]))[0];
    const price=best[priceKey];
    if(Math.abs(price)>500)continue;
    const expectedValue=prob*americanToDecimal(price)-1;
    out.push({
      id:[g.market,normalize(g.player),g.point,side].join(":"),
      market:g.market,marketLabel:STAT_LABELS[g.market]??g.market.replace(/^player_/,'').replaceAll('_',' '),player:g.player,playerId:g.playerId??null,side,point:g.point,projectedStat:null,price,rawProbability:rawProb,expectedValue,
      bookmaker:best.book,bookTitle:best.bookTitle,probability:prob,
      books:books.size,marketAgeSeconds:Math.round(Math.min(...g.quotes.map(q=>q.age))),
      consensus:liveOnly?"Median no-vig probability from fresh in-play quotes":"Median no-vig probability from available approved-book quotes",
      quotes:g.quotes,
      live:liveOnly
    });
  }
  return out.sort((a,b)=>b.expectedValue-a.expectedValue||b.probability-a.probability);
}
function chooseLegs(candidates,maxLegs=20){
  const chosen=[],players=new Set(),markets=new Set();
  for(const c of candidates){
    const p=normalize(c.player);
    if(players.has(p))continue;
    if(markets.has(c.market)&&chosen.length<Math.min(4,maxLegs-1))continue;
    chosen.push(c);players.add(p);markets.add(c.market);
    if(chosen.length===maxLegs)break;
  }
  if(chosen.length<maxLegs){
    for(const c of candidates){
      const p=normalize(c.player);
      if(players.has(p))continue;
      chosen.push(c);players.add(p);
      if(chosen.length===maxLegs)break;
    }
  }
  return chosen.length>=5?chosen:null;
}
function chooseLiveLegs(candidates,maxLegs=20){
  const chosen=[],players=new Set();
  for(const c of candidates){
    const p=normalize(c.player);
    if(players.has(p))continue;
    chosen.push(c);players.add(p);
    if(chosen.length===maxLegs)break;
  }
  return chosen.length?chosen:null;
}
function calcParlay(legs){
  const dec=legs.reduce((v,l)=>v*americanToDecimal(l.price),1);
  const prob=legs.reduce((v,l)=>v*l.probability,1);
  return {decimalOdds:dec,americanOdds:dec>=2?Math.round((dec-1)*100):-Math.round(100/(dec-1)),estimatedHitProbability:prob,potentialPayout:Number((STAKE*dec).toFixed(2)),potentialProfit:Number((STAKE*(dec-1)).toFixed(2)),expectedNet:Number((prob*STAKE*dec-STAKE).toFixed(2))};
}
function settleLeg(leg,stats){
  const playerRows=stats.filter(s=>normalize(s.player_name)===normalize(leg.player));
  let value=null;
  if(leg.market==="player_blocks_steals"){
    const blocks=playerRows.find(s=>normalize(s.stat_type)==="blocks");
    const steals=playerRows.find(s=>normalize(s.stat_type)==="steals");
    if(blocks&&steals)value=Number(blocks.stat_value)+Number(steals.stat_value);
  }else{
    const aliases=STAT_ALIASES[leg.market]??[];
    const row=playerRows.find(s=>aliases.includes(normalize(s.stat_type)));
    if(row)value=Number(row.stat_value);
  }
  if(!Number.isFinite(value))return null;
  const line=Number(leg.point);
  return {actual:value,result:value===line?"push":(leg.side==="Over"?value>line:value<line)?"won":"lost"};
}
async function run(){
  const key=process.env.PROPLINE_API_KEY;
  if(!key)throw new Error("Missing PROPLINE_API_KEY");
  await fs.mkdir("public/data",{recursive:true});
  let ledger;
  try{ledger=JSON.parse(await fs.readFile("public/data/ledger.json","utf8"));}catch{ledger={version:1,createdAt:now(),bankrollStart:100,bets:[],model:{version:"market-consensus-v1",adjustments:{},notes:[]},runs:[]};}
  // Preserve and quarantine picks created before approved-book filtering was enforced.
  ledger.invalidatedBets??=[];
  for(const bet of ledger.bets.filter(b=>b.status==="open"&&(b.legs??[]).some(l=>!ALLOWED_BOOKS.has(l.bookmaker)))){
    ledger.invalidatedBets.push({...bet,status:"invalidated",invalidatedAt:now(),reason:"Generated before approved sportsbook filtering was enforced; excluded from performance."});
    bet.status="invalidated";bet.invalidatedAt=now();bet.stake=0;
    bet.reason="Quarantined: generated before approved sportsbook filtering was enforced; excluded from performance.";
  }
  ledger.liveBets??=[];
  ledger.model??={version:"player-boxscore-forecast-v1",adjustments:{},notes:[]};
  ledger.model.adjustments??={};
  ledger.model.version="player-boxscore-forecast-v1";
  ledger.playerGameCache??={};
  // Archive picks from the old market-line-only model rather than mislabel them.
  for(const bet of [...ledger.bets,...ledger.liveBets]){
    if(bet.status==="open"&&(bet.legs??[]).some(leg=>!leg.aiProjection||!Number.isFinite(leg.projectedStat))){
      bet.status="invalidated";bet.invalidatedAt=now();bet.stake=0;
      bet.reason="Archived: created before verified player-game-log projections were enabled.";
      ledger.invalidatedBets.push({...bet,reason:bet.reason});
    }
  }
  const runRecord={at:now(),sports:{},errors:[]};
  const previousRun=(ledger.runs??[]).at(-1);
  const previousRunErrors=[...(previousRun?.errors??[]),...Object.values(previousRun?.sports??{}).map(sport=>sport.error??"")];
  const previousQuotaBlock=previousRunErrors.some(error=>/daily_limit_exceeded|daily request limit reached/i.test(String(error)));
  const nextUtcReset=Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),new Date().getUTCDate()+1);
  const pauseSportsUntilReset=previousQuotaBlock&&Date.now()<nextUtcReset;
  if(pauseSportsUntilReset){
    ledger.staleBets??=[];
    for(const collection of [ledger.bets,ledger.liveBets])for(const bet of collection.filter(b=>b.status==="open")){
      bet.status="stale";bet.staleAt=now();bet.stake=0;
      bet.reason="Archived from active picks because fresh sportsbook prices or live markets could not be verified after the provider quota was reached.";
      ledger.staleBets.push({...bet});
    }
    ledger.staleBets=ledger.staleBets.slice(-200);
  }
  for(const [sportKey,cfg] of Object.entries(SPORT_CONFIG)){
    if(pauseSportsUntilReset){runRecord.sports[cfg.label]={error:"PropLine daily_limit_exceeded; sports requests paused until the next UTC reset.",skipped:true};continue;}
    try{
      const path="/sports/"+sportKey+"/odds?markets="+encodeURIComponent(cfg.markets.join(","))+"&max_age=900";
      const {data,headers}=await api(path,key);
      const events=normalizeOddsRows(data);
      let scores=[];
      try{const scoreResult=await api("/sports/"+sportKey+"/scores?days_from=1",key);scores=safeArray(scoreResult.data);}catch(e){runRecord.errors.push(cfg.label+" live scores: "+e.message);}
      const scoreMap=new Map(scores.map(x=>[String(x.id),x]));
      const isLiveStatus=value=>["in_progress","inprogress","live","in-play","in_play"].includes(String(value??"").toLowerCase());
      const current=events.filter(e=>e.id&&e.commence_time&&Date.parse(e.commence_time)>Date.now()&&!e.live&&!isLiveStatus(scoreMap.get(String(e.id))?.status));
      let created=0,skipped=0,liveCreated=0,liveNoBet=0,liveStatsRequests=0;
      for(const event of current){
        const eventId=String(event.id);
        const existingIndex=ledger.bets.findIndex(b=>b.eventId===eventId&&b.sportKey===sportKey);
        const existing=existingIndex>=0?ledger.bets[existingIndex]:null;
        if(existing&&["open","settled"].includes(existing.status))continue;
        const marketCandidates=buildCandidates(event,sportKey,ledger.model.adjustments);
        const candidates=await applyPlayerModel(marketCandidates,sportKey,event.home_team,event.away_team,ledger.playerGameCache,key);
        const availableLegs=chooseLegs(candidates,20);
        if(!availableLegs){
          skipped++;
          const noBet={id:sportKey+":"+eventId,status:"no_bet",sportKey,eventId,homeTeam:event.home_team,awayTeam:event.away_team,commenceTime:event.commence_time,reason:"Fewer than five players had enough recent official box-score history to produce a numeric forecast and a usable current price.",createdAt:existing?.createdAt??now(),lastCheckedAt:now()};
          if(existingIndex>=0)ledger.bets[existingIndex]=noBet;else ledger.bets.push(noBet);
          continue;
        }
        const legs=availableLegs.slice(0,5);
        const odds=calcParlay(legs);
        const newBet={
          id:sportKey+":"+eventId,status:"open",sportKey,eventId,homeTeam:event.home_team,awayTeam:event.away_team,
          commenceTime:event.commence_time,stake:STAKE,legs,availableLegs,defaultLegCount:5,odds,createdAt:now(),
          modelVersion:ledger.model.version,probabilityMethod:"Historical player box-score model blended from recency-weighted last-5/10/20 game stats and empirical distribution versus current price; combined probability is an independence approximation, not a calibrated SGP probability.",
          priceMethod:"Best individual price among DraftKings, FanDuel, BetMGM, BetRivers, Bovada and Pinnacle; combined price is theoretical and is not a guaranteed same-book SGP quote."
        };
        if(existingIndex>=0)ledger.bets[existingIndex]=newBet;else ledger.bets.push(newBet);
        created++;
      }
      // Odds feeds may omit event.live; join them to the live score feed.
      const liveEvents=events.filter(e=>e.id&&(e.live===true||isLiveStatus(scoreMap.get(String(e.id))?.status)));
      for(const event of liveEvents){
        const eventId=String(event.id);
        const existingLiveIndex=ledger.liveBets.findIndex(b=>b.eventId===eventId&&b.sportKey===sportKey);
        const existingLive=existingLiveIndex>=0?ledger.liveBets[existingLiveIndex]:null;
        if(existingLive?.status==="settled")continue;
        if(existingLive?.status==="open"&&(existingLive.legs??[]).some(leg=>!leg.aiProjection||!Number.isFinite(leg.projectedStat))){
          existingLive.status="invalidated";existingLive.invalidatedAt=now();existingLive.stake=0;
          existingLive.reason="Archived: prior live snapshot did not contain a valid numeric player forecast.";
          ledger.invalidatedBets.push({...existingLive,reason:existingLive.reason});
        }
        const score=scoreMap.get(eventId);
        if(score?.status&&score.status!=="in_progress")continue;
        const marketCandidates=buildCandidates(event,sportKey,ledger.model.adjustments,"live");
        const candidates=await applyPlayerModel(marketCandidates,sportKey,event.home_team,event.away_team,ledger.playerGameCache,key);
        const availableLegs=chooseLiveLegs(candidates,20);
        if(!availableLegs){
          liveNoBet++;
          const noBetReason="No fresh in-play markets and verified player-stat history were available. The live engine retries next cycle; it will not substitute stale pregame prices.";
          const latestContext=score?{status:score.status,homeScore:score.home_score,awayScore:score.away_score,period:score.period,clock:score.clock,updatedAt:score.state_updated_at}:null;
          if(existingLive?.status==="open"){
            existingLive.lastCheckedAt=now();
            existingLive.latestLiveUpdate={at:now(),reason:noBetReason,gameContext:latestContext};
            continue;
          }
          const noLiveBet={id:"live:"+sportKey+":"+eventId,status:"no_bet",betType:"live",sportKey,eventId,homeTeam:event.home_team,awayTeam:event.away_team,commenceTime:event.commence_time,reason:noBetReason,createdAt:existingLive?.createdAt??now(),lastCheckedAt:now(),liveSnapshotAt:now(),gameContext:latestContext};
          if(existingLiveIndex>=0)ledger.liveBets[existingLiveIndex]=noLiveBet;else ledger.liveBets.push(noLiveBet);
          continue;
        }
        const legs=availableLegs.slice(0,5);
        let liveStats=[],liveStatsAt=null;
        if(liveStatsRequests<1){
          try{
            liveStatsRequests++;
            const liveStatResponse=await api("/sports/"+sportKey+"/events/"+eventId+"/stats",key);
            if(liveStatResponse.data.status==="in_progress"&&Array.isArray(liveStatResponse.data.stats)){
              liveStats=liveStatResponse.data.stats;liveStatsAt=now();
            }
          }catch(e){runRecord.errors.push("Live stats "+cfg.label+" "+eventId+": "+e.message);}
        }
        const elapsed=liveElapsedFraction(sportKey,score);
        for(const leg of availableLegs){
          const value=liveStatForLeg(leg,liveStats);
          leg.liveStatValue=Number.isFinite(value)?value:null;
          leg.liveStatAsOf=liveStatsAt;
          if(Number.isFinite(value)&&elapsed!==null&&Number.isFinite(leg.projectedStat)){
            const base=leg.projectedStat;
            leg.projectedStat=Number((value+base*(1-elapsed)).toFixed(1));
            leg.aiProjection={...leg.aiProjection,baseProjection:base,liveAdjusted:true,elapsedFraction:Number(elapsed.toFixed(3)),liveStat:value};
          }
        }
        const odds=calcParlay(legs);
        const latestContext=score?{status:score.status,homeScore:score.home_score,awayScore:score.away_score,period:score.period,clock:score.clock,situation:score.situation,lastPlay:score.last_play,updatedAt:score.state_updated_at}:{status:"in_progress"};
        if(existingLive?.status==="open"){
          existingLive.lastCheckedAt=now();
          existingLive.latestLiveUpdate={at:now(),legs,availableLegs,odds,gameContext:latestContext,liveStatsAt};
          liveCreated++;
          continue;
        }
        const newLiveBet={id:"live:"+sportKey+":"+eventId,status:"open",betType:"live",sportKey,eventId,homeTeam:event.home_team,awayTeam:event.away_team,commenceTime:event.commence_time,stake:STAKE,legs,availableLegs,defaultLegCount:5,odds,createdAt:now(),liveSnapshotAt:now(),gameContext:latestContext,liveStatsAt,modelVersion:ledger.model.version,probabilityMethod:"Player box-score projection with a current in-play quote; cumulative live stats and score/clock are shown as context. Live slips contain one to five distinct-player legs depending on available verified markets; combined probability is an independence approximation.",priceMethod:"Live in-play prices only; pregame-only book quotes excluded. Theoretical combined price is not a same-book live SGP quote."};
        if(existingLiveIndex>=0)ledger.liveBets[existingLiveIndex]=newLiveBet;else ledger.liveBets.push(newLiveBet);
        liveCreated++;
      }
      runRecord.sports[cfg.label]={events:current.length,newBets:created,noBet:skipped,liveEvents:liveEvents.length,liveBets:liveCreated,liveNoBet,liveCandidates:liveEvents.map(x=>({id:x.id,team:x.away_team+" @ "+x.home_team,status:scoreMap.get(String(x.id))?.status??(x.live?"live_flag":"unknown"),liveMarkets:buildCandidates(x,sportKey,ledger.model.adjustments,"live").length})),quotaRemaining:headers.get("x-daily-remaining")??null};
    }catch(e){runRecord.errors.push(cfg.label+": "+e.message);runRecord.sports[cfg.label]={error:e.message};}
  }
  // Grade open bets using free official box-score stats. Keep each prediction snapshot immutable.
  for(const bet of (pauseSportsUntilReset?[]:[...ledger.bets,...ledger.liveBets].filter(b=>b.status==="open"&&Date.parse(b.commenceTime)<Date.now()))){
    try{
      if(bet.lastGradeCheckAt&&Date.now()-Date.parse(bet.lastGradeCheckAt)<60*60*1000)continue;
      const {data}=await api("/sports/"+bet.sportKey+"/events/"+bet.eventId+"/stats",key);
      bet.lastGradeCheckAt=now();
      if(data.status!=="final")continue;
      const stats=Array.isArray(data.stats)?data.stats:[];
      const graded=bet.legs.map(leg=>({legId:leg.id,...settleLeg(leg,stats)}));
      if(graded.some(x=>!x.result))continue;
      const lost=graded.some(x=>x.result==="lost");
      const active=bet.legs.filter((_,i)=>graded[i].result==="won"||graded[i].result==="lost");
      const pushOrVoid=graded.filter(x=>x.result==="push").length;
      if(lost){bet.status="settled";bet.result="lost";bet.payout=0;}
      else if(active.length===0){bet.status="settled";bet.result="push";bet.payout=STAKE;}
      else{
        const dec=bet.legs.filter((_,i)=>graded[i].result!=="push").reduce((v,l)=>v*americanToDecimal(l.price),1);
        bet.status="settled";bet.result="won";bet.payout=Number((STAKE*dec).toFixed(2));
      }
      bet.gradedAt=now();bet.legResults=graded;bet.voidOrPushCount=pushOrVoid;
      bet.net=Number((bet.payout-STAKE).toFixed(2));
      // Learn a transparent probability calibration multiplier from completed individual legs.
      for(const x of graded){
        if(x.result==="push")continue;
        const leg=bet.legs.find(l=>l.id===x.legId);if(!leg)continue;
        const bucket=Math.round(leg.probability*20)/20;
        const k=String(bucket);
        const a=ledger.model.adjustments[k]??{n:0,wins:0};
        a.n++;if(x.result==="won")a.wins++;
        ledger.model.adjustments[k]=a;
      }
    }catch(e){runRecord.errors.push("Grade "+bet.id+": "+e.message);}
  }
  ledger.model.updatedAt=now();
  ledger.runs.push(runRecord);ledger.runs=ledger.runs.slice(-180);
  ledger.updatedAt=now();
  await fs.writeFile("public/data/ledger.json",JSON.stringify(ledger,null,2)+"\n");
  const remainingQuota=Math.min(Number(runRecord.sports?.NBA?.quotaRemaining??0),Number(runRecord.sports?.NFL?.quotaRemaining??0));
  let previousDfs=null;
  try{previousDfs=JSON.parse(await fs.readFile("public/data/dfs-projections.json","utf8"));}catch{}
  let dfsResearch=pauseSportsUntilReset?(previousDfs?.research??null):await fetchDfsResearch(key,ledger.playerGameCache,remainingQuota);
  dfsResearch??={fetchedAt:null,provider:"ESPN public schedule/roster fallback",sports:{}};
  dfsResearch.sports??={};
  for(const sportKey of Object.keys(SPORT_CONFIG)){
    const prior={...(previousDfs?.research?.sports?.[sportKey]??{}),...(dfsResearch.sports[sportKey]??{})};
    try{
      const espn=await fetchEspnFallback(sportKey,prior);
      const priorUpcoming=(prior.events??[]).filter(event=>Date.parse(event.commence_time)>Date.now()&&Date.parse(event.commence_time)<=Date.now()+48*60*60*1000);
      const useEspnEvents=espn.events.length>0;
      const mergedRosters=new Map([...(prior.rosters??[]),...espn.rosters].map(player=>[normalize(player.team)+"|"+normalize(player.name??player.player_name),player]));
      dfsResearch.sports[sportKey]={
        ...prior,
        events:useEspnEvents?espn.events:prior.events??[],
        rosters:[...mergedRosters.values()],
        espnRosterCache:espn.rosterCache,
        espnFetchedAt:espn.fetchedAt,
        espnSource:"ESPN public scoreboard and team roster endpoints",
        espnErrors:espn.errors
      };
    }catch(error){
      dfsResearch.sports[sportKey]={...prior,espnErrors:[String(error.message??error).slice(0,180)]};
    }
  }
  await fs.writeFile("public/data/dfs-projections.json",JSON.stringify(buildDfsProjectionSnapshot(ledger.playerGameCache,dfsResearch,previousDfs),null,2)+"\n");
  console.log(JSON.stringify({model:ledger.model.version,playerGameLogRequestsThisRun,playerGameLogRequestLimit:MAX_PLAYER_GAME_LOG_REQUESTS_PER_RUN,sports:runRecord.sports,errors:runRecord.errors,bets:ledger.bets.length,cachedPlayers:Object.keys(ledger.playerGameCache).length},null,2));
}
run().catch(e=>{console.error(e);process.exit(1);});
