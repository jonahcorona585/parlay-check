import fs from "node:fs/promises";
import { easternDateKeys } from "./eastern-dates.mjs";

const FILE="public/data/dfs-projections.json";
const now=()=>new Date().toISOString();
const config={
  basketball_nba:{sport:"basketball",league:"nba"},
  football_nfl:{sport:"football",league:"nfl"}
};
async function getJson(url){
  const response=await fetch(url,{headers:{Accept:"application/json","User-Agent":"ParlayBuilder-free-schedule-refresh/1.0"},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("ESPN HTTP "+response.status+" for "+url);
  return response.json();
}
async function refreshSport(sportKey,previous={}){
  const {sport,league}=config[sportKey],base="https://site.api.espn.com/apis/site/v2/sports/"+sport+"/"+league;
  const horizonDays=sportKey==="football_nfl"?7:3;
  // ESPN's scoreboard `dates` parameter uses the Eastern calendar day, not UTC.
  // UTC date keys skip tonight's slate after 7 PM ET, when UTC has rolled over.
  const dates=easternDateKeys(new Date(),horizonDays);
  const results=await Promise.allSettled(dates.map(date=>getJson(base+"/scoreboard?dates="+date+"&limit=100")));
  const eventsById=new Map(),sourceEvents=new Map();
  for(const result of results)if(result.status==="fulfilled")for(const event of result.value.events??[]){
    const competition=event.competitions?.[0],competitors=competition?.competitors??[];
    const home=competitors.find(x=>x.homeAway==="home"),away=competitors.find(x=>x.homeAway==="away");
    if(!event.id||!home?.team?.displayName||!away?.team?.displayName)continue;
    const broadcastNetworks=[...new Set([...(competition.broadcasts??[]).flatMap(item=>item.names??[]),...(competition.geoBroadcasts??[]).map(item=>item.media?.shortName??item.media?.name??item.market?.type).filter(Boolean),...(competition.broadcast?.names??[])].map(name=>String(name).trim()).filter(Boolean))];
    eventsById.set(String(event.id),{id:String(event.id),espnId:String(event.id),home_team:home.team.displayName,away_team:away.team.displayName,home_abbr:home.team.abbreviation??home.team.shortDisplayName??null,away_abbr:away.team.abbreviation??away.team.shortDisplayName??null,commence_time:event.date??competition.date,broadcastNetworks,broadcast: broadcastNetworks.join(", ")||null,source:"ESPN public scoreboard",status:event.status?.type?.name??null,statusDetail:event.status?.type?.shortDetail??event.status?.type?.detail??null,period:event.status?.period??null,clock:event.status?.displayClock??null,home_score:Number.isFinite(Number(home.score))?Number(home.score):null,away_score:Number.isFinite(Number(away.score))?Number(away.score):null,is_live:event.status?.type?.state==="in"||/IN_PROGRESS|HALFTIME|LIVE/i.test(String(event.status?.type?.name??""))});
    sourceEvents.set(String(event.id),event);
  }
  const allEvents=[...eventsById.values()].filter(e=>e.commence_time).sort((a,b)=>Date.parse(a.commence_time)-Date.parse(b.commence_time));
  const target=allEvents.filter(e=>Date.parse(e.commence_time)>Date.now()-2*60*60*1000&&Date.parse(e.commence_time)<=Date.now()+horizonDays*24*60*60*1000);
  const rosterCache={...(previous.espnRosterCache??{})},teams=new Map();
  for(const event of target)for(const competitor of sourceEvents.get(event.id)?.competitions?.[0]?.competitors??[]){
    const t=competitor.team;if(t?.id&&t?.displayName)teams.set(String(t.id),t.displayName);
  }
  const rosterResults=await Promise.allSettled([...teams].map(async([id,name])=>{
    const cached=rosterCache[id];
    if(cached?.fetchedAt&&Date.now()-Date.parse(cached.fetchedAt)<24*60*60*1000)return cached;
    const payload=await getJson(base+"/teams/"+encodeURIComponent(id)+"/roster");
    const athletes=(payload.athletes??[]).flatMap(group=>Array.isArray(group.items)?group.items:[group]).filter(p=>p?.id);
    const players=athletes.map(p=>({name:p.fullName??p.displayName??[p.firstName,p.lastName].filter(Boolean).join(" "),player_name:p.fullName??p.displayName??[p.firstName,p.lastName].filter(Boolean).join(" "),player_id:"espn:"+String(p.id),espn_athlete_id:String(p.id),team:name,team_abbr:null,position:p.position?.abbreviation??"",status:p.status?.type??p.status?.name??"active",role:"roster",source:"ESPN public roster"})).filter(p=>p.name);
    return {fetchedAt:now(),team:name,players};
  }));
  const errors=results.filter(x=>x.status==="rejected").map(x=>String(x.reason?.message??x.reason).slice(0,180));
  rosterResults.forEach((result,index)=>{const id=[...teams.keys()][index];if(result.status==="fulfilled")rosterCache[id]=result.value;else errors.push(String(result.reason?.message??result.reason).slice(0,180));});
  const rosters=Object.values(rosterCache).flatMap(x=>x.players??[]);
  return {
    ...previous,
    events:allEvents.length?allEvents:(previous.events??[]),
    rosters:rosters.length?rosters:(previous.rosters??[]),
    espnRosterCache:rosterCache,
    espnFetchedAt:now(),
    espnSource:"ESPN public scoreboard and team roster endpoints",
    espnErrors:errors
  };
}
async function main(){
  let snapshot;
  try{snapshot=JSON.parse(await fs.readFile(FILE,"utf8"));}catch{snapshot={generatedAt:null,research:{sports:{}},sports:{basketball_nba:[],football_nfl:[]}};}
  snapshot.research??={sports:{}};
  snapshot.research.sports??={};
  for(const sportKey of Object.keys(config)){
    try{snapshot.research.sports[sportKey]=await refreshSport(sportKey,snapshot.research.sports[sportKey]??{});}
    catch(error){
      const previous=snapshot.research.sports[sportKey]??{};
      snapshot.research.sports[sportKey]={...previous,espnErrors:[String(error.message??error).slice(0,200)]};
      console.warn(sportKey+" schedule refresh failed; retaining previous data:",error.message);
    }
  }
  snapshot.generatedAt=now();
  snapshot.source="Cached player-history projections plus hourly ESPN public schedules and rosters";
  await fs.writeFile(FILE,JSON.stringify(snapshot,null,2)+"\n");
  console.log(JSON.stringify(Object.fromEntries(Object.entries(snapshot.research.sports).map(([k,v])=>[k,{events:v.events?.length??0,rosters:v.rosters?.length??0,espnFetchedAt:v.espnFetchedAt,errors:v.espnErrors??[]}])) ,null,2));
}
main().catch(error=>{console.error(error);process.exit(1);});
