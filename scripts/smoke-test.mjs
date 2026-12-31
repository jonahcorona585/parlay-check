import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { buildGameParlays, buildPrizePicksEntry, resolvePrizePicksEvents } from "../src/parlay-engine.js";

const fail = message => { throw new Error(message); };
const readJson = async path => JSON.parse(await readFile(path, "utf8"));

try {
  const html = await readFile("dist/index.html", "utf8");
  if (!html.includes("./assets/")) fail("Built site does not use relative GitHub Pages asset paths.");
  const assets = await readdir("dist/assets");
  const js = assets.find(name => name.endsWith(".js"));
  const css = assets.find(name => name.endsWith(".css"));
  if (!js || !css) fail("Production JavaScript or CSS bundle is missing.");
  const [bundle, styles] = await Promise.all([
    readFile(join("dist/assets", js), "utf8"),
    readFile(join("dist/assets", css), "utf8")
  ]);

  for (const required of [
    "NBA", "NFL", "Quick Draw", "DAILY PLAYER PROJECTIONS", "verified recent role", "projection-top-line", "projection-player-photo", "projection-top-accuracy", "ROSTER PLAYERS", "WITH PROJECTIONS",
    "Parlay builder", "Game board", "Research navigation", "AI QuickDraw predictions", "Check a live line", "Alternate lines have no calibrated model probability", "In-game combinations", "Live feed unavailable",
    "Last 10 QuickDraw results", "LATEST OFFICIAL DRAW", "NEW NUMBERS"
  ]) {
    if (!bundle.includes(required)) fail("Production bundle is missing: " + required);
  }
  if (!bundle.includes("DraftKings Showdown") || !bundle.includes("PrizePicks Builder") || !bundle.includes("Paper wallet")) {
    fail("Research workspace navigation is missing.");
  }
  if (!styles.includes(".pq-lobby") || !styles.includes(".pq-nav") || !styles.includes(".pq-game") || !styles.includes(".projection-players") || !styles.includes(".projection-top-line") || !styles.includes(".quickdraw-native-board")) {
    fail("Research lobby, player projection, or preserved QuickDraw styles are missing.");
  }
  if (bundle.includes("ledger.json") || bundle.includes("ledger?.bets")) {
    fail("Legacy sportsbook-ledger dependency remains in the rebuilt UI.");
  }

  const [dfs, quick, props, playerLogs, statpad, predictionHistory] = await Promise.all([
    readJson("dist/data/dfs-projections.json"),
    readJson("dist/data/quickdraw.json"),
    readJson("dist/data/player-props.json"),
    readJson("dist/data/player-game-logs.json"),
    readJson("dist/data/statpad-live.json"),
    readJson("dist/data/prediction-history.json")
  ]);
  const [clientProps, clientSchedule, clientHistory] = await Promise.all([
    readJson("dist/data/client-props.json"), readJson("dist/data/client-schedule.json"), readJson("dist/data/client-history.json")
  ]);
  if (clientProps.modelGeneratedAt !== props.modelGeneratedAt ||
      !clientSchedule.research?.sports || !Array.isArray(clientHistory.predictions)) {
    fail("Compact browser snapshots are missing or do not match the published research.");
  }
  for (const key of ["basketball_nba", "football_nfl"]) {
    if ((clientProps.sports?.[key]?.props ?? []).length !== (props.sports?.[key]?.props ?? []).length ||
        (clientSchedule.research.sports?.[key]?.events ?? []).length !== (dfs.research?.sports?.[key]?.events ?? []).length) {
      fail("Compact browser snapshot differs from source for " + key);
    }
  }
  if (!Array.isArray(predictionHistory.predictions) ||
      !predictionHistory.summary?.sports?.football_nfl ||
      !predictionHistory.summary?.sports?.basketball_nba) {
    fail("Persistent NFL/NBA prediction-history and calibration ledger is missing.");
  }
  const validLeaders = Array.isArray(quick.leaders) && quick.leaders.length === 4 &&
    quick.leaders.every(item => Number.isInteger(Number(item.number)) && Number(item.number) >= 1 && Number(item.number) <= 80);
  const validRecentResults = Array.isArray(quick.latestDraws) && quick.latestDraws.length === 10 && quick.latestDraws.every(draw => Array.isArray(draw.numbers) && draw.numbers.length === 20 && draw.numbers.every(number => Number.isInteger(number) && number >= 1 && number <= 80));
  if (!validLeaders && !validRecentResults) fail("Quick Draw needs four valid frequency leaders or ten recent verified results.");
  const qdPredictions=quick.serverLedger?.predictions;
  if(!Array.isArray(qdPredictions)||!qdPredictions.length||
    new Set(qdPredictions.map(row=>row.targetTimestamp)).size!==qdPredictions.length||
    qdPredictions.some(row=>!Array.isArray(row.numbers)||row.numbers.length!==5||new Set(row.numbers).size!==5||
      row.numbers.some(n=>!Number.isInteger(n)||n<1||n>80)||!(Date.parse(row.createdAt)<Date.parse(row.targetTimestamp)))) {
    fail("Quick Draw must publish a unique five-number, pre-draw prediction ledger.");
  }
  if(!qdPredictions.some(row=>Date.parse(row.targetTimestamp)>Date.now()))fail("Quick Draw has no pre-registered upcoming prediction.");
  if(quick.publicationCadence!=="daily"||!String(quick.officialBoardUrl??"").includes("nylottery.ny.gov"))fail("Quick Draw archive cadence/live-board attribution is missing.");
  if (Array.isArray(quick.latestDraws) && quick.latestDraws.length && !validRecentResults) fail("Quick Draw recent-result snapshot contains malformed results.");
  if (quick.windowHours !== 1 || Number(quick.totalDraws) < 1) {
    fail("Quick Draw must contain four leaders ranked from the available draws in the latest one-hour window.");
  }
  if (!playerLogs.players?.basketball_nba || !playerLogs.players?.football_nfl) {
    fail("ESPN game-log cache is missing an NFL or NBA bucket.");
  }
  if (!String(props.modelProvider ?? "").includes("ESPN")) {
    fail("ESPN is not identified as the primary no-key projection source.");
  }
  if (statpad.provider !== "Statpad" || !statpad.status) {
    fail("Statpad feed status is missing; optional feed failures must be visible and non-fatal.");
  }

  const easternDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const tonightSummary = {};
  for (const sportKey of ["football_nfl", "basketball_nba"]) {
    const events = dfs.research?.sports?.[sportKey]?.events ?? [];
    const tonight = events.filter(event => {
      const start = new Date(event.commence_time ?? "");
      if (!Number.isFinite(start.getTime())) return false;
      const day = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(start);
      return start.getTime()>Date.now()&&start.getTime()<=Date.now()+7*86400000&&!/FINAL|CANCEL|POSTPONED/i.test(String(event.status ?? ""));
    });
    tonightSummary[sportKey] = tonight.length;
  }
  if (!Object.values(tonightSummary).some(count => count > 0)) {
    console.warn("No upcoming games are available in the published schedule.");
  }

  const summary = {};
  const prizePicksSchedule = dfs.research?.sports ?? {};
  for (const sportKey of ["football_nfl", "basketball_nba"]) {
    const resolved = resolvePrizePicksEvents(prizePicksSchedule, sportKey);
    const expected = prizePicksSchedule?.[sportKey]?.events ?? [];
    if (!Array.isArray(resolved) || resolved.length !== expected.length) {
      fail("PrizePicks " + sportKey + " tab cannot resolve its nested ESPN schedule events.");
    }
    const todaysGames = resolved.filter(event => {
      const start = Date.parse(event.commence_time ?? event.commenceTime ?? "");
      return Number.isFinite(start) && new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date(start)) === easternDay;
    });
    const propsForSport = props.sports?.[sportKey]?.props ?? [];
    const completeToday = todaysGames.filter(game => {
      const gameStart = Date.parse(game.commence_time ?? game.commenceTime ?? "");
      const matching = propsForSport.filter(prop => String(prop.eventId) === String(game.id ?? game.espnId));
      return buildPrizePicksEntry(matching, sportKey, gameStart - 1, 6).complete;
    }).length;
    summary[sportKey + "PrizePicks"] = { todaysGames: todaysGames.length, completeSixPickEntries: completeToday };
  }
  for (const sportKey of ["football_nfl", "basketball_nba"]) {
    const rows = props.sports?.[sportKey]?.props;
    const events = dfs.research?.sports?.[sportKey]?.events;
    const coverage = props.sports?.[sportKey]?.historyCoverage;
    if (!Array.isArray(rows) || !Array.isArray(events)) fail("Missing " + sportKey + " schedule or prop data.");
    if (!Array.isArray(coverage?.seasons) || coverage.seasons.length !== 5 ||
        !Number.isFinite(Number(coverage.completePercent))) {
      fail("Missing five-season history coverage diagnostics for " + sportKey + ".");
    }
    for (const prop of rows) {
      if (!prop.id || !prop.player || !Number.isFinite(Number(prop.point)) ||
          !Number.isFinite(Number(prop.model?.probability)) ||
          !Number.isFinite(Number(prop.model?.price)) ||
          Number(prop.model.probability) < 0.5 || Number(prop.model.probability) > 0.95 ||
          Number(prop.model.sampleSize) < 6) {
        fail("Invalid modeled prop in " + sportKey + ": " + (prop.id ?? "unknown"));
      }
    }

    const games = buildGameParlays({ events, props: rows, sportKey, now: Date.now() });
    const prizeEntry = buildPrizePicksEntry(rows, sportKey, Date.now(), 6);
    if (prizeEntry.legs.length > 6 ||
        new Set(prizeEntry.legs.map(leg => String(leg.player).toLowerCase().replace(/[^a-z0-9]/g, ""))).size !== prizeEntry.legs.length) {
      fail("PrizePicks " + sportKey + " entry contains duplicate players or more than six picks.");
    }
    if (prizeEntry.complete && prizeEntry.legs.length !== 6) {
      fail("A complete PrizePicks " + sportKey + " entry does not contain exactly six picks.");
    }
    if (prizeEntry.legs.some(leg => !leg.estimatedLine && !leg.model?.estimatedLine)) {
      fail("PrizePicks entry contains a line that is not marked as estimated.");
    }
    const incomplete = games.filter(game => !game.complete);
    const requireFullSlate = ["1", "true"].includes(String(process.env.REQUIRE_FULL_SLATE ?? "").toLowerCase());
    if (requireFullSlate && (!games.length || !games.some(game => game.complete))) {
      fail("No complete ten-leg parlay was generated for " + sportKey + ".");
    }
    if (requireFullSlate && incomplete.length) {
      const detail = incomplete.map(game => game.awayTeam + " @ " + game.homeTeam +
        " (" + game.legs.length + "/10 legs; " + game.availableCount + " candidates)").join("; ");
      fail(sportKey + " full-slate check failed: " + detail);
    }
    for (const game of games) {
      if (game.legs.length > 10 || new Set(game.legs.map(leg => leg.id)).size !== game.legs.length) {
        fail("A " + sportKey + " game contains duplicate or excess prop IDs.");
      }
      if (game.complete && game.legs.length !== 10) {
        fail("A complete " + sportKey + " parlay does not contain exactly ten legs.");
      }
    }
    summary[sportKey] = {
      candidateProps: rows.length,
      upcomingGames: games.length,
      gamesWithCandidates: games.filter(game => game.availableCount > 0).length,
      completeTenLegParlays: games.filter(game => game.complete).length,
      incompleteGames: incomplete.length
    };
  }

  console.log("Production app smoke test passed:", {
    jsBundle: js, cssBundle: css, quickDrawLeaders: quick.leaders?.length ?? 0, quickDrawRecentResults: quick.latestDraws?.length ?? 0,
    statpadStatus: statpad.status, requireFullSlate: ["1", "true"].includes(String(process.env.REQUIRE_FULL_SLATE ?? "").toLowerCase()), tonightEasternGames: tonightSummary, summary
  });
} catch (error) {
  console.error("PRODUCTION SMOKE TEST FAILED:", error.message);
  process.exitCode = 1;
}

