import assert from "node:assert/strict";
import { buildGameParlays, chooseTenLegs, normalizePlayerName, simulateGameParlay, pairDependence, estimateJointProbability, COMBO_MODEL_VERSION, calibrateComboFromHistory, buildParlayVariants, buildGameParlayVariants, compareManualLine, isZeroProjectedStat } from "../src/parlay-engine.js";

const now = Date.parse("2026-12-21T12:00:00Z");
const props = Array.from({ length: 14 }, (_, index) => ({
  id: "p" + index, sportKey: "basketball_nba", eventId: "game-1",
  player: "Player " + Math.floor(index / 2), point: 10.5,
  price: -110, probability: 0.62,
  commenceTime: "2026-12-22T01:00:00Z",
  homeTeam: "Boston Celtics", awayTeam: "Portland Trail Blazers",
  model: { probability: 0.62 - index / 1000, price: -110, sampleSize: 12 }
}));
// Add ten genuinely distinct players so the builder can fill all ten slots.
const uniqueProps = Array.from({ length: 12 }, (_, index) => ({
  id: "unique-" + index, sportKey: "basketball_nba", eventId: "game-1",
  player: "Distinct Player " + index, point: 10.5, price: -110, probability: 0.62,
  commenceTime: "2026-12-22T01:00:00Z", homeTeam: "Boston Celtics",
  awayTeam: "Portland Trail Blazers",
  model: { probability: 0.62 - index / 1000, price: -110, sampleSize: 12 }
}));
const chosen = chooseTenLegs(uniqueProps, now);
assert.equal(chosen.length, 10, "builder must make exactly ten legs when ten distinct valid players exist");
assert.equal(new Set(chosen.map(p => p.id)).size, 10, "no duplicated prop ids");
assert.equal(new Set(chosen.map(p => normalizePlayerName(p.player))).size, 10, "no player may appear twice in one game parlay");
assert.ok(chosen.every(p => Number.isFinite(p.model.probability)), "every leg has a probability");
assert.equal(normalizePlayerName("Kenneth Walker III"), normalizePlayerName("Kenneth Walker"), "suffix variants normalize to one player");

const duplicateMarkets = [
  { ...uniqueProps[0], id: "same-player-points", player: "Kenneth Walker III", model: { ...uniqueProps[0].model, probability: 0.9 } },
  { ...uniqueProps[1], id: "same-player-rush", player: "Kenneth Walker", model: { ...uniqueProps[1].model, probability: 0.8 } },
  { ...uniqueProps[2], id: "another-player", player: "Kenneth Walker Jr.", model: { ...uniqueProps[2].model, probability: 0.7 } }
];
const duplicateChosen = chooseTenLegs(duplicateMarkets, now);
assert.equal(duplicateChosen.length, 1, "suffix and market variants of one player must collapse to one leg");

const games = buildGameParlays({
  sportKey: "basketball_nba", now,
  events: [{ id: "game-1", home_team: "Boston Celtics", away_team: "Portland Trail Blazers", commence_time: "2026-12-22T01:00:00Z" }],
  props: uniqueProps
});
assert.equal(games.length, 1);
assert.equal(games[0].legs.length, 10);
assert.equal(games[0].complete, true);
assert.equal(new Set(games[0].legs.map(p => normalizePlayerName(p.player))).size, 10);

const tooFew = buildGameParlays({
  sportKey: "basketball_nba", now,
  events: [{ id: "game-2", home_team: "A", away_team: "B", commence_time: "2026-12-22T01:00:00Z" }],
  props: props.slice(0, 4).map(p => ({ ...p, eventId: "game-2", homeTeam: "A", awayTeam: "B" }))
});
assert.equal(tooFew[0].complete, false, "incomplete games must be reported, never padded");
assert.equal(tooFew[0].legs.length, 2, "duplicate players must not be used to pad an incomplete parlay");
console.log("Parlay engine tests passed: exact 10-leg build, one leg per player, suffix-variant deduplication, incomplete-game handling.");

const simulated = simulateGameParlay(games[0], 5);
assert.equal(simulated.runs, 5, "each game simulation must run five trials");
assert.ok(simulated.wins >= 0 && simulated.wins <= 5, "simulated wins must be within five trials");
assert.ok(simulated.simulatedProbability > 0 && simulated.simulatedProbability < 1, "smoothed simulation probability must be finite");
assert.ok(simulated.researchProbability > 0 && simulated.researchProbability < 1, "research probability must be finite");
assert.equal(simulateGameParlay(games[0], 5).wins, simulated.wins, "simulation must be reproducible for the same game inputs");
assert.equal(simulateGameParlay({ ...games[0], complete: false }, 5).simulatedOdds, null, "incomplete games must not receive simulated odds");
console.log("Five-run game simulation tests passed.");

import { MODEL_VERSION, adaptiveForecast, weightedHitRate, calibrationRows, calibrateProbability, calibrationMetrics, prequentialProfile, estimatePropProbability, needsCurrentLogRefresh } from "./prediction-learning.mjs";
const flat=adaptiveForecast(Array(30).fill(12));
assert.ok(Math.abs(flat.projection-12)<1e-10);
assert.ok(Math.abs(flat.weights.reduce((a,b)=>a+b,0)-1)<1e-10);
assert.equal(adaptiveForecast([1,2,3]),null);
assert.equal(weightedHitRate([4,4,4],4,"Over").rate,.5,"all pushes provide no hit-rate evidence");
assert.ok(weightedHitRate([9,9,9,1,1],5,"Over",.5).rate>.5,"recent results should carry more weight");
const baseForecast={modelVersion:MODEL_VERSION,sportKey:"basketball_nba",market:"points",side:"Over",rawProbability:.7,predictedProbability:.7,result:"loss",recordedAt:"2026-12-20T00:00:00Z",commenceTime:"2026-12-21T00:00:00Z",gradedAt:"2026-12-21T05:00:00Z",playerId:"espn:1"};
const observed=Array.from({length:40},(_,i)=>({...baseForecast,eventId:String(i)}));
const invalid=[{...baseForecast,eventId:"post",recordedAt:"2026-12-21T01:00:00Z"},{...baseForecast,eventId:"push",result:"push"},{...baseForecast,eventId:"legacy",modelVersion:"legacy"},{...baseForecast,eventId:"future",gradedAt:"2027-01-01T00:00:00Z"}];
const training=calibrationRows([...observed,...invalid,...observed],Date.parse("2026-12-22T00:00:00Z"));
assert.equal(training.length,40,"duplicate, post-start, legacy, push and future records must not enter training");
const correction=calibrateProbability(.7,"basketball_nba","points","Over",training);
assert.ok(correction.applied&&correction.probability<.7&&correction.probability>=.55-1e-12);
assert.equal(calibrateProbability(.7,"basketball_nba","points","Under",training).probability,.7);
assert.equal(calibrateProbability(.7,"basketball_nba","points","Over",training.slice(0,19)).probability,.7);
assert.ok(Math.abs(calibrationMetrics(training).rawBrier-.49)<1e-10);
const paired=Array.from({length:40},(_,i)=>[String(i),i%2]);
const makeLeg=(id,history)=>({...uniqueProps[0],id,player:id,model:{probability:.7,price:-233,sampleSize:40,dependencyOutcomes:history}});
const first=makeLeg("first",paired),positive=makeLeg("positive",paired),negative=makeLeg("negative",paired.map(([id,hit])=>[id,1-hit])),unmatched=makeLeg("unmatched",[]);
assert.ok(pairDependence(first,positive).correlation>0);
assert.ok(pairDependence(first,negative).correlation<0);
assert.equal(pairDependence(first,unmatched).usable,false);
assert.ok(estimateJointProbability([first,positive]).probability>.49);
assert.ok(estimateJointProbability([first,negative]).probability<.49);
assert.ok(Math.abs(estimateJointProbability([first,unmatched]).probability-.49)<1e-10);
const linked=Array.from({length:10},(_,i)=>makeLeg("link"+i,paired));
const joint=estimateJointProbability(linked);
assert.ok(joint.probability>0&&joint.probability<=.7);
assert.equal(joint.dependencyPairs,45);
assert.equal(estimateJointProbability(linked).probability,joint.probability);
assert.equal(chooseTenLegs(linked,now).length,10);
console.log("Walk-forward forecasting, leak-safe learning, and same-game dependence tests passed.");

const paperSample=Array.from({length:30},(_,i)=>({gameId:"combo"+i,sport:"NBA",comboModelVersion:COMBO_MODEL_VERSION,rawPredictedProbability:.08,status:"lost",createdAt:"2026-12-20T00:00:00Z",commenceTime:"2026-12-21T00:00:00Z",settledAt:"2026-12-22T00:00:00Z",legs:Array.from({length:10},()=>({result:"loss"}))}));
assert.equal(calibrateComboFromHistory(.08,"NBA",paperSample.slice(0,19),now),.08);
const learnedCombo=calibrateComboFromHistory(.08,"NBA",paperSample,Date.parse("2026-12-23T00:00:00Z"));
assert.ok(learnedCombo>=.04&&learnedCombo<.08);
assert.equal(calibrateComboFromHistory(.08,"NFL",paperSample,Date.parse("2026-12-23T00:00:00Z")),.08);
console.log("Combo-level paper-outcome calibration tests passed.");

const older=Array.from({length:60},(_,i)=>10+(i*11%17));
const pre=prequentialProfile(older);
const changed=prequentialProfile([99,...older]);
assert.ok(pre.residuals.length>=24&&pre.probabilityTests>=12);
assert.equal(changed.residuals[1],pre.residuals[0],"a newly observed game cannot alter the prediction of older games");
assert.ok(changed.residualWeight>=0&&changed.residualWeight<=.55);
const estimate=estimatePropProbability(older,pre,pre.projection,13.5,"Over");
assert.ok(estimate.probability>0&&estimate.probability<1&&estimate.effective<older.length);
const flatProfile=prequentialProfile(Array(20).fill(10));
assert.ok(Number.isFinite(flatProfile.prequentialMAE));
assert.ok(estimatePropProbability(Array(20).fill(10),flatProfile,10,10.5,"Under").probability>.55);
const recentFinal={id:"newgame",home_team:"Boston Celtics",away_team:"X",status:"STATUS_FINAL",commence_time:"2026-12-21T01:00:00Z"};
const cacheTime=Date.parse("2026-12-21T09:00:00Z"),testTime=Date.parse("2026-12-21T15:00:00Z");
assert.equal(needsCurrentLogRefresh({fetchedAt:new Date(cacheTime).toISOString(),games:[]},testTime,{events:[recentFinal],team:"Boston Celtics"}),true);
assert.equal(needsCurrentLogRefresh({fetchedAt:new Date(cacheTime).toISOString(),games:[{eventId:"newgame"}]},testTime,{events:[recentFinal],team:"Boston Celtics"}),false);
assert.equal(needsCurrentLogRefresh({fetchedAt:new Date(testTime-60*60*1000).toISOString(),games:[]},testTime,{events:[recentFinal],team:"Boston Celtics"}),false,"recent-final cooldown avoids repeated free endpoint pulls");
assert.equal(needsCurrentLogRefresh({fetchedAt:new Date(cacheTime).toISOString(),games:[]},testTime,{pending:[{eventId:"newgame",commenceTime:recentFinal.commence_time,result:null}]}),true);
const pVariants=buildParlayVariants(uniqueProps,now);
assert.equal(pVariants.probabilityCombos.length,3);
assert.equal(pVariants.returnCombos.length,3);
for(const variant of [pVariants.probabilityCombos,pVariants.returnCombos]){
  assert.equal(new Set(variant.map(combo=>combo.legs.map(leg=>leg.id).sort().join("|"))).size,3);
  assert.ok(variant.every(combo=>combo.legs.length===10&&new Set(combo.legs.map(leg=>normalizePlayerName(leg.player))).size===10));
}
for(let i=1;i<3;i++){
  assert.ok(pVariants.probabilityCombos[i-1].probability>=pVariants.probabilityCombos[i].probability);
  assert.ok(pVariants.returnCombos[i-1].modeledReturn>=pVariants.returnCombos[i].modeledReturn);
}
const lowest=[...uniqueProps].sort((a,b)=>a.model.probability-b.model.probability).slice(0,10);
assert.ok(Math.abs(pVariants.returnCombos[0].modeledReturn-5/lowest.reduce((p,row)=>p*row.model.probability,1))<1e-9);
assert.equal(buildParlayVariants(uniqueProps.slice(0,10),now).probabilityCombos.length,1);
assert.equal(buildParlayVariants(uniqueProps.slice(0,9),now).returnCombos.length,0);
const stableAliases=[...uniqueProps.slice(0,9),{...uniqueProps[9],model:{...uniqueProps[9].model,playerId:"espn:123"}},{...uniqueProps[10],model:{...uniqueProps[10].model,playerId:"espn:123"}}];
assert.equal(buildParlayVariants(stableAliases,now).eligiblePlayers,10,"stable IDs must collapse different display names");
assert.equal(buildGameParlayVariants({events:[{id:"game-1",commence_time:uniqueProps[0].commenceTime}],props:uniqueProps,sportKey:"basketball_nba",now})[0].probabilityCombos.length,3);
assert.equal(estimateJointProbability([first,positive]).probability,estimateJointProbability([positive,first]).probability,"joint prediction must be invariant to leg display order");
console.log("V3 prequential probability, cache refresh, distinct top-three rankings and order invariance tests passed.");

const manualRow={point:10.5,side:"Over",model:{side:"Over",probability:.73,projectedStat:12,lineCheckValues:[15,10,11,10.5,8,12,NaN,Infinity]}};
const exactLine=compareManualLine(manualRow,"10.5","More");
assert.equal(exactLine.valid,true);
assert.equal(exactLine.exactModelMatch,true);
assert.equal(exactLine.modelProbability,.73);
assert.equal(exactLine.hits,3);
assert.equal(exactLine.settled,5);
assert.equal(exactLine.pushes,1);
assert.equal(exactLine.sampleSize,6);
assert.equal(exactLine.observedRate,3/5);
assert.equal(exactLine.projectedEdge,1.5);
const alternateLine=compareManualLine(manualRow,12,"Over");
assert.equal(alternateLine.exactModelMatch,false);
assert.equal(alternateLine.modelProbability,null);
assert.equal(alternateLine.hits,1);
assert.equal(alternateLine.pushes,1);
assert.equal(alternateLine.settled,5);
assert.equal(alternateLine.observedRate,.2);
const otherSide=compareManualLine(manualRow,10.5,"Less");
assert.equal(otherSide.modelProbability,null,"never infer a calibrated complement for another direction");
assert.equal(otherSide.projectedEdge,-1.5);
assert.equal(otherSide.hits,2);
assert.equal(compareManualLine({point:1,side:"Over",model:{projectedStat:2,lineCheckValues:[1,1]}},1,"Over").observedRate,null);
assert.equal(compareManualLine(manualRow,"","Over").valid,false);
assert.equal(compareManualLine(manualRow,10.5,"unknown").valid,false);
assert.equal(compareManualLine({point:1,side:"Over",model:{projectedStat:null}},2,"Over").projectedEdge,null);
assert.equal(compareManualLine({point:1,side:"Over",model:{lineCheckValues:Array(100).fill(2)}},1,"Over").sampleSize,60);
console.log("Manual line comparison tests passed: exact-model probability only, alternate-line observed hits, push exclusions, directional projection edge.");

assert.equal(isZeroProjectedStat(0),true);
assert.equal(isZeroProjectedStat(0.01),true);
assert.equal(isZeroProjectedStat(-0.01),true);
assert.equal(isZeroProjectedStat(null),false);
assert.equal(isZeroProjectedStat(.1),false);
const forbiddenZero={...uniqueProps[0],id:"zero-projection",player:"Zero Player",model:{...uniqueProps[0].model,probability:.94,projectedStat:0}};
const tinyZero={...forbiddenZero,id:"tiny-zero",player:"Tiny Player",model:{...forbiddenZero.model,projectedStat:.01}};
const positiveProps=uniqueProps.map(row=>({...row,model:{...row.model,projectedStat:5}}));
const zeroCandidates=[forbiddenZero,tinyZero,...positiveProps];
assert.ok(chooseTenLegs(zeroCandidates,now).every(row=>!isZeroProjectedStat(row.model.projectedStat)),"zero-valued props cannot enter ten-leg selection");
const zeroVariants=buildParlayVariants(zeroCandidates,now);
assert.ok([...zeroVariants.probabilityCombos,...zeroVariants.returnCombos].every(row=>row.legs.every(leg=>!isZeroProjectedStat(leg.model.projectedStat))));
assert.equal(compareManualLine({...manualRow,model:{...manualRow.model,projectedStat:0}},10.5,"Over").valid,false);
assert.equal(compareManualLine({...manualRow,model:{...manualRow.model,lineCheckValues:[0,10,11]}},10.5,"Over").sampleSize,3,"real historical zeros remain in learning and sample counts");
console.log("Zero-projection exclusion tests passed.");
