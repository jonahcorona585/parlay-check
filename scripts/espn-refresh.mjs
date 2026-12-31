import fs from "node:fs/promises";
import { easternDateKeys } from "./eastern-dates.mjs";
import { injurySnapshot, uniqueCurrentRosters } from "./source-quality.mjs";

const FILE = "public/data/dfs-projections.json";
const now = () => new Date().toISOString();
const config = {
  basketball_nba: { sport: "basketball", league: "nba", horizonDays: 3 },
  football_nfl: { sport: "football", league: "nfl", horizonDays: 7 }
};
async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "ParlayIQ-public-source-refresh/2.0" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("ESPN HTTP " + response.status + " for " + url);
  return response.json();
}
function eventRecord(event) {
  const competition = event.competitions?.[0], competitors = competition?.competitors ?? [];
  const home = competitors.find(x => x.homeAway === "home"), away = competitors.find(x => x.homeAway === "away");
  if (!event.id || !home?.team?.displayName || !away?.team?.displayName) return null;
  const broadcastNetworks = [...new Set([...(competition.broadcasts ?? []).flatMap(x => x.names ?? []),
    ...(competition.geoBroadcasts ?? []).map(x => x.media?.shortName ?? x.media?.name ?? x.market?.type).filter(Boolean),
    ...(competition.broadcast?.names ?? [])].map(x => String(x).trim()).filter(Boolean))];
  return { id: String(event.id), espnId: String(event.id), home_team: home.team.displayName, away_team: away.team.displayName,
    home_abbr: home.team.abbreviation ?? null, away_abbr: away.team.abbreviation ?? null,
    commence_time: event.date ?? competition.date, broadcastNetworks, broadcast: broadcastNetworks.join(", ") || null,
    source: "ESPN public scoreboard", status: event.status?.type?.name ?? null, statusState: event.status?.type?.state ?? null,
    statusDetail: event.status?.type?.shortDetail ?? event.status?.type?.detail ?? null, period: event.status?.period ?? null,
    clock: event.status?.displayClock ?? null, home_score: home.score == null ? null : Number(home.score),
    away_score: away.score == null ? null : Number(away.score), is_live: event.status?.type?.state === "in" };
}
// Bound concurrent roster requests to avoid overloading the free endpoint.
async function mapSettled(items, limit, fn) {
  const result = Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try { result[index] = { status: "fulfilled", value: await fn(items[index]) }; }
      catch (reason) { result[index] = { status: "rejected", reason }; }
    }
  }));
  return result;
}
export async function refreshSport(sportKey, previous = {}) {
  const { sport, league, horizonDays } = config[sportKey];
  const base = "https://site.api.espn.com/apis/site/v2/sports/" + sport + "/" + league;
  const dates = easternDateKeys(new Date(), horizonDays);
  const [scoreboards, injuryResult] = await Promise.all([
    Promise.allSettled(dates.map(async date => {
      const payload = await getJson(base + "/scoreboard?dates=" + date + "&limit=100");
      if (!Array.isArray(payload.events)) throw new Error("Invalid scoreboard for " + date);
      return payload.events;
    })),
    getJson(base + "/injuries").then(payload => injurySnapshot(payload, now()))
      .catch(() => ({ status: "unavailable", fetchedAt: null, upstreamAt: null, records: [] }))
  ]);
  const errors = scoreboards.filter(x => x.status === "rejected").map(x => String(x.reason?.message ?? x.reason).slice(0, 180));
  const scheduleFresh = errors.length === 0;
  const sourceEvents = new Map();
  for (const result of scoreboards) if (result.status === "fulfilled")
    for (const event of result.value) if (event.id) sourceEvents.set(String(event.id), event);
  const allEvents = [...sourceEvents.values()].map(eventRecord).filter(e => e?.commence_time)
    .sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time));
  const target = allEvents.filter(e => Date.parse(e.commence_time) > Date.now() - 2 * 3600000 &&
    Date.parse(e.commence_time) <= Date.now() + horizonDays * 86400000);
  const teams = new Map();
  for (const event of target) for (const competitor of sourceEvents.get(event.id)?.competitions?.[0]?.competitors ?? []) {
    const team = competitor.team;
    if (team?.id && team?.displayName) teams.set(String(team.id), team.displayName);
  }
  // Fetch each relevant team anew. Previously cached rosters could retain a
  // traded or released player on the old team for an entire day.
  const teamEntries = [...teams];
  const rosterResults = await mapSettled(teamEntries, 8, async ([id, name]) => {
    const payload = await getJson(base + "/teams/" + encodeURIComponent(id) + "/roster");
    if (!Array.isArray(payload.athletes)) throw new Error("Invalid roster for " + name);
    const fetchedAt = now();
    const athletes = payload.athletes.flatMap(group => Array.isArray(group.items) ? group.items : [group]).filter(p => p?.id);
    const players = athletes.map(p => ({
      name: p.fullName ?? p.displayName ?? [p.firstName, p.lastName].filter(Boolean).join(" "),
      player_name: p.fullName ?? p.displayName ?? "", player_id: "espn:" + String(p.id),
      espn_athlete_id: String(p.id), team: name, team_abbr: null, position: p.position?.abbreviation ?? "",
      status: p.status?.type ?? p.status?.name ?? "unknown", rosterFetchedAt: fetchedAt,
      role: "roster", source: "ESPN public roster"
    })).filter(p => p.name);
    if (!players.length) throw new Error("Empty roster for " + name);
    return { fetchedAt, team: name, players };
  });
  const rosterCache = {};
  rosterResults.forEach((result, i) => {
    if (result.status === "fulfilled") rosterCache[teamEntries[i][0]] = result.value;
    else errors.push(String(result.reason?.message ?? result.reason).slice(0, 180));
  });
  const fetchedAt = now();
  const rosters = uniqueCurrentRosters(Object.values(rosterCache).flatMap(x => x.players));
  return { ...previous,
    // Retained old schedule is marked unavailable and cannot generate picks.
    events: scheduleFresh ? allEvents : (previous.events ?? []),
    rosters: scheduleFresh ? rosters : [],
    injuries: injuryResult.records,
    espnRosterCache: rosterCache,
    espnFetchedAt: scheduleFresh ? fetchedAt : (previous.espnFetchedAt ?? null),
    sourceQuality: {
      schedule: { status: scheduleFresh ? "fresh" : "unavailable", fetchedAt: scheduleFresh ? fetchedAt : null, requestedDays: dates.length },
      rosters: { status: rosterResults.every(x => x.status === "fulfilled") ? "fresh" : "partial",
        teamsFetched: Object.keys(rosterCache).length, teamsExpected: teams.size },
      injuries: injuryResult
    },
    espnSource: "ESPN public scoreboard, team roster and injury endpoints", espnErrors: errors
  };
}
async function main() {
  let snapshot;
  try { snapshot = JSON.parse(await fs.readFile(FILE, "utf8")); }
  catch { snapshot = { generatedAt: null, research: { sports: {} }, sports: { basketball_nba: [], football_nfl: [] } }; }
  snapshot.research ??= { sports: {} };
  snapshot.research.sports ??= {};
  for (const sportKey of Object.keys(config)) {
    try { snapshot.research.sports[sportKey] = await refreshSport(sportKey, snapshot.research.sports[sportKey] ?? {}); }
    catch (error) {
      const previous = snapshot.research.sports[sportKey] ?? {};
      snapshot.research.sports[sportKey] = { ...previous, rosters: [], sourceQuality: { schedule: { status: "unavailable" },
        injuries: { status: "unavailable", records: [] } }, espnErrors: [String(error.message ?? error).slice(0, 180)] };
      console.warn(sportKey + " source refresh failed:", error.message);
    }
  }
  snapshot.generatedAt = now();
  snapshot.source = "ESPN public schedules, rosters and injury reports";
  await fs.writeFile(FILE, JSON.stringify(snapshot, null, 2) + "\n");
  console.log(JSON.stringify(Object.fromEntries(Object.entries(snapshot.research.sports).map(([k, v]) =>
    [k, { events: v.events?.length ?? 0, rosters: v.rosters?.length ?? 0,
      quality: { schedule: v.sourceQuality?.schedule?.status, injuries: v.sourceQuality?.injuries?.status,
        rosters: v.sourceQuality?.rosters?.status }, errors: v.espnErrors ?? [] }]))));
}
main().catch(error => { console.error(error); process.exit(1); });
