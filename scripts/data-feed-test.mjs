import assert from "node:assert/strict";
import { readSnapshot, currentProjections, feedErrorMessage, sourceQualityReady } from "../src/data-feed.js";
import { compactSchedule, compactProjections, compactHistory, projectionEvidence } from "./build-client-data.mjs";

const now = Date.parse("2026-12-30T23:00:00Z");
const model = { probability: .72, projectedStat: 4, lineCheckValues: [1, 2, 3], dependencyOutcomes: [["a", 1]], method: "long text" };
const data = { modelGeneratedAt: new Date(now).toISOString(), sports: { basketball_nba: { sourceQuality: { schedule: {status:"fresh",fetchedAt:new Date(now).toISOString()}, injuries:{status:"fresh",fetchedAt:new Date(now).toISOString(),upstreamAt:new Date(now).toISOString()} }, props: [{ id: "p1", model }] } } };
const compact = compactProjections(data);
assert.deepEqual(compact.sports.basketball_nba.props[0].model, { probability: .72, projectedStat: 4 });
assert.deepEqual(projectionEvidence(data).basketball_nba.p1, [1, 2, 3]);
assert.deepEqual(data.sports.basketball_nba.props[0].model, model, "original data stays intact");
assert.deepEqual(compactSchedule({research:{sports:{nba:{espnRosterCache:{large:true},events:[1]}}}}).research.sports.nba, {events:[1]});
assert.deepEqual(compactHistory({summary:{}, predictions:[{id:1,result:"win",actual:4,other:5},{id:2}]}).predictions, [{id:1,result:"win",actual:4}]);
assert.equal(currentProjections(data, now).fresh, true);
assert.equal(sourceQualityReady(data.sports.basketball_nba.sourceQuality, now), true);
const missing = currentProjections({ ...data, sports: { football_nfl: { props: [model] } } }, now);
assert.deepEqual(missing.data.sports.football_nfl.props, []);
assert.deepEqual(missing.unverified, ["football_nfl"]);
assert.equal(currentProjections(data, now + 7200001).fresh, false);
assert.deepEqual(currentProjections(data, now + 7200001).data.sports.basketball_nba.props, []);
assert.equal(currentProjections(data, now - 300001).fresh, false);
const requests = [];
const fetcher = async url => {
  requests.push(url);
  return url.includes("small.json")
    ? {ok:false,status:404}
    : {ok:true,headers:{get:()=> "application/json"},json:async()=>data};
};
assert.deepEqual(await readSnapshot("./", "small.json", {fallback:"large.json",fetcher}), data);
assert.equal(requests.length, 2);
await assert.rejects(readSnapshot("./", "bad.json", {fallback:"other.json",fetcher:async()=>({ok:false,status:503})}), /503/);
assert.match(feedErrorMessage("Schedule", {name:"AbortError"}), /timed out/);
console.log("Browser data feed and compact snapshot tests passed.");
