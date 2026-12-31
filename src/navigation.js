// Keep routes small and allowlisted so refresh, Back and shared links work.
const pages = new Set(["home", "nba", "nfl", "prizepicks", "showdown", "quickdraw", "wallet"]);
export function readRoute(hash = "") {
  const [path, query = ""] = String(hash).replace("#", "").replace(/^[/]/, "").split("?");
  const page = pages.has(path) ? path : "home";
  const game = ["nba", "nfl"].includes(page) ? new URLSearchParams(query).get("game") ?? "" : "";
  return { page, game };
}
export function routeHash(page, game = "") {
  const safePage = pages.has(page) ? page : "home";
  const query = ["nba", "nfl"].includes(safePage) && game ? "?" + new URLSearchParams({ game: String(game) }) : "";
  return "#/" + safePage + query;
}

// Match the board and matchup picker over the same seven-day schedule.
export function isUpcomingGame(game, now = Date.now()) {
  const start = Date.parse(game?.commence_time ?? game?.commenceTime ?? "");
  const status = String(game?.status ?? "").toUpperCase();
  return Number.isFinite(start) && start > now && start <= now + 7 * 86400000 &&
    (!status || ["STATUS_SCHEDULED", "SCHEDULED"].includes(status)) &&
    (!game?.statusState || game.statusState === "pre");
}
