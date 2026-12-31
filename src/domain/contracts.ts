/** Shared domain contracts. Times are ISO-8601 UTC unless a field says otherwise. */
export type Sport = 'NBA' | 'NFL';
export type Freshness = 'fresh' | 'aging' | 'stale' | 'unknown';
export type Availability<T> =
  | { status: 'ready'; data: T; source: SourceStamp }
  | { status: 'unavailable'; reason: string; checkedAt: string }
  | { status: 'error'; message: string; checkedAt: string; retryable: boolean };

export interface SourceStamp {
  provider: string;
  dataset: string;
  sourceUrl: string;
  license: string;
  providerUpdatedAt?: string;
  checkedAt: string;
  freshness: Freshness;
  revision?: string;
}

export interface Event {
  id: string;
  sport: Sport;
  homeTeamId: string;
  awayTeamId: string;
  startsAtUtc: string;
  status: 'scheduled' | 'live' | 'final' | 'postponed' | 'unknown';
  source: SourceStamp;
}

export interface Athlete {
  id: string;
  displayName: string;
  teamId?: string;
  position?: string;
  participation: 'active' | 'questionable' | 'out' | 'inactive' | 'unknown';
  participationAsOf?: string;
  source: SourceStamp;
}

/** One source-normalized historical player box-score row, keyed to the same source event. */
export interface PlayerGameStat {
  id: string;
  eventId: string;
  playerId: string;
  playedAtUtc: string;
  teamId?: string;
  opponentTeamId?: string;
  stats: Partial<Record<StatMarket, number>>;
  source: SourceStamp;
}

export interface NflResearchData {
  events: Event[];
  athletes: Athlete[];
  playerGameStats: PlayerGameStat[];
  excludedRows: Array<{ reason: string; count: number }>;
}

export type StatMarket =
  | 'points' | 'rebounds' | 'assists' | 'blocks' | 'steals' | 'three_pointers_made'
  | 'passing_yards' | 'rushing_yards' | 'receiving_yards' | 'receptions' | 'touchdowns'
  | 'interceptions' | 'rush_attempts' | 'combined_pra' | (string & {});
export type Side = 'over' | 'under' | 'unknown';
export type LineOrigin = 'verified_quote' | 'user_entered' | 'model_estimate' | 'unknown';

export interface Selection {
  id: string;
  eventId: string;
  /** Human-readable event description, present only when sourced or explicitly entered. */
  eventLabel?: string;
  /** Event start instant in UTC, present only when sourced or explicitly entered with a timezone. */
  eventStartsAtUtc?: string;
  /** IANA timezone used for a manually entered event start, when supplied. */
  eventTimeZoneId?: string;
  playerId: string;
  playerName: string;
  sport: Sport;
  market: StatMarket;
  period: 'game' | 'first_half' | 'quarter' | 'unknown';
  side: Side;
  line: number;
  origin: LineOrigin;
  provider?: string;
  providerUpdatedAt?: string;
  capturedAt: string;
  status: 'open' | 'suspended' | 'removed' | 'unknown';
  sourceLabel: string;
}

export interface Forecast {
  id: string;
  selectionId: string;
  probabilityOver?: number;
  probabilityUnder?: number;
  createdAt: string;
  frozenAt: string;
  modelVersion: string;
  sourceSnapshotHash: string;
  sampleSize: number;
  uncertainty: { lower: number; upper: number; method: string };
  assumptions: string[];
  exclusions: string[];
  status: 'pending' | 'settled' | 'void' | 'withheld';
}

export interface EvaluationSummary {
  marketKey: string;
  sampleSize: number;
  settledCount: number;
  pendingCount: number;
  brierScore?: number;
  baselineBrierScore?: number;
  calibration?: Array<{ bucket: string; predicted: number; observed: number; count: number }>;
  baselineLabel: string;
  interval?: { lower: number; upper: number; method: string };
}

export interface BuilderLeg {
  selection: Selection;
  forecast?: Forecast;
}

export type WalletEntryStatus = 'pending' | 'won' | 'lost' | 'push' | 'void';
export interface PaperWalletEntry {
  id: string;
  createdAt: string;
  stakeCents: number;
  status: WalletEntryStatus;
  returnedCents?: number;
  settlementRuleVersion: string;
  legs: Array<{
    selection: Selection;
    forecastId?: string;
    outcome?: 'won' | 'lost' | 'push' | 'void' | 'pending';
  }>;
}
export interface PaperWallet {
  schemaVersion: 2;
  currency: 'USD';
  openingBalanceCents: number;
  entries: PaperWalletEntry[];
  updatedAt: string;
  /** Imported source payloads stay available in versioned backups for lossless review. */
  legacyArchives?: LegacyDataArchive[];
}

export interface LegacyDataArchive {
  sourceKey: string;
  importedAt: string;
  rawJson: string;
}

export type AppearanceMode = 'system' | 'light' | 'dark' | 'high-contrast';
export interface ShowdownPlayerRecord {
  id: string;
  name: string;
  slot: string;
  salaryCents: number;
}
export interface AppUserSettings {
  appearance: AppearanceMode;
  showdown: {
    salaryCapCents: number | null;
    players: ShowdownPlayerRecord[];
  };
}

export interface QuickDrawBaseline {
  numbersDrawn: number;
  rangeStart: number;
  rangeEnd: number;
  drawsPerDay: number;
  chanceNote: string;
  resultVerificationUrl: string;
}
