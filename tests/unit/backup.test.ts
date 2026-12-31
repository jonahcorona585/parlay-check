import { describe, expect, it } from 'vitest';
import {
  createBackupDocument,
  LEGACY_STORAGE_KEYS,
  mergeLegacyArchives,
  parseBackup,
  readLegacyArchives,
  serializeBackup,
} from '../../src/persistence/backup';
import { readAppUserSettings, saveAppUserSettings } from '../../src/persistence/appSettings';
import type { LegacyDataArchive, PaperWallet } from '../../src/domain/contracts';

const wallet: PaperWallet = {
  schemaVersion: 2,
  currency: 'USD',
  openingBalanceCents: 50_000,
  entries: [],
  updatedAt: '2026-12-30T20:00:00.000Z',
};

class ReadOnlyStorage {
  reads: string[] = [];
  constructor(private readonly values: Record<string, string>) {}
  getItem(key: string): string | null {
    this.reads.push(key);
    return this.values[key] ?? null;
  }
}

describe('versioned backup', () => {
  it('round trips the wallet and exact raw legacy values', () => {
    const rawJson = '{ "balance": 500, "slips": [] }';
    const archive: LegacyDataArchive = {
      sourceKey: 'parlayiq.virtual-wallet.v3',
      importedAt: '2026-12-30T20:00:00.000Z',
      rawJson,
    };
    const document = createBackupDocument(wallet, [archive], '2026-12-30T20:00:00.000Z');
    const parsed = parseBackup(serializeBackup(document));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.wallet).toEqual(wallet);
      expect(parsed.value.legacyArchives[0].rawJson).toBe(rawJson);
    }
  });

  it('reads known legacy keys without modifying or deleting them', () => {
    const source = new ReadOnlyStorage({
      'parlayiq.virtual-wallet.v3': '{"balance":500,"slips":[]}',
      'parlayiq.quickdraw-predictions.v1': '[{"numbers":[1,2,3,4,5]}]',
    });
    const archived = readLegacyArchives(source, '2026-12-30T20:00:00.000Z');
    expect(archived.map((item) => item.sourceKey)).toEqual([
      'parlayiq.virtual-wallet.v3',
      'parlayiq.quickdraw-predictions.v1',
    ]);
    expect(source.reads).toEqual([...LEGACY_STORAGE_KEYS]);
  });

  it('rejects malformed, unknown-version, and invalid wallet imports', () => {
    expect(parseBackup('{')).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ format: 'parlayiq-backup', schemaVersion: 9 }))).toMatchObject({ ok: false });
    const invalid = { ...createBackupDocument(null), wallet: { balance: 500 } };
    expect(parseBackup(JSON.stringify(invalid))).toMatchObject({ ok: false });
  });

  it('merges archives without duplicating the same source payload', () => {
    const archive: LegacyDataArchive = {
      sourceKey: 'parlayiq.quickdraw-predictions.v1',
      importedAt: '2026-12-30T20:00:00.000Z',
      rawJson: '[]',
    };
    expect(mergeLegacyArchives([archive], [archive])).toEqual([archive]);
  });

  it('round trips app appearance and Showdown settings without touching legacy keys', () => {
    const settings = {
      appearance: 'high-contrast' as const,
      showdown: { salaryCapCents: 50_000_000, players: [{ id: 'p1', name: 'User Row', slot: 'CPT', salaryCents: 12_000_000 }] },
    };
    const document = createBackupDocument(wallet, [], '2026-12-30T20:00:00.000Z', settings);
    const imported = parseBackup(serializeBackup(document));
    expect(imported.ok && imported.value.settings).toEqual(settings);

    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
    };
    expect(saveAppUserSettings(storage, settings)).toBe(true);
    expect(readAppUserSettings(storage)).toEqual(settings);
  });
});
