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
  const playerCounts = new Map();
  const usedIds = new Set();

  // First pass: one forecast per player. Second/third passes only fill remaining slots.
  for (let pass = 0; pass < 3 && chosen.length < 10; pass += 1) {
    for (const prop of sorted) {
      if (chosen.length === 10) break;
      const player = normalizePlayerName(prop.player);
      const id = String(prop.id);
      const count = playerCounts.get(player) ?? 0;
      if (!player || usedIds.has(id) || count !== pass) continue;
      chosen.push(prop);
      usedIds.add(id);
      playerCounts.set(player, count + 1);
    }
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
