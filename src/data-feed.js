// Static GitHub Pages snapshots can be large. Use compact build outputs when
// available and retain compatibility with local development / older deploys.
export async function readSnapshot(base, file, { fallback, timeoutMs = 20000, signal, fetcher = fetch } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  const read = async name => {
    const response = await fetcher(base + "data/" + name + "?v=" + Date.now(), {
      cache: "no-store", signal: controller.signal
    });
    if (!response.ok) {
      const error = new Error(name + " returned HTTP " + response.status);
      error.missing = response.status === 404;
      throw error;
    }
    const type = response.headers?.get?.("content-type") ?? "";
    if (type.includes("text/html")) {
      const error = new Error(name + " is unavailable");
      error.missing = true;
      throw error;
    }
    return await response.json();
  };
  try {
    try { return await read(file); }
    catch (error) {
      if (fallback && error.missing && !controller.signal.aborted) return await read(fallback);
      throw error;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export function feedErrorMessage(label, error) {
  return label + ": " + (error?.name === "AbortError" ? "request timed out" : String(error?.message ?? error ?? "unavailable"));
}

// A successful HTTP response does not make an old model current. Each
// league also needs independently timestamped schedule and injury evidence.
export function sourceQualityReady(quality, now = Date.now()) {
  const recent = value => {
    const time = Date.parse(value ?? "");
    return Number.isFinite(time) && time <= now + 60000 && now - time <= 2 * 3600000;
  };
  return quality?.schedule?.status === "fresh" && recent(quality.schedule.fetchedAt) &&
    quality?.injuries?.status === "fresh" && recent(quality.injuries.fetchedAt) &&
    recent(quality.injuries.upstreamAt);
}

export function currentProjections(data, now = Date.now()) {
  const stamp = Date.parse(data?.modelGeneratedAt ?? data?.generatedAt ?? "");
  const fresh = Number.isFinite(stamp) && stamp <= now + 300000 && now - stamp <= 2 * 3600000;
  const unverified = [];
  const sports = Object.fromEntries(Object.entries(data?.sports ?? {}).map(([key, block]) => {
    const verified = sourceQualityReady(block?.sourceQuality, now);
    if (!verified) unverified.push(key);
    return [key, fresh && verified ? block : { ...block, props: [], status: fresh ? "source-unavailable" : "stale" }];
  }));
  return { fresh, unverified, data: { ...data, sports } };
}
