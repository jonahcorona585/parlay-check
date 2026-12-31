import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

// The research archives remain unchanged. Publish smaller browser-specific
// representations alongside them so existing tools and audit scripts still work.
export function compactSchedule(data) {
  const sports = {};
  for (const [key, block] of Object.entries(data?.research?.sports ?? {})) {
    const { espnRosterCache, ...rest } = block;
    sports[key] = rest;
  }
  return { generatedAt: data?.generatedAt, research: { sports } };
}

export function compactProjections(data) {
  const sports = {};
  for (const [key, block] of Object.entries(data?.sports ?? {})) {
    sports[key] = {
      ...block,
      props: (block.props ?? []).map(row => {
        if (!row.model) return row;
        // Long explanatory strings are repeated for every player and market.
        // Historical line evidence is published separately for the manual checker.
        // Dependence evidence is consumed by the server-side ranking job.
        const { method, lineCheckValues, dependencyOutcomes, ...model } = row.model;
        return { ...row, model };
      })
    };
  }
  return { ...data, sports };
}

export function projectionEvidence(data) {
  return Object.fromEntries(Object.entries(data?.sports ?? {}).map(([key, block]) => [
    key, Object.fromEntries((block.props ?? [])
      .filter(row => row.id && Array.isArray(row.model?.lineCheckValues))
      .map(row => [String(row.id), row.model.lineCheckValues]))
  ]));
}

export function compactHistory(data) {
  return {
    generatedAt: data?.generatedAt,
    summary: data?.summary,
    predictions: (data?.predictions ?? [])
      .filter(row => row.result)
      .map(({ id, result, actual }) => ({ id, result, actual }))
  };
}

async function main() {
  const dir = process.argv[2] ?? "dist/data";
  const files = [
    ["dfs-projections.json", "client-schedule.json", compactSchedule],
    ["player-props.json", "client-props.json", compactProjections],
    ["prediction-history.json", "client-history.json", compactHistory]
  ];
  for (const [input, output, transform] of files) {
    let raw;
    try { raw = await fs.readFile(path.join(dir, input), "utf8"); }
    catch (error) {
      if (error.code === "ENOENT") { console.warn("Browser snapshot unavailable:", input); continue; }
      throw error;
    }
    const data = JSON.parse(raw);
    if (input === "player-props.json") {
      for (const [sport, evidence] of Object.entries(projectionEvidence(data))) {
        await fs.writeFile(path.join(dir, "client-evidence-" + sport + ".json"), JSON.stringify(evidence) + "\n");
      }
    }
    const result = JSON.stringify(transform(data));
    await fs.writeFile(path.join(dir, output), result + "\n");
    console.log(output, Buffer.byteLength(result), "bytes");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
