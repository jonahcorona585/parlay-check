import assert from "node:assert/strict";
import { collectLiveBaselines, historicalGamesBeforeKickoff } from "./live-baselines.mjs";
const now=Date.parse("2026-12-27T18:10:00Z"),sportKey="football_nfl";
const row=(id,start,p)=>({id,eventId:id,player:"Player",market:"player_rush_yds",team:"Team",side:"Over",point:49.5,probability:.65,price:-186,commenceTime:start,model:{projectedStat:p,standardDeviation:10,sampleSize:20,playerId:"espn:123",dependencyOutcomes:[["a",1]]}});
const active="2026-12-27T18:00:00Z",future="2026-12-27T20:00:00Z";
const source=(time,rows)=>({modelGeneratedAt:time,sports:{[sportKey]:{props:rows}}});
const old=source("2026-12-27T17:00:00Z",[row("live",active,50),row("future",future,60),row("zero",future,0)]);
const last=source("2026-12-27T17:55:00Z",[row("live",active,55)]);
const newer=source("2026-12-27T18:05:00Z",[row("live",active,999),row("future",future,65)]);
const badFuture=source("2026-12-27T19:00:00Z",[row("future",future,999)]);
const slate=collectLiveBaselines([newer,old,badFuture,last],{},now);
const e=slate.sports[sportKey].events;
assert.equal(e.live.props[0].model.projectedStat,55,"recover newest pregame data only");
assert.equal(e.live.props[0].baselineRecordedAt,last.modelGeneratedAt);
assert.equal(e.future.props[0].model.projectedStat,65);
assert.equal(e.zero,undefined);
assert.equal(e.live.props[0].model.dependencyOutcomes,undefined,"pregame dependency signals are not copied");
const retained=collectLiveBaselines([newer],slate,now+3600000);
assert.equal(retained.sports[sportKey].events.live.props[0].model.projectedStat,55);
const expired=collectLiveBaselines([],slate,now+9*3600000);
assert.equal(expired.sports[sportKey].events.live,undefined);
console.log("Live baseline tests passed: pregame cutoff, latest trusted source, no zero projections, expiry.");

const kickoff=Date.parse(active);
const historical=Array.from({length:12},(_,i)=>({eventId:"old-"+i,date:new Date(kickoff-(i+1)*86400000).toISOString(),
 categories:{rushing:{yds:45+i,car:10+i%4,td:1},receiving:{yds:12+i,rec:2+i%3,td:0}}}));
const contaminated=[{...historical[0],eventId:"live",date:new Date(kickoff-86400000).toISOString(),categories:{rushing:{yds:9999,car:999,td:99}}},
 {...historical[0],eventId:"future-history",date:new Date(kickoff+1000).toISOString()},
 {...historical[0],eventId:"same-time",date:active},
 {...historical[0],eventId:"not-completed",completed:false},...historical];
assert.equal(historicalGamesBeforeKickoff({games:contaminated},"live",kickoff).length,12);
const allAthletes=Array.from({length:12},(_,i)=>({athleteId:String(123+i),playerName:"Athlete "+i,team:"Team",position:"RB",games:contaminated}));
const cache={players:{[sportKey]:Object.fromEntries(allAthletes.map(p=>[p.athleteId,p]))}};
const dfs={research:{sports:{[sportKey]:{events:[{id:"live",home_team:"Team",away_team:"Other",commence_time:active,status:"STATUS_IN_PROGRESS",is_live:true}],rosters:[]}}}};
const expanded=collectLiveBaselines([last],{},now,{cache,dfs}).sports[sportKey].events.live;
assert.ok(expanded.props.length>12,"all genuinely supported historical markets fill missing baseline coverage");
assert.equal(new Set(expanded.props.map(p=>p.model.playerId)).size,12);
assert.equal(expanded.props.find(p=>p.model.playerId==="espn:123"&&p.market==="player_rush_yds").model.projectedStat,55,"actual saved pregame market wins over reconstruction");
const recon=expanded.props.filter(p=>p.baselineType==="historical-as-of-kickoff");
assert.ok(recon.every(p=>p.baselineRecordedAt===null&&p.historyCutoff===new Date(kickoff).toISOString()&&p.model.historyCutoff===p.historyCutoff));
assert.ok(recon.every(p=>p.computedAt===new Date(now).toISOString()&&Date.parse(p.historyEndAt)<kickoff&&p.model.projectedStat>0&&p.model.projectedStat<100));
assert.ok(recon.every(p=>p.historyEventIds.length===p.model.sampleSize&&p.historyEventIds.every(id=>id.startsWith("old-"))&&new Set(p.historyEventIds).size===p.historyEventIds.length));
assert.ok(recon.every(p=>p.probability===undefined&&p.model.probability===undefined),"reconstruction cannot masquerade as a recorded forecast");
const receiving={...row("live",active,22),id:"live-receiving",market:"player_rec_yds"};
const earlierDifferentMarket=source("2026-12-27T17:40:00Z",[receiving]);
const retainedMarket=collectLiveBaselines([last,earlierDifferentMarket],{},now,{cache,dfs}).sports[sportKey].events.live;
assert.equal(retainedMarket.props.find(p=>p.market==="player_rec_yds"&&p.model.playerId==="espn:123").baselineType,"recorded-pregame");
const reconstructionOnly=collectLiveBaselines([],{},now,{cache,dfs}).sports[sportKey].events.live;
assert.equal(reconstructionOnly.recordedAt,null,"a reconstruction-only event has no invented pregame timestamp");
const finished={research:{sports:{[sportKey]:{events:[{...dfs.research.sports[sportKey].events[0],status:"STATUS_FINAL",is_live:false}]}}}};
assert.equal(collectLiveBaselines([],{},now,{cache,dfs:finished}).sports[sportKey].events.live,undefined);
console.log("Historical-as-of-kickoff coverage tests passed: strict cutoff/target exclusion, full market coverage, recorded-forecast precedence, and honest reconstruction lineage.");
