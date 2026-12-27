import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SPORT_KEYS=["football_nfl","basketball_nba"];
const FILE="public/data/live-baselines.json";
const PROP_FILE="public/data/player-props.json";
const HOUR=3600000;
const retain=(start,now)=>Number.isFinite(start)&&start>now-8*HOUR&&start<=now+36*HOUR;
const compactModel=model=>Object.fromEntries(["projectedStat","standardDeviation","sampleSize","effectiveSampleSize","playerId","last5","last10","last20","modelVersion","confidence","walkForwardMAE"].filter(key=>model?.[key]!=null).map(key=>[key,model[key]]));

function eligibleRow(row,sourceTime,now){
 const start=Date.parse(row?.commenceTime);
 return row?.id&&row?.eventId&&row?.player&&row?.market&&retain(start,now)&&sourceTime<start&&
   Number.isFinite(row.model?.projectedStat)&&Math.abs(row.model.projectedStat)>=.05&&
   Number.isFinite(row.model?.standardDeviation)&&row.model.standardDeviation>0&&
   Number(row.model?.sampleSize)>=6&&!!row.model?.playerId;
}

export function collectLiveBaselines(snapshots,previous={},now=Date.now()){
 const sports={};
 for(const key of SPORT_KEYS){
  const prior=previous.sports?.[key]?.events??{},events={};
  for(const [eventId,entry] of Object.entries(prior)){
    const start=Date.parse(entry.commenceTime),recorded=Date.parse(entry.recordedAt);
    if(retain(start,now)&&Number.isFinite(recorded)&&recorded<start&&recorded<=now&&Array.isArray(entry.props)&&entry.props.length){
      events[eventId]=entry;
    }
  }
  for(const source of snapshots){
   const recordedAt=source?.modelGeneratedAt??source?.generatedAt;
   const sourceTime=Date.parse(recordedAt);
   if(!Number.isFinite(sourceTime)||sourceTime>now)continue;
   const grouped=new Map();
   for(const row of source.sports?.[key]?.props??[]){
    if(!eligibleRow(row,sourceTime,now))continue;
    const id=String(row.eventId),start=Date.parse(row.commenceTime);
    const old=events[id];
    if(old&&Date.parse(old.recordedAt)>=sourceTime)continue;
    if(!grouped.has(id))grouped.set(id,{eventId:id,commenceTime:row.commenceTime,recordedAt,props:[]});
    const group=grouped.get(id);
    if(Date.parse(group.commenceTime)!==start)continue;
    if(group.props.some(x=>x.id===row.id))continue;
    group.props.push({id:row.id,eventId:id,player:row.player,market:row.market,team:row.team,opponentTeam:row.opponentTeam,
      sportKey:key,side:row.side,point:row.point,probability:row.probability,price:row.price,commenceTime:row.commenceTime,
      baselineRecordedAt:recordedAt,estimatedLine:true,model:compactModel(row.model)});
   }
   for(const [id,entry] of grouped)events[id]=entry;
  }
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
 const [props,prior]=await Promise.all([read(PROP_FILE),read(FILE,{})]);
 // The committed HEAD's props are especially useful when an event begins
 // between hourly jobs; guard against older baseline retention gaps.
 const backups=readRecentCommittedSnapshots(prior.generatedAt?1:8);
 const result=collectLiveBaselines([...backups,props],prior);
 await fs.writeFile(FILE,JSON.stringify(result)+"\n");
 const summary=Object.fromEntries(SPORT_KEYS.map(key=>[key,{games:Object.keys(result.sports[key].events).length,props:Object.values(result.sports[key].events).reduce((n,event)=>n+event.props.length,0)}]));
 console.log("Verified pregame live baselines:",JSON.stringify(summary));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error);process.exitCode=1;});
