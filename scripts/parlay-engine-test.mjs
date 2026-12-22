import assert from "node:assert/strict";
import { buildGameParlays, chooseTenLegs, normalizePlayerName } from "../src/parlay-engine.js";

const now = Date.parse("2026-12-21T12:00:00Z");
const props = Array.from({ length: 12 }, (_, index) => ({
  id: "p" + index, sportKey: "basketball_nba", eventId: "game-1",
  player: "Player " + Math.floor(index / 2), point: 10.5,
  price: -110, probability: 0.62,
  commenceTime: "2026-12-22T01:00:00Z",
  homeTeam: "Boston Celtics", awayTeam: "Portland Trail Blazers",
  model: { probability: 0.62 - index / 1000, price: -110, sampleSize: 12 }
}));
const chosen = chooseTenLegs(props, now);
assert.equal(chosen.length, 10, "builder must make exactly ten legs when enough valid options exist");
assert.equal(new Set(chosen.map(p => p.id)).size, 10, "no duplicated prop ids");
assert.ok(chosen.every(p => Number.isFinite(p.model.probability)), "every leg has a probability");
assert.equal(normalizePlayerName("Kenneth Walker III"), normalizePlayerName("Kenneth Walker"), "suffix variants normalize to one player");

const games = buildGameParlays({
  sportKey: "basketball_nba", now,
  events: [{ id: "game-1", home_team: "Boston Celtics", away_team: "Portland Trail Blazers", commence_time: "2026-12-22T01:00:00Z" }],
  props
});
assert.equal(games.length, 1);
assert.equal(games[0].legs.length, 10);
assert.equal(games[0].complete, true);

const tooFew = buildGameParlays({
  sportKey: "basketball_nba", now,
  events: [{ id: "game-2", home_team: "A", away_team: "B", commence_time: "2026-12-22T01:00:00Z" }],
  props: props.slice(0, 4).map(p => ({ ...p, eventId: "game-2" }))
});
assert.equal(tooFew[0].complete, false, "incomplete games must be reported, never padded");
assert.equal(tooFew[0].legs.length, 4);
console.log("Parlay engine tests passed: exact 10-leg build, unique prop IDs, duplicate player suffixes, incomplete-game handling.");
