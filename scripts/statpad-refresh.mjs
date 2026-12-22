import fs from "node:fs/promises";

const OUT = "public/data/statpad-live.json";
const KEY = process.env.STATPAD_API_KEY;
const BASE = "https://api.statpad.dev/v1";
const now = new Date();
const iso = date => date.toISOString();

async function request(path) {
  const response = await fetch(BASE + path, {
    headers: { Authorization: "Bearer " + KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Statpad HTTP " + response.status + " for " + path);
  return response.json();
}

async function main() {
  if (!KEY) {
    await fs.writeFile(OUT, JSON.stringify({
      provider: "Statpad", status: "not-configured", updatedAt: iso(now),
      note: "Optional backup feed. Add STATPAD_API_KEY as a GitHub Actions secret to enable."
    }, null, 2) + "\n");
    console.log("Statpad skipped: no key configured; ESPN remains the no-key source.");
    return;
  }

  const from = iso(new Date(now.getTime() - 2 * 60 * 60 * 1000));
  const to = iso(new Date(now.getTime() + 7 * 86400000));
  const output = { provider: "Statpad", status: "connected", updatedAt: iso(now), sports: {} };
  let boxscoreUsed = false;

  for (const league of ["nfl", "nba"]) {
    try {
      const query = new URLSearchParams({ from, to, limit: "100", tz: "America/New_York" });
      const payload = await request("/" + league + "/games?" + query.toString());
      const games = Array.isArray(payload.data) ? payload.data : [];
      const liveStates = new Map((payload.live_states ?? []).map(item => [String(item.game_id), item]));
      const liveGames = games.filter(game => /live|progress|halftime|in.?progress/i.test(String(game.status ?? "")));
      let boxscore = null;
      let boxscoreRequested = false;
      // At most one live box-score request across both leagues per hourly run.
      if (liveGames.length && !boxscoreUsed) {
        const game = liveGames[0];
        try {
          boxscore = await request("/" + league + "/games/" + encodeURIComponent(game.id) + "/boxscore");
          boxscoreUsed = true;
          boxscoreRequested = true;
        } catch (error) { console.warn(league + " live box score unavailable:", error.message); }
      }
      output.sports[league] = {
        status: "connected",
        games: games.map(game => ({
          id: String(game.id),
          start: game.scheduled_at,
          status: game.status,
          home: [game.home_team_market, game.home_team_name].filter(Boolean).join(" "),
          away: [game.away_team_market, game.away_team_name].filter(Boolean).join(" "),
          homeScore: game.home_score ?? liveStates.get(String(game.id))?.home_score ?? null,
          awayScore: game.away_score ?? liveStates.get(String(game.id))?.away_score ?? null,
          live: liveStates.has(String(game.id)) || /live|progress|halftime|in.?progress/i.test(String(game.status ?? ""))
        })),
        liveBoxScore: boxscore,
        requestCount: 1 + (boxscoreRequested ? 1 : 0)
      };
    } catch (error) {
      output.sports[league] = { status: "error", error: String(error.message).slice(0, 240), games: [] };
      console.warn(league + " Statpad refresh failed:", error.message);
    }
  }

  await fs.writeFile(OUT, JSON.stringify(output, null, 2) + "\n");
  console.log(JSON.stringify({
    provider: output.provider, status: output.status,
    sports: Object.fromEntries(Object.entries(output.sports).map(([key, value]) => [key, {
      status: value.status, games: value.games?.length ?? 0,
      liveGames: value.games?.filter(game => game.live).length ?? 0,
      requestCount: value.requestCount ?? 0, error: value.error ?? null
    }]))
  }, null, 2));
}

main().catch(error => { console.error("Statpad refresh failed:", error); process.exit(1); });
