import React from "react";
import "./research-lobby.css";

export default function ResearchNav({ items, page, onNavigate }) {
  const tools = items.filter(item => !["nba", "nfl"].includes(item.key));
  const currentTool = tools.some(item => item.key === page) ? page : "";
  const button = item => <button type="button" key={item.key}
    onClick={() => onNavigate(item.key)} aria-current={page === item.key ? "page" : undefined}
    className={page === item.key ? "selected" : ""}>{item.label}</button>;
  return <nav className="pq-nav" aria-label="Research navigation">
    <button type="button" className="pq-nav-home" onClick={() => onNavigate("home")}>← Overview</button>
    <div className="pq-nav-desktop">{items.map(button)}</div>
    <div className="pq-nav-mobile">
      {items.filter(item => ["nba", "nfl"].includes(item.key)).map(button)}
      <select aria-label="More research tools" value={currentTool}
        className={currentTool ? "selected" : ""}
        onChange={event => { if (event.target.value) onNavigate(event.target.value); }}>
        <option value="" disabled>Tools</option>
        {tools.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
    </div>
  </nav>;
}
