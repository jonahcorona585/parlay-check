import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { eligibleHistory, rosterEligible, validPregameEvent, uniqueCurrentRosters, teamKey } from "./source-quality.mjs";
import { MODEL_VERSION, prequentialProfile, estimatePropProbability, modelLines, needsCurrentLogRefresh, calibrationRows, calibrateProbability, calibrationMetrics } from "./prediction-learning.mjs";

// One-time validation path refreshes cached athlete logs to verify the split passing/rushing/receiving parser against live ESPN data.
const PROP_FILE="public/data/player-props.json";
const DFS_FILE="public/data/dfs-projections.json";
const CACHE_FILE="public/data/player-game-logs.json";
const HISTORY_FILE="public/data/prediction-history.json";
const MAX_PLAYERS_PER_SPORT={football_nfl:500,basketball_nba:300};
const CACHE_TTL_MS=24*60*60*1000;
const CONCURRENCY=10;
const FORCE_REFRESH=process.env.ESPN_FORCE_REFRESH==="1";
const now=()=>new Date().toISOString();
const norm=value=>String(value??"").replace(/\s*\([A-Z]{2,3}\)\s*$/,"").toLowerCase().replace(/[^a-z0-9]/g,"");
// Percent labels must not overwrite a raw count (e.g. CMP and CMP%).
const statLabel=value=>String(value??"").includes("%")?norm(value)+"pct":norm(value);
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
       if(value!==null)values[statLabel(label)]=value;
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
      if(value!==null)values[statLabel(label)]=value;
     });
     game.categories[fallbackName]={...(game.categories[fallbackName]??{}),...values};
    }
   }
  }
 }
 return [...games.values()].filter(g=>Object.keys(g.categories).length).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,250);
}
function category(game,name){
 const target=norm(name);
 return Object.entries(game.categories??{}).find(([key])=>key===target||key.startsWith(target))?.[1]??{};
}
export function statFor(game,sportKey,marketRaw,position="",strictCombined=false){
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
  if(market==="player_threes")return get("FG3M","3PT","3PM","3P","3FG","3PTM");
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
 if(market==="player_pass_completions"){
  // CMP is a count, never treat it as a percentage. Reject impossible
  // legacy cached values instead of converting a potentially overwritten field.
  const direct=get(passing,"COMP","COMPLETIONS","C/ATT","CMP"),attempts=get(passing,"ATT","ATTEMPTS");
  return Number.isInteger(direct)&&direct>=0&&direct<=(attempts??80)?direct:null;
 }
 if(market==="player_rush_yds")return get(rushing,"YDS","RUSH YDS","RUSHING YARDS");
 if(market==="player_rush_attempts")return get(rushing,"CAR","ATT","RUSHING ATTEMPTS");
 if(market==="player_rec_yds")return get(receiving,"YDS","REC YDS","RECEIVING YARDS");
 if(market==="player_receptions")return get(receiving,"REC","RECEPTIONS");
 if(market==="player_anytime_td"){
  const r=get(rushing,"TD","TDS"),c=get(receiving,"TD","TDS");
  return strictCombined&&(r===null||c===null)?null:r===null&&c===null?null:(r??0)+(c??0);
 }
 if(market==="player_interceptions")return get(passing,"INT","INTS","INTERCEPTIONS");
 if(market==="player_longest_rec")return get(receiving,"LONG","LNG","LONG REC","LONGEST","LONGEST RECEPTION");
 return null;
}
// A recent role check removes reserve-only and long-absent players whose
// low-count unders can otherwise look artificially attractive. Preserve
// zero-stat games in the actual forecasting sample after this check.
export function hasRecentRole(games,sportKey,position=""){
 const recent=games.slice(0,10);
 if(recent.length<6)return false;
 if(sportKey==="basketball_nba"){
  const minutes=recent.map(game=>{
   const stats=Object.assign({},...Object.values(game.categories??{}));
   return stats.min??stats.minutes;
  }).filter(Number.isFinite);
  return minutes.length>=6&&minutes.reduce((a,b)=>a+b,0)/minutes.length>=12;
 }
 if(sportKey==="football_nfl"){
  const get=(stats,...keys)=>{for(const key of keys){const value=stats[norm(key)];if(Number.isFinite(value))return value;}return 0;};
  const relevant=recent.slice(0,5).filter(game=>{
   const passing=category(game,"passing"),rushing=category(game,"rushing"),receiving=category(game,"receiving");
   if(String(position).toUpperCase()==="QB")return get(passing,"ATT","ATTEMPTS")>=10;
   if(!["RB","WR","TE","FB"].includes(String(position).toUpperCase()))return false;
   return get(rushing,"CAR","ATT")+get(receiving,"TGT","TGTS","TARGETS","REC","RECEPTIONS")>=3;
  });
  return relevant.length>=3;
 }
 return false;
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
  const roster=rosterById.get(String(id));
  if(!roster)return [];
  const games=eligibleHistory(saved,sportKey).map(game=>({game,value:dkFantasyPoints(game,sportKey)})).filter(row=>Number.isFinite(row.value));
  if(games.length<6)return [];
  const values=games.map(row=>row.value),last5=weightedMean(values.slice(0,5)),last10=weightedMean(values.slice(0,10)),last20=weightedMean(values.slice(0,20));
  if(last5===null||last10===null||last20===null)return [];
  const team=roster.team;
  const event=events.find(item=>validPregameEvent(item)&&(norm(item.home_team)===norm(team)||norm(item.away_team)===norm(team)));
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

function fairAmericanOdds(probability){
 const p=Math.min(.95,Math.max(.05,probability));
 return Math.round(p>=.5?-100*p/(1-p):100*(1-p)/p);
}
export const PROP_MARKETS={
 basketball_nba:["player_points","player_rebounds","player_assists","player_threes","player_pra","player_turnovers","player_steals","player_blocks"],
 football_nfl:["player_pass_yds","player_pass_tds","player_pass_completions","player_rush_yds","player_rec_yds","player_receptions","player_anytime_td","player_interceptions","player_rush_attempts"]
};
function recordPredictionCandidates(history,source){
 const forecastKey=(id,version)=>String(id)+"|"+String(version??"legacy");
 const known=new Set((history.predictions??[]).map(item=>forecastKey(item.id,item.modelVersion)));
 for(const sportKey of Object.keys(sportConfig)){
  for(const prop of source.sports?.[sportKey]?.props??[]){
   if(!prop?.id||known.has(forecastKey(prop.id,prop.model?.modelVersion)))continue;
   const probability=Number(prop.model?.probability??prop.probability);
   const line=Number(prop.point);
   const recordedAt=source.modelGeneratedAt??source.generatedAt;
   const start=Date.parse(prop.commenceTime), recorded=Date.parse(recordedAt);
   if(!Number.isFinite(probability)||!Number.isFinite(line)||!Number.isFinite(start)||!Number.isFinite(recorded)||recorded>=start)continue;
   history.predictions.push({
    id:String(prop.id),sportKey,eventId:String(prop.eventId??""),player:prop.player,
    playerId:prop.model?.playerId??prop.playerId??"",market:prop.market,side:prop.side,
    line,team:prop.team,opponentTeam:prop.opponentTeam??"",
    predictedProbability:probability,rawProbability:prop.model?.rawProbability??null,
    modelVersion:prop.model?.modelVersion??"legacy",commenceTime:prop.commenceTime,
    recordedAt,result:null,actual:null
   });
   known.add(forecastKey(prop.id,prop.model?.modelVersion));
  }
 }
}
function gradePendingPredictions(history,cache){
 for(const prediction of history.predictions??[]){
  if(prediction.result||!prediction.playerId||!prediction.eventId)continue;
  const start=Date.parse(prediction.commenceTime??"");
  if(!Number.isFinite(start)||start>Date.now()||!Number.isFinite(Date.parse(prediction.recordedAt))||Date.parse(prediction.recordedAt)>=start)continue;
  const athleteId=String(prediction.playerId).replace(/^espn:/,"");
  const saved=cache.players?.[prediction.sportKey]?.[athleteId];
  const game=(saved?.games??[]).find(item=>String(item.eventId)===String(prediction.eventId));
  if(!game||!/^[WLT]$/i.test(String(game.gameResult??""))||!Number.isFinite(Date.parse(game.date))||Date.parse(game.date)>=Date.now())continue;
  const actual=statFor(game,prediction.sportKey,prediction.market,"",true);
  if(!Number.isFinite(actual))continue;
  const line=Number(prediction.line);
  prediction.actual=actual;
  prediction.result=actual===line?"push":prediction.side==="Over"?(actual>line?"win":"loss"):(actual<line?"win":"loss");
  prediction.gradedAt=now();
 }
}
function calibratePropPool(rows,sportKey,history){
 const graded=calibrationRows(history.predictions??[],Date.now()).filter(row=>row.sportKey===sportKey);
 for(const prop of rows??[]){
  const raw=Number(prop.model?.probability??prop.probability);
  if(!Number.isFinite(raw))continue;
  const estimate=calibrateProbability(raw,sportKey,prop.market,prop.side,graded);
  const probability=Number(estimate.probability.toFixed(4));
  prop.model??={};
  prop.model.modelVersion=MODEL_VERSION;
  prop.model.rawProbability=Number(raw.toFixed(4));
  prop.model.calibrationSampleSize=estimate.sampleSize;
  prop.model.calibratedProbability=probability;
  prop.model.calibrationApplied=estimate.applied;
  prop.model.probability=probability;
  prop.model.price=fairAmericanOdds(probability);
  prop.probability=probability;
  prop.price=prop.model.price;
  prop.model.method=(prop.model.method??"ESPN player-history model")+"; "+(estimate.applied?"learned adjustment":"uncalibrated cold start")+" ("+estimate.sampleSize+" comparable settled forecasts)";
 }
}
function summarizePredictionHistory(history){
 const sports={};
 for(const sportKey of Object.keys(sportConfig)){
  const all=(history.predictions??[]).filter(item=>item.sportKey===sportKey);
  const wins=all.filter(item=>item.result==="win").length;
  const losses=all.filter(item=>item.result==="loss").length;
  const pushes=all.filter(item=>item.result==="push").length;
  const settled=wins+losses;
  const pending=all.filter(item=>!item.result).length;
  sports[sportKey]={graded:wins+losses+pushes,settled,wins,losses,pushes,pending,accuracy:settled?Number((wins/settled).toFixed(4)):null,learning:calibrationMetrics(calibrationRows(all,Date.now())),previousModelLearning:calibrationMetrics(calibrationRows(all,Date.now(),"walk-forward-v2"))};
 }
 return {generatedAt:now(),totalPredictions:(history.predictions??[]).length,sports};
}
function buildHistoryProps(bucket,sportKey,rosters,events,quality){
 const nowMs=Date.now(),upcoming=events.filter(e=>validPregameEvent(e,nowMs));
 const teamEvents=new Map();
 for(const event of upcoming){
  for(const team of [event.home_team,event.away_team]){
   const key=norm(team);
   if(!teamEvents.has(key))teamEvents.set(key,[]);
   teamEvents.get(key).push(event);
  }
 }
 const output=[];
 for(const roster of uniqueCurrentRosters(rosters)){
  if(!rosterEligible(roster,quality,nowMs))continue;
  const rosterEvents=teamEvents.get(norm(roster.team))??[];
  if(!rosterEvents.length||!roster.espn_athlete_id)continue;
  const saved=bucket[String(roster.espn_athlete_id)];
  const games=eligibleHistory(saved,sportKey,nowMs);
  const playedGames=sportKey==="basketball_nba"?games.filter(game=>{const stats=Object.assign({},...Object.values(game.categories??{}));const minutes=stats.min??stats.minutes;return minutes==null||minutes>0;}):games;
  const historicalSeasonsChecked=Object.keys(saved?.seasonFetchedAt??{}).length;
  if(playedGames.length<6)continue;
  const position=String(roster.position??"").toUpperCase();
  if(!hasRecentRole(playedGames,sportKey,position))continue;
  const profileCache=new Map();
  // A team can play more than once in the seven-day window. Generate a fresh
  // set of event-specific props for every scheduled matchup instead of
  // overwriting earlier events in a single team->event map.
  for(const event of rosterEvents){
   const candidates=[];
   const isHome=norm(event.home_team)===norm(roster.team);
   const opponentTeam=isHome?event.away_team:event.home_team;
   const opponentAbbr=isHome?event.away_abbr:event.home_abbr;
   const opponentGames=playedGames.filter(game=>{
    const logged=norm(game.opponent),full=norm(opponentTeam),abbr=norm(opponentAbbr);
    return Boolean(logged)&&((full.length>=4&&(logged===full||logged.includes(full)||full.includes(logged)))||(abbr.length>=2&&logged===abbr));
   });
   for(const market of PROP_MARKETS[sportKey]){
   if(sportKey==="football_nfl"&&((market.startsWith("player_pass_")||market==="player_interceptions")&&position!=="QB"||(market==="player_rec_yds"||market==="player_receptions")&&!["WR","TE","RB","FB"].includes(position)||(["player_rush_yds","player_rush_attempts"].includes(market))&&!["RB","QB","WR","FB"].includes(position)))continue;
   if(!profileCache.has(market)){
    const values=playedGames.map(g=>statFor(g,sportKey,market,roster.position,true)).filter(Number.isFinite);
    const learned=prequentialProfile(values,market==="player_anytime_td");
    profileCache.set(market,{values,learned});
   }
   const {values,learned}=profileCache.get(market);
   if(!learned||values.length<6)continue;
   const recent5=weightedMean(values.slice(0,5)),recent10=weightedMean(values.slice(0,10)),recent20=weightedMean(values.slice(0,20));
   const opponentValues=opponentGames.map(game=>statFor(game,sportKey,market,roster.position,true)).filter(Number.isFinite);
   const opponentMean=opponentValues.length>=4?weightedMean(opponentValues.slice(0,10)):null;
   const baseProjection=learned.projection;
   const matchupWeight=opponentMean===null?0:Math.min(.15,opponentValues.length/(opponentValues.length+30));
   const projection=(1-matchupWeight)*baseProjection+matchupWeight*(opponentMean??baseProjection);
   // A player can still have zero historical outcomes; only suppress forecasts displayed as 0.0.
   if(!Number.isFinite(projection)||Number(Number(projection.toFixed(2)).toFixed(1))===0)continue;
   for(const candidate of modelLines(values,market==="player_anytime_td")){
    const {side,line}=candidate;
    const estimate=estimatePropProbability(values,learned,projection,line,side,opponentValues);
    const {probability,sd,opponentHitRate}=estimate;
    if(probability<.55)continue;
    const fairPrice=fairAmericanOdds(probability);
    const sideValues=values;
    candidates.push({
     id:[sportKey,event.id??event.uid??"",roster.espn_athlete_id,market,side,line].join(":"),
     sportKey,sportLabel:sportKey==="football_nfl"?"NFL":"NBA",
     eventId:String(event.id??event.uid??""),player:roster.name,team:roster.team,opponentTeam,
     market,period:"FULL",point:line,side,price:fairPrice,bookmaker:"Model fair odds",
     probability:Number(probability.toFixed(4)),commenceTime:event.commence_time,
     homeTeam:event.home_team,awayTeam:event.away_team,bookCount:0,books:[],
     maxAgeSeconds:null,estimatedLine:true,
     model:{
      side,probability:Number(probability.toFixed(4)),projectedStat:Number(projection.toFixed(2)),
      sampleSize:values.length,effectiveSampleSize:Number(estimate.effective.toFixed(2)),confidence:estimate.effective>=12?"medium":"low",last5:Number(recent5.toFixed(2)),last10:Number(recent10.toFixed(2)),last20:Number(recent20.toFixed(2)),
      opponentSampleSize:opponentValues.length,opponentMean:opponentMean===null?null:Number(opponentMean.toFixed(2)),opponentHitRate:opponentHitRate===null?null:Number(opponentHitRate.toFixed(4)),historicalSeasonsChecked,
      hit5:recentHitRecord(sideValues.slice(0,5),line,side),hit10:recentHitRecord(sideValues.slice(0,10),line,side),hit20:recentHitRecord(sideValues.slice(0,20),line,side),
      standardDeviation:Number(sd.toFixed(2)),price:fairPrice,bookmaker:"Model fair odds",
      priceSource:"Model-derived fair odds; not a DraftKings quote",
      modelVersion:MODEL_VERSION,walkForwardTests:learned.residuals.length,walkForwardMAE:learned.prequentialMAE,
      probabilityBacktestTests:learned.probabilityTests,baselineBrier:learned.baselineBrier,residualBrier:learned.residualBrier,residualWeight:Number(estimate.residualWeight.toFixed(4)),baselineProbability:Number(estimate.baselineProbability.toFixed(4)),
      horizonWeights:learned.weights.map(w=>Number(w.toFixed(4))),
      method:"ESPN game logs ("+historicalSeasonsChecked+"/5 historical seasons queried); prequential short/mid/long horizon forecasts; skill-gated residual distribution; effective-sample shrinkage; matchup effect",
      // Completed pregame stat values only (newest first). These support
      // descriptive manual line checks, not calibrated probabilities on
      // alternate market lines.
      lineCheckValues:values.slice(0,60).filter(Number.isFinite),
      // Compact pregame outcome history enables same-event dependency estimates.
      dependencyOutcomes:playedGames.slice(0,60).flatMap(game=>{
       const actual=statFor(game,sportKey,market,roster.position,true);
       return game.eventId&&Number.isFinite(actual)&&actual!==line?[[String(game.eventId),side==="Over"?Number(actual>line):Number(actual<line)]]:[];
      }),
      playerId:"espn:"+roster.espn_athlete_id,gameLogFetchedAt:saved.fetchedAt,
      rosterFetchedAt:roster.rosterFetchedAt,injuryFetchedAt:quality.injuries.fetchedAt,
      scheduleFetchedAt:quality.schedule.fetchedAt,lastCompletedGameAt:games[0].date,
      source:"ESPN public athlete gamelog",estimatedLine:true
     }
    });
   }
   }
   candidates.sort((a,b)=>b.probability-a.probability);
   output.push(...candidates);
  }
 }
 return output.sort((a,b)=>b.probability-a.probability);
}

async function main(){
 const propsData=JSON.parse(await fs.readFile(PROP_FILE,"utf8"));
 const previousPropsData=JSON.parse(JSON.stringify(propsData));
 let predictionHistory={generatedAt:null,predictions:[]};
 try{predictionHistory=JSON.parse(await fs.readFile(HISTORY_FILE,"utf8"));}catch{}
 predictionHistory.predictions??=[];
 // Featured prop candidates are generated exclusively from ESPN player game logs below.
 // Game-log projections are generated from cached ESPN history even when sportsbook feeds are stale or unavailable.
 const dfs=JSON.parse(await fs.readFile(DFS_FILE,"utf8"));
 let cache={generatedAt:null,provider:"ESPN public athlete gamelog API",players:{basketball_nba:{},football_nfl:{}}};
 try{cache=JSON.parse(await fs.readFile(CACHE_FILE,"utf8"));}catch{}
 cache.players??={basketball_nba:{},football_nfl:{}};
 const modelSummary={};
 for(const sportKey of Object.keys(sportConfig)){
  const source=dfs.research?.sports?.[sportKey]??{};
  const quality=source.sourceQuality;
  const rosters=uniqueCurrentRosters(source.rosters??[]).filter(roster=>rosterEligible(roster,quality));
  // Never seed player selection from sportsbook or imported prop feeds. Rank only ESPN roster players
  // using cached recent-game fantasy history, then derive every prop line and fair price from game logs.
  const upcomingTeams=new Set((source.events??[]).filter(event=>validPregameEvent(event)).flatMap(event=>[teamKey(event.home_team),teamKey(event.away_team)]));
  const historyProjection=new Map((dfs.sports?.[sportKey]??[]).map(row=>[norm(row.name),Number(row.projection)||0]));
  // Balance the cached-history sample across every upcoming team. A single global
  // projection ranking previously over-selected a few NFL teams and left other
  // matchups with zero props, so no ten-leg game builder could appear for them.
  const byTeam=new Map();
  for(const roster of rosters.filter(p=>upcomingTeams.has(teamKey(p.team)))){
   const key=String(roster.espn_athlete_id),team=norm(roster.team);
   const saved=cache.players?.[sportKey]?.[key];
   const historyScore=historyProjection.get(norm(roster.name))??(saved?.games?.length??0)*0.01;
   const position=String(roster.position??"").toUpperCase();
   const positionPriority=sportKey==="football_nfl"?({QB:100,RB:90,WR:80,TE:70,FB:50}[position]??0):0;
   const item={roster,score:historyScore+positionPriority};
   if(!byTeam.has(team))byTeam.set(team,new Map());
   const existing=byTeam.get(team).get(key);
   if(!existing||item.score>existing.score)byTeam.get(team).set(key,item);
  }
  const teamGroups=[...byTeam.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([team,players])=>[team,[...players.values()].sort((a,b)=>b.score-a.score)]);
  const selected=[];
  const playerLimit=MAX_PLAYERS_PER_SPORT[sportKey]??240;
  for(let round=0;selected.length<playerLimit;round++){
   let added=false;
   for(const [,players] of teamGroups){
    if(players[round]&&selected.length<playerLimit){selected.push(players[round]);added=true;}
   }
   if(!added)break;
  }
  const bucket=cache.players[sportKey]??(cache.players[sportKey]={});
  const cfg=sportConfig[sportKey];
  let fetched=0,failed=0;
  const refreshEvents=dfs.research?.sports?.[sportKey]?.events??[];
  const pendingByAthlete=new Map();
  for(const row of predictionHistory.predictions??[]){
   if(row.sportKey!==sportKey||row.result||!row.playerId)continue;
   const athlete=String(row.playerId).replace(/^espn:/,"");
   if(!pendingByAthlete.has(athlete))pendingByAthlete.set(athlete,[]);
   pendingByAthlete.get(athlete).push(row);
  }
  const currentRefresh=(saved,roster)=>needsCurrentLogRefresh(saved,Date.now(),{force:FORCE_REFRESH,events:refreshEvents,pending:pendingByAthlete.get(String(roster.espn_athlete_id))??[],team:roster.team,ttlMs:CACHE_TTL_MS});
  const pending=selected.filter(({roster})=>{
   const saved=bucket[String(roster.espn_athlete_id)]??{};
   const currentStale=currentRefresh(saved,roster);
   const seasonSlot=Math.floor(Date.now()/3600000)%5;
   const historySeason=new Date().getFullYear()-seasonSlot;
   const seasonFetchedAt={...(saved.seasonFetchedAt??{})};
   const historyStale=FORCE_REFRESH||!seasonFetchedAt[historySeason]||Date.now()-Date.parse(seasonFetchedAt[historySeason])>=7*24*60*60*1000;
   return currentStale||historyStale;
  });
  for(let i=0;i<pending.length;i+=CONCURRENCY){
   const batch=await Promise.allSettled(pending.slice(i,i+CONCURRENCY).map(async({roster})=>{
    const id=String(roster.espn_athlete_id);
    const baseUrl="https://site.web.api.espn.com/apis/common/v3/sports/"+cfg.sport+"/"+cfg.league+"/athletes/"+encodeURIComponent(id)+"/gamelog";
    const saved=bucket[id]??{};
    let mergedGames=Array.isArray(saved.games)?saved.games:[];
    let latestPayload=null;
    const currentStale=currentRefresh(saved,roster);
    const seasonSlot=Math.floor(Date.now()/3600000)%5;
    const historySeason=new Date().getFullYear()-seasonSlot;
    const seasonFetchedAt=saved.seasonFetchedAt??{};
    const historyStale=FORCE_REFRESH||!seasonFetchedAt[historySeason]||Date.now()-Date.parse(seasonFetchedAt[historySeason])>=7*24*60*60*1000;
    if(currentStale){
     const response=await fetch(baseUrl,{headers:{Accept:"application/json","User-Agent":"ParlayBuilder-free-player-model/1.0"},signal:AbortSignal.timeout(15000)});
     if(!response.ok)throw new Error("ESPN current gamelog HTTP "+response.status);
     latestPayload=await response.json();
     mergedGames=[...mergedGames.filter(game=>new Date(game.date).getFullYear()!==new Date().getFullYear()),...parseGameLog(latestPayload)];
    }
    let historyFailures=[];
    if(historyStale){
     try{
      const response=await fetch(baseUrl+"?season="+historySeason,{headers:{Accept:"application/json","User-Agent":"ParlayBuilder-free-player-model/1.0"},signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw new Error("ESPN "+historySeason+" gamelog HTTP "+response.status);
      const seasonGames=parseGameLog(await response.json());
      const byEvent=new Map(mergedGames.map(game=>[String(game.eventId),game]));
      for(const game of seasonGames)byEvent.set(String(game.eventId),game);
      mergedGames=[...byEvent.values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
      seasonFetchedAt[historySeason]=now();
     }catch(error){
      historyFailures.push(historySeason+": "+String(error?.message??error).slice(0,120));
     }
    }
    const byEvent=new Map();
    for(const game of mergedGames)byEvent.set(String(game.eventId),game);
    mergedGames=[...byEvent.values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
    bucket[id]={...saved,playerName:roster.name,team:roster.team,position:roster.position??"",athleteId:id,fetchedAt:currentStale?now():(saved.fetchedAt??now()),seasonFetchedAt,games:mergedGames,error:mergedGames.length?null:"No parsed completed game rows",historyFailures};
    if(latestPayload){
     if(!cache.diagnostics)cache.diagnostics={};
     if(!cache.diagnostics[sportKey])cache.diagnostics[sportKey]={payloadKeys:Object.keys(latestPayload),rootLabels:latestPayload.labels??null,rootCategories:latestPayload.categories??null,seasonTypes:(latestPayload.seasonTypes??[]).map(st=>({displayName:st.displayName,categories:(st.categories??[]).map(cat=>({name:cat.name,displayName:cat.displayName,labels:cat.labels??null,sampleStats:cat.events?.[0]?.stats??null,sampleRowKeys:cat.events?.[0]?Object.keys(cat.events[0]):[]}))}))};
    }
    return mergedGames.length;
   }));
   batch.forEach(result=>{if(result.status==="fulfilled"){fetched++;}else{failed++;}});
  }
  const historyProjections=buildDkHistoryProjections(bucket,sportKey,rosters,dfs.research?.sports?.[sportKey]?.events??[]);
  const historyProps=buildHistoryProps(bucket,sportKey,rosters,source.events??[],quality);
  const historySeasons=Array.from({length:5},(_,index)=>new Date().getFullYear()-index);
  const playersWithAllFiveSeasons=selected.filter(({roster})=>{
   const years=bucket[String(roster.espn_athlete_id)]?.seasonFetchedAt??{};
   return historySeasons.every(year=>Boolean(years[year]));
  }).length;
  const playersWithAnyHistoricalSeason=selected.filter(({roster})=>
   Object.keys(bucket[String(roster.espn_athlete_id)]?.seasonFetchedAt??{}).length>0
  ).length;
  const historyCoverage={seasons:historySeasons,playersWithAllFiveSeasons,playersWithAnyHistoricalSeason,selectedPlayers:selected.length,completePercent:selected.length?Number((playersWithAllFiveSeasons/selected.length*100).toFixed(1)):0,backfillStatus:playersWithAllFiveSeasons===selected.length?"complete":"in-progress"};
  propsData.sports??={};
  propsData.sports[sportKey]={status:quality?.schedule?.status==="fresh"&&quality?.injuries?.status==="fresh"?"history-estimated":"source-unavailable",source:"ESPN public player game logs, rosters and injury reports",props:historyProps,qualifiedProps:historyProps.length,estimatedLines:true,historyCoverage,sourceQuality:{schedule:quality?.schedule??{status:"unavailable"},injuries:{status:quality?.injuries?.status??"unavailable",fetchedAt:quality?.injuries?.fetchedAt??null,upstreamAt:quality?.injuries?.upstreamAt??null},rosters:quality?.rosters??{status:"unavailable"}}};

  dfs.sports??={};dfs.sports[sportKey]=historyProjections;
  modelSummary[sportKey]={rosterMatchedPlayers:rosters.length,selectedPlayers:selected.length,selectedTeams:teamGroups.length,fetched,failed,historyProjectionPlayers:historyProjections.length,historyEstimatedProps:historyProps.length,playersWithAllFiveSeasons,playersWithAnyHistoricalSeason,historySeasons,cacheEntries:Object.keys(bucket).length};
 }
 // Grade prior picks from completed ESPN player game logs, then calibrate new probabilities.
 recordPredictionCandidates(predictionHistory,previousPropsData);
 gradePendingPredictions(predictionHistory,cache);
 for(const sportKey of Object.keys(sportConfig)){
  const pool=propsData.sports?.[sportKey]?.props??[];
  calibratePropPool(pool,sportKey,predictionHistory);
  const counts=new Map();
  const best=pool.filter(prop=>prop.probability>=.55).sort((a,b)=>b.probability-a.probability).filter(prop=>{
   const key=prop.eventId+"|"+prop.model.playerId;
   const count=counts.get(key)??0;
   if(count>=3)return false;
   counts.set(key,count+1);return true;
  });
  propsData.sports[sportKey].props=best;
  propsData.sports[sportKey].qualifiedProps=best.length;
  modelSummary[sportKey].historyEstimatedProps=best.length;
 }
 propsData.generatedAt=now(); propsData.modelGeneratedAt=propsData.generatedAt;
 recordPredictionCandidates(predictionHistory,propsData);
 // Keep settled learning evidence separately from pending forecasts so a busy
 // new slate cannot evict all of the model's feedback in one refresh.
 const validPending=predictionHistory.predictions.filter(row=>!row.result&&Date.parse(row.commenceTime)>Date.now()-14*86400000).slice(-8000);
 const settledRows=predictionHistory.predictions.filter(row=>row.result).slice(-12000);
 predictionHistory.predictions=[...settledRows,...validPending].sort((a,b)=>Date.parse(a.recordedAt)-Date.parse(b.recordedAt));
 predictionHistory.summary=summarizePredictionHistory(predictionHistory);
 predictionHistory.generatedAt=now();
 await fs.writeFile(HISTORY_FILE,JSON.stringify(predictionHistory,null,2)+"\n");
 for(const sportKey of Object.keys(sportConfig)){
  const summary=predictionHistory.summary.sports[sportKey];
  if(propsData.sports?.[sportKey])propsData.sports[sportKey].calibration=summary;
 }
 cache.generatedAt=now();
 await fs.writeFile(CACHE_FILE,JSON.stringify(cache,null,2)+"\n");
 propsData.provider="ESPN public athlete gamelog";
 propsData.modelProvider="ESPN public athlete gamelog";
 propsData.estimatedLines=true;
 propsData.generatedAt=now();
 propsData.modelGeneratedAt=now();
 await fs.writeFile(PROP_FILE,JSON.stringify(propsData,null,2)+"\n");
 dfs.generatedAt=now();dfs.historyProjectionProvider="ESPN recent game logs + DraftKings fantasy scoring";dfs.historyProjectionGeneratedAt=now();
 await fs.writeFile(DFS_FILE,JSON.stringify(dfs,null,2)+"\n");
 console.log(JSON.stringify({modelProvider:propsData.modelProvider,modelGeneratedAt:propsData.modelGeneratedAt,sports:modelSummary},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error("ESPN player model failed:",error);process.exitCode=1;});
