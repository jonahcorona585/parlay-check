import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PaperWallet } from '../../src/features/PaperWallet';
import type { PaperWallet as PaperWalletData } from '../../src/domain/contracts';
import { DEFAULT_APP_SETTINGS, ARCHIVE_STORAGE_KEY, saveLegacyArchives } from '../../src/persistence/appSettings';

describe('paper-wallet local backup flows', () => {
  it('reads legacy keys only after the user requests review and preserves raw payload', async () => {
    const raw = '{ "draws" : [1, 2], "custom": "keep spacing" }';
    localStorage.setItem('parlayiq.quickdraw-predictions.v1', raw);
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    render(<PaperWallet initialWallet={null} initialArchives={[]} settings={DEFAULT_APP_SETTINGS}
      onSettingsChange={vi.fn()} onWalletChange={vi.fn()} onArchivesChange={archives => saveLegacyArchives(localStorage, archives)} />);
    expect(getItem).not.toHaveBeenCalledWith('parlayiq.quickdraw-predictions.v1');
    fireEvent.click(screen.getByRole('button', { name: 'Review legacy records from this browser' }));
    expect(screen.getByText('parlayiq.quickdraw-predictions.v1')).toBeInTheDocument();
    expect(getItem).toHaveBeenCalledWith('parlayiq.quickdraw-predictions.v1');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm archive of these records' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(ARCHIVE_STORAGE_KEY) ?? '[]')[0].rawJson).toBe(raw));
    expect(localStorage.getItem('parlayiq.quickdraw-predictions.v1')).toBe(raw);
    expect(screen.getByRole('status')).toHaveTextContent('archived exactly as stored');
    getItem.mockRestore();
  });

  it('requires an explicit confirmation choice before applying a validated backup', async () => {
    const onSettingsChange = vi.fn();
    const serialized = JSON.stringify({
      format: 'parlayiq-backup', schemaVersion: 1, exportedAt: new Date().toISOString(),
      wallet: null, legacyArchives: [], settings: {
        appearance: 'light', showdown: { salaryCapCents: null, players: [] },
      },
    });
    const file = new File([serialized], 'backup.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => serialized });
    render(<PaperWallet initialWallet={null} initialArchives={[]} settings={DEFAULT_APP_SETTINGS}
      onSettingsChange={onSettingsChange} onWalletChange={vi.fn()} onArchivesChange={archives => saveLegacyArchives(localStorage, archives)} />);
    fireEvent.change(screen.getByLabelText('Review backup'), { target: { files: [file] } });
    expect(await screen.findByRole('heading', { name: 'Confirm backup import' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Appearance and Showdown draft' }), { target: { value: 'replace' } });
    expect(onSettingsChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm selected backup changes' }));
    expect(onSettingsChange).toHaveBeenCalledWith({ appearance: 'light', showdown: { salaryCapCents: null, players: [] } });
  });
  it('shows the saved selection market, source, event, captured time and outcome state', () => {
    const selection = {
      id: 'leg-1', eventId: 'manual-event-1', eventLabel: 'Away Club at Home Club',
      eventStartsAtUtc: '2030-01-02T19:30:00.000Z', playerId: 'athlete-1', playerName: 'Test Athlete',
      sport: 'NBA' as const, market: 'points', period: 'game' as const, side: 'under' as const, line: 18.5,
      origin: 'user_entered' as const, capturedAt: '2030-01-01T19:00:00.000Z', status: 'open' as const,
      sourceLabel: 'Entered by user',
    };
    const wallet: PaperWalletData = {
      schemaVersion: 2, currency: 'USD', openingBalanceCents: 5000, updatedAt: '2030-01-01T19:00:00.000Z',
      entries: [{ id: 'paper-1', createdAt: '2030-01-01T19:00:00.000Z', stakeCents: 500,
        status: 'pending', settlementRuleVersion: 'manual-paper-v1',
        legs: [{ selection, outcome: 'pending' }] }],
    };
    render(<PaperWallet initialWallet={wallet} initialArchives={[]} settings={DEFAULT_APP_SETTINGS}
      onSettingsChange={vi.fn()} onWalletChange={vi.fn()} onArchivesChange={archives => saveLegacyArchives(localStorage, archives)} />);
    expect(screen.getByText(/Away Club at Home Club/)).toBeInTheDocument();
    expect(screen.getByText(/points/)).toBeInTheDocument();
    expect(screen.getByText(/Entered by user/)).toBeInTheDocument();
    expect(screen.getByText(/under 18.5/)).toBeInTheDocument();
    expect(screen.getByText(/selection open/)).toBeInTheDocument();
    expect(screen.getByText(/Pending stakes reserved/)).toBeInTheDocument();
  });

});
