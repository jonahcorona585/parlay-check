const key=process.env.PARLAY_API_KEY;
if(!key){console.error(JSON.stringify({provider:"ParlayAPI",status:"not_configured",error:"GitHub Actions did not receive PARLAY_API_KEY. Add it under repository Settings > Secrets and variables > Actions using this exact secret name."}));process.exit(1);}
const sports=["basketball_nba","americanfootball_nfl"];
const summary=[];
let totalRows=0;
for(const sport of sports){
  const endpoint="https://parlay-api.com/v1/sports/"+sport+"/props?limit=1000&offset=0";
  const response=await fetch(endpoint,{headers:{"X-API-Key":key,Accept:"application/json"},signal:AbortSignal.timeout(25000)});
  const body=await response.json().catch(()=>null);
  if(!response.ok){
    const message=String(body?.message??body?.error??body?.detail??("HTTP "+response.status)).slice(0,240);
    console.error(JSON.stringify({provider:"ParlayAPI",sport,status:"request_failed",httpStatus:response.status,message}));
    process.exit(1);
  }
  const rows=Array.isArray(body)?body:Array.isArray(body?.data)?body.data:Array.isArray(body?.props)?body.props:Array.isArray(body?.results)?body.results:[];
  const books=new Set(),markets=new Set(),players=new Set();
  let priced=0,withLine=0;
  for(const row of rows){
    if(row.bookmaker)books.add(String(row.bookmaker).toLowerCase());
    if(row.market_key)markets.add(String(row.market_key));
    if(row.player)players.add(String(row.player));
    if(row.line!==undefined&&row.line!==null)withLine++;
    if(row.over_price!==undefined||row.under_price!==undefined)priced++;
    for(const book of row.books??[]){
      if(book.bookmaker)books.add(String(book.bookmaker).toLowerCase());
      if(book.name)books.add(String(book.name).toLowerCase());
    }
  }
  totalRows+=rows.length;
  summary.push({sport,httpStatus:response.status,rows:rows.length,rowsWithLine:withLine,rowsWithPrices:priced,uniquePlayers:players.size,markets:[...markets].sort(),bookmakers:[...books].sort(),remainingCredits:response.headers.get("x-requests-remaining"),creditsUsed:response.headers.get("x-requests-last"),sample:rows[0]?{player:rows[0].player,market_key:rows[0].market_key,line:rows[0].line,bookmaker:rows[0].bookmaker,over_price:rows[0].over_price,under_price:rows[0].under_price,commence_time:rows[0].commence_time??rows[0].start_time??null}:null});
}
console.log(JSON.stringify({provider:"ParlayAPI",status:totalRows?"connected":"connected_no_props_in_sample",totalRows,sports:summary,checkedAt:new Date().toISOString()},null,2));
if(!totalRows)process.exit(2);
