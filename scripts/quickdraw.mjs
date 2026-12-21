import fs from "node:fs/promises";

const OUT="public/data/quickdraw.json";
const SOURCE="https://data.ny.gov/resource/7sqk-ycpk.json";
const PAGE_SIZE=50000;
const WINDOW_DAYS=365;
const now=()=>new Date().toISOString();

async function run(){
  await fs.mkdir("public/data",{recursive:true});
  let previous=null;
  try{previous=JSON.parse(await fs.readFile(OUT,"utf8"));}catch{}
  if(previous?.updatedAt&&Date.now()-Date.parse(previous.updatedAt)<15*60*1000){
    previous.checkedAt=now();
    delete previous.lastError;
    await fs.writeFile(OUT,JSON.stringify(previous,null,2)+"\n");
    console.log("Quick Draw source check completed; the verified frequency calculation is less than 15 minutes old.");
    return;
  }
  try{
    const start=new Date(Date.now()-WINDOW_DAYS*24*60*60*1000).toISOString();
    const startMs=Date.parse(start);
    const counts=new Map(Array.from({length:80},(_,i)=>[i+1,0]));
    let offset=0,totalDraws=0,reachedWindowEnd=false;
    for(let page=0;page<20;page++){
      const params=new URLSearchParams({
        "$select":"draw_date,winning_numbers",
        "$order":"draw_date DESC,draw_number DESC",
        "$limit":String(PAGE_SIZE),
        "$offset":String(offset)
      });
      const response=await fetch(SOURCE+"?"+params.toString(),{headers:{"Accept":"application/json"}});
      if(!response.ok){const detail=await response.text();throw new Error("NY Open Data returned HTTP "+response.status+": "+detail.slice(0,800));}
      const rows=await response.json();
      if(!Array.isArray(rows))throw new Error("Unexpected Quick Draw dataset response");
      for(const row of rows){
        const drawTime=Date.parse(row.draw_date??"");
        if(!Number.isFinite(drawTime))continue;
        if(drawTime<startMs){reachedWindowEnd=true;break;}
        const values=String(row.winning_numbers??"").match(/\d{1,2}/g)??[];
        const drawn=new Set(values.map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=80));
        if(!drawn.size)continue;
        totalDraws++;
        for(const n of drawn)counts.set(n,(counts.get(n)??0)+1);
      }
      if(reachedWindowEnd||rows.length<PAGE_SIZE)break;
      offset+=rows.length;
    }
    if(totalDraws<100)throw new Error("Too few Quick Draw records returned to calculate a reliable frequency ranking");
    const leaders=[...counts.entries()]
      .map(([number,draws])=>({number,draws,frequencyPercent:Number((100*draws/totalDraws).toFixed(2))}))
      .sort((a,b)=>b.draws-a.draws||a.number-b.number)
      .slice(0,4);
    const result={
      updatedAt:now(),
      checkedAt:now(),
      source:"New York State Open Data — Lottery Quick Draw Winning Numbers: Beginning 2013",
      sourceUrl:"https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk",
      windowDays:WINDOW_DAYS,
      windowStart:start,
      totalDraws,
      leaders,
      note:"Top four numbers by count of draws containing each number in the trailing 365-day window. Historical frequency is descriptive and does not improve the odds of a future random draw. The source dataset is updated daily; the refresh workflow checks it every 30 minutes."
    };
    await fs.writeFile(OUT,JSON.stringify(result,null,2)+"\n");
    console.log(JSON.stringify({totalDraws,leaders,updatedAt:result.updatedAt},null,2));
  }catch(error){
    if(previous){
      previous.checkedAt=now();
      previous.lastError=String(error.message??error).slice(0,240);
      await fs.writeFile(OUT,JSON.stringify(previous,null,2)+"\n");
      console.warn("Quick Draw refresh failed; retaining the previous verified dataset:",error.message);
      return;
    }
    throw error;
  }
}
run().catch(error=>{console.error(error);process.exit(1);});
