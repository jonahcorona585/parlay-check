import type {
  Athlete, Availability, EvaluationSummary, Event, Forecast,
  AppUserSettings, QuickDrawBaseline, Selection, Sport, ShowdownPlayerRecord, AppearanceMode,
} from '../domain/contracts';

export interface EventView extends Event {
  homeTeamName?: string;
  awayTeamName?: string;
}

export interface SportResearchData {
  events: Availability<EventView[]>;
  athletes: Availability<Athlete[]>;
  selections: Availability<Selection[]>;
  forecasts: Availability<Forecast[]>;
  evaluations: Availability<EvaluationSummary[]>;
}

export interface AppData {
  checkedAt: string;
  sports: Record<Sport, SportResearchData>;
  quickDraw: Availability<QuickDrawBaseline>;
}

export type AppPage = 'overview' | 'nba' | 'nfl' | 'builder' | 'showdown' | 'quickdraw' | 'wallet' | 'evaluation';
export type AppSettings = AppUserSettings;
export type Appearance = AppearanceMode;
export type ShowdownDraftRow = ShowdownPlayerRecord;

export const unavailable = <T,>(reason: string, checkedAt = new Date().toISOString()): Availability<T> => ({
  status: 'unavailable', reason, checkedAt,
});

export function emptyAppData(reason = 'No authorized provider data is connected.'): AppData {
  const checkedAt = new Date().toISOString();
  const emptySport = (): SportResearchData => ({
    events: unavailable(reason, checkedAt),
    athletes: unavailable(reason, checkedAt),
    selections: unavailable(reason, checkedAt),
    forecasts: unavailable('Forecasts are withheld until documented source data and a validated model are available.', checkedAt),
    evaluations: unavailable('No prospective evaluation results are available.', checkedAt),
  });
  return {
    checkedAt,
    sports: { NBA: emptySport(), NFL: emptySport() },
    quickDraw: unavailable('No verified draw history is connected.', checkedAt),
  };
}

