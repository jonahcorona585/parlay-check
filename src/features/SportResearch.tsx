import { useMemo, useState } from 'react';
import type { Availability, Forecast, NflResearchData, Sport } from '../domain/contracts';
import type { AppData, EventView } from '../app/view-model';
import { AvailabilityPanel, formatTime } from '../components/AvailabilityPanel';
import { Participation, ProbabilityLabel } from '../components/StatPill';

function eventLabel(event: EventView): string {
  const away = event.awayTeamName;
  const home = event.homeTeamName;
  return away && home ? `${away} at ${home}` : 'Team names unavailable';
}

function forecastProbability(forecast: Forecast | undefined, side: 'over' | 'under' | 'unknown'): number | undefined {
  if (!forecast || forecast.status === 'withheld' || forecast.status === 'void' || side === 'unknown') return undefined;
  return side === 'over' ? forecast.probabilityOver : forecast.probabilityUnder;
}

export function SportResearch({ sport, data, history, onNavigate, onRetry }: {
  sport: Sport;
  data: AppData['sports'][Sport];
  history?: Availability<NflResearchData>;
  onNavigate: (page: string) => void;
  onRetry: () => void;
}) {
  const [selectedEvent, setSelectedEvent] = useState('');
  const events = data.events.status === 'ready' ? data.events.data : [];
  const upcoming = useMemo(() => [...events].sort((a, b) => Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc)), [events]);
  const activeEvent = upcoming.find(event => event.id === selectedEvent) ?? upcoming[0];
  const selections = data.selections.status === 'ready' ? data.selections.data : [];
  const forecasts = data.forecasts.status === 'ready' ? data.forecasts.data : [];
  const forecastsBySelection = new Map(forecasts.map(item => [item.selectionId, item]));

  return <div className="page-stack">
    <header className="page-heading">
      <div><p className="eyebrow">PLAYER RESEARCH</p><h1>{sport} research</h1>
        <p>Every line shows where it came from. Unverified and missing data stay visible.</p></div>
      <button className="button button--secondary" type="button" onClick={() => onNavigate('builder')}>Open prop builder</button>
    </header>
    <section className="surface research-section" aria-labelledby={sport.toLowerCase() + '-events'}>
      <div className="section-heading"><div><h2 id={sport.toLowerCase() + '-events'}>Events</h2>
        <p>Only source-listed events appear.</p></div></div>
      <AvailabilityPanel label={sport + ' event source'} value={data.events} retry={onRetry}>
        {items => items.length ? <div className="event-list">
          {items.slice(0, 100).map(event => <article className="event-row" key={event.id}>
            <div><strong>{eventLabel(event)}</strong>
              <small>{event.awayTeamName && event.homeTeamName ? '' : `Team IDs ${event.awayTeamId} / ${event.homeTeamId} · `}{formatTime(event.startsAtUtc)}</small></div>
            <span className={`event-state event-state--${event.status}`}>{event.status}</span>
          </article>)}
          {!items.length && <p>No supported events were published.</p>}
        </div> : <p>No events were returned by the source.</p>}
      </AvailabilityPanel>
    </section>

    {sport === 'NFL' && history && <section className="surface research-section" aria-labelledby="nfl-history-title">
      <div className="section-heading"><div><h2 id="nfl-history-title">NFL historical player stats</h2>
        <p>Descriptive source records only. These do not forecast a future performance.</p></div></div>
      <AvailabilityPanel label="NFL historical game-stat source" value={history} retry={onRetry}>
        {record => {
          const athleteNames = new Map(record.athletes.map(athlete => [athlete.id, athlete.displayName]));
          const rows = [...record.playerGameStats].sort((a, b) => Date.parse(b.playedAtUtc) - Date.parse(a.playedAtUtc));
          return rows.length ? <div className="table-wrap"><table>
            <thead><tr><th scope="col">Player</th><th scope="col">Played</th><th scope="col">Opponent ID</th><th scope="col">Source statistics</th></tr></thead>
            <tbody>{rows.slice(0, 200).map(row => <tr key={row.id}>
              <th scope="row">{athleteNames.get(row.playerId) ?? 'Player identity unavailable'}</th>
              <td>{formatTime(row.playedAtUtc)}</td><td>{row.opponentTeamId ?? 'Not supplied'}</td>
              <td>{Object.entries(row.stats).filter(([, value]) => value !== undefined && Number.isFinite(value))
                .map(([key, value]) => `${key.replaceAll('_', ' ')} ${value}`).join(' · ') || 'No supported stat values'}</td>
            </tr>)}</tbody></table>
            {record.excludedRows.length > 0 && <details className="source-details"><summary>Rows excluded by source validation ({record.excludedRows.reduce((sum, row) => sum + row.count, 0)})</summary>
              <ul>{record.excludedRows.map((item, index) => <li key={item.reason + index}>{item.reason} · {item.count}</li>)}</ul>
            </details>}</div> : <p>No eligible historical rows were published.</p>;
        }}
      </AvailabilityPanel>
    </section>}

    <section className="surface research-section" aria-labelledby={sport.toLowerCase() + '-athletes'}>
      <div className="section-heading"><div><h2 id={sport.toLowerCase() + '-athletes'}>Player and line research</h2>
        <p>Model estimates appear only when an exact frozen forecast matches a line.</p></div></div>
      {!activeEvent && data.events.status === 'ready' && <p>No supported events are available to select.</p>}
      {data.events.status === 'ready' && events.length > 0 && <>
        <label className="field-label" htmlFor={sport.toLowerCase() + '-event'}>Select event</label>
        <select id={sport.toLowerCase() + '-event'} className="field-control" value={activeEvent?.id ?? ''}
          onChange={event => setSelectedEvent(event.target.value)}>
          {upcoming.map(item => <option key={item.id} value={item.id}>{eventLabel(item)} · {formatTime(item.startsAtUtc)}</option>)}
        </select>
        <AvailabilityPanel label={sport + ' athlete source'} value={data.athletes} retry={onRetry}>
          {rows => {
            const eventAthletes = rows.filter(athlete => athlete.teamId === activeEvent?.homeTeamId || athlete.teamId === activeEvent?.awayTeamId);
            return eventAthletes.length ? <div className="athlete-list">
              {eventAthletes.map(athlete => {
                const playerSelections = selections.filter(selection => selection.eventId === activeEvent?.id && selection.playerId === athlete.id);
                return <article className="athlete-card" key={athlete.id}>
                  <div className="athlete-heading"><div><h3>{athlete.displayName}</h3>
                    <small>{athlete.position ?? 'Position not supplied'}</small></div><Participation athlete={athlete}/></div>
                  {playerSelections.length ? <ul className="selection-list">{playerSelections.map(selection => {
                    const forecast = forecastsBySelection.get(selection.id);
                    return <li key={selection.id}>
                      <div><strong>{selection.market.replaceAll('_', ' ')} · {selection.side} {selection.line}</strong>
                        <small>{selection.period.replaceAll('_', ' ')} · {selection.sourceLabel} · {selection.origin.replaceAll('_', ' ')}</small>
                        <small>Captured {formatTime(selection.capturedAt)} · {selection.status}</small></div>
                      <ProbabilityLabel value={forecastProbability(forecast, selection.side)} withheld={!forecast || forecast.status === 'withheld' || forecast.status === 'void' || selection.side === 'unknown'}/>
                    </li>;
                  })}</ul> : <p className="empty-inline">No sourced player line or exact model forecast is available for this player.</p>}
                </article>;
              })}
            </div> : <p>No source-listed players are matched to this event.</p>;
          }}
        </AvailabilityPanel>
      </>}
      {data.selections.status !== 'ready' && <AvailabilityPanel label={sport + ' line source'} value={data.selections} retry={onRetry}/>}
      {data.forecasts.status !== 'ready' && <AvailabilityPanel label={sport + ' forecast source'} value={data.forecasts} retry={onRetry}/>}
    </section>
  </div>;
}
