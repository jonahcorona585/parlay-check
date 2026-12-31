import type { EvaluationSummary, Sport } from '../domain/contracts';
import type { AppData } from '../app/view-model';
import { AvailabilityPanel } from '../components/AvailabilityPanel';
import { Notice } from '../components/AvailabilityPanel';
import { MINIMUM_BRIER_INTERVAL_SAMPLE_SIZE } from '../domain/evaluation';

function score(value?: number): string {
  return value !== undefined && Number.isFinite(value) ? value.toFixed(4) : 'Unavailable';
}

function intervalSummary(row: EvaluationSummary) {
  if (row.sampleSize < MINIMUM_BRIER_INTERVAL_SAMPLE_SIZE) {
    return <span className="evaluation-interval-withheld"><strong>Withheld</strong>
      <small>{row.sampleSize} settled selections · {MINIMUM_BRIER_INTERVAL_SAMPLE_SIZE} required before an interval is reported.</small></span>;
  }
  if (!row.interval) return <span>Not supplied by source</span>;
  return <span className="evaluation-interval"><strong>{score(row.interval.lower)}–{score(row.interval.upper)}</strong>
    <small>Method: {row.interval.method}</small></span>;
}

export function Evaluation({ sports, onRetry }: { sports: AppData['sports']; onRetry: () => void }) {
  return <div className="page-stack">
    <header className="page-heading"><div><p className="eyebrow">FROZEN, PROSPECTIVE RESULTS</p><h1>Model evaluation</h1>
      <p>Evaluation records should only include forecasts saved before their games started.</p></div></header>
    <Notice tone="info" title="A forecast percentage is not a win rate">
      Brier scores and calibration are shown only when an evaluation source provides its settled count and baseline. Small samples are not treated as proof of predictive edge.
    </Notice>
    {(['NBA', 'NFL'] as Sport[]).map(sport => <section className="surface research-section" key={sport} aria-labelledby={sport.toLowerCase() + '-evaluation-title'}>
      <div className="section-heading"><div><h2 id={sport.toLowerCase() + '-evaluation-title'}>{sport}</h2><p>Market-level prospective evaluation.</p></div></div>
      <AvailabilityPanel label={sport + ' evaluation source'} value={sports[sport].evaluations} retry={onRetry}>
        {rows => rows.length ? <div className="table-wrap"><table>
          <thead><tr><th scope="col">Market</th><th scope="col">Settled</th><th scope="col">Pending</th><th scope="col">Brier score</th><th scope="col">Brier interval</th><th scope="col">Baseline</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.marketKey}>
            <th scope="row">{row.marketKey}</th><td>{row.settledCount}</td><td>{row.pendingCount}</td>
            <td>{score(row.brierScore)}</td><td>{intervalSummary(row)}</td><td>{row.baselineLabel}</td>
          </tr>)}</tbody>
        </table></div> : <p>No prospective evaluation rows are available.</p>}
      </AvailabilityPanel>
    </section>)}
  </div>;
}
