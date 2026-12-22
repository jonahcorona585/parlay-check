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
  const openingTags = source.match(/<section\\b[^>]*>/gi) ?? [];
  for (const opening of openingTags) {
    const label = opening.match(/aria-labelledby\\s*=\\s*["']([^"']+)["']/i)?.[1];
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
export function parseQuickDrawLiveHtml(html, observedAt = new Date().toISOString()) {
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
  const moneyDotMatch = resultText.match(/Money\s+Dots?\s*:\s*number\s*(\d{1,2})\s+equals\s+\$(\d+)/i) ||
    resultText.match(/Money\s+Dots?\s*:\s*(?:number\s*)?(\d{1,2})\s*\(\$(\d+)\)/i) ||
    resultSection.match(/aria-label=["'][^"']*Money\s+Dots?[^"']*winning number\s*(\d{1,2})/i);
  const countdownSeconds = countdownMatch ? Number(countdownMatch[1]) * 60 + Number(countdownMatch[2]) : null;
  const stamp = new Date(observedAt).toISOString();
  return {
    id: "live-" + drawNumber, drawNumber, drawNumberVerified: Boolean(explicitDrawMatch),
    drawNumberMethod: explicitDrawMatch ? "explicit-result-label" : "inferred-as-next-draw-minus-one",
    nextDrawNumber, nextDrawCountdown: countdownMatch?.[0] ?? null, nextDrawCountdownSeconds: countdownSeconds,
    timestamp: stamp, observedAt: stamp, numbers, sequenceVerified: true,
    multiplier: multiplierMatch ? Number(multiplierMatch[1]) : null,
    moneyDot: moneyDotMatch ? { number: Number(moneyDotMatch[1]), prize: Number(moneyDotMatch[2]) } : null,
    source: LIVE_URL
  };
}
export async function fetchQuickDrawLiveResult(fetchImpl = fetch, observedAt = new Date().toISOString()) {
  const response = await fetchImpl(LIVE_URL, { headers: { Accept: "text/html", "User-Agent": "ParlayIQ QuickDraw result monitor" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Official QuickDraw live page returned HTTP " + response.status);
  return parseQuickDrawLiveHtml(await response.text(), observedAt);
}
