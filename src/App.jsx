import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ShowdownOptimizer from "./ShowdownOptimizer.jsx";
import { buildGameParlays, buildPrizePicksEntry, summarizeParlay, simulateGameParlay, SPORT_CONFIG } from "./parlay-engine.js";

const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value) || 0);
const percent = value => Number.isFinite(Number(value)) ? (Number(value) * 100).toFixed(1) + "%" : "—";
const american = value => Number(value) > 0 ? "+" + value : String(value ?? "—");
const dateTime = value => value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Time TBD";
const marketName = value => String(value ?? "Player stat").replace(/^player_/, "").replaceAll("_", " ");
const WALLET_KEY = "parlayiq.virtual-wallet.v3";
const STARTING_CREDITS = 500;
const AUTO_STAKE = 5;
const GOAL_CREDITS = 10000;
const QUICKDRAW_PREDICTIONS_KEY = "parlayiq.quickdraw-predictions.v2";
import { makeQuickDrawPrediction, backtestQuickDrawModel } from "./quickdraw-model.js";
const readQuickDrawPredictionHistory = () => {
  try {
    const value = JSON.parse(localStorage.getItem(QUICKDRAW_PREDICTIONS_KEY) || "[]");
    return Array.isArray(value) ? value.slice(-500) : [];
  } catch { return []; }
};
const newWallet = () => ({ balance: STARTING_CREDITS, slips: [], goalStartedAt: new Date().toISOString() });
const readWallet = () => {
  try {
    const value = JSON.parse(localStorage.getItem(WALLET_KEY) || "null");
    if (value && Number.isFinite(value.balance) && Array.isArray(value.slips)) return { ...value, goalStartedAt: value.goalStartedAt || new Date().toISOString() };
    return newWallet();
  } catch { return newWallet(); }
};
const decimalOdds = price => Number(price) > 0 ? 1 + Number(price) / 100 : 1 + 100 / Math.abs(Number(price));
const calibratedComboProbability = (probability, sport, slips) => {
  const p = Number(probability);
  const sample = slips.filter(slip => slip.sport === sport && slip.status !== "pending" &&
    Math.floor(Number(slip.predictedProbability) * 10) === Math.floor(p * 10));
  if (sample.length < 5) return p;
  const wins = sample.filter(slip => slip.status === "won").length;
  const observed = (wins + 2) / (sample.length + 4);
  const weight = Math.min(.25, sample.length / 80);
  return Math.max(.001, Math.min(.999, p * (1 - weight) + observed * weight));
};

function displayCandidateNumbers(numbers = [], seed = "") {
  const values = [...numbers];
  // Older browser-stored forecasts were saved in ascending order. Rotate them
  // deterministically for display only; this does not imply selection order.
  if (values.length > 1 && values.every((value, index) => index === 0 || values[index - 1] < value)) {
    const offset = Math.max(1, String(seed).split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) % (values.length - 1));
    return [...values.slice(offset), ...values.slice(0, offset)];
  }
  return values;
}

function QuickDrawPage({ data, active = false }) {
  const [clock, setClock] = useState(() => Date.now());
  const [predictions, setPredictions] = useState(readQuickDrawPredictionHistory);
  const dataRef = useRef(data);
  const predictionIntervalBucket = useRef(Math.floor(Date.now() / 240000));
  useEffect(() => { dataRef.current = data; }, [data]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const draws = data?.modelDraws ?? data?.latestDraws ?? [];
    if (!draws.length) return;
    setPredictions(current => {
      let changed = false;
      const chronological = [...draws].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      const graded = current.map(prediction => {
        if (prediction.resultDrawId) return prediction;
        const nextDraw = chronological.find(draw => Date.parse(draw.timestamp) > Date.parse(prediction.createdAt));
        if (!nextDraw) return prediction;
        const actual = new Set((nextDraw.numbers ?? []).map(Number));
        const matchedNumbers = prediction.numbers.filter(number => actual.has(Number(number)));
        changed = true;
        return { ...prediction, resultDrawId: nextDraw.id, resultDrawAt: nextDraw.timestamp, matchedNumbers };
      });
      if (changed) {
        const trimmed = graded.slice(-500);
        try { localStorage.setItem(QUICKDRAW_PREDICTIONS_KEY, JSON.stringify(trimmed)); } catch {}
        return trimmed;
      }
      return current;
    });
  }, [data?.latestDraws]);

  // A newly published official draw is the learning event: grade the prior forecast,
  // then train and save the next forecast using the updated history.
  useEffect(() => {
    const draws = dataRef.current?.modelDraws ?? dataRef.current?.latestDraws ?? [];
    if (!draws.length) return;
    const latest = [...draws].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
    if (!latest?.id) return;
    const existing = readQuickDrawPredictionHistory();
    if (existing.some(item => item.afterDrawId === latest.id)) return;
    const next = makeQuickDrawPrediction(draws, "after-" + latest.id, Date.now() + 240000);
    next.afterDrawId = latest.id;
    const updated = [...existing, next].slice(-500);
    try { localStorage.setItem(QUICKDRAW_PREDICTIONS_KEY, JSON.stringify(updated)); } catch {}
    setPredictions(updated);
  }, [data?.latestDraws?.[0]?.id, data?.modelDraws?.[0]?.id]);

  // The four-minute countdown is an actual forecast cadence, not just a visual clock.
  // Recalculate once when its bucket rolls over, even if the publisher has not exposed
  // a new draw yet. The new bucket seeds tie-breaking without fabricating new evidence.
  useEffect(() => {
    const bucket = Math.floor(clock / 240000);
    if (bucket <= predictionIntervalBucket.current) return;
    predictionIntervalBucket.current = bucket;
    const draws = dataRef.current?.modelDraws ?? dataRef.current?.latestDraws ?? [];
    if (!draws.length) return;
    const existing = readQuickDrawPredictionHistory();
    if (existing.some(item => item.timerBucket === bucket)) return;
    const latest = [...draws].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
    let next = makeQuickDrawPrediction(draws, "timer-" + bucket, (bucket + 1) * 240000);
    const previous = existing[existing.length - 1];
    // Ensure a visible forecast refresh at each timer rollover. If weighted sampling
    // happens to repeat the same five picks, retry with a deterministic alternate seed.
    for (let attempt = 1; previous?.numbers?.length === 5 &&
      next.numbers.join(",") === previous.numbers.join(",") && attempt <= 12; attempt++) {
      next = makeQuickDrawPrediction(draws, "timer-" + bucket + "-retry-" + attempt, (bucket + 1) * 240000);
    }
    next.timerBucket = bucket;
    next.refreshReason = "four-minute timer";
    next.afterDrawId = latest?.id ?? null;
    const updated = [...existing, next].slice(-500);
    try { localStorage.setItem(QUICKDRAW_PREDICTIONS_KEY, JSON.stringify(updated)); } catch {}
    setPredictions(updated);
  }, [clock]);

  const latestDraws = (data?.latestDraws ?? []).slice(0, 10);
  const modelBacktest = useMemo(() => backtestQuickDrawModel(data?.modelDraws ?? latestDraws), [data?.modelDraws, latestDraws.length]);
  const latestDraw = latestDraws[0] ?? null;
  const currentPrediction = predictions[predictions.length - 1] ?? null;
  const nextPredictionAt = (Math.floor(clock / 240000) + 1) * 240000;
  const remainingMs = Math.max(0, nextPredictionAt - clock);
  const countdown = "00:" + String(Math.floor(remainingMs / 60000)).padStart(2, "0") + ":" +
    String(Math.floor((remainingMs % 60000) / 1000)).padStart(2, "0");
  const graded = predictions.filter(item => Array.isArray(item.matchedNumbers));
  const totalMatches = graded.reduce((sum, item) => sum + item.matchedNumbers.length, 0);
  const totalPicks = graded.length * 5;

  return <section className="research-schedule quickdraw-page">
    <div className="section-heading"><div><div className="eyebrow">QUICKDRAW · OFFICIAL RESULTS + NUMBER RESEARCH</div><h2>QuickDraw</h2><p>In-app results board, published draw history, and five-number statistical forecasts.</p></div><span className="count">{latestDraws.length}/10 recent draws</span></div>
    <div className="quickdraw-live-panel">
      <div className="quickdraw-live-heading"><div><span className="live-indicator"></span><b>LATEST OFFICIAL DRAW</b></div><a href="https://nylottery.ny.gov/live-drawings/quickdraw/" target="_blank" rel="noreferrer">Open official live board ↗</a></div>
      {latestDraw ? <>
        <div className="quickdraw-native-board">
          <div className="quickdraw-board-topline"><span>DRAW {latestDraw.drawNumber ? "#" + latestDraw.drawNumber : "RESULT"}</span><span>20 WINNING NUMBERS</span></div>
          <div className="quickdraw-board-balls" aria-label="Latest published official QuickDraw numbers">
            {(latestDraw.numbers ?? []).map((number, index) => <span key={String(number) + "-" + index} style={{ animationDelay: (index * 35) + "ms" }}>{String(number).padStart(2, "0")}</span>)}
          </div>
          <div className="quickdraw-board-footer"><span>Published result time</span><b>{dateTime(latestDraw.timestamp)}</b></div>
        </div>
      </> : <div className="empty compact">Waiting for the official results archive to publish a draw. Open the Lottery's official board for the provider's current display.</div>}
      <p className="muted">QuickDraw results are checked across official and third-party pages in parallel. Third-party pages may republish official data, so matching feeds are cross-checks rather than independent draw authorities. Only verified ordered results train selection-order learning.</p>
      <div className="quickdraw-source-status">
        <div className="eyebrow">MULTI-SOURCE MONITOR · LAST CHECK {dateTime(data?.liveSourceCheckedAt ?? data?.checkedAt)}</div>
        {(data?.sourceChecks ?? []).map(source => <div className="quickdraw-source-row" key={source.id}>
          <span className={source.status === "ok" ? "state settled" : source.status === "stale" ? "state pending" : "state unavailable"}>{source.status === "ok" ? "ONLINE" : source.status === "stale" ? "STALE" : source.status === "archive" ? "ARCHIVE" : "UNAVAILABLE"}</span>
          <span>{source.name}</span>
          <span>{source.drawNumber ? "#" + source.drawNumber : source.error ?? "Waiting for check"}</span>
        </div>)}
        <p className="muted">{data?.successfulSourceCount ?? 0} of {(data?.sourceChecks ?? []).length} endpoints are current. {(data?.sourceChecks ?? []).filter(source => source.status === "stale").length} stale; {(data?.sourceChecks ?? []).filter(source => source.status === "archive").length} archive-only. {data?.latestAgreement?.sourceCount > 1 ? "Matching draw ID found across " + data.latestAgreement.sourceCount + " sources." : "No multi-source draw agreement yet."}</p>
      </div>
    </div>
    <div className="quickdraw-prediction-panel">
      <div className="quickdraw-panel-heading"><div><div className="eyebrow">STATISTICAL NUMBER FORECAST</div><h3>AI QuickDraw predictions</h3><p>Five distinct numbers combine recent trends, same-time-of-day patterns, and each number’s historical position in the 20-number draw sequence. A newly detected draw or each four-minute timer rollover triggers a fresh forecast.</p></div><span className="state open">5-NUMBER LIMIT</span></div>
      {currentPrediction?.numbers?.length === 5 ? <>
        <div className="quickdraw-prediction-balls">{(currentPrediction.predictedOrder ?? displayCandidateNumbers(currentPrediction.numbers, currentPrediction.id)).map(number => <span key={number}>{String(number).padStart(2, "0")}</span>)}</div>
        {currentPrediction.predictedOrder ? <p className="muted">Estimated selection order (earliest → latest), trained only on {currentPrediction.sequenceDrawsUsed} verified ordered draws.</p> : <p className="featured-disclaimer">These five candidates are displayed in a varied order for readability; their display order is not a forecast of draw order. The feed currently has {currentPrediction.sequenceDrawsUsed ?? 0} verified ordered draws; sorted historical results are excluded from sequence learning. Order predictions will activate after at least 20 verified ordered draws are collected.</p>}
      </> : <div className="empty compact">Waiting for historical draw data before generating the first forecast.</div>}
      <div className="quickdraw-stats">
        <div><span>NEXT RESULT CHECK IN</span><b>{countdown}</b></div>
        <div><span>GRADED FORECASTS</span><b>{graded.length}</b></div>
        <div><span>HISTORICAL MATCHES</span><b>{totalMatches}/{totalPicks || 0}</b></div>
        <div><span>TIME-AWARE AVG</span><b>{modelBacktest.evaluatedDraws ? modelBacktest.averageHits.toFixed(2) + "/5" : "Collecting"}</b></div>
      </div>
      <p className="featured-disclaimer">Walk-forward test: {modelBacktest.evaluatedDraws} past draws · time-aware average {modelBacktest.averageHits.toFixed(2)}/5 · recent-frequency baseline {modelBacktest.overallAverageHits.toFixed(2)}/5 · random expectation 1.25/5. Latest forecast uses {currentPrediction?.timeWindowDraws ?? 0} draws near {currentPrediction?.timeWindow ?? "the target time"}. Historical differences are descriptive, not proof of an edge; QuickDraw is random.</p>
      <div className="quickdraw-history-list"><div className="eyebrow">PREVIOUS 20 FIVE-NUMBER PREDICTIONS · MATCHES AGAINST THE NEXT AVAILABLE DRAW</div>
        {predictions.slice(-20).reverse().map(item => <article key={item.id}>
          <div><b>{(item.predictedOrder ?? displayCandidateNumbers(item.numbers, item.id)).map(number => String(number).padStart(2, "0")).join(" · ")}</b><small>{dateTime(item.createdAt)} · {item.predictedOrder ? "ordered forecast" : "candidate set · order not predicted"}</small></div>
          <span className={item.resultDrawId ? "state settled" : "state pending"}>{item.resultDrawId ? item.matchedNumbers.length + "/5 hits · " + (item.matchedNumbers.length * 20) + "% accuracy" : "AWAITING DRAW"}</span>
        </article>)}
      </div>
    </div>
    <div className="section-heading"><div><div className="eyebrow">VERIFIED HISTORICAL RESULTS</div><h2>Last 10 QuickDraw results</h2><p>Newest first · 20 winning numbers per draw</p></div></div>
    {latestDraws.length ? <div className="quickdraw-results-grid">{latestDraws.map((draw, index) => <article className="quickdraw-result-card" key={draw.id ?? draw.timestamp}>
      <div className="game-head"><div><div className="kicker">{index === 0 ? "MOST RECENT DRAW" : "DRAW " + (index + 1)}</div><h3>{draw.drawNumber ? "Draw #" + draw.drawNumber : "QuickDraw result"}</h3></div><span className="state settled">{dateTime(draw.timestamp)}</span></div>
      <div className="quickdraw-result-balls">{(draw.numbers ?? []).map((number, numberIndex) => <span key={String(number) + "-" + numberIndex}>{String(number).padStart(2, "0")}</span>)}</div>
    </article>)}</div> : <div className="empty">The historical archive has not published its recent-result snapshot yet. The official board remains available through the link above.</div>}
    <footer>Official live board link is above · Last source check {dateTime(data?.liveSourceCheckedAt ?? data?.checkedAt ?? data?.updatedAt)} · Background checks run every five minutes; forecasts are recalculated in this browser after each four-minute timer rollover and whenever a new draw is detected. Historical archive remains the fallback.</footer>
  </section>;
}
function TonightSchedule({ events = [] }) {
  const easternDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const todaysGames = events.filter(event => {
    const start = new Date(event.commence_time ?? event.commenceTime ?? "");
    if (!Number.isFinite(start.getTime())) return false;
    const day = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(start);
    const status = String(event.status ?? "");
    return day === easternDay && !/FINAL|CANCEL|POSTPONED/i.test(status);
  }).sort((a, b) => Date.parse(a.commence_time ?? a.commenceTime) - Date.parse(b.commence_time ?? b.commenceTime));
  if (!todaysGames.length) return <section className="research-schedule"><div className="section-heading"><div><div className="eyebrow">EASTERN TIME</div><h2>Tonight’s schedule</h2></div></div><p className="muted">No remaining games scheduled today.</p></section>;
  return <section className="research-schedule">
    <div className="section-heading"><div><div className="eyebrow">ESPN OFFICIAL SCHEDULE · EASTERN TIME</div><h2>Tonight’s games</h2></div><span className="count">{todaysGames.length} games</span></div>
    <div className="cards">{todaysGames.map(game => {
      const live = game.is_live || /IN_PROGRESS|HALFTIME|END_PERIOD|STATUS_IN_PROGRESS|STATUS_END_PERIOD|STATUS_HALFTIME/i.test(String(game.status ?? ""));
      const time = new Date(game.commence_time ?? game.commenceTime);
      return <article className={"game-card" + (live ? " is-live" : "")} key={String(game.id ?? game.espnId)}>
        <div className="game-head"><div><div className="kicker">{live ? (game.statusDetail ?? "IN PROGRESS") : "STARTS " + time.toLocaleTimeString("en-US", {timeZone:"America/New_York",hour:"numeric",minute:"2-digit"}) + " ET"}</div><h3>{game.away_team ?? game.awayTeam} <i>@</i> {game.home_team ?? game.homeTeam}</h3></div><span className={"state " + (live ? "open" : "pending")}>{live ? "LIVE" : "SCHEDULED"}</span></div>
        <div className="broadcast-line"><span>TV</span><b>{Array.isArray(game.broadcastNetworks) && game.broadcastNetworks.length ? game.broadcastNetworks.join(" · ") : (game.broadcast || "Not confirmed")}</b>{!(Array.isArray(game.broadcastNetworks) && game.broadcastNetworks.length) && !game.broadcast ? <a href={"https://www.google.com/search?q=" + encodeURIComponent("where to watch " + (game.away_team ?? game.awayTeam) + " vs " + (game.home_team ?? game.homeTeam) + " game") } target="_blank" rel="noreferrer">Check Google TV listings ↗</a> : null}</div>
        {live ? <div className="game-stats"><div><span>{game.away_team ?? game.awayTeam}</span><b>{game.away_score ?? "—"}</b></div><div><span>{game.home_team ?? game.homeTeam}</span><b>{game.home_score ?? "—"}</b></div><div><span>Game status</span><b>{game.statusDetail ?? "In progress"}</b></div></div> : null}
      </article>;
    })}</div>
  </section>;
}

function LiveScores({ data, league, fallbackEvents = [] }) {
  const statpadGames = (data?.sports?.[league]?.games ?? []).filter(game => game.live);
  const espnGames = (fallbackEvents ?? []).filter(event =>
    event.is_live || /IN_PROGRESS|HALFTIME|LIVE/i.test(String(event.status ?? ""))
  ).map(event => ({
    id: String(event.id ?? event.espnId),
    status: event.statusDetail ?? event.status ?? "LIVE",
    away: event.away_team, home: event.home_team,
    awayScore: event.away_score, homeScore: event.home_score,
    start: event.commence_time
  }));
  const seen = new Set(statpadGames.map(game => String(game.id)));
  const games = [...statpadGames, ...espnGames.filter(game => !seen.has(String(game.id)))];
  if (!games.length) return null;
  return <section className="research-schedule">
    <div className="section-heading"><div><div className="eyebrow">LIVE SCOREBOARD · ESPN + STATPAD</div><h2>Games in progress</h2></div><span className="count">{games.length} live</span></div>
    <div className="cards">{games.map(game => <article className="game-card is-live" key={game.id}>
      <div className="game-head"><div><div className="kicker">{String(game.status ?? "LIVE").replaceAll("_", " ")}</div><h3>{game.away} @ {game.home}</h3></div>
        <span className="state open">LIVE</span></div>
      <div className="game-stats"><div><span>{game.away}</span><b>{game.awayScore ?? "—"}</b></div><div><span>{game.home}</span><b>{game.homeScore ?? "—"}</b></div><div><span>Start</span><b>{dateTime(game.start)}</b></div></div>
    </article>)}</div>
  </section>;
}

function LegRow({ leg, index }) {
  const model = leg.model ?? {};
  return <div className="forecast-row" key={leg.id}>
    <div className="forecast-index">{String(index + 1).padStart(2, "0")}</div>
    <div className="forecast-main">
      <b>{leg.player}</b>
      <div className="forecast-number">{model.projectedStat == null ? "—" : Number(model.projectedStat).toFixed(1)} <span>{marketName(leg.market)}</span></div>
      <small>{leg.side} {leg.point} · L5 {model.last5 ?? "—"} · L10 {model.last10 ?? "—"} · L20 {model.last20 ?? "—"} · {model.sampleSize ?? "—"} total games{model.opponentSampleSize >= 4 ? " · vs " + (leg.opponentTeam ?? "opponent") + ": " + model.opponentSampleSize + " historical games" : ""}</small>
    </div>
    <div className="forecast-side"><strong>{percent(model.probability ?? leg.probability)}</strong><small>Model estimate</small><span>{american(model.price ?? leg.price)} fair odds</span></div>
  </div>;
}

function GameBuilder({ game, index, isInWallet, walletSlips, sport }) {
  const simulation = useMemo(() => simulateGameParlay(game, 100), [game]);
  const rawSummary = game.complete ? summarizeParlay(game.legs, AUTO_STAKE) : null;
  const summary = rawSummary ? { ...rawSummary, probability: calibratedComboProbability(rawSummary.probability, sport, walletSlips) } : null;
  return <article className="game-card history-game-card">
    <div className="game-head">
      <div><div className="kicker">POLYMARKET RESEARCH COMBO #{index + 1} · {dateTime(game.commenceTime)}</div><h3>{game.awayTeam} <i>@</i> {game.homeTeam}</h3></div>
      <span className={"state " + (game.complete ? "open" : "pending")}>{game.complete ? "10-LEG PARLAY" : "INCOMPLETE"}</span>
    </div>
    {summary ? <>
      <div className="game-stats">
        <div><span>Automatic paper stake</span><b>{money(AUTO_STAKE)}</b></div>
        <div><span>Illustrative return</span><b>{money(summary.payout)}</b></div>
        <div><span>Combined estimate</span><b>{percent(summary.probability)}</b></div>
        <div><span>Selections</span><b>10 / 10</b></div>
      </div>
      <div className="game-odds-comparison" aria-label="Simulation and research odds"><div><span>100-RUN SIMULATED ODDS</span><strong>{american(simulation.simulatedOdds)}</strong><small>{simulation.wins}/{simulation.runs} simulated parlays hit · {percent(simulation.simulatedProbability)}</small></div><div><span>RESEARCH-PREDICTED ODDS</span><strong>{american(simulation.researchOdds)}</strong><small>{percent(simulation.researchProbability)} estimated chance · player-history model</small></div></div>\n      <div className="forecast-list">{game.legs.map((leg, index) => <LegRow key={leg.id} leg={leg} index={index} />)}</div>
      <p className="wallet-inline-note">{isInWallet ? "Automatic $5 paper bet recorded in the Virtual Wallet." : "Automatic $5 paper bet will be placed when this parlay is published."}</p>
      <p className="featured-disclaimer">Player-stat lines and research odds are model estimates, not live sportsbook quotes. 100-run simulated odds are still experimental and may vary from the research estimate. Virtual credits only; combined research probability assumes independence.</p>
    </> : <div className="empty compact"><b>{game.legs.length} of 10 selections available</b><p>{game.availableCount} qualifying projections found for this matchup. The builder will not invent or duplicate selections. More distinct player history is needed to complete this parlay.</p></div>}
  </article>;
}


function PrizePicksPage({ propsData }) {
  const [sport, setSport] = useState("basketball_nba");
  const sportLabel = sport === "basketball_nba" ? "NBA" : "NFL";
  const rows = propsData?.sports?.[sport]?.props ?? [];
  const entry = useMemo(() => buildPrizePicksEntry(rows, sport, Date.now(), 6), [rows, sport]);
  const combinedEstimate = entry.legs.reduce((value, leg) =>
    value * Number(leg.model?.probability ?? leg.probability), 1);
  return <section className="prizepicks-page">
    <div className="builder-hero prizepicks-hero">
      <div className="hero-topline"><span className="hero-dot"></span> PLAYER PROPS · RESEARCH GENERATED</div>
      <div className="hero-title"><span>SEPARATE ENTRIES BY SPORT</span><h1>PrizePicks <em>Builder</em></h1>
        <p>Six-pick entries built from recent player performance and upcoming game schedules.</p></div>
    </div>
    <div className="featured-controls">
      <div><div className="eyebrow">GENERATED ENTRY</div><h2>{sportLabel} 6-pick entry</h2>
        <p>One selection per player. NFL and NBA are kept separate.</p></div>
    </div>
    <nav className="sport-tabs" aria-label="Choose PrizePicks sport">
      <button className={sport === "basketball_nba" ? "selected" : ""} onClick={() => setSport("basketball_nba")}>NBA <span>PRIZEPICKS</span></button>
      <button className={sport === "football_nfl" ? "selected" : ""} onClick={() => setSport("football_nfl")}>NFL <span>PRIZEPICKS</span></button>
    </nav>
    <div className="metrics">
      <div className="metric"><span>QUALIFYING PROPS</span><strong>{entry.candidateCount}</strong><small>{sportLabel} · next 7 days</small></div>
      <div className="metric"><span>ENTRY PICKS</span><strong>{entry.legs.length}/6</strong><small>Unique players</small></div>
      <div className="metric"><span>MODEL COMBINED ESTIMATE</span><strong>{entry.complete ? percent(combinedEstimate) : "—"}</strong><small>Illustrative only</small></div>
      <div className="metric"><span>PROJECTION UPDATED</span><strong>{propsData?.generatedAt ? new Date(propsData.generatedAt).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}) : "—"}</strong><small>ESPN player history</small></div>
    </div>
    {entry.complete ? <article className="game-card history-game-card prizepicks-entry">
      <div className="game-head"><div><div className="kicker">RESEARCH-BASED · {sportLabel}</div><h3>{sportLabel} PrizePicks-style entry</h3></div><span className="state open">6 PICKS</span></div>
      <div className="forecast-list">{entry.legs.map((leg,index) => <div className="forecast-row" key={leg.id}>
        <div className="forecast-index">{String(index+1).padStart(2,"0")}</div>
        <div className="forecast-main"><b>{leg.player}</b>
          <div className="forecast-number">{leg.side === "Over" ? "MORE" : "LESS"} {leg.prizePicksEstimatedLine} <span>{marketName(leg.market)}</span></div>
          <small>{leg.team} · vs {leg.side === "Over" ? "line over" : "line under"} · L5 {leg.model?.last5 ?? "—"} · L10 {leg.model?.last10 ?? "—"} · L20 {leg.model?.last20 ?? "—"}</small>
        </div>
        <div className="forecast-side"><strong>{percent(leg.model?.probability ?? leg.probability)}</strong><small>Model estimate</small><span>{leg.model?.sampleSize ?? "—"} game sample</span></div>
      </div>)}</div>
      <p className="featured-disclaimer">All six lines are estimated from ESPN game-log projections and are not verified live PrizePicks board lines. Confirm the exact player, market, line, and game availability in PrizePicks before using an entry. Combined estimate assumes independent outcomes; player props may be correlated.</p>
    </article> : <div className="empty">
      <b>{entry.legs.length} of 6 qualifying picks currently available.</b>
      <p>The generator will not invent picks or repeat players to fill an entry. More upcoming-game player projections are needed for a complete six-pick entry.</p>
    </div>}
    <footer>Source: ESPN public player game logs and schedules · Lines are research estimates, not live PrizePicks quotes. PrizePicks payouts and entry rules are not modeled.</footer>
  </section>;
}

function VirtualWalletPage({ wallet, onReset }) {
  const goalStart = new Date(wallet.goalStartedAt || new Date().toISOString());
  const goalDeadline = new Date(goalStart);
  goalDeadline.setMonth(goalDeadline.getMonth() + 6);
  const goalProgress = Math.max(0, Math.min(100, (Number(wallet.balance) / GOAL_CREDITS) * 100));
  const goalRemaining = Math.max(0, GOAL_CREDITS - Number(wallet.balance));
  const daysRemaining = Math.max(0, Math.ceil((goalDeadline.getTime() - Date.now()) / 86400000));
  const settled = wallet.slips.filter(slip => slip.status !== "pending");
  const won = settled.filter(slip => slip.status === "won");
  const lost = settled.filter(slip => slip.status === "lost");
  const pending = wallet.slips.filter(slip => slip.status === "pending");
  const staked = wallet.slips.reduce((sum, slip) => sum + Number(slip.stake || 0), 0);
  const net = wallet.balance - STARTING_CREDITS;
  return <section className="wallet-page">
    <div className="builder-hero">
      <div className="hero-topline"><span className="hero-dot"></span> SIMULATED CREDITS · NO REAL MONEY</div>
      <div className="hero-title"><span>VIRTUAL TRACK RECORD</span><h1>Virtual <em>Wallet</em></h1><p>The algorithm automatically stakes $5 virtual credits on every complete daily NFL and NBA parlay it generates—even when you are viewing the other league—and uses settled results to calibrate future estimates.</p></div>
    </div>
    <div className="wallet-metrics">
      <div className="wallet-balance"><span>AVAILABLE CREDITS</span><strong>{money(wallet.balance)}</strong><small>Starting balance: {money(STARTING_CREDITS)} virtual credits</small></div>
      <div className="metric"><span>OPEN PARLAYS</span><strong>{pending.length}</strong><small>Awaiting verified results</small></div>
      <div className="metric"><span>WIN / LOSS RECORD</span><strong>{won.length} – {lost.length}</strong><small>{settled.length ? percent(won.length / settled.length) + " hit rate" : "No settled parlays yet"} · wins ÷ settled entries</small></div>
      <div className="metric"><span>NET SIMULATED P/L</span><strong className={net >= 0 ? "wallet-positive" : "wallet-negative"}>{net >= 0 ? "+" : ""}{money(net)}</strong><small>{money(staked)} total stakes placed</small></div>
    </div>
    <div className="wallet-goal">
      <div className="wallet-goal-head"><div><div className="eyebrow">SIX-MONTH PAPER CHALLENGE</div><h2>$500 → $10,000 goal</h2><p>Target date: {goalDeadline.toLocaleDateString()} · {daysRemaining} days remaining</p></div><strong>{goalProgress.toFixed(2)}%</strong></div>
      <div className="wallet-goal-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={goalProgress}><span style={{width: goalProgress + "%"}} /></div>
      <div className="wallet-goal-stats"><span>Current paper balance <b>{money(wallet.balance)}</b></span><span>Target <b>{money(GOAL_CREDITS)}</b></span><span>Remaining <b>{money(goalRemaining)}</b></span></div>
      <p className="wallet-goal-warning">This is an aspirational tracking target, not a forecast or promise. Reaching $10,000 from $500 in six months would require about 64.7% compounded growth every month. The app must not chase the target by increasing stakes or presenting risky picks as safe; protect the paper bankroll and report actual results honestly.</p>
    </div>
    <div className="wallet-learning">
      <b>How the learning loop works</b>
      <p>Individual player props are graded against ESPN game logs and feed the model’s historical probability calibration. Every settled parlay—including losses—becomes feedback. The model compares predicted combo probabilities with actual all-legs outcomes and adjusts future combo confidence after at least five comparable settled entries. This is statistical calibration, not automatic retraining of a new AI model. Results are stored in this browser only; they are not uploaded.</p>
    </div>
    <div className="section-heading"><div><div className="eyebrow">PAPER BET HISTORY</div><h2>Your parlays</h2></div><span className="count">{wallet.slips.length} total</span></div>
    {wallet.slips.length ? <div className="cards">{[...wallet.slips].reverse().map(slip => <article className="game-card history-game-card wallet-slip" key={slip.id}>
      <div className="game-head"><div><div className="kicker">{slip.sport} · {dateTime(slip.commenceTime)}</div><h3>{slip.awayTeam} <i>@</i> {slip.homeTeam}</h3></div><span className={"state " + (slip.status === "won" ? "open" : slip.status === "lost" ? "closed" : "pending")}>{slip.status === "won" ? "WON" : slip.status === "lost" ? "LOST" : "PENDING"}</span></div>
      <div className="game-stats">
        <div><span>Stake</span><b>{money(slip.stake)} cr</b></div>
        <div><span>Potential return</span><b>{money(slip.payout)} cr</b></div>
        <div><span>Predicted chance</span><b>{percent(slip.predictedProbability)}</b></div>
        <div><span>Settled return</span><b>{slip.status === "pending" ? "—" : money(slip.returned ?? 0) + " cr"}</b></div>
      </div>
      <div className="wallet-leg-summary">{slip.legs.map((leg, i) => <span key={leg.id} className="wallet-leg">{String(i + 1).padStart(2,"0")} · {leg.player}: {leg.side} {leg.point} {leg.result ? "· " + leg.result.toUpperCase() : ""}</span>)}</div>
      <small className="wallet-timestamp">Added {dateTime(slip.createdAt)}{slip.settledAt ? " · Settled " + dateTime(slip.settledAt) : ""}</small>
    </article>)}</div> : <div className="empty"><b>Your wallet is ready.</b><p>The algorithm automatically places a $5 virtual-credit stake on every complete generated ten-leg NFL and NBA parlay, without an Add Parlay button or manual action. Bets and results appear here.</p></div>}
    <p className="featured-disclaimer">This is a local educational simulation. No real money, deposits, withdrawals, sportsbook accounts, or actual wagers are involved. Resetting clears this browser’s virtual wallet history.</p>
    <button className="wallet-reset" onClick={onReset} disabled={!wallet.slips.length}>Reset virtual wallet</button>
  </section>;
}

export default function App() {
  const [sport, setSport] = useState("NFL");
  const [page, setPage] = useState("builder");
  const [wallet, setWallet] = useState(readWallet);
  const [propsData, setPropsData] = useState(null);
  const [scheduleData, setScheduleData] = useState(null);
  const [quickDraw, setQuickDraw] = useState(null);
  const [statpad, setStatpad] = useState(null);
  const [predictionHistory, setPredictionHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedErrors, setFeedErrors] = useState([]);
  const [lastRefresh, setLastRefresh] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const base = import.meta.env.BASE_URL || "./";
    const read = async file => {
      const response = await fetch(base + "data/" + file + "?v=" + Date.now(), { cache: "no-store" });
      if (!response.ok) throw new Error(file + " returned HTTP " + response.status);
      return response.json();
    };
    const [props, schedule, draw, liveFeed, history] = await Promise.allSettled([
      read("player-props.json"), read("dfs-projections.json"), read("quickdraw.json"), read("statpad-live.json"), read("prediction-history.json")
    ]);
    const errors = [];
    if (props.status === "fulfilled") setPropsData(props.value);
    else errors.push("Player projections: " + props.reason.message);
    if (schedule.status === "fulfilled") setScheduleData(schedule.value);
    else errors.push("Schedules: " + schedule.reason.message);
    if (draw.status === "fulfilled") setQuickDraw(draw.value);
    else errors.push("Quick Draw: " + draw.reason.message);
    if (liveFeed.status === "fulfilled") setStatpad(liveFeed.value);
    if (history.status === "fulfilled") setPredictionHistory(history.value);
    else errors.push("Prediction history: " + history.reason.message);
    setFeedErrors(errors);
    setLastRefresh(new Date().toISOString());
    setLoading(false);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(WALLET_KEY, JSON.stringify(wallet)); } catch { /* Browser storage may be disabled. */ }
  }, [wallet]);

  useEffect(() => {
    load();
    const refresh = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(refresh);
  }, [load]);

  // Poll the published QuickDraw archive every four minutes; a new published draw triggers model learning.
  useEffect(() => {
    const base = import.meta.env.BASE_URL || "./";
    const refreshQuickDraw = async () => {
      try {
        const response = await fetch(base + "data/quickdraw.json?v=" + Date.now(), { cache: "no-store" });
        if (!response.ok) throw new Error("QuickDraw refresh returned HTTP " + response.status);
        setQuickDraw(await response.json());
      } catch {
        // Keep the last verified snapshot visible; the countdown remains due
        // until a newer successful data file is published.
      }
    };
    const timer = setInterval(refreshQuickDraw, 4 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const resetWallet = () => setWallet(newWallet());

  useEffect(() => {
    const outcomes = new Map((predictionHistory?.predictions ?? []).filter(item => item.result).map(item => [String(item.id), item]));
    if (!outcomes.size) return;
    setWallet(current => {
      let changed = false;
      const slips = current.slips.map(slip => {
        if (slip.status !== "pending") return slip;
        const legs = slip.legs.map(leg => {
          const outcome = outcomes.get(String(leg.id));
          return outcome ? { ...leg, result: outcome.result, actual: outcome.actual } : leg;
        });
        if (!legs.every(leg => ["win", "loss", "push"].includes(leg.result))) return legs.some((leg, i) => leg !== slip.legs[i]) ? (changed = true, { ...slip, legs }) : slip;
        const hasLoss = legs.some(leg => leg.result === "loss");
        const activeLegs = legs.filter(leg => leg.result !== "push");
        const returned = hasLoss ? 0 : Number((slip.stake * activeLegs.reduce((value, leg) => value * decimalOdds(leg.price), 1)).toFixed(2));
        changed = true;
        return { ...slip, legs, status: hasLoss ? "lost" : "won", returned, settledAt: new Date().toISOString() };
      });
      if (!changed) return current;
      const balance = Number((current.balance + slips.reduce((sum, slip) => sum + (slip.status === "pending" ? 0 : slip.returned ?? 0), 0) - current.slips.reduce((sum, slip) => sum + (slip.status === "pending" ? 0 : slip.returned ?? 0), 0)).toFixed(2));
      return { balance, slips };
    });
  }, [predictionHistory]);

  const config = SPORT_CONFIG[sport];
  const sportData = propsData?.sports?.[config.key] ?? {};
  const calibration = predictionHistory?.summary?.sports?.[config.key] ?? {};
  const events = scheduleData?.research?.sports?.[config.key]?.events ?? [];
  const allGames = useMemo(() => buildGameParlays({
    events, props: sportData.props ?? [], sportKey: config.key
  }), [events, sportData.props, config.key]);
  const easternToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const dailyGames = allGames.filter(game => {
    const start = new Date(game.commenceTime ?? "");
    return Number.isFinite(start.getTime()) && new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(start) === easternToday;
  });
  const games = dailyGames.filter(game => game.complete)
    .sort((a, b) => calibratedComboProbability(summarizeParlay(b.legs, AUTO_STAKE).probability, sport, wallet.slips) - calibratedComboProbability(summarizeParlay(a.legs, AUTO_STAKE).probability, sport, wallet.slips))
    .slice(0, 5);

  // Generate both leagues' daily sets independently so the algorithm can
  // paper-bet every complete parlay without requiring the user to open each tab.
  const allDailyParlays = useMemo(() => ["NFL", "NBA"].flatMap(sportName => {
    const sportKey = SPORT_CONFIG[sportName].key;
    const leagueEvents = scheduleData?.research?.sports?.[sportKey]?.events ?? [];
    const leagueProps = propsData?.sports?.[sportKey]?.props ?? [];
    return buildGameParlays({ events: leagueEvents, props: leagueProps, sportKey })
      .filter(game => {
        const start = new Date(game.commenceTime ?? "");
        return game.complete && Number.isFinite(start.getTime()) &&
          new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
          }).format(start) === easternToday;
      })
      .sort((a, b) =>
        calibratedComboProbability(summarizeParlay(b.legs, AUTO_STAKE).probability, sportName, wallet.slips) -
        calibratedComboProbability(summarizeParlay(a.legs, AUTO_STAKE).probability, sportName, wallet.slips)
      )
      .slice(0, 5)
      .map(game => ({ ...game, sportName }));
  }), [scheduleData, propsData, easternToday, wallet.slips]);

  useEffect(() => {
    if (loading || !allDailyParlays.length) return;
    setWallet(current => {
      const knownGames = new Set(current.slips.map(slip => `${slip.sport}:${slip.gameId}`));
      let balance = Number(current.balance);
      const newSlips = [];
      for (const { sportName, ...game } of allDailyParlays) {
        const key = `${sportName}:${game.id}`;
        if (knownGames.has(key) || balance < AUTO_STAKE) continue;
        const summary = summarizeParlay(game.legs, AUTO_STAKE);
        newSlips.push({
          id: key, gameId: game.id, sport: sportName, awayTeam: game.awayTeam, homeTeam: game.homeTeam,
          commenceTime: game.commenceTime, createdAt: new Date().toISOString(), stake: AUTO_STAKE,
          payout: Number(summary.payout.toFixed(2)), predictedProbability: calibratedComboProbability(summary.probability, sportName, current.slips),
          status: "pending", returned: 0,
          legs: game.legs.map(leg => ({
            id: String(leg.id), player: leg.player, market: leg.market, side: leg.side, point: Number(leg.point),
            probability: Number(leg.model?.probability ?? leg.probability),
            price: Number(leg.model?.price ?? leg.price), result: null
          }))
        });
        knownGames.add(key);
        balance = Number((balance - AUTO_STAKE).toFixed(2));
      }
      return newSlips.length ? { ...current, balance, slips: [...current.slips, ...newSlips] } : current;
    });
  }, [allDailyParlays, loading]);

  const completeCount = games.length;
  const totalLegs = games.reduce((sum, game) => sum + game.legs.length, 0);

  const walletSettled = wallet.slips.filter(slip => slip.status === "won" || slip.status === "lost");
  const walletWins = walletSettled.filter(slip => slip.status === "won").length;
  const walletLosses = walletSettled.filter(slip => slip.status === "lost").length;
  const walletAccuracy = walletSettled.length ? (walletWins / walletSettled.length) * 100 : 0;

  return <main className="app-shell">
    <header className="header">
      <a className="wordmark" href="./"><span className="logo-mark">P</span><span>PARLAY<span>IQ</span><small>PLAYER HISTORY RESEARCH</small></span></a>
      <div className="header-right"><span className="live-indicator"></span><b>RESEARCH MODE</b><span className="header-divider">·</span><span>NO LIVE POLYMARKET QUOTES</span></div>
    </header>
    <nav className="main-nav" aria-label="Main pages">
      <button className={"wallet-nav-tab" + (page === "wallet" ? " active" : "")} onClick={() => setPage("wallet")}>Virtual Wallet <span className="wallet-nav-balance">{money(wallet.balance)} cr</span><span className="wallet-nav-record">{walletWins}-{walletLosses} W/L · {walletAccuracy.toFixed(0)}% hit rate</span></button>
      <button className={page === "builder" ? "active" : ""} onClick={() => setPage("builder")}>Parlay Builder</button>
      <button className={page === "prizepicks" ? "active" : ""} onClick={() => setPage("prizepicks")}>PrizePicks</button>
      <button className={page === "quickdraw" ? "active" : ""} onClick={() => setPage("quickdraw")}>QuickDraw</button>
      <button className={page === "showdown" ? "active" : ""} onClick={() => setPage("showdown")}>DraftKings Showdown</button>
    </nav>

    <div style={{ display: page === "quickdraw" ? "block" : "none" }}><QuickDrawPage data={quickDraw} active={page === "quickdraw"} /></div>

    {page === "wallet" ? <VirtualWalletPage wallet={wallet} onReset={resetWallet} /> : page === "prizepicks" ? <PrizePicksPage propsData={propsData} /> : page === "builder" ? <>
      <section className="builder-hero">
        <div className="hero-topline"><span className="hero-dot"></span> SIMPLE · RESEARCH-BASED · SPORT-SPECIFIC</div>
        <div className="hero-title"><span>FIVE DAILY COMBOS · TEN LEGS EACH</span><h1>Parlay <em>Builder</em></h1><p>Up to five separate NFL or NBA research combos per day, each with ten player-stat selections ranked from historical performance.</p></div>
      </section>
      <section className="featured-controls">
        <div><div className="eyebrow">TODAY'S EASTERN-TIME SLATE</div><h2>{sport} daily combos</h2><p>Up to five complete ten-leg parlays, one per game. NFL and NBA remain separate.</p></div>
        <div className="stake-control"><span>Automatic paper stake</span><b>{money(AUTO_STAKE)} per parlay</b></div>
      </section>
      <LiveScores data={statpad} league={config.key === "football_nfl" ? "nfl" : "nba"} fallbackEvents={events} />
      <TonightSchedule events={events} />
      <nav className="sport-tabs" aria-label="Choose sport">
        <button className={sport === "NFL" ? "selected" : ""} onClick={() => setSport("NFL")}>NFL <span>PARLAYS</span></button>
        <button className={sport === "NBA" ? "selected" : ""} onClick={() => setSport("NBA")}>NBA <span>PARLAYS</span></button>
      </nav>
      <section className="metrics">
        <div className="metric"><span>GAMES TODAY</span><strong>{dailyGames.length}</strong><small>{sport} · Eastern time</small></div>
        <div className="metric"><span>DAILY COMBOS</span><strong>{completeCount}/5</strong><small>10 verified research legs each</small></div>
        <div className="metric"><span>AVAILABLE PICKS</span><strong>{totalLegs}</strong><small>Selected model projections</small></div>
        <div className="metric"><span>MODEL TRACK RECORD</span><strong>{calibration.accuracy == null ? "Learning" : percent(calibration.accuracy)}</strong><small>{calibration.settled ?? 0} settled · {calibration.pending ?? 0} pending · {sportData.historyCoverage ? sportData.historyCoverage.playersWithAnyHistoricalSeason + "/" + sportData.historyCoverage.selectedPlayers + " players started; " + sportData.historyCoverage.completePercent + "% five-season queries complete" : "Historical backfill pending"}</small></div>
      </section>
      <div className="refresh-actions"><button className="refresh" onClick={load} disabled={loading}>{loading ? "Refreshing…" : "Refresh data"}</button><span className="muted">Last checked: {dateTime(lastRefresh)}</span></div>
      {feedErrors.map(error => <div className="feed-alert" key={error}><b>Data feed warning</b><span>{error}</span></div>)}
      {loading && !propsData ? <div className="empty">Loading NFL and NBA schedules and player-history projections…</div> :
        games.length ? <div className="cards">{games.map((game, index) => <GameBuilder key={game.id} game={game} index={index} walletSlips={wallet.slips} sport={sport} isInWallet={wallet.slips.some(slip => slip.gameId === game.id && slip.sport === sport)} />)}</div> :
        <div className="empty"><b>{dailyGames.length ? "No complete ten-leg " + sport + " combos are supported by today's available data." : "No " + sport + " games are scheduled today."}</b><p>The builder publishes up to five combos only when today's slate contains enough distinct, research-supported player props. It will not fabricate lines, reuse players to pad a parlay, or substitute future games.</p></div>}
      <p className="featured-disclaimer">Research-based paper-betting simulator. Every complete generated ten-leg parlay in either league automatically receives one $5 virtual-credit stake from the algorithm wallet; opening a sport tab is not required. No real wagers or money movement occur.</p>
      <footer>Research source: ESPN public player game logs · Schedule source: ESPN public scoreboard · Player model refresh: 7 AM and noon Eastern · Schedule refresh: hourly · Page refreshed {dateTime(lastRefresh)}</footer>
    </> : page === "showdown" ? <ShowdownOptimizer /> : null}
  </main>;
}
