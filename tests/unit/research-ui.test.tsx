import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import type { AppData, EventView } from '../../src/app/view-model';
import type { Athlete, Forecast, Selection, SourceStamp } from '../../src/domain/contracts';
import { Overview } from '../../src/features/Overview';
import { SportResearch } from '../../src/features/SportResearch';
import { PropBuilder } from '../../src/features/PropBuilder';

const stamp: SourceStamp = {
  provider: 'Documented test provider', dataset: 'official-test-rows', sourceUrl: 'https://example.com/source',
  license: 'Test license', checkedAt: '2026-12-30T10:00:00.000Z', freshness: 'fresh',
};
const event: EventView = {
  id: 'evt-1', sport: 'NBA', homeTeamId: 'home-1', awayTeamId: 'away-1',
  homeTeamName: 'Home Team', awayTeamName: 'Away Team', startsAtUtc: '2027-01-01T00:00:00.000Z',
  status: 'scheduled', source: stamp,
};
const athlete: Athlete = {
  id: 'player-1', displayName: 'Sample Player', teamId: 'home-1', position: 'Guard',
  participation: 'questionable', participationAsOf: stamp.checkedAt, source: stamp,
};
const selection: Selection = {
  id: 'sel-1', eventId: 'evt-1', playerId: 'player-1', playerName: 'Sample Player',
  sport: 'NBA', market: 'points', period: 'game', side: 'over', line: 20.5,
  origin: 'verified_quote', provider: 'Book A', providerUpdatedAt: stamp.checkedAt,
  capturedAt: stamp.checkedAt, status: 'open', sourceLabel: 'Book A',
};
const forecast: Forecast = {
  id: 'forecast-1', selectionId: 'sel-1', probabilityOver: 0.54, probabilityUnder: 0.46,
  createdAt: stamp.checkedAt, frozenAt: stamp.checkedAt, modelVersion: 'test-model',
  sourceSnapshotHash: 'abc123', sampleSize: 16,
  uncertainty: { lower: 0.35, upper: 0.7, method: 'test interval' },
  assumptions: [], exclusions: [], status: 'pending',
};
const ready = <T,>(data: T) => ({ status: 'ready' as const, data, source: stamp });
const unavailable = (reason: string) => ({ status: 'unavailable' as const, reason, checkedAt: stamp.checkedAt });
function appData(): AppData {
  const sport = {
    events: ready([event]), athletes: ready([athlete]), selections: ready([selection]),
    forecasts: ready([forecast]), evaluations: unavailable('No settled evaluation data.'),
  };
  const empty = {
    events: unavailable('No connected event source.'), athletes: unavailable('No connected roster source.'),
    selections: unavailable('No lines.'), forecasts: unavailable('Forecasts are withheld.'),
    evaluations: unavailable('No prospective evaluation records.'),
  };
  return {
    checkedAt: stamp.checkedAt, sports: { NBA: sport, NFL: empty },
    quickDraw: unavailable('No verified result source.'),
  };
}

describe('research UI truth states', () => {
  it('keeps missing data explicit on the overview', () => {
    const data = appData();
    data.sports.NBA.events = unavailable('Schedule source is not configured.');
    render(<Overview data={data} onNavigate={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByText('Schedule source is not configured.')).toBeInTheDocument();
    expect(screen.queryByText(/accuracy: 0/i)).not.toBeInTheDocument();
  });

  it('falls back to source team IDs when event display names are missing', () => {
    const data = appData().sports.NBA;
    data.events = ready([{ ...event, homeTeamName: undefined, awayTeamName: undefined }]);
    render(<SportResearch sport="NBA" data={data} onNavigate={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByText('away-1 at home-1')).toBeInTheDocument();
    expect(screen.queryByText('Team names unavailable')).not.toBeInTheDocument();
  });

  it('shows a percentage only for the exact sourced selection forecast', () => {
    render(<SportResearch sport="NBA" data={appData().sports.NBA} onNavigate={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByText('54.0% model estimate')).toBeInTheDocument();
    expect(screen.getByText(/verified quote/)).toBeInTheDocument();
    expect(screen.getByText(/Book A/)).toBeInTheDocument();
  });

  it('adds manual lines without attaching a model probability and saves only paper entries', () => {
    const onSavePaperEntry = vi.fn();
    render(<PropBuilder data={appData().sports} walletReady walletAvailableCents={10000} onNavigate={vi.fn()} onSavePaperEntry={onSavePaperEntry} onRetry={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Line'), { target: { value: '19.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add manual line' }));
    const entry = screen.getByRole('region', { name: 'Paper entry' });
    expect(within(entry).getByText(/user entered/i)).toBeInTheDocument();
    expect(within(entry).getByText('Estimate unavailable')).toBeInTheDocument();
    expect(onSavePaperEntry).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Paper stake in USD'), { target: { value: '5' } });
    fireEvent.click(within(entry).getByRole('button', { name: 'Save paper entry' }));
    expect(onSavePaperEntry).toHaveBeenCalledTimes(1);
    expect(onSavePaperEntry.mock.calls[0][1]).toBe(500);
  });

  it('does not offer paper save without a wallet', () => {
    render(<PropBuilder data={appData().sports} walletReady={false} walletAvailableCents={0} onNavigate={vi.fn()} onSavePaperEntry={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Save paper entry' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Open Paper wallet' })).toBeInTheDocument();
  });
  it('allows explicit manual event and player details without a source-backed forecast', () => {
    const emptySports = appData().sports;
    emptySports.NBA.events = ready([]);
    emptySports.NBA.athletes = ready([]);
    render(<PropBuilder data={emptySports} walletReady walletAvailableCents={1000} onNavigate={vi.fn()} onSavePaperEntry={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Away team name'), { target: { value: 'Away Club' } });
    fireEvent.change(screen.getByLabelText('Home team name'), { target: { value: 'Home Club' } });
    fireEvent.change(screen.getByLabelText('Event date and local start time'), { target: { value: '2030-01-02T19:30' } });
    fireEvent.change(screen.getByLabelText('Player name'), { target: { value: 'Test Athlete' } });
    fireEvent.change(screen.getByLabelText('Player team'), { target: { value: 'Away Club' } });
    fireEvent.change(screen.getByLabelText('Line'), { target: { value: '7.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add manual line' }));
    const entry = screen.getByRole('region', { name: 'Paper entry' });
    expect(within(entry).getByText(/Away Club at Home Club/)).toBeInTheDocument();
    expect(within(entry).getByText(/2030/)).toBeInTheDocument();
    expect(within(entry).getByText(/Estimate unavailable/)).toBeInTheDocument();
  });

  it('blocks a simulated stake above the available balance', () => {
    const emptySports = appData().sports;
    emptySports.NBA.events = ready([]);
    emptySports.NBA.athletes = ready([]);
    render(<PropBuilder data={emptySports} walletReady walletAvailableCents={1000} onNavigate={vi.fn()} onSavePaperEntry={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Away team name'), { target: { value: 'Away Club' } });
    fireEvent.change(screen.getByLabelText('Home team name'), { target: { value: 'Home Club' } });
    fireEvent.change(screen.getByLabelText('Event date and local start time'), { target: { value: '2030-01-02T19:30' } });
    fireEvent.change(screen.getByLabelText('Player name'), { target: { value: 'Test Athlete' } });
    fireEvent.change(screen.getByLabelText('Player team'), { target: { value: 'Away Club' } });
    fireEvent.change(screen.getByLabelText('Line'), { target: { value: '7.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add manual line' }));
    fireEvent.change(screen.getByLabelText('Paper stake in USD'), { target: { value: '10.01' } });
    expect(screen.getByRole('button', { name: 'Save paper entry' })).toBeDisabled();
    expect(screen.getByText('This simulated stake exceeds the available paper balance.')).toHaveAttribute('role', 'alert');
  });

  it('caps a manual paper ticket at ten legs and can save all ten together', () => {
    const emptySports = appData().sports;
    emptySports.NBA.events = ready([]);
    emptySports.NBA.athletes = ready([]);
    const onSavePaperEntry = vi.fn();
    render(<PropBuilder data={emptySports} walletReady walletAvailableCents={5000} onNavigate={vi.fn()} onSavePaperEntry={onSavePaperEntry} onRetry={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Away team name'), { target: { value: 'Away Club' } });
    fireEvent.change(screen.getByLabelText('Home team name'), { target: { value: 'Home Club' } });
    fireEvent.change(screen.getByLabelText('Event date and local start time'), { target: { value: '2030-01-02T19:30' } });
    fireEvent.change(screen.getByLabelText('Player team'), { target: { value: 'Away Club' } });
    for (let index = 1; index <= 10; index += 1) {
      fireEvent.change(screen.getByLabelText('Player name'), { target: { value: `Manual player ${index}` } });
      fireEvent.change(screen.getByLabelText('Line'), { target: { value: String(index + 0.5) } });
      fireEvent.click(screen.getByRole('button', { name: 'Add manual line' }));
    }
    expect(screen.getByText('10 of 10 manual legs · joint probability and payout not calculated')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add manual line' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Paper stake in USD'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save paper entry' }));
    expect(onSavePaperEntry).toHaveBeenCalledTimes(1);
    expect(onSavePaperEntry.mock.calls[0][0]).toHaveLength(10);
    expect(onSavePaperEntry.mock.calls[0][1]).toBe(1000);
  });

});
