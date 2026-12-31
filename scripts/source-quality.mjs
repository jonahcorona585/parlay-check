// Source validation for pregame research. Missing or stale feeds never imply availability.
export const SOURCE_MAX_AGE_MS = 2 * 60 * 60 * 1000;
export const LOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const teamKey = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const playerKey = value => String(value ?? "").normalize("NFKD").toLowerCase()
  .replace(/\b(jr|sr|ii|iii|iv|v)\.?$/i, "").replace(/[^a-z0-9]/g, "");

export function isFresh(timestamp, now = Date.now(), maxAge = SOURCE_MAX_AGE_MS) {
  const time = Date.parse(timestamp ?? "");
  return Number.isFinite(time) && time <= now + 60000 && now - time <= maxAge;
}

export function injurySnapshot(payload, fetchedAt) {
  const teams = payload?.injuries;
  const timestamp = payload?.timestamp;
  // ESPN's league injury feed normally includes at least 20 team groups in
  // NBA/NFL. A malformed or truncated response cannot establish availability.
  if (payload?.status !== "success" || !Array.isArray(teams) || teams.length < 20 ||
      !isFresh(timestamp, Date.parse(fetchedAt))) {
    return { status: "unavailable", fetchedAt, upstreamAt: timestamp ?? null, records: [] };
  }
  const records = teams.flatMap(team => (Array.isArray(team.injuries) ? team.injuries : []).map(item => {
    const athlete = item.athlete ?? {};
    const link = (athlete.links ?? []).find(x => /\/player\/_\/id\/\d+/.test(x.href ?? ""))?.href ?? "";
    const athleteId = String(athlete.id ?? link.match(/\/player\/_\/id\/(\d+)/)?.[1] ?? "");
    return { athleteId, playerName: athlete.displayName ?? "", team: team.displayName ?? "",
      status: String(item.status ?? "").trim(), updatedAt: item.date ?? null };
  }));
  return { status: "fresh", fetchedAt, upstreamAt: timestamp, teamCount: teams.length, records };
}

const availableStatuses = new Set(["active", "healthy", "available", "cleared"]);
export function isUnavailable(roster, records = []) {
  const id = String(roster.espn_athlete_id ?? "").replace(/^espn:/, "");
  const name = playerKey(roster.name ?? roster.player_name);
  const team = teamKey(roster.team);
  return records.some(record => {
    const recordId = String(record.athleteId ?? "").replace(/^espn:/, "");
    const matches = id && recordId ? id === recordId :
      Boolean(name) && name === playerKey(record.playerName ?? record.player_name ?? record.name) &&
      Boolean(team) && team === teamKey(record.team);
    return matches && !availableStatuses.has(teamKey(record.status_code ?? record.status));
  });
}

export function validPregameEvent(event, now = Date.now()) {
  const start = Date.parse(event?.commence_time ?? event?.commenceTime ?? "");
  const status = String(event?.status ?? "").toUpperCase();
  return Boolean(event?.id ?? event?.espnId) && Number.isFinite(start) &&
    start > now && start <= now + 7 * 86400000 &&
    ["STATUS_SCHEDULED", "SCHEDULED"].includes(status) &&
    (!event.statusState || event.statusState === "pre");
}

export function rosterEligible(roster, quality, now = Date.now()) {
  if (!roster?.espn_athlete_id || !roster.team || !roster.name ||
      teamKey(roster.status) !== "active") return false;
  if (quality?.schedule?.status !== "fresh" || !isFresh(quality.schedule.fetchedAt, now) ||
      quality?.injuries?.status !== "fresh" || !isFresh(quality.injuries.fetchedAt, now) ||
      !isFresh(quality.injuries.upstreamAt, now) ||
      !isFresh(roster.rosterFetchedAt, now)) return false;
  return !isUnavailable(roster, quality.injuries.records ?? []);
}

export function eligibleHistory(saved, sportKey, now = Date.now()) {
  if (!isFresh(saved?.fetchedAt, now, LOG_MAX_AGE_MS)) return [];
  const seen = new Set();
  const games = (saved?.games ?? []).filter(game => {
    const time = Date.parse(game.date ?? "");
    const id = String(game.eventId ?? "");
    if (!id || seen.has(id) || !Number.isFinite(time) || time >= now ||
        !/^[WLT]$/i.test(String(game.gameResult ?? ""))) return false;
    seen.add(id);
    return true;
  }).sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
  const maxGap = (sportKey === "basketball_nba" ? 14 : 35) * 86400000;
  return games.length && now - Date.parse(games[0].date) <= maxGap ? games : [];
}

export function uniqueCurrentRosters(rosters) {
  const teamsById = new Map();
  for (const roster of rosters) {
    const id = String(roster.espn_athlete_id ?? "");
    if (!id) continue;
    if (!teamsById.has(id)) teamsById.set(id, new Set());
    teamsById.get(id).add(teamKey(roster.team));
  }
  const seen = new Set();
  return rosters.filter(roster => {
    const id = String(roster.espn_athlete_id ?? "");
    if (!id || teamsById.get(id)?.size !== 1 || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
