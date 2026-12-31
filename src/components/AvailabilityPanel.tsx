import type { ReactNode } from 'react';
import type { Availability, SourceStamp } from '../domain/contracts';

export function formatTime(value?: string): string {
  const time = Date.parse(value ?? '');
  if (!Number.isFinite(time)) return 'Time not available';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(time);
}

export function SourceStampView({ source }: { source: SourceStamp }) {
  const freshness = source.freshness;
  return (
    <dl className="source-meta">
      <div><dt>Source</dt><dd>{source.provider} · {source.dataset}</dd></div>
      <div><dt>Freshness</dt><dd><span className={`freshness freshness--${freshness}`}>{freshness}</span></dd></div>
      {source.providerUpdatedAt && <div><dt>Provider updated</dt><dd>{formatTime(source.providerUpdatedAt)}</dd></div>}
      <div><dt>Checked</dt><dd>{formatTime(source.checkedAt)}</dd></div>
      <div><dt>License</dt><dd>{source.license}</dd></div>
      <div><dt>Provenance</dt><dd><a href={source.sourceUrl} target="_blank" rel="noreferrer">View source details</a></dd></div>
    </dl>
  );
}

export function AvailabilityPanel<T>({
  label, value, children, retry,
}: {
  label: string;
  value: Availability<T>;
  children?: (data: T) => ReactNode;
  retry?: () => void;
}) {
  if (value.status === 'ready') {
    return <section className="availability availability--ready" aria-label={label}>
      <div className="availability-body">{children ? children(value.data) : <p>Data is available.</p>}</div>
      <details className="source-details">
        <summary>Source and freshness</summary>
        <SourceStampView source={value.source} />
      </details>
    </section>;
  }

  const isError = value.status === 'error';
  const checkedAt = value.checkedAt;
  return <section className={`availability ${isError ? 'availability--error' : 'availability--unavailable'}`} aria-label={label}>
    <strong>{isError ? 'Could not load this data' : 'Data unavailable'}</strong>
    <p>{isError ? value.message : value.reason}</p>
    <p className="availability-checked">Last checked {formatTime(checkedAt)}</p>
    {isError && value.retryable && retry && <button type="button" className="button button--secondary" onClick={retry}>Try again</button>}
  </section>;
}

export function Notice({ tone = 'info', title, children }: {
  tone?: 'info' | 'warning' | 'success';
  title?: string;
  children: ReactNode;
}) {
  return <div className={`notice notice--${tone}`} role={tone === 'warning' ? 'alert' : 'status'}>
    {title && <strong>{title}</strong>}
    <div>{children}</div>
  </div>;
}
