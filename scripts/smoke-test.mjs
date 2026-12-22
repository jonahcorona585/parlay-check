import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const fail = message => { console.error("SMOKE TEST FAILED:", message); process.exitCode = 1; };
const readJson = async path => JSON.parse(await readFile(path, "utf8"));

try {
  const html = await readFile("dist/index.html", "utf8");
  if (!html.includes("./assets/")) fail("Vite output does not use relative asset paths for GitHub Pages.");
  const assets = await readdir("dist/assets");
  const js = assets.find(name => name.endsWith(".js"));
  const css = assets.find(name => name.endsWith(".css"));
  const appBundle = js ? await readFile(join("dist/assets", js), "utf8") : "";
  if (!js || !css) fail("Built JavaScript or CSS bundle is missing.");
  if (js && css) {
    const [bundle, styles] = await Promise.all([
      readFile(join("dist/assets", js), "utf8"),
      readFile(join("dist/assets", css), "utf8")
    ]);
    for (const label of ["DraftKings Showdown", "NEW YORK QUICK DRAW", "Automatic player-cost estimates", "Using automatic estimates; no official slate CSV imported.", "Every upcoming game", "Compared ", "bookCount", "Moneyline consensus", "L5", "estimated prop lines", "ESPN RECENT-GAME MODEL", "Model fair odds", "HISTORY-BASED GAME BUILDERS", "10-leg parlays by game"]) {
      if (!bundle.includes(label)) fail("Built app is missing expected interface section: " + label);
    }
    if (/Choose a service|Select a provider|Upload a DraftKings CSV/i.test(bundle)) {
      fail("Showdown optimizer still contains a manual provider or CSV selection prompt.");
    }
    if (!styles.includes("#39e75f")) fail("Bright-green live card styling is missing from the production CSS.");
  }

  const [ledger, dfs, quick, props, playerLogs, engine] = await Promise.all([
    readJson("dist/data/ledger.json"),
    readJson("dist/data/dfs-projections.json"),
    readJson("dist/data/quickdraw.json"),
    readJson("dist/data/player-props.json"),
    readJson("dist/data/player-game-logs.json"),
    readFile("scripts/engine.mjs", "utf8")
  ]);
  if (!engine.includes("quotaBlockedToday") || !engine.includes("!sport.skipped")) fail("Quota history does not distinguish real provider 429s from synthetic pause records.");
  if (!engine.includes("slice(0,10)!==utcDate")) fail("Sports provider quota pause does not reset on the next UTC day.");
  if (!engine.includes("MAX_PLAYER_GAME_LOG_REQUESTS_PER_RUN=30")) fail("Player-history research budget is too small to build a multi-leg candidate pool.");
  if (!engine.includes("MAX_PROPLINE_REQUESTS_PER_RUN=40") || !engine.includes("MAX_PROPLINE_REQUESTS_PER_DAY=100")) fail("Sports provider safety budgets are not configured as expected.");
  if (!engine.includes("providerUsedReported") || !engine.includes("providerResetAt")) fail("Provider quota diagnostics are not persisted.");
  if (!engine.includes("availableLegs.length<10") || !engine.includes("defaultLegCount:10")) fail("Pregame/live engines are not enforcing the ten-leg default.");
  if (!appBundle.includes("LAST 30 DAYS") || !appBundle.includes("TOP 5 NUMBERS ONLY") || appBundle.includes("365-DAY DRAW HISTORY")) fail("Quick Draw tab is not restricted to its 30-day top-five view.");
  if (!appBundle.includes("Automatic player-cost estimates") || !appBundle.includes("recent DraftKings fantasy-point production")) fail("Captain Mode does not explain its history-based salary estimates.");
  if (!appBundle.includes("history-estimated parlay")) fail("Player-prop parlay builder is missing the historical projection mode.");
  if (!appBundle.includes("history-estimated parlay") || appBundle.includes("15 legs") || appBundle.includes("20 legs")) fail("Parlay Builder must generate a fixed ten-leg parlay without an adjustable leg-count selector.");
  if (!appBundle.includes("This affects live sportsbook quotes only") || !appBundle.includes("Player-history model feed unavailable")) fail("Historical parlay generation is still presented as dependent on sportsbook feed status.");
  const appSource = await readFile("src/App.jsx", "utf8");
  if (!appSource.includes("function HistoryGameParlays") || !appSource.includes("<HistoryGameParlays propsData={propsFeed}")) fail("Main-page game parlays must render directly from ESPN history props, not the sportsbook ledger.");
  if (!appSource.includes("const historyModelReady=") || !appSource.includes("propsData?.modelProvider") || !appSource.includes("source?.estimatedLines===true") || !appSource.includes("history-estimated")) fail("Featured parlays must use the ESPN player-history model exclusively.");
  if (!Array.isArray(ledger.bets) || !Array.isArray(ledger.liveBets)) fail("Ledger JSON is missing pregame/live bet arrays.");
  if (!Array.isArray(dfs.sports?.basketball_nba) || !Array.isArray(dfs.sports?.football_nfl)) fail("DFS snapshot is missing NBA or NFL projection arrays.");
  if (!String(dfs.historyProjectionProvider??"").includes("ESPN recent game logs")) fail("DraftKings fantasy-point projections are not being built from ESPN player history.");
  for (const sport of ["basketball_nba", "football_nfl"]) {
    if (!(dfs.sports[sport]??[]).some(row => row.sampleSize >= 6 && row.method === "ESPN recent game logs with DraftKings fantasy scoring")) fail("No valid history-based DraftKings fantasy projections are published for " + sport + ".");
  }
  const normalizePlayer = value => String(value??"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g,"");
  const estimatedSalary = (player,sport) => {
    const position=String(player.position??"").toUpperCase(),projection=Number(player.projection);
    const l5=Number(player.last5),l10=Number(player.last10),l20=Number(player.last20);
    const blended=[l5,l10,l20].every(Number.isFinite)?.65*projection+.25*l10+.10*l20:projection;
    let base,rate;
    if(sport==="NBA"){base=2500;rate=position==="C"?172:position==="G"?166:164;}
    else if(position==="QB"){base=4000;rate=142;}
    else if(position==="RB"){base=2800;rate=190;}
    else if(position==="WR"){base=2800;rate=178;}
    else if(position==="TE"){base=2500;rate=172;}
    else{base=2500;rate=145;}
    return Math.max(sport==="NBA"?3000:2500,Math.min(sport==="NBA"?12000:10000,Math.round((base+rate*blended)/100)*100));
  };
  const hasCaptainLineup = sportKey => {
    const sport=sportKey==="basketball_nba"?"NBA":"NFL";
    const projections=new Map((dfs.sports?.[sportKey]??[]).map(row=>[normalizePlayer(row.name),row]));
    const events=(dfs.research?.sports?.[sportKey]?.events??[]).filter(event=>Date.parse(event.commence_time)>Date.now()&&Date.parse(event.commence_time)<=Date.now()+7*24*60*60*1000);
    const unavailable=new Set((dfs.research?.sports?.[sportKey]?.injuries??[]).filter(row=>["out","inactive","suspended"].includes(String(row.official_status??row.status??"").toLowerCase())).map(row=>normalizePlayer(row.player_name??row.name)));
    for(const event of events){
      const teams=new Set([normalizePlayer(event.home_team),normalizePlayer(event.away_team)]);
      const pool=(dfs.research?.sports?.[sportKey]?.rosters??[]).filter(row=>teams.has(normalizePlayer(row.team))&&!unavailable.has(normalizePlayer(row.name??row.player_name))).map(row=>{
        const model=projections.get(normalizePlayer(row.name??row.player_name));
        return model&&Number(model.projection)>0?{...model,name:row.name??row.player_name,team:row.team,position:row.position,salary:estimatedSalary({...model,position:row.position},sport)}:null;
      }).filter(Boolean);
      const ranked=pool.sort((a,b)=>Number(b.projection)-Number(a.projection));
      const candidates=new Map(ranked.slice(0,24).map(player=>[normalizePlayer(player.name),player]));
      for(const player of [...ranked].sort((a,b)=>a.salary-b.salary).slice(0,6))candidates.set(normalizePlayer(player.name),player);
      const players=[...candidates.values()];
      for(const captain of players){
        const flex=players.filter(player=>normalizePlayer(player.name)!==normalizePlayer(captain.name)).sort((a,b)=>Number(b.projection)-Number(a.projection));
        const chosen=[];
        const search=(start,spent,opponent)=>{
          if(chosen.length===5)return opponent&&spent<=50000;
          const needed=5-chosen.length;
          for(let index=start;index<=flex.length-needed;index++){
            const player=flex[index],next=spent+player.salary;
            if(next>50000)continue;
            chosen.push(player);
            if(search(index+1,next,opponent||normalizePlayer(player.team)!==normalizePlayer(captain.team)))return true;
            chosen.pop();
          }
          return false;
        };
        if(search(0,captain.salary*1.5,false))return true;
      }
    }
    return false;
  };
  for (const sport of ["basketball_nba", "football_nfl"]) {
    if (!hasCaptainLineup(sport)) fail("Captain Mode cannot build a valid six-player " + sport + " lineup under the estimated $50,000 salary cap.");
  }
  for (const sport of ["basketball_nba", "football_nfl"]) {
    if (!Array.isArray(dfs.research?.sports?.[sport]?.events) || dfs.research.sports[sport].events.length === 0) {
      fail("Automatic Showdown game discovery has no published " + sport + " schedule.");
    }
    const research = dfs.research?.sports?.[sport];
    if (research && Object.keys(research).length && (!Array.isArray(research.events) || !Array.isArray(research.lineups) || !Array.isArray(research.injuries))) {
      console.warn("Automatic " + sport + " research is awaiting its first complete schedule refresh.");
    }
  }
  if (quick.windowDays !== 30) fail("Quick Draw frequency analysis must cover the trailing 30 days.");
  if (!Array.isArray(quick.leaders) || quick.leaders.length !== 5) fail("Quick Draw must publish exactly five frequency leaders.");
  if (quick.leaders.some((row,i) => !Number.isInteger(row.number) || row.number < 1 || row.number > 80 || !Number.isFinite(Number(row.draws)) || (i > 0 && Number(quick.leaders[i-1].draws) < Number(row.draws)))) fail("Quick Draw top-five rankings are malformed or not sorted by appearance count.");
  if (!Array.isArray(quick.latestDraws) || quick.latestDraws.length < 10) fail("Quick Draw source snapshot is missing the ten latest published results.");
  if (!playerLogs.players || !playerLogs.players.basketball_nba || !playerLogs.players.football_nfl) fail("ESPN player game-log cache is missing sport buckets.");
  let modeledProps = 0;
  const historyPropCounts = {};
  for (const sport of ["basketball_nba", "football_nfl"]) {
    const rows = props.sports?.[sport]?.props;
    if (!Array.isArray(rows)) { fail("Player-prop data is missing " + sport + "."); continue; }
    if (props.sports[sport].status !== "history-estimated" || props.sports[sport].estimatedLines !== true) {
      console.warn("History-based " + sport + " props are awaiting the next autonomous model refresh.");
      continue;
    }
    for (const prop of rows) {
      if (!prop.estimatedLine || !prop.model || prop.model.sampleSize < 8 || !Number.isFinite(Number(prop.point)) || !Number.isFinite(Number(prop.model.probability)) || prop.model.probability < .5 || prop.model.probability > .95 || !Number.isFinite(Number(prop.model.price)) || Math.abs(prop.model.price) > 1000 || prop.model.bookmaker !== "Model fair odds") fail("History-estimated prop contains an invalid line, probability, sample, or fair price.");
      if (prop.period && prop.period !== "FULL") fail("History-estimated props include a non-full-game period.");
      for (const window of ["hit5", "hit10", "hit20"]) {
        const record = prop.model[window];
        if (record && (record.hits < 0 || record.total < 0 || record.hits > record.total || (record.rate !== null && (record.rate < 0 || record.rate > 1)))) fail("ESPN model contains an invalid recent hit record.");
      }
      modeledProps++;
    }
    const upcoming = rows.filter(prop => prop.model && Date.parse(prop.commenceTime) > Date.now() && Date.parse(prop.commenceTime) <= Date.now() + 7 * 24 * 60 * 60 * 1000);
    const uniquePlayers = new Set(upcoming.map(prop => String(prop.player).toLowerCase().replace(/\\s*\\([a-z]{2,3}\\)\\s*$/i, "").replace(/[^a-z0-9]/g, "")));
    if (uniquePlayers.size < 10) fail("History-based " + sport + " parlay pool has fewer than 10 distinct upcoming players.");
    historyPropCounts[sport] = {props:rows.length,upcoming:upcoming.length,uniquePlayers:uniquePlayers.size};
    const byEvent = new Map();
    for (const prop of upcoming.filter(p => p.model && Number(p.model.probability) >= .52 && Number.isFinite(Number(p.model.price)) && Math.abs(Number(p.model.price)) <= 1000)) {
      const id = String(prop.eventId ?? [prop.awayTeam, prop.homeTeam, prop.commenceTime].join("|"));
      if (!byEvent.has(id)) byEvent.set(id, []);
      byEvent.get(id).push(prop);
    }
    const perGameLegCounts = {};
    for (const [eventId, eventProps] of byEvent) {
      const sorted = [...eventProps].sort((a,b) => Number(b.model.probability)-Number(a.model.probability) || Number(b.model.sampleSize)-Number(a.model.sampleSize));
      const chosen = [], playerCounts = new Map(), usedMarkets = new Set();
      for (let pass=0; pass<3 && chosen.length<10; pass++) for (const prop of sorted) {
        if (chosen.length >= 10) break;
        const player = String(prop.player??"").toLowerCase().replace(/[^a-z0-9]/g,"");
        const marketKey = player + "|" + String(prop.market??"");
        const count = playerCounts.get(player) ?? 0;
        if (!player || count > pass || count >= 3 || usedMarkets.has(marketKey)) continue;
        chosen.push(prop); playerCounts.set(player,count+1); usedMarkets.add(marketKey);
      }
      perGameLegCounts[eventId] = chosen.length;
      if (chosen.length !== 10) fail("Main-page " + sport + " game parlay does not generate exactly ten researched legs for event " + eventId + " (built " + chosen.length + ").");
    }
    if (!byEvent.size) fail("Main-page " + sport + " history model has no upcoming game groups.");
    historyPropCounts[sport].perGameLegCounts = perGameLegCounts;
  }
  console.log("Production smoke test passed:", {
    jsBundle: js, cssBundle: css,
    pregameBets: ledger.bets.length, liveBets: ledger.liveBets.length,
    nbaProjections: dfs.sports.basketball_nba.length,
    nflProjections: dfs.sports.football_nfl.length,
    nbaGames: dfs.research?.sports?.basketball_nba?.events?.length ?? 0,
    nflGames: dfs.research?.sports?.football_nfl?.events?.length ?? 0,
    quickDrawLeaders: quick.leaders.length,
    nbaHistoryProps: props.sports.basketball_nba.props.length,
    nflHistoryProps: props.sports.football_nfl.props.length,
    historyPropCounts,
    modeledProps,
    cachedEspnPlayers: Object.values(playerLogs.players).reduce((sum, bucket) => sum + Object.keys(bucket).length, 0)
  });
} catch (error) {
  fail(error.message);
}
