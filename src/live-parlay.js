// Pure live-research helpers. ESPN public scoreboard and summary box scores
// are inputs supplied by the caller. This module never performs networking,
// obtains sportsbook quotes, or places wagers.
import { buildParlayVariants, americanOddsFromProbability } from "./parlay-engine.js";

export const LIVE_MODEL_VERSION="live-conditional-v1";
export const LIVE_MAX_AGE_MS=180000;
const LINE_ORIGIN="Model-estimated live research lines and pregame references; verify the actual current market line";
const LIVE_LINE_ORIGIN="Model-estimated live research line; actual sportsbook availability not verified";
const BASELINE_LINE_ORIGIN="Pregame model-estimated reference line; verify the current app line";
const RECONSTRUCTED="historical-as-of-kickoff";
const RECONSTRUCTED_LINE_ORIGIN="Historical-as-of-kickoff reconstructed reference; not a saved pregame or sportsbook line";
const METHOD="Uncalibrated live conditional estimate; actual box score plus remaining-time pregame baseline";
const COMBO_METHOD="Uncalibrated live conditional estimate; independent leg outcomes assumed";
const config={basketball_nba:{periodSeconds:720},football_nfl:{periodSeconds:900}};
const normalize=value=>String(value??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const labelKey=value=>String(value??"").includes("%")?normalize(value)+"pct":normalize(value);
const number=value=>{
  if(typeof value==="number")return Number.isFinite(value)?value:null;
  if(typeof value!=="string"||!value.trim()||!/^[-+]?\d+(?:\.\d+)?$/.test(value.trim()))return null;
  const n=Number(value);return Number.isFinite(n)?n:null;
};
const ms=value=>typeof value==="number"?value:Date.parse(value??"");
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const iso=value=>new Date(value).toISOString();
function observation(input,now,requireStamp=false){
  const payload=input?.payload??input;
  const stamped=input?.fetchedAt??input?.observedAt??payload?.fetchedAt??payload?.observedAt;
  const observed=stamped==null?(requireStamp?NaN:now):ms(stamped);
  return {payload,observed,fresh:Number.isFinite(observed)&&observed<=now&&now-observed<=LIVE_MAX_AGE_MS};
}
function clockSeconds(status){
  const display=status?.displayClock;
  if(typeof display==="string"){
    const match=display.trim().match(/^(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
    if(match&&Number(match[2])<60)return Number(match[1])*60+Number(match[2]);
    if(/^\d+(?:\.\d+)?$/.test(display.trim()))return Number(display);
  }
  return number(status?.clock);
}
export function parseLiveClock(status,sportKey){
  const live=status?.type??{},state=String(live.state??"").toLowerCase(),name=String(live.name??status?.name??"");
  if(state!=="in"||live.completed===true||/FINAL|COMPLETE|CANCEL|POSTPON|SUSPEND|DELAY/i.test(name))return null;
  const rules=config[sportKey],period=number(status?.period),seconds=clockSeconds(status);
  if(!rules||!Number.isInteger(period)||period<1||period>4||seconds===null||seconds<0||seconds>rules.periodSeconds)return null;
  // Overtime and other variable-duration periods are deliberately unsupported.
  const regulationSeconds=rules.periodSeconds*4;
  const elapsedSeconds=(period-1)*rules.periodSeconds+rules.periodSeconds-seconds;
  const secondsRemaining=regulationSeconds-elapsedSeconds;
  if(secondsRemaining<=0)return null;
  return {period,clock:status.displayClock??String(seconds),elapsedSeconds,secondsRemaining,regulationSeconds,status:name||"STATUS_IN_PROGRESS"};
}
function teamsOf(competition){
  const competitors=competition?.competitors??[];
  const home=competitors.find(row=>row.homeAway==="home"),away=competitors.find(row=>row.homeAway==="away");
  const homeTeam=home?.team?.displayName??home?.team?.name,awayTeam=away?.team?.displayName??away?.team?.name;
  return homeTeam&&awayTeam?{homeTeam,awayTeam,homeScore:number(home.score),awayScore:number(away.score)}:null;
}
export function parseLiveScoreboard(payload,sportKey,now=Date.now()){
  const at=ms(now),source=observation(payload,at);
  if(!source.fresh||!config[sportKey]||!Array.isArray(source.payload?.events))return [];
  const games=[],ids=new Set();
  for(const event of source.payload.events){
    const competition=event.competitions?.[0],id=event.id??competition?.id;
    const commence=ms(event.date??competition?.date);
    const teams=teamsOf(competition),clock=parseLiveClock(event.status??competition?.status,sportKey);
    if(id==null||ids.has(String(id))||!teams||!clock||!Number.isFinite(commence)||commence>at)continue;
    ids.add(String(id));
    games.push({id:String(id),eventId:String(id),sportKey,...teams,commenceTime:iso(commence),...clock,observedAt:iso(source.observed)});
  }
  return games;
}

// Box-score labels are source-specific: a stat named YDS or TD is only
// meaningful within its exact NFL category. Missing values remain null.
const athleteKey=value=>value==null?"":String(value).replace(/^espn:/i,"").trim();
function countOrCompound(value){
  const direct=number(value);
  if(direct!==null)return Number.isInteger(direct)&&direct>=0?direct:null;
  if(typeof value!=="string")return null;
  const match=value.trim().match(/^(\d+)\s*[-/]\s*(\d+)$/);
  return match&&Number(match[1])<=Number(match[2])?Number(match[1]):null;
}
function statFrom(group,keys,compound=false){
  if(!group)return null;
  for(const key of keys){
    if(!Object.prototype.hasOwnProperty.call(group,key))continue;
    const n=compound?countOrCompound(group[key]):number(group[key]);
    if(n!==null)return n;
  }
  return null;
}
function sumKnown(...values){return values.every(v=>v!==null)?values.reduce((a,b)=>a+b,0):null;}
function categoryKey(value){
  const key=normalize(value);
  return ({passing:"passing",rushing:"rushing",receiving:"receiving",interceptions:"defensiveinterceptions",defensiveinterceptions:"defensiveinterceptions",defensive:"defensive",defense:"defensive"})[key]??key;
}
export function parseLiveBoxscore(summary,sportKey){
  const rows=new Map();
  if(!config[sportKey])return rows;
  const payload=summary?.payload??summary;
  const teams=payload?.boxscore?.players;
  if(!Array.isArray(teams))return rows;
  for(const team of teams){
    for(const section of Array.isArray(team.statistics)?team.statistics:[]){
      // Some responses include both keys and presentation labels. Keep both
      // without allowing a percentage label to overwrite a count label.
      const keys=Array.isArray(section.keys)?section.keys:[];
      const labels=Array.isArray(section.labels)?section.labels:[];
      const names=Array.isArray(section.names)?section.names:[];
      if(!keys.length&&!labels.length&&!names.length)continue;
      const group=sportKey==="basketball_nba"?"basketball":categoryKey(section.name??section.displayName??section.type);
      if(!group)continue;
      for(const athlete of Array.isArray(section.athletes)?section.athletes:[]){
        const id=athleteKey(athlete.athlete?.id);
        if(!id||athlete.didNotPlay===true||athlete.active===false||!Array.isArray(athlete.stats))continue;
        const values={};
        athlete.stats.forEach((value,index)=>{
          for(const label of [labels[index],keys[index],names[index]]){
            if(label!=null)values[labelKey(label)]=value;
          }
        });
        if(!Object.keys(values).length)continue;
        if(!rows.has(id))rows.set(id,{id,name:athlete.athlete?.displayName??athlete.athlete?.fullName??"",team:team.team?.displayName??"",categories:{}});
        const item=rows.get(id);
        item.categories[group]={...(item.categories[group]??{}),...values};
      }
    }
  }
  return rows;
}
const aliases={
  player_pts_rebs_asts:"player_pra",player_rushing_yards:"player_rush_yds",
  player_receiving_yards:"player_rec_yds",player_longest_reception:"player_longest_rec",
  player_passing_yards:"player_pass_yds",player_passing_touchdowns:"player_pass_tds",
  player_passing_completions:"player_pass_completions",player_interceptions_thrown:"player_interceptions",
};
export function actualLiveStat(player,sportKey,marketRaw){
  if(!player)return null;
  const market=aliases[marketRaw]??marketRaw,c=player.categories??{};
  if(sportKey==="basketball_nba"){
    const group=c.basketball;
    if(!group)return null;
    // A zero-minute player has not yet appeared. A missing minute field does
    // not manufacture minutes; explicit observed stat fields may still exist.
    const min=group.min??group.minutes;
    if(min!=null&&(number(min)===0||/^0:00(?:\.0)?$/.test(String(min))))return null;
    const pts=statFrom(group,["pts","points"]),reb=statFrom(group,["reb","rebounds","totalrebounds"]),ast=statFrom(group,["ast","assists"]);
    const blk=statFrom(group,["blk","blocks"]),stl=statFrom(group,["stl","steals"]);
    if(market==="player_points")return pts;
    if(market==="player_rebounds")return reb;
    if(market==="player_assists")return ast;
    if(market==="player_pra")return sumKnown(pts,reb,ast);
    if(market==="player_blocks")return blk;
    if(market==="player_steals")return stl;
    if(market==="player_blocks_steals")return sumKnown(blk,stl);
    if(market==="player_turnovers")return statFrom(group,["to","tov","turnovers"]);
    if(market==="player_threes")return statFrom(group,["3pt","3pm","fg3m","3ptm","threepointfieldgoalsmade","threepointfieldgoals","threepointfieldgoalsmadethreepointfieldgoalsattempted"],true);
    return null;
  }
  if(sportKey!=="football_nfl")return null;
  const passing=c.passing,rushing=c.rushing,receiving=c.receiving;
  if(market==="player_pass_yds")return statFrom(passing,["yds","passyds","passingyards"]);
  if(market==="player_pass_tds")return statFrom(passing,["td","tds","passtd","passingtouchdowns"]);
  if(market==="player_pass_completions")return statFrom(passing,["catt","completionspassingattempts","comp","cmp","completions","passingcompletions"],true);
  if(market==="player_interceptions")return statFrom(passing,["int","ints","interceptions"]);
  if(market==="player_rush_yds")return statFrom(rushing,["yds","rushyds","rushingyards"]);
  if(market==="player_rush_attempts")return statFrom(rushing,["car","att","rushingattempts","carries"]);
  if(market==="player_rec_yds")return statFrom(receiving,["yds","recyds","receivingyards"]);
  if(market==="player_receptions")return statFrom(receiving,["rec","receptions"]);
  if(market==="player_longest_rec")return statFrom(receiving,["long","lng","longest","longreception","longestreception"]);
  if(market==="player_anytime_td"){
    // Require both explicitly known counts for a combined touchdown stat.
    // An absent category is not a reported zero.
    return sumKnown(statFrom(rushing,["td","tds","rushingtouchdowns"]),statFrom(receiving,["td","tds","receivingtouchdowns"]));
  }
  return null;
}
function direction(value){
  const side=String(value??"").toLowerCase().trim();
  return ["over","more","higher"].includes(side)?"Over":["under","less","lower"].includes(side)?"Under":null;
}
function conditionalEstimate({actual,baseline,baselineSd,effective,elapsedSeconds,secondsRemaining,regulationSeconds,point,side}){
  const elapsedFraction=elapsedSeconds/regulationSeconds,remainingFraction=secondsRemaining/regulationSeconds;
  const expectedSoFar=baseline*elapsedFraction,prior=Math.max(.75,baseline*.2);
  const observedPace=(actual+prior)/(expectedSoFar+prior);
  const paceWeight=Math.min(.35,elapsedFraction*.5);
  const paceAdjustment=1+paceWeight*(clamp(observedPace,.5,1.5)-1);
  const remainingProjection=Math.max(0,baseline*remainingFraction*paceAdjustment);
  const projectedStat=actual+remainingProjection;
  if(!Number.isFinite(projectedStat)||projectedStat<=0)return null;
  const uncertainty=Math.max(.75,baselineSd*Math.sqrt(remainingFraction)*1.25,remainingProjection*.12,Math.sqrt(remainingProjection)*.65);
  const gap=side==="Over"?projectedStat-point:point-projectedStat;
  const raw=1/(1+Math.exp(-1.5*gap/uncertainty));
  // No live-labeled historical calibration set is available. Shrink the
  // unvalidated conditional distribution and cap optimistic confidence.
  const reliability=clamp(effective/(effective+12),0,.82);
  const probability=clamp(.5+reliability*(raw-.5),.08,.78);
  return {projectedStat,remainingProjection,uncertainty,probability,paceAdjustment};
}
// A reconstructed baseline is computed after kickoff from older completed
// historical games. It is never accepted under the pregame timestamp path.
export function validateLiveBaseline(row,eventId,commence,observed,now){
  const model=row?.model??{};
  const isReconstructed=row?.baselineType===RECONSTRUCTED||model.baselineType===RECONSTRUCTED;
  if(!isReconstructed){
    const recorded=ms(row?.baselineRecordedAt);
    if(!Number.isFinite(recorded)||recorded>=commence||recorded>now)return null;
    return {baselineType:"recorded-pregame",baselineRecordedAt:iso(recorded)};
  }
  if(row.baselineType!==RECONSTRUCTED||model.baselineType!==RECONSTRUCTED||row.baselineRecordedAt!=null)return null;
  const cutoff=ms(row.historyCutoff),computed=ms(row.computedAt),end=ms(row.historyEndAt);
  if(!Number.isFinite(cutoff)||cutoff!==commence||ms(model.historyCutoff)!==cutoff||
     !Number.isFinite(computed)||computed<cutoff||computed>observed||computed>now||ms(model.computedAt)!==computed||
     !Number.isFinite(end)||end>=cutoff||ms(model.historyEndAt)!==end)return null;
  const ids=row.historyEventIds,modelIds=model.historyEventIds,sampleSize=number(model.sampleSize);
  if(!Array.isArray(ids)||!Array.isArray(modelIds)||ids.length!==modelIds.length||
     !Number.isInteger(sampleSize)||sampleSize<8||ids.length!==sampleSize)return null;
  const normalized=ids.map(value=>String(value??""));
  if(normalized.some((value,index)=>!value||value===eventId||value!==String(modelIds[index]??""))||
     new Set(normalized).size!==normalized.length)return null;
  return {baselineType:RECONSTRUCTED,baselineRecordedAt:null,historyCutoff:iso(cutoff),computedAt:iso(computed),historyEndAt:iso(end)};
}
function noResearch(game,sportKey,reason,extras={}){
  return {...game,sportKey,eligible:false,reason,eligiblePlayers:0,availableCount:0,
    liveCandidates:[],probabilityCombos:[],returnCombos:[],probabilityMethod:COMBO_METHOD,lineOrigin:LINE_ORIGIN,...extras};
}
export function buildLiveGameResearch({game,summary,baselineProps=[],sportKey=game?.sportKey,now=Date.now()}={}){
  const at=ms(now),id=String(game?.id??game?.eventId??"");
  const commence=ms(game?.commenceTime),gameObserved=ms(game?.observedAt);
  if(!id||!config[sportKey]||!Number.isFinite(commence)||commence>at)return noResearch(game,sportKey,"Game is not a verified live NBA/NFL event");
  if(!Number.isFinite(gameObserved)||gameObserved>at||at-gameObserved>LIVE_MAX_AGE_MS)return noResearch(game,sportKey,"Scoreboard observation is stale or unavailable");
  if(/FINAL|COMPLETE|CANCEL|POSTPON|SUSPEND|DELAY/i.test(String(game.status??"")))return noResearch(game,sportKey,"Game is no longer eligible for live research");
  const input=observation(summary,at,true);
  if(!input.fresh)return noResearch(game,sportKey,"Live box-score observation is stale or unavailable");
  const header=input.payload?.header,competition=header?.competitions?.[0];
  const summaryId=header?.id??competition?.id;
  if(summaryId==null||String(summaryId)!==id)return noResearch(game,sportKey,"Box score does not match the live game");
  const clock=parseLiveClock(competition?.status??header?.status,sportKey);
  if(!clock)return noResearch(game,sportKey,"Game has finished or its period/clock is unsupported");
  if(clock.elapsedSeconds<60)return noResearch({...game,...clock},sportKey,"Wait for at least one minute of observed regulation play");
  // The summary's own clock is tied to its box-score response. Reject a
  // clearly older summary clock instead of interpreting lagged stats as live.
  if(Number.isFinite(game.elapsedSeconds)&&clock.elapsedSeconds<game.elapsedSeconds-90)return noResearch(game,sportKey,"Scoreboard and box-score clocks disagree");
  const players=parseLiveBoxscore(input.payload,sportKey);
  if(!players.size)return noResearch({...game,...clock},sportKey,"No valid player box-score rows are reported yet");
  const props=[],seen=new Set();
  const baselineRows=Array.isArray(baselineProps)?baselineProps:[];
  const verified=baselineRows.flatMap(row=>{
    if(!row?.id||!row?.player||String(row.eventId??"")!==id||(row.sportKey&&row.sportKey!==sportKey))return [];
    const provenance=validateLiveBaseline(row,id,commence,input.observed,at);
    return provenance?[{row,provenance}]:[];
  });
  const marketIdentity=row=>[athleteKey(row.model?.playerId??row.playerId??row.espnAthleteId),aliases[row.market]??row.market].join("|");
  const recordedMarkets=new Set(verified.filter(({row,provenance})=>{
    const model=row.model??{},sample=number(model.sampleSize),effective=number(model.effectiveSampleSize)??Math.min(sample??0,30);
    return provenance.baselineType!=="historical-as-of-kickoff"&&sample>=8&&effective>=6&&
      number(model.projectedStat)>0&&number(model.standardDeviation)>0&&number(row.point)!==null&&direction(model.side??row.side);
  }).map(({row})=>marketIdentity(row)));
  for(const {row,provenance} of verified){
    const model=row.model??{};
    if(provenance.baselineType===RECONSTRUCTED&&recordedMarkets.has(marketIdentity(row)))continue;
    const playerId=athleteKey(model.playerId??row.playerId??row.espnAthleteId),player=players.get(playerId);
    if(!player)continue;
    const actual=actualLiveStat(player,sportKey,row.market),baseline=number(model.projectedStat),baselineSd=number(model.standardDeviation);
    const sampleSize=number(model.sampleSize),effective=number(model.effectiveSampleSize)??Math.min(sampleSize??0,30);
    const baselinePoint=number(row.point),baselineSide=direction(model.side??row.side),market=aliases[row.market]??row.market;
    // Longest reception is a maximum, not an additive count/yard total.
    // Its remaining-time distribution requires a different model.
    if(market==="player_longest_rec")continue;
    if(actual===null||baseline===null||baseline<=0||baselineSd===null||baselineSd<=0||sampleSize===null||sampleSize<8||effective<6||baselinePoint===null||!baselineSide)continue;
    const profile=conditionalEstimate({actual,baseline,baselineSd,effective,...clock,point:baselinePoint,side:baselineSide});
    if(!profile)continue;
    const references=[];
    if(market!=="player_anytime_td"){
      // New hypothetical half-point research thresholds are derived from
      // the live conditional location and uncertainty, not market quotes.
      references.push(
        {point:Math.floor(profile.projectedStat-.80*profile.uncertainty)+.5,side:"Over",lineOrigin:LIVE_LINE_ORIGIN},
        {point:Math.ceil(profile.projectedStat+.80*profile.uncertainty)-.5,side:"Under",lineOrigin:LIVE_LINE_ORIGIN}
      );
    }
    references.push({point:baselinePoint,side:baselineSide,lineOrigin:provenance.baselineType===RECONSTRUCTED?RECONSTRUCTED_LINE_ORIGIN:BASELINE_LINE_ORIGIN});
    for(const {point,side,lineOrigin} of references){
      // Do not include a reference line already reached in the current box
      // score. This avoids settled outcomes or impossible unders even for
      // markets where the actual stat can occasionally be corrected.
      if(point<.5||actual>=point)continue;
      const estimate=conditionalEstimate({actual,baseline,baselineSd,effective,...clock,point,side});
      if(!estimate||estimate.probability<.55)continue;
      const probability=Number(estimate.probability.toFixed(4)),price=americanOddsFromProbability(probability);
      const projectedStat=Number(estimate.projectedStat.toFixed(2));
      if(projectedStat<=0)continue;
      const candidateId=[sportKey,id,playerId,market,side,point,"live"].join(":");
      if(seen.has(candidateId))continue;
      seen.add(candidateId);
      props.push({
        id:candidateId,baselinePropId:String(row.id),baselinePoint,baselineSide,eventId:id,sportKey,
        player:row.player,team:row.team??player.team,market,side,point,price,probability,
        bookmaker:"Model fair odds (uncalibrated live)",commenceTime:iso(commence),awayTeam:game.awayTeam,homeTeam:game.homeTeam,
        actualStat:actual,projectedStat,remainingProjection:Number(estimate.remainingProjection.toFixed(2)),
        ...provenance,observedAt:iso(input.observed),estimatedLine:true,lineOrigin,predictionMode:"live-uncalibrated",
        model:{side,probability,price,projectedStat,actualStat:actual,remainingProjection:Number(estimate.remainingProjection.toFixed(2)),
          baselineProjection:baseline,standardDeviation:Number(estimate.uncertainty.toFixed(2)),sampleSize,
          effectiveSampleSize:effective,playerId:"espn:"+playerId,modelVersion:LIVE_MODEL_VERSION,
          uncalibrated:true,method:provenance.baselineType===RECONSTRUCTED?METHOD+" reconstructed from completed games before kickoff":METHOD,estimatedLine:true,...provenance}
      });
    }
  }

  // Existing engine enforces future-only pregame rows. Its bounded candidate
  // search can be reused safely by evaluating eligibility relative to the
  // actual game's pre-start instant *after* verifying live status above.
  // Crucially, the real commenceTime is retained, never replaced with a fake
  // future start; all candidate estimates remain explicitly live-uncalibrated.
  const variants=buildParlayVariants(props,commence-1);
  const labelCombo=combo=>({...combo,predictionMode:"live-uncalibrated",uncalibrated:true,
    predictionMethod:COMBO_METHOD,lineOrigin:LINE_ORIGIN});
  return {...game,...clock,sportKey,eligible:props.length>0,
    reason:props.length?(variants.eligiblePlayers<10?"Fewer than ten distinct reliable live reference-line candidates":""):baselineRows.length?"No reliable matching live reference-line candidates":"No verified pregame or historical-as-of-kickoff baseline available",
    observationAgeMs:Math.max(at-input.observed,at-gameObserved),observedAt:iso(input.observed),
    availableCount:props.length,eligiblePlayers:variants.eligiblePlayers,reconstructedEligiblePlayers:new Set(props.filter(row=>row.baselineType===RECONSTRUCTED).map(row=>row.model.playerId)).size,liveCandidates:props.sort((a,b)=>b.probability-a.probability),
    probabilityCombos:variants.probabilityCombos.map(labelCombo),returnCombos:variants.returnCombos.map(labelCombo),
    probabilityMethod:COMBO_METHOD,lineOrigin:LINE_ORIGIN};
}
