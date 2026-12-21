import fs from "node:fs/promises";

// One-time validation marker: run a fresh full-game market and coverage snapshot.
const key=process.env.PARLAY_API_KEY?.trim();
if(!key) throw new Error("Missing PARLAY_API_KEY");
const books=new Set(["draftkings","fanduel","betmgm","betrivers","bovada"]);
const sports=[
 {key:"basketball_nba",label:"NBA",api:"basketball_nba",plans:[{bookmakers:[...books],markets:["player_points","player_rebounds","player_assists","player_threes","player_steals","player_blocks","player_turnovers","player_pra"]}]},
 {key:"football_nfl",label:"NFL",api:"americanfootball_nfl",plans:[{bookmakers:["draftkings"],markets:["player_pass_yds","player_pass_tds","player_pass_completions","player_rush_yds","player_rec_yds","player_receptions","player_anytime_td","player_interceptions","player_longest_rec"]},{bookmakers:["fanduel"],markets:["player_pass_yds","player_pass_tds","player_pass_completions","player_rush_yds","player_rec_yds","player_receptions","player_anytime_td","player_interceptions","player_longest_rec"]}]}
];
const now=new Date().toISOString();
const sportsOut={};
async function freeCoverageDiagnostics(sport){
 const headers={"X-API-Key":key,Accept:"application/json"};
 const coverageParams=new URLSearchParams({bookmakers:(sport.key==="football_nfl"?["draftkings","fanduel"]:[...books]).join(","),markets:[...new Set(sport.plans.flatMap(plan=>plan.markets))].join(",")});
 for(const endpoint of ["props/markets","props/coverage"]){
  try{
   const suffix=endpoint==="props/coverage"?"?"+coverageParams:"";
   const response=await fetch("https://parlay-api.com/v1/sports/"+sport.api+"/"+endpoint+suffix,{headers,signal:AbortSignal.timeout(15000)});
   const body=await response.json().catch(()=>null);
   if(!response.ok){console.log(sport.label+" free "+endpoint+" HTTP "+response.status);continue;}
   console.log(sport.label+" free "+endpoint+": "+JSON.stringify(body).slice(0,5000));
  }catch(error){console.log(sport.label+" free "+endpoint+" unavailable: "+String(error?.message??error).slice(0,160));}
 }
}
for(const sport of sports){
 await freeCoverageDiagnostics(sport);
 let rows=[],truncated=false,hasMore=false;
 const diagnostics=[];
 for(const plan of sport.plans){
  const params=new URLSearchParams({markets:plan.markets.join(","),bookmakers:plan.bookmakers.join(","),maxAgeSec:"900",limit:"10000",offset:"0"});
  const response=await fetch("https://parlay-api.com/v1/sports/"+sport.api+"/props?"+params,{headers:{"X-API-Key":key,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
  const body=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(sport.label+" ParlayAPI HTTP "+response.status+": "+String(body?.message??body?.error??"request failed").slice(0,180));
  const pageRows=Array.isArray(body)?body:Array.isArray(body?.data)?body.data:Array.isArray(body?.props)?body.props:Array.isArray(body?.results)?body.results:[];
  rows.push(...pageRows);
  const pageHasMore=response.headers.get("x-result-has-more")==="true";
  const pageTruncated=response.headers.get("x-result-truncated")==="true";
  const degraded=response.headers.get("x-result-degraded")??"";
  const pageIncomplete=pageTruncated||pageHasMore||Boolean(degraded&&degraded!=="false");
  truncated=truncated||pageIncomplete;
  hasMore=hasMore||pageHasMore;
  diagnostics.push({bookmakers:plan.bookmakers,markets:plan.markets,rows:pageRows.length,hasMore:pageHasMore,truncated:pageTruncated,degraded:degraded||null,hint:response.headers.get("x-result-truncated-hint")??null});
  console.log(sport.label+" ParlayAPI query "+plan.bookmakers.join(",")+" rows="+pageRows.length+" hasMore="+pageHasMore+" truncated="+pageTruncated+" degraded="+(degraded||"none")+" hint="+(response.headers.get("x-result-truncated-hint")??"none"));
 }
 const rawMarketCounts={};
 for(const row of rows){const market=String(row.market_key??"unknown");rawMarketCounts[market]=(rawMarketCounts[market]??0)+1;}
 const anytimeSamples=rows.filter(row=>row.market_key==="player_anytime_td").slice(0,4).map(row=>({player:row.player,line:row.line,period:row.period,bookmaker:row.bookmaker,over_price:row.over_price,under_price:row.under_price,yes_price:row.yes_price,no_price:row.no_price,age_seconds:row.age_seconds}));
 if(anytimeSamples.length)console.log(sport.label+" anytime-TD raw samples: "+JSON.stringify(anytimeSamples));
 const grouped=new Map();
 for(const row of rows){
  const book=String(row.bookmaker??"").toLowerCase(),age=Number(row.age_seconds),period=String(row.period??"").toUpperCase();
  let line=Number(row.line);const over=Number(row.over_price),under=Number(row.under_price);if(!Number.isFinite(line)&&row.market_key==="player_anytime_td")line=0.5;
  if(!books.has(book)||!row.player||!row.market_key||period!=="FULL"||!Number.isFinite(line)||!Number.isFinite(age)||age<0||age>900||(!Number.isFinite(over)||over===0||Math.abs(over)>500)&&(!Number.isFinite(under)||under===0||Math.abs(under)>500))continue;
  const event=String(row.canonical_event_id??"");
  if(!event)continue;
  const k=[event,String(row.player).toLowerCase(),row.market_key,period,line].join("|");
  if(!grouped.has(k))grouped.set(k,{eventId:event,player:String(row.player),market:String(row.market_key),period,line,commenceTime:row.commence_time??null,homeTeam:row.home_team??null,awayTeam:row.away_team??null,quotes:[],lastUpdate:row.last_update??null});
  const g=grouped.get(k);
  const validOver=Number.isFinite(over)&&over!==0&&Math.abs(over)<=500;
  const validUnder=Number.isFinite(under)&&under!==0&&Math.abs(under)<=500;
  const op=validOver?(over>0?100/(over+100):Math.abs(over)/(Math.abs(over)+100)):null;
  const up=validUnder?(under>0?100/(under+100):Math.abs(under)/(Math.abs(under)+100)):null;
  const noVig=op!==null&&up!==null?op+up:null;
  if(!g.quotes.some(q=>q.book===book))g.quotes.push({book,overPrice:validOver?over:null,underPrice:validUnder?under:null,overProbability:noVig?op/noVig:null,underProbability:noVig?up/noVig:null,ageSeconds:age});
  if(row.last_update&&(!g.lastUpdate||Date.parse(row.last_update)>Date.parse(g.lastUpdate)))g.lastUpdate=row.last_update;
 }
 const props=[];
 for(const g of grouped.values()){
  if(!g.quotes.length)continue;
  const fairQuotes=g.quotes.filter(q=>Number.isFinite(q.overProbability)&&Number.isFinite(q.underProbability));
  const pOver=fairQuotes.length?fairQuotes.reduce((s,q)=>s+q.overProbability,0)/fairQuotes.length:null;
  const pUnder=fairQuotes.length?fairQuotes.reduce((s,q)=>s+q.underProbability,0)/fairQuotes.length:null;
  const decimal=x=>x>0?1+x/100:1+100/Math.abs(x);
  const bestOver=[...g.quotes].filter(q=>q.overPrice!==null).sort((a,b)=>decimal(b.overPrice)-decimal(a.overPrice))[0]??null;
  const bestUnder=[...g.quotes].filter(q=>q.underPrice!==null).sort((a,b)=>decimal(b.underPrice)-decimal(a.underPrice))[0]??null;
  const side=pOver!==null&&pUnder!==null?(pOver>=pUnder?"Over":"Under"):(bestOver?"Over":"Under");
  const probability=pOver!==null&&pUnder!==null?Math.max(pOver,pUnder):null;
  const best=side==="Over"?bestOver:bestUnder;
  props.push({id:[g.eventId,g.player,g.market,g.line].join(":"),sportKey:sport.key,sportLabel:sport.label,eventId:g.eventId,player:g.player,market:g.market,period:g.period,point:g.line,side,price:best?.[side==="Over"?"overPrice":"underPrice"]??null,bookmaker:best?.book??null,probability:probability===null?null:Number(probability.toFixed(4)),bestOverPrice:bestOver?.overPrice??null,bestOverBook:bestOver?.book??null,bestUnderPrice:bestUnder?.underPrice??null,bestUnderBook:bestUnder?.book??null,bookCount:g.quotes.length,books:g.quotes.map(q=>q.book),maxAgeSeconds:Math.max(...g.quotes.map(q=>q.ageSeconds)),commenceTime:g.commenceTime,homeTeam:g.homeTeam,awayTeam:g.awayTeam,lastUpdate:g.lastUpdate,probabilitySource:fairQuotes.length>=2?"average no-vig sportsbook consensus; not an independent player projection":fairQuotes.length===1?"single-book no-vig estimate; not an independent player projection":g.quotes.length===1?"single-book one-sided quote; no no-vig probability":"multi-book one-sided quotes; no no-vig probability"});
 }
 sportsOut[sport.key]={status:truncated?"incomplete":"fresh",rowsReceived:rows.length,qualifiedProps:props.length,truncated,hasMore,queryDiagnostics:diagnostics,rawMarketCounts,props:props.sort((a,b)=>b.probability-a.probability)};
}
await fs.mkdir("public/data",{recursive:true});
await fs.writeFile("public/data/player-props.json",JSON.stringify({provider:"ParlayAPI",generatedAt:now,maxAgeSeconds:900,books:[...books],sports:sportsOut},null,2)+"\n");
console.log(JSON.stringify({provider:"ParlayAPI",generatedAt:now,sports:Object.fromEntries(Object.entries(sportsOut).map(([k,v])=>[k,{status:v.status,rowsReceived:v.rowsReceived,qualifiedProps:v.qualifiedProps,truncated:v.truncated}]))},null,2));
