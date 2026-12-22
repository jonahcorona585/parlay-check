import fs from "node:fs/promises";

const OUT = "public/data/quickdraw.json";
const SOURCE = "https://data.ny.gov/resource/7sqk-ycpk.json";
const WINDOW_HOURS = 1;
const MINIMUM_DRAWS = 5;
const now = () => new Date().toISOString();

async function run() {
  await fs.mkdir("public/data", { recursive: true });
  let previous = null;
  try { previous = JSON.parse(await fs.readFile(OUT, "utf8")); } catch {}
  try {
    const windowStart = new Date(Date.now() - WINDOW_HOURS * 3600000);
    const params = new URLSearchParams({
      "$select": "draw_date,draw_number,winning_numbers",
      "$order": "draw_date DESC,draw_number DESC",
      "$limit": "50000"
    });
    const response = await fetch(SOURCE + "?" + params.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(45000)
    });
    if (!response.ok) throw new Error("NY Open Data returned HTTP " + response.status + ": " + (await response.text()).slice(0, 600));
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected Quick Draw dataset response.");
    const counts = new Map(Array.from({ length: 80 }, (_, index) => [index + 1, 0]));
    let totalDraws = 0;
    let latestDrawDate = null;
    for (const row of rows) {
      const drawDate = Date.parse(row.draw_date ?? "");
      if (!Number.isFinite(drawDate) || drawDate < windowStart.getTime()) continue;
      const numbers = new Set((String(row.winning_numbers ?? "").match(/\d{1,2}/g) ?? [])
        .map(Number).filter(number => Number.isInteger(number) && number >= 1 && number <= 80));
      if (numbers.size < 10) continue;
      totalDraws++;
      if (!latestDrawDate || drawDate > Date.parse(latestDrawDate)) latestDrawDate = new Date(drawDate).toISOString();
      for (const number of numbers) counts.set(number, counts.get(number) + 1);
    }
    if (totalDraws < MINIMUM_DRAWS) throw new Error("Fewer than " + MINIMUM_DRAWS + " valid draws were returned for the one-hour frequency sample.");
    const leaders = [...counts.entries()]
      .map(([number, draws]) => ({ number, draws, frequencyPercent: Number((100 * draws / totalDraws).toFixed(2)) }))
      .sort((a, b) => b.draws - a.draws || a.number - b.number)
      .slice(0, 4);
    const result = {
      provider: "New York State Open Data",
      source: "NY Lottery Quick Draw winning numbers",
      sourceUrl: "https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk",
      updatedAt: now(),
      checkedAt: now(),
      windowHours: WINDOW_HOURS,
      windowStart: windowStart.toISOString(),
      latestDrawDate,
      totalDraws,
      leaders,
      note: "Four most frequent numbers by number of draws containing each number in the trailing one-hour window. Historical frequency is descriptive only and does not predict future random draws."
    };
    await fs.writeFile(OUT, JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify({ totalDraws, leaders, updatedAt: result.updatedAt }, null, 2));
  } catch (error) {
    if (previous?.windowHours === WINDOW_HOURS && previous?.leaders?.length === 4) {
      previous.checkedAt = now();
      previous.lastError = String(error.message ?? error).slice(0, 240);
      await fs.writeFile(OUT, JSON.stringify(previous, null, 2) + "\n");
      console.warn("Quick Draw refresh failed; retaining the last verified one-hour frequency sample:", error.message);
      return;
    }
    throw error;
  }
}
run().catch(error => { console.error("Quick Draw refresh failed:", error); process.exit(1); });
