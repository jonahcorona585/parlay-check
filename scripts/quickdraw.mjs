import { fetchQuickDrawSources } from "./quickdraw-sources.mjs";
import fs from "node:fs/promises";

const OUT = "public/data/quickdraw.json";
const WINDOW_HOURS = 1;
const now = () => new Date().toISOString();

function frequencyLeaders(draws) {
  const counts = new Map(Array.from({ length: 80 }, (_, index) => [index + 1, 0]));
  for (const draw of draws) for (const number of draw.numbers) counts.set(number, counts.get(number) + 1);
  return [...counts.entries()].map(([number, appearances]) => ({
    number, draws: appearances,
    frequencyPercent: draws.length ? Number((100 * appearances / draws.length).toFixed(2)) : 0
  })).sort((a, b) => b.draws - a.draws || a.number - b.number).slice(0, 4);
}

async function run() {
  await fs.mkdir("public/data", { recursive: true });
  let previous = null;
  try { previous = JSON.parse(await fs.readFile(OUT, "utf8")); } catch {}
  let monitor = null;
  try {
    // Poll official and third-party HTML pages in parallel; no NY Lottery/Open Data JSON endpoint.
    monitor = await fetchQuickDrawSources();
    const incoming = monitor.latest;
    if (!incoming) throw new Error("All QuickDraw HTML sources failed validation.");
    if (!incoming.drawNumber || !Array.isArray(incoming.numbers) || incoming.numbers.length !== 20) {
      throw new Error("Multi-source monitor did not return a valid draw.");
    }
    const archive = Array.isArray(previous?.modelDraws) ? previous.modelDraws : [];
    const byDraw = new Map(archive.map(draw => [String(draw.drawNumber ?? draw.id), draw]));
    byDraw.set(String(incoming.drawNumber), {
      id: incoming.id, drawNumber: incoming.drawNumber, timestamp: incoming.timestamp,
      drawTime: "QuickDraw multi-source HTML monitor",
      sequenceVerified: Boolean(incoming.sequenceVerified), observedAt: incoming.observedAt, numbers: incoming.numbers
    });
    const allDraws = [...byDraw.values()]
      .filter(draw => Number.isFinite(Date.parse(draw.timestamp)) &&
        Array.isArray(draw.numbers) && draw.numbers.length === 20 &&
        new Set(draw.numbers).size === 20 &&
        draw.numbers.every(n => Number.isInteger(n) && n >= 1 && n <= 80))
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 10000);
    if (!allDraws.length) throw new Error("No valid Quick Draw results were available.");

    const currentEnd = Date.now();
    const currentStart = currentEnd - WINDOW_HOURS * 3600000;
    let selectedDraws = allDraws.filter(draw => Date.parse(draw.timestamp) >= currentStart && Date.parse(draw.timestamp) <= currentEnd);
    let windowMode = "trailing-hour";
    let windowStart = currentStart;
    let windowEnd = currentEnd;
    if (!selectedDraws.length) {
      const latestTimestamp = Math.max(...allDraws.map(draw => Date.parse(draw.timestamp)));
      windowStart = Math.floor(latestTimestamp / 3600000) * 3600000;
      windowEnd = windowStart + 3600000;
      selectedDraws = allDraws.filter(draw => Date.parse(draw.timestamp) >= windowStart && Date.parse(draw.timestamp) < windowEnd);
      windowMode = "latest-available-hour";
    }
    if (!selectedDraws.length) selectedDraws = allDraws.slice(0, 1);
    const latestDrawDate = allDraws[0].timestamp;
    const result = {
      provider: monitor.latestSourceId === "comparethelotto-live" ? "CompareTheLotto results fallback (selection order unavailable)" :
        incoming.sequenceVerified ? "NY Lottery official live board + multi-source HTML verification" : "Multi-source QuickDraw HTML monitor",
      source: "Parallel official and third-party HTML results monitoring",
      sourceChecks: monitor.sourceChecks,
      sourceAgreement: monitor.agreement,
      successfulSourceCount: monitor.successfulSourceCount,
      latestAgreement: monitor.latestAgreement,
      latestSourceId: monitor.latestSourceId,
      liveSourceUrl: incoming.source ?? "https://www.nylottery.org/quick-draw/results",
      liveSourceStatus: monitor.successfulSourceCount ? "multi-source-polled" : "unavailable",
      liveSourceCheckedAt: monitor.checkedAt,
      liveSourceError: monitor.successfulSourceCount ? null : "No source returned a valid result.",
      latestLiveDrawNumber: incoming.drawNumber,
      latestLiveSequenceVerified: Boolean(incoming.sequenceVerified),
      officialLiveBoardUrl: "https://nylottery.ny.gov/live-drawings/quickdraw/",
      sourceUrl: incoming.source,
      updatedAt: now(), checkedAt: now(), windowHours: WINDOW_HOURS, windowMode,
      windowStart: new Date(windowStart).toISOString(), windowEnd: new Date(windowEnd).toISOString(),
      latestDrawDate, totalDraws: selectedDraws.length,
      leaders: frequencyLeaders(selectedDraws),
      modelDraws: allDraws,
      latestDraws: allDraws.slice(0, 10),
      note: "Official and third-party HTML pages are polled in parallel. Third-party mirrors may republish the same official data and are not independent draw authorities. Only the official live board's ordered result summary is marked as selection order; sorted archive results are not used for sequence learning. Historical frequency is descriptive only and does not predict random draws."
    };
    await fs.writeFile(OUT, JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify({ provider: result.provider, latestDraw: incoming.drawNumber, archivedDraws: allDraws.length, successfulSources: monitor.successfulSourceCount, agreement: monitor.latestAgreement, sequenceVerified: Boolean(incoming.sequenceVerified), updatedAt: result.updatedAt }, null, 2));
  } catch (error) {
    if (previous?.modelDraws?.length && previous?.latestDraws?.length) {
      previous.checkedAt = now();
      previous.lastError = String(error.message ?? error).slice(0, 240);
      previous.provider = "Multi-source QuickDraw HTML monitor (last successful snapshot retained)";
      if (monitor) {
        previous.sourceChecks = monitor.sourceChecks;
        previous.sourceAgreement = monitor.agreement;
        previous.successfulSourceCount = monitor.successfulSourceCount;
        previous.latestAgreement = monitor.latestAgreement;
        previous.latestSourceId = monitor.latestSourceId;
        previous.liveSourceCheckedAt = monitor.checkedAt;
        previous.liveSourceStatus = monitor.successfulSourceCount ? "sources-polled-no-timestamped-latest" : "unavailable";
        previous.liveSourceError = previous.lastError;
      }
      await fs.writeFile(OUT, JSON.stringify(previous, null, 2) + "\n");
      console.warn("Independent Quick Draw source unavailable; retaining last successful snapshot:", error.message);
      return;
    }
    throw error;
  }
}
run().catch(error => { console.error("Quick Draw refresh failed:", error); process.exit(1); });
