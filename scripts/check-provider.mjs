const key = process.env.PROPLINE_API_KEY;
if (!key) {
  console.error("Missing PROPLINE_API_KEY. Add it as a GitHub Actions repository secret.");
  process.exit(1);
}

const base = "https://api.prop-line.com/v1";
const headers = { "X-API-Key": key, "Accept": "application/json", "Accept-Encoding": "gzip" };

async function get(path) {
  const response = await fetch(base + path, { headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`PropLine request failed (${response.status}): ${body.slice(0, 500)}`);
  }
  return response.json();
}

const sports = await get("/sports");
const list = Array.isArray(sports) ? sports : sports.sports ?? [];
for (const keyName of ["basketball_nba", "football_nfl"]) {
  const found = list.find((sport) => sport.key === keyName || sport.key === (keyName === "football_nfl" ? "americanfootball_nfl" : keyName));
  console.log(`${keyName}: ${found?.active ? "active" : found ? "listed, inactive" : "not listed"}`);
}
console.log("PropLine authentication and sports endpoint check succeeded.");
