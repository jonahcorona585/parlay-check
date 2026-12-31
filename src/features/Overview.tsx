import type { AppData } from '../app/view-model';
import type { Sport } from '../domain/contracts';
import { AvailabilityPanel, formatTime } from '../components/AvailabilityPanel';

const links: Array<{ key: string; label: string; description: string }> = [
  { key: 'builder', label: 'Prop builder', description: 'Enter and compare exact player-stat lines.' },
  { key: 'showdown', label: 'Showdown lineup', description: 'Build a lineup from your own slate details.' },
  { key: 'quickdraw', label: 'Quick Draw', description: 'See the chance baseline and official results link.' },
  { key: 'wallet', label: 'Paper wallet', description: 'Track simulated entries on this device.' },
  { key: 'evaluation', label: 'Model evaluation', description: 'Review prospective results when available.' },
];

export function Overview({ data, onNavigate, onRetry }: {
  data: AppData;
  onNavigate: (page: string) => void;
  onRetry: () => void;
}) {
  return <div className="page-stack">
    <header className="page-heading">
      <div><p className="eyebrow">RESEARCH DASHBOARD</p><h1>Overview</h1>
        <p>Sources and supported research, with missing data called out clearly.</p></div>
      <div className="last-checked">Last checked<br /><strong>{formatTime(data.checkedAt)}</strong></div>
    </header>
    <section aria-labelledby="source-health-title">
      <div className="section-heading"><div><h2 id="source-health-title">Source health</h2>
        <p>Freshness belongs to each source. A successful check does not imply complete coverage.</p></div></div>
      <div className="sport-overview-grid">
        {(['NBA', 'NFL'] as Sport[]).map(sport => {
          const source = data.sports[sport];
          return <article className="surface sport-overview" key={sport}>
            <div className="sport-overview-title"><h3>{sport}</h3><button type="button" className="link-button" onClick={() => onNavigate(sport.toLowerCase())}>Open research <span aria-hidden="true">→</span></button></div>
            <AvailabilityPanel label={sport + ' event schedule'} value={source.events} retry={onRetry}>
              {events => <p>{events.length} supported event{events.length === 1 ? '' : 's'} in the source snapshot.</p>}
            </AvailabilityPanel>
            <AvailabilityPanel label={sport + ' athlete data'} value={source.athletes} retry={onRetry}>
              {athletes => <p>{athletes.length} source-listed athlete{athletes.length === 1 ? '' : 's'}.</p>}
            </AvailabilityPanel>
            <AvailabilityPanel label={sport + ' forecasts'} value={source.forecasts} retry={onRetry}>
              {forecasts => <p>{forecasts.length} frozen forecast record{forecasts.length === 1 ? '' : 's'}.</p>}
            </AvailabilityPanel>
          </article>;
        })}
      </div>
    </section>
    <section aria-labelledby="tools-title">
      <div className="section-heading"><div><h2 id="tools-title">Tools</h2><p>Choose a workspace. Nothing here places a wager.</p></div></div>
      <div className="tool-grid">{links.map(item => <button className="surface tool-link" type="button" key={item.key} onClick={() => onNavigate(item.key)}>
        <span><strong>{item.label}</strong><small>{item.description}</small></span><span aria-hidden="true">→</span>
      </button>)}</div>
    </section>
    <section aria-labelledby="accuracy-title">
      <div className="section-heading"><div><h2 id="accuracy-title">Accuracy tracking</h2>
        <p>Shown only from settled, frozen forecasts. No performance claims without enough data.</p></div>
        <button type="button" className="button button--secondary" onClick={() => onNavigate('evaluation')}>Open evaluation</button>
      </div>
      <div className="sport-overview-grid">
        {(['NBA', 'NFL'] as Sport[]).map(sport => <article className="surface evaluation-preview" key={sport}>
          <h3>{sport}</h3>
          <AvailabilityPanel label={sport + ' evaluation data'} value={data.sports[sport].evaluations} retry={onRetry}>
            {items => items.length ? <ul className="summary-list">{items.slice(0, 3).map(row => <li key={row.marketKey}>
              <span>{row.marketKey}</span><strong>{row.settledCount} settled</strong></li>)}</ul> : <p>No evaluation rows in the source snapshot.</p>}
          </AvailabilityPanel>
        </article>)}
      </div>
    </section>
  </div>;
}
