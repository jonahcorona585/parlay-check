import type { AppUserSettings, LegacyDataArchive } from '../domain/contracts';

export const APP_SETTINGS_KEY = 'parlayiq.user-settings.v1';
export const ARCHIVE_STORAGE_KEY = 'parlayiq.legacy-archives.v1';

export const DEFAULT_APP_SETTINGS: AppUserSettings = {
  appearance: 'system',
  showdown: { salaryCapCents: null, players: [] },
};

export function isAppUserSettings(value: unknown): value is AppUserSettings {
  if (!isRecord(value) || !['system', 'light', 'dark', 'high-contrast'].includes(String(value.appearance))) return false;
  if (!isRecord(value.showdown) || !Array.isArray(value.showdown.players)) return false;
  const cap = value.showdown.salaryCapCents;
  if (cap !== null && (typeof cap !== 'number' || !Number.isSafeInteger(cap) || cap < 0)) return false;
  return value.showdown.players.every(player => isRecord(player) && typeof player.id === 'string' &&
    typeof player.name === 'string' && typeof player.slot === 'string' &&
    typeof player.salaryCents === 'number' && Number.isSafeInteger(player.salaryCents) && player.salaryCents >= 0);
}

export function readAppUserSettings(storage: Pick<Storage, 'getItem'>): AppUserSettings {
  try {
    const raw = storage.getItem(APP_SETTINGS_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    const value: unknown = JSON.parse(raw);
    return isAppUserSettings(value) ? value : DEFAULT_APP_SETTINGS;
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveAppUserSettings(storage: Pick<Storage, 'setItem'>, value: AppUserSettings): boolean {
  try {
    storage.setItem(APP_SETTINGS_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readSavedLegacyArchives(storage: Pick<Storage, 'getItem'>): LegacyDataArchive[] {
  try {
    const raw = storage.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.every(isLegacyArchive) ? value : [];
  } catch {
    return [];
  }
}

export function saveLegacyArchives(storage: Pick<Storage, 'setItem'>, value: LegacyDataArchive[]): boolean {
  try {
    storage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isLegacyArchive(value: unknown): value is LegacyDataArchive {
  return isRecord(value) && typeof value.sourceKey === 'string' && typeof value.importedAt === 'string' &&
    Number.isFinite(Date.parse(value.importedAt)) && typeof value.rawJson === 'string';
}
