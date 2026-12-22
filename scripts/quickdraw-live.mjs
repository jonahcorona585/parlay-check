const LIVE_URL = "https://nylottery.ny.gov/live-drawings/quickdraw/";
export function parseQuickDrawLiveHtml(html, observedAt = new Date().toISOString()) {
  const source = String(html ?? "").replace(/<script[\\s\\S]*?<\\/script>/gi, " ").replace(/<style[\\s\\S]*?<\\/style>/gi, " ");
  const text = source.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&#(\\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\\s+/g, " ");
  const drawMatch = text.match(/Draw\\s*#\\s*(\\d{5,})/i);
  const numbersMatch = text.match(/Winning\\s+numbers\\s*:?\\s*((?:\\d{1,2}\\s*){20})(?=\\s*(?:Multiplier|Money Dots|Next Drawing))/i);
  if (!drawMatch || !numbersMatch) throw new Error("Official live page did not expose a complete draw number and ordered 20-number result.");
  const numbers = numbersMatch[1].match(/\\d{1,2}/g).map(Number);
  if (numbers.length !== 20 || new Set(numbers).size !== 20 || numbers.some(n => n < 1 || n > 80)) throw new Error("Official live page returned an invalid ordered number sequence.");
  return { id: "live-" + drawMatch[1], drawNumber: drawMatch[1], timestamp: new Date(observedAt).toISOString(), observedAt: new Date(observedAt).toISOString(), numbers, sequenceVerified: true, source: LIVE_URL };
}
export async function fetchQuickDrawLiveResult(fetchImpl = fetch, observedAt = new Date().toISOString()) {
  const response = await fetchImpl(LIVE_URL, { headers: { Accept: "text/html", "User-Agent": "ParlayIQ QuickDraw result monitor" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Official QuickDraw live page returned HTTP " + response.status);
  return parseQuickDrawLiveHtml(await response.text(), observedAt);
}
