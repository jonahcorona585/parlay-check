import { useMemo, useState } from 'react';
import type { BuilderLeg, Selection, Side, Sport, StatMarket } from '../domain/contracts';
import type { AppData, EventView } from '../app/view-model';
import { AvailabilityPanel, formatTime, Notice } from '../components/AvailabilityPanel';
import { ProbabilityLabel } from '../components/StatPill';
import { wallTimeToUtc } from '../domain/time';

const markets: Record<Sport, Array<{ value: StatMarket; label: string }>> = {
  NBA: [
    { value: 'points', label: 'Points' }, { value: 'rebounds', label: 'Rebounds' },
    { value: 'assists', label: 'Assists' }, { value: 'blocks', label: 'Blocks' },
    { value: 'steals', label: 'Steals' }, { value: 'three_pointers_made', label: 'Three-pointers made' },
    { value: 'combined_pra', label: 'Points + rebounds + assists' },
  ],
  NFL: [
    { value: 'passing_yards', label: 'Passing yards' }, { value: 'rushing_yards', label: 'Rushing yards' },
    { value: 'receiving_yards', label: 'Receiving yards' }, { value: 'receptions', label: 'Receptions' },
    { value: 'touchdowns', label: 'Touchdowns' }, { value: 'interceptions', label: 'Interceptions' },
    { value: 'rush_attempts', label: 'Rush attempts' },
  ],
};

const timeZones = [
  { value: 'America/New_York', label: 'Eastern Time · New York' },
  { value: 'America/Chicago', label: 'Central Time · Chicago' },
  { value: 'America/Denver', label: 'Mountain Time · Denver' },
  { value: 'America/Los_Angeles', label: 'Pacific Time · Los Angeles' },
  { value: 'America/Phoenix', label: 'Arizona Time · Phoenix' },
  { value: 'UTC', label: 'UTC' },
];
const MAX_PAPER_LEGS = 10;

function matchup(event: EventView): string {
  return event.awayTeamName && event.homeTeamName
    ? `${event.awayTeamName} at ${event.homeTeamName}`
    : `Event ${event.id}`;
}

function slug(value: string): string { return value.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unknown'; }

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `line-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function PropBuilder({ data, walletReady, walletAvailableCents, onNavigate, onSavePaperEntry, onRetry }: {
  data: AppData['sports'];
  walletReady: boolean;
  walletAvailableCents: number;
  onNavigate: (page: string) => void;
  onSavePaperEntry: (legs: BuilderLeg[], stakeCents: number) => void;
  onRetry: () => void;
}) {
  const [sport, setSport] = useState<Sport>('NBA');
  const [eventId, setEventId] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [market, setMarket] = useState<StatMarket>('points');
  const [side, setSide] = useState<Side>('over');
  const [line, setLine] = useState('');
  const [stake, setStake] = useState('');
  const [legs, setLegs] = useState<BuilderLeg[]>([]);
  const source = data[sport];
  const events = source.events.status === 'ready' ? source.events.data : [];
  const activeEvent = events.find(event => event.id === eventId) ?? events[0];
  const athletes = source.athletes.status === 'ready' && activeEvent
    ? source.athletes.data.filter(athlete =>
      athlete.teamId === activeEvent.homeTeamId || athlete.teamId === activeEvent.awayTeamId)
    : [];
  const selectedPlayer = athletes.find(athlete => athlete.id === playerId) ?? athletes[0];
  const selectionMarket = useMemo(() => markets[sport], [sport]);
  const [success, setSuccess] = useState('');
  const [manualMode, setManualMode] = useState(false);
  const [awayTeam, setAwayTeam] = useState('');
  const [homeTeam, setHomeTeam] = useState('');
  const [eventStart, setEventStart] = useState('');
  const [eventTimeZoneId, setEventTimeZoneId] = useState('America/New_York');
  const [manualPlayer, setManualPlayer] = useState('');
  const [manualPlayerTeam, setManualPlayerTeam] = useState('');
  const sourceReady = events.length > 0 && athletes.length > 0;
  const useManual = manualMode || !sourceReady;
  const [manualDate, manualTime] = eventStart.split('T');
  const manualStartUtc = manualDate && manualTime ? wallTimeToUtc(manualDate, manualTime, eventTimeZoneId) ?? '' : '';
  const manualEventLabel = awayTeam.trim() && homeTeam.trim() ? awayTeam.trim() + ' at ' + homeTeam.trim() : '';
  const addLeg = () => {
    if (legs.length >= MAX_PAPER_LEGS) return;
    const value = Number(line);
    const validSource = activeEvent && selectedPlayer;
    const validManual = manualEventLabel && manualStartUtc && manualPlayer.trim();
    if ((!useManual && !validSource) || (useManual && !validManual) || !Number.isFinite(value) || value < 0) return;
    const selectedEventId = useManual
      ? 'manual-event:' + slug(awayTeam) + ':' + slug(homeTeam) + ':' + Date.parse(manualStartUtc)
      : activeEvent!.id;
    const selectedPlayerId = useManual ? 'manual-player:' + slug(manualPlayerTeam || awayTeam) + ':' + slug(manualPlayer) : selectedPlayer!.id;
    const selectedPlayerName = useManual ? manualPlayer.trim() : selectedPlayer!.displayName;
    const selection: Selection = {
      id: makeId(),
      eventId: selectedEventId,
      eventLabel: useManual ? manualEventLabel : matchup(activeEvent!),
      eventStartsAtUtc: useManual ? manualStartUtc : activeEvent!.startsAtUtc,
      ...(useManual ? { eventTimeZoneId } : {}),
      playerId: selectedPlayerId,
      playerName: selectedPlayerName,
      sport,
      market,
      period: 'game',
      side,
      line: value,
      origin: 'user_entered',
      capturedAt: new Date().toISOString(),
      status: 'open',
      sourceLabel: 'Entered by user',
    };
    setLegs(current => current.length < MAX_PAPER_LEGS ? [...current, { selection }] : current);
    setLine('');
    if (useManual) setManualPlayer('');
    setSuccess('Manual line added. No model probability has been attached.');
  };
  const parsedStake = Math.round(Number(stake) * 100);
  const canSave = walletReady && legs.length > 0 && Number.isSafeInteger(parsedStake) && parsedStake > 0 && parsedStake <= walletAvailableCents;
  const save = () => {
    if (!canSave) return;
    onSavePaperEntry(legs, parsedStake);
    setSuccess('Saved to the local paper wallet. This did not place a wager.');
    setLegs([]);
    setStake('');
  };

  return <div className="page-stack">
    <header className="page-heading"><div><p className="eyebrow">MANUAL LINE WORKSPACE</p><h1>Prop builder</h1>
      <p>Enter exact lines yourself. Predictions remain withheld unless a matching, documented forecast exists.</p></div></header>
    <Notice tone="warning" title="No live platform quote is connected">
      Lines entered below are labelled <strong>manual</strong>. This app does not retrieve PrizePicks or sportsbook offers and does not place wagers.
    </Notice>
    {success && <Notice tone="success">{success}</Notice>}
    <section className="surface builder-panel" aria-labelledby="manual-entry-title">
      <div className="section-heading"><div><h2 id="manual-entry-title">Add a manual player line</h2>
        <p>Choose a source-listed event and player, then enter the exact market line you have.</p></div></div>
      <div className="sport-switch" role="group" aria-label="Sport">
        {(['NBA', 'NFL'] as Sport[]).map(item => <button type="button" key={item} aria-pressed={sport === item}
          className={sport === item ? 'is-active' : ''} onClick={() => { setSport(item); setEventId(''); setPlayerId(''); setMarket(markets[item][0].value); }}>{item}</button>)}
      </div>
      <AvailabilityPanel label={sport + ' event source'} value={source.events} retry={onRetry}/>
      <AvailabilityPanel label={sport + ' athlete source'} value={source.athletes} retry={onRetry}/>
      {source.events.status === 'ready' && events.length === 0 && <div className="empty-state"><strong>No events returned</strong><p>The connected schedule source did not return an event to build from.</p></div>}
      {source.athletes.status === 'ready' && athletes.length === 0 && events.length > 0 && <div className="empty-state"><strong>No matched players returned</strong><p>Player identities are not matched to this source event yet.</p></div>}
      {sourceReady && <div className="entry-mode" role="group" aria-label="Event and player source">
        <button type="button" aria-pressed={!useManual} className={!useManual ? 'is-active' : ''} onClick={() => setManualMode(false)}>Choose source-listed event</button>
        <button type="button" aria-pressed={useManual} className={useManual ? 'is-active' : ''} onClick={() => setManualMode(true)}>Enter event and player manually</button>
      </div>}
      {useManual && <Notice tone="info" title="Manual event and player details">
        Team, player, and start time below are your own labels. They are not checked against an official event or roster.
      </Notice>}
      <div className="form-grid">
        {useManual ? <>
          <label className="form-field"><span>Away team name</span><input className="field-control" value={awayTeam} onChange={event => setAwayTeam(event.target.value)} /></label>
          <label className="form-field"><span>Home team name</span><input className="field-control" value={homeTeam} onChange={event => setHomeTeam(event.target.value)} /></label>
          <label className="form-field"><span>Event date and local start time</span><input className="field-control" type="datetime-local" value={eventStart} onChange={event => setEventStart(event.target.value)} /></label>
          <label className="form-field"><span>Event time zone</span><select className="field-control" value={eventTimeZoneId} onChange={event => setEventTimeZoneId(event.target.value)}>
            {timeZones.map(zone => <option key={zone.value} value={zone.value}>{zone.label}</option>)}
          </select></label>
          <label className="form-field"><span>Player name</span><input className="field-control" value={manualPlayer} onChange={event => setManualPlayer(event.target.value)} /></label>
          <label className="form-field"><span>Player team</span><input className="field-control" value={manualPlayerTeam} onChange={event => setManualPlayerTeam(event.target.value)} /></label>
        </> : <>
          <label className="form-field"><span>Event</span><select className="field-control" value={activeEvent?.id ?? ''} onChange={event => { setEventId(event.target.value); setPlayerId(''); }}>
            {events.map(item => <option key={item.id} value={item.id}>{matchup(item)} · {formatTime(item.startsAtUtc)}</option>)}
          </select></label>
          <label className="form-field"><span>Player</span><select className="field-control" value={selectedPlayer?.id ?? ''} onChange={event => setPlayerId(event.target.value)}>
            {athletes.map(player => <option key={player.id} value={player.id}>{player.displayName} · {player.participation}</option>)}
          </select></label>
        </>}
        <label className="form-field"><span>Market</span><select className="field-control" value={market} onChange={event => setMarket(event.target.value as StatMarket)}>
          {selectionMarket.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select></label>
        <label className="form-field"><span>Side</span><select className="field-control" value={side} onChange={event => setSide(event.target.value as Side)}>
          <option value="over">Over</option><option value="under">Under</option>
        </select></label>
        <label className="form-field"><span>Line</span><input className="field-control" inputMode="decimal" type="number" min="0" step="any" value={line} onChange={event => setLine(event.target.value)} placeholder="Enter exact line" /></label>
      </div>
      {eventStart && !manualStartUtc && <p className="fine-print warning-text" role="alert">That local date and time is invalid or ambiguous in the selected time zone. Choose another time. Daylight-saving gaps and repeated clock times are not accepted.</p>}
      <div className="form-actions"><button className="button button--primary" type="button" onClick={addLeg}
        disabled={legs.length >= MAX_PAPER_LEGS || !line || !Number.isFinite(Number(line)) || Number(line) < 0 ||
          (useManual && (!manualEventLabel || !manualStartUtc || !manualPlayer.trim())) ||
          (!useManual && (!activeEvent || !selectedPlayer))}>Add manual line</button></div>
    </section>

    <section className="surface builder-panel" aria-labelledby="entry-title">
      <div className="section-heading"><div><h2 id="entry-title">Paper entry</h2>
        <p>{legs.length} of {MAX_PAPER_LEGS} manual legs · joint probability and payout not calculated</p></div>
        {legs.length > 0 && <button type="button" className="button button--secondary" onClick={() => setLegs([])}>Clear entry</button>}
      </div>
      {legs.length ? <ol className="selection-list builder-leg-list">{legs.map(({ selection }, index) => <li key={selection.id}>
        <div><strong>{index + 1}. {selection.playerName} · {selection.side} {selection.line} {selection.market.replaceAll('_', ' ')}</strong>
          <small>{selection.sport} · {selection.eventLabel ?? (events.find(item => item.id === selection.eventId) ? matchup(events.find(item => item.id === selection.eventId)!) : 'Event ' + selection.eventId)}</small>
          <small>{selection.sourceLabel} · {selection.origin.replaceAll('_', ' ')} · captured {formatTime(selection.capturedAt)} · {selection.status}</small>
          <small>Event time {selection.eventStartsAtUtc ? (selection.eventTimeZoneId
            ? new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: selection.eventTimeZoneId, timeZoneName: 'short' }).format(new Date(selection.eventStartsAtUtc))
            : formatTime(selection.eventStartsAtUtc)) : 'not supplied'}</small></div>
        <ProbabilityLabel withheld />
        <button type="button" className="remove-button" aria-label={`Remove ${selection.playerName} selection`} onClick={() => setLegs(current => current.filter(leg => leg.selection.id !== selection.id))}>Remove</button>
      </li>)}</ol> : <div className="empty-state"><strong>No lines added yet</strong><p>Add up to {MAX_PAPER_LEGS} manual legs after entering the event, player, and exact line.</p></div>}
      {legs.length >= MAX_PAPER_LEGS && <p className="fine-print" role="status">This paper ticket has the maximum of {MAX_PAPER_LEGS} legs. Remove a leg to add another.</p>}
      <div className="save-entry">
        <label className="form-field" htmlFor="paper-stake"><span>Paper stake in USD</span>
          <input className="field-control" id="paper-stake" type="number" inputMode="decimal" min="0.01" step="0.01" value={stake} onChange={event => setStake(event.target.value)} placeholder="Enter a simulated stake" /></label>
        <button type="button" className="button button--primary" onClick={save} disabled={!canSave}>Save paper entry</button>
      </div>
      {!walletReady && <p className="fine-print">Create your local paper wallet before saving. <button type="button" className="link-button" onClick={() => onNavigate('wallet')}>Open Paper wallet</button></p>}
      {walletReady && parsedStake > walletAvailableCents && <p className="fine-print warning-text" role="alert">This simulated stake exceeds the available paper balance.</p>}
      <p className="fine-print">Your unsaved builder draft is held only in this page session and clears after navigation or refresh. A multi-leg hit probability is withheld because no verified dependence model is connected. A paper entry does not imply an expected return.</p>
    </section>
  </div>;
}
