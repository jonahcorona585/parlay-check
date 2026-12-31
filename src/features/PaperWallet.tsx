import { useEffect, useMemo, useState } from 'react';
import type { PaperWallet, PaperWalletEntry, WalletEntryStatus } from '../domain/contracts';
import type { AppUserSettings, LegacyDataArchive } from '../domain/contracts';
import { createBackupDocument, mergeLegacyArchives, parseBackup, readLegacyArchives, serializeBackup, type BackupDocument } from '../persistence/backup';
import { formatTime, Notice } from '../components/AvailabilityPanel';

const storageKey = 'parlayiq.paper-wallet.v2';

function isLocalWallet(value: unknown): value is PaperWallet {
  if (!value || typeof value !== 'object') return false;
  const wallet = value as Partial<PaperWallet>;
  return wallet.schemaVersion === 2 && wallet.currency === 'USD' &&
    Number.isSafeInteger(wallet.openingBalanceCents) && Number(wallet.openingBalanceCents) >= 0 &&
    Array.isArray(wallet.entries) && typeof wallet.updatedAt === 'string' && wallet.entries.every(entry =>
      entry && typeof entry.id === 'string' && Number.isSafeInteger(entry.stakeCents) &&
      ['pending', 'won', 'lost', 'push', 'void'].includes(entry.status) && Array.isArray(entry.legs));
}
export function readLocalPaperWallet(): PaperWallet | null {
  try { const raw = localStorage.getItem(storageKey); if (!raw) return null; const value: unknown = JSON.parse(raw); return isLocalWallet(value) ? value : null; }
  catch { return null; }
}


export function PaperWallet({ initialWallet, initialArchives, onWalletChange, onArchivesChange, settings, onSettingsChange }: {
  initialWallet: PaperWallet | null;
  initialArchives: LegacyDataArchive[];
  onWalletChange: (wallet: PaperWallet | null) => void;
  onArchivesChange: (archives: LegacyDataArchive[]) => void;
  settings: AppUserSettings;
  onSettingsChange: (settings: AppUserSettings) => void;
}) {
  const [wallet, setWallet] = useState<PaperWallet | null>(initialWallet);
  const [archives, setArchives] = useState<LegacyDataArchive[]>(initialArchives);
  const [pendingBackup, setPendingBackup] = useState<BackupDocument | null>(null);
  const [walletImportMode, setWalletImportMode] = useState<'keep' | 'replace'>('keep');
  const [settingsImportMode, setSettingsImportMode] = useState<'keep' | 'merge' | 'replace'>('keep');
  const [pendingLegacy, setPendingLegacy] = useState<LegacyDataArchive[] | null>(null);
  const [startBalance, setStartBalance] = useState('');
  const [importMessage, setImportMessage] = useState<{ text: string; tone: 'info' | 'warning' | 'success' }>({ text: '', tone: 'info' });
  const [settlementEdits, setSettlementEdits] = useState<Record<string, { status: WalletEntryStatus; returned: string }>>({});
  useEffect(() => { setWallet(initialWallet); }, [initialWallet]);
  useEffect(() => { setArchives(initialArchives); }, [initialArchives]);
  useEffect(() => {
    if (!wallet) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(wallet));
      onWalletChange(wallet);
    } catch {
      setImportMessage({ text: 'Browser storage is unavailable. Export a backup before leaving this page.', tone: 'warning' });
    }
  }, [wallet, onWalletChange]);
  useEffect(() => { onArchivesChange(archives); }, [archives, onArchivesChange]);

  const reservedCents = useMemo(() => wallet?.entries.filter(entry => entry.status === 'pending')
    .reduce((sum, entry) => sum + entry.stakeCents, 0) ?? 0, [wallet]);
  const returnedCents = useMemo(() => wallet?.entries.reduce((sum, entry) => sum + (entry.returnedCents ?? 0), 0) ?? 0, [wallet]);
  const allStakedCents = wallet?.entries.reduce((sum, entry) => sum + entry.stakeCents, 0) ?? 0;
  const settledStakeCents = wallet?.entries.filter(entry => entry.status !== 'pending').reduce((sum, entry) => sum + entry.stakeCents, 0) ?? 0;
  const realizedCents = returnedCents - settledStakeCents;
  const availableCents = (wallet?.openingBalanceCents ?? 0) - allStakedCents + returnedCents;
  const usd = (cents: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(cents / 100);

  const create = () => {
    const cents = Math.round(Number(startBalance) * 100);
    if (!Number.isSafeInteger(cents) || cents < 0) return;
    const next: PaperWallet = { schemaVersion: 2, currency: 'USD', openingBalanceCents: cents, entries: [], updatedAt: new Date().toISOString() };
    setWallet(next);
    setStartBalance('');
    setImportMessage({ text: 'Created an empty local paper wallet. No money moved.', tone: 'success' });
  };
  const setSettlement = (entry: PaperWalletEntry) => {
    if (!wallet) return;
    const edit = settlementEdits[entry.id];
    if (!edit || edit.status === 'pending') return;
    const returned = edit.returned.trim() ? Math.round(Number(edit.returned) * 100) : 0;
    if (!Number.isSafeInteger(returned) || returned < 0) return;
    const outcome: PaperWalletEntry['legs'][number]['outcome'] = edit.status === 'void' ? 'void'
      : edit.status === 'push' ? 'push' : edit.status === 'won' ? 'won' : edit.status === 'lost' ? 'lost' : 'pending';
    const updated = wallet.entries.map(item => item.id === entry.id ? {
      ...item,
      status: edit.status,
      returnedCents: returned,
      legs: item.legs.map(leg => ({ ...leg, outcome })),
    } : item);
    setWallet({ ...wallet, entries: updated, updatedAt: new Date().toISOString() });
    setImportMessage({ text: 'Saved your manually entered paper settlement. It has not been independently verified.', tone: 'success' });
  };
  const exportWallet = () => {
    const backup = createBackupDocument(wallet, mergeLegacyArchives(archives, wallet?.legacyArchives ?? []), new Date().toISOString(), settings);
    const blob = new Blob([serializeBackup(backup)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'parlayiq-backup.json';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const inspectBackup = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = parseBackup(await file.text());
      if (!parsed.ok) {
        setImportMessage({ text: parsed.reason, tone: 'warning' });
        setPendingBackup(null);
        return;
      }
      setPendingBackup(parsed.value);
      setImportMessage({ text: '', tone: 'info' });
    } catch {
      setPendingBackup(null);
      setImportMessage({ text: 'Backup file could not be read.', tone: 'warning' });
    }
  };
  const reviewBrowserLegacy = () => {
    try {
      const found = readLegacyArchives(localStorage);
      if (!found.length) setImportMessage({ text: 'No legacy ParlayIQ browser records were found. Existing keys were left untouched.', tone: 'info' });
      else setPendingLegacy(found);
    } catch {
      setImportMessage({ text: 'Legacy records could not be read. Existing browser data was left untouched.', tone: 'warning' });
    }
  };
  const confirmLegacyImport = () => {
    if (!pendingLegacy) return;
    setArchives(current => mergeLegacyArchives(current, pendingLegacy));
    setPendingLegacy(null);
    setImportMessage({ text: 'Legacy records were archived exactly as stored. They were not converted or deleted.', tone: 'success' });
  };
  const confirmImport = () => {
    if (!pendingBackup) return;
    const backup = pendingBackup;
    const incomingArchives = [...pendingBackup.legacyArchives, ...(pendingBackup.wallet?.legacyArchives ?? [])];
    setArchives(current => mergeLegacyArchives(current, incomingArchives));
    if (walletImportMode === 'replace' && backup.wallet) setWallet(backup.wallet);
    if (settingsImportMode === 'replace') onSettingsChange(backup.settings);
    if (settingsImportMode === 'merge') onSettingsChange({
      appearance: settings.appearance,
      showdown: {
        salaryCapCents: settings.showdown.salaryCapCents ?? backup.settings.showdown.salaryCapCents,
        players: [...settings.showdown.players, ...backup.settings.showdown.players.filter(incoming =>
          !settings.showdown.players.some(current => current.id === incoming.id))],
      },
    });
    setPendingBackup(null);
    setImportMessage({ tone: 'success', text: 'Backup import confirmed. Selected wallet and settings changes were applied; raw legacy archives were merged without conversion.' });
  };
  return <div className="page-stack">
    <header className="page-heading"><div><p className="eyebrow">LOCAL SIMULATION ONLY</p><h1>Paper wallet</h1>
      <p>Records are saved in this browser. No account, payment, or wager connection is used.</p></div>
      <div className="wallet-controls"><button type="button" className="button button--secondary" onClick={exportWallet}>Export backup</button>
        <label className="button button--secondary file-label">Review backup<input type="file" accept="application/json,.json" onChange={event => { void inspectBackup(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>
        <button type="button" className="button button--secondary" onClick={reviewBrowserLegacy}>Review legacy records from this browser</button></div>
    </header>
    <Notice tone="warning" title="Simulated balances are not cash">
      The app does not place bets or fetch platform payout terms. Any settlement you record is your own unverified paper note.
    </Notice>
    {importMessage.text && <Notice tone={importMessage.tone}>{importMessage.text}</Notice>}
    {pendingLegacy && <section className="surface import-review" aria-labelledby="legacy-review-title">
      <h2 id="legacy-review-title">Review legacy records</h2>
      <p>The raw JSON payloads will be preserved byte-for-byte in a new versioned archive key. The original storage keys will remain untouched.</p>
      <ul className="simple-list">{pendingLegacy.map((archive, index) => <li key={archive.sourceKey + index}>
        <span><strong>{archive.sourceKey}</strong><small>Stored data found · payload has {archive.rawJson.length.toLocaleString()} characters · format unknown</small></span>
      </li>)}</ul>
      <div className="wallet-controls"><button type="button" className="button button--primary" onClick={confirmLegacyImport}>Confirm archive of these records</button>
        <button type="button" className="button button--secondary" onClick={() => setPendingLegacy(null)}>Cancel</button></div>
    </section>}
    {pendingBackup && <section className="surface import-review" aria-labelledby="backup-review-title">
      <h2 id="backup-review-title">Confirm backup import</h2>
      <p>Exported {formatTime(pendingBackup.exportedAt)}. This file contains {pendingBackup.wallet ? `${pendingBackup.wallet.entries.length} wallet entries` : 'no wallet'}, {pendingBackup.legacyArchives.length + (pendingBackup.wallet?.legacyArchives?.length ?? 0)} preserved legacy archive{pendingBackup.legacyArchives.length + (pendingBackup.wallet?.legacyArchives?.length ?? 0) === 1 ? '' : 's'}, appearance set to {pendingBackup.settings.appearance}, and {pendingBackup.settings.showdown.players.length} manually entered Showdown row{pendingBackup.settings.showdown.players.length === 1 ? '' : 's'}.</p>
      <ul className="simple-list">{[...pendingBackup.legacyArchives, ...(pendingBackup.wallet?.legacyArchives ?? [])].map((archive, index) => <li key={archive.sourceKey + index}><span><strong>{archive.sourceKey}</strong><small>Raw payload preserved · format unknown</small></span></li>)}</ul>
      <p>Existing legacy records are never deleted. Select each change before confirming the import.</p>
      <div className="import-options">
        <label className="form-field"><span>Wallet</span><select className="field-control" value={walletImportMode} onChange={event => setWalletImportMode(event.target.value as 'keep' | 'replace')} disabled={!pendingBackup.wallet}>
          <option value="keep">Keep current local wallet</option><option value="replace">Replace with validated backup wallet</option>
        </select></label>
        <label className="form-field"><span>Appearance and Showdown draft</span><select className="field-control" value={settingsImportMode} onChange={event => setSettingsImportMode(event.target.value as 'keep' | 'merge' | 'replace')}>
          <option value="keep">Keep current settings</option><option value="merge">Merge unique Showdown rows, keep appearance</option><option value="replace">Replace appearance and Showdown draft</option>
        </select></label>
      </div>
      <p>Legacy archives from the file are always merged into the new archive store. Original legacy browser keys are not changed.</p>
      <div className="wallet-controls">
        <button type="button" className="button button--primary" onClick={confirmImport}>Confirm selected backup changes</button>
        <button type="button" className="button button--secondary" onClick={() => setPendingBackup(null)}>Cancel</button>
      </div>
    </section>}
    {archives.length > 0 && <section className="surface legacy-archive-panel">
      <h2>Preserved legacy records</h2>
      <p>{archives.length} raw local archive{archives.length === 1 ? '' : 's'} kept unchanged. Their format and accuracy may be unknown. Archives are included in exported backups.</p>
      <ul className="simple-list">{archives.map((archive, index) => <li key={archive.sourceKey + index}>
        <span><strong>{archive.sourceKey}</strong><small>Preserved {formatTime(archive.importedAt)} · raw payload retained</small></span>
      </li>)}</ul>
    </section>}
    {!wallet ? <section className="surface builder-panel">
      <h2>Start a local paper wallet</h2><p>Choose an opening balance for simulation. This is only a number stored on this device.</p>
      <label className="form-field short-field"><span>Opening balance in USD</span>
        <input className="field-control" type="number" min="0" step="0.01" inputMode="decimal" value={startBalance} onChange={event => setStartBalance(event.target.value)} placeholder="Enter any amount, including 0" /></label>
      <button type="button" className="button button--primary" disabled={!startBalance || !Number.isFinite(Number(startBalance)) || Number(startBalance) < 0} onClick={create}>Create local wallet</button>
    </section> : <>
      <section className="surface wallet-summary" aria-label="Paper wallet summary">
        <div><span>Opening balance</span><strong>{usd(wallet.openingBalanceCents)}</strong></div>
        <div><span>Pending stakes reserved</span><strong>{usd(reservedCents)}</strong></div>
        <div><span>Realized paper P/L</span><strong className={realizedCents < 0 ? 'danger-text' : ''}>{usd(realizedCents)}</strong></div>
        <div><span>Paper balance</span><strong>{usd(availableCents)}</strong></div>
      </section>

      <section className="surface builder-panel" aria-labelledby="wallet-history-title">
        <div className="section-heading"><div><h2 id="wallet-history-title">Entry history</h2><p>{wallet.entries.length} saved entry{wallet.entries.length === 1 ? '' : 'ies'}</p></div></div>
        {wallet.entries.length ? <div className="wallet-entry-list">{[...wallet.entries].reverse().map(entry => <article className="wallet-entry" key={entry.id}>
          <div className="wallet-entry-heading"><strong>{entry.legs.length} leg{entry.legs.length === 1 ? '' : 's'} · {usd(entry.stakeCents)}</strong>
            <span className={`event-state event-state--${entry.status}`}>{entry.status} paper record</span></div>
          <small>Recorded {formatTime(entry.createdAt)} · {entry.settlementRuleVersion}</small>
          <ul>{entry.legs.map((leg, index) => <li key={leg.selection.id}>
            {index + 1}. {leg.selection.playerName} · {leg.selection.market.replaceAll('_', ' ')} · {leg.selection.side} {leg.selection.line}
            {' · ' + (leg.selection.eventLabel ?? 'Event name unavailable') + ' · ' + (leg.selection.eventStartsAtUtc
              ? formatTime(leg.selection.eventStartsAtUtc) + (leg.selection.eventTimeZoneId ? ' · entered in ' + leg.selection.eventTimeZoneId : '')
              : 'Event date unavailable')}
            {' · ' + leg.selection.sourceLabel + ' · ' + leg.selection.origin.replaceAll('_', ' ') + ' · captured ' + formatTime(leg.selection.capturedAt) + ' · selection ' + leg.selection.status}
          </li>)}</ul>
          {entry.status === 'pending' && <fieldset className="settlement-box">
            <legend>Record an outcome you verified yourself</legend>
            <label className="form-field"><span>Paper outcome</span>
              <select className="field-control" value={settlementEdits[entry.id]?.status ?? 'pending'} onChange={event => setSettlementEdits(current => ({
                ...current, [entry.id]: { status: event.target.value as WalletEntryStatus, returned: current[entry.id]?.returned ?? '' }
              }))}>
                <option value="pending">Still pending</option><option value="won">Won</option><option value="lost">Lost</option><option value="push">Push</option><option value="void">Void</option>
              </select></label>
            <label className="form-field"><span>Amount returned in USD, if any</span>
              <input className="field-control" type="number" min="0" step="0.01" inputMode="decimal" value={settlementEdits[entry.id]?.returned ?? ''} onChange={event => setSettlementEdits(current => ({
                ...current, [entry.id]: { status: current[entry.id]?.status ?? 'pending', returned: event.target.value }
              }))} placeholder="Enter manually; no payout is assumed" /></label>
            <button type="button" className="button button--secondary" disabled={!settlementEdits[entry.id] || settlementEdits[entry.id].status === 'pending'}
              onClick={() => setSettlement(entry)}>Save unverified paper result</button>
          </fieldset>}
        </article>)}</div> : <div className="empty-state"><strong>No entries recorded</strong><p>Manual selections can be saved from the prop builder.</p></div>}
      </section>
    </>}
  </div>;
}
