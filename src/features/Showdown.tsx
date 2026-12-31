import { useMemo, useState } from 'react';
import type { AppUserSettings, ShowdownPlayerRecord } from '../domain/contracts';
import { Notice } from '../components/AvailabilityPanel';

export function Showdown({ settings, onChange }: {
  settings: AppUserSettings['showdown'];
  onChange: (value: AppUserSettings['showdown']) => void;
}) {
  const [name, setName] = useState('');
  const [slot, setSlot] = useState('');
  const [salary, setSalary] = useState('');
  const [message, setMessage] = useState('');
  const capCents = settings.salaryCapCents ?? 0;
  const players = settings.players;
  const usedCents = useMemo(() => players.reduce((sum, player) => sum + player.salaryCents, 0), [players]);
  const remainingCents = capCents - usedCents;
  const addPlayer = () => {
    const cents = Math.round(Number(salary) * 100);
    if (!name.trim() || !slot.trim() || !Number.isSafeInteger(cents) || cents < 0) return;
    const row: ShowdownPlayerRecord = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `showdown-${Date.now()}`,
      name: name.trim(), slot: slot.trim(), salaryCents: cents,
    };
    onChange({ ...settings, players: [...players, row] });
    setName(''); setSlot(''); setSalary('');
    setMessage('Added user-supplied lineup data and saved the draft locally.');
  };
  const dollars = (cents: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(cents / 100);
  return <div className="page-stack">
    <header className="page-heading"><div><p className="eyebrow">USER-SUPPLIED CONTEST DETAILS</p><h1>Showdown lineup</h1>
      <p>Enter salary and slot information from your own contest sheet.</p></div></header>
    <Notice tone="warning" title="No verified DraftKings feed is connected">
      Contest slots, salary cap, scoring, and payout rules are not fetched. This workspace does not estimate points or suggest a contest entry.
    </Notice>
    {message && <Notice tone="success">{message}</Notice>}
    <section className="surface builder-panel" aria-labelledby="contest-details-title">
      <div className="section-heading"><div><h2 id="contest-details-title">Contest details you provide</h2>
        <p>All numbers in this workspace come from your own input.</p></div></div>
      <label className="form-field short-field"><span>Salary cap (USD)</span>
        <input className="field-control" type="number" inputMode="decimal" min="0" step="0.01" value={settings.salaryCapCents === null ? '' : String(settings.salaryCapCents / 100)} onChange={event => { const amount = Math.round(Number(event.target.value) * 100); onChange({ ...settings, salaryCapCents: event.target.value && Number.isSafeInteger(amount) && amount >= 0 ? amount : null }); }} placeholder="Enter cap from your contest sheet" /></label>
      <div className="form-grid">
        <label className="form-field"><span>Player name</span><input className="field-control" value={name} onChange={event => setName(event.target.value)} placeholder="Enter name from supplied sheet" /></label>
        <label className="form-field"><span>Slot label</span><input className="field-control" value={slot} onChange={event => setSlot(event.target.value)} placeholder="Enter slot label" /></label>
        <label className="form-field"><span>Salary (USD)</span><input className="field-control" type="number" inputMode="decimal" min="0" step="0.01" value={salary} onChange={event => setSalary(event.target.value)} placeholder="Enter listed salary" /></label>
      </div>
      <button type="button" className="button button--primary" onClick={addPlayer}
        disabled={!name.trim() || !slot.trim() || !salary || !Number.isSafeInteger(Math.round(Number(salary) * 100)) || Number(salary) < 0}>Add supplied player</button>
    </section>
    <section className="surface builder-panel" aria-labelledby="lineup-review-title">
      <div className="section-heading"><div><h2 id="lineup-review-title">Lineup review</h2><p>{players.length} user-supplied row{players.length === 1 ? '' : 's'}</p></div>
        {players.length > 0 && <button type="button" className="button button--secondary" onClick={() => onChange({ ...settings, players: [] })}>Clear rows</button>}</div>
      {settings.salaryCapCents !== null ? <div className="metric-strip">
        <div><span>Your entered cap</span><strong>{dollars(capCents)}</strong></div>
        <div><span>Entered salaries</span><strong>{dollars(usedCents)}</strong></div>
        <div><span>Difference</span><strong className={remainingCents < 0 ? 'danger-text' : ''}>{dollars(remainingCents)}</strong></div>
      </div> : <p className="empty-inline">Enter a contest cap to check the sum of supplied salaries.</p>}
      {players.length > 0 ? <ul className="simple-list">{players.map(player => <li key={player.id}>
        <span><strong>{player.name}</strong><small>{player.slot} · supplied salary</small></span><b>{dollars(player.salaryCents)}</b>
        <button className="remove-button" type="button" aria-label={`Remove ${player.name}`} onClick={() => onChange({ ...settings, players: players.filter(row => row.id !== player.id) })}>Remove</button>
      </li>)}</ul> : <div className="empty-state"><strong>No lineup rows</strong><p>Nothing is prefilled. Add rows from a contest sheet you are authorized to use.</p></div>}
    </section>
  </div>;
}
