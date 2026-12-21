const key = process.env.PROPLINE_API_KEY;
if (!key) {
  throw new Error("Missing PROPLINE_API_KEY GitHub Actions secret.");
}

const base = "https://api.prop-line.com/v1";
const response = await fetch(base + "/sports", {
  headers: { "X-API-Key": key, "Accept": "application/json", "Accept-Encoding": "gzip" }
});
if (!response.ok) {
  const detail = await response.text();
  throw new Error(`PropLine API returned HTTP ${response.status}: ${detail.slice(0, 400)}`);
}
const payload = await response.json();
const sports = Array.isArray(payload) ? payload : payload.sports ?? [];
const checks = [
  ["NBA", ["basketball_nba"]],
  ["NFL", ["football_nfl", "americanfootball_nfl"]]
];
for (const [label, aliases] of checks) {
  const match = sports.find((sport) => aliases.includes(sport.key));
  if (!match || match.active !== true) {
    throw new Error(`${label} is not reported active by PropLine. Returned keys: ${sports.map(s => s.key).join(", ")}`);
  }
  console.log(`${label}: active`);
}
console.log("PropLine authentication and NBA/NFL availability verified.");
