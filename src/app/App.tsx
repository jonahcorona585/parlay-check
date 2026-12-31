import { useCallback, useEffect, useState } from 'react';
import type { AppUserSettings, Availability, BuilderLeg, LegacyDataArchive, NflResearchData, PaperWallet, Sport } from '../domain/contracts';
import { emptyAppData } from './view-model';
import { readAppUserSettings, readSavedLegacyArchives, saveAppUserSettings, saveLegacyArchives } from '../persistence/appSettings';
import type { AppData, AppPage } from './view-model';
import { Overview } from '../features/Overview';
import { SportResearch } from '../features/SportResearch';
import { PropBuilder } from '../features/PropBuilder';
import { Showdown } from '../features/Showdown';
import { QuickDraw } from '../features/QuickDraw';
import { Evaluation } from '../features/Evaluation';
import { PaperWallet as PaperWalletView, readLocalPaperWallet } from '../features/PaperWallet';
import { loadResearchSnapshot, type QuickDrawResult } from '../services/research';

const pages: Array<{ id: AppPage; label: string }> = [
  { id: 'overview', label: 'Overview' }, { id: 'nba', label: 'NBA' }, { id: 'nfl', label: 'NFL' },
  { id: 'builder', label: 'Prop builder' }, { id: 'showdown', label: 'Showdown' },
  { id: 'quickdraw', label: 'Quick Draw' }, { id: 'wallet', label: 'Paper wallet' },
  { id: 'evaluation', label: 'Evaluation' },
];

function pageFromHash(hash: string): AppPage {
  const value = hash.replace(/^#\/?/, '').split('?')[0];
  return pages.some(page => page.id === value) ? value as AppPage : 'overview';
}

export function App() {
  const [page, setPage] = useState<AppPage>(() => pageFromHash(window.location.hash));
  const [data, setData] = useState<AppData>(() => emptyAppData('Loading documented sources…'));
  const [loading, setLoading] = useState(true);
  const [hasSnapshot, setHasSnapshot] = useState(false);
  const [loadMessage, setLoadMessage] = useState('');
  const [quickDrawHistory, setQuickDrawHistory] = useState<Availability<QuickDrawResult[]>>({ status: 'unavailable', reason: 'No verified draw history is connected.', checkedAt: new Date().toISOString() });
  const [nflResearch, setNflResearch] = useState<Availability<NflResearchData>>({ status: 'unavailable', reason: 'Historical player logs are not connected.', checkedAt: new Date().toISOString() });
  const [wallet, setWallet] = useState<PaperWallet | null>(() => readLocalPaperWallet());
  const [archives, setArchives] = useState<LegacyDataArchive[]>(() => readSavedLegacyArchives(localStorage));
  const [settings, setSettings] = useState<AppUserSettings>(() => readAppUserSettings(localStorage));

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadMessage('');
    try {
      const snapshot = await loadResearchSnapshot();
      setData(snapshot.appData);
      setHasSnapshot(true);
      setNflResearch(snapshot.nflResearch);
      setQuickDrawHistory(snapshot.quickDrawHistory);
    } catch (error) {
      setLoadMessage(error instanceof Error ? error.message : 'Research sources could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const handleHash = () => setPage(pageFromHash(window.location.hash));
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const navigate = useCallback((next: AppPage) => {
    setPage(next);
    const hash = '#/' + next;
    if (window.location.hash !== hash) window.location.hash = hash;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);
  const updateWallet = useCallback((value: PaperWallet | null) => setWallet(value), []);
  const updateArchives = useCallback((value: LegacyDataArchive[]) => {
    setArchives(value);
    saveLegacyArchives(localStorage, value);
  }, []);
  const updateSettings = useCallback((value: AppUserSettings) => {
    setSettings(value);
    saveAppUserSettings(localStorage, value);
  }, []);

  const recordPaperEntry = useCallback((legs: BuilderLeg[], stakeCents: number) => {
    if (!wallet) return;
    const entry = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'entry-' + Date.now(),
      createdAt: new Date().toISOString(),
      stakeCents,
      status: 'pending' as const,
      settlementRuleVersion: 'manual-paper-v1',
      legs: legs.map(({ selection }) => ({ selection, outcome: 'pending' as const })),
    };
    setWallet(current => current ? { ...current, entries: [...current.entries, entry], updatedAt: new Date().toISOString() } : current);
  }, [wallet]);

  const walletAvailableCents = wallet
    ? wallet.openingBalanceCents - wallet.entries.reduce((sum, entry) => sum + entry.stakeCents, 0) +
      wallet.entries.reduce((sum, entry) => sum + (entry.returnedCents ?? 0), 0)
    : 0;
  const sport: Sport | null = page === 'nba' ? 'NBA' : page === 'nfl' ? 'NFL' : null;
  return <div className={`app-shell appearance-${settings.appearance}`}>
    <header className="app-header">
      <button type="button" className="brand" onClick={() => navigate('overview')} aria-label="ParlayIQ home">
        <span className="brand-mark" aria-hidden="true">P</span>
        <span className="brand-copy">PARLAYIQ<small>NBA · NFL RESEARCH</small></span>
      </button>
      <div className="header-actions">
        <label className="appearance-picker"><span>Appearance</span><select aria-label="Appearance" className="field-control" value={settings.appearance}
          onChange={event => updateSettings({ ...settings, appearance: event.target.value as AppUserSettings['appearance'] })}>
          <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option><option value="high-contrast">High contrast</option>
        </select></label>
        <span className="safety-tag">Research and paper tracking</span>
        <button className="button button--secondary refresh-button" type="button" onClick={() => void refresh()} disabled={loading}>
          {loading ? 'Checking sources…' : 'Refresh sources'}
        </button>
      </div>
    </header>
    <nav className="primary-nav" aria-label="Main navigation">
      {pages.map(item => <button type="button" key={item.id} aria-current={page === item.id ? 'page' : undefined}
        onClick={() => navigate(item.id)}>{item.label}</button>)}
    </nav>
    <main className="main-content" id="main-content">
      {loadMessage && <div className="notice notice--warning" role="alert"><strong>Research refresh failed</strong>
        <div>{loadMessage} The previous verified snapshot, if any, is still shown.</div></div>}
      {!hasSnapshot && loading && page !== 'showdown' ? <section className="surface loading-panel" role="status" aria-labelledby="loading-title"><h1 id="loading-title">Checking research sources</h1><p>Availability, freshness, and any missing data will be shown when the checks finish.</p></section> : <>
      {!hasSnapshot && loading && page === 'showdown' && <div className="notice notice--info source-check-status" role="status"><strong>Checking research sources</strong><div>Showdown uses only the contest details you enter, so you can keep working while the research check runs.</div></div>}
      {page === 'overview' && <Overview data={data} onNavigate={target => navigate(target as AppPage)} onRetry={() => void refresh()} />}
      {sport && <SportResearch sport={sport} data={data.sports[sport]} history={sport === 'NFL' ? nflResearch : undefined} onNavigate={target => navigate(target as AppPage)} onRetry={() => void refresh()} />}
      {page === 'builder' && <PropBuilder data={data.sports} walletReady={Boolean(wallet)} walletAvailableCents={walletAvailableCents}
        onNavigate={target => navigate(target as AppPage)} onSavePaperEntry={recordPaperEntry} onRetry={() => void refresh()} />}
      {page === 'showdown' && <Showdown settings={settings.showdown} onChange={value => updateSettings({ ...settings, showdown: value })} />}
      {page === 'quickdraw' && <QuickDraw value={data.quickDraw} history={quickDrawHistory} onRetry={() => void refresh()} />}
      {page === 'evaluation' && <Evaluation sports={data.sports} onRetry={() => void refresh()} />}
      {page === 'wallet' && <PaperWalletView initialWallet={wallet} initialArchives={archives} settings={settings}
        onSettingsChange={updateSettings} onWalletChange={updateWallet} onArchivesChange={updateArchives} />}
      </>}
    </main>
    <footer className="app-footer">ParlayIQ research UI · No live betting or wager execution · Data availability is shown per source.</footer>
  </div>;
}
