const key=process.env.SPORTSGAMEODDS_API_KEY;
if(!key){console.log(JSON.stringify({provider:"SportsGameOdds",status:"not_configured"}));process.exit(0);}
const endpoint="https://api.sportsgameodds.com/v2/events?leagueID=NBA,NFL&oddsAvailable=true&limit=10";
const response=await fetch(endpoint,{headers:{"X-Api-Key":key,Accept:"application/json"},signal:AbortSignal.timeout(20000)});
const body=await response.json().catch(()=>({}));
if(!response.ok||body.success===false){const message=String(body.message??body.error??body.notice??("HTTP "+response.status)).slice(0,240);console.error(JSON.stringify({provider:"SportsGameOdds",status:"request_failed",httpStatus:response.status,message}));process.exit(1);}
const events=Array.isArray(body.data)?body.data:Array.isArray(body.events)?body.events:[];
const stats=new Set(),books=new Set();let propMarkets=0,propQuotes=0,eventsWithProps=0;
for(const event of events){let eventHasProps=false;for(const odd of Object.values(event.odds??{})){if(!odd||typeof odd!=="object")continue;const entity=String(odd.statEntityID??"");if(!entity||["all","home","away"].includes(entity.toLowerCase()))continue;propMarkets++;if(odd.statID)stats.add(String(odd.statID));let hasQuote=false;for(const [book,quote] of Object.entries(odd.byBookmaker??{})){if(quote?.available===true&&quote.odds!=null&&quote.overUnder!=null){books.add(book);propQuotes++;hasQuote=true;}}if(hasQuote)eventHasProps=true;}if(eventHasProps)eventsWithProps++;}
console.log(JSON.stringify({provider:"SportsGameOdds",status:propQuotes?"connected":"connected_no_props_in_sample",httpStatus:response.status,eventsReturned:events.length,eventsWithPlayerProps:eventsWithProps,playerPropMarketRows:propMarkets,pricedPlayerPropQuotes:propQuotes,statTypes:[...stats].sort(),bookmakers:[...books].sort(),notice:body.notice??null,checkedAt:new Date().toISOString()},null,2));
if(!events.length)process.exit(2);
