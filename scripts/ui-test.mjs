import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
try {
  const { default: ResearchLobby } = await server.ssrLoadModule("/src/ResearchLobby.jsx");
  const { default: ResearchNav } = await server.ssrLoadModule("/src/ResearchNav.jsx");
  const items = [
    { key: "nba", label: "NBA" }, { key: "nfl", label: "NFL" },
    { key: "prizepicks", label: "PrizePicks Builder" }, { key: "wallet", label: "Paper wallet" }
  ];
  const sports = [{ sport: "NBA", scope: "Today", total: 1, games: [
    { id: "1", awayTeam: "Knicks", homeTeam: "Jazz", commenceTime: "2030-01-01T02:00:00Z", legs: [] }
  ] }];
  const renderLobby = props => renderToStaticMarkup(React.createElement(ResearchLobby, {
    items, sports, onNavigate() {}, onRefresh() {}, ...props
  }));
  const loaded = renderLobby({ sourceTime: new Date().toISOString(), hasData: true });
  assert.match(loaded, /Parlay builder/);
  assert.match(loaded, /Knicks/);
  assert.match(loaded, /aria-pressed="true"/);
  assert.match(loaded, /0\/10 picks/);
  const error = renderLobby({ feedErrors: ["Schedules unavailable"], refreshing: false });
  assert.match(error, /role="alert"/);
  assert.match(error, /Schedules unavailable/);
  assert.match(error, /Awaiting data/);
  const nav = renderToStaticMarkup(React.createElement(ResearchNav, { items, page: "wallet", onNavigate() {} }));
  assert.match(nav, /More research tools/);
  assert.match(nav, /aria-current="page"/);
  console.log("Dashboard and navigation rendering checks passed.");
} finally {
  await server.close();
}
