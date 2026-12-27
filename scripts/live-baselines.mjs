import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { statFor, PROP_MARKETS } from "./espn-model.mjs";
import { MODEL_VERSION, prequentialProfile, estimatePropProbability, modelLines } from "./prediction-learning.mjs";

const SPORT_KEYS=["football_nfl","basketball_nba"];
const FILE="public/data/live-baselines.json";
const PROP_FILE="public/data/player-props.json";
const CACHE_FILE="public/data/player-game-logs.json";
const DFS_FILE="public/data/dfs-projections.json";
const HOUR=3600000;
const RECONSTRUCTED="historical-as-of-kickoff";
const retain=(start,now)=>Number.isFinite(start)&&start>now-8*HOUR&&start<=now+36*HOUR;
const normalize=value=>String(value??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const athleteId=value=>String(value??"").replace(/^espn:/i,"");
const athleteMarket=row=>[athleteId(row.model?.playerId),row.market].join("|");
const compactModel=model=>Object.fromEntries(["projectedStat","standardDeviation","sampleSize","effectiveSampleSize","playerId","last5","last10","last20","modelVersion","confidence","walkForwardMAE"].filter(key=>model?.[key]!=null).map(key=>[key,model[key]]));

function eligibleRow(row,sourceTime,now){
 const start=Date.parse(row?.commenceTime);
 return row?.id&&row?.eventId&&row?.player&&row?.market&&retain(start,now)&&sourceTime<start&&
   Number.isFinite(row.model?.projectedStat)&&row.model.projectedStat>0&&
   Number.isFinite(row.model?.standardDeviation)&&row.model.standardDeviation>0&&
   Number(row.model?.sampleSize)>=6&&!!row.model?.playerId;
}
function usableLivePregame(row){
 const sample=Number(row.model?.sampleSize),effective=Number(row.model?.effectiveSampleSize??Math.min(sample,30));
 return row.baselineType!==RECONSTRUCTED&&sample>=8&&effective>=6&&Number.isFinite(row.point)&&
   ["Over","Under"].includes(row.side)&&Number.isFinite(Date.parse(row.baselineRecordedAt));
}
function compactPregame(row,key,recordedAt){
 return {id:row.id,eventId:String(row.eventId),player:row.player,market:row.market,team:row.team,opponentTeam:row.opponentTeam,
   sportKey:key,side:row.side,point:row.point,probability:row.probability,price:row.price,commenceTime:row.commenceTime,
   baselineRecordedAt:recordedAt,baselineType:"recorded-pregame",estimatedLine:true,model:{...compactModel(row.model),baselineType:"recorded-pregame"}};
}
function mergePregame(events,row,key,recordedAt,now){
 const sourceTime=Date.parse(recordedAt),start=Date.parse(row.commenceTime);
 if(!Number.isFinite(sourceTime)||sourceTime>now||!eligibleRow(row,sourceTime,now))return;
 const id=String(row.eventId);
 let entry=events[id];
 if(entry&&Date.parse(entry.commenceTime)!==start){
   if(Date.parse(entry.recordedAt)>=sourceTime)return;
   entry=null;
 }
 if(!entry)events[id]=entry={eventId:id,commenceTime:new Date(start).toISOString(),recordedAt,props:[]};
 const marketKey=athleteMarket(row),existing=entry.props.filter(p=>athleteMarket(p)===marketKey);
 const newest=Math.max(-Infinity,...existing.map(p=>Date.parse(p.baselineRecordedAt)).filter(Number.isFinite));
 if(newest>sourceTime)return;
 if(newest<sourceTime)entry.props=entry.props.filter(p=>athleteMarket(p)!==marketKey);
 if(!entry.props.some(p=>String(p.id)===String(row.id)))entry.props.push(compactPregame(row,key,recordedAt));
 if(!entry.recordedAt||Date.parse(entry.recordedAt)<sourceTime)entry.recordedAt=recordedAt;
}

// Prior completed game records alone form reconstructed projections. The
// event ID is excluded independently of its timestamp because ESPN game-log
// dates can be rounded to the event's calendar date.
export function historicalGamesBeforeKickoff(saved,eventId,kickoff){
 const seen=new Set(),games=[];
 for(const game of Array.isArray(saved?.games)?saved.games:[]){
   const id=String(game?.eventId??""),date=Date.parse(game?.date);
   if(!id||id===String(eventId)||seen.has(id)||!Number.isFinite(date)||date>=kickoff||
      game.gameProcessed===false||game.game_processed===false||game.completed===false||game.is_live===true||
      /IN_PROGRESS|LIVE|POSTPON|CANCEL|SUSPEND/i.test(String(game.status??"")))continue;
   seen.add(id);games.push(game);
 }
 return games.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
}
function activeEvent(event,now){
 const start=Date.parse(event.commence_time??event.commenceTime);
 const status=String(event.status??event.statusDetail??"");
 return Number.isFinite(start)&&start<=now&&retain(start,now)&&
   !/FINAL|COMPLETE|CANCEL|POSTPON|SUSPEND|DELAY/i.test(status)&&
   (event.is_live===true||/IN_PROGRESS|HALFTIME|END_PERIOD|LIVE/i.test(status));
}
function teamMatcher(event){
 const keys=new Set([event.home_team,event.away_team,event.homeTeam,event.awayTeam,event.home_abbr,event.away_abbr].map(normalize).filter(Boolean));
 return value=>keys.has(normalize(value));
}
function weightedMean(values){
 let sum=0,total=0;
 values.forEach((v,i)=>{const w=.9**i;sum+=v*w;total+=w;});
 return total?sum/total:null;
}
// Rebuild only missing athlete/market baselines for active games. Reconstructed
// input uses dated historical outcomes, not post-kickoff model snapshots or
// current-game stats. It has no saved pregame prediction or calibrated probability.
export function reconstructActiveBaselines(events,key,cache,dfs,now){
 const sport=dfs?.research?.sports?.[key]??{},bucket=cache?.players?.[key]??{};
 const roster=new Map((sport.rosters??[]).filter(p=>p.espn_athlete_id||p.player_id).map(p=>[athleteId(p.espn_athlete_id??p.player_id),p]));
 for(const event of sport.events??[]){
  if(!activeEvent(event,now))continue;
  const id=String(event.id??event.espnId??""),cutoff=Date.parse(event.commence_time??event.commenceTime);
  if(!id||!Number.isFinite(cutoff))continue;
  const historyCutoff=new Date(cutoff).toISOString(),computedAt=new Date(now).toISOString();
  let entry=events[id];
  if(!entry||Date.parse(entry.commenceTime)!==cutoff)events[id]=entry={eventId:id,commenceTime:historyCutoff,recordedAt:null,props:[]};
  const existing=new Set(entry.props.filter(usableLivePregame).map(athleteMarket));
  const inGameTeam=teamMatcher(event);
  for(const [cacheId,saved] of Object.entries(bucket)){
   const playerId=athleteId(saved?.athleteId??cacheId),member=roster.get(playerId);
   const team=member?.team??saved?.team,player=member?.name??member?.player_name??saved?.playerName;
   if(!playerId||!player||!inGameTeam(team))continue;
   const position=member?.position??saved?.position??"";
   const games=historicalGamesBeforeKickoff(saved,id,cutoff).filter(game=>{
     if(key!=="basketball_nba")return true;
     const stats=Object.assign({},...Object.values(game.categories??{})),minutes=stats.min??stats.minutes;
     return minutes==null||minutes>0;
   });
   if(games.length<8)continue;
   for(const market of PROP_MARKETS[key]??[]){
    const marker=[playerId,market].join("|");
    if(existing.has(marker))continue;
    const samples=games.map(game=>({game,value:statFor(game,key,market,position,true)})).filter(row=>Number.isFinite(row.value));
    if(samples.length<8)continue;
    const values=samples.map(row=>row.value),profile=prequentialProfile(values,market==="player_anytime_td");
    if(!profile||!Number.isFinite(profile.projection)||profile.projection<=0)continue;
    const ref=modelLines(values,market==="player_anytime_td")[0];
    if(!ref||!Number.isFinite(ref.line))continue;
    // Probability is used internally only to recover the effective sample
    // count and uncertainty. It is not stored as a forecast after kickoff.
    const estimate=estimatePropProbability(values,profile,profile.projection,ref.line,ref.side,[]);
    if(!Number.isFinite(estimate.sd)||estimate.sd<=0||estimate.effective<6)continue;
    const projectedStat=Number(profile.projection.toFixed(2));
    if(projectedStat<=0)continue;
    const historyEventIds=samples.map(row=>String(row.game.eventId)),historyEndAt=new Date(Date.parse(samples[0].game.date)).toISOString();
    const lineage={baselineType:RECONSTRUCTED,historyCutoff,computedAt,historyEndAt,historyEventIds};
    entry.props.push({
      id:[key,id,playerId,market,"historical-as-of-kickoff"].join(":"),eventId:id,player,market,team,sportKey:key,
      side:ref.side,point:ref.line,commenceTime:historyCutoff,baselineRecordedAt:null,estimatedLine:true,
      ...lineage,model:{projectedStat,standardDeviation:Number(estimate.sd.toFixed(2)),sampleSize:values.length,
        effectiveSampleSize:Number(estimate.effective.toFixed(2)),playerId:"espn:"+playerId,
        last5:weightedMean(values.slice(0,5)),last10:weightedMean(values.slice(0,10)),last20:weightedMean(values.slice(0,20)),
        modelVersion:MODEL_VERSION,confidence:"historical-reconstruction",walkForwardMAE:profile.prequentialMAE,
        ...lineage}
    });
    existing.add(marker);
   }
  }
  if(!entry.props.length)delete events[id];
 }
}
export function collectLiveBaselines(snapshots,previous={},now=Date.now(),historyContext={}){
 const sports={};
 for(const key of SPORT_KEYS){
  const prior=previous.sports?.[key]?.events??{},events={};
  for(const entry of Object.values(prior)){
   for(const row of Array.isArray(entry.props)?entry.props:[]){
    // Rebuild reconstructions from historical rows for each active refresh.
    // Do not convert a reconstruction's computedAt into a pregame timestamp.
    if(row.baselineType===RECONSTRUCTED||row.model?.baselineType===RECONSTRUCTED)continue;
    mergePregame(events,row,key,row.baselineRecordedAt??entry.recordedAt,now);
   }
  }
  for(const source of snapshots){
   const recordedAt=source?.modelGeneratedAt??source?.generatedAt;
   const sourceTime=Date.parse(recordedAt);
   if(!Number.isFinite(sourceTime)||sourceTime>now)continue;
   for(const row of source.sports?.[key]?.props??[]){
    if(row.baselineType===RECONSTRUCTED||row.model?.baselineType===RECONSTRUCTED)continue;
    mergePregame(events,row,key,recordedAt,now);
   }
  }
  if(historyContext.cache&&historyContext.dfs)reconstructActiveBaselines(events,key,historyContext.cache,historyContext.dfs,now);
  sports[key]={events};
 }
 return {generatedAt:new Date(now).toISOString(),sports};
}
// On first rollout, recover a few recent committed player-prop snapshots so
// games that have already started have a real, pre-start baseline. Never use
// a historical Git commit's timestamp in place of the feed's own timestamp.
export function readRecentCommittedSnapshots(limit=8){
 try{
   const revisions=execFileSync("git",["log","-n",String(limit),"--format=%H","--",PROP_FILE],{encoding:"utf8"}).trim().split(/\s+/).filter(Boolean);
   const snapshots=[];
   for(const revision of revisions){
    try{snapshots.push(JSON.parse(execFileSync("git",["show",revision+":"+PROP_FILE],{encoding:"utf8",maxBuffer:50*1024*1024})));}catch(error){
      console.warn("Skipping unavailable historical baseline snapshot:",revision,error?.message?.split("\n")[0]);
    }
   }
   return snapshots;
 }catch{return [];}
}
async function main(){
 const read=async(path,fallback)=>{try{return JSON.parse(await fs.readFile(path,"utf8"));}catch(error){if(error.code==="ENOENT"&&fallback!==undefined)return fallback;throw error;}};
 const [props,prior,cache,dfs]=await Promise.all([read(PROP_FILE),read(FILE,{}),read(CACHE_FILE,{}),read(DFS_FILE,{})]);
 // The committed HEAD's props are especially useful when an event begins
 // between hourly jobs; guard against older baseline retention gaps.
 const backups=readRecentCommittedSnapshots(prior.generatedAt?1:8);
 const result=collectLiveBaselines([...backups,props],prior,Date.now(),{cache,dfs});
 await fs.writeFile(FILE,JSON.stringify(result)+"\n");
 const summary=Object.fromEntries(SPORT_KEYS.map(key=>[key,{games:Object.keys(result.sports[key].events).length,props:Object.values(result.sports[key].events).reduce((n,event)=>n+event.props.length,0)}]));
 console.log("Live baselines (recorded pregame + historical-as-of-kickoff reconstruction):",JSON.stringify(summary));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error);process.exitCode=1;});
