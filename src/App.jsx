import ResearchLobby from "./ResearchLobby.jsx";
import ResearchNav from "./ResearchNav.jsx";
import { readSnapshot, feedErrorMessage, currentProjections } from "./data-feed.js";
import { readRoute, routeHash } from "./navigation.js";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LiveGames from "./LiveGames.jsx";
import ParlayAccuracy from "./ParlayAccuracy.jsx";
import QuickDrawLive from "./QuickDrawLive.jsx";
import ShowdownOptimizer from "./ShowdownOptimizer.jsx";
import { compareManualLine, buildPrizePicksEntry, resolvePrizePicksEvents, summarizeParlay, simulateGameParlay, SPORT_CONFIG, COMBO_MODEL_VERSION, isZeroProjectedStat } from "./parlay-engine.js";

const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value) || 0);
const percent = value => Number.isFinite(Number(value)) ? (Number(value) * 100).toFixed(1) + "%" : "—";
const american = value => Number(value) > 0 ? "+" + value : String(value ?? "—");
const dateTime = value => value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Time TBD";
const marketName = value => String(value ?? "Player stat").replace(/^player_/, "").replaceAll("_", " ");
const WALLET_KEY = "parlayiq.virtual-wallet.v3";
const STARTING_CREDITS = 500;
const AUTO_STAKE = 5;
const GOAL_CREDITS = 10000;
const QUICKDRAW_PREDICTIONS_KEY = "parlayiq.quickdraw-predictions.v1";
const readQuickDrawPredictionHistory = () => {
  try {
    const value = JSON.parse(localStorage.getItem(QUICKDRAW_PREDICTIONS_KEY) || "[]");
    return Array.isArray(value) ? value.slice(-500) : [];
  } catch { return []; }
};
import { makeQuickDrawPrediction, backtestQuickDrawModel } from "./quickdraw-model.js";
const newWallet = () => ({ balance: STARTING_CREDITS, slips: [], goalStartedAt: new Date().toISOString() });
const readWallet = () => {
  try {
    const value = JSON.parse(localStorage.getItem(WALLET_KEY) || "null");
    if (value && Number.isFinite(value.balance) && Array.isArray(value.slips)) return { ...value, goalStartedAt: value.goalStartedAt || new Date().toISOString() };
    return newWallet();
  } catch { return newWallet(); }
};
const decimalOdds = price => Number(price) > 0 ? 1 + Number(price) / 100 : 1 + 100 / Math.abs(Number(price));
const sportDataFor = (sportKey,data) => data?.sports?.[sportKey]?.props ?? [];

function HomeLogoField() {
  return <div className="iq-hero-art" aria-hidden="true">
    <svg viewBox="0 0 440 340" fill="none" preserveAspectRatio="xMidYMid meet">
      <rect x="42" y="32" width="356" height="276" rx="24" stroke="currentColor" strokeWidth="1.2" />
      <path d="M220 32V308M42 170H398" stroke="currentColor" strokeWidth="1" opacity=".4" />
      <circle cx="220" cy="170" r="53" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="220" cy="170" r="108" stroke="currentColor" strokeWidth="1" strokeDasharray="4 9" />
      <path d="M42 102H105V238H42M398 102H335V238H398" stroke="currentColor" strokeWidth="1.2" />
      <path d="M64 251L127 221L180 235L231 153L279 176L340 94L376 72" stroke="#8ee2bb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {[["64","251"],["127","221"],["180","235"],["231","153"],["279","176"],["340","94"],["376","72"]].map(([x,y])=><circle key={x} cx={x} cy={y} r="4" fill="#b7f4d0" stroke="#101e27" strokeWidth="2" />)}
      <path d="M90 36V304M150 36V304M290 36V304M350 36V304" stroke="currentColor" strokeWidth="1" strokeDasharray="2 7" opacity=".36" />
    </svg>
    <div className="iq-art-label"><span>PLAYER DATA</span><span>MODEL SIGNAL</span></div>
  </div>;
}
function ForecastTime({ value }) {
  const timestamp = Date.parse(value ?? "");
  const display = Number.isFinite(timestamp) ? new Intl.DateTimeFormat("en-US", { timeZone:"America/New_York", hour:"numeric", minute:"2-digit", month:"short", day:"numeric", timeZoneName:"short" }).format(timestamp) : null;
  return <time dateTime={display ? new Date(timestamp).toISOString() : undefined}>{display ?? "Awaiting data"}</time>;
}
function QuickDrawPage({ data, active = false }) {
  const [clock, setClock] = useState(() => Date.now());
  const [predictions, setPredictions] = useState(readQuickDrawPredictionHistory);
  const [nextPredictionAt, setNextPredictionAt] = useState(() => Date.now() + 240000);
  const deadlineRef = useRef(Date.now() + 240000);
  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const generatePrediction = () => {
    const sourceDraws = dataRef.current?.modelDraws ?? dataRef.current?.latestDraws ?? [];
    if (sourceDraws.length < 10) return;
    const existing = readQuickDrawPredictionHistory();
    const next = makeQuickDrawPrediction(sourceDraws, Date.now(), existing);
    const updated = [...existing, next].slice(-500);
    try { localStorage.setItem(QUICKDRAW_PREDICTIONS_KEY, JSON.stringify(updated)); } catch {}
    setPredictions(updated);
    const deadline = Date.now() + 240000;
    deadlineRef.current = deadline;
    setNextPredictionAt(deadline);
  };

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

  // Automatically recalculate every four minutes; manual regeneration restarts this deadline.
  useEffect(() => {
    if (!readQuickDrawPredictionHistory().length) generatePrediction();
    const tick = () => {
      if (Date.now() >= deadlineRef.current) generatePrediction();
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const latestDraws = (data?.latestDraws ?? []).slice(0, 20);
  const modelBacktest = useMemo(() => backtestQuickDrawModel(data?.modelDraws ?? latestDraws), [data?.modelDraws, latestDraws.length]);
  const latestDraw = latestDraws[0] ?? null;
  const currentPrediction = predictions[predictions.length - 1] ?? null;
  const remainingMs = Math.max(0, nextPredictionAt - clock);
  const countdown = "00:" + String(Math.floor(remainingMs / 60000)).padStart(2, "0") + ":" +
    String(Math.floor((remainingMs % 60000) / 1000)).padStart(2, "0");
  const graded = predictions.filter(item => Array.isArray(item.matchedNumbers));
  const totalMatches = graded.reduce((sum, item) => sum + item.matchedNumbers.length, 0);
  const totalPicks = graded.length * 5;

  return <section className="research-schedule quickdraw-page">
    <div className="section-heading"><div><div className="eyebrow">QUICKDRAW · OFFICIAL RESULTS + NUMBER RESEARCH</div><h2>QuickDraw</h2><p>In-app results board, published draw history, and five-number statistical forecasts.</p></div><span className="count">{latestDraws.length}/20 recent draws</span></div>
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
      <p className="muted">This in-app board displays the latest result available in the historical archive. It replaces the blocked embed; it is not a live video stream, and archive updates may be delayed. The official live board opens separately.</p>
    </div>
    <div className="quickdraw-prediction-panel">
      <button type="button" className="quickdraw-new-numbers" onClick={generatePrediction} disabled={(data?.modelDraws ?? data?.latestDraws ?? []).length < 10} aria-label="Generate a new calculated QuickDraw prediction">NEW NUMBERS</button>
      <div className="quickdraw-panel-heading"><div><div className="eyebrow">STATISTICAL NUMBER FORECAST</div><h3>AI QuickDraw predictions</h3><p>Five distinct numbers selected using multiple historical windows and checked against unseen past draws.</p></div><span className="state open">5-NUMBER LIMIT</span></div>
      {currentPrediction?.numbers?.length === 5 ? <div className="quickdraw-prediction-balls">{currentPrediction.numbers.map(number => <span key={number}>{String(number).padStart(2, "0")}</span>)}</div> : <div className="empty compact">Waiting for historical draw data before generating the first forecast.</div>}
      <div className="quickdraw-stats">
        <div><span>NEXT FORECAST IN</span><b>{countdown}</b></div>
        <div><span>GRADED FORECASTS</span><b>{graded.length}</b></div>
        <div><span>HISTORICAL MATCHES</span><b>{totalMatches}/{totalPicks || 0}</b></div>
        <div><span>WALK-FORWARD AVG</span><b>{modelBacktest.evaluatedDraws ? modelBacktest.averageHits.toFixed(2) + "/5" : "Collecting"}</b></div>
      </div>
      <p className="featured-disclaimer">Walk-forward test: {modelBacktest.evaluatedDraws} past draws · random expectation {modelBacktest.randomExpectedHits.toFixed(2)} hits per five picks · model average {modelBacktest.averageHits.toFixed(2)} ({modelBacktest.delta >= 0 ? "+" : ""}{modelBacktest.delta.toFixed(2)} versus chance in this sample). This retrospective score is not evidence of a future edge. QuickDraw is random; no strategy can reliably predict its results.</p>
      <div className="quickdraw-history-list">
        {predictions.slice(-20).reverse().map(item => <article key={item.id}>
          <div><b>{item.numbers.map(number => String(number).padStart(2, "0")).join(" · ")}</b><small>{dateTime(item.createdAt)}</small></div>
          <span className={item.resultDrawId ? "state settled" : "state pending"}>{item.resultDrawId ? "Draw #" + ( (data?.modelDraws ?? data?.latestDraws ?? []).find(draw => String(draw.id) === String(item.resultDrawId))?.drawNumber ?? item.resultDrawId ) + " · " + item.matchedNumbers.length + "/5 hits" : "AWAITING DRAW"}</span>
        </article>)}
      </div>
    </div>
    <div className="section-heading"><div><div className="eyebrow">VERIFIED HISTORICAL RESULTS</div><h2>Last 20 QuickDraw results</h2><p>Newest first · 20 winning numbers per draw</p></div></div>
    {latestDraws.length ? <div className="quickdraw-results-grid">{latestDraws.map((draw, index) => <article className="quickdraw-result-card" key={draw.id ?? draw.timestamp}>
      <div className="game-head"><div><div className="kicker">{index === 0 ? "MOST RECENT DRAW" : "DRAW " + (index + 1)}</div><h3>{draw.drawNumber ? "Draw #" + draw.drawNumber : "QuickDraw result"}</h3></div><span className="state settled">{dateTime(draw.timestamp)}</span></div>
      <div className="quickdraw-result-balls">{(draw.numbers ?? []).map((number, numberIndex) => <span key={String(number) + "-" + numberIndex}>{String(number).padStart(2, "0")}</span>)}</div>
    </article>)}</div> : <div className="empty">The historical archive has not published its recent-result snapshot yet. The official board remains available through the link above.</div>}
    <footer>Historical archive checked {dateTime(data?.checkedAt ?? data?.updatedAt)} · Results are archived records, not a live data feed. Predictions are saved in this browser (up to 500) and generated while the app is open. The model backtests against up to 500 published draws.</footer>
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
  const summary = rawSummary;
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
      <div className="game-odds-comparison" aria-label="Simulation and research odds"><div><span>100-RUN SIMULATED ODDS</span><strong>{american(simulation.simulatedOdds)}</strong><small>{simulation.wins}/{simulation.runs} simulated parlays hit · {percent(simulation.simulatedProbability)}</small></div><div><span>RESEARCH-PREDICTED ODDS</span><strong>{american(simulation.researchOdds)}</strong><small>{percent(simulation.researchProbability)} estimated chance · {simulation.dependencyPairs ?? 0} historical pair signals</small></div></div>\n      <div className="forecast-list">{game.legs.map((leg, index) => <LegRow key={leg.id} leg={leg} index={index} />)}</div>
      <p className="wallet-inline-note">{isInWallet ? "Automatic $5 paper bet recorded in the Virtual Wallet." : "Automatic $5 paper bet will be placed when this parlay is published."}</p>
      <p className="featured-disclaimer">Player-stat lines and research odds are model estimates, not live sportsbook quotes. 100-run simulated odds are still experimental and may vary from the research estimate. Virtual credits only; combined research probability uses matched-game dependency evidence where available; otherwise it assumes independence.</p>
    </> : <div className="empty compact"><b>{game.legs.length} of 10 selections available</b><p>{game.availableCount} qualifying projections found for this matchup. The builder will not invent or duplicate selections. More distinct player history is needed to complete this parlay.</p></div>}
  </article>;
}


function PrizePicksPage({ propsData, events = {} }) {
  const [sport, setSport] = useState("basketball_nba");
  const sportLabel = sport === "basketball_nba" ? "NBA" : "NFL";
  const leagueEvents = resolvePrizePicksEvents(events, sport);
  const rows = (propsData?.sports?.[sport]?.props ?? []).filter(row=>!isZeroProjectedStat(row.model?.projectedStat));
  const easternToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const todaysGames = useMemo(() => (Array.isArray(leagueEvents) ? leagueEvents : [])
    .filter(game => {
      const start = Date.parse(game.commence_time ?? game.commenceTime ?? "");
      if (!Number.isFinite(start) || start <= Date.now() || /FINAL|CANCEL|POSTPONED/i.test(String(game.status ?? ""))) return false;
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date(start)) === easternToday;
    })
    .sort((a, b) => Date.parse(a.commence_time ?? a.commenceTime) - Date.parse(b.commence_time ?? b.commenceTime))
    .map(game => {
      const gameId = String(game.id ?? game.espnId ?? "");
      const gameStart = Date.parse(game.commence_time ?? game.commenceTime);
      const gameAway = game.away_team ?? game.awayTeam ?? "Away";
      const gameHome = game.home_team ?? game.homeTeam ?? "Home";
      const matchingRows = rows.filter(prop => {
        if (prop.eventId != null && gameId) return String(prop.eventId) === gameId;
        const sameTeams = String(prop.awayTeam ?? "").toLowerCase() === String(gameAway).toLowerCase() &&
          String(prop.homeTeam ?? "").toLowerCase() === String(gameHome).toLowerCase();
        const propStart = Date.parse(prop.commenceTime ?? "");
        return sameTeams && Number.isFinite(propStart) &&
          new Intl.DateTimeFormat("en-CA", {timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(propStart)) === easternToday;
      });
      const entry = buildPrizePicksEntry(matchingRows, sport, Date.now(), 6);
      return { id: gameId || String(gameStart), awayTeam: gameAway, homeTeam: gameHome,
        commenceTime: game.commence_time ?? game.commenceTime, entry };
    }), [leagueEvents, rows, sport, easternToday]);
  const completeEntries = todaysGames.filter(game => game.entry.complete).length;
  const totalPicks = todaysGames.reduce((sum, game) => sum + game.entry.legs.length, 0);
  return <section className="prizepicks-page">
    <div className="builder-hero prizepicks-hero">
      <div className="hero-topline"><span className="hero-dot"></span> PLAYER PROPS · RESEARCH GENERATED</div>
      <div className="hero-title"><span>ONE ENTRY FOR EVERY GAME TODAY</span><h1>PrizePicks <em>Builder</em></h1>
        <p>Separate six-pick entries for every scheduled game today, built from player performance history.</p></div>
    </div>
    <div className="featured-controls">
      <div><div className="eyebrow">TODAY'S GAME-BY-GAME ENTRIES</div><h2>{sportLabel} parlays by game</h2>
        <p>Each matchup gets its own six-pick entry. Players are not mixed across games.</p></div>
    </div>
    <nav className="sport-tabs" aria-label="Choose PrizePicks sport">
      <button className={sport === "basketball_nba" ? "selected" : ""} onClick={() => setSport("basketball_nba")}>NBA <span>PRIZEPICKS</span></button>
      <button className={sport === "football_nfl" ? "selected" : ""} onClick={() => setSport("football_nfl")}>NFL <span>PRIZEPICKS</span></button>
    </nav>
    <div className="metrics">
      <div className="metric"><span>GAMES TODAY</span><strong>{todaysGames.length}</strong><small>{sportLabel} · Eastern time</small></div>
      <div className="metric"><span>COMPLETE ENTRIES</span><strong>{completeEntries}/{todaysGames.length}</strong><small>Six picks each</small></div>
      <div className="metric"><span>AVAILABLE PICKS</span><strong>{totalPicks}</strong><small>Across today's games</small></div>
      <div className="metric"><span>PROJECTION UPDATED</span><strong>{propsData?.generatedAt ? new Date(propsData.generatedAt).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}) : "—"}</strong><small>ESPN player history</small></div>
    </div>
    {todaysGames.length ? <div className="cards prizepicks-game-list">{todaysGames.map((game, gameIndex) => {
      const entry = game.entry;
      const combinedEstimate = entry.legs.reduce((value, leg) =>
        value * Number(leg.model?.probability ?? leg.probability), 1);
      return <article className="game-card history-game-card prizepicks-entry" key={game.id}>
        <div className="game-head"><div><div className="kicker">GAME {gameIndex + 1} · {dateTime(game.commenceTime)}</div><h3>{game.awayTeam} <i>@</i> {game.homeTeam}</h3></div>
          <span className={"state " + (entry.complete ? "open" : "pending")}>{entry.legs.length}/6 PICKS</span></div>
        {entry.legs.length ? <>
          <div className="game-stats">
            <div><span>Selections</span><b>{entry.legs.length}/6</b></div>
            <div><span>Independent estimate</span><b>{entry.complete ? percent(combinedEstimate) : "Incomplete"}</b></div>
          </div>
          <div className="forecast-list">{entry.legs.map((leg,index) => <div className="forecast-row" key={leg.id}>
            <div className="forecast-index">{String(index+1).padStart(2,"0")}</div>
            <div className="forecast-main"><b>{leg.player}</b>
              <div className="forecast-number">{leg.side === "Over" ? "MORE" : "LESS"} {leg.prizePicksEstimatedLine} <span>{marketName(leg.market)}</span></div>
              <small>{leg.team} · L5 {leg.model?.last5 ?? "—"} · L10 {leg.model?.last10 ?? "—"} · L20 {leg.model?.last20 ?? "—"}</small>
            </div>
            <div className="forecast-side"><strong>{percent(leg.model?.probability ?? leg.probability)}</strong><small>Model estimate</small><span>{leg.model?.sampleSize ?? "—"} game sample</span></div>
          </div>)}</div>
        </> : <div className="empty compact"><b>No qualifying player projections for this matchup yet.</b><p>The app will not borrow players from another game or invent picks. This game's entry will fill as enough reliable player-history projections become available.</p></div>}
        {entry.legs.length ? <p className="featured-disclaimer">Lines are model estimates, not verified live PrizePicks board lines. Confirm each player, market, and line in PrizePicks. Combined estimate assumes independent outcomes; props may be correlated.</p> : null}
      </article>;
    })}</div> : <div className="empty"><b>No {sportLabel} games found for today.</b><p>When today's schedule is published, a separate six-pick entry will appear for every game with qualifying player projections.</p></div>}
    <footer>Source: ESPN public player game logs and schedules · Lines are research estimates, not live PrizePicks quotes. Entries are grouped by individual game and Eastern calendar date.</footer>
  </section>;
}


function ResearchCombo({ game, combo, index, rankType }) {
  const supplied=Number.isFinite(combo.probability);
  const fallbackSummary=useMemo(()=>supplied?null:summarizeParlay(combo.legs),[supplied,combo.legs]);
  const probability=supplied?combo.probability:fallbackSummary?.probability;
  const dependencyPairs=combo.dependencyPairs??fallbackSummary?.dependencyPairs??0;
  const simulation=useMemo(()=>Number.isFinite(combo.simulationWins)?null:simulateGameParlay({...game,...combo},100),[game,combo]);
  const simulationWins=combo.simulationWins??simulation?.wins;
  const simulationRuns=combo.simulationRuns??simulation?.runs??100;
  const modeledReturn=combo.modeledReturn??combo.illustrativeReturn??fallbackSummary?.payout;
  const displayProbability=Number.isFinite(probability)?percent(probability):"—";
  return <details className="game-card history-game-card iq-combo-card">
    <summary className="iq-combo-summary">
      <div className="iq-ticket-meta"><span className="iq-ticket-rank">{String(index+1).padStart(2,"0")}</span><span>10 legs · Paper only</span><span className="iq-ticket-action">View picks <span aria-hidden="true">⌄</span></span></div>
      <div className="game-stats">
        <div><span>Model probability</span><b className="iq-joint-score">{displayProbability}</b></div>
        <div><span>Modeled $5 return</span><b>{Number.isFinite(modeledReturn)?money(modeledReturn):"—"}</b></div>
        <div><span>Simulation</span><b>{Number.isFinite(simulationWins)?simulationWins+"/"+simulationRuns:"—"}</b></div>
      </div>
    </summary>
    <div className="iq-combo-legs">
      <p className="featured-disclaimer">{dependencyPairs?dependencyPairs+" matched historical player-pair signals.":"Insufficient matched-game evidence; independence baseline only."} Model-derived lines and fair-odds returns only; no live sportsbook quotes. Simulated results are noisy; no wager is placed.</p>
      <div className="forecast-list">{combo.legs.map((leg,index)=><LegRow key={leg.id} leg={leg} index={index}/>)}</div>
    </div>
  </details>;
}
function GameResearchPanel({ game }) {
  const probabilityCombos=(game.probabilityCombos??game.probabilityVariants??[]).slice(0,3);
  const returnCombos=(game.returnCombos??game.returnVariants??[]).slice(0,3);
  return <div className="iq-ranked-groups iq-focused-rankings">
    {[{key:"probability",title:"Highest probability",description:"Ranked by estimated joint likelihood",combos:probabilityCombos},{key:"return",title:"Highest modeled return",description:"Illustrative $5 paper return, not live odds",combos:returnCombos}].map(group=><section className="iq-ranked-group" key={group.key}>
      <div className="iq-ranked-heading"><div><h3>{group.title}</h3><small>{group.description}</small></div><span className="iq-count-badge">{group.combos.length}/3</span></div>
      {group.combos.length?<div className="iq-combo-grid">{group.combos.map((combo,index)=><ResearchCombo game={game} combo={combo} index={index} rankType={group.key} key={group.key+"-"+index}/>)}</div>:<p className="featured-disclaimer">Not enough qualifying picks for a complete ten-leg combination.</p>}
    </section>)}
    {probabilityCombos.length<3 || returnCombos.length<3 ? <p className="featured-disclaimer iq-incomplete-note">Only available distinct ten-player combinations are shown. Missing tickets are never fabricated.</p> : null}
  </div>;
}
function matchingHourlySnapshot(snapshot, propsData, localDate, sportKey) {
  if (propsData?.sports?.[sportKey]?.status !== "history-estimated") return null;
  if (!snapshot || snapshot.localDate!==localDate || snapshot.status==="error" || snapshot.status==="stale") return null;
  const source=propsData?.modelGeneratedAt??propsData?.generatedAt;
  if (!source || !snapshot.sourceModelGeneratedAt || Date.parse(source)!==Date.parse(snapshot.sourceModelGeneratedAt)) return null;
  const generated=Date.parse(snapshot.generatedAt);
  const sourceMs=Date.parse(source);
  if(!Number.isFinite(generated)||generated>Date.now()+300000||Date.now()-generated>2*3600000||
     !Number.isFinite(sourceMs)||sourceMs>Date.now()+300000||Date.now()-sourceMs>2*3600000)return null;
  const games=snapshot.sports?.[sportKey]?.games;
  if(!Array.isArray(games))return null;
  // Rebuild a full ten-leg ticket rather than hide an invalid leg in an older snapshot.
  if(games.some(game=>[...(game.probabilityCombos??[]),...(game.returnCombos??[])].some(combo=>combo.legs?.some(leg=>isZeroProjectedStat(leg.model?.projectedStat)))))return null;
  return games.filter(game=>Date.parse(game.commenceTime)>Date.now());
}

// User-entered market lines are deliberately kept separate from modeled lines.
function ManualLinePanel({ sportLabel, rows, games, locked=false }) {
  const [gameKey,setGameKey]=useState("");
  const [playerKey,setPlayerKey]=useState("");
  const [marketKey,setMarketKey]=useState("");
  const [platform,setPlatform]=useState("");
  const [side,setSide]=useState("Over");
  const [actualLine,setActualLine]=useState("");
  const [evidence,setEvidence]=useState(null);
  const [evidenceStatus,setEvidenceStatus]=useState("idle");
  useEffect(() => {
    // Older or local snapshots may already contain the historical values.
    if (!rows.length || rows.some(row => Array.isArray(row.model?.lineCheckValues))) return;
    const controller = new AbortController();
    const sportKey = sportLabel === "NBA" ? "basketball_nba" : "football_nfl";
    setEvidenceStatus("loading");
    readSnapshot(import.meta.env.BASE_URL || "./", "client-evidence-" + sportKey + ".json", { signal: controller.signal })
      .then(data => { setEvidence(data); setEvidenceStatus("ready"); })
      .catch(() => { if (!controller.signal.aborted) setEvidenceStatus("unavailable"); });
    return () => controller.abort();
  }, [sportLabel, rows]);
  const playerId=row=>String(row.playerId??row.model?.playerId??row.player??row.id??"");
  const upcoming=games.filter(game=>Number.isFinite(Date.parse(game.start))&&Date.parse(game.start)>Date.now()&&rows.some(row=>String(row.eventId)===String(game.id)));
  const game=upcoming.find(item=>String(item.id)===gameKey)??upcoming[0];
  const gameRows=game?rows.filter(row=>String(row.eventId)===String(game.id)):[];
  const players=[...new Map(gameRows.map(row=>[playerId(row),row.player])).entries()].sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
  const selectedPlayer=players.some(([id])=>id===playerKey)?playerKey:players[0]?.[0]??"";
  const playerRows=gameRows.filter(row=>playerId(row)===selectedPlayer);
  const markets=[...new Set(playerRows.flatMap(row=>row.market?[row.market]:[]))].sort((a,b)=>marketName(a).localeCompare(marketName(b)));
  const selectedMarket=markets.includes(marketKey)?marketKey:markets[0]??"";
  const marketRows=playerRows.filter(row=>row.market===selectedMarket);
  const entered=actualLine.trim()!==""&&Number.isFinite(Number(actualLine))&&Number(actualLine)>=0;
  const exact=entered?marketRows.find(row=>Number(row.point)===Number(actualLine)&&String(row.side??row.model?.side).toLowerCase()===side.toLowerCase()):null;
  const representative=exact??marketRows.find(row=>String(row.side??row.model?.side).toLowerCase()===side.toLowerCase())??marketRows[0];
  const comparisonRow=representative&&evidence?.[String(representative.id)]
    ? {...representative,model:{...representative.model,lineCheckValues:evidence[String(representative.id)]}}
    : representative;
  const comparison=entered&&comparisonRow?compareManualLine(comparisonRow,Number(actualLine),side):null;
  const resultReady=comparison?.valid;
  const projection=Number.isFinite(comparison?.projectedStat)?comparison.projectedStat:null;
  const edge=Number.isFinite(comparison?.projectedEdge)?comparison.projectedEdge:null;
  const signed=value=>value==null?"—":(value>0?"+":"")+value.toFixed(2);
  const submittedProbability=Number.isFinite(comparison?.modelProbability)?comparison.modelProbability:null;
  const isExact=Boolean(comparison?.exactModelMatch)&&submittedProbability!=null;
  const historyRate=Number.isFinite(comparison?.observedRate)?comparison.observedRate:null;
  const rawSamples=Number(comparison?.sampleSize)||0;
  const changeGame=event=>{setGameKey(event.target.value);setPlayerKey("");setMarketKey("");setActualLine("");};
  const changePlayer=event=>{setPlayerKey(event.target.value);setMarketKey("");setActualLine("");};
  return <section className={"iq-line-panel"+(locked?" iq-line-embedded":"")} aria-label="Manual line comparison">
    {!locked?<div className="iq-feature-heading"><div><div className="eyebrow">CHECK A PICK · USER-ENTERED MARKET</div><h2>Check a live line</h2><p>Copy a player-prop line from your app to compare it against the latest ParlayIQ research.</p></div><span className="iq-count-badge">No login</span></div>:<p className="iq-secondary-intro">Copy a current line from your app. No login or live odds feed is required.</p>}
    <div className="iq-line-fields">
      {!locked?<label><span>Upcoming {sportLabel} game</span><select value={game?String(game.id):""} onChange={changeGame} disabled={!upcoming.length}>{upcoming.length?upcoming.map(item=><option value={String(item.id)} key={item.id}>{item.away} @ {item.home}</option>):<option value="">No published game data</option>}</select></label>:null}
      <label><span>Player</span><select value={selectedPlayer} onChange={changePlayer} disabled={!players.length}>{players.length?players.map(([id,name])=><option value={id} key={id}>{name}</option>):<option value="">No available players</option>}</select></label>
      <label><span>Prop / market</span><select value={selectedMarket} onChange={event=>{setMarketKey(event.target.value);setActualLine("");}} disabled={!markets.length}>{markets.length?markets.map(market=><option value={market} key={market}>{marketName(market).replace(/\b\w/g,letter=>letter.toUpperCase())}</option>):<option value="">Market unavailable</option>}</select></label>
      <fieldset className="iq-side-picker"><legend>Side</legend><div><button type="button" className={side==="Over"?"selected":""} aria-pressed={side==="Over"} onClick={()=>setSide("Over")}>More / Over</button><button type="button" className={side==="Under"?"selected":""} aria-pressed={side==="Under"} onClick={()=>setSide("Under")}>Less / Under</button></div></fieldset>
      <label><span>Line from your app</span><input type="number" inputMode="decimal" min="0" step="any" value={actualLine} onChange={event=>setActualLine(event.target.value)} placeholder="Enter actual line" disabled={!representative} /></label>
      <label><span>App (optional)</span><select value={platform} onChange={event=>setPlatform(event.target.value)}><option value="">Any app / offline</option><option value="PrizePicks">PrizePicks</option><option value="DraftKings">DraftKings</option><option value="Polymarket">Polymarket</option></select></label>
    </div>
    {evidenceStatus==="loading"?<p className="iq-secondary-intro">Loading historical line results…</p>:null}
    {evidenceStatus==="unavailable"?<p className="iq-secondary-intro">Historical line results are unavailable. Exact model projections can still be compared.</p>:null}
    <div className="iq-line-result" aria-live="polite">
      {!representative ? <p>No supported player-market forecast is available for this matchup yet. Unlisted markets cannot be compared.</p> : !entered ? <p>Enter the exact line shown in {platform||"your app"}. The model projection and historical comparison will appear here.</p> : !resultReady ? <p>This line or market is unavailable for comparison. Check the number and select a supported player market.</p> : <>
        <div className="iq-line-result-head"><div><span className="kicker">{isExact?"EXACT PUBLISHED MODEL MATCH":"ALTERNATE LINE · HISTORICAL RESEARCH"}</span><h3>{representative.player} · {marketName(selectedMarket)} · {side} {Number(actualLine)}</h3></div><span className="state settled">{platform||"MANUAL"}</span></div>
        <div className="iq-line-metrics">
          <div><span>Model projection</span><b>{projection==null?"—":projection.toFixed(2)}</b></div>
          <div><span>Side-adjusted projection margin</span><b>{signed(edge)}</b><small>Stat units, not expected value</small></div>
          {isExact?<div><span>Model probability</span><b>{percent(submittedProbability)}</b><small>Exact side and line match</small></div>:<div><span>Historical hit rate</span><b>{historyRate==null?"Unavailable":percent(historyRate)}</b><small>Descriptive only; not a forecast</small></div>}
          <div><span>Historical sample</span><b>{rawSamples?comparison.hits+"/"+comparison.settled:"—"}</b><small>{rawSamples?comparison.pushes+" pushes · "+rawSamples+" observations":"No alternate-line samples available"}</small></div>
        </div>
        <p>{isExact?"The probability above applies to the model’s exact published side and line, not a live quote.":"Alternate lines have no calibrated model probability. Historical hit rates exclude pushes and describe the available sample, not future win probability."}</p>
      </>}
    </div>
    <p className="featured-disclaimer">You enter the live line manually. ParlayIQ does not connect to PrizePicks, DraftKings or Polymarket, retrieve live odds or compare payouts. Estimates are research only and may change before game time.</p>
  </section>;
}

function DailyProjectionsPage({ sportKey, propsData, hourlyParlays, events = [], rosterData = {}, playerGameLogs = {}, loading, lastRefresh, onRefresh, walletSlips = [], initialGameId = "", onGameChange }) {
  const sportLabel = sportKey === "basketball_nba" ? "NBA" : "NFL";
  const [pickedGameId,setPickedGameId]=useState(initialGameId);
  useEffect(() => { setPickedGameId(initialGameId); }, [initialGameId]);
  const [manualOpen,setManualOpen]=useState(false);
  const [playersOpen,setPlayersOpen]=useState(false);
  const rows = useMemo(()=>(propsData?.sports?.[sportKey]?.props??[]).filter(row=>!isZeroProjectedStat(row.model?.projectedStat)),[propsData,sportKey]);
  const rosters = useMemo(()=>Array.isArray(rosterData?.rosters)?rosterData.rosters:[],[rosterData?.rosters]);
  const injuries = useMemo(()=>Array.isArray(rosterData?.injuries)?rosterData.injuries:[],[rosterData?.injuries]);
  const normalize = value => String(value ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const unavailable = useMemo(()=>new Set(injuries.filter(item => /out|injured reserve|\bir\b|suspended|inactive/i.test(String(item.status_code ?? item.status ?? ""))).map(item => normalize(item.player_name ?? item.playerName ?? item.name))),[injuries]);

  const statLinesFor = rosterPlayer => {
    const archivePlayers = playerGameLogs?.players?.[sportKey] ?? {};
    const rawIds = [rosterPlayer.espn_athlete_id, rosterPlayer.player_id]
      .filter(value => value != null).map(value => String(value).replace(/^espn:/i, ""));
    let saved = rawIds.map(id => archivePlayers[id]).find(Boolean);
    // Roster feeds sometimes prefix IDs or omit the ESPN ID; recover by exact normalized name.
    if (!saved) {
      const wantedName = normalize(rosterPlayer.name ?? rosterPlayer.player_name);
      saved = Object.values(archivePlayers).find(item =>
        normalize(item?.playerName) === wantedName && wantedName
      );
    }
    const history = (saved?.games ?? []).slice(0, 20);
    if (!history.length) {
      return sportKey === "basketball_nba"
        ? [{key:"3pm",label:"3-Pointers Made",projection:null,l5:null,l10:null,l20:null,sample:0,accuracy:null,accuracySample:0}]
        : [];
    }
    function gameStat(game, category, key) {
      const groups = Object.entries(game.categories ?? {});
      const entries = category ? groups.filter(([name]) => name === category) : groups;
      for (const [, stats] of entries) if (stats && Object.prototype.hasOwnProperty.call(stats, key)) {
        const value = Number(stats[key]);
        if (Number.isFinite(value)) return value;
      }
      return null;
    }
    function sumStats(game, pairs) {
      const values = pairs.map(([category,key]) => gameStat(game,category,key)).filter(Number.isFinite);
      return values.length ? values.reduce((sum,value)=>sum+value,0) : null;
    }
    const definitions = sportKey === "basketball_nba"
      ? [
          ["pts","Points",game=>gameStat(game,null,"pts")],
          ["reb","Rebounds",game=>gameStat(game,null,"reb")],
          ["ast","Assists",game=>gameStat(game,null,"ast")],
          ["blk","Blocks",game=>gameStat(game,null,"blk")],
          ["stl","Steals",game=>gameStat(game,null,"stl")],
          ["3pm","3-Pointers Made",game=>{
            for (const key of ["fg3m","3pm","3pt","3p","3fg","3ptm","threePointFieldGoalsMade","three_point_field_goals_made","threePointersMade"]) {
              const value=gameStat(game,null,key);
              if(Number.isFinite(value))return value;
            }
            return null;
          }],
          ["pra","PRA",game=>{const p=gameStat(game,null,"pts"),r=gameStat(game,null,"reb"),a=gameStat(game,null,"ast");return [p,r,a].every(Number.isFinite)?p+r+a:null;}]
        ]
      : [
          ["td","Touchdowns",game=>sumStats(game,[["passing","td"],["rushing","td"],["receiving","td"]])],
          ["pra","PRA (Pass + Rush + Receiving yards)",game=>sumStats(game,[["passing","yds"],["rushing","yds"],["receiving","yds"]])],
          ["pass-yds","Passing yards",game=>gameStat(game,"passing","yds")],
          ["rec-yds","Receiving yards",game=>gameStat(game,"receiving","yds")],
          ["rec","Receptions",game=>gameStat(game,"receiving","rec")],
          ["rush-yds","Rushing yards",game=>gameStat(game,"rushing","yds")],
          ["def-int","Interceptions",game=>gameStat(game,"interceptions","int")],
          ["car","Rushes",game=>gameStat(game,"rushing","car")],
          ["pass-int","Interceptions thrown",game=>gameStat(game,"passing","int")]
        ];
    const weighted = list => {
      let total=0,weight=0;
      list.forEach((value,index)=>{const w=Math.pow(.9,index);total+=value*w;weight+=w;});
      return weight?total/weight:null;
    };
    return definitions.flatMap(([key,label,getValue])=>{
      const values=history.map(getValue).filter(Number.isFinite);
      if(!values.length) {
        return key === "3pm"
          ? [{key,label,projection:null,l5:null,l10:null,l20:null,sample:0,accuracy:null,accuracySample:0}]
          : [];
      }
      const l5=weighted(values.slice(0,5)),l10=weighted(values.slice(0,10)),l20=weighted(values.slice(0,20));
      if(![l5,l10,l20].every(Number.isFinite))return [];
      // Walk-forward validation: each past game is forecast using only older games.
      // Accuracy is 1 - normalized absolute error, averaged across at least 3 tests.
      const tests=[];
      for(let i=0;i<history.length;i++){
        const actual=getValue(history[i]);
        const prior=history.slice(i+1,i+6).map(getValue).filter(Number.isFinite);
        if(!Number.isFinite(actual)||prior.length<3)continue;
        const predicted=weighted(prior);
        if(!Number.isFinite(predicted))continue;
        const error=Math.abs(predicted-actual)/Math.max(Math.abs(actual),1);
        tests.push(Math.max(0,1-error)*100);
      }
      const accuracy=tests.length>=3?tests.reduce((sum,value)=>sum+value,0)/tests.length:null;
      return [{key,label,projection:.5*l5+.3*l10+.2*l20,l5,l10,l20,sample:values.length,accuracy,accuracySample:tests.length}];
    });
  };
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const hourlyGames=matchingHourlySnapshot(hourlyParlays,propsData,today,sportKey);
  // Only show server-published, timestamp-matched rankings. Rebuilding
  // combinations from stale lines in the browser can imply false freshness.
  const researchGames = hourlyGames ?? [];

  const researchReady=researchGames.filter(game=>(game.probabilityCombos??game.probabilityVariants??[]).length || (game.returnCombos??game.returnVariants??[]).length).length;
  const games = useMemo(() => (Array.isArray(events) ? events : [])
    .filter(game => {
      const start = Date.parse(game.commence_time ?? game.commenceTime ?? "");
      if (!Number.isFinite(start)) return false;
      const day = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date(start));
      return day === today && !/FINAL|CANCEL|POSTPONED/i.test(String(game.status ?? ""));
    })
    .sort((a, b) => Date.parse(a.commence_time ?? a.commenceTime) - Date.parse(b.commence_time ?? b.commenceTime))
    .map(game => {
      const eventId = String(game.id ?? game.espnId ?? "");
      const start = game.commence_time ?? game.commenceTime;
      const away = game.away_team ?? game.awayTeam ?? "Away";
      const home = game.home_team ?? game.homeTeam ?? "Home";
      const gameRows = rows.filter(row => {
        if (row.eventId != null && eventId) return String(row.eventId) === eventId;
        return normalize(row.awayTeam) === normalize(away) && normalize(row.homeTeam) === normalize(home);
      });
      const byPlayer = new Map();
      for (const row of gameRows) {
        const key = normalize(row.playerId ?? row.model?.playerId ?? row.player ?? row.id);
        if (!byPlayer.has(key)) byPlayer.set(key, { id: key, name: row.player, team: row.team, props: [] });
        byPlayer.get(key).props.push(row);
      }
      const gameRosters = rosters.filter(player =>
        normalize(player.team) === normalize(away) || normalize(player.team) === normalize(home)
      );
      for (const rosterPlayer of gameRosters) {
        const name = rosterPlayer.name ?? rosterPlayer.player_name ?? "Unknown player";
        const key = normalize(rosterPlayer.espn_athlete_id ?? rosterPlayer.player_id ?? name);
        if (!key || unavailable.has(normalize(name))) continue;
        const existing = [...byPlayer.values()].find(player => normalize(player.name) === normalize(name));
        const athleteId = String(rosterPlayer.espn_athlete_id ?? rosterPlayer.player_id ?? "").replace(/^espn:/i, "");
        const suppliedHeadshot = rosterPlayer.headshot ?? rosterPlayer.headshot_url ?? rosterPlayer.image ?? rosterPlayer.photo ?? "";
        const headshot = suppliedHeadshot || (/^\d+$/.test(athleteId) ? `https://a.espncdn.com/i/headshots/${sportKey === "basketball_nba" ? "nba" : "nfl"}/players/full/${athleteId}.png` : "");
        if (existing) {
          existing.position = rosterPlayer.position ?? "";
          existing.rosterStatus = rosterPlayer.status ?? "active";
          existing.imageUrl = headshot;
          existing.statLines = playerGameLogs ? statLinesFor(rosterPlayer) : [];
          continue;
        }
        byPlayer.set(key, {
          id: key, name, team: rosterPlayer.team, position: rosterPlayer.position ?? "",
          imageUrl: headshot, rosterStatus: rosterPlayer.status ?? "active",
          props: [], statLines: playerGameLogs ? statLinesFor(rosterPlayer) : []
        });
      }
      const players = [...byPlayer.values()].sort((a, b) => a.name.localeCompare(b.name));
      for (const player of players) player.props.sort((a, b) => String(a.market).localeCompare(String(b.market)));
      return { id: eventId || String(start), away, home, start, status: game.statusDetail ?? game.status, players, projectionCount: gameRows.length };
    }), [events, rows, rosters, unavailable, today, playerGameLogs]);
  const playerCount = games.reduce((sum, game) => sum + game.players.length, 0);
  const projectionCount = games.reduce((sum, game) => sum + game.projectionCount, 0);
  const modeledPlayerCount = games.reduce((sum, game) => sum + game.players.filter(player => player.statLines?.length || player.props.length).length, 0);
  const marketForStat = {
    pts: ["player_points"], reb: ["player_rebounds"], ast: ["player_assists"],
    blk: ["player_blocks"], stl: ["player_steals"], "3pm": ["player_threes"],
    pra: ["player_pra"], td: ["player_anytime_td", "player_pass_tds"],
    "pass-yds": ["player_pass_yds"], "rec-yds": ["player_rec_yds"],
    rec: ["player_receptions"], "rush-yds": ["player_rush_yds"],
    "car": ["player_rush_attempts"], "pass-int": ["player_interceptions"]
  };
  const topPlayerLines=player=>Object.entries(marketForStat).flatMap(([key,markets])=>{
    const best=player.props.filter(row=>markets.includes(row.market)).map(row=>({row,probability:Number(row.model?.probability??row.probability)}))
      .filter(item=>Number.isFinite(item.probability)&&item.probability>.60)
      .sort((a,b)=>b.probability-a.probability)[0];
    if(!best)return [];
    const modelProjection=best.row.model?.projectedStat;
    const archiveProjection=player.statLines?.find(line=>line.key===key)?.projection;
    const projection=Number.isFinite(modelProjection)?modelProjection:archiveProjection;
    if(!Number.isFinite(projection)||projection<=0||isZeroProjectedStat(projection))return [];
    return [{key,label:marketName(best.row.market),probability:best.probability,projection,targetLine:best.row.point,side:best.row.side??best.row.model?.side,historicalFallback:!Number.isFinite(modelProjection)}];
  }).sort((a,b)=>b.probability-a.probability).slice(0,2);
  const hasQualifyingLine = player => topPlayerLines(player).length>0;
  // Use the schedule even when the latest model cannot construct a complete ticket.
  const rankedById=new Map(researchGames.filter(game=>Number.isFinite(Date.parse(game.commenceTime))&&Date.parse(game.commenceTime)>Date.now()).map(game=>[String(game.id??game.eventId),game]));
  const upcomingGames=games.filter(game=>Number.isFinite(Date.parse(game.start))&&Date.parse(game.start)>Date.now());
  const focusedOptions=upcomingGames.map(game=>({id:String(game.id),start:game.start,away:game.away,home:game.home,roster:game,ranked:rankedById.get(String(game.id))}));
  const knownIds=new Set(focusedOptions.map(game=>game.id));
  for(const [id,game] of rankedById)if(!knownIds.has(id))focusedOptions.push({id,start:game.commenceTime,away:game.awayTeam,home:game.homeTeam,roster:null,ranked:game});
  focusedOptions.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
  const ready=game=>Boolean((game?.ranked?.probabilityCombos??game?.ranked?.probabilityVariants??[]).length||(game?.ranked?.returnCombos??game?.ranked?.returnVariants??[]).length);
  const selectedGame=focusedOptions.find(game=>game.id===pickedGameId)??focusedOptions.find(ready)??focusedOptions[0];
  const selectedRoster=selectedGame?.roster??(selectedGame?{id:selectedGame.id,start:selectedGame.start,away:selectedGame.away,home:selectedGame.home,players:[]}:null);
  const selectedRanked=selectedGame?.ranked;
  const visiblePlayers=selectedRoster?.players??[];
  const visiblePlayerCount=visiblePlayers.filter(hasQualifyingLine).length;
  const chooseGame=event=>{setPickedGameId(event.target.value);onGameChange?.(event.target.value);setManualOpen(false);setPlayersOpen(false);};
  const publishedTime=hourlyGames?hourlyParlays.generatedAt:propsData?.modelGeneratedAt??propsData?.generatedAt;
  const snapshotOverdue=Date.now()-Date.parse(propsData?.modelGeneratedAt??propsData?.generatedAt)>2*3600000;
  return <section className="daily-projections-page iq-game-first">
    <div className="projection-heading iq-sport-title">
      <div><div className="eyebrow">DAILY PLAYER PROJECTIONS · EASTERN TIME</div><h1>{sportLabel} <em>Pregame</em></h1><p>Choose a game to see the model’s top six research combinations.</p></div>
      <button className="refresh iq-refresh" onClick={onRefresh} disabled={loading}>{loading?"Refreshing…":"↻ Refresh"}</button>
    </div>
    <div className="iq-freshness-line"><span className="iq-published-label">{hourlyGames?"Hourly research":"Local model fallback"}</span><span>Updated <ForecastTime value={publishedTime}/></span></div>
    {snapshotOverdue?<p className="iq-stale-warning">Forecast source is overdue. Treat estimates as stale until a fresh snapshot arrives.</p>:null}
    <section className="iq-matchup-selector" aria-label="Choose a pregame matchup">
      <div className="iq-matchup-label"><label htmlFor="iq-pregame-matchup">Today's upcoming games</label><span>{focusedOptions.length} available</span></div>
      <select id="iq-pregame-matchup" value={selectedGame?.id??""} onChange={chooseGame} disabled={!focusedOptions.length}>
        {focusedOptions.length?focusedOptions.map(game=><option key={game.id} value={game.id}>{game.away} @ {game.home} · {new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(game.start))}</option>):<option value="">{loading?"Loading today's games…":"No upcoming games today"}</option>}
      </select>
      {selectedGame?<div className="iq-matchup-meta"><span><ForecastTime value={selectedGame.start}/></span><span>{ready(selectedGame)?"Research available":"Waiting for combinations"}</span></div>:<p className="iq-secondary-intro">Only games that have not started are shown here. Switch to Live for games in progress.</p>}
    </section>
    {selectedGame?<section className="iq-feature-panel iq-focus-panel" aria-labelledby="iq-combo-heading">
      <div className="iq-feature-heading"><div><div className="eyebrow">10-LEG RESEARCH</div><h2 id="iq-combo-heading">Top combinations</h2></div><span className="iq-count-badge">3 + 3</span></div>
      {selectedRanked?<GameResearchPanel key={selectedGame.id} game={selectedRanked}/>:<p className="empty compact">This game does not have a complete ten-player research combination yet.</p>}
      <p className="featured-disclaimer">Estimates only. Modeled returns are illustrative, not live sportsbook payouts. A ticket may appear in both rankings. No wager is placed.</p>
    </section>:null}
    {selectedGame?<div className="iq-secondary-tools">
      <section className="iq-secondary-panel"><button type="button" className="iq-secondary-toggle" aria-expanded={manualOpen} aria-controls="iq-manual-content" onClick={()=>setManualOpen(open=>!open)}><span><b>Check a live line</b><small>Compare a line copied from your app</small></span><span aria-hidden="true">{manualOpen?"−":"+"}</span></button>
        {manualOpen?<div id="iq-manual-content"><ManualLinePanel key={selectedGame.id} sportLabel={sportLabel} rows={rows} games={selectedRoster?[selectedRoster]:[]} locked/></div>:<div id="iq-manual-content" hidden/>}
      </section>
      <section className="iq-secondary-panel"><button type="button" className="iq-secondary-toggle" aria-expanded={playersOpen} aria-controls="iq-player-content" onClick={()=>setPlayersOpen(open=>!open)}><span><b>Player projections</b><small>{visiblePlayerCount} qualifying players · Up to two stat lines each</small></span><span aria-hidden="true">{playersOpen?"−":"+"}</span></button>
      {playersOpen?<div id="iq-player-content" className="iq-player-content">
        <p className="iq-secondary-intro">Only players with a verified recent role and a positive projection above 60% model probability are shown.</p>
        <div className="iq-player-counts"><span>ROSTER PLAYERS <b>{visiblePlayers.length}</b></span><span>WITH PROJECTIONS <b>{visiblePlayerCount}</b></span></div>
    {loading && !propsData ? <div className="empty">Loading today's {sportLabel} schedule and player projections…</div> :
      selectedRoster ? <div className="projection-games">{[selectedRoster].map(game => <article className="projection-game" key={game.id}>
        {game.players.some(hasQualifyingLine) ? <div className="iq-projection-key"><span>Estimated line</span><span>Model projection</span><span>Probability</span></div> : null}
        {game.players.some(hasQualifyingLine) ? <div className="projection-players">{game.players.filter(hasQualifyingLine).map(player => {
          const topLines = topPlayerLines(player);
          return <section className="projection-player" key={player.id}>
            <div className="projection-player-heading">
              <span className="projection-player-avatar" aria-hidden="true">
                <span className="projection-player-photo-fallback">{player.name.split(/\s+/).map(part => part[0] ?? "").join("").slice(0,2).toUpperCase()}</span>
                {player.imageUrl ? <img className="projection-player-photo" src={player.imageUrl} alt={`${player.name} headshot`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => {
                  const image = event.currentTarget;
                  const fallback = image.dataset.fallbackSrc;
                  if (fallback && !image.dataset.fallbackAttempted) {
                    image.dataset.fallbackAttempted = "1";
                    image.src = fallback;
                  } else {
                    image.style.display = "none";
                  }
                }} data-fallback-src={player.imageUrl.replace("https://a.espncdn.com/i/headshots/", "https://a.espncdn.com/combiner/i?img=/i/headshots/") + "&w=350&h=254&scale=crop&cquality=80"} /> : null}
              </span>
              <b>{player.name}</b>
            </div>
            {topLines.length ? <div className="projection-top-lines">{topLines.map(line => <div className="projection-top-line" key={line.key}>
              <span className="projection-top-label">{line.label}<small className="iq-market-line">{line.side} {line.targetLine}</small></span>
              <strong className="projection-top-value" title={line.historicalFallback?"Historical average (fallback)":"Model projection"}>{line.projection.toFixed(1)}{line.historicalFallback?"*":""}</strong>
              <span className="projection-top-accuracy" title="Model-estimated probability for the matching player market">{(line.probability * 100).toFixed(1)}%</span>
            </div>)}</div> : null}
          </section>;
        })}</div> : <div className="empty compact">The schedule is available, but current roster data has not arrived for this matchup.</div>}
        <p className="featured-disclaimer">Projections use historical player performance; displayed probability comes from the matching player-market model estimate. Only positive projections above 60% model probability are shown. * Historical average when the projection is unavailable. These are estimates, not guarantees or live sportsbook quotes.</p>
      </article>)}</div> : <div className="empty"><b>No {sportLabel} game selected.</b></div>}
      </div>:<div id="iq-player-content" hidden/>}
      </section>
    </div>:null}
    <ParlayAccuracy learning={hourlyParlays?.learning?.sports?.[sportKey]} mode="pregame"/>
    <details className="iq-source-details"><summary>Research data &amp; forecast accuracy</summary>
      <p>Browser checks every five minutes · Last checked <ForecastTime value={lastRefresh} />. ESPN public player game logs; estimates are not sportsbook lines.</p>
      {propsData?.sports?.[sportKey]?.sourceQuality ? <p>Schedule checked <ForecastTime value={propsData.sports[sportKey].sourceQuality.schedule?.fetchedAt}/> · Injuries checked <ForecastTime value={propsData.sports[sportKey].sourceQuality.injuries?.fetchedAt}/>. Source: ESPN public feeds.</p> : <p>Schedule and injury verification is pending.</p>}
      {propsData?.sports?.[sportKey]?.calibration?.learning?<p>Model learning: {propsData.sports[sportKey].calibration.learning.sampleSize} unique settled forecasts · Brier score {propsData.sports[sportKey].calibration.learning.forecastBrier==null?"awaiting outcomes":propsData.sports[sportKey].calibration.learning.forecastBrier.toFixed(3)} (lower is better).</p>:null}
    </details>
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
      <div className="hero-title"><span>VIRTUAL TRACK RECORD</span><h1>Virtual <em>Wallet</em></h1><p>The algorithm automatically stakes $5 virtual credits on every complete daily NFL and NBA parlay it generates—even when you are viewing the other league—and tracks its own virtual results separately from the globally published research model.</p></div>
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
      <p>This local wallet records raw model probabilities and paper results in this browser only. It does not adjust forecast probabilities. The globally published prospective learning model uses separately registered, verified settled game outcomes and requires chronological held-out improvement before applying any statistical adjustment.</p>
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
  const [route, setRoute] = useState(() => readRoute(window.location.hash));
  const page = route.page;
  const [sportModes,setSportModes]=useState({nba:"pregame",nfl:"pregame"});
  const [wallet, setWallet] = useState(readWallet);
  const [propsData, setPropsData] = useState(null);
  const [hourlyParlays,setHourlyParlays]=useState(null);
  const [scheduleData, setScheduleData] = useState(null);
  const [playerGameLogs, setPlayerGameLogs] = useState(null);
  const [quickDraw, setQuickDraw] = useState(null);
  const [predictionHistory, setPredictionHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedErrors, setFeedErrors] = useState([]);
  const [lastRefresh, setLastRefresh] = useState(null);

  const loadInFlight = useRef(null);
  const load = useCallback(() => {
    if (loadInFlight.current) return loadInFlight.current;
    setLoading(true);
    const base = import.meta.env.BASE_URL || "./";
    const errors = [];
    const task = (async () => {
      const run = (label, file, fallback, success, failure) =>
        readSnapshot(base, file, { fallback }).then(success).catch(error => {
          errors.push(feedErrorMessage(label, error));
          failure?.();
        });
      // Each core feed renders as soon as it arrives. Optional archives never
      // block the board, and a failed request cannot leave an endless spinner.
      await Promise.all([
        run("Projections", "client-props.json", "player-props.json", data => {
          const checked = currentProjections(data);
          setPropsData(checked.data);
          if (!checked.fresh) errors.push("Projections are overdue. New picks are paused until a fresh model is published.");
          if (checked.fresh && checked.unverified.length) errors.push("Schedule or injury sources are unverified for " + checked.unverified.map(key => key === "basketball_nba" ? "NBA" : "NFL").join(" and ") + ". Picks are paused for those leagues.");
        }, () => setPropsData(null)),
        run("Schedule", "client-schedule.json", "dfs-projections.json", setScheduleData, () => setScheduleData(null)),
        run("Ranked combinations", "hourly-parlays.json", null, setHourlyParlays, () => setHourlyParlays(null))
      ]);
      setFeedErrors([...errors]);
      setLastRefresh(new Date().toISOString());
      setLoading(false);
      // Settlements are useful for the wallet, but are not needed to browse.
      readSnapshot(base, "client-history.json", { fallback: "prediction-history.json" })
        .then(setPredictionHistory).catch(() => {});
    })().finally(() => { loadInFlight.current = null; setLoading(false); });
    loadInFlight.current = task;
    return task;
  }, []);

  useEffect(() => {
    const syncRoute = () => {
      const next = readRoute(window.location.hash);
      setRoute(next);
      if (next.page === "nba" || next.page === "nfl") setSport(next.page.toUpperCase());
    };
    syncRoute();
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(WALLET_KEY, JSON.stringify(wallet)); } catch { /* Browser storage may be disabled. */ }
  }, [wallet]);

  useEffect(() => {
    load();
    const refresh = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(refresh);
  }, [load]);

  // Poll the published QuickDraw snapshot once a minute so the countdown
  // resets as soon as the hourly workflow actually publishes a new file.
  useEffect(() => {
    if(page!=="quickdraw")return;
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
    refreshQuickDraw();
    const timer = setInterval(refreshQuickDraw, 60 * 1000);
    return () => clearInterval(timer);
  }, [page]);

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
      return { ...current, balance, slips };
    });
  }, [predictionHistory]);

  const easternToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());

  // Use the same published, pregame-ranked tickets shown on the board.
  // This avoids running a second expensive model while the page is loading.
  const allDailyParlays = useMemo(() => ["NBA", "NFL"].flatMap(sportName => {
    const sportKey = SPORT_CONFIG[sportName].key;
    const published = matchingHourlySnapshot(hourlyParlays, propsData, easternToday, sportKey) ?? [];
    return published.flatMap(game => {
      const combo = (game.probabilityCombos ?? [])[0];
      if (!combo || combo.legs?.length !== 10 || !Number.isFinite(combo.probability) ||
          !Number.isFinite(combo.modeledReturn) || combo.modeledReturn <= 0) return [];
      return [{ ...game, sportName, legs: combo.legs, comboProbability: combo.probability, comboReturn: combo.modeledReturn }];
    }).sort((a, b) => b.comboProbability - a.comboProbability).slice(0, 5);
  }), [hourlyParlays, propsData, easternToday]);

  useEffect(() => {
    if (loading || !allDailyParlays.length) return;
    setWallet(current => {
      const knownGames = new Set(current.slips.map(slip => `${slip.sport}:${slip.gameId}`));
      let balance = Number(current.balance);
      const newSlips = [];
      for (const { sportName, ...game } of allDailyParlays) {
        const key = `${sportName}:${game.id}`;
        if (knownGames.has(key) || balance < AUTO_STAKE) continue;
        const summary = { probability: game.comboProbability, payout: game.comboReturn };
        newSlips.push({
          id: key, gameId: game.id, sport: sportName, awayTeam: game.awayTeam, homeTeam: game.homeTeam,
          commenceTime: game.commenceTime, createdAt: new Date().toISOString(), stake: AUTO_STAKE,
          payout: Number(summary.payout.toFixed(2)), comboModelVersion:COMBO_MODEL_VERSION, rawPredictedProbability:summary.probability, predictedProbability: summary.probability,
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

  const pageSportKey = page === "nba" ? "basketball_nba" : "football_nfl";
  const activeMode=sportModes[page]??"pregame";
  const setActiveMode=mode=>setSportModes(current=>({...current,[page]:mode}));
  const pageEvents = scheduleData?.research?.sports?.[pageSportKey]?.events ?? [];
  const publishedSource=propsData?.modelGeneratedAt??propsData?.generatedAt;
  const homeTime=hourlyParlays?.localDate===easternToday&&hourlyParlays?.status!=="stale"&&hourlyParlays?.status!=="error"&&publishedSource&&Date.parse(hourlyParlays.sourceModelGeneratedAt)===Date.parse(publishedSource)?hourlyParlays.generatedAt:publishedSource;
  const homeNav=[
    {key:"nba",badge:"NBA",label:"NBA"},
    {key:"nfl",badge:"NFL",label:"NFL"},
    {key:"quickdraw",badge:"QD",label:"Quick Draw"},
    {key:"prizepicks",badge:"PP",label:"PrizePicks Builder"},
    {key:"showdown",badge:"DK",label:"DraftKings Showdown"},
    {key:"wallet",badge:"PW",label:"Paper wallet"}
  ];
  const homeSports = useMemo(() => ["NBA", "NFL"].map(sportName => {
    const sportKey = SPORT_CONFIG[sportName].key;
    const rows = scheduleData?.research?.sports?.[sportKey]?.events ?? [];
    const snapshot = matchingHourlySnapshot(hourlyParlays, propsData, easternToday, sportKey) ?? [];
    const ranked = new Map(snapshot.map(game => [String(game.id ?? game.eventId), game]));
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
    const upcoming = rows.flatMap(event => {
      const start = event.commence_time ?? event.commenceTime;
      const time = Date.parse(start ?? "");
      if (!Number.isFinite(time) || time <= Date.now() || time > Date.now() + 7 * 86400000 ||
          /FINAL|CANCEL|POSTPONED/i.test(String(event.status ?? ""))) return [];
      const id = String(event.id ?? event.espnId ?? "");
      if (!id) return [];
      const game = ranked.get(id);
      const combo = (game?.probabilityCombos ?? game?.probabilityVariants ?? [])[0] ??
        (game?.returnCombos ?? game?.returnVariants ?? [])[0];
      return [{ id, awayTeam: event.away_team ?? event.awayTeam ?? "Away",
        homeTeam: event.home_team ?? event.homeTeam ?? "Home", commenceTime: start,
        legs: combo?.legs ?? [] }];
    }).sort((a, b) => Date.parse(a.commenceTime) - Date.parse(b.commenceTime));
    const today = upcoming.filter(game => fmt.format(new Date(game.commenceTime)) === easternToday);
    const selected = today.length ? today : upcoming;
    return { sport: sportName, total: selected.length, scope: today.length ? "Today" : "Next up", games: selected };
  }), [scheduleData, hourlyParlays, propsData, easternToday]);
  const navigate = (target, game = "") => {
    const hash = routeHash(target, game);
    const next = readRoute(hash);
    if (next.page === "nba" || next.page === "nfl") {
      setSport(next.page.toUpperCase());
      setSportModes(current => ({ ...current, [next.page]: "pregame" }));
    }
    setRoute(next);
    if (window.location.hash !== hash) window.location.hash = hash;
    window.scrollTo({ top:0, behavior:"auto" });
  };
  const changeGame = game => {
    const next = { page, game };
    setRoute(next);
    window.history.replaceState(null, "", routeHash(page, game));
  };
  return <main className="app-shell parlayiq-v3">
    <header className="header">
      <a className="wordmark" href="./" onClick={event => { event.preventDefault(); navigate("home"); }}><span className="logo-mark" aria-hidden="true">P<span>·</span></span><span>PARLAY<span>IQ</span><small>NBA · NFL</small></span></a>
      <div className="header-right"><span className="live-indicator" aria-hidden="true"></span><b>PAPER MODE · NO REAL WAGERS</b></div>
    </header>
    {page === "home" ? <ResearchLobby items={homeNav} onNavigate={navigate} sports={homeSports} sourceTime={publishedSource} checkedAt={lastRefresh} refreshing={loading} onRefresh={load} feedErrors={feedErrors} hasData={Boolean(propsData && scheduleData)}/> : <>
      <ResearchNav items={homeNav} page={page} onNavigate={navigate}/>

      {["nba","nfl"].includes(page) ? <>
        <div className="iq-sport-mode" role="group" aria-label="Game mode">
          <button type="button" aria-pressed={activeMode==="pregame"} className={activeMode==="pregame"?"active":""} onClick={()=>setActiveMode("pregame")}>Pregame</button>
          <button type="button" aria-pressed={activeMode==="live"} className={activeMode==="live"?"active":""} onClick={()=>setActiveMode("live")}><span className="iq-mode-live-dot" aria-hidden="true"/>Live games</button>
        </div>
        {activeMode==="live"?<LiveGames key={pageSportKey} sportKey={pageSportKey} propsData={propsData} scheduleData={scheduleData} learning={hourlyParlays?.learning?.sports?.[pageSportKey]}/>:<DailyProjectionsPage key={pageSportKey} initialGameId={route.game} onGameChange={changeGame} sportKey={pageSportKey} propsData={propsData} hourlyParlays={hourlyParlays} events={pageEvents} rosterData={scheduleData?.research?.sports?.[pageSportKey] ?? {}} playerGameLogs={playerGameLogs} walletSlips={wallet.slips} loading={loading} lastRefresh={lastRefresh} onRefresh={load}/>}
      </> : null}
    </>}

    {page==="prizepicks" && <PrizePicksPage propsData={propsData} events={scheduleData?.research?.sports ?? {}}/>}
    {page==="showdown" && <ShowdownOptimizer/>}
    {page==="wallet" && <VirtualWalletPage wallet={wallet} onReset={()=>{if(window.confirm("Clear this browser’s paper wallet history?"))resetWallet();}}/>}
    {page === "quickdraw" ? <QuickDrawLive data={quickDraw} active={true} /> : null}
    {feedErrors.length && page !== "quickdraw" ? <div className="feed-alert"><b>Data feed warning</b><span>{feedErrors.join(" · ")}</span></div> : null}
  </main>;
}

