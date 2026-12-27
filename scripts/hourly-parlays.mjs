import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { buildGameParlayVariants, simulateGameParlay, COMBO_MODEL_VERSION, normalizePlayerName } from "../src/parlay-engine.js";
import { settleParlayLedger, registerLiveForecasts, registrationKey, buildProspectiveCalibration, parlayLearningMetrics } from "./parlay-learning.mjs";

const SPORTS={football_nfl:"NFL",basketball_nba:"NBA"};
const eastDate=value=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
const round=(x,d=6)=>Number.isFinite(x)?Number(x.toFixed(d)):null;
const comboKey=legs=>legs.map(leg=>String(leg.id)).sort().join("|");
const iso=ms=>new Date(ms).toISOString();

// Backward-compatible test entry point; production also settles live rows.
export function settleHourlyLedger(previous,history,now){return settleParlayLedger(previous,history,{},now);}
function compactLeg(leg){
  const source=leg.model??{};
  const model=Object.fromEntries(["probability","projectedStat","price","sampleSize","playerId","last5","last10","last20","opponentSampleSize","confidence","modelVersion","calibrationSampleSize","calibrationApplied"].filter(k=>source[k]!=null).map(k=>[k,source[k]]));
  return {id:leg.id,player:leg.player,team:leg.team,market:leg.market,period:leg.period,point:leg.point,side:leg.side,price:leg.price,
    probability:leg.probability,commenceTime:leg.commenceTime,eventId:leg.eventId,opponentTeam:leg.opponentTeam,estimatedLine:leg.estimatedLine,model};
}
function distinctVariants(rows){
 const seen=new Set();
 return (rows??[]).filter(row=>{
  if(!Array.isArray(row.legs)||row.legs.length!==10||new Set(row.legs.map(l=>String(l.id))).size!==10||new Set(row.legs.map(l=>normalizePlayerName(l.player))).size!==10||!Number.isFinite(row.probability)||row.probability<=0||row.probability>=1)return false;
  const key=comboKey(row.legs);if(seen.has(key))return false;
  seen.add(key);return true;
 });
}
function materializeVariant(game,row,category,calibration){
 const rawProbability=row.probability;
 // The held-out gate is tested on the first probability-ranked forecast
 // per game. Do not extrapolate that calibration to return-ranked tickets.
 const fit=category==="probability"?calibration.apply(rawProbability):{probability:rawProbability,applied:false,sampleSize:0,reason:"Return rankings retain raw model probabilities"};
 const simulated=simulateGameParlay({...game,legs:row.legs,complete:true},100);
 return {...row,legs:row.legs.map(compactLeg),complete:true,rawProbability:round(rawProbability),probability:round(fit.probability),
  modeledReturn:round(row.modeledReturn??row.illustrativeReturn,2),
  predictionMethod:(row.predictionMethod??row.probabilityMethod??simulated.probabilityMethod??"model estimate")+(fit.applied?"; chronologically validated combo adjustment":""),
  calibrationApplied:fit.applied,calibrationSampleSize:fit.sampleSize,calibrationReason:fit.reason,
  dependencyPairs:row.dependencyPairs??simulated.dependencyPairs??0,simulationWins:simulated.wins,simulationRuns:simulated.runs};
}

export function buildHourlySnapshot({propsData,scheduleData,predictionHistory,previous={},liveFeed={},now=Date.now(),variantBuilder=buildGameParlayVariants}){
 const localDate=eastDate(now), generatedAt=iso(now), sourceModelGeneratedAt=propsData?.modelGeneratedAt??propsData?.generatedAt??null;
 const sourceTime=Date.parse(sourceModelGeneratedAt);
 const fresh=Number.isFinite(sourceTime)&&sourceTime<=now&&now-sourceTime<=2*3600000;
 let ledger=settleParlayLedger(previous.ledger,predictionHistory,liveFeed,now);
 const known=new Set(ledger.map(registrationKey));
 const sports={},calibrations={};
 for(const [sportKey,sport] of Object.entries(SPORTS)){
  const events=scheduleData?.research?.sports?.[sportKey]?.events??[];
  const props=propsData?.sports?.[sportKey]?.props??[];
  const calibration=buildProspectiveCalibration(ledger,sport,now);
  calibrations[sportKey]=calibration;
  // Limit the expensive variant search to today's still-upcoming games.
  const todaysEvents=events.filter(event=>{
    const start=Date.parse(event.commence_time??event.commenceTime);
    return Number.isFinite(start)&&start>now&&eastDate(start)===localDate&&!/FINAL|CANCEL|POSTPONED/i.test(String(event.status??""));
  });
  const todayIds=new Set(todaysEvents.map(e=>String(e.id??e.espnId)));
  const todaysProps=props.filter(prop=>todayIds.has(String(prop.eventId)));
  const games=fresh?variantBuilder({events:todaysEvents,props:todaysProps,sportKey,now}):[];
  const gameSnapshots=games.map(game=>{
    const prob=distinctVariants(game.probabilityCombos??game.probabilityVariants).map(row=>materializeVariant(game,row,"probability",calibration))
      .sort((a,b)=>b.probability-a.probability||b.modeledReturn-a.modeledReturn).slice(0,3);
    const ret=distinctVariants(game.returnCombos??game.returnVariants).map(row=>materializeVariant(game,row,"return",calibration))
      .sort((a,b)=>b.modeledReturn-a.modeledReturn||b.probability-a.probability).slice(0,3);
    // Preserve the first publication of each rank. Existing rank-one
    // records keep their original IDs and timestamps; all six displayed
    // ranks become descriptive outcome records, not independent training rows.
    for(const [category,variants] of [["probability",prob],["return",ret]]){
      for(const [index,variant] of variants.entries()){
        const rank=index+1;
        const id=[COMBO_MODEL_VERSION,sport,game.id,category].join(":")+(rank===1?"":":rank-"+rank);
        const entry={id,mode:"pregame",sport,gameId:String(game.id),category,rank,comboModelVersion:COMBO_MODEL_VERSION,createdAt:generatedAt,
          commenceTime:game.commenceTime,rawPredictedProbability:variant.rawProbability,predictedProbability:variant.probability,
          calibrationApplied:variant.calibrationApplied,calibrationSampleSize:variant.calibrationSampleSize,
          status:"pending",legs:variant.legs.map(leg=>({id:leg.id,player:leg.player,playerId:leg.model?.playerId??null,market:leg.market,point:leg.point,side:leg.side,result:null}))};
        const key=registrationKey(entry);
        if(known.has(key)||Date.parse(game.commenceTime)<=now)continue;
        known.add(key);ledger.push(entry);
      }
    }
    const {legs,probabilityCombos,returnCombos,probabilityVariants,returnVariants,...rest}=game;
    return {...rest,complete:prob.length>0||ret.length>0,probabilityCombos:prob,returnCombos:ret};
  });
  sports[sportKey]={games:gameSnapshots,summary:{eligibleGames:todaysEvents.length,completeGames:gameSnapshots.filter(g=>g.complete).length,
    incompleteGames:gameSnapshots.filter(g=>!g.complete).length,fullSixGames:gameSnapshots.filter(g=>g.probabilityCombos.length===3&&g.returnCombos.length===3).length}};
 }
 // Live predictions are registered separately from first verified hourly
 // box-score reports. Browser-only minute-by-minute revisions are not
 // included and never masquerade as global performance records.
 ledger=registerLiveForecasts(ledger,liveFeed,now).slice(-8000);
 return {generatedAt,sourceModelGeneratedAt,localDate,status:fresh?"fresh":"stale",paperOnly:true,
  stakeForIllustration:5,sports,learning:{sports:Object.fromEntries(Object.entries(SPORTS).map(([k,sport])=>[k,parlayLearningMetrics(ledger,sport,now,calibrations[k])]))},ledger};
}
async function main(){
 const path="public/data/hourly-parlays.json", historyPath="public/data/hourly-parlay-history.json";
 const read=async(file,fallback)=>{try{return JSON.parse(await fs.readFile(file,"utf8"));}catch(error){if(fallback!==undefined&&error.code==="ENOENT")return fallback;throw error;}};
 const [propsData,scheduleData,predictionHistory,previous,liveFeed]=await Promise.all([read("public/data/player-props.json"),read("public/data/dfs-projections.json"),read("public/data/prediction-history.json"),read(historyPath,{}),read("public/data/live-feed-bootstrap.json",{})]);
 const snapshot=buildHourlySnapshot({propsData,scheduleData,predictionHistory,previous,liveFeed});
 if(snapshot.status!=="fresh")throw new Error("Hourly slate skipped: projection snapshot is stale or invalid.");
 const {ledger,...publicSnapshot}=snapshot;
 await fs.writeFile(historyPath,JSON.stringify({generatedAt:snapshot.generatedAt,learning:snapshot.learning,ledger})+"\n");
 await fs.writeFile(path,JSON.stringify(publicSnapshot)+"\n");
 console.log("Hourly ParlayIQ research snapshot:",JSON.stringify({generatedAt:snapshot.generatedAt,localDate:snapshot.localDate,sports:Object.fromEntries(Object.entries(snapshot.sports).map(([k,v])=>[k,v.summary])),learning:snapshot.learning}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error);process.exitCode=1;});
