import type { Athlete } from '../domain/contracts';

const labels: Record<Athlete['participation'], string> = {
  active: 'Listed active',
  questionable: 'Questionable',
  out: 'Out',
  inactive: 'Inactive',
  unknown: 'Participation unknown',
};

export function Participation({ athlete }: { athlete: Athlete }) {
  return <span className={`participation participation--${athlete.participation}`}
    title={athlete.participationAsOf ? `As of ${athlete.participationAsOf}` : undefined}>
    {labels[athlete.participation]}
  </span>;
}

export function ProbabilityLabel({ value, withheld = false }: { value?: number; withheld?: boolean }) {
  if (withheld || value === undefined || !Number.isFinite(value) || value < 0 || value > 1) {
    return <span className="probability probability--withheld">Estimate unavailable</span>;
  }
  return <span className="probability">{(value * 100).toFixed(1)}% model estimate</span>;
}
