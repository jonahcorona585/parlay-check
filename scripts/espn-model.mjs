import fs from "node:fs/promises";

// One-time validation path refreshes cached athlete logs to verify the split passing/rushing/receiving parser against live ESPN data.
const PROP_FILE="public/data/player-props.json";
const DFS_FILE="public/data/dfs-projections.json";
const CACHE_FILE="public/data/player-game-logs.json";
const MAX_PLAYERS_PER_SPORT=120;
const CACHE_TTL_MS=24*60*60*1000;
const CONCURRENCY=10;
const FORCE_REFRESH=process.env.ESPN_FORCE_REFRESH==="1";
const now=()=>new Date().toISOString();
const norm=value=>String(value??"").replace(/\s*\([A-Z]{2,3}\)\s*$/,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const sportConfig={
 basketball_nba:{sport:"basketball",league:"nba"},
 football_nfl:{sport:"football",league:"nfl"}
};
const marketAliases={
 player_pts_rebs_asts:"player_pra",
 player_rushing_yards:"player_rush_yds",
 player_receiving_yards:"player_rec_yds",
 player_longest_reception:"player_longest_rec",
 player_passing_yards:"player_pass_yds",
 player_passing_touchdowns:"player_pass_tds",
 player_passing_completions:"player_pass_completions",
 player_interceptions_thrown:"player_interceptions"
};
function numberFromStat(value){
 if(value===null||value===undefined||value==="")return null;
 const match=String(value).trim().match(/^-?\d+(?:\.\d+)?/);
 return match?Number(match[0]):null;
}
function parseGameLog(payload){
 const events=payload?.events??{};
 const eventMap=Array.isArray(events)?Object.fromEntries(events.map(e=>[String(e.id??e.eventId),e])):events;
 const games=new Map();
 for(const season of payload?.seasonTypes??[]){
  for(const category of season.categories??[]){
   const fallbackName=norm(category.name??category.displayName);
   for(const row of category.events??[]){
    const eventId=String(row.eventId??row.id??"");
    if(!eventId||!Array.isArray(row.stats))continue;
    const meta=eventMap[eventId]??{};
    if(meta.gameProcessed===false||meta.game_processed===false)continue;
    const date=meta.gameDate??meta.eventDate??meta.date??row.gameDate??row.eventDate??null;
    if(!date||!Number.isFinite(Date.parse(date)))continue;
    if(!games.has(eventId))games.set(eventId,{eventId,date,opponent:meta.opponent?.displayName??meta.opponent?.abbreviation??meta.opponent?.name??null,gameResult:meta.gameResult??null,categories:{}});
    const game=games.get(eventId);
    const groups=Array.isArray(payload.categories)&&Array.isArray(payload.labels)
      ?payload.categories.filter(group=>Number(group.count)>0)
      :[];
    if(groups.length&&groups.reduce((sum,group)=>sum+Number(group.count),0)<=row.stats.length){
     let offset=0;
     for(const group of groups){
      const count=Number(group.count);
      const values={};
      payload.labels.slice(offset,offset+count).forEach((label,index)=>{
       const value=numberFromStat(row.stats[offset+index]);
       if(value!==null)values[norm(label)]=value;
      });
      const key=norm(group.name??group.displayName);
      game.categories[key]={...(game.categories[key]??{}),...values};
      offset+=count;
     }
    }else{
     const labels=category.labels??season.labels??payload.labels??[];
     const values={};
     labels.forEach((label,index)=>{
      const value=numberFromStat(row.stats[index]);
      if(value!==null)values[norm(label)]=value;
     });
     game.categories[fallbackName]={...(game.categories[fallbackName]??{}),...values};
    }
   }
  }
 }
 return [...games.values()].filter(g=>Object.keys(g.categories).length).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,30);
}
function category(game,name){
 const target=norm(name);
 return Object.entries(game.categories??{}).find(([key])=>key===target||key.startsWith(target))?.[1]??{};
}
function statFor(game,sportKey,marketRaw,position=""){
 const market=marketAliases[marketRaw]??marketRaw;
 if(sportKey==="basketball_nba"){
  const s=Object.assign({},...Object.values(game.categories??{}));
  const get=(...keys)=>{for(const key of keys){const value=s[norm(key)];if(Number.isFinite(value))return value;}return null;};
  if(market==="player_points")return get("PTS","points");
  if(market==="player_rebounds")return get("REB","rebounds");
  if(market==="player_assists")return get("AST","assists");
  if(market==="player_steals")return get("STL","steals");
  if(market==="player_blocks")return get("BLK","blocks");
  if(market==="player_turnovers")return get("TO","TOV","turnovers");
  if(market==="player_threes")return get("3PT","3PM","3P","3FG","3PTM");
  if(market==="player_pra"){
   const p=get("PTS","points"),r=get("REB","rebounds"),a=get("AST","assists");
   return p===null||r===null||a===null?null:p+r+a;
  }
  if(market==="player_blocks_steals"){
   const b=get("BLK","blocks"),s2=get("STL","steals");
   return b===null||s2===null?null:b+s2;
  }
  return null;
 }
 const passing=category(game,"passing"),rushing=category(game,"rushing"),receiving=category(game,"receiving");
 const get=(obj,...keys)=>{for(const key of keys){const value=obj[norm(key)];if(Number.isFinite(value))return value;}return null;};
 if(market==="player_pass_yds")return get(passing,"YDS","PASS YDS","PASSING YARDS");
 if(market==="player_pass_tds")return get(passing,"TD","TDS","PASS TD");
 if(market==="player_pass_completions")return get(passing,"CMP","COMP","COMPLETIONS","C/ATT");
 if(market==="player_rush_yds")return get(rushing,"YDS","RUSH YDS","RUSHING YARDS");
 if(market==="player_rec_yds")return get(receiving,"YDS","REC YDS","RECEIVING YARDS");
 if(market==="player_receptions")return get(receiving,"REC","RECEPTIONS");
 if(market==="player_anytime_td"){
  const r=get(rushing,"TD","TDS"),c=get(receiving,"TD","TDS");
  return r===null&&c===null?null:(r??0)+(c??0);
 }
 if(market==="player_interceptions")return get(passing,"INT","INTS","INTERCEPTIONS");
 if(market==="player_longest_rec")return get(receiving,"LONG","LNG","LONG REC","LONGEST","LONGEST RECEPTION");
 return null;
}
function weightedMean(values){
 let sum=0,weight=0;
 values.forEach((value,index)=>{const w=Math.pow(.90,index);sum+=value*w;weight+=w;});
 return weight?sum/weight:null;
}
function dkFantasyPoints(game,sportKey){
 if(sportKey==="basketball_nba"){
  const stats=Object.assign({},...Object.values(game.categories??{}));
  const get=(...keys)=>{for(const key of keys){const value=stats[norm(key)];if(Number.isFinite(value))return value;}return 0;};
  const pts=get("PTS","points"),reb=get("REB","rebounds"),ast=get("AST","assists"),stl=get("STL","steals"),blk=get("BLK","blocks"),to=get("TO","TOV","turnovers");
  const categories=[pts,reb,ast,stl,blk].filter(value=>value>=10).length;
  return pts+1.25*reb+1.5*ast+2*stl+2*blk-.5*to+(categories>=3?3:categories>=2?1.5:0);
 }
 const passing=category(game,"passing"),rushing=category(game,"rushing"),receiving=category(game,"receiving"),fumbles=category(game,"fumbles");
 const get=(obj,...keys)=>{for(const key of keys){const value=obj[norm(key)];if(Number.isFinite(value))return value;}return 0;};
 const passYds=get(passing,"YDS","PASS YDS"),passTd=get(passing,"TD","TDS"),interceptions=get(passing,"INT","INTS","INTERCEPTIONS");
 const rushYds=get(rushing,"YDS","RUSH YDS"),rushTd=get(rushing,"TD","TDS");
 const recYds=get(receiving,"YDS","REC YDS"),receptions=get(receiving,"REC","RECEPTIONS"),recTd=get(receiving,"TD","TDS");
 const lost=get(fumbles,"LST","LOST","FUMBLES LOST");
 return .04*passYds+4*passTd-interceptions+.1*rushYds+6*rushTd+.1*recYds+receptions+6*recTd-lost;
}
function buildDkHistoryProjections(bucket,sportKey,rosters,events){
 const rosterById=new Map(rosters.filter(p=>p.espn_athlete_id).map(p=>[String(p.espn_athlete_id),p]));
 return Object.entries(bucket).flatMap(([id,saved])=>{
  const games=(saved.games??[]).map(game=>({game,value:dkFantasyPoints(game,sportKey)})).filter(row=>Number.isFinite(row.value));
  if(games.length<6)return [];
  const values=games.map(row=>row.value),last5=weightedMean(values.slice(0,5)),last10=weightedMean(values.slice(0,10)),last20=weightedMean(values.slice(0,20));
  if(last5===null||last10===null||last20===null)return [];
  const roster=rosterById.get(String(id));
  const team=roster?.team??saved.team??"";
  const event=events.find(item=>norm(item.home_team)===norm(team)||norm(item.away_team)===norm(team));
  const opponent=event?(norm(event.home_team)===norm(team)?event.away_team:event.home_team):"";
  return [{name:roster?.name??saved.playerName,team,opponent,projection:Number((.5*last5+.3*last10+.2*last20).toFixed(2)),last5:Number(last5.toFixed(2)),last10:Number(last10.toFixed(2)),last20:Number(last20.toFixed(2)),sampleSize:values.length,confidence:values.length>=15?"medium":"low",updatedAt:now(),method:"ESPN recent game logs with DraftKings fantasy scoring",espnAthleteId:String(id),position:roster?.position??saved.position??""}];
 });
}
function recentHitRecord(values,line,side){
 const settled=values.filter(value=>value!==line);
 const hits=settled.filter(value=>side==="Over"?value>line:value<line).length;
 return {hits,total:settled.length,rate:settled.length?Number((hits/settled.length).toFixed(4)):null};
}
function modelProjection(games,sportKey,market,line,position){
 const values=games.map(game=>statFor(game,sportKey,market,position)).filter(Number.isFinite).slice(0,20);
 if(values.length<6)return null;
 const last5=weightedMean(values.slice(0,5)),last10=weightedMean(values.slice(0,10)),last20=weightedMean(values.slice(0,20));
 if(last5===null||last10===null||last20===null)return null;
 const projection=.50*last5+.30*last10+.20*last20;
 const variance=values.reduce((sum,value)=>sum+(value-projection)**2,0)/Math.max(1,values.length-1);
 const sd=Math.max(.75,Math.sqrt(variance));
 const z=(projection-line)/sd;
 const normalOver=1/(1+Math.exp(-1.7*z));
 const settled=values.filter(value=>value!==line);
 const wins=settled.filter(value=>value>line).length;
 const empiricalOver=(wins+1.5)/(settled.length+3);
 const overProbability=.60*empiricalOver+.40*normalOver;
 const side=projection>=line?"Over":"Under";
 const probability=side==="Over"?overProbability:1-overProbability;
 return {side,probability:Number(probability.toFixed(4)),projectedStat:Number(projection.toFixed(2)),sampleSize:values.length,last5:Number(last5.toFixed(2)),last10:Number(last10.toFixed(2)),last20:Number(last20.toFixed(2)),hit5:recentHitRecord(values.slice(0,5),line,side),hit10:recentHitRecord(values.slice(0,10),line,side),hit20:recentHitRecord(values.slice(0,20),line,side),standardDeviation:Number(sd.toFixed(2)),method:"ESPN recent game log weighted mean + empirical frequency + normal approximation",updatedAt:now()};
}
async function main(){
 const propsData=JSON.parse(await fs.readFile(PROP_FILE,"utf8"));
 // Game-log projections are generated from cached ESPN history even when sportsbook feeds are stale or unavailable.
 const dfs=JSON.parse(await fs.readFile(DFS_FILE,"utf8"));
 let cache={generatedAt:null,provider:"ESPN public athlete gamelog API",players:{basketball_nba:{},football_nfl:{}}};
 try{cache=JSON.parse(await fs.readFile(CACHE_FILE,"utf8"));}catch{}
 cache.players??={basketball_nba:{},football_nfl:{}};
 const modelSummary={};
 for(const sportKey of Object.keys(sportConfig)){
  const props=propsData.sports?.[sportKey]?.props??[];
  const rosters=dfs.research?.sports?.[sportKey]?.rosters??[];
  const rosterByName=new Map(rosters.filter(p=>p.espn_athlete_id).map(p=>[norm(p.name),p]));
  const playerScores=new Map();
  for(const prop of props){
   const roster=rosterByName.get(norm(prop.player));
   if(!roster)continue;
   const key=String(roster.espn_athlete_id);
   const current=playerScores.get(key)??{roster,score:0};
   current.score=Math.max(current.score,Number(prop.probability)||0);
   playerScores.set(key,current);
  }
  // If odds feeds are absent or empty, select athletes from upcoming ESPN rosters and cached fantasy-point history instead.
  const upcomingTeams=new Set((dfs.research?.sports?.[sportKey]?.events??[]).filter(event=>{
   const start=Date.parse(event.commence_time);return Number.isFinite(start)&&start>Date.now()&&start<=Date.now()+72*60*60*1000;
  }).flatMap(event=>[norm(event.home_team),norm(event.away_team)]));
  const historyProjection=new Map((dfs.sports?.[sportKey]??[]).map(row=>[norm(row.name),Number(row.projection)||0]));
  for(const roster of rosters.filter(p=>p.espn_athlete_id&&(!upcomingTeams.size||upcomingTeams.has(norm(p.team))))){
   const key=String(roster.espn_athlete_id);
   const saved=cache.players?.[sportKey]?.[key];
   const historyScore=historyProjection.get(norm(roster.name))??(saved?.games?.length??0)*0.01;
   if(!playerScores.has(key))playerScores.set(key,{roster,score:historyScore});
  }
  const selected=[...playerScores.values()].sort((a,b)=>b.score-a.score).slice(0,MAX_PLAYERS_PER_SPORT);
  const bucket=cache.players[sportKey]??(cache.players[sportKey]={});
  const cfg=sportConfig[sportKey];
  let fetched=0,failed=0;
  const pending=selected.filter(({roster})=>{
   const saved=bucket[String(roster.espn_athlete_id)];
   return FORCE_REFRESH||!saved?.fetchedAt||Date.now()-Date.parse(saved.fetchedAt)>=CACHE_TTL_MS;
  });
  for(let i=0;i<pending.length;i+=CONCURRENCY){
   const batch=await Promise.allSettled(pending.slice(i,i+CONCURRENCY).map(async({roster})=>{
    const id=String(roster.espn_athlete_id);
    const url="https://site.web.api.espn.com/apis/common/v3/sports/"+cfg.sport+"/"+cfg.league+"/athletes/"+encodeURIComponent(id)+"/gamelog";
    const response=await fetch(url,{headers:{Accept:"application/json","User-Agent":"ParlayBuilder-free-player-model/1.0"},signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error("ESPN gamelog HTTP "+response.status);
    const payload=await response.json();
    const games=parseGameLog(payload);
    bucket[id]={playerName:roster.name,team:roster.team,position:roster.position??"",athleteId:id,fetchedAt:now(),games,error:games.length?null:"No parsed completed game rows"};
    if(!cache.diagnostics)cache.diagnostics={};
    if(!cache.diagnostics[sportKey])cache.diagnostics[sportKey]={payloadKeys:Object.keys(payload),rootLabels:payload.labels??null,rootCategories:payload.categories??null,seasonTypes:(payload.seasonTypes??[]).map(st=>({displayName:st.displayName,categories:(st.categories??[]).map(cat=>({name:cat.name,displayName:cat.displayName,labels:cat.labels??null,sampleStats:cat.events?.[0]?.stats??null,sampleRowKeys:cat.events?.[0]?Object.keys(cat.events[0]):[]}))}))};
    return games.length;
   }));
   batch.forEach(result=>{if(result.status==="fulfilled"){fetched++;}else{failed++;}});
  }
  let modeled=0;
  for(const prop of props){
   const roster=rosterByName.get(norm(prop.player));
   const saved=roster?bucket[String(roster.espn_athlete_id)]:null;
   if(!saved?.games?.length)continue;
   const projection=modelProjection(saved.games,sportKey,prop.market,Number(prop.point),saved.position);
   if(!projection)continue;
   const sideQuotes=(prop.quotes??[]).filter(q=>Number.isFinite(Number(q[projection.side.toLowerCase()+"Price"])));
   const dkQuote=sideQuotes.find(q=>String(q.book).toLowerCase()==="draftkings");
   const bestQuote=dkQuote??sideQuotes.sort((a,b)=>{const key=projection.side.toLowerCase()+"Price";const dec=x=>Number(x)>0?1+Number(x)/100:1+100/Math.abs(Number(x));return dec(b[key])-dec(a[key]);})[0];
   const price=bestQuote?.[projection.side.toLowerCase()+"Price"]??(projection.side==="Over"?prop.bestOverPrice:prop.bestUnderPrice);
   const bookmaker=bestQuote?.book??(projection.side==="Over"?prop.bestOverBook:prop.bestUnderBook);
   if(!Number.isFinite(Number(price))||Math.abs(Number(price))>500||!bookmaker)continue;
   prop.model={...projection,price:Number(price),bookmaker,priceSource:dkQuote||String(bookmaker).toLowerCase()==="draftkings"?"DraftKings historical snapshot":"best available historical sportsbook snapshot",playerId:"espn:"+saved.athleteId,gameLogFetchedAt:saved.fetchedAt,source:"ESPN public athlete gamelog"};
   modeled++;
  }
  const historyProjections=buildDkHistoryProjections(bucket,sportKey,rosters,dfs.research?.sports?.[sportKey]?.events??[]);
  dfs.sports??={};dfs.sports[sportKey]=historyProjections;
  modelSummary[sportKey]={rosterMatchedPlayers:playerScores.size,selectedPlayers:selected.length,fetched,failed,modeledProps:modeled,historyProjectionPlayers:historyProjections.length,cacheEntries:Object.keys(bucket).length};
 }
 cache.generatedAt=now();
 await fs.writeFile(CACHE_FILE,JSON.stringify(cache,null,2)+"\n");
 propsData.modelProvider="ESPN public athlete gamelog";
 propsData.modelGeneratedAt=now();
 await fs.writeFile(PROP_FILE,JSON.stringify(propsData,null,2)+"\n");
 dfs.generatedAt=now();dfs.historyProjectionProvider="ESPN recent game logs + DraftKings fantasy scoring";dfs.historyProjectionGeneratedAt=now();
 await fs.writeFile(DFS_FILE,JSON.stringify(dfs,null,2)+"\n");
 console.log(JSON.stringify({modelProvider:propsData.modelProvider,modelGeneratedAt:propsData.modelGeneratedAt,sports:modelSummary},null,2));
}
main().catch(error=>{console.error("ESPN player model failed:",error);process.exit(1);});
