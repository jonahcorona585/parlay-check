import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { buildGameParlayVariants, simulateGameParlay, calibrateComboFromHistory, COMBO_MODEL_VERSION } from "../src/parlay-engine.js";

const SPORTS={football_nfl:"NFL",basketball_nba:"NBA"};
const eastDate=value=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
const round=(x,d=6)=>Number.isFinite(x)?Number(x.toFixed(d)):null;
const comboKey=legs=>legs.map(leg=>String(leg.id)).sort().join("|");
const iso=ms=>new Date(ms).toISOString();

function verifiedOutcomes(history,now){
  const byId=new Map();
  for(const row of history?.predictions??[]){
    const start=Date.parse(row.commenceTime), recorded=Date.parse(row.recordedAt), graded=Date.parse(row.gradedAt);
    if(!row.id||!["win","loss","push"].includes(row.result)||!Number.isFinite(recorded)||!Number.isFinite(start)||recorded>=start||
        !Number.isFinite(graded)||graded<start||graded>now)continue;
    const old=byId.get(String(row.id));
    if(!old||graded>Date.parse(old.gradedAt))byId.set(String(row.id),row);
  }
  return byId;
}
export function settleHourlyLedger(previous,history,now){
  const grades=verifiedOutcomes(history,now);
  return (previous??[]).map(slip=>{
    if(slip.status!=="pending"||Date.parse(slip.commenceTime)>now||slip.legs?.length!==10)return slip;
    const legs=slip.legs.map(leg=>{
      const grade=grades.get(String(leg.id));
      return grade?{...leg,result:grade.result,actual:grade.actual??null}:leg;
    });
    if(!legs.every(leg=>["win","loss","push"].includes(leg.result)))return {...slip,legs};
    // Pushes alter ticket size and cannot validate the original 10-leg event.
    const status=legs.some(leg=>leg.result==="push")?"void":legs.some(leg=>leg.result==="loss")?"lost":"won";
    return {...slip,legs,status,settledAt:iso(now)};
  });
}
function learningMetrics(ledger,sport){
 const rows=ledger.filter(s=>s.sport===sport&&s.comboModelVersion===COMBO_MODEL_VERSION&&s.createdAt&&
   Date.parse(s.createdAt)<Date.parse(s.commenceTime)&&Array.isArray(s.legs)&&s.legs.length===10);
 const summary={};
 for(const category of ["probability","return"]){
  const all=rows.filter(s=>s.category===category);
  const settled=all.filter(s=>["won","lost"].includes(s.status)&&Number.isFinite(s.rawPredictedProbability)&&Number.isFinite(s.predictedProbability));
  let raw=0,adjusted=0,wins=0;
  for(const s of settled){const y=Number(s.status==="won");wins+=y;raw+=(s.rawPredictedProbability-y)**2;adjusted+=(s.predictedProbability-y)**2;}
  summary[category]={sampleSize:settled.length,wins,losses:settled.length-wins,void:all.filter(s=>s.status==="void").length,pending:all.filter(s=>s.status==="pending").length,
    rawBrier:settled.length?round(raw/settled.length):null,forecastBrier:settled.length?round(adjusted/settled.length):null};
 }
 return summary;
}
function compactLeg(leg){
  const source=leg.model??{};
  const model=Object.fromEntries(["probability","projectedStat","price","sampleSize","last5","last10","last20","opponentSampleSize","confidence","modelVersion","calibrationSampleSize","calibrationApplied"].filter(k=>source[k]!=null).map(k=>[k,source[k]]));
  return {id:leg.id,player:leg.player,team:leg.team,market:leg.market,period:leg.period,point:leg.point,side:leg.side,price:leg.price,
    probability:leg.probability,commenceTime:leg.commenceTime,eventId:leg.eventId,opponentTeam:leg.opponentTeam,estimatedLine:leg.estimatedLine,model};
}
function distinctVariants(rows){
 const seen=new Set();
 return (rows??[]).filter(row=>{
  if(!Array.isArray(row.legs)||row.legs.length!==10||new Set(row.legs.map(l=>String(l.id))).size!==10||!Number.isFinite(row.probability))return false;
  const key=comboKey(row.legs);if(seen.has(key))return false;
  seen.add(key);return true;
 });
}
function materializeVariant(game,row,sport,ledger,now){
 const rawProbability=row.probability;
 // Calibration uses settled first probability-ranked forecasts from separate
 // games, not six correlated tickets or subsequently revised probabilities.
 const probability=calibrateComboFromHistory(rawProbability,sport,ledger.filter(s=>s.category==="probability"),now);
 const simulated=simulateGameParlay({...game,legs:row.legs,complete:true},100);
 return {...row,legs:row.legs.map(compactLeg),complete:true,rawProbability:round(rawProbability),probability:round(probability),
  modeledReturn:round(row.modeledReturn??row.illustrativeReturn,2),
  predictionMethod:(row.predictionMethod??row.probabilityMethod??simulated.probabilityMethod??"model estimate")+(Math.abs(probability-rawProbability)>1e-10?"; global settled-combo adjustment":""),
  dependencyPairs:row.dependencyPairs??simulated.dependencyPairs??0,
  simulationWins:simulated.wins,simulationRuns:simulated.runs};
}

export function buildHourlySnapshot({propsData,scheduleData,predictionHistory,previous={},now=Date.now(),variantBuilder=buildGameParlayVariants}){
 const localDate=eastDate(now), generatedAt=iso(now), sourceModelGeneratedAt=propsData?.modelGeneratedAt??propsData?.generatedAt??null;
 const sourceTime=Date.parse(sourceModelGeneratedAt);
 const fresh=Number.isFinite(sourceTime)&&sourceTime<=now&&now-sourceTime<=2*3600000;
 let ledger=settleHourlyLedger(previous.ledger,predictionHistory,now);
 const known=new Set(ledger.map(s=>[s.comboModelVersion,s.sport,s.gameId,s.category].join(":")));
 const sports={};
 for(const [sportKey,sport] of Object.entries(SPORTS)){
  const events=scheduleData?.research?.sports?.[sportKey]?.events??[];
  const props=propsData?.sports?.[sportKey]?.props??[];
  // Limit the expensive variant search to today's still-upcoming games.
  const todaysEvents=events.filter(event=>{
    const start=Date.parse(event.commence_time??event.commenceTime);
    return Number.isFinite(start)&&start>now&&eastDate(start)===localDate&&!/FINAL|CANCEL|POSTPONED/i.test(String(event.status??""));
  });
  const todayIds=new Set(todaysEvents.map(e=>String(e.id??e.espnId)));
  const todaysProps=props.filter(prop=>todayIds.has(String(prop.eventId)));
  const games=fresh?variantBuilder({events:todaysEvents,props:todaysProps,sportKey,now}):[];
  const gameSnapshots=games.map(game=>{
    const prob=distinctVariants(game.probabilityCombos??game.probabilityVariants).map(row=>materializeVariant(game,row,sport,ledger,now))
      .sort((a,b)=>b.probability-a.probability||b.modeledReturn-a.modeledReturn).slice(0,3);
    const ret=distinctVariants(game.returnCombos??game.returnVariants).map(row=>materializeVariant(game,row,sport,ledger,now))
      .sort((a,b)=>b.modeledReturn-a.modeledReturn||b.probability-a.probability).slice(0,3);
    // First forecast per game/ranking is immutable. The public current slate
    // is rebuilt hourly; only a fixed first version enters outcome scoring.
    for(const [category,variants] of [["probability",prob],["return",ret]]){
      const best=variants[0], key=[COMBO_MODEL_VERSION,sport,game.id,category].join(":");
      if(!best||known.has(key)||Date.parse(game.commenceTime)<=now)continue;
      known.add(key);
      ledger.push({id:key,sport,gameId:game.id,category,comboModelVersion:COMBO_MODEL_VERSION,createdAt:generatedAt,
        commenceTime:game.commenceTime,rawPredictedProbability:best.rawProbability,predictedProbability:best.probability,
        status:"pending",legs:best.legs.map(leg=>({id:leg.id,player:leg.player,market:leg.market,point:leg.point,side:leg.side,result:null}))});
    }
    const {legs,probabilityCombos,returnCombos,probabilityVariants,returnVariants,...rest}=game;
    return {...rest,complete:prob.length>0||ret.length>0,probabilityCombos:prob,returnCombos:ret};
  });
  sports[sportKey]={games:gameSnapshots,summary:{eligibleGames:todaysEvents.length,completeGames:gameSnapshots.filter(g=>g.complete).length,
    incompleteGames:gameSnapshots.filter(g=>!g.complete).length,fullSixGames:gameSnapshots.filter(g=>g.probabilityCombos.length===3&&g.returnCombos.length===3).length}};
 }
 // 8000 first-forecast tickets is ample without unbounded public JSON growth.
 ledger=ledger.filter(s=>s.status!=="pending"||Date.parse(s.commenceTime)>now-14*86400000).slice(-8000);
 return {generatedAt,sourceModelGeneratedAt,localDate,status:fresh?"fresh":"stale",paperOnly:true,
  stakeForIllustration:5,sports,learning:{sports:Object.fromEntries(Object.entries(SPORTS).map(([k,sport])=>[k,learningMetrics(ledger,sport)]))},ledger};
}
async function main(){
 const path="public/data/hourly-parlays.json", historyPath="public/data/hourly-parlay-history.json";
 const read=async(file,fallback)=>{try{return JSON.parse(await fs.readFile(file,"utf8"));}catch(error){if(fallback!==undefined&&error.code==="ENOENT")return fallback;throw error;}};
 const [propsData,scheduleData,predictionHistory,previous]=await Promise.all([read("public/data/player-props.json"),read("public/data/dfs-projections.json"),read("public/data/prediction-history.json"),read(historyPath,{})]);
 const snapshot=buildHourlySnapshot({propsData,scheduleData,predictionHistory,previous});
 if(snapshot.status!=="fresh")throw new Error("Hourly slate skipped: projection snapshot is stale or invalid.");
 const {ledger,...publicSnapshot}=snapshot;
 await fs.writeFile(historyPath,JSON.stringify({generatedAt:snapshot.generatedAt,learning:snapshot.learning,ledger})+"\n");
 await fs.writeFile(path,JSON.stringify(publicSnapshot)+"\n");
 console.log("Hourly ParlayIQ research snapshot:",JSON.stringify({generatedAt:snapshot.generatedAt,localDate:snapshot.localDate,sports:Object.fromEntries(Object.entries(snapshot.sports).map(([k,v])=>[k,v.summary])),learning:snapshot.learning}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error);process.exitCode=1;});
