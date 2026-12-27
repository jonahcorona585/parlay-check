import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { normalizePlayerName, isZeroProjectedStat } from "../src/parlay-engine.js";
const read=path=>fs.readFile("dist/data/"+path,"utf8").then(JSON.parse);
const [slate,props,history]=await Promise.all([read("hourly-parlays.json"),read("player-props.json"),read("hourly-parlay-history.json")]);
assert.equal(slate.status,"fresh");
assert.equal(slate.paperOnly,true);
assert.equal(slate.sourceModelGeneratedAt,props.modelGeneratedAt??props.generatedAt);
assert.equal(slate.generatedAt,history.generatedAt);
assert.ok(Date.now()-Date.parse(slate.generatedAt)<2*3600000,"hourly snapshot should be less than two hours old");
const result={};
for(const sportKey of ["basketball_nba","football_nfl"]){
 const block=slate.sports[sportKey];
 assert.ok(Array.isArray(block.games));
 assert.ok((props.sports?.[sportKey]?.props??[]).every(row=>!isZeroProjectedStat(row.model?.projectedStat)),"published prop feed must omit zero projections");
 assert.equal(new Set(block.games.map(g=>g.id)).size,block.games.length);
 const counts={games:block.games.length,fullSix:0,incomplete:0,variants:0};
 for(const game of block.games){
  for(const [key,ranking] of [["probabilityCombos","probability"],["returnCombos","modeledReturn"]]){
   const rows=game[key];
   assert.ok(Array.isArray(rows)&&rows.length<=3);
   const signatures=new Set();
   rows.forEach((row,i)=>{
    assert.equal(row.legs.length,10);
    assert.equal(new Set(row.legs.map(leg=>String(leg.id))).size,10);
    assert.equal(new Set(row.legs.map(leg=>normalizePlayerName(leg.player))).size,10);
    assert.ok(row.legs.every(leg=>String(leg.eventId)===String(game.id)&&leg.estimatedLine!==false&&!isZeroProjectedStat(leg.model?.projectedStat)),"no zero-stat legs in published combinations");
    assert.ok(Number.isFinite(row.probability)&&row.probability>=0&&row.probability<=1);
    assert.ok(Number.isFinite(row.modeledReturn)&&row.modeledReturn>0);
    assert.equal(row.simulationRuns,100);
    assert.ok(Number.isInteger(row.simulationWins)&&row.simulationWins>=0&&row.simulationWins<=100);
    if(i)assert.ok(rows[i-1][ranking]>=row[ranking],"ranking order");
    const signature=row.legs.map(l=>String(l.id)).sort().join("|");
    assert.ok(!signatures.has(signature),"distinct tickets within ranking");
    signatures.add(signature);counts.variants++;
   });
  }
  if(game.probabilityCombos.length===3&&game.returnCombos.length===3)counts.fullSix++;
  else counts.incomplete++;
 }
 result[sportKey]=counts;
}
console.log("Verified fresh hourly six-combo slate:",JSON.stringify(result));
