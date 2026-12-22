import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { buildGameParlays } from "../src/parlay-engine.js";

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
  for (const required of ["ParlayIQ", "ONE BUILDER. ONE DATA PATH.", "10-LEG PARLAY", "Games in progress", "DraftKings Showdown", "Last 10 results"]) {
    if (!bundle.includes(required)) fail("Production bundle is missing: " + required);
  }
  if (!bundle.includes("Statpad live score feed") && !bundle.includes("STATPAD LIVE SCORE FEED")) {
    fail("Statpad live-feed component is missing from the production bundle.");
  }
  if (!styles.includes(".history-game-card") && !styles.includes("game-card")) {
    fail("Game-card styles are missing from the production CSS.");
  }

  const [dfs, quick, props, playerLogs] = await Promise.all([
    readJson("dist/data/dfs-projections.json"),
    readJson("dist/data/quickdraw.json"),
    readJson("dist/data/player-props.json"),
    readJson("dist/data/player-game-logs.json")
  ]);
  if (!Array.isArray(quick.latestDraws) || quick.latestDraws.length < 10) fail("Quick Draw does not contain ten recent results.");
  if (!playerLogs.players?.basketball_nba || !playerLogs.players?.football_nfl) fail("ESPN game-log cache is missing an NFL or NBA bucket.");
  if (!String(props.modelProvider ?? "").includes("ESPN")) fail("ESPN is not identified as the primary no-key projection source.");

  const summary = {};
  for (const sportKey of ["football_nfl", "basketball_nba"]) {
    const rows = props.sports?.[sportKey]?.props;
    const events = dfs.research?.sports?.[sportKey]?.events;
    if (!Array.isArray(rows) || !Array.isArray(events)) fail("Missing " + sportKey + " schedule or prop data.");
    for (const prop of rows) {
      if (!prop.id || !prop.player || !Number.isFinite(Number(prop.point)) ||
          !Number.isFinite(Number(prop.model?.probability)) ||
          !Number.isFinite(Number(prop.model?.price)) ||
          Number(prop.model.probability) < 0.5 || Number(prop.model.probability) > 0.95 ||
          prop.model.sampleSize < 8) fail("Invalid modeled prop in " + sportKey + ": " + (prop.id ?? "unknown"));
    }

    const games = buildGameParlays({ events, props: rows, sportKey, now: Date.now() });
    const gamesWithProps = games.filter(game => game.availableCount > 0);
    const complete = gamesWithProps.filter(game => game.complete);
    if (!complete.length) fail("No complete ten-leg game parlay generated for " + sportKey + ".");
    for (const game of gamesWithProps) {
      if (!game.complete) fail(sportKey + " " + game.awayTeam + " @ " + game.homeTeam +
        " has " + game.legs.length + " legs from " + game.availableCount + " candidates.");
      if (game.legs.length !== 10 || new Set(game.legs.map(leg => leg.id)).size !== 10) {
        fail("A " + sportKey + " game does not contain ten unique prop IDs.");
      }
    }
    summary[sportKey] = {
      candidates: rows.length,
      upcomingGames: games.length,
      gamesWithCandidates: gamesWithProps.length,
      completeTenLegParlays: complete.length
    };
  }

  console.log("Production app smoke test passed:", {
    jsBundle: js, cssBundle: css, quickDrawResults: quick.latestDraws.length, summary
  });
} catch (error) {
  console.error("PRODUCTION SMOKE TEST FAILED:", error.message);
  process.exitCode = 1;
}
