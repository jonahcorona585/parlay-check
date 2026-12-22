import assert from "node:assert/strict";
import {makeQuickDrawPrediction,backtestQuickDrawModel} from "../src/quickdraw-model.js";
const history=Array.from({length:120},(_,i)=>({timestamp:new Date(Date.UTC(2026,0,1,0,i*4)).toISOString(),numbers:Array.from({length:20},(_,n)=>((n*3+i*7)%80)+1)}));
const p=makeQuickDrawPrediction(history,12345);assert.equal(p.numbers.length,5);assert.equal(new Set(p.numbers).size,5);assert.ok(p.numbers.every(n=>n>=1&&n<=80));assert.equal(p.basedOnDraws,120);assert.equal(makeQuickDrawPrediction(history,12345).numbers.join(","),p.numbers.join(","));
const b=backtestQuickDrawModel(history);assert.equal(b.evaluatedDraws,80);assert.equal(b.randomExpectedHits,1.25);assert.ok(Number.isFinite(b.averageHits));assert.equal(backtestQuickDrawModel(history.slice(0,30)).evaluatedDraws,0);console.log("QuickDraw model tests passed",b);
