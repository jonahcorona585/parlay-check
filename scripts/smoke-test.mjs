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
  if (!js || !css) fail("Built JavaScript or CSS bundle is missing.");
  if (js && css) {
    const [bundle, styles] = await Promise.all([
      readFile(join("dist/assets", js), "utf8"),
      readFile(join("dist/assets", css), "utf8")
    ]);
    for (const label of ["DraftKings Showdown", "NEW YORK QUICK DRAW", "Automatic player-cost estimates", "Using automatic estimates; no official slate CSV imported.", "Every upcoming game", "Compared ", "bookCount", "Moneyline consensus", "L5", "FRESH SPORTSBOOK MARKET CONSENSUS", "ESPN RECENT-GAME MODEL", "Average no-vig market probability"]) {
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
  const appBundle = js ? await readFile(join("dist/assets", js), "utf8") : "";
  if (!appBundle.includes("5 legs") || !appBundle.includes("10 legs") || !appBundle.includes("15 legs") || !appBundle.includes("20 legs")) fail("Parlay leg-count selector is missing one of its supported sizes.");
  if (!Array.isArray(ledger.bets) || !Array.isArray(ledger.liveBets)) fail("Ledger JSON is missing pregame/live bet arrays.");
  if (!Array.isArray(dfs.sports?.basketball_nba) || !Array.isArray(dfs.sports?.football_nfl)) fail("DFS snapshot is missing NBA or NFL projection arrays.");
  if (!String(dfs.historyProjectionProvider??"").includes("ESPN recent game logs")) fail("DraftKings fantasy-point projections are not being built from ESPN player history.");
  for (const sport of ["basketball_nba", "football_nfl"]) {
    if (!(dfs.sports[sport]??[]).some(row => row.sampleSize >= 6 && row.method === "ESPN recent game logs with DraftKings fantasy scoring")) fail("No valid history-based DraftKings fantasy projections are published for " + sport + ".");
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
  if (!Array.isArray(quick.leaders)) fail("Quick Draw JSON is missing its leaders array.");
  if (!Array.isArray(quick.latestDraws) || quick.latestDraws.length < 10) fail("Quick Draw is missing the ten latest published results.");
  if (!playerLogs.players || !playerLogs.players.basketball_nba || !playerLogs.players.football_nfl) fail("ESPN player game-log cache is missing sport buckets.");
  let modeledProps = 0;
  for (const sport of ["basketball_nba", "football_nfl"]) {
    if (!Array.isArray(props.sports?.[sport]?.props)) fail("ParlayAPI snapshot is missing " + sport + " props.");
    for (const prop of props.sports[sport].props) {
      if (prop.bookCount < 1 || Math.abs(prop.price) > 500 || prop.maxAgeSeconds > 900) fail("Market props include an invalid source count, extreme price, or stale quote.");
      if (prop.period && prop.period !== "FULL") fail("Market props include a non-full-game period.");
      if (prop.bookCount === 1 && !String(prop.probabilitySource).includes("single-book")) fail("Single-book market props are not explicitly labeled.");
      if (prop.model) {
        modeledProps++;
        if (prop.model.sampleSize < 6 || prop.model.probability < 0 || prop.model.probability > 1 || Math.abs(prop.model.price) > 500 || !prop.model.bookmaker) fail("ESPN model contains an invalid sample, probability, or price.");
        for (const window of ["hit5", "hit10", "hit20"]) {
          const record = prop.model[window];
          if (record && (record.hits < 0 || record.total < 0 || record.hits > record.total || (record.rate !== null && (record.rate < 0 || record.rate > 1)))) fail("ESPN model contains an invalid recent hit record.");
        }
      }
    }
  }
  for (const sport of ["basketball_nba", "football_nfl"]) {
    const upcoming = (props.sports[sport].props ?? []).filter(prop => prop.model && Date.parse(prop.commenceTime) > Date.now() && Date.parse(prop.commenceTime) <= Date.now() + 48 * 60 * 60 * 1000);
    const uniquePlayers = new Set(upcoming.map(prop => String(prop.player).split("(")[0].toLowerCase().replace(/[^a-z0-9]/g, "")));
    if (uniquePlayers.size < 10) fail("History-based " + sport + " parlay pool has fewer than 10 distinct upcoming players.");
  }
  console.log("Production smoke test passed:", {
    jsBundle: js, cssBundle: css,
    pregameBets: ledger.bets.length, liveBets: ledger.liveBets.length,
    nbaProjections: dfs.sports.basketball_nba.length,
    nflProjections: dfs.sports.football_nfl.length,
    nbaGames: dfs.research?.sports?.basketball_nba?.events?.length ?? 0,
    nflGames: dfs.research?.sports?.football_nfl?.events?.length ?? 0,
    quickDrawLeaders: quick.leaders.length,
    nbaMarketProps: props.sports.basketball_nba.props.length,
    nflMarketProps: props.sports.football_nfl.props.length,
    nflMarketStatus: props.sports.football_nfl.status,
    modeledProps,
    cachedEspnPlayers: Object.values(playerLogs.players).reduce((sum, bucket) => sum + Object.keys(bucket).length, 0)
  });
} catch (error) {
  fail(error.message);
}
