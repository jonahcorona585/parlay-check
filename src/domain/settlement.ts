import type { Selection } from './contracts';

export type LegOutcome = 'won' | 'lost' | 'push' | 'void' | 'pending';

export function settleSelection(selection: Selection, actualValue: number | undefined, eventStatus: 'scheduled' | 'live' | 'final' | 'postponed' | 'unknown', didNotParticipate = false): LegOutcome {
  if (eventStatus === 'postponed') return 'void';
  if (eventStatus !== 'final') return 'pending';
  if (didNotParticipate) return 'void';
  if (!Number.isFinite(actualValue)) return 'pending';
  if (actualValue === selection.line) return 'push';
  if (selection.side === 'over') return actualValue! > selection.line ? 'won' : 'lost';
  if (selection.side === 'under') return actualValue! < selection.line ? 'won' : 'lost';
  return 'pending';
}
