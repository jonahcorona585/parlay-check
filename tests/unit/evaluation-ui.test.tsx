import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { emptyAppData } from '../../src/app/view-model';
import type { EvaluationSummary, SourceStamp } from '../../src/domain/contracts';
import { Evaluation } from '../../src/features/Evaluation';

const source: SourceStamp = {
  provider: 'Documented test source', dataset: 'settled-test-rows', sourceUrl: 'https://example.test/evaluation.csv',
  license: 'Test license', checkedAt: '2030-01-01T00:00:00.000Z', freshness: 'fresh',
};

function summary(overrides: Partial<EvaluationSummary>): EvaluationSummary {
  return {
    marketKey: 'points:game', sampleSize: 12, settledCount: 12, pendingCount: 2,
    brierScore: 0.22, baselineBrierScore: 0.25,
    baselineLabel: '50/50 chance baseline, Brier 0.2500. Lower Brier scores are better.',
    ...overrides,
  };
}

describe('evaluation UI intervals', () => {
  it('labels a supplied Brier interval and exposes its method', () => {
    const data = emptyAppData();
    data.sports.NBA.evaluations = { status: 'ready', source, data: [summary({
      sampleSize: 30, settledCount: 30,
      interval: { lower: 0.11, upper: 0.41, method: '95% two-sided Hoeffding bound for independent per-selection Brier scores in [0, 1].' },
    })] };

    render(<Evaluation sports={data.sports} onRetry={vi.fn()} />);
    const nba = screen.getByRole('region', { name: 'NBA evaluation source' });
    expect(within(nba).getByText('0.1100–0.4100')).toBeInTheDocument();
    expect(within(nba).getByText(/Method: 95% two-sided Hoeffding bound/)).toBeInTheDocument();
  });

  it('withholds interval interpretation for samples under 30 settled selections', () => {
    const data = emptyAppData();
    data.sports.NBA.evaluations = { status: 'ready', source, data: [summary({ sampleSize: 29, settledCount: 29 })] };

    render(<Evaluation sports={data.sports} onRetry={vi.fn()} />);
    const nba = screen.getByRole('region', { name: 'NBA evaluation source' });
    expect(within(nba).getByText('Withheld')).toBeInTheDocument();
    expect(within(nba).getByText('29 settled selections · 30 required before an interval is reported.')).toBeInTheDocument();
  });
});
