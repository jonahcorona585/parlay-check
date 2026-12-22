import assert from "node:assert/strict";
import {makeQuickDrawPrediction,backtestQuickDrawModel} from "../src/quickdraw-model.js";
const history=Array.from({length:120},(_,i)=>({timestamp:new Date(Date.UTC(2026,0,1,0,i*4)).toISOString(),numbers:Array.from({length:20},(_,n)=>((n*3+i*7)%80)+1),sequenceVerified:true}));
const p=makeQuickDrawPrediction(history,12345,Date.UTC(2026,0,2,1,0));assert.equal(p.numbers.length,5);assert.equal(new Set(p.numbers).size,5);assert.ok(p.numbers.every(n=>n>=1&&n<=80));assert.equal(p.basedOnDraws,120);assert.ok(p.timeWindow.includes("ET"));assert.equal(p.predictedOrder.length,5);assert.equal(p.sequenceDrawsUsed,120);assert.equal(new Set(p.predictedOrder).size,5);assert.deepEqual([...p.predictedOrder].sort((a,b)=>a-b),[...p.numbers].sort((a,b)=>a-b));assert.equal(p.positionEstimates.length,5);assert.equal(makeQuickDrawPrediction(history,12345,Date.UTC(2026,0,2,1,0)).numbers.join(","),p.numbers.join(","));
const sortedOnlyHistory=history.map(draw=>({...draw,sequenceVerified:false}));
const noOrder=makeQuickDrawPrediction(sortedOnlyHistory,54321,Date.UTC(2026,0,2,1,0));
assert.equal(noOrder.predictedOrder,null,"sorted/unverified results must never generate a selection-order forecast");
assert.equal(noOrder.sequenceDrawsUsed,0);
assert.equal(noOrder.sequenceStatus,"insufficient-verified-order-history");
assert.equal(noOrder.numbers.length,5);
const mixedHistory=[...sortedOnlyHistory.slice(0,100),...history.slice(100)];
const mixed=makeQuickDrawPrediction(mixedHistory,54322,Date.UTC(2026,0,2,1,0));
assert.equal(mixed.sequenceDrawsUsed,20,"only verified ordered draws may train position estimates");
const multiDay=[];for(let day=1;day<=10;day++)for(let minute=240;minute<=1400;minute+=4){const numbers=[];if(minute>=1170&&minute<=1230)numbers.push(77);for(let n=1;n<=80&&numbers.length<20;n++)if(n!==77||minute<1170||minute>1230){if((n*7+minute*3+day*11)%5!==0)numbers.push(n);}while(numbers.length<20)numbers.push(((numbers.length*13+day*7)%80)+1);multiDay.push({timestamp:new Date(Date.UTC(2026,0,day,0,minute+300)).toISOString(),numbers:[...new Set(numbers)].slice(0,20),sequenceVerified:true});}
const target=Date.UTC(2026,0,12,1,0),timed=makeQuickDrawPrediction(multiDay,777,target);assert.ok(timed.timeWindowDraws>=20);
const report=backtestQuickDrawModel(multiDay);assert.equal(report.evaluatedDraws,100);assert.equal(report.randomExpectedHits,1.25);assert.ok(Number.isFinite(report.averageHits));assert.ok(Number.isFinite(report.overallAverageHits));assert.ok(report.averagePositionError===null||Number.isFinite(report.averagePositionError));assert.equal(backtestQuickDrawModel(history.slice(0,30)).evaluatedDraws,0);
console.log("QuickDraw time-of-day model tests passed",JSON.stringify({forecast:timed.numbers,timeWindow:timed.timeWindow,timeSamples:timed.timeWindowDraws,backtest:report}));
