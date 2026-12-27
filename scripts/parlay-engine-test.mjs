import assert from "node:assert/strict";
import { buildGameParlays, chooseTenLegs, normalizePlayerName, simulateGameParlay, pairDependence, estimateJointProbability, COMBO_MODEL_VERSION, calibrateComboFromHistory } from "../src/parlay-engine.js";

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
  props: props.slice(0, 4).map(p => ({ ...p, eventId: "game-2" }))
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

import { MODEL_VERSION, adaptiveForecast, weightedHitRate, calibrationRows, calibrateProbability, calibrationMetrics } from "./prediction-learning.mjs";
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
