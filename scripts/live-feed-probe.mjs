import fs from "node:fs/promises";
import { parseLiveScoreboard, buildLiveGameResearch } from "../src/live-parlay.js";
const sports={football_nfl:"football/nfl",basketball_nba:"basketball/nba"};
const base="https://site.api.espn.com/apis/site/v2/sports/";
const now=()=>new Date().toISOString();
const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()).replaceAll("-","");
async function fetchFeed(url){
 const response=await fetch(url,{headers:{Accept:"application/json",Origin:"https://jonahcorona585.github.io"},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error("ESPN HTTP "+response.status);
 return {payload:await response.json(),fetchedAt:now(),cors:response.headers.get("access-control-allow-origin")};
}
async function main(){
 const baselines=JSON.parse(await fs.readFile("public/data/live-baselines.json","utf8"));
 const output={generatedAt:now(),source:"ESPN public scoreboard and summary",sports:{}};
 for(const [sportKey,path] of Object.entries(sports)){
  const block={scoreboard:null,summaries:{},errors:[]};output.sports[sportKey]=block;
  try{
   const scoreboard=await fetchFeed(base+path+"/scoreboard?dates="+day+"&limit=100");
   const games=parseLiveScoreboard(scoreboard,sportKey,Date.now());
   const ids=new Set(games.map(g=>String(g.id??g.eventId)));
   block.scoreboard={...scoreboard,payload:{events:(scoreboard.payload.events??[]).filter(e=>ids.has(String(e.id)))}};
   let eligible=0,complete=0;
   for(let offset=0;offset<games.length;offset+=4){
    await Promise.all(games.slice(offset,offset+4).map(async game=>{
     const id=String(game.id??game.eventId);
     try{
      const summary=await fetchFeed(base+path+"/summary?event="+encodeURIComponent(id));
      const compact={...summary,payload:{header:summary.payload.header,boxscore:summary.payload.boxscore}};
      block.summaries[id]=compact;
      const report=buildLiveGameResearch({game,summary:compact,baselineProps:baselines.sports?.[sportKey]?.events?.[id]?.props??[],sportKey,now:Date.now()});
      if(report.eligible)eligible++;
      if(report.probabilityCombos?.length===3&&report.returnCombos?.length===3)complete++;
      console.log("Live box score validation:",JSON.stringify({sportKey,id,cors:summary.cors,eligible:report.eligible,eligiblePlayers:report.eligiblePlayers,reconstructedEligiblePlayers:report.reconstructedEligiblePlayers,probabilityCombos:report.probabilityCombos?.length??0,returnCombos:report.returnCombos?.length??0,reason:report.reason??null}));
     }catch(error){block.errors.push(id+": "+String(error?.message??error).slice(0,150));}
    }));
   }
   console.log("Live scoreboard validation:",JSON.stringify({sportKey,cors:scoreboard.cors,liveGames:games.length,eligible,complete,errors:block.errors.length}));
  }catch(error){block.errors.push(String(error?.message??error).slice(0,150));console.warn("Live ESPN feed temporarily unavailable:",sportKey,block.errors[0]);}
 }
 output.generatedAt=now();
 await fs.writeFile("public/data/live-feed-bootstrap.json",JSON.stringify(output)+"\n");
}
main().catch(error=>{console.error(error);process.exit(1);});
