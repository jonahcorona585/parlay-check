// Official public archive: NY Open Data dataset 7sqk-ycpk (posted daily,
// not a real-time API). Socrata supports read-only CORS for public datasets.
export const QUICKDRAW_ARCHIVE_URL="https://data.ny.gov/resource/7sqk-ycpk.json";
export const QUICKDRAW_SOURCE_URL="https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk";
export const QUICKDRAW_OFFICIAL_BOARD_URL="https://nylottery.ny.gov/live-drawings/quickdraw/";
const et=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
function wallParts(ms){return Object.fromEntries(et.formatToParts(new Date(ms)).filter(p=>p.type!=="literal").map(p=>[p.type,p.value]));}
function sameWall(ms,day,h,m,s){const p=wallParts(ms);return p.year+"-"+p.month+"-"+p.day===day&&Number(p.hour)===h&&Number(p.minute)===m&&Number(p.second)===s;}
export function parseQuickDrawTimestamp(row){
 const rawDate=String(row?.draw_date??"").slice(0,10),rawTime=String(row?.draw_time??"").trim(),match=rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(AM|PM)?$/i);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)||!match)return NaN;
 const date=Date.parse(rawDate+"T00:00:00Z");if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==rawDate)return NaN;
 let hour=Number(match[1]);const minute=Number(match[2]),second=Number(match[3]??0),ampm=match[4]?.toUpperCase();
 if(ampm){if(hour<1||hour>12)return NaN;hour=hour%12+(ampm==="PM"?12:0);}
 if(hour>27||minute>59||second>59)return NaN;
 const day=date+Math.floor(hour/24)*86400000;hour%=24;
 const normalizedDate=new Date(day).toISOString().slice(0,10),wall=day+hour*3600000+minute*60000+second*1000;
 // Resolve historical ET using the draw time, not today's offset. Skip
 // nonexistent/ambiguous local times rather than guess a grading timestamp.
 const matches=[wall+4*3600000,wall+5*3600000].filter(value=>sameWall(value,normalizedDate,hour,minute,second));
 return matches.length===1?matches[0]:NaN;
}
export function parseQuickDrawRows(rows,now=Date.now()){
 if(!Array.isArray(rows))throw new Error("Unexpected official Quick Draw data");
 const byTime=new Map(),conflicts=new Set();
 for(const row of rows){
  const timestamp=parseQuickDrawTimestamp(row);
  if(!Number.isFinite(timestamp)||timestamp>now)continue;
  const tokens=String(row.winning_numbers??"").trim().split(/\s+/);
  if(tokens.length!==20||tokens.some(t=>!/^\d{1,2}$/.test(t)))continue;
  const numbers=tokens.map(Number).sort((a,b)=>a-b);
  if(new Set(numbers).size!==20||numbers.some(n=>n<1||n>80))continue;
  if(row.draw_number==null||String(row.draw_number).trim()==="")continue;
  const drawNumber=String(row.draw_number),iso=new Date(timestamp).toISOString(),draw={id:iso+"-"+drawNumber,drawNumber,timestamp:iso,drawTime:String(row.draw_time??""),numbers};
  const old=byTime.get(timestamp);
  if(old&&(old.drawNumber!==drawNumber||old.numbers.join(",")!==numbers.join(",")))conflicts.add(timestamp);else byTime.set(timestamp,draw);
 }
 return [...byTime.entries()].filter(([timestamp])=>!conflicts.has(timestamp)).sort(([a],[b])=>b-a).map(([,draw])=>draw);
}
export function quickDrawSourceStatus(latestDrawDate,now=Date.now()){
 const latest=Date.parse(latestDrawDate??"");
 if(!Number.isFinite(latest))return "unavailable";
 return now-latest<=8*60000?"recent-archive-result":"delayed-archive";
}
export async function fetchQuickDrawArchive({signal,limit=500,fetchImpl=globalThis.fetch,now=()=>Date.now()}={}){
 if(typeof fetchImpl!=="function")throw new Error("Official archive fetch unavailable");
 const params=new URLSearchParams({"$select":"draw_date,draw_number,draw_time,winning_numbers","$order":"draw_date DESC,draw_number DESC","$limit":String(Math.max(10,Math.min(500,Math.trunc(Number(limit)||500))))});
 const response=await fetchImpl(QUICKDRAW_ARCHIVE_URL+"?"+params.toString(),{headers:{Accept:"application/json"},cache:"no-store",credentials:"omit",signal});
 if(!response.ok)throw new Error("NY Open Data returned HTTP "+response.status);
 const rows=await response.json(),checkedAtMs=Number(now()),draws=parseQuickDrawRows(rows,checkedAtMs);
 if(!draws.length)throw new Error("No verified timestamped Quick Draw results returned");
 const checkedAt=new Date(checkedAtMs).toISOString(),latestDrawDate=draws[0].timestamp;
 return {provider:"New York State Open Data",source:"NY Lottery Quick Draw winning numbers archive",sourceUrl:QUICKDRAW_SOURCE_URL,
   officialBoardUrl:QUICKDRAW_OFFICIAL_BOARD_URL,publicationCadence:"daily",sourceStatus:quickDrawSourceStatus(latestDrawDate,checkedAtMs),
   updatedAt:checkedAt,checkedAt,latestDrawDate,latestDraws:draws.slice(0,10),modelDraws:draws.slice(0,500),
   note:"Official archive posts daily and may be delayed. For the actual current live drawing open the official New York Lottery board."};
}
