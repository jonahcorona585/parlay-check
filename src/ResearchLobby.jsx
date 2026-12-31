import React, { useState } from "react";
import { Activity, CircleDot, Layers, Trophy, Wallet, RotateCw, ArrowRight, CalendarDays } from "lucide-react";
import "./research-lobby.css";

const tools = {
  prizepicks: { icon: Layers, title: "PrizePicks Builder", description: "Browse six-pick research entries." },
  showdown: { icon: Trophy, title: "DraftKings Showdown", description: "Explore a salary-cap lineup." },
  quickdraw: { icon: CircleDot, title: "Quick Draw", description: "View published draw research." },
  wallet: { icon: Wallet, title: "Paper wallet", description: "Review simulated results." }
};

function easternTime(value, options = {}) {
  const time = Date.parse(value ?? "");
  if (!Number.isFinite(time)) return "Time unavailable";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", ...options
  }).format(time) + " ET";
}

function freshness(value) {
  const time = Date.parse(value ?? "");
  if (!Number.isFinite(time)) return { label: "Awaiting data", state: "unknown" };
  const age = Date.now() - time;
  if (age < -300000) return { label: "Check source clock", state: "unknown" };
  if (age > 7200000) return { label: "Source overdue", state: "stale" };
  return { label: "Source current", state: "current" };
}

export default function ResearchLobby({
  items, onNavigate, forecast, sports = [], checkedAt, refreshing = false,
  onRefresh, sourceTime, feedErrors = [], hasData
}) {
  const [sport, setSport] = useState("NBA");
  const selected = sports.find(row => row.sport === sport);
  const games = selected?.games ?? [];
  const status = freshness(sourceTime);
  const sourceState = refreshing && !hasData ? "unknown" : status.state;
  const secondary = items.filter(item => tools[item.key]);
  const otherSport = sport === "NBA" ? "NFL" : "NBA";

  return <section className="pq-lobby" aria-label="ParlayIQ dashboard">
    <div className="pq-intro">
      <div className="pq-intro-copy">
        <p className="pq-kicker">PARLAYIQ RESEARCH</p>
        <h1>Parlay builder</h1>
        <p>Choose a league and matchup to explore player projections and ten-pick combinations.</p>
      </div>
      <button type="button" className="pq-primary" onClick={() => onNavigate("prizepicks")}>
        PrizePicks Builder <ArrowRight size={19} aria-hidden="true" />
      </button>
    </div>

    <div className="pq-status" role="status">
      <span className={"pq-status-dot " + sourceState} aria-hidden="true" />
      <div>
        <strong>{refreshing && !hasData ? "Loading sports data…" : status.label}</strong>
        <span>Projection snapshot · {easternTime(sourceTime)}</span>
      </div>
      <button type="button" className="pq-refresh" onClick={onRefresh} disabled={refreshing}>
        <RotateCw size={16} aria-hidden="true" /> {refreshing ? "Updating" : "Refresh"}
      </button>
    </div>
    {feedErrors.length > 0 && <div className="pq-warning" role="alert">
      Some data could not be loaded. {feedErrors.join(" · ")}. Refresh to try again.
    </div>}
    {status.state === "stale" && <div className="pq-warning">
      The projection snapshot is more than two hours old. Treat its estimates as outdated.
    </div>}

    <section className="pq-board" aria-label="League matchups">
      <div className="pq-board-head">
        <div><p className="pq-kicker">MATCHUPS</p><h2>Game board</h2></div>
        <div className="pq-sports" role="group" aria-label="Select league">
          {["NBA", "NFL"].map(name => <button type="button" key={name}
            aria-pressed={sport === name} className={sport === name ? "selected" : ""}
            onClick={() => setSport(name)}>{name}</button>)}
        </div>
      </div>
      <p className="pq-board-meta">
        <CalendarDays size={16} aria-hidden="true" />
        {selected?.scope ?? "Upcoming"} · {selected?.total ?? games.length} {(selected?.total ?? games.length) === 1 ? "game" : "games"} · Eastern time
      </p>
      {games.length ? <div className="pq-game-list">
        {games.map(game => {
          const count = game.legs?.length ?? 0;
          return <article className="pq-game" key={game.id}>
            <div className="pq-game-info">
              <h3>{game.awayTeam} <span>at</span> {game.homeTeam}</h3>
              <p>{easternTime(game.commenceTime)}</p>
            </div>
            <div className="pq-game-actions">
              <span className={"pq-pick-status " + (count === 10 ? "ready" : "")}>
                {count === 10 ? "10 picks ready" : count + "/10 picks"}
              </span>
              <button type="button" onClick={() => onNavigate(sport.toLowerCase(), game.id)}
                aria-label={"Open " + game.awayTeam + " at " + game.homeTeam + " projections"}>
                Open <ArrowRight size={17} aria-hidden="true" />
              </button>
            </div>
          </article>;
        })}
      </div> : <div className="pq-empty">
        <strong>{refreshing ? "Loading matchups…" : "No matchups available"}</strong>
        <p>{refreshing ? "The latest schedule is being checked." : "The published schedule has no upcoming games for this league. Try refreshing or switch leagues."}</p>
      </div>}
      <button type="button" className="pq-text-button" onClick={() => onNavigate(sport.toLowerCase())}>
        All {sport} projections <ArrowRight size={16} aria-hidden="true" />
      </button>
      <span className="pq-sr-only">Switch to {otherSport} using the league buttons.</span>
    </section>

    <section className="pq-tools" aria-label="More research tools">
      <h2>More tools</h2>
      <div className="pq-tools-grid">
        {secondary.map(item => {
          const tool = tools[item.key];
          const Icon = tool.icon ?? Activity;
          return <button type="button" key={item.key} onClick={() => onNavigate(item.key)}>
            <Icon size={20} aria-hidden="true" />
            <span><strong>{tool.title}</strong><small>{tool.description}</small></span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>;
        })}
      </div>
    </section>
    <p className="pq-foot">Research estimates only. No real wagers are placed. Last checked {easternTime(checkedAt)}.</p>
  </section>;
}
