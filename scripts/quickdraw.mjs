import fs from "node:fs/promises";

const OUT = "public/data/quickdraw.json";
const SOURCE = "https://data.ny.gov/resource/7sqk-ycpk.json";
const now = () => new Date().toISOString();

async function run() {
  await fs.mkdir("public/data", { recursive: true });
  let previous = null;
  try { previous = JSON.parse(await fs.readFile(OUT, "utf8")); } catch {}

  try {
    const params = new URLSearchParams({
      "$select": "draw_date,draw_time,draw_number,winning_numbers,extra_multiplier,money_dots_winning_number,money_dots_prize_amount",
      "$order": "draw_date DESC,draw_number DESC",
      "$limit": "10"
    });
    const response = await fetch(SOURCE + "?" + params.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("NY Open Data returned HTTP " + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length < 10) throw new Error("Fewer than ten recent Quick Draw results were returned.");

    const latestDraws = rows.map(row => ({
      drawNumber: String(row.draw_number ?? ""),
      drawDate: row.draw_date ?? null,
      drawTime: row.draw_time ?? null,
      winningNumbers: String(row.winning_numbers ?? "").match(/\d{1,2}/g)?.map(Number).filter(n => n >= 1 && n <= 80) ?? [],
      extraMultiplier: row.extra_multiplier ?? null,
      moneyDotsNumber: row.money_dots_winning_number ?? null,
      moneyDotsPrize: row.money_dots_prize_amount ?? null
    }));
    if (latestDraws.some(draw => !draw.drawNumber || draw.winningNumbers.length < 1)) {
      throw new Error("Quick Draw source returned an incomplete result row.");
    }
    const result = {
      provider: "New York State Open Data",
      updatedAt: now(),
      checkedAt: now(),
      latestDrawDate: latestDraws[0].drawDate,
      latestDraws,
      sourceUrl: "https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk"
    };
    await fs.writeFile(OUT, JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify({ latestResults: latestDraws.length, latestDrawDate: result.latestDrawDate, updatedAt: result.updatedAt }, null, 2));
  } catch (error) {
    if (previous?.latestDraws?.length >= 10) {
      previous.checkedAt = now();
      previous.lastError = String(error.message ?? error).slice(0, 240);
      await fs.writeFile(OUT, JSON.stringify(previous, null, 2) + "\n");
      console.warn("Quick Draw refresh failed; retaining the last verified ten results:", error.message);
      return;
    }
    throw error;
  }
}

run().catch(error => { console.error("Quick Draw refresh failed:", error); process.exit(1); });
