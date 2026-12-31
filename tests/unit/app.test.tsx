import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { emptyAppData } from '../../src/app/view-model';
import { APP_SETTINGS_KEY } from '../../src/persistence/appSettings';

const loader = vi.hoisted(() => vi.fn());
vi.mock('../../src/services/research', () => ({ loadResearchSnapshot: loader }));

beforeEach(() => {
  localStorage.clear();
  loader.mockReset();
});

describe('app shell', () => {
  it('shows an explicit loading state before the source snapshot returns', async () => {
    let resolve!: (value: unknown) => void;
    loader.mockImplementation(() => new Promise(done => { resolve = done; }));
    render(<App />);
    expect(screen.getByRole('status', { name: 'Checking research sources' })).toBeInTheDocument();
    resolve({ appData: emptyAppData('No authorized provider data is connected.'), nflResearch: { status: 'unavailable', reason: 'No history.', checkedAt: new Date().toISOString() } });
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });

  it('persists accessible appearance selection without changing data', async () => {
    loader.mockResolvedValue({
      appData: emptyAppData('No authorized provider data is connected.'),
      nflResearch: { status: 'unavailable', reason: 'No history.', checkedAt: new Date().toISOString() },
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Overview' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Appearance' }), { target: { value: 'high-contrast' } });
    expect(document.querySelector('.app-shell')).toHaveClass('appearance-high-contrast');
    expect(JSON.parse(localStorage.getItem(APP_SETTINGS_KEY) ?? '{}').appearance).toBe('high-contrast');
  });
});
