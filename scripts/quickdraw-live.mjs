import { execFile } from "node:child_process";

const LIVE_URL = "https://nylottery.ny.gov/live-drawings/quickdraw/";

function decodeHtml(value) {
  return String(value ?? "").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&times;/gi, "×")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function visibleText(html) {
  return decodeHtml(String(html ?? "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ").trim();
}
function extractSection(html, headingId) {
  const source = String(html ?? "");
  const openingTags = source.match(/<section\b[^>]*>/gi) ?? [];
  for (const opening of openingTags) {
    const label = opening.match(/aria-labelledby\s*=\s*["']([^"']+)["']/i)?.[1];
    if (label !== headingId) continue;
    const start = source.indexOf(opening);
    const end = source.indexOf("</section>", start);
    if (end >= 0) return source.slice(start, end + "</section>".length);
  }
  return "";
}
function extractNumbers(text) {
  const match = text.match(/Winning\s+numbers\s*:?\s*((?:\d{1,2}\s*,?\s*){20})(?=\s*(?:Multiplier|Money\s+Dots|Next\s+Drawing|$|[.;]))/i);
  if (!match) return null;
  const numbers = match[1].match(/\d{1,2}/g).map(Number);
  if (numbers.length !== 20 || new Set(numbers).size !== 20 || numbers.some(n => n < 1 || n > 80)) return null;
  return numbers;
}
export function parseQuickDrawLiveHtml(html, observedAt = new Date().toISOString(), sourceUrl = LIVE_URL) {
  const source = String(html ?? "");
  const resultSection = extractSection(source, "qdls-winning-numbers-heading");
  const resultText = visibleText(resultSection || source);
  const numbers = extractNumbers(resultText);
  if (!numbers) throw new Error("Official live page did not expose 20 valid winning numbers in its accessible results summary.");
  const nextSection = extractSection(source, "qdls-next-drawing-heading");
  const nextText = visibleText(nextSection);
  const nextDrawMatch = nextText.match(/Next\s+Drawing\s*#?\s*(\d{5,})/i) || nextText.match(/#(\d{5,})/);
  const countdownMatch = nextText.match(/\b(\d{2}):(\d{2})\b/);
  const explicitDrawMatch = resultText.match(/(?:Latest\s+)?Draw\s*#\s*(\d{5,})/i);
  const nextDrawNumber = nextDrawMatch?.[1] ?? null;
  const inferredDrawNumber = !explicitDrawMatch && nextDrawNumber ? String(Number(nextDrawNumber) - 1) : null;
  const drawNumber = explicitDrawMatch?.[1] ?? inferredDrawNumber;
  if (!drawNumber) throw new Error("Winning numbers were found, but no draw number or next-draw number was available to identify the result.");
  const multiplierMatch = resultText.match(/Multiplier\s*:?\s*(\d+)/i);
  const countdownSeconds = countdownMatch ? Number(countdownMatch[1]) * 60 + Number(countdownMatch[2]) : null;
  const stamp = new Date(observedAt).toISOString();
  return {
    id: "live-" + drawNumber, drawNumber, drawNumberVerified: Boolean(explicitDrawMatch),
    drawNumberMethod: explicitDrawMatch ? "explicit-result-label" : "inferred-as-next-draw-minus-one",
    nextDrawNumber, nextDrawCountdown: countdownMatch?.[0] ?? null, nextDrawCountdownSeconds: countdownSeconds,
    timestamp: stamp, observedAt: stamp, numbers, sequenceVerified: true,
    multiplier: multiplierMatch ? Number(multiplierMatch[1]) : null,
    source: sourceUrl
  };
}

function parseAggregatorTimestamp(value) {
  const match = String(value ?? "").match(/([A-Z][a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?\s+(\d{4}):\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return null;
  const month = new Date(match[1] + " 1, 2000").getMonth();
  if (!Number.isInteger(month)) return null;
  let hour = Number(match[4]);
  if (hour < 1 || hour > 12) return null;
  hour = hour % 12 + (match[6].toUpperCase() === "PM" ? 12 : 0);
  const minute = Number(match[5]);
  if (minute > 59) return null;
  const utcGuess = Date.UTC(Number(match[3]), month, Number(match[2]), hour, minute);
  const offsetName = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(new Date(utcGuess)).find(part => part.type === "timeZoneName")?.value ?? "GMT-5";
  const offset = offsetName.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!offset) return null;
  const minutes = (Number(offset[2]) * 60 + Number(offset[3] ?? 0)) * (offset[1] === "-" ? -1 : 1);
  return new Date(utcGuess - minutes * 60000).toISOString();
}
export function parseQuickDrawAggregatorHtml(html, observedAt = new Date().toISOString()) {
  const text = visibleText(String(html ?? "").replace(/<br\s*\/?\s*>/gi, " "));
  const pattern = /([A-Z][a-z]+\s+\d{1,2}(?:st|nd|rd|th)?\s+\d{4}:\s*\d{1,2}:\d{2}\s*(?:AM|PM))\s*Draw:\s*#?(\d{5,})\s+((?:\d{1,2}\s+){19}\d{1,2})(?=\s|$)/i;
  const match = text.match(pattern);
  if (!match) throw new Error("Alternative QuickDraw feed did not expose a complete latest draw record.");
  const numbers = match[3].trim().split(/\s+/).map(Number);
  if (numbers.length !== 20 || new Set(numbers).size !== 20 || numbers.some(n => !Number.isInteger(n) || n < 1 || n > 80)) {
    throw new Error("Alternative QuickDraw feed returned an invalid 20-number result.");
  }
  const timestamp = parseAggregatorTimestamp(match[1]);
  if (!timestamp) throw new Error("Alternative QuickDraw feed returned an unreadable draw timestamp.");
  return {
    id: "aggregator-" + match[2], drawNumber: match[2], drawNumberVerified: true,
    drawNumberMethod: "explicit-alternative-feed-label", timestamp, observedAt: new Date(observedAt).toISOString(),
    numbers, sequenceVerified: false, source: "https://www.nylottery.org/quick-draw/results",
    provider: "NYLottery.org independent results page"
  };
}
export async function fetchQuickDrawAggregatorResult(fetchImpl = fetch, observedAt = new Date().toISOString()) {
  const url = "https://www.nylottery.org/quick-draw/results";
  const response = await fetchImpl(url, { headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 ParlayIQ QuickDraw monitor" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Alternative QuickDraw feed returned HTTP " + response.status);
  return parseQuickDrawAggregatorHtml(await response.text(), observedAt);
}



export function parseQuickDrawLiveReaderText(content, observedAt = new Date().toISOString(), sourceUrl = LIVE_URL) {
  const text = String(content ?? "").replace(/\\s+/g, " ").trim();
  const numbersMatch = text.match(/Winning\\s+numbers\\s*:?\\s*((?:\\d{1,2}\\s*,?\\s*){20})(?=\\s*(?:Multiplier|Money\\s+Dots|Next\\s+Drawing|$|[.;]))/i);
  if (!numbersMatch) throw new Error("Reader proxy did not expose the official 20-number winning summary.");
  const numbers = numbersMatch[1].match(/\\d{1,2}/g).map(Number);
  if (numbers.length !== 20 || new Set(numbers).size !== 20 || numbers.some(n => n < 1 || n > 80)) {
    throw new Error("Reader proxy returned an invalid ordered 20-number result.");
  }
  const nextDrawMatch = text.match(/Next\\s+Drawing\\s*#?\\s*(\\d{5,})/i);
  const explicitDrawMatch = text.match(/(?:Latest\\s+)?Draw\\s*#\\s*(\\d{5,})/i);
  const drawNumber = explicitDrawMatch?.[1] ?? (nextDrawMatch ? String(Number(nextDrawMatch[1]) - 1) : null);
  if (!drawNumber) throw new Error("Reader proxy returned winning numbers without a draw number.");
  const countdownMatch = text.match(/\\b(\\d{2}):(\\d{2})\\b/);
  const countdownSeconds = countdownMatch ? Number(countdownMatch[1]) * 60 + Number(countdownMatch[2]) : null;
  const elapsedSeconds = countdownSeconds !== null && countdownSeconds <= 240 ? 240 - countdownSeconds : null;
  const observed = new Date(observedAt);
  const timestamp = elapsedSeconds !== null ? new Date(observed.getTime() - elapsedSeconds * 1000).toISOString() : observed.toISOString();
  return {
    id: "live-" + drawNumber, drawNumber, drawNumberVerified: Boolean(explicitDrawMatch),
    drawNumberMethod: explicitDrawMatch ? "explicit-result-label" : "inferred-as-next-draw-minus-one",
    nextDrawNumber: nextDrawMatch?.[1] ?? null,
    nextDrawCountdown: countdownMatch?.[0] ?? null,
    nextDrawCountdownSeconds: countdownSeconds,
    timestamp, observedAt: observed.toISOString(), numbers, sequenceVerified: true,
    source: sourceUrl, acquisition: "official-live-board-via-jina-reader"
  };
}

export async function fetchQuickDrawJinaLiveResult(fetchImpl = fetch, observedAt = new Date().toISOString()) {
  const originalUrl = LIVE_URL;
  const proxyUrl = "https://r.jina.ai/http://nylottery.ny.gov/live-drawings/quickdraw/";
  const response = await fetchImpl(proxyUrl, {
    headers: { Accept: "text/plain", "User-Agent": "ParlayIQ QuickDraw official-results monitor" },
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error("Official-board reader proxy returned HTTP " + response.status);
  return parseQuickDrawLiveReaderText(await response.text(), observedAt, originalUrl);
}

export async function fetchQuickDrawRenderedLiveResult(observedAt = new Date().toISOString(), url = LIVE_URL, execFileImpl = execFile) {
  const args = [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--disable-background-networking", "--no-first-run", "--no-default-browser-check",
    "--virtual-time-budget=12000", "--dump-dom", url
  ];
  const binaries = [process.env.QUICKDRAW_CHROME_BIN, "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].filter(Boolean);
  let lastError = null;
  for (const binary of binaries) {
    try {
      const html = await new Promise((resolve, reject) => {
        execFileImpl(binary, args, { encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
          (error, stdout, stderr) => error ? reject(Object.assign(error, { stderr })) : resolve(stdout));
      });
      let parsed;
      try {
        parsed = parseQuickDrawLiveHtml(html, observedAt, url);
      } catch (parseError) {
        const plain = visibleText(html);
        const marker = plain.toLowerCase().indexOf("winning numbers");
        const excerpt = marker >= 0 ? plain.slice(marker, marker + 180) : plain.slice(0, 180);
        const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim() ?? "missing";
        throw new Error("DOM " + html.length + " chars; title=" + title.slice(0, 45) +
          "; summary=" + excerpt + "; parser=" + String(parseError?.message ?? parseError));
      }
      return { ...parsed, acquisition: "headless-chromium-rendered-dom" };
    } catch (error) {
      lastError = error;
      if (error?.code === "ENOENT") continue;
      throw new Error("Rendered official live board could not be parsed: " + String(error?.message ?? error).slice(0, 180));
    }
  }
  throw new Error("No headless Chrome/Chromium executable was found. " + String(lastError?.message ?? "Browser unavailable"));
}

export async function fetchQuickDrawLiveResult(fetchImpl = fetch, observedAt = new Date().toISOString(), url = LIVE_URL) {
  const response = await fetchImpl(url, { headers: { Accept: "text/html", "User-Agent": "ParlayIQ QuickDraw result monitor" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Official QuickDraw live page returned HTTP " + response.status);
  return parseQuickDrawLiveHtml(await response.text(), observedAt, url);
}
