import { fetchQuickDrawAggregatorResult, fetchQuickDrawLiveResult, fetchQuickDrawRenderedLiveResult, fetchQuickDrawJinaLiveResult } from "./quickdraw-live.mjs";

const SOURCES = [
  { id: "official-live-board", name: "NY Lottery live board", url: "https://nylottery.ny.gov/live-drawings/quickdraw/", lineage: "official" },
  { id: "official-game-page-en", name: "NY Lottery English QuickDraw game page", url: "https://nylottery.ny.gov/draw-game/?game=quickdraw", lineage: "official-same-publisher" },
  { id: "official-live-board-bn", name: "NY Lottery Bengali live page", url: "https://nylottery.ny.gov/bn/live-drawings/quickdraw/", lineage: "official-same-publisher" },
  { id: "official-live-board-it", name: "NY Lottery Italian live page", url: "https://nylottery.ny.gov/it/live-drawings/quickdraw/", lineage: "official-same-publisher" },
  { id: "official-game-page-yi", name: "NY Lottery QuickDraw game page", url: "https://nylottery.ny.gov/yi/draw-game/?game=quickdraw", lineage: "official-same-publisher" },
  { id: "official-game-page-it", name: "NY Lottery Italian game page", url: "https://nylottery.ny.gov/it/draw-game/?game=quickdraw", lineage: "official-same-publisher" },
  { id: "official-legacy-game-page", name: "NY Lottery legacy game page", url: "https://nodeprod2.nylottery.ny.gov/draw-game/?game=quickdraw", lineage: "official-same-publisher-legacy" },
  { id: "independent-results", name: "NYLottery.org results", url: "https://www.nylottery.org/quick-draw/results", lineage: "third-party-republisher" },
  { id: "bitsandodds-results", name: "BitsAndOdds results archive", url: "https://bitsandodds.com/new-york/lottery/quick-draw/", lineage: "third-party-republisher-historical" },
  { id: "statnorth-live", name: "Statnorth results page", url: "https://statnorth.us/lottery/ny/quick-draw", lineage: "third-party-republisher" },
  { id: "kenosimulator-live", name: "KenoSimulator New York results", url: "https://kenosimulator.com/results/", lineage: "third-party-results-aggregator" },
  { id: "comparethelotto-live", name: "CompareTheLotto New York results", url: "https://www.comparethelotto.com/us/results-new-york-quick-draw?refresh=true", lineage: "third-party-results-aggregator" }
];

function decode(html) {
  return String(html ?? "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&middot;|&#183;/gi, "·").replace(/&bull;|&#8226;/gi, "·").replace(/\s+/g, " ").trim();
}
function validNumbers(numbers) {
  return Array.isArray(numbers) && numbers.length === 20 && new Set(numbers).size === 20 &&
    numbers.every(n => Number.isInteger(n) && n >= 1 && n <= 80);
}
function parseEasternTimestamp(dateText, timeText) {
  const utcGuess = new Date(dateText + " " + timeText + " UTC");
  if (!Number.isFinite(utcGuess.getTime())) return null;
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(utcGuess).find(part => part.type === "timeZoneName")?.value ?? "GMT-5";
  const offset = zone.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!offset) return null;
  const minutes = (Number(offset[2]) * 60 + Number(offset[3] ?? 0)) * (offset[1] === "-" ? -1 : 1);
  return new Date(utcGuess.getTime() - minutes * 60000).toISOString();
}
export function parseStatnorth(html, observedAt) {
  const text = decode(html);
  const match = text.match(/#(\d{5,})\s+(\d{1,2}:\d{2}\s*(?:AM|PM))\s*ET\s+((?:\d{1,2}\s+){19}\d{1,2})/i);
  if (!match) throw new Error("Statnorth page did not expose a parseable latest draw row.");
  const numbers = match[3].trim().split(/\s+/).map(Number);
  if (!validNumbers(numbers)) throw new Error("Statnorth returned an invalid 20-number result.");
  const dateMatch = text.match(/(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/i) ||
    text.match(/([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/);
  if (!dateMatch) throw new Error("Statnorth page did not expose a draw date.");
  const time = match[2].replace(/\s+/g, " ").toUpperCase();
  const timestamp = parseEasternTimestamp(dateMatch[1], time);
  if (!timestamp) throw new Error("Statnorth page did not expose a valid Eastern draw timestamp.");
  return { id: "statnorth-" + match[1], drawNumber: match[1], timestamp, numbers, sequenceVerified: false, source: SOURCES.find(source => source.id === "statnorth-live").url };
}
export function parseOfficialGamePage(html, observedAt, sourceUrl) {
  const text = decode(html);
  const drawMatches = [...text.matchAll(/DRAW:\s*(\d{5,})/gi)];
  const drawMatch = drawMatches.at(-1);
  if (!drawMatch) throw new Error("Official game page did not expose a draw number.");
  const afterDraw = text.slice(drawMatch.index + drawMatch[0].length);
  const tokens = (afterDraw.match(/\b\d{1,2}\b/g) ?? []).map(Number);
  const numbers = tokens.slice(0, 20);
  if (!validNumbers(numbers)) throw new Error("Official game page did not expose 20 valid winning numbers.");
  return { id: "official-game-" + drawMatch[1], drawNumber: drawMatch[1], timestamp: observedAt, observedAt, numbers, sequenceVerified: false, source: sourceUrl };
}
export function parseCompareTheLotto(html, observedAt) {
  const text = decode(html);
  const match = text.match(/Draw\s+#(\d{5,})[\s\S]{0,120}?((?:\d{1,2}\s+){19}\d{1,2})/i);
  if (!match) throw new Error("CompareTheLotto did not expose a parseable latest draw.");
  const numbers = match[2].trim().split(/\s+/).map(Number);
  if (!validNumbers(numbers)) throw new Error("CompareTheLotto returned an invalid 20-number result.");
  return { id: "comparethelotto-" + match[1], drawNumber: match[1], timestamp: observedAt, observedAt, numbers, sequenceVerified: false, source: "https://www.comparethelotto.com/us/results-new-york-quick-draw?refresh=true" };
}
export function parseKenoSimulator(html, observedAt) {
  const text = decode(html);
  const match = text.match(/New York Quick Draw\s+Draw\s+(\d{5,})\s+·\s+([A-Z][a-z]+\s+\d{1,2},\s+\d{4}),\s+(\d{1,2}:\d{2}\s*[AP]M)\s+([A-Z]{2,4})\s+[\s\S]*?Eastern\.?\s*([\s\S]*?)Full New York Results/i);
  if (!match) throw new Error("KenoSimulator did not expose a parseable New York draw block.");
  const numbers = (match[5].match(/\b\d{1,2}\b/g) ?? []).map(Number);
  if (!validNumbers(numbers)) throw new Error("KenoSimulator returned an invalid 20-number result.");
  const timestamp = new Date(match[2] + " " + match[3] + " " + match[4]).toISOString();
  return { id: "kenosimulator-" + match[1], drawNumber: match[1], timestamp, observedAt, numbers, sequenceVerified: false, source: "https://kenosimulator.com/results/" };
}
function parseBitsAndOdds(html, observedAt) {
  const text = decode(html);
  const match = text.match(/#(\d{5,})\s+(\d{1,2}:\d{2}\s*[ap].?m.?\s*ET)\s+((?:\d{2}\s+){19}\d{2})/i);
  if (!match) throw new Error("BitsAndOdds page did not expose a parseable draw row.");
  const numbers = match[3].trim().split(/\s+/).map(Number);
  if (!validNumbers(numbers)) throw new Error("BitsAndOdds returned an invalid 20-number result.");
  return { id: "bitsandodds-" + match[1], drawNumber: match[1], timestamp: observedAt, numbers, sequenceVerified: false, source: SOURCES.find(source => source.id === "bitsandodds-results").url };
}
async function fetchHtml(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 ParlayIQ multi-source QuickDraw monitor" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.text();
}
async function pollSource(source, fetchImpl, observedAt, renderedLiveFetcher) {
  try {
    let result;
    if (source.id === "official-live-board") {
      try {
        result = await fetchQuickDrawJinaLiveResult(fetchImpl, observedAt);
      } catch (readerError) {
        try {
          result = await renderedLiveFetcher(observedAt, source.url);
        } catch (renderError) {
          try {
            result = await fetchQuickDrawLiveResult(fetchImpl, observedAt, source.url);
          } catch (fetchError) {
            throw new Error("Reader: " + String(readerError?.message ?? readerError).slice(0, 65) +
              "; browser: " + String(renderError?.message ?? renderError).slice(0, 75) +
              "; direct: " + String(fetchError?.message ?? fetchError).slice(0, 35));
          }
        }
      }
    } else if (source.id.startsWith("official-live-board")) result = await fetchQuickDrawLiveResult(fetchImpl, observedAt, source.url);
    else if (source.id.startsWith("official-game-page") || source.id === "official-legacy-game-page") result = parseOfficialGamePage(await fetchHtml(source.url, fetchImpl), observedAt, source.url);
    else if (source.id === "independent-results") result = await fetchQuickDrawAggregatorResult(fetchImpl, observedAt);
    else if (source.id === "bitsandodds-results") result = parseBitsAndOdds(await fetchHtml(source.url, fetchImpl), observedAt);
    else if (source.id === "kenosimulator-live") result = parseKenoSimulator(await fetchHtml(source.url, fetchImpl), observedAt);
    else if (source.id === "comparethelotto-live") result = parseCompareTheLotto(await fetchHtml(source.url, fetchImpl), observedAt);
    else result = parseStatnorth(await fetchHtml(source.url, fetchImpl), observedAt);
    if (!validNumbers(result.numbers) || !result.drawNumber) throw new Error("Source result failed validation.");
    const drawNumber = String(result.drawNumber);
    const maxAgeMinutes = source.id === "independent-results" || source.id === "statnorth-live" || source.id === "kenosimulator-live" ? 15 : null;
    const ageMinutes = result.timestamp ? (Date.parse(observedAt) - Date.parse(result.timestamp)) / 60000 : null;
    if (maxAgeMinutes !== null && Number.isFinite(ageMinutes) && ageMinutes > maxAgeMinutes) {
      return { ...source, status: "stale", checkedAt: observedAt, drawNumber, timestamp: result.timestamp,
        error: "Published draw is " + Math.floor(ageMinutes) + " minutes old.", numbers: result.numbers, sequenceVerified: Boolean(result.sequenceVerified), result };
    }
    return { ...source, status: "ok", checkedAt: observedAt, drawNumber, timestamp: result.timestamp, numbers: result.numbers, sequenceVerified: Boolean(result.sequenceVerified), result };
  } catch (error) {
    return { ...source, status: "error", checkedAt: observedAt, error: String(error?.message ?? error).slice(0, 200) };
  }
}
function sameSet(a, b) {
  return [...a].sort((x, y) => x - y).join(",") === [...b].sort((x, y) => x - y).join(",");
}
export async function fetchQuickDrawSources(fetchImpl = fetch, observedAt = new Date().toISOString(), renderedLiveFetcher = fetchQuickDrawRenderedLiveResult) {
  const checks = await Promise.all(SOURCES.map(source => pollSource(source, fetchImpl, observedAt, renderedLiveFetcher)));
  const validChecks = checks.filter(source => source.status === "ok" || source.status === "stale");
  const maxObservedDrawNumber = validChecks.length ? Math.max(...validChecks.map(source => Number(source.drawNumber)).filter(Number.isFinite)) : null;
  for (const source of validChecks) {
    if (source.status === "ok" && maxObservedDrawNumber !== null && Number(source.drawNumber) < maxObservedDrawNumber - 2) {
      source.status = "stale";
      source.error = "Behind the newest observed draw by " + (maxObservedDrawNumber - Number(source.drawNumber)) + " draws.";
    }
  }
  const successful = checks.filter(source => source.status === "ok");
  const groups = new Map();
  for (const source of validChecks) {
    const key = source.drawNumber;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(source);
  }
  const agreement = [...groups.entries()].map(([drawNumber, sources]) => ({
    drawNumber, sourceIds: sources.map(source => source.id),
    numbersAgree: sources.every(source => sameSet(source.numbers, sources[0].numbers)),
    sourceCount: sources.length
  }));
  const official = successful.find(source => source.id === "official-live-board");
  const timestamped = successful.filter(source => source.id.startsWith("official-live-board") || source.id.startsWith("official-game-page") || source.id === "official-legacy-game-page" || source.id === "independent-results" || source.id === "statnorth-live" || source.id === "kenosimulator-live" || source.id === "comparethelotto-live");
  const newestDrawNumber = timestamped.length ? String(Math.max(...timestamped.map(source => Number(source.drawNumber)).filter(Number.isFinite))) : null;
  const latest = (official && (!newestDrawNumber || official.drawNumber === newestDrawNumber) ? official : null) ??
    timestamped.find(source => source.drawNumber === newestDrawNumber) ??
    timestamped.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0] ??
    successful.find(source => source.id === "comparethelotto-live") ?? null;
  return {
    checkedAt: observedAt,
    sourceChecks: checks.map(({ id, name, url, lineage, status, checkedAt, drawNumber, timestamp, sequenceVerified, error }) =>
      ({ id, name, url, lineage, status, checkedAt, ...(drawNumber ? { drawNumber } : {}), ...(timestamp ? { timestamp } : {}), ...(sequenceVerified ? { sequenceVerified } : {}), ...(error ? { error } : {}) })),
    agreement,
    successfulSourceCount: successful.length,
    latest: latest?.result ?? null,
    latestSourceId: latest?.id ?? null,
    latestAgreement: latest ? agreement.find(item => item.drawNumber === latest.drawNumber) ?? null : null
  };
}
