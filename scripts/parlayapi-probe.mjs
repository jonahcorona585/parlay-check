const key=process.env.PARLAY_API_KEY?.trim();
if(!key){console.error(JSON.stringify({provider:"ParlayAPI",status:"not_configured",error:"GitHub Actions did not receive PARLAY_API_KEY. Add it under repository Settings > Secrets and variables > Actions using this exact secret name."}));process.exit(1);}
const sports=[
  {sport:"basketball_nba",markets:["player_points","player_rebounds","player_assists","player_threes","player_steals","player_blocks","player_turnovers","player_pra"]},
  {sport:"americanfootball_nfl",markets:["player_pass_yds","player_pass_tds","player_pass_completions","player_rush_yds","player_rec_yds","player_receptions","player_anytime_td","player_interceptions","player_longest_rec"]}
];
const books=["draftkings","fanduel","betmgm","betrivers","bovada"];
const summary=[];
let totalRows=0,totalTwoSidedFresh=0;
for(const item of sports){
  const params=new URLSearchParams({markets:item.markets.join(","),bookmakers:books.join(","),maxAgeSec:"900",limit:"10000",offset:"0"});
  const endpoint="https://parlay-api.com/v1/sports/"+item.sport+"/props?"+params;
  const response=await fetch(endpoint,{headers:{"X-API-Key":key,Accept:"application/json"},signal:AbortSignal.timeout(25000)});
  const body=await response.json().catch(()=>null);
  if(!response.ok){
    const message=String(body?.message??body?.error??body?.detail??("HTTP "+response.status)).slice(0,240);
    console.error(JSON.stringify({provider:"ParlayAPI",sport:item.sport,status:"request_failed",httpStatus:response.status,message,retryAfter:response.headers.get("retry-after")}));
    process.exit(1);
  }
  const rows=Array.isArray(body)?body:Array.isArray(body?.data)?body.data:Array.isArray(body?.props)?body.props:Array.isArray(body?.results)?body.results:[];
  const booksSeen=new Set(),marketsSeen=new Set(),players=new Set();
  let twoSidedFresh=0,priced=0,stale=0;
  for(const row of rows){
    if(row.bookmaker)booksSeen.add(String(row.bookmaker).toLowerCase());
    if(row.market_key)marketsSeen.add(String(row.market_key));
    if(row.player)players.add(String(row.player));
    const age=Number(row.age_seconds);
    const validAge=Number.isFinite(age)&&age>=0&&age<=900;
    if(validAge&&Number.isFinite(Number(row.line))&&row.over_price!==null&&row.over_price!==undefined&&row.under_price!==null&&row.under_price!==undefined&&Number.isFinite(Number(row.over_price))&&Number.isFinite(Number(row.under_price)))twoSidedFresh++;
    else if(Number.isFinite(age)&&age>900)stale++;
    if(row.over_price!==null&&row.over_price!==undefined&&row.under_price!==null&&row.under_price!==undefined)priced++;
  }
  totalRows+=rows.length;totalTwoSidedFresh+=twoSidedFresh;
  summary.push({sport:item.sport,httpStatus:response.status,rows:rows.length,twoSidedFresh,priced,stale,uniquePlayers:players.size,markets:[...marketsSeen].sort(),bookmakers:[...booksSeen].sort(),hasMore:response.headers.get("x-result-has-more"),truncated:response.headers.get("x-result-truncated"),degraded:response.headers.get("x-result-degraded"),remainingCredits:response.headers.get("x-requests-remaining"),creditsUsed:response.headers.get("x-requests-last"),sample:rows[0]?{player:rows[0].player,market_key:rows[0].market_key,line:rows[0].line,bookmaker:rows[0].bookmaker,over_price:rows[0].over_price,under_price:rows[0].under_price,age_seconds:rows[0].age_seconds,canonical_event_id:rows[0].canonical_event_id}:null});
}
console.log(JSON.stringify({provider:"ParlayAPI",status:totalTwoSidedFresh?"connected_with_fresh_two_sided_props":totalRows?"connected_no_usable_fresh_two_sided_props":"connected_no_props_in_sample",totalRows,totalTwoSidedFresh,sports:summary,checkedAt:new Date().toISOString()},null,2));
if(!totalTwoSidedFresh)process.exit(2);
