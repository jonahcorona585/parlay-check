import { fetchQuickDrawLiveResult, fetchQuickDrawAggregatorResult } from "./quickdraw-live.mjs";
import fs from "node:fs/promises";

const OUT = "public/data/quickdraw.json";
const SOURCE = "https://data.ny.gov/resource/7sqk-ycpk.json";
const WINDOW_HOURS = 1;
const now = () => new Date().toISOString();

function newYorkOffset(date) {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", timeZoneName: "shortOffset"
  }).formatToParts(date).find(part => part.type === "timeZoneName")?.value ?? "GMT-5";
  const match = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return "-05:00";
  return match[1] + match[2].padStart(2, "0") + ":" + (match[3] ?? "00");
}

function drawTimestamp(row) {
  const date = String(row.draw_date ?? "").slice(0, 10);
  const rawTime = String(row.draw_time ?? "").trim();
  const match = rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(AM|PM)?$/i);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !match) return NaN;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? 0);
  const meridiem = match[4]?.toUpperCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return NaN;
    hour = hour % 12 + (meridiem === "PM" ? 12 : 0);
  }
  if (hour > 27 || minute > 59 || second > 59) return NaN;
  const dateObject = new Date(date + "T00:00:00Z");
  if (hour >= 24) {
    dateObject.setUTCDate(dateObject.getUTCDate() + 1);
    hour -= 24;
  }
  const normalizedDate = dateObject.toISOString().slice(0, 10);
  const localTime = normalizedDate + "T" + String(hour).padStart(2, "0") + ":" +
    String(minute).padStart(2, "0") + ":" + String(second).padStart(2, "0") +
    newYorkOffset(new Date());
  return Date.parse(localTime);
}

function frequencyLeaders(draws) {
  const counts = new Map(Array.from({ length: 80 }, (_, index) => [index + 1, 0]));
  for (const draw of draws) for (const number of draw.numbers) counts.set(number, counts.get(number) + 1);
  return [...counts.entries()]
    .map(([number, appearances]) => ({
      number,
      draws: appearances,
      frequencyPercent: draws.length ? Number((100 * appearances / draws.length).toFixed(2)) : 0
    }))
    .sort((a, b) => b.draws - a.draws || a.number - b.number)
    .slice(0, 4);
}

async function run() {
  await fs.mkdir("public/data", { recursive: true });
  let previous = null;
  try { previous = JSON.parse(await fs.readFile(OUT, "utf8")); } catch {}
  try {
    const params = new URLSearchParams({
      "$select": "draw_date,draw_number,draw_time,winning_numbers",
      "$order": "draw_date DESC,draw_number DESC",
      "$limit": "10000"
    });
    const response = await fetch(SOURCE + "?" + params.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(45000)
    });
    if (!response.ok) throw new Error("NY Open Data returned HTTP " + response.status + ": " + (await response.text()).slice(0, 600));
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected Quick Draw dataset response.");
    const allDraws = [];
    for (const row of rows) {
      const timestamp = drawTimestamp(row);
      if (!Number.isFinite(timestamp)) continue;
      const numbers = [...new Set((String(row.winning_numbers ?? "").match(/\d{1,2}/g) ?? [])
        .map(Number).filter(number => Number.isInteger(number) && number >= 1 && number <= 80))];
      if (numbers.length < 20) continue;
      allDraws.push({ timestamp, numbers: numbers.slice(0, 20), drawNumber: row.draw_number, drawTime: row.draw_time });
    }
    if (!allDraws.length) throw new Error("No valid timestamped Quick Draw results were returned.");

    let liveResult = null;
    let liveError = null;
    let officialLiveError = null;
    try {
      liveResult = await fetchQuickDrawLiveResult();
      if (!liveResult.drawNumberVerified) throw new Error("Official ordered result was found, but its draw number is not explicitly verified.");
    } catch (error) {
      officialLiveError = String(error.message ?? error).slice(0, 180);
      try {
        liveResult = await fetchQuickDrawAggregatorResult();
      } catch (fallbackError) {
        liveError = String(fallbackError.message ?? fallbackError).slice(0, 240);
        console.warn("Official and alternative QuickDraw feeds unavailable; retaining historical archive:", officialLiveError, liveError);
      }
    }
    if (liveResult) {
      const newestArchivedNumber = Math.max(...allDraws.map(draw => Number(draw.drawNumber) || 0));
      if (Number(liveResult.drawNumber) < newestArchivedNumber) {
        liveError = "Alternative/live feed is behind the newest archived draw; stale result ignored.";
        liveResult = null;
      } else {
        const existing = allDraws.find(draw => String(draw.drawNumber) === String(liveResult.drawNumber));
        if (!existing) {
          allDraws.push({
            timestamp: Date.parse(liveResult.timestamp),
            numbers: liveResult.numbers,
            drawNumber: liveResult.drawNumber,
            drawTime: liveResult.provider ? "Alternative feed result" : "Official live page observed",
            sequenceVerified: Boolean(liveResult.sequenceVerified),
            observedAt: liveResult.observedAt
          });
        } else {
          existing.numbers = liveResult.numbers;
          existing.sequenceVerified = Boolean(liveResult.sequenceVerified);
          existing.observedAt = liveResult.observedAt ?? existing.observedAt;
        }
      }
    }

    const currentEnd = Date.now();
    const currentStart = currentEnd - WINDOW_HOURS * 3600000;
    let selectedDraws = allDraws.filter(draw => draw.timestamp >= currentStart && draw.timestamp <= currentEnd);
    let windowMode = "trailing-hour";
    let windowStart = currentStart;
    let windowEnd = currentEnd;

    // NY Open Data is published daily. If the current hour has not been published yet,
    // use the latest completed hour actually present in the official results.
    if (!selectedDraws.length) {
      const latestTimestamp = Math.max(...allDraws.map(draw => draw.timestamp));
      windowStart = Math.floor(latestTimestamp / 3600000) * 3600000;
      windowEnd = windowStart + 3600000;
      selectedDraws = allDraws.filter(draw => draw.timestamp >= windowStart && draw.timestamp < windowEnd);
      windowMode = "latest-available-hour";
    }
    if (!selectedDraws.length) throw new Error("No Quick Draw results were available for the latest hourly sample.");

    const leaders = frequencyLeaders(selectedDraws);
    const latestDrawDate = new Date(Math.max(...selectedDraws.map(draw => draw.timestamp))).toISOString();
    const result = {
      provider: liveResult ? (liveResult.provider ? liveResult.provider + " + New York State Open Data archive" : "NY Lottery ordered live page + New York State Open Data archive") : "New York State Open Data (live feeds unavailable)",
      source: "Official NY Lottery live board, with historical archive fallback",
      liveSourceUrl: liveResult?.source ?? "https://www.nylottery.org/quick-draw/results",
      liveSourceStatus: liveResult ? (liveResult.sequenceVerified ? "verified-ordered" : "fallback-unordered") : "unavailable",
      liveSourceCheckedAt: now(),
      liveSourceError: liveError ?? officialLiveError,
      latestLiveDrawNumber: liveResult?.drawNumber ?? null,
      latestLiveSequenceVerified: Boolean(liveResult?.sequenceVerified),
      sourceUrl: "https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk",
      updatedAt: now(),
      checkedAt: now(),
      windowHours: WINDOW_HOURS,
      windowMode,
      windowStart: new Date(windowStart).toISOString(),
      windowEnd: new Date(windowEnd).toISOString(),
      latestDrawDate,
      totalDraws: selectedDraws.length,
      leaders,
      modelDraws: allDraws
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 10000)
        .map(draw => ({
          id: new Date(draw.timestamp).toISOString() + "-" + String(draw.drawNumber ?? ""),
          drawNumber: draw.drawNumber ?? null,
          timestamp: new Date(draw.timestamp).toISOString(),
          drawTime: draw.drawTime ?? null,
          sequenceVerified: Boolean(draw.sequenceVerified),
          observedAt: draw.observedAt ?? null,
          numbers: draw.numbers
        })),
      latestDraws: allDraws
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 10)
        .map(draw => ({
          id: new Date(draw.timestamp).toISOString() + "-" + String(draw.drawNumber ?? ""),
          drawNumber: draw.drawNumber ?? null,
          timestamp: new Date(draw.timestamp).toISOString(),
          drawTime: draw.drawTime ?? null,
          sequenceVerified: Boolean(draw.sequenceVerified),
          observedAt: draw.observedAt ?? null,
          numbers: draw.numbers
        })),
      note: windowMode === "trailing-hour"
        ? "Four most frequent numbers across draws in the trailing one-hour window. Historical frequency is descriptive only and does not predict future random draws."
        : "The current hour had not yet appeared in the daily-published source, so these are the four most frequent numbers in the latest available draw hour. Historical frequency is descriptive only and does not predict future random draws."
    };
    await fs.writeFile(OUT, JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify({ windowMode, totalDraws: result.totalDraws, leaders, latestDrawDate, updatedAt: result.updatedAt }, null, 2));
  } catch (error) {
    if (previous?.windowHours === WINDOW_HOURS && previous?.leaders?.length === 4) {
      previous.checkedAt = now();
      previous.lastError = String(error.message ?? error).slice(0, 240);
      await fs.writeFile(OUT, JSON.stringify(previous, null, 2) + "\n");
      console.warn("Quick Draw refresh failed; retaining the last verified hourly sample:", error.message);
      return;
    }
    throw error;
  }
}
run().catch(error => { console.error("Quick Draw refresh failed:", error); process.exit(1); });
