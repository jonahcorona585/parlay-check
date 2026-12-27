// Prospective, paper-only parlay outcome scoring and calibration.
// Forecasts are immutable; only confirmed results update their ledger rows.
import { COMBO_MODEL_VERSION, normalizePlayerName } from "../src/parlay-engine.js";
import { LIVE_MODEL_VERSION, parseLiveBoxscore, actualLiveStat } from "../src/live-parlay.js";

const HOUR=3600000,DAY=24*HOUR;
const SPORTS={NFL:"football_nfl",NBA:"basketball_nba"};
const stamp=v=>typeof v==="number"?v:Date.parse(v??"");
const iso=v=>new Date(v).toISOString();
const finite=v=>typeof v==="number"&&Number.isFinite(v);
const probability=v=>finite(v)&&v>0&&v<1;
const round=v=>finite(v)?Number(v.toFixed(6)):null;
const rankOf=slip=>Number(slip.rank??1);
const modeOf=slip=>slip.mode??"pregame";
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const logit=x=>Math.log(x/(1-x));
const logistic=x=>1/(1+Math.exp(-x));

export function resultForStat(actual,line,side){
  if(!finite(actual)||!finite(line)||!["Over","Under"].includes(side))return null;
  if(Math.abs(actual-line)<1e-9)return "push";
  return (side==="Over"?actual>line:actual<line)?"win":"loss";
}
function distinctLegs(legs){
  if(!Array.isArray(legs)||legs.length!==10)return false;
  const ids=new Set(),names=new Set(),athletes=new Set();
  for(const leg of legs){
    const id=String(leg?.id??""),name=normalizePlayerName(leg?.player),athlete=String(leg?.playerId??leg?.model?.playerId??"").replace(/^espn:/i,"");
    if(!id||!name||ids.has(id)||names.has(name)||(athlete&&athletes.has(athlete))||
       !finite(leg.point)||!["Over","Under"].includes(leg.side)||!leg.market)return false;
    ids.add(id);names.add(name);if(athlete)athletes.add(athlete);
  }
  return true;
}
function registered(slip,asOf){
  const start=stamp(slip.commenceTime),created=stamp(slip.createdAt);
  if(!slip.gameId||!SPORTS[slip.sport]||!distinctLegs(slip.legs)||!probability(slip.rawPredictedProbability)||
     !probability(slip.predictedProbability)||!Number.isFinite(start)||!Number.isFinite(created)||created>asOf)return false;
  if(modeOf(slip)==="pregame")return created<start;
  if(modeOf(slip)!=="live")return false;
  const observed=stamp(slip.observedAt);
  return Number.isFinite(observed)&&observed>=start&&created>=observed&&created-observed<=180000&&
    Number.isInteger(slip.period)&&slip.period>=1&&slip.period<=4&&finite(slip.elapsedSeconds)&&slip.elapsedSeconds>0;
}
function verifiedLeg(leg,start,asOf){
  const graded=stamp(leg.gradedAt);
  return ["ESPN completed game log","ESPN verified final box score"].includes(leg.gradeSource)&&
    Number.isFinite(graded)&&graded>=start&&graded<=asOf&&resultForStat(leg.actual,leg.point,leg.side)===leg.result;
}
export function verifiedSettled(slip,asOf=Date.now()){
  if(!registered(slip,asOf)||!["won","lost"].includes(slip.status))return false;
  const start=stamp(slip.commenceTime),settled=stamp(slip.settledAt),created=stamp(slip.createdAt);
  if(!Number.isFinite(settled)||settled<created||settled>asOf)return false;
  if(!slip.legs.every(leg=>verifiedLeg(leg,start,asOf)&&stamp(leg.gradedAt)>=created&&stamp(leg.gradedAt)<=settled&&["win","loss"].includes(leg.result)))return false;
  return slip.status===(slip.legs.every(leg=>leg.result==="win")?"won":"lost");
}

function pregameGrades(history,now){
  const byId=new Map();
  for(const row of history?.predictions??[]){
    const start=stamp(row.commenceTime),recorded=stamp(row.recordedAt),graded=stamp(row.gradedAt);
    if(!row.id||!row.eventId||!row.sportKey||!Number.isFinite(recorded)||!Number.isFinite(start)||recorded>=start||
       !Number.isFinite(graded)||graded<start||graded>now||!["win","loss","push"].includes(row.result)||resultForStat(row.actual,row.line,row.side)!==row.result)continue;
    if(!byId.has(String(row.id)))byId.set(String(row.id),[]);
    byId.get(String(row.id)).push(row);
  }
  for(const rows of byId.values())rows.sort((a,b)=>stamp(b.gradedAt)-stamp(a.gradedAt));
  return byId;
}
function finalBoxFor(input,eventId,now,created,sportKey){
  const fetched=stamp(input?.fetchedAt),payload=input?.payload,competition=payload?.header?.competitions?.[0],status=competition?.status??payload?.header?.status;
  const id=payload?.header?.id??competition?.id;
  if(String(id??"")!==String(eventId)||!Number.isFinite(fetched)||fetched<created||fetched>now||
     status?.type?.state!=="post"||status?.type?.completed!==true||!/FINAL/i.test(String(status?.type?.name??"")))return null;
  return {rows:parseLiveBoxscore(payload,sportKey),fetched};
}
function finishSlip(slip,legs,now,finalConfirmed=false){
  if(legs.every(leg=>["win","loss","push"].includes(leg.result))){
    const status=legs.some(leg=>leg.result==="push")?"void":legs.some(leg=>leg.result==="loss")?"lost":"won";
    return {...slip,legs,status,settledAt:iso(now)};
  }
  // Missing final stats never become zero. A verified final game with an
  // unavailable player/stat is unresolved, not graded as an accurate pick.
  if(finalConfirmed||stamp(slip.commenceTime)<now-14*DAY)return {...slip,legs,status:"unresolved",settledAt:iso(now),reason:"Incomplete verified final player stats"};
  return {...slip,legs};
}
export function settleParlayLedger(previous,history,liveFeed,now){
  const grades=pregameGrades(history,now),boxes=new Map();
  return (previous??[]).map(slip=>{
    if(slip.status!=="pending"||!registered(slip,now)||stamp(slip.commenceTime)>now)return slip;
    const start=stamp(slip.commenceTime),sportKey=SPORTS[slip.sport];
    if(modeOf(slip)==="pregame"){
      const legs=slip.legs.map(leg=>{
        const grade=(grades.get(String(leg.id))??[]).find(row=>String(row.eventId)===String(slip.gameId)&&
          row.sportKey===sportKey&&row.market===leg.market&&row.side===leg.side&&Math.abs(row.line-leg.point)<1e-9&&
          stamp(row.commenceTime)===start);
        if(grade)return {...leg,result:grade.result,actual:grade.actual,gradedAt:grade.gradedAt,gradeSource:"ESPN completed game log"};
        if(verifiedLeg(leg,start,now))return leg;
        return {...leg,result:null,actual:null};
      });
      return finishSlip(slip,legs,now);
    }
    const key=sportKey+":"+slip.gameId,summary=liveFeed?.sports?.[sportKey]?.finalSummaries?.[slip.gameId];
    let box=boxes.get(key);
    if(box===undefined){box=finalBoxFor(summary,slip.gameId,now,stamp(slip.createdAt),sportKey);boxes.set(key,box);}
    if(!box||box.fetched<stamp(slip.createdAt))return finishSlip(slip,slip.legs,now);
    const legs=slip.legs.map(leg=>{
      const playerId=String(leg.playerId??"").replace(/^espn:/i,"");
      const actual=actualLiveStat(box.rows.get(playerId),sportKey,leg.market),result=resultForStat(actual,leg.point,leg.side);
      return result?{...leg,result,actual,gradedAt:iso(box.fetched),gradeSource:"ESPN verified final box score"}:{...leg,result:null,actual:null};
    });
    return finishSlip(slip,legs,now,true);
  });
}
export function registrationKey(slip){
  return [modeOf(slip),slip.comboModelVersion,slip.sport,slip.gameId,slip.category,rankOf(slip)].join(":");
}
function compactForecastLeg(leg){
  return {id:String(leg.id),player:leg.player,playerId:leg.model?.playerId??leg.playerId??null,market:leg.market,
    point:leg.point,side:leg.side,actualAtForecast:finite(leg.actualStat)?leg.actualStat:null,result:null};
}
export function registerLiveForecasts(ledger,liveFeed,now){
  const known=new Set((ledger??[]).map(registrationKey)),added=[];
  for(const [sport,sportKey] of Object.entries(SPORTS)){
    for(const report of liveFeed?.sports?.[sportKey]?.forecasts??[]){
      const created=stamp(report.generatedAt),observed=stamp(report.observedAt),start=stamp(report.commenceTime);
      if(!report.id||!Number.isFinite(created)||created>now||!Number.isFinite(observed)||observed<start||created<observed||created-observed>180000||
         created<now-15*60000||!Number.isFinite(start)||start>=created||report.uncalibrated!==true)continue;
      for(const [category,combos] of [["probability",report.probabilityCombos],["return",report.returnCombos]]){
        for(const [index,combo] of (combos??[]).slice(0,3).entries()){
          const rank=index+1;
          if(!probability(combo.probability)||combo.uncalibrated!==true||!distinctLegs(combo.legs)||
             combo.legs.some(leg=>!leg.model?.playerId||!finite(leg.actualStat)||leg.point<=leg.actualStat))continue;
          const entry={id:["live",LIVE_MODEL_VERSION,sport,report.id,category,rank].join(":"),mode:"live",
            sport,gameId:String(report.id),category,rank,comboModelVersion:LIVE_MODEL_VERSION,createdAt:iso(created),
            commenceTime:iso(start),observedAt:iso(observed),period:report.period,elapsedSeconds:report.elapsedSeconds,
            rawPredictedProbability:combo.probability,predictedProbability:combo.probability,calibrationApplied:false,
            status:"pending",legs:combo.legs.map(compactForecastLeg)};
          const key=registrationKey(entry);
          if(known.has(key)||!registered(entry,now))continue;
          known.add(key);added.push(entry);
        }
      }
    }
  }
  return [...(ledger??[]),...added];
}

function eligibleLearningRows(ledger,sport,asOf){
  const seen=new Set(),rows=[];
  for(const slip of [...(ledger??[])].sort((a,b)=>stamp(a.createdAt)-stamp(b.createdAt))){
    if(modeOf(slip)!=="pregame"||slip.comboModelVersion!==COMBO_MODEL_VERSION||slip.sport!==sport||
       slip.category!=="probability"||rankOf(slip)!==1||seen.has(String(slip.gameId))||!verifiedSettled(slip,asOf))continue;
    seen.add(String(slip.gameId));rows.push(slip);
  }
  return rows;
}
// Fit a bounded log-odds offset to comparable, previously graded independent
// game outcomes. The ridge prior shrinks toward the raw model, especially
// for rare ten-leg hits; insufficient expected wins is not evidence of error.
function fitCorrection(raw,rows){
  if(!probability(raw))return {probability:raw,sampleSize:0,effectiveSample:0,expectedWins:0,eligible:false};
  const target=logit(raw),neighbors=[];
  let weight=0,squared=0,expected=0,wins=0;
  for(const slip of rows){
    const distance=Math.abs(logit(slip.rawPredictedProbability)-target);
    if(distance>1)continue;
    const w=1-distance/1.1,y=Number(slip.status==="won");
    neighbors.push({p:slip.rawPredictedProbability,w,y});
    weight+=w;squared+=w*w;expected+=w*slip.rawPredictedProbability;wins+=w*y;
  }
  const effective=weight&&squared?weight*weight/squared:0;
  if(neighbors.length<20||effective<15||expected<2)
    return {probability:raw,sampleSize:neighbors.length,effectiveSample:effective,expectedWins:expected,observedWeightedWins:wins,eligible:false};
  let offset=0;
  for(let i=0;i<12;i++){
    let score=-4*offset,information=4;
    for(const row of neighbors){
      const adjusted=logistic(logit(row.p)+offset);
      score+=row.w*(row.y-adjusted);information+=row.w*adjusted*(1-adjusted);
    }
    const next=clamp(offset+score/information,-Math.log(2),Math.log(2));
    if(Math.abs(next-offset)<1e-8){offset=next;break;}offset=next;
  }
  return {probability:logistic(target+offset),sampleSize:neighbors.length,effectiveSample:effective,expectedWins:expected,
    observedWeightedWins:wins,offset,eligible:true};
}
export function buildProspectiveCalibration(ledger,sport,asOf=Date.now()){
  const rows=eligibleLearningRows(ledger,sport,asOf);
  let rawLoss=0,learnedLoss=0,n=0,expectedWins=0,actualWins=0;
  for(const heldout of rows){
    // Only grades available before this *forecast was made* are allowed,
    // not merely games whose kickoff occurred earlier.
    const prior=rows.filter(row=>stamp(row.settledAt)<stamp(heldout.createdAt));
    const fit=fitCorrection(heldout.rawPredictedProbability,prior);
    if(!fit.eligible)continue;
    const y=Number(heldout.status==="won"),raw=heldout.rawPredictedProbability;
    rawLoss+=(raw-y)**2;learnedLoss+=(fit.probability-y)**2;
    expectedWins+=raw;actualWins+=y;n++;
  }
  const rawBrier=n?rawLoss/n:null,adjustedBrier=n?learnedLoss/n:null;
  const passed=n>=20&&expectedWins>=2&&rawBrier-adjustedBrier>Math.max(1e-6,rawBrier*.01);
  const diagnostics={independentGames:rows.length,holdoutSampleSize:n,holdoutExpectedWins:round(expectedWins),holdoutActualWins:actualWins,
    holdoutRawBrier:round(rawBrier),holdoutAdjustedBrier:round(adjustedBrier),enabled:passed,
    reason:passed?"Chronological holdout Brier improved":"Collecting evidence; raw estimate retained until held-out improvement is demonstrated"};
  return {diagnostics,apply(raw){
    const fit=fitCorrection(raw,rows),applied=passed&&fit.eligible;
    return {probability:applied?fit.probability:raw,applied,sampleSize:fit.sampleSize,effectiveSample:round(fit.effectiveSample),
      expectedWins:round(fit.expectedWins),reason:applied?"Held-out validated log-odds adjustment":diagnostics.reason};
  }};
}
function score(rows,asOf){
  const settled=rows.filter(row=>verifiedSettled(row,asOf));
  let raw=0,adjusted=0,wins=0,legWins=0,legTotal=0,expectedWins=0;
  for(const row of settled){
    const y=Number(row.status==="won");wins+=y;expectedWins+=row.predictedProbability;
    raw+=(row.rawPredictedProbability-y)**2;adjusted+=(row.predictedProbability-y)**2;
    legWins+=row.legs.filter(leg=>leg.result==="win").length;legTotal+=row.legs.length;
  }
  const sampleSize=settled.length;
  return {sampleSize,wins,losses:sampleSize-wins,pending:rows.filter(s=>s.status==="pending").length,
    void:rows.filter(s=>s.status==="void").length,unresolved:rows.filter(s=>s.status==="unresolved").length,
    unverified:rows.filter(s=>["won","lost"].includes(s.status)&&!verifiedSettled(s,asOf)).length,
    winRate:sampleSize?round(wins/sampleSize):null,expectedWins:round(expectedWins),legWins,legSampleSize:legTotal,
    legWinRate:legTotal?round(legWins/legTotal):null,settledGames:new Set(settled.map(s=>String(s.gameId))).size,
    rawBrier:sampleSize?round(raw/sampleSize):null,forecastBrier:sampleSize?round(adjusted/sampleSize):null};
}
export function parlayLearningMetrics(ledger,sport,now,calibration){
  const categories={};
  for(const mode of ["pregame","live"]){
    const version=mode==="pregame"?COMBO_MODEL_VERSION:LIVE_MODEL_VERSION;
    const rows=(ledger??[]).filter(s=>s.sport===sport&&modeOf(s)===mode&&s.comboModelVersion===version&&registered(s,now));
    const byCategory={};
    for(const category of ["probability","return"]){
      const all=rows.filter(s=>s.category===category);
      byCategory[category]={...score(all.filter(s=>rankOf(s)===1),now),allRanks:score(all,now)};
    }
    categories[mode]=byCategory;
  }
  // Keep the existing rank-one pregame fields backwards compatible.
  return {...categories.pregame,pregame:categories.pregame,live:categories.live,
    calibration:calibration.diagnostics,liveCalibration:{enabled:false,reason:"Live conditional estimates are uncalibrated; independently graded observations are being collected"}};
}
