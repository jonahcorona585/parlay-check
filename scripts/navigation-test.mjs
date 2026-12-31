import assert from "node:assert/strict";
import { readRoute, routeHash } from "../src/navigation.js";

for (const page of ["home", "nba", "nfl", "prizepicks", "showdown", "quickdraw", "wallet"]) {
  assert.deepEqual(readRoute(routeHash(page)), { page, game: "" });
}
assert.deepEqual(readRoute(routeHash("nba", "401234?&/")), { page: "nba", game: "401234?&/" });
assert.deepEqual(readRoute("#/wallet?game=123"), { page: "wallet", game: "" });
assert.deepEqual(readRoute("#/unknown"), { page: "home", game: "" });
assert.deepEqual(readRoute(""), { page: "home", game: "" });
assert.equal(routeHash("https://example.com"), "#/home");
console.log("Navigation route checks passed.");
