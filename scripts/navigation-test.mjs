import assert from "node:assert/strict";
import { readRoute, routeHash, isUpcomingGame } from "../src/navigation.js";

for (const page of ["home", "nba", "nfl", "prizepicks", "showdown", "quickdraw", "wallet"]) {
  assert.deepEqual(readRoute(routeHash(page)), { page, game: "" });
}
assert.deepEqual(readRoute(routeHash("nba", "401234?&/")), { page: "nba", game: "401234?&/" });
assert.deepEqual(readRoute("#/wallet?game=123"), { page: "wallet", game: "" });
assert.deepEqual(readRoute("#/unknown"), { page: "home", game: "" });
assert.deepEqual(readRoute(""), { page: "home", game: "" });
assert.equal(routeHash("https://example.com"), "#/home");
const now = Date.parse("2026-12-30T23:00:00Z");
const future = { commence_time: new Date(now + 3 * 86400000).toISOString(), status: "STATUS_SCHEDULED", statusState: "pre" };
assert.equal(isUpcomingGame(future, now), true, "next week's games remain reachable from the board");
assert.equal(isUpcomingGame({ ...future, status: "STATUS_POSTPONED" }, now), false);
assert.equal(isUpcomingGame({ ...future, commence_time: new Date(now - 1000).toISOString() }, now), false);
assert.equal(isUpcomingGame({ ...future, commence_time: new Date(now + 8 * 86400000).toISOString() }, now), false);
console.log("Navigation route checks passed.");
