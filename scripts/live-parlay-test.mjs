import assert from "node:assert/strict";
import { parseLiveClock, parseLiveScoreboard, parseLiveBoxscore, actualLiveStat, buildLiveGameResearch, LIVE_MAX_AGE_MS } from "../src/live-parlay.js";

const now=Date.parse("2026-12-27T18:20:00Z"),stamp=new Date(now).toISOString();
const commenceTime="2026-12-27T17:30:00Z",baselineRecordedAt="2026-12-27T17:00:00Z";
const nbaStatus={type:{state:"in",name:"STATUS_IN_PROGRESS",completed:false},period:2,displayClock:"6:00",clock:360};
const nflStatus={type:{state:"in",name:"STATUS_IN_PROGRESS",completed:false},period:3,displayClock:"7:30",clock:450};
const finalStatus={type:{state:"post",name:"STATUS_FINAL",completed:true},period:4,displayClock:"0:00"};
const teams=[{homeAway:"home",team:{displayName:"Boston Celtics"},score:"52"},{homeAway:"away",team:{displayName:"Portland Trail Blazers"},score:"47"}];
const event={id:"game-live",date:commenceTime,status:nbaStatus,competitions:[{id:"game-live",competitors:teams}]};
const payload={events:[event]};
const [game]=parseLiveScoreboard({payload,fetchedAt:stamp},"basketball_nba",now);
assert.equal(game.id,"game-live");
assert.equal(game.homeScore,52);
assert.equal(game.awayScore,47);
assert.equal(game.elapsedSeconds,18*60);
assert.equal(game.secondsRemaining,30*60);
assert.equal(game.regulationSeconds,48*60);
assert.equal(parseLiveClock(nflStatus,"football_nfl").elapsedSeconds,37.5*60);
assert.equal(parseLiveClock(nflStatus,"football_nfl").secondsRemaining,22.5*60);
assert.equal(parseLiveClock({...nbaStatus,period:5,displayClock:"4:00"},"basketball_nba"),null,"unsupported overtime must not be extrapolated");
assert.equal(parseLiveClock({...nbaStatus,displayClock:"12:01"},"basketball_nba"),null);
assert.equal(parseLiveClock({...nbaStatus,displayClock:"0:19.9"},"basketball_nba").secondsRemaining,1459.9);
assert.equal(parseLiveClock({...nbaStatus,period:4,displayClock:"0:00"},"basketball_nba"),null);
assert.equal(parseLiveClock(finalStatus,"basketball_nba"),null);
assert.equal(parseLiveScoreboard({payload,fetchedAt:new Date(now-LIVE_MAX_AGE_MS-1).toISOString()},"basketball_nba",now).length,0);
assert.equal(parseLiveScoreboard({payload:{events:[{...event,date:new Date(now+60000).toISOString()}]},fetchedAt:stamp},"basketball_nba",now).length,0);
assert.equal(parseLiveScoreboard({payload:{events:[{...event,status:finalStatus}]},fetchedAt:stamp},"basketball_nba",now).length,0);
assert.equal(parseLiveScoreboard({payload:{events:[{...event,competitions:[{competitors:teams.map(({score,...team})=>team)}]}]},fetchedAt:stamp},"basketball_nba",now)[0].homeScore,null);

const athletes=Array.from({length:12},(_,i)=>({athlete:{id:String(100+i),displayName:"Athlete "+i},active:true,stats:["15",6+i%4,"2","3","1-3","0","0","1"]}));
const nbaBox={boxscore:{players:[{team:{displayName:"Boston Celtics"},statistics:[{labels:["MIN","PTS","REB","AST","3PT","STL","BLK","TO"],keys:["minutes","points","rebounds","assists","threePointFieldGoalsMade-threePointFieldGoalsAttempted","steals","blocks","turnovers"],athletes:[...athletes,{athlete:{id:"DNP"},didNotPlay:true,stats:["0","0","0","0","0-0","0","0","0"]},{athlete:{id:"zero-min"},stats:["0","0","0","0","0-0","0","0","0"]},{athlete:{id:"missing"},stats:["12","4","1","--","0-1","0","0","1"]}]}]}]}};
const parsedNBA=parseLiveBoxscore(nbaBox,"basketball_nba");
assert.equal(actualLiveStat(parsedNBA.get("100"),"basketball_nba","player_points"),6);
assert.equal(actualLiveStat(parsedNBA.get("100"),"basketball_nba","player_threes"),1);
assert.equal(actualLiveStat(parsedNBA.get("100"),"basketball_nba","player_pra"),11);
assert.equal(actualLiveStat(parsedNBA.get("100"),"basketball_nba","player_steals"),0,"explicit zero is retained");
assert.equal(actualLiveStat(parsedNBA.get("missing"),"basketball_nba","player_pra"),null,"absent combined stat is not a zero");
assert.equal(actualLiveStat(parsedNBA.get("DNP"),"basketball_nba","player_points"),null);
assert.equal(actualLiveStat(parsedNBA.get("zero-min"),"basketball_nba","player_points"),null);

const nflBox={boxscore:{players:[{team:{displayName:"Test"},statistics:[
 {name:"passing",labels:["C/ATT","YDS","TD","INT"],athletes:[{athlete:{id:"QB"},stats:["8/12","83","1","0"]}]},
 {name:"rushing",labels:["CAR","YDS","TD"],athletes:[{athlete:{id:"QB"},stats:["2","9","0"]},{athlete:{id:"RB"},stats:["8","36","1"]}]},
 {name:"receiving",labels:["REC","YDS","TD","LONG"],athletes:[{athlete:{id:"RB"},stats:["2","11","0","7"]}]}
]}]}};
const parsedNFL=parseLiveBoxscore(nflBox,"football_nfl");
assert.equal(actualLiveStat(parsedNFL.get("QB"),"football_nfl","player_pass_completions"),8);
assert.equal(actualLiveStat(parsedNFL.get("QB"),"football_nfl","player_pass_yds"),83);
assert.equal(actualLiveStat(parsedNFL.get("QB"),"football_nfl","player_rush_yds"),9,"same label in another category must not overwrite passing yards");
assert.equal(actualLiveStat(parsedNFL.get("QB"),"football_nfl","player_receptions"),null);
assert.equal(actualLiveStat(parsedNFL.get("QB"),"football_nfl","player_anytime_td"),null,"absent receiving count must not manufacture a combined total");
assert.equal(actualLiveStat(parsedNFL.get("RB"),"football_nfl","player_anytime_td"),1);
assert.equal(actualLiveStat(parsedNFL.get("RB"),"football_nfl","player_longest_rec"),7);

const summary={payload:{header:{id:"game-live",competitions:[{id:"game-live",status:nbaStatus}]},...nbaBox},fetchedAt:stamp};
const baselineProps=Array.from({length:12},(_,i)=>({id:"baseline:"+i,eventId:"game-live",sportKey:"basketball_nba",commenceTime,baselineRecordedAt,
  player:"Athlete "+i,team:"Boston Celtics",market:"player_points",side:"Over",point:15.5+i%5,
  model:{playerId:"espn:"+String(100+i),projectedStat:22+i%5,standardDeviation:8,sampleSize:35,effectiveSampleSize:20,probability:.99,calibratedProbability:.99,dependencyOutcomes:[["same",1]]}}));
const research=buildLiveGameResearch({game,summary,baselineProps,sportKey:"basketball_nba",now});
assert.equal(research.eligible,true);
assert.equal(research.eligiblePlayers,12);
assert.equal(research.probabilityCombos.length,3);
assert.equal(research.returnCombos.length,3);
assert.ok(research.liveCandidates.every(p=>p.actualStat>=0&&p.projectedStat>0&&p.remainingProjection>0&&p.point>p.actualStat));
assert.ok(research.liveCandidates.every(p=>Date.parse(p.commenceTime)===Date.parse(commenceTime)&&p.predictionMode==="live-uncalibrated"&&p.model.uncalibrated));
assert.ok(research.liveCandidates.every(p=>p.probability>=.55&&p.probability<=.78&&p.model.calibratedProbability===undefined&&p.model.dependencyOutcomes===undefined));
assert.ok(research.liveCandidates.some(p=>p.lineOrigin.includes("live research line")&&p.point%1===.5));
assert.ok(research.liveCandidates.every(p=>p.baselinePoint!==undefined&&p.baselineSide==="Over"&&(p.lineOrigin.includes("Model-estimated")||p.lineOrigin.includes("Pregame"))));
for(const group of [research.probabilityCombos,research.returnCombos]){
  assert.equal(new Set(group.map(c=>c.legs.map(p=>p.id).sort().join("|"))).size,3);
  assert.ok(group.every(c=>c.legs.length===10&&new Set(c.legs.map(p=>p.model.playerId)).size===10&&c.dependencyPairs===0&&c.uncalibrated));
}
const crossed=buildLiveGameResearch({game,summary,baselineProps:[{...baselineProps[0],point:5.5}],now});
assert.ok(crossed.liveCandidates.length>0,"new hypothetical lines can still be estimated when old reference has been crossed");
assert.ok(crossed.liveCandidates.every(p=>p.point>p.actualStat&&p.point!==5.5));
const invalidBaseline=buildLiveGameResearch({game,summary,baselineProps:[{...baselineProps[0],baselineRecordedAt:stamp}],now});
assert.equal(invalidBaseline.eligible,false);
assert.equal(invalidBaseline.liveCandidates.length,0);
const missingStat=buildLiveGameResearch({game,summary,baselineProps:[{...baselineProps[0],market:"unsupported_market"}],now});
assert.equal(missingStat.liveCandidates.length,0);
const unknownAthlete=buildLiveGameResearch({game,summary,baselineProps:[{...baselineProps[0],model:{...baselineProps[0].model,playerId:"espn:999999"}}],now});
assert.equal(unknownAthlete.liveCandidates.length,0);
const incomplete=buildLiveGameResearch({game,summary,baselineProps:baselineProps.slice(0,8),now});
assert.equal(incomplete.eligiblePlayers,8);
assert.equal(incomplete.probabilityCombos.length,0);
assert.equal(incomplete.returnCombos.length,0);
assert.equal(buildLiveGameResearch({game,summary:{...summary,fetchedAt:new Date(now-LIVE_MAX_AGE_MS-1).toISOString()},baselineProps,now}).eligible,false);
assert.equal(buildLiveGameResearch({game,summary:summary.payload,baselineProps,now}).eligible,false,"summary metadata must prove freshness");
assert.equal(buildLiveGameResearch({game:{...game,observedAt:new Date(now-LIVE_MAX_AGE_MS-1).toISOString()},summary,baselineProps,now}).eligible,false);
assert.equal(buildLiveGameResearch({game:{...game,commenceTime:new Date(now+1).toISOString()},summary,baselineProps,now}).eligible,false);
assert.equal(buildLiveGameResearch({game,summary:{...summary,payload:{...summary.payload,header:{id:"other",competitions:[{status:nbaStatus}]}}},baselineProps,now}).eligible,false);
assert.equal(buildLiveGameResearch({game,summary:{...summary,payload:{...summary.payload,header:{id:"game-live",competitions:[{status:finalStatus}]}}},baselineProps,now}).eligible,false);
assert.equal(buildLiveGameResearch({game,summary:{...summary,payload:{...summary.payload,header:{id:"game-live",competitions:[{status:{...nbaStatus,displayClock:"11:00"}}]}}},baselineProps,now}).eligible,false,"clearly lagged summary clock is excluded");
const nflTeams=[{homeAway:"home",team:{displayName:"Buffalo Bills"},score:"17"},{homeAway:"away",team:{displayName:"Kansas City Chiefs"},score:"14"}];
const [footballGame]=parseLiveScoreboard({payload:{events:[{id:"football-live",date:commenceTime,status:nflStatus,competitions:[{competitors:nflTeams}]}]},fetchedAt:stamp},"football_nfl",now);
const footballAthletes=Array.from({length:12},(_,i)=>({athlete:{id:String(500+i),displayName:"Football "+i},stats:["4",String(20+i%3),"0","12"]}));
const footballSummary={payload:{header:{id:"football-live",competitions:[{id:"football-live",status:nflStatus}]},boxscore:{players:[{team:{displayName:"Buffalo Bills"},statistics:[{name:"rushing",labels:["CAR","YDS","TD","LONG"],athletes:footballAthletes}]}]}},fetchedAt:stamp};
const footballBaselines=footballAthletes.map((row,i)=>({id:"fb:"+i,eventId:"football-live",sportKey:"football_nfl",commenceTime,baselineRecordedAt,
 player:row.athlete.displayName,market:"player_rush_yds",side:"Over",point:50.5,model:{playerId:"espn:"+row.athlete.id,projectedStat:65+i,standardDeviation:22,sampleSize:20,effectiveSampleSize:15}}));
const footballResearch=buildLiveGameResearch({game:footballGame,summary:footballSummary,baselineProps:footballBaselines,now});
assert.equal(footballResearch.eligiblePlayers,12);
assert.equal(footballResearch.probabilityCombos.length,3);
assert.equal(footballResearch.returnCombos.length,3);
assert.ok(footballResearch.liveCandidates.every(row=>row.actualStat>=20&&row.point>row.actualStat&&row.sportKey==="football_nfl"));
const unsupportedMaximum=buildLiveGameResearch({game:footballGame,summary:footballSummary,baselineProps:[{...footballBaselines[0],market:"player_longest_rec"}],now});
assert.equal(unsupportedMaximum.liveCandidates.length,0);
console.log("Live research tests passed: scoreboard status/clock/freshness, player-category and explicit-zero parsing, verified pregame baselines, live line generation, ten distinct players and uncalibrated joint estimates.");

const historyEventIds=Array.from({length:20},(_,i)=>"old-"+i);
const lineage={baselineType:"historical-as-of-kickoff",historyCutoff:new Date(Date.parse(commenceTime)).toISOString(),
 computedAt:new Date(now-1000).toISOString(),historyEndAt:new Date(Date.parse(commenceTime)-86400000).toISOString(),historyEventIds};
const reconstructed=baselineProps.map(row=>({...row,baselineRecordedAt:null,...lineage,model:{...row.model,sampleSize:20,...lineage}}));
const onlyReconstructed=buildLiveGameResearch({game,summary,baselineProps:reconstructed,now});
assert.equal(onlyReconstructed.eligiblePlayers,12);
assert.equal(onlyReconstructed.reconstructedEligiblePlayers,12);
assert.equal(onlyReconstructed.probabilityCombos.length,3);
assert.ok(onlyReconstructed.liveCandidates.every(p=>p.baselineRecordedAt===null&&p.baselineType==="historical-as-of-kickoff"&&p.historyCutoff===lineage.historyCutoff));
const combined=buildLiveGameResearch({game,summary,baselineProps:[...reconstructed,baselineProps[0]],now});
assert.equal(combined.eligiblePlayers,12);
assert.equal(combined.reconstructedEligiblePlayers,11);
assert.ok(combined.liveCandidates.filter(p=>p.player===baselineProps[0].player).every(p=>p.baselineType==="recorded-pregame"));
function invalidLineage(overrides){
 const row={...reconstructed[0],...overrides,model:{...reconstructed[0].model,...overrides}};
 return buildLiveGameResearch({game,summary,baselineProps:[row],now}).liveCandidates.length;
}
assert.equal(invalidLineage({historyEventIds:["game-live",...historyEventIds.slice(1)]}),0,"target event must not leak into the history");
assert.equal(invalidLineage({historyEventIds:[historyEventIds[0],...historyEventIds.slice(0,19)]}),0,"duplicate sample IDs not accepted");
assert.equal(invalidLineage({historyCutoff:new Date(Date.parse(commenceTime)+1).toISOString()}),0);
assert.equal(invalidLineage({computedAt:new Date(now+1).toISOString()}),0);
assert.equal(invalidLineage({historyEndAt:commenceTime}),0);
assert.equal(invalidLineage({baselineRecordedAt:baselineRecordedAt}),0,"reconstruction may not claim a pregame timestamp");
const mismatch={...reconstructed[0],model:{...reconstructed[0].model,computedAt:stamp}};
assert.equal(buildLiveGameResearch({game,summary,baselineProps:[mismatch],now}).liveCandidates.length,0,"both lineage copies must agree");
console.log("Live historical-baseline coverage and leakage guard tests passed.");
