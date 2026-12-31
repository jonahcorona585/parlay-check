export const SPORT_CONFIG = {
  NFL: { key: "football_nfl", label: "NFL" },
  NBA: { key: "basketball_nba", label: "NBA" }
};

export function normalizePlayerName(value = "") {
  return String(value).normalize("NFKD").toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\.?$/i, "")
    .replace(/[^a-z0-9]/g, "");
}

// Hide explicit projections that round to zero in the one-decimal UI.
export function isZeroProjectedStat(value) {
  if(value==null||value===""||!Number.isFinite(Number(value)))return false;
  return Number(Number(value).toFixed(1))===0;
}

const normalizeTeam = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
function freshSourceTime(value,now,maxAge) {
  const time=Date.parse(value??"");
  return Number.isFinite(time)&&time<=now+60000&&now-time<=maxAge;
}
function validProp(prop, now) {
  const start = Date.parse(prop?.commenceTime ?? "");
  const probability = Number(prop?.model?.probability ?? prop?.probability);
  const point=prop?.point, price=prop?.model?.price??prop?.price;
  if (!Number.isFinite(start)||start<=now||start>now+7*86400000||
      !Number.isFinite(probability)||probability<.5||probability>.95||
      point==null||point===""||!Number.isFinite(Number(point))||
      price==null||price===""||!Number.isFinite(Number(price))||Number(price)===0||
      isZeroProjectedStat(prop?.model?.projectedStat)||!prop?.player||!prop?.id) return false;
  // Version 4 forecasts must carry the source evidence used to construct them.
  // A new snapshot timestamp alone cannot make stale inputs trustworthy.
  if (prop?.model?.modelVersion==="walk-forward-v4") {
    const m=prop.model;
    if (!prop.eventId||!prop.team||!prop.opponentTeam||!m.playerId||
        !["Over","Under"].includes(prop.side)||m.side!==prop.side||
        !Number.isFinite(m.projectedStat)||!Number.isFinite(m.sampleSize)||m.sampleSize<6||
        !freshSourceTime(m.scheduleFetchedAt,now,2*3600000)||
        !freshSourceTime(m.rosterFetchedAt,now,2*3600000)||
        !freshSourceTime(m.injuryFetchedAt,now,2*3600000)||
        !freshSourceTime(m.gameLogFetchedAt,now,24*3600000)) return false;
  }
  return true;
}
function matchesEvent(prop,event) {
  const start=Date.parse(event?.commence_time??event?.commenceTime??"");
  if (!Number.isFinite(start)||Date.parse(prop.commenceTime)!==start) return false;
  const home=normalizeTeam(event.home_team??event.homeTeam),away=normalizeTeam(event.away_team??event.awayTeam);
  if (!home||!away) return !prop.model?.modelVersion?.includes("v4");
  if (prop.homeTeam&&normalizeTeam(prop.homeTeam)!==home) return false;
  if (prop.awayTeam&&normalizeTeam(prop.awayTeam)!==away) return false;
  const team=normalizeTeam(prop.team),opponent=normalizeTeam(prop.opponentTeam);
  if (team&&team!==home&&team!==away) return false;
  if (opponent&&opponent!==home&&opponent!==away) return false;
  if (team&&opponent&&team===opponent) return false;
  return true;
}

// Same-game dependence is estimated only from matched, completed historical
// games, not guessed from team labels. Shrink noisy samples toward independence.
const legProbability = leg => Number(leg?.model?.probability ?? leg?.probability);
const clamp=(p,l,h)=>Math.max(l,Math.min(h,p));
const outcomeCache=new WeakMap();
const pairCache=new WeakMap();
function outcomes(leg){
  if(!outcomeCache.has(leg)){
    const pairs=(leg.model?.dependencyOutcomes??[]).filter(row=>Array.isArray(row)&&row.length===2&&(row[1]===0||row[1]===1));
    outcomeCache.set(leg,new Map(pairs.map(([id,hit],index)=>[String(id),{hit,index}])));
  }
  return outcomeCache.get(leg);
}
export function pairDependence(a,b){
  if(!pairCache.has(a))pairCache.set(a,new WeakMap());
  if(!pairCache.has(b))pairCache.set(b,new WeakMap());
  const cached=pairCache.get(a).get(b);
  if(cached)return cached;
  const first=outcomes(a),second=outcomes(b),pairs=[];
  for(const [id,x] of first)if(second.has(id)){
    const y=second.get(id);
    pairs.push([x.hit,y.hit,.98**Math.max(x.index,y.index)]);
  }
  const n=pairs.length;
  const finish=value=>{pairCache.get(a).set(b,value);pairCache.get(b).set(a,value);return value;};
  if(n<12)return finish({correlation:0,n,effectiveSampleSize:0,usable:false});
  const total=pairs.reduce((s,p)=>s+p[2],0),sumSquares=pairs.reduce((s,p)=>s+p[2]*p[2],0);
  const effective=total*total/sumSquares;
  const mx=pairs.reduce((s,p)=>s+p[0]*p[2],0)/total,my=pairs.reduce((s,p)=>s+p[1]*p[2],0)/total;
  let cov=0,vx=0,vy=0;
  for(const [x,y,w] of pairs){cov+=w*(x-mx)*(y-my);vx+=w*(x-mx)**2;vy+=w*(y-my)**2;}
  if(vx<=1e-12||vy<=1e-12||effective<10)return finish({correlation:0,n,effectiveSampleSize:effective,usable:false});
  // Retain a conservative latent-correlation proxy; matched recent games
  // count more and effective sample size governs shrinkage.
  const correlation=clamp(cov/Math.sqrt(vx*vy)*effective/(effective+30),-.35,.35);
  return finish({correlation,n,effectiveSampleSize:effective,usable:true});
}
function dependenceMatrix(legs){
  const n=legs.length,m=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>Number(i===j)));
  let pairs=0;
  for(let i=0;i<n;i++)for(let j=0;j<i;j++){
    const evidence=pairDependence(legs[i],legs[j]);
    if(evidence.usable)pairs++;
    m[i][j]=m[j][i]=evidence.correlation;
  }
  // Strict diagonal dominance makes the correlation matrix positive definite.
  const maxSum=Math.max(0,...m.map((row,i)=>row.reduce((s,x,j)=>s+(i===j?0:Math.abs(x)),0)));
  const shrink=maxSum>.85?.85/maxSum:1;
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j)m[i][j]*=shrink;
  const L=Array.from({length:n},()=>Array(n).fill(0));
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let sum=m[i][j];
    for(let k=0;k<j;k++)sum-=L[i][k]*L[j][k];
    L[i][j]=i===j?Math.sqrt(Math.max(sum,1e-10)):sum/L[j][j];
  }
  return {L,pairs};
}
function normalCDF(x){
  const z=Math.abs(x),t=1/(1+.2316419*z);
  const tail=.3989422804014327*Math.exp(-z*z/2)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  return clamp(x>=0?1-tail:tail,0,1);
}
function normalQuantile(p){
  let lo=-9,hi=9; p=clamp(p,1e-16,1-1e-16);
  for(let i=0;i<25;i++){const mid=(lo+hi)/2;if(normalCDF(mid)<p)lo=mid;else hi=mid;}
  return (lo+hi)/2;
}
export const COMBO_MODEL_VERSION="dependency-v3";
export function calibrateComboFromHistory(probability,sport,slips,asOf=Date.now()){
  const p=Number(probability);
  if(!Number.isFinite(p)||p<=0||p>=1)return p;
  const logit=x=>Math.log(x/(1-x));
  const seen=new Set(); let residual=0,weight=0,n=0;
  for(const slip of slips??[]){
    const raw=slip.rawPredictedProbability;
    const start=Date.parse(slip.commenceTime),created=Date.parse(slip.createdAt),settled=Date.parse(slip.settledAt);
    if(slip.comboModelVersion!==COMBO_MODEL_VERSION||slip.sport!==sport||!["won","lost"].includes(slip.status)||
      !Number.isFinite(start)||!Number.isFinite(created)||created>=start||!Number.isFinite(settled)||settled<start||settled>asOf||
      !(typeof raw==="number"&&raw>0&&raw<1)||!slip.gameId||seen.has(slip.gameId)||
      slip.legs?.length!==10||slip.legs.some(leg=>!["win","loss"].includes(leg.result)))continue;
    const distance=Math.abs(logit(raw)-logit(p));
    if(distance>1)continue;
    seen.add(slip.gameId);n++;
    const w=1-distance/1.1;
    residual+=w*((slip.status==="won"?1:0)-raw);weight+=w;
  }
  if(n<20)return p;
  const adjustment=clamp(residual/(weight+50),-.5*p,.5*p);
  return clamp(p+adjustment,0,1);
}
const jointCache=new WeakMap();
export function estimateJointProbability(legs, trials=512){
  if(!legs.length)return {probability:1,dependencyPairs:0,method:"independence baseline"};
  if(trials===512&&jointCache.has(legs))return jointCache.get(legs);
  // Stable order removes Monte Carlo rank changes caused solely by leg display order.
  const ordered=[...legs].sort((a,b)=>legProbability(a)-legProbability(b)||String(a.id).localeCompare(String(b.id)));
  const probs=ordered.map(legProbability);
  if(probs.some(p=>!Number.isFinite(p)||p<0||p>1))return {probability:null,dependencyPairs:0,method:"invalid inputs"};
  const {L,pairs}=dependenceMatrix(ordered);
  let result;
  if(!pairs||probs.some(p=>p===0||p===1)){
    result={probability:probs.reduce((a,b)=>a*b,1),dependencyPairs:0,method:"independence baseline"};
  }else{
    // Sequential conditional importance sampling (GHK) estimates even rare
    // all-leg outcomes without relying on 100 possibly all-miss trials.
    const thresholds=probs.map(normalQuantile);
    const rand=seededRandom(ordered.map(leg=>leg.id).join("|")+"|joint-v3");
    let total=0,squares=0;
    for(let r=0;r<trials;r++){
      const z=[];let weight=1;
      for(let i=0;i<legs.length;i++){
        let mean=0;for(let j=0;j<i;j++)mean+=L[i][j]*z[j];
        const bound=normalCDF((thresholds[i]-mean)/L[i][i]);
        weight*=bound;
        if(weight===0)break;
        z.push(normalQuantile(rand()*bound));
      }
      total+=weight;squares+=weight*weight;
    }
    const mean=total/trials;
    result={probability:clamp(mean,0,Math.min(...probs)),dependencyPairs:pairs,method:"shrunken historical-dependence model",monteCarloStandardError:Math.sqrt(Math.max(0,squares/trials-mean*mean)/trials)};
  }
  if(trials===512)jointCache.set(legs,result);
  return result;
}

export function chooseTenLegs(props, now = Date.now()) {
  const sorted = (Array.isArray(props) ? props : [])
    .filter(prop => validProp(prop, now))
    .sort((a, b) =>
      Number(b.model?.probability ?? b.probability) - Number(a.model?.probability ?? a.probability) ||
      Number(b.model?.sampleSize ?? 0) - Number(a.model?.sampleSize ?? 0)
    );
  const chosen = [];
  const usedPlayers = new Set();
  const usedIds = new Set();
  const usedAthletes=new Set();
  const athleteKey=prop=>String(prop.model?.playerId??prop.playerId??"").replace(/^espn:/,"");

  // Greedy selection with modest, evidence-based dependency adjustments.
  // Never reward duplicate players, and never fill from an invented market.
  while(chosen.length<10){
    let best=null,bestScore=-Infinity;
    for(const prop of sorted){
      const player=normalizePlayerName(prop.player), id=String(prop.id);
      if(!player||usedPlayers.has(player)||usedIds.has(id)||(athleteKey(prop)&&usedAthletes.has(athleteKey(prop))))continue;
      const p=legProbability(prop);
      const samples=Number(prop.model?.effectiveSampleSize??prop.model?.sampleSize??0);
      const uncertainty=samples>0?.04/Math.sqrt(samples/6):.04;
      const dependence=chosen.reduce((sum,other)=>sum+pairDependence(prop,other).correlation,0);
      const score=Math.log(Math.max(.01,p-uncertainty))+.18*clamp(dependence,-1,1);
      if(score>bestScore){best=prop;bestScore=score;}
    }
    if(!best)break;
    chosen.push(best);usedPlayers.add(normalizePlayerName(best.player));usedIds.add(String(best.id));if(athleteKey(best))usedAthletes.add(athleteKey(best));
  }
  return chosen;
}

export function buildGameParlays({ events = [], props = [], sportKey, now = Date.now() }) {
  const upcomingEvents = (Array.isArray(events) ? events : [])
    .filter(event => {
      const start = Date.parse(event.commence_time ?? event.commenceTime ?? "");
      const status=String(event.status??"").toUpperCase();
      return Number.isFinite(start) && start > now && start <= now + 7 * 86400000 &&
        (!status||["STATUS_SCHEDULED","SCHEDULED"].includes(status)) &&
        (!event.statusState||event.statusState==="pre") && Boolean(event.id??event.espnId);
    });
  const eventMap = new Map(upcomingEvents.map(event => [String(event.id ?? event.espnId), event]));
  const propGroups = new Map();
  for (const prop of (Array.isArray(props) ? props : [])) {
    if (prop.sportKey && prop.sportKey !== sportKey) continue;
    if (!validProp(prop, now)) continue;
    const key=String(prop.eventId??"");
    const event=eventMap.get(key);
    if (!event||!matchesEvent(prop,event)) continue;
    if (!propGroups.has(key)) propGroups.set(key, []);
    propGroups.get(key).push(prop);
  }

  return [...eventMap.values()].map(event => {
    const id = String(event.id ?? event.espnId);
    const matching = propGroups.get(id) ?? [];
    const legs = chooseTenLegs(matching, now);
    return {
      id,
      homeTeam: event.home_team ?? event.homeTeam ?? matching[0]?.homeTeam ?? "Home",
      awayTeam: event.away_team ?? event.awayTeam ?? matching[0]?.awayTeam ?? "Away",
      commenceTime: event.commence_time ?? event.commenceTime ?? matching[0]?.commenceTime,
      source: event.source ?? "ESPN public schedule",
      availableCount: matching.length,
      legs,
      complete: legs.length === 10
    };
  }).filter(game => game.commenceTime)
    .sort((a, b) => Date.parse(a.commenceTime) - Date.parse(b.commenceTime));
}

// Group all aliases of an athlete together. Duplicate IDs are discarded,
// and either matching normalized name or stable ESPN athlete ID joins a group.
function distinctPlayerGroups(props,now){
  const rows=[],ids=new Set();
  for(const p of props??[]){
    if(!validProp(p,now)||ids.has(String(p.id)))continue;
    ids.add(String(p.id));rows.push(p);
  }
  const links=rows.map((_,i)=>i),root=i=>{while(links[i]!==i){links[i]=links[links[i]];i=links[i];}return i;};
  const seen=new Map();
  rows.forEach((p,i)=>{
    const athlete=p.model?.playerId??p.playerId;
    const keys=["name:"+normalizePlayerName(p.player),...(athlete?["athlete:"+String(athlete).replace(/^espn:/,"")]:[])];
    for(const key of keys){
      if(seen.has(key))links[root(i)]=root(seen.get(key));else seen.set(key,i);
    }
  });
  const groups=new Map();
  rows.forEach((p,i)=>{const key=root(i);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);});
  return [...groups.values()];
}
function signature(legs){return legs.map(p=>String(p.id)).sort().join("\\u001f");}
function rankBeam(groups,kind,limit){
  const states=Array.from({length:11},()=>[]);
  states[0]=[{legs:[],score:0,key:""}];
  const riskAdjusted=p=>{
    const count=Number(p.model?.effectiveSampleSize??p.model?.sampleSize??0);
    const penalty=count>0?.04/Math.sqrt(count/6):.04;
    return Math.log(Math.max(.01,legProbability(p)-penalty));
  };
  for(const group of groups){
    for(let n=10;n>=1;n--){
      const previous=states[n-1];
      if(!previous.length)continue;
      const next=[...states[n]];
      for(const state of previous)for(const prop of group){
        const score=kind==="return"?-Math.log(legProbability(prop)):
          riskAdjusted(prop)+.18*clamp(state.legs.reduce((sum,other)=>sum+pairDependence(prop,other).correlation,0),-1,1);
        const legs=[...state.legs,prop];
        next.push({legs,score:state.score+score,key:signature(legs)});
      }
      next.sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
      const used=new Set();
      states[n]=next.filter(x=>{if(used.has(x.key))return false;used.add(x.key);return true;}).slice(0,limit);
    }
  }
  return states[10];
}
function describeCombo(legs,stake=5){
  const joint=estimateJointProbability(legs);
  // The return is calculated from synthetic fair decimal odds, not from
  // an available sportsbook's actual ticket or settlement rules.
  const product=legs.reduce((p,leg)=>p*legProbability(leg),1);
  return {legs,complete:legs.length===10,probability:joint.probability,
    modeledReturn:product>0?stake/product:null,paperStake:stake,
    dependencyPairs:joint.dependencyPairs,predictionMethod:joint.method,
    monteCarloStandardError:joint.monteCarloStandardError??0};
}
export function buildParlayVariants(props,now=Date.now(),stake=5){
  const groups=distinctPlayerGroups(props,now);
  if(groups.length<10)return {eligiblePlayers:groups.length,probabilityCombos:[],returnCombos:[]};
  // Exact top-k dynamic program for additive log fair-return. The joint
  // probability objective is non-additive, so use a bounded beam and
  // re-score survivors with the dependence model.
  const payout=rankBeam(groups,"return",3);
  const probable=rankBeam(groups,"probability",24);
  const bySignature=new Map(probable.map(x=>[signature(x.legs),x.legs]));
  for(const item of payout)bySignature.set(signature(item.legs),item.legs);
  const candidates=[...bySignature.values()].map(legs=>({legs,
    estimate:estimateJointProbability(legs,128).probability}));
  const probabilityCombos=candidates.sort((a,b)=>b.estimate-a.estimate||signature(a.legs).localeCompare(signature(b.legs)))
    .slice(0,Math.min(8,candidates.length)).map(x=>describeCombo(x.legs,stake))
    .sort((a,b)=>b.probability-a.probability||signature(a.legs).localeCompare(signature(b.legs))).slice(0,3);
  const returnCombos=payout.map(x=>describeCombo(x.legs,stake))
    .sort((a,b)=>b.modeledReturn-a.modeledReturn||signature(a.legs).localeCompare(signature(b.legs)));
  return {eligiblePlayers:groups.length,probabilityCombos,returnCombos};
}
export function buildGameParlayVariants({events=[],props=[],sportKey,now=Date.now()}){
  const eventMap=new Map((events??[]).map(event=>[String(event.id??event.espnId),event]));
  const rowsByEvent=new Map();
  for(const p of props??[]){
    if(p.sportKey&&p.sportKey!==sportKey)continue;
    if(!validProp(p,now))continue;
    const id=String(p.eventId??""),event=eventMap.get(id);
    if(!event||!matchesEvent(p,event))continue;
    if(!rowsByEvent.has(id))rowsByEvent.set(id,[]);rowsByEvent.get(id).push(p);
  }
  return buildGameParlays({events,props,sportKey,now}).map(game=>({
    ...game,...buildParlayVariants(rowsByEvent.get(game.id)??[],now)
  }));
}
// Manual sportsbook-line comparison uses completed, pregame player stats.
// A model probability belongs only to its exact modeled line and direction;
// an observed alternative-line hit rate is descriptive, never calibrated.
export function compareManualLine(row,line,side){
  const finiteNumber=value=>{
    if(typeof value!=="number"&&typeof value!=="string")return null;
    if(typeof value==="string"&&!value.trim())return null;
    const number=Number(value);
    return Number.isFinite(number)?number:null;
  };
  const direction=value=>{
    const normalized=String(value??"").trim().toLowerCase();
    if(["over","more","higher"].includes(normalized))return "Over";
    if(["under","less","lower"].includes(normalized))return "Under";
    return null;
  };
  const point=finiteNumber(line),requestedSide=direction(side);
  const projectedStat=finiteNumber(row?.model?.projectedStat);
  if(point===null||!requestedSide||!row||typeof row!=="object"||isZeroProjectedStat(projectedStat)){
    return {valid:false,line:point,side:requestedSide,projectedStat:null,projectedEdge:null,
      exactModelMatch:false,modelProbability:null,hits:0,settled:0,pushes:0,sampleSize:0,
      observedRate:null,comparisonMethod:"Invalid or unsupported manual line"};
  }
  const currentLine=finiteNumber(row.point);
  const currentSide=direction(row.model?.side??row.side);
  const exactModelMatch=currentLine!==null&&Math.abs(currentLine-point)<1e-9&&currentSide===requestedSide;
  const rawProbability=finiteNumber(row.model?.probability??row.probability);
  const modelProbability=exactModelMatch&&rawProbability!==null&&rawProbability>=0&&rawProbability<=1?rawProbability:null;
  const values=(Array.isArray(row.model?.lineCheckValues)?row.model.lineCheckValues:[])
    .filter(value=>typeof value==="number"&&Number.isFinite(value)).slice(0,60);
  let hits=0,pushes=0;
  for(const value of values){
    if(Math.abs(value-point)<1e-9){pushes++;continue;}
    if(requestedSide==="Over"?value>point:value<point)hits++;
  }
  const sampleSize=values.length,settled=sampleSize-pushes;
  const projectedEdge=projectedStat===null?null:requestedSide==="Over"?projectedStat-point:point-projectedStat;
  return {valid:true,line:point,side:requestedSide,projectedStat,projectedEdge,
    exactModelMatch,modelProbability,hits,settled,pushes,sampleSize,observedRate:settled?hits/settled:null,
    comparisonMethod:modelProbability!==null?"Probability for exact modeled line; observed historical frequency shown separately":
      sampleSize?"Descriptive historical frequency only; no alternate-line calibrated probability":
      "No completed historical sample available; no alternate-line calibrated probability"};
}
export function summarizeParlay(legs, stake = 5) {
  const decimal = (price) => Number(price) > 0
    ? 1 + Number(price) / 100
    : 1 + 100 / Math.abs(Number(price));
  const multiplier = legs.reduce((value, leg) => value * decimal(leg.model?.price ?? leg.price), 1);
  const joint = estimateJointProbability(legs);
  return { payout: stake * multiplier, probability: joint.probability, dependencyPairs: joint.dependencyPairs, probabilityMethod: joint.method };
}


// PrizePicks-style entries are generated from the same ESPN history model.
// Lines remain estimates until a verified PrizePicks board is connected.

export function resolvePrizePicksEvents(scheduleSports, sportKey) {
  if (Array.isArray(scheduleSports)) return scheduleSports;
  const league = scheduleSports?.[sportKey];
  if (Array.isArray(league)) return league;
  if (Array.isArray(league?.events)) return league.events;
  return [];
}

export function buildPrizePicksEntry(props, sportKey, now = Date.now(), pickCount = 6) {
  const candidates = (Array.isArray(props) ? props : [])
    .filter(prop => {
      const start = Date.parse(prop?.commenceTime ?? "");
      const probability = Number(prop?.model?.probability ?? prop?.probability);
      return prop?.sportKey === sportKey &&
        Number.isFinite(start) && start > now && start <= now + 7 * 86400000 &&
        Number.isFinite(Number(prop?.point)) &&
        Number.isFinite(Number(prop?.model?.projectedStat)) &&
        !isZeroProjectedStat(prop?.model?.projectedStat) &&
        Number.isFinite(probability) && probability >= 0.55 && probability <= 0.95 &&
        Number(prop?.model?.sampleSize ?? 0) >= 6 &&
        Boolean(prop?.player) && Boolean(prop?.id);
    })
    .sort((a, b) =>
      Number(b.model?.probability ?? b.probability) - Number(a.model?.probability ?? a.probability) ||
      Number(b.model?.sampleSize ?? 0) - Number(a.model?.sampleSize ?? 0)
    );
  const chosen = [];
  const usedPlayers = new Set();
  const usedIds = new Set();
  for (const prop of candidates) {
    const player = normalizePlayerName(prop.player);
    const id = String(prop.id);
    if (!player || usedPlayers.has(player) || usedIds.has(id)) continue;
    chosen.push({ ...prop, prizePicksEstimatedLine: Number(prop.point) });
    usedPlayers.add(player);
    usedIds.add(id);
    if (chosen.length === pickCount) break;
  }
  return {
    sportKey,
    pickCount,
    legs: chosen,
    complete: chosen.length === pickCount,
    candidateCount: candidates.length,
    generatedAt: new Date(now).toISOString()
  };
}


function seededRandom(seedText) {
  let seed = 2166136261;
  for (const char of String(seedText)) {
    seed ^= char.charCodeAt(0);
    seed = Math.imul(seed, 16777619);
  }
  return () => {
    seed += 0x6D2B79F5;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function americanOddsFromProbability(probability) {
  const p = Math.min(0.999, Math.max(0.001, Number(probability)));
  return Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p);
}

// 100 reproducible Monte Carlo trials by default for each game's selected ten-leg combo.
// This simulation is an experimental estimate, not a calibrated forecast.
export function simulateGameParlay(game, runs = 100) {
  const trials = Math.max(1, Math.floor(Number(runs) || 5));
  const legs = Array.isArray(game?.legs) ? game.legs : [];
  if (!game?.complete || legs.length !== 10) {
    return { runs: trials, wins: 0, simulatedProbability: null, simulatedOdds: null, researchProbability: null, researchOdds: null };
  }
  const probabilities = legs.map(leg => Number(leg.model?.probability ?? leg.probability));
  if (probabilities.some(p => !Number.isFinite(p) || p < 0 || p > 1)) {
    return { runs: trials, wins: 0, simulatedProbability: null, simulatedOdds: null, researchProbability: null, researchOdds: null };
  }
  const random = seededRandom([game.id, ...probabilities.map(p => p.toFixed(6))].join("|"));
  const {L,pairs}=dependenceMatrix(legs);
  const thresholds=probabilities.map(normalQuantile);
  let wins=0;
  for(let run=0;run<trials;run++){
    let allLegsHit=true;
    const z=probabilities.map(()=>normalQuantile(random()));
    for(let i=0;i<probabilities.length;i++){
      if(pairs){
        let latent=0;for(let j=0;j<=i;j++)latent+=L[i][j]*z[j];
        if(latent>=thresholds[i])allLegsHit=false;
      }else if(normalCDF(z[i])>=probabilities[i])allLegsHit=false;
    }
    if(allLegsHit)wins++;
  }
  const joint=estimateJointProbability(legs);
  const researchProbability=joint.probability;
  // Jeffreys-style smoothing avoids impossible 0% or 100% estimates from five trials.
  const simulatedProbability = (wins + 0.5) / (trials + 1);
  return {
    runs: trials, wins,
    simulatedProbability: Number(simulatedProbability.toFixed(6)),
    simulatedOdds: americanOddsFromProbability(simulatedProbability),
    researchProbability: Number(researchProbability.toFixed(6)),
    researchOdds: americanOddsFromProbability(researchProbability),
    dependencyPairs: joint.dependencyPairs, probabilityMethod: joint.method
  };
}
