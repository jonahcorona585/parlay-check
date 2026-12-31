import type { AppUserSettings, LegacyDataArchive, PaperWallet } from '../domain/contracts';
import { DEFAULT_APP_SETTINGS, isAppUserSettings } from './appSettings';

export const BACKUP_FORMAT = 'parlayiq-backup';
export const BACKUP_SCHEMA_VERSION = 1;
export const LEGACY_STORAGE_KEYS = [
  'parlayiq.virtual-wallet.v3',
  'parlayiq.quickdraw-predictions.v1',
  'parlayiq.quickdraw-exact-ledger.v1',
  'parlayiq.quickdraw-live-id-ledger.v1',
  'parlayiq.quickdraw-provisional-results.v1',
  'parlayiq.quickdraw.personal.v1',
  'parlaycheck-dk-salaries',
  'parlaycheck-dk-salary-meta',
] as const;

export interface BackupDocument {
  format: typeof BACKUP_FORMAT;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  wallet: PaperWallet | null;
  legacyArchives: LegacyDataArchive[];
  settings: AppUserSettings;
}

export type BackupParseResult =
  | { ok: true; value: BackupDocument }
  | { ok: false; reason: string };

export function readLegacyArchives(
  storage: Pick<Storage, 'getItem'>,
  importedAt = new Date().toISOString(),
): LegacyDataArchive[] {
  const archives: LegacyDataArchive[] = [];
  for (const sourceKey of LEGACY_STORAGE_KEYS) {
    try {
      const rawJson = storage.getItem(sourceKey);
      if (rawJson !== null) archives.push({ sourceKey, importedAt, rawJson });
    } catch {
      // A blocked storage key is skipped and remains untouched.
    }
  }
  return archives;
}

export function createBackupDocument(
  wallet: PaperWallet | null,
  legacyArchives: LegacyDataArchive[] = [],
  exportedAt = new Date().toISOString(),
  settings: AppUserSettings = DEFAULT_APP_SETTINGS,
): BackupDocument {
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    wallet,
    legacyArchives: dedupeArchives(legacyArchives),
    settings,
  };
}

export function serializeBackup(document: BackupDocument): string {
  return JSON.stringify(document, null, 2);
}

export function parseBackup(serialized: string): BackupParseResult {
  if (serialized.length > 20_000_000) return { ok: false, reason: 'Backup is larger than 20 MB.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return { ok: false, reason: 'This file is not valid JSON.' };
  }
  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    return { ok: false, reason: 'This is not a ParlayIQ backup.' };
  }
  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return { ok: false, reason: 'This ParlayIQ backup version is not supported.' };
  }
  if (parsed.wallet !== null && !isWallet(parsed.wallet)) {
    return { ok: false, reason: 'The paper wallet section failed validation.' };
  }
  if (!Array.isArray(parsed.legacyArchives) || !parsed.legacyArchives.every(isLegacyArchive)) {
    return { ok: false, reason: 'The legacy archive section failed validation.' };
  }
  if (!isAppUserSettings(parsed.settings)) {
    return { ok: false, reason: 'The app settings section failed validation.' };
  }
  if (typeof parsed.exportedAt !== 'string' || !Number.isFinite(Date.parse(parsed.exportedAt))) {
    return { ok: false, reason: 'The backup timestamp is invalid.' };
  }
  return {
    ok: true,
    value: {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: parsed.exportedAt,
      wallet: parsed.wallet as PaperWallet | null,
      legacyArchives: dedupeArchives(parsed.legacyArchives as LegacyDataArchive[]),
      settings: parsed.settings,
    },
  };
}

export function mergeLegacyArchives(
  existing: LegacyDataArchive[],
  incoming: LegacyDataArchive[],
): LegacyDataArchive[] {
  return dedupeArchives([...existing, ...incoming]);
}

function dedupeArchives(rows: LegacyDataArchive[]): LegacyDataArchive[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${row.sourceKey}\u0000${row.rawJson}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWallet(value: unknown): value is PaperWallet {
  if (!isRecord(value)) return false;
  return value.schemaVersion === 2 && value.currency === 'USD' &&
    Number.isSafeInteger(value.openingBalanceCents) && Number(value.openingBalanceCents) >= 0 &&
    Array.isArray(value.entries) && typeof value.updatedAt === 'string' &&
    (value.legacyArchives === undefined || (Array.isArray(value.legacyArchives) && value.legacyArchives.every(isLegacyArchive)));
}

function isLegacyArchive(value: unknown): value is LegacyDataArchive {
  return isRecord(value) && typeof value.sourceKey === 'string' &&
    typeof value.importedAt === 'string' && Number.isFinite(Date.parse(value.importedAt)) &&
    typeof value.rawJson === 'string';
}

