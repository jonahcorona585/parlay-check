import type { QuickDrawBaseline } from '../domain/contracts';
import type { QuickDrawResult } from '../services/research';
import type { AppData } from '../app/view-model';
import { AvailabilityPanel, Notice } from '../components/AvailabilityPanel';

function officialUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'nylottery.ny.gov' || url.hostname.endsWith('.nylottery.ny.gov'))
      ? url.toString() : undefined;
  } catch { return undefined; }
}

export function QuickDraw({ value, history, onRetry }: { value: AppData['quickDraw']; history: import('../domain/contracts').Availability<QuickDrawResult[]>; onRetry: () => void }) {
  return <div className="page-stack">
    <header className="page-heading"><div><p className="eyebrow">RANDOM DRAW RESEARCH</p><h1>Quick Draw</h1>
      <p>Rules and verified results only. This workspace does not predict future random numbers.</p></div></header>
    <Notice tone="warning" title="Each draw is random">
      Historical results do not provide a dependable edge for a future draw. No generated number set or winning probability is shown as a forecast.
    </Notice>
    <section className="surface research-section" aria-labelledby="quickdraw-rules-title">
      <div className="section-heading"><div><h2 id="quickdraw-rules-title">Game baseline</h2><p>Rules and result URL require source provenance.</p></div></div>
      <AvailabilityPanel label="Quick Draw rules source" value={value} retry={onRetry}>
        {(baseline: QuickDrawBaseline) => {
          const url = officialUrl(baseline.resultVerificationUrl);
          return <>
            <div className="metric-strip">
              <div><span>Numbers drawn</span><strong>{baseline.numbersDrawn}</strong></div>
              <div><span>Number range</span><strong>{baseline.rangeStart}–{baseline.rangeEnd}</strong></div>
              <div><span>Approx. draw slots per day</span><strong>{baseline.drawsPerDay}</strong></div>
            </div>
            <p className="fine-print">{baseline.chanceNote}</p>
            {url ? <a className="button button--secondary inline-link" href={url} target="_blank" rel="noreferrer">Open official results <span aria-hidden="true">↗</span></a>
              : <p className="empty-inline">An official verification link is unavailable.</p>}
          </>;
        }}
      </AvailabilityPanel>
    </section>
    <section className="surface research-section" aria-labelledby="quickdraw-results-title">
      <div className="section-heading"><div><h2 id="quickdraw-results-title">Published draw results</h2>
        <p>Historical results are descriptive and do not predict the next draw.</p></div></div>
      <AvailabilityPanel label="Quick Draw historical results" value={history} retry={onRetry}>
        {rows => rows.length ? <ol className="draw-history">{rows.map(row => <li key={row.drawNumber}>
          <div><strong>Draw {row.drawNumber}</strong><small>{row.drawTimeEastern} Eastern time · {row.drawnAtUtc}</small></div>
          <div className="draw-numbers" aria-label={row.numbers.join(', ')}>{row.numbers.map((number, index) =>
            <span key={row.drawNumber + '-' + index}>{number}</span>)}</div>
        </li>)}</ol> : <p>No published draw results were returned.</p>}
      </AvailabilityPanel>
    </section>

  </div>;
}
