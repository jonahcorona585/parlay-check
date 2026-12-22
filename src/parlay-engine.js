export const SPORT_CONFIG = {
  NFL: { key: "football_nfl", label: "NFL" },
  NBA: { key: "basketball_nba", label: "NBA" }
};

export function normalizePlayerName(value = "") {
  return String(value).normalize("NFKD").toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\.?$/i, "")
    .replace(/[^a-z0-9]/g, "");
}

function validProp(prop, now) {
  const start = Date.parse(prop?.commenceTime ?? "");
  const probability = Number(prop?.model?.probability ?? prop?.probability);
  return Number.isFinite(start) && start > now &&
    Number.isFinite(probability) && probability >= 0.5 && probability <= 0.95 &&
    Number.isFinite(Number(prop?.point)) &&
    Number.isFinite(Number(prop?.model?.price ?? prop?.price)) &&
    Boolean(prop?.player) && Boolean(prop?.id);
}

export function chooseTenLegs(props, now = Date.now()) {
  const sorted = (Array.isArray(props) ? props : [])
    .filter(prop => validProp(prop, now))
    .sort((a, b) =>
      Number(b.model?.probability ?? b.probability) - Number(a.model?.probability ?? a.probability) ||
      Number(b.model?.sampleSize ?? 0) - Number(a.model?.sampleSize ?? 0)
    );
  const chosen = [];
  const usedPlayers = new Set();
  const usedIds = new Set();

  // A player can contribute only one leg to a game parlay, even when the
  // source offers several markets or uses suffix variants of the same name.
  for (const prop of sorted) {
    if (chosen.length === 10) break;
    const player = normalizePlayerName(prop.player);
    const id = String(prop.id);
    if (!player || usedPlayers.has(player) || usedIds.has(id)) continue;
    chosen.push(prop);
    usedPlayers.add(player);
    usedIds.add(id);
  }
  return chosen;
}

export function buildGameParlays({ events = [], props = [], sportKey, now = Date.now() }) {
  const upcomingEvents = (Array.isArray(events) ? events : [])
    .filter(event => {
      const start = Date.parse(event.commence_time ?? event.commenceTime ?? "");
      return Number.isFinite(start) && start > now && start <= now + 7 * 86400000;
    });

  const propGroups = new Map();
  for (const prop of (Array.isArray(props) ? props : [])) {
    if (prop.sportKey && prop.sportKey !== sportKey) continue;
    if (!validProp(prop, now)) continue;
    const key = String(prop.eventId ?? [prop.awayTeam, prop.homeTeam, prop.commenceTime].join("|"));
    if (!propGroups.has(key)) propGroups.set(key, []);
    propGroups.get(key).push(prop);
  }

  const eventMap = new Map(upcomingEvents.map(event => [String(event.id ?? event.espnId), event]));
  for (const [eventId, group] of propGroups) {
    if (!eventMap.has(eventId)) {
      const first = group[0];
      eventMap.set(eventId, {
        id: eventId, home_team: first.homeTeam, away_team: first.awayTeam,
        commence_time: first.commenceTime, source: "Player-history projection feed"
      });
    }
  }

  return [...eventMap.values()].map(event => {
    const id = String(event.id ?? event.espnId);
    const matching = propGroups.get(id) ?? [];
    const legs = chooseTenLegs(matching, now);
    return {
      id,
      homeTeam: event.home_team ?? event.homeTeam ?? matching[0]?.homeTeam ?? "Home",
      awayTeam: event.away_team ?? event.awayTeam ?? matching[0]?.awayTeam ?? "Away",
      commenceTime: event.commence_time ?? event.commenceTime ?? matching[0]?.commenceTime,
      source: event.source ?? "ESPN public schedule",
      availableCount: matching.length,
      legs,
      complete: legs.length === 10
    };
  }).filter(game => game.commenceTime)
    .sort((a, b) => Date.parse(a.commenceTime) - Date.parse(b.commenceTime));
}

export function summarizeParlay(legs, stake = 5) {
  const decimal = (price) => Number(price) > 0
    ? 1 + Number(price) / 100
    : 1 + 100 / Math.abs(Number(price));
  const multiplier = legs.reduce((value, leg) => value * decimal(leg.model?.price ?? leg.price), 1);
  const probability = legs.reduce((value, leg) =>
    value * Number(leg.model?.probability ?? leg.probability), 1);
  return { payout: stake * multiplier, probability };
}


// PrizePicks-style entries are generated from the same ESPN history model.
// Lines remain estimates until a verified PrizePicks board is connected.

export function resolvePrizePicksEvents(scheduleSports, sportKey) {
  if (Array.isArray(scheduleSports)) return scheduleSports;
  const league = scheduleSports?.[sportKey];
  if (Array.isArray(league)) return league;
  if (Array.isArray(league?.events)) return league.events;
  return [];
}

export function buildPrizePicksEntry(props, sportKey, now = Date.now(), pickCount = 6) {
  const candidates = (Array.isArray(props) ? props : [])
    .filter(prop => {
      const start = Date.parse(prop?.commenceTime ?? "");
      const probability = Number(prop?.model?.probability ?? prop?.probability);
      return prop?.sportKey === sportKey &&
        Number.isFinite(start) && start > now && start <= now + 7 * 86400000 &&
        Number.isFinite(Number(prop?.point)) &&
        Number.isFinite(Number(prop?.model?.projectedStat)) &&
        Number.isFinite(probability) && probability >= 0.55 && probability <= 0.95 &&
        Number(prop?.model?.sampleSize ?? 0) >= 6 &&
        Boolean(prop?.player) && Boolean(prop?.id);
    })
    .sort((a, b) =>
      Number(b.model?.probability ?? b.probability) - Number(a.model?.probability ?? a.probability) ||
      Number(b.model?.sampleSize ?? 0) - Number(a.model?.sampleSize ?? 0)
    );
  const chosen = [];
  const usedPlayers = new Set();
  const usedIds = new Set();
  for (const prop of candidates) {
    const player = normalizePlayerName(prop.player);
    const id = String(prop.id);
    if (!player || usedPlayers.has(player) || usedIds.has(id)) continue;
    chosen.push({ ...prop, prizePicksEstimatedLine: Number(prop.point) });
    usedPlayers.add(player);
    usedIds.add(id);
    if (chosen.length === pickCount) break;
  }
  return {
    sportKey,
    pickCount,
    legs: chosen,
    complete: chosen.length === pickCount,
    candidateCount: candidates.length,
    generatedAt: new Date(now).toISOString()
  };
}


function seededRandom(seedText) {
  let seed = 2166136261;
  for (const char of String(seedText)) {
    seed ^= char.charCodeAt(0);
    seed = Math.imul(seed, 16777619);
  }
  return () => {
    seed += 0x6D2B79F5;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function americanOddsFromProbability(probability) {
  const p = Math.min(0.999, Math.max(0.001, Number(probability)));
  return Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p);
}

// 100 reproducible Monte Carlo trials by default for each game's selected ten-leg combo.
// This simulation is an experimental estimate, not a calibrated forecast.
export function simulateGameParlay(game, runs = 100) {
  const trials = Math.max(1, Math.floor(Number(runs) || 5));
  const legs = Array.isArray(game?.legs) ? game.legs : [];
  if (!game?.complete || legs.length !== 10) {
    return { runs: trials, wins: 0, simulatedProbability: null, simulatedOdds: null, researchProbability: null, researchOdds: null };
  }
  const probabilities = legs.map(leg => Number(leg.model?.probability ?? leg.probability));
  if (probabilities.some(p => !Number.isFinite(p) || p < 0 || p > 1)) {
    return { runs: trials, wins: 0, simulatedProbability: null, simulatedOdds: null, researchProbability: null, researchOdds: null };
  }
  const random = seededRandom([game.id, ...probabilities.map(p => p.toFixed(6))].join("|"));
  let wins = 0;
  for (let run = 0; run < trials; run++) {
    let allLegsHit = true;
    for (const probability of probabilities) {
      if (random() >= probability) allLegsHit = false;
    }
    if (allLegsHit) wins++;
  }
  const researchProbability = probabilities.reduce((total, p) => total * p, 1);
  // Jeffreys-style smoothing avoids impossible 0% or 100% estimates from five trials.
  const simulatedProbability = (wins + 0.5) / (trials + 1);
  return {
    runs: trials, wins,
    simulatedProbability: Number(simulatedProbability.toFixed(6)),
    simulatedOdds: americanOddsFromProbability(simulatedProbability),
    researchProbability: Number(researchProbability.toFixed(6)),
    researchOdds: americanOddsFromProbability(researchProbability)
  };
}
