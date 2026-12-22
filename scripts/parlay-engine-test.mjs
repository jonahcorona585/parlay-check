import assert from "node:assert/strict";
import { buildGameParlays, chooseTenLegs, normalizePlayerName, simulateGameParlay } from "../src/parlay-engine.js";

const now = Date.parse("2026-12-21T12:00:00Z");
const props = Array.from({ length: 14 }, (_, index) => ({
  id: "p" + index, sportKey: "basketball_nba", eventId: "game-1",
  player: "Player " + Math.floor(index / 2), point: 10.5,
  price: -110, probability: 0.62,
  commenceTime: "2026-12-22T01:00:00Z",
  homeTeam: "Boston Celtics", awayTeam: "Portland Trail Blazers",
  model: { probability: 0.62 - index / 1000, price: -110, sampleSize: 12 }
}));
// Add ten genuinely distinct players so the builder can fill all ten slots.
const uniqueProps = Array.from({ length: 12 }, (_, index) => ({
  id: "unique-" + index, sportKey: "basketball_nba", eventId: "game-1",
  player: "Distinct Player " + index, point: 10.5, price: -110, probability: 0.62,
  commenceTime: "2026-12-22T01:00:00Z", homeTeam: "Boston Celtics",
  awayTeam: "Portland Trail Blazers",
  model: { probability: 0.62 - index / 1000, price: -110, sampleSize: 12 }
}));
const chosen = chooseTenLegs(uniqueProps, now);
assert.equal(chosen.length, 10, "builder must make exactly ten legs when ten distinct valid players exist");
assert.equal(new Set(chosen.map(p => p.id)).size, 10, "no duplicated prop ids");
assert.equal(new Set(chosen.map(p => normalizePlayerName(p.player))).size, 10, "no player may appear twice in one game parlay");
assert.ok(chosen.every(p => Number.isFinite(p.model.probability)), "every leg has a probability");
assert.equal(normalizePlayerName("Kenneth Walker III"), normalizePlayerName("Kenneth Walker"), "suffix variants normalize to one player");

const duplicateMarkets = [
  { ...uniqueProps[0], id: "same-player-points", player: "Kenneth Walker III", model: { ...uniqueProps[0].model, probability: 0.9 } },
  { ...uniqueProps[1], id: "same-player-rush", player: "Kenneth Walker", model: { ...uniqueProps[1].model, probability: 0.8 } },
  { ...uniqueProps[2], id: "another-player", player: "Kenneth Walker Jr.", model: { ...uniqueProps[2].model, probability: 0.7 } }
];
const duplicateChosen = chooseTenLegs(duplicateMarkets, now);
assert.equal(duplicateChosen.length, 1, "suffix and market variants of one player must collapse to one leg");

const games = buildGameParlays({
  sportKey: "basketball_nba", now,
  events: [{ id: "game-1", home_team: "Boston Celtics", away_team: "Portland Trail Blazers", commence_time: "2026-12-22T01:00:00Z" }],
  props: uniqueProps
});
assert.equal(games.length, 1);
assert.equal(games[0].legs.length, 10);
assert.equal(games[0].complete, true);
assert.equal(new Set(games[0].legs.map(p => normalizePlayerName(p.player))).size, 10);

const tooFew = buildGameParlays({
  sportKey: "basketball_nba", now,
  events: [{ id: "game-2", home_team: "A", away_team: "B", commence_time: "2026-12-22T01:00:00Z" }],
  props: props.slice(0, 4).map(p => ({ ...p, eventId: "game-2" }))
});
assert.equal(tooFew[0].complete, false, "incomplete games must be reported, never padded");
assert.equal(tooFew[0].legs.length, 2, "duplicate players must not be used to pad an incomplete parlay");
console.log("Parlay engine tests passed: exact 10-leg build, one leg per player, suffix-variant deduplication, incomplete-game handling.");

const simulated = simulateGameParlay(games[0], 5);
assert.equal(simulated.runs, 5, "each game simulation must run five trials");
assert.ok(simulated.wins >= 0 && simulated.wins <= 5, "simulated wins must be within five trials");
assert.ok(simulated.simulatedProbability > 0 && simulated.simulatedProbability < 1, "smoothed simulation probability must be finite");
assert.ok(simulated.researchProbability > 0 && simulated.researchProbability < 1, "research probability must be finite");
assert.equal(simulateGameParlay(games[0], 5).wins, simulated.wins, "simulation must be reproducible for the same game inputs");
assert.equal(simulateGameParlay({ ...games[0], complete: false }, 5).simulatedOdds, null, "incomplete games must not receive simulated odds");
console.log("Five-run game simulation tests passed.");
