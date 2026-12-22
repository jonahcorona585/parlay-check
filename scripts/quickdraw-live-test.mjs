import assert from "node:assert/strict";
import { parseQuickDrawLiveHtml, fetchQuickDrawRenderedLiveResult, parseQuickDrawLiveReaderText } from "./quickdraw-live.mjs";
const ordered = [58,50,33,1,76,39,63,73,71,70,7,59,48,10,21,20,38,32,43,67];
const numbers = ordered.join(", ");
const html = '<section aria-labelledby="qdls-winning-numbers-heading"><h2 id="qdls-winning-numbers-heading">Winning numbers and Money Dots</h2><div class="sr-only"><p>Latest Draw #3044172</p><p>Winning numbers: ' + numbers + '.</p><p>Multiplier: 1.</p><p>Money Dots: number 05 equals $5.</p></div></section>' +
'<section aria-labelledby="qdls-next-drawing-heading"><h2 id="qdls-next-drawing-heading">Next drawing</h2><div><span>Next Drawing</span><strong>#3044173</strong><div>00:26</div></div></section>';
const parsed = parseQuickDrawLiveHtml(html, "2026-12-22T14:34:00.000Z");
const readerText = "Quick Draw live show Latest Draw Draw #3044172 Mon 12/22/26 Winning numbers: " + numbers +
  " Multiplier: 1. Next Drawing#3044173 00:26";
const readerParsed = parseQuickDrawLiveReaderText(readerText, "2026-12-22T14:34:00.000Z");
assert.deepEqual(readerParsed.numbers, ordered, "reader proxy preserves the official ordered sequence");
assert.equal(readerParsed.drawNumber, "3044172");
assert.equal(readerParsed.nextDrawNumber, "3044173");
assert.equal(readerParsed.nextDrawCountdownSeconds, 26);
assert.equal(readerParsed.sequenceVerified, true);
assert.equal(readerParsed.acquisition, "official-live-board-via-jina-reader");
assert.throws(() => parseQuickDrawLiveReaderText("Winning numbers: " + numbers + " Next Drawing#3044173 00:26"), /explicit draw number/);
assert.throws(() => parseQuickDrawLiveHtml('<p>Winning numbers: ' + numbers + '</p><strong>Next Drawing #3044173</strong>'), /explicit result draw number/,
  "browser/direct fallback must not infer the result draw number from the next drawing");
assert.throws(() => parseQuickDrawLiveReaderText("Attention Required! | Cloudflare Please enable cookies."), /official 20-number winning summary/);
let chromeArgs = null;
const rendered = await fetchQuickDrawRenderedLiveResult("2026-12-22T14:34:00.000Z", "https://nylottery.ny.gov/live-drawings/quickdraw/",
  (binary, args, options, callback) => { chromeArgs = { binary, args, options }; callback(null, html, ""); });
assert.deepEqual(rendered.numbers, ordered, "headless browser DOM preserves the official displayed order");
assert.equal(rendered.sequenceVerified, true);
assert.equal(rendered.acquisition, "headless-chromium-rendered-dom");
assert.ok(chromeArgs.args.includes("--dump-dom"), "rendered monitor uses browser DOM after JavaScript hydration");
assert.ok(chromeArgs.args.includes("--virtual-time-budget=12000"), "rendered monitor allows the live board JavaScript to hydrate");
assert.deepEqual(parsed.numbers, ordered, "preserves official displayed selection order");
assert.equal(parsed.drawNumber, "3044172");
assert.equal(parsed.drawNumberVerified, true);
assert.equal(parsed.nextDrawNumber, "3044173");
assert.equal(parsed.nextDrawCountdown, "00:26");
assert.equal(parsed.nextDrawCountdownSeconds, 26);
assert.equal(parsed.multiplier, 1);
assert.equal(Object.hasOwn(parsed, "moneyDot"), false, "Money Dots must not enter the QuickDraw data model");
assert.equal(parsed.sequenceVerified, true);
const explicit = '<main><div>Draw #3043976</div><p>Winning numbers: ' + ordered.join(" ") + '</p><p>Multiplier: 2</p></main>';
const explicitParsed = parseQuickDrawLiveHtml(explicit);
assert.equal(explicitParsed.drawNumber, "3043976");
assert.equal(explicitParsed.drawNumberVerified, true);
assert.equal(explicitParsed.drawNumberMethod, "explicit-result-label");
assert.deepEqual(explicitParsed.numbers, ordered);
assert.throws(() => parseQuickDrawLiveHtml("<p>Winning numbers: 01 02</p><strong>Next Drawing #3044173</strong>"), /20 valid winning numbers/);
console.log("QuickDraw official accessible-results and next-draw parser tests passed.");

import { parseQuickDrawAggregatorHtml } from "./quickdraw-live.mjs";
const alternativeHtml = '<h1>Quick Draw Results</h1><p>December 22nd 2026: 3:12 am</p><p>Draw: #3044086</p><div>1 3 10 11 12 14 16 24 26 31 37 48 54 57 58 65 66 72 73 80</div><p>Money Dot: 80 ($5)</p>';
const alternative = parseQuickDrawAggregatorHtml(alternativeHtml, "2026-12-22T08:00:00.000Z");
assert.equal(alternative.drawNumber, "3044086");
assert.equal(alternative.timestamp, "2026-12-22T08:12:00.000Z");
assert.deepEqual(alternative.numbers, [1,3,10,11,12,14,16,24,26,31,37,48,54,57,58,65,66,72,73,80]);
assert.equal(alternative.sequenceVerified, false, "sorted third-party results must never be treated as selection order");
assert.equal(Object.hasOwn(alternative, "moneyDot"), false, "Money Dots must never be returned by alternate-source parsers");
assert.throws(() => parseQuickDrawAggregatorHtml("<p>Draw: #3044086 1 2 3 Money Dot</p>"), /complete latest draw record/);


import { parseKenoSimulator, parseOfficialGamePage } from "./quickdraw-sources.mjs";
const kenoNumbers = [9,10,16,21,23,29,35,40,42,44,45,47,50,53,55,63,68,73,74,78];
const kenoHtml = '<h2>New York Quick Draw</h2><p>Draw 3044133 &middot; Dec 22, 2026, 6:56 AM EST</p>' +
  '<p>Quick Draw by the New York Lottery, drawn every 4 minutes from 4:04 AM to 3:24 AM Eastern.</p>' +
  kenoNumbers.map(number => '<li>' + number + '</li>').join('') + '<a>Full New York Results</a>';
const keno = parseKenoSimulator(kenoHtml, "2026-12-22T12:00:00.000Z");
assert.equal(keno.drawNumber, "3044133");
assert.equal(keno.timestamp, "2026-12-22T11:56:00.000Z");
assert.deepEqual(keno.numbers, kenoNumbers);
assert.equal(keno.sequenceVerified, false);
const officialGameHtml = '<p>DRAW: 3044133 Next Drawing every 4 minutes</p><p>Winning Numbers</p><p>DRAW: 3044133</p>' +
  kenoNumbers.map(number => '<span>' + String(number).padStart(2, "0") + '</span>').join('');
const officialGame = parseOfficialGamePage(officialGameHtml, "2026-12-22T12:00:00.000Z", "https://example.test");
assert.equal(officialGame.drawNumber, "3044133");
assert.deepEqual(officialGame.numbers, kenoNumbers);
assert.equal(officialGame.timestamp, "2026-12-22T12:00:00.000Z");
const englishOfficialHtml = '<p>Winning Numbers: Tue 12/22/26</p><p>DRAW: 3044050</p>' +
  [1,4,13,14,15,21,22,34,36,39,41,45,46,49,50,52,53,54,70,80].map(number => '<span>' + String(number).padStart(2, "0") + '</span>').join('') +
  '<p>X1</p><p>Money Dots</p>';
const englishOfficial = parseOfficialGamePage(englishOfficialHtml, "2026-12-22T12:00:00.000Z", "https://nylottery.ny.gov/draw-game/?game=quickdraw");
assert.equal(englishOfficial.drawNumber, "3044050");
assert.deepEqual(englishOfficial.numbers, [1,4,13,14,15,21,22,34,36,39,41,45,46,49,50,52,53,54,70,80]);
assert.equal(englishOfficial.sequenceVerified, false, "official game page result is not treated as live sequence telemetry");
console.log("QuickDraw official game-page and KenoSimulator source parser tests passed.");


import { parseCompareTheLotto } from "./quickdraw-sources.mjs";
const compareNumbers = [2,14,16,17,20,22,23,25,30,38,39,41,44,47,50,57,59,62,63,69];
const compareHtml = '<h1>New York Quick Draw 20/80 Results</h1><p>Tue 22nd December 2026 &middot; Draw #3044089 NEW</p><p>' +
  compareNumbers.join(' ') + '</p>';
const compare = parseCompareTheLotto(compareHtml, "2026-12-22T12:00:00.000Z");
assert.equal(compare.drawNumber, "3044089");
assert.deepEqual(compare.numbers, compareNumbers);
assert.equal(compare.sequenceVerified, false);
console.log("QuickDraw CompareTheLotto parser test passed.");


import { parseStatnorth } from "./quickdraw-sources.mjs";
const statnorthNumbers = [4,7,10,11,13,20,21,23,24,27,33,38,41,47,49,53,60,66,74,80];
const statnorthHtml = '<p>Quick Draw Results: Tuesday, December 22, 2026</p><p>Latest draw: #3044060</p>' +
  '<p>1:28 AM ET ' + statnorthNumbers.join(' ') + '</p>';
const statnorth = parseStatnorth(statnorthHtml, "2026-12-22T12:00:00.000Z");
assert.equal(statnorth.drawNumber, "3044060");
assert.equal(statnorth.timestamp, "2026-12-22T06:28:00.000Z");
assert.deepEqual(statnorth.numbers, statnorthNumbers);
console.log("QuickDraw Statnorth Eastern-time parser test passed.");


import { fetchQuickDrawSources } from "./quickdraw-sources.mjs";
const compareOnlyFetch = async url => url.includes("comparethelotto.com")
  ? { ok: true, text: async () => compareHtml }
  : { ok: false, status: 503 };
const compareOnlyMonitor = await fetchQuickDrawSources(compareOnlyFetch, "2026-12-22T12:00:00.000Z", async () => { throw new Error("Browser intentionally disabled in parser-only test"); });
assert.equal(compareOnlyMonitor.latestSourceId, "comparethelotto-live", "CompareTheLotto is used only as a last-resort fallback when all live pages fail");
assert.equal(compareOnlyMonitor.latest.drawNumber, "3044089");
assert.equal(compareOnlyMonitor.latest.sequenceVerified, false);
assert.equal(compareOnlyMonitor.successfulSourceCount, 1);
console.log("QuickDraw guarded CompareTheLotto fallback test passed.");
