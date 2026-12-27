import assert from "node:assert/strict";
import { buildHourlySnapshot, settleHourlyLedger } from "./hourly-parlays.mjs";
import { settleParlayLedger, registerLiveForecasts, buildProspectiveCalibration, parlayLearningMetrics, verifiedSettled } from "./parlay-learning.mjs";
import { COMBO_MODEL_VERSION } from "../src/parlay-engine.js";
const now=Date.parse("2026-12-27T17:05:00Z");
const event={id:"game-a",home_team:"Home",away_team:"Away",commence_time:"2026-12-27T20:00:00Z"};
const legs=Array.from({length:12},(_,i)=>({id:"leg-"+i,eventId:"game-a",player:"Player "+i,market:"points",side:"Over",point:8.5,price:-110,probability:.6,commenceTime:event.commence_time,estimatedLine:true,model:{probability:.6,price:-110,sampleSize:20,dependencyOutcomes:[["old",1]]}}));
const v=(offset,p,ret)=>({legs:legs.slice(offset,offset+10),complete:true,probability:p,modeledReturn:ret,predictionMethod:"independence baseline",dependencyPairs:0});
const game={id:event.id,homeTeam:event.home_team,awayTeam:event.away_team,commenceTime:event.commence_time,availableCount:12,complete:true,
 probabilityCombos:[v(0,.025,100),v(1,.020,120),v(2,.015,150),v(0,.025,100)],
 returnCombos:[v(2,.015,150),v(1,.020,120),v(0,.025,100)]};
const variantBuilder=({sportKey,events})=>sportKey==="basketball_nba"&&events.length?[game]:[];
const propsData={modelGeneratedAt:new Date(now).toISOString(),sports:{basketball_nba:{props:legs}}};
const scheduleData={research:{sports:{basketball_nba:{events:[event,{...event,id:"future",commence_time:"2026-12-28T22:00Z"}]}}}};
const input={propsData,scheduleData,predictionHistory:{predictions:[]},now,variantBuilder};
const first=buildHourlySnapshot(input);
assert.equal(first.status,"fresh");
assert.equal(first.sports.basketball_nba.games.length,1);
const saved=first.sports.basketball_nba.games[0];
assert.equal(saved.probabilityCombos.length,3);
assert.equal(saved.returnCombos.length,3);
assert.equal(saved.probabilityCombos[0].probability,.025);
assert.equal(saved.returnCombos[0].modeledReturn,150);
assert.ok(saved.probabilityCombos.every(v=>v.simulationRuns===100&&v.legs.length===10&&!v.legs[0].model.dependencyOutcomes));
assert.equal(first.ledger.length,6);
const rerun=buildHourlySnapshot({...input,now:now+3600000,previous:first});
assert.equal(rerun.ledger.length,6,"hourly refresh cannot create multiple learning records for the same game/ranking");
assert.equal(rerun.ledger[0].createdAt,first.ledger[0].createdAt);
const stale=buildHourlySnapshot({...input,now:now+3*3600000,previous:rerun});
assert.equal(stale.status,"stale");
assert.equal(stale.sports.basketball_nba.games.length,0);
const settledAt=Date.parse("2026-12-27T23:00:00Z");
const outcomes={predictions:legs.map(leg=>({id:leg.id,eventId:event.id,sportKey:"basketball_nba",market:leg.market,side:leg.side,line:leg.point,commenceTime:event.commence_time,recordedAt:new Date(now).toISOString(),gradedAt:new Date(settledAt).toISOString(),result:leg.id==="leg-0"?"loss":"win",actual:leg.id==="leg-0"?7:10}))};
const graded=settleHourlyLedger(first.ledger,outcomes,settledAt);
assert.equal(graded.find(s=>s.category==="probability").status,"lost");
assert.equal(graded.find(s=>s.category==="return").status,"won");
const afterStart={predictions:outcomes.predictions.map(row=>({...row,recordedAt:"2026-12-27T20:01:00Z"}))};
assert.ok(settleHourlyLedger(first.ledger,afterStart,settledAt).every(s=>s.status==="pending"));
console.log("Hourly parlay snapshot tests passed: verified fresh slate, three distinct variants per ranking, immutable ledger, no lookahead grading, stale handling.");

assert.equal(new Set(first.ledger.map(row=>row.id)).size,6);
assert.ok(first.ledger.every(row=>row.rank>=1&&row.rank<=3));
assert.ok(graded.every(row=>verifiedSettled(row,settledAt)));
const badActual=settleHourlyLedger(first.ledger,{predictions:outcomes.predictions.map(row=>({...row,actual:999,result:"loss"}))},settledAt);
assert.ok(badActual.every(row=>row.status==="pending"),"a contradictory grade is never trusted");
const wrongMarket=settleHourlyLedger(first.ledger,{predictions:outcomes.predictions.map(row=>({...row,market:"wrong"}))},settledAt);
assert.ok(wrongMarket.every(row=>row.status==="pending"));

function learningFixture(i,sameTime=false){
  const day=Date.parse("2026-09-01T18:00:00Z")+(sameTime?0:i*86400000),created=new Date(day-3600000).toISOString(),settled=new Date(day+4*3600000).toISOString();
  return {id:"sample-"+i,gameId:"sample-"+i,mode:"pregame",sport:"NBA",category:"probability",rank:1,comboModelVersion:COMBO_MODEL_VERSION,
    rawPredictedProbability:.25,predictedProbability:.25,createdAt:created,commenceTime:new Date(day).toISOString(),settledAt:settled,status:"lost",
    legs:Array.from({length:10},(_,j)=>({id:"sample-"+i+"-"+j,player:"Player "+j,market:"points",side:"Over",point:8.5,result:"loss",actual:7,gradedAt:settled,gradeSource:"ESPN completed game log"}))};
}
const sample=Array.from({length:100},(_,i)=>learningFixture(i));
const learningAsOf=Date.parse("2026-12-30T00:00:00Z");
const cold=buildProspectiveCalibration(sample.slice(0,19),"NBA",learningAsOf);
assert.equal(cold.diagnostics.enabled,false);
assert.equal(cold.apply(.25).probability,.25);
const gated=buildProspectiveCalibration(sample,"NBA",learningAsOf);
assert.equal(gated.diagnostics.enabled,true,"synthetic systematic overconfidence can pass a genuine chronological holdout");
assert.ok(gated.diagnostics.holdoutSampleSize>=20&&gated.diagnostics.holdoutAdjustedBrier<gated.diagnostics.holdoutRawBrier);
assert.ok(gated.apply(.25).applied&&gated.apply(.25).probability<.25);
const simultaneous=buildProspectiveCalibration(Array.from({length:100},(_,i)=>learningFixture(i,true)),"NBA",learningAsOf);
assert.equal(simultaneous.diagnostics.holdoutSampleSize,0,"simultaneous games' later results cannot train their earlier predictions");
assert.equal(simultaneous.diagnostics.enabled,false);
const duplicateAndCorrelated=buildProspectiveCalibration([...sample,...sample.map(x=>({...x,rank:2})),...sample.map(x=>({...x,category:"return"})),...sample],"NBA",learningAsOf);
assert.equal(duplicateAndCorrelated.diagnostics.independentGames,100);
const tiny=buildProspectiveCalibration(sample.map(x=>({...x,rawPredictedProbability:.001,predictedProbability:.001})),"NBA",learningAsOf);
assert.equal(tiny.diagnostics.enabled,false,"many rare-event misses do not by themselves establish calibration evidence");

const liveCreated=Date.parse("2026-12-27T21:00:00Z"),liveObserved=new Date(liveCreated-1000).toISOString();
const liveLegs=Array.from({length:10},(_,i)=>({id:"live-"+i,player:"Live Player "+i,market:"player_points",side:"Over",point:3.5,actualStat:1,model:{playerId:"espn:"+i}}));
const liveCombo={legs:liveLegs,probability:.08,uncalibrated:true};
const report={id:"live-a",sportKey:"basketball_nba",commenceTime:event.commence_time,generatedAt:new Date(liveCreated).toISOString(),
 observedAt:liveObserved,period:2,elapsedSeconds:960,uncalibrated:true,probabilityCombos:[liveCombo],returnCombos:[liveCombo]};
const liveFeed={sports:{basketball_nba:{forecasts:[report]}}};
const registeredLive=registerLiveForecasts([],liveFeed,liveCreated);
assert.equal(registeredLive.length,2);
assert.equal(registerLiveForecasts(registeredLive,liveFeed,liveCreated).length,2,"live forecasts are immutable first hourly ranks");
assert.equal(registerLiveForecasts([],liveFeed,liveCreated+16*60000).length,0,"stale live registration rejected");
const finalAt=Date.parse("2026-12-27T23:00:00Z"),finalStamp=new Date(finalAt).toISOString();
const finalHeader={id:"live-a",competitions:[{id:"live-a",status:{type:{state:"post",completed:true,name:"STATUS_FINAL"}}}]};
const finalAthletes=liveLegs.map((leg,i)=>({athlete:{id:String(i),displayName:leg.player},stats:["20",i===0?2:5]}));
const finalPayload={header:finalHeader,boxscore:{players:[{team:{displayName:"Home"},statistics:[{labels:["MIN","PTS"],athletes:finalAthletes}]}]}};
const finalFeed={sports:{basketball_nba:{finalSummaries:{"live-a":{payload:finalPayload,fetchedAt:finalStamp}}}}};
const liveSettled=settleParlayLedger(registeredLive,{},finalFeed,finalAt);
assert.ok(liveSettled.every(row=>row.status==="lost"&&verifiedSettled(row,finalAt)));
assert.ok(liveSettled.every(row=>row.legs[0].actual===2&&row.legs[0].gradeSource==="ESPN verified final box score"));
const notFinal={...finalPayload,header:{...finalHeader,competitions:[{status:{type:{state:"in",completed:false,name:"STATUS_IN_PROGRESS"}}}]}};
assert.ok(settleParlayLedger(registeredLive,{}, {sports:{basketball_nba:{finalSummaries:{"live-a":{payload:notFinal,fetchedAt:finalStamp}}}}},finalAt).every(row=>row.status==="pending"));
const missingPayload={...finalPayload,boxscore:{players:[{statistics:[{labels:["MIN","PTS"],athletes:finalAthletes.slice(1)}]}]}};
const unresolved=settleParlayLedger(registeredLive,{}, {sports:{basketball_nba:{finalSummaries:{"live-a":{payload:missingPayload,fetchedAt:finalStamp}}}}},finalAt);
assert.ok(unresolved.every(row=>row.status==="unresolved"&&row.legs[0].actual===null),"missing final athlete is never fabricated as zero");
const metrics=parlayLearningMetrics([...graded,...liveSettled],"NBA",finalAt,buildProspectiveCalibration(graded,"NBA",finalAt));
assert.equal(metrics.pregame.probability.allRanks.sampleSize,3);
assert.equal(metrics.live.probability.sampleSize,1);
assert.equal(metrics.liveCalibration.enabled,false);
console.log("Prospective parlay tests passed: exact final grading, all rank registration, chronological held-out learning gate, rare-event sample protection, and separate live score tracking.");

const tinyGame={...game,probabilityCombos:[v(0,2e-10,100),v(1,1e-10,120)],returnCombos:[]};
const tinySnapshot=buildHourlySnapshot({...input,variantBuilder:({sportKey,events})=>sportKey==="basketball_nba"&&events.length?[tinyGame]:[]});
assert.equal(tinySnapshot.sports.basketball_nba.games[0].probabilityCombos[0].probability,2e-10);
assert.equal(tinySnapshot.ledger[0].rawPredictedProbability,2e-10);
assert.equal(tinySnapshot.ledger[1].rawPredictedProbability,1e-10);
const tinySettled=settleHourlyLedger(tinySnapshot.ledger,outcomes,settledAt);
assert.ok(tinySettled.every(row=>verifiedSettled(row,settledAt)),"tiny nonzero probabilities remain valid registered forecasts");
console.log("Tiny positive combo probabilities retain full ledger precision.");
