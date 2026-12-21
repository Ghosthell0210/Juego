import {
  FitnessHistoryPoint,
  ROLE_LABELS,
  RoleEvolutionStat,
  SoldierRole,
  SQUAD_ROSTER,
  TrainingReportPayload,
} from './types.ts';

export interface FitnessSummary {
  count: number;
  firstAvg: number;
  latestAvg: number;
  latestBest: number;
  peakAvg: number;
  peakBest: number;
  avgDeltaPct: number;
}

export function computePercentDelta(startVal: number, endVal: number): number {
  const denom = Math.max(1, Math.abs(startVal));
  return Math.round(((endVal - startVal) / denom) * 100);
}

export function summarizeFitnessHistory(points: FitnessHistoryPoint[]): FitnessSummary {
  if (points.length === 0) {
    return {
      count: 0,
      firstAvg: 0,
      latestAvg: 0,
      latestBest: 0,
      peakAvg: 0,
      peakBest: 0,
      avgDeltaPct: 0,
    };
  }
  const first = points[0];
  const latest = points[points.length - 1];
  let peakAvg = first.avgFitness;
  let peakBest = first.bestFitness;
  for (let i = 1; i < points.length; i++) {
    if (points[i].avgFitness > peakAvg) peakAvg = points[i].avgFitness;
    if (points[i].bestFitness > peakBest) peakBest = points[i].bestFitness;
  }
  return {
    count: points.length,
    firstAvg: first.avgFitness,
    latestAvg: latest.avgFitness,
    latestBest: latest.bestFitness,
    peakAvg,
    peakBest,
    avgDeltaPct: points.length > 1 ? computePercentDelta(first.avgFitness, latest.avgFitness) : 0,
  };
}

export interface SoldierMetricSample {
  role: SoldierRole;
  fitness: number;
  kills: number;
  damageDealt: number;
}

const ALL_ROLES: SoldierRole[] = ['assault', 'sniper', 'medic', 'cqb'];

export function computeRoleAverageFitness(
  samples: { role: SoldierRole; fitness: number }[]
): Record<SoldierRole, number> {
  const sums: Record<SoldierRole, number> = { assault: 0, sniper: 0, medic: 0, cqb: 0 };
  const counts: Record<SoldierRole, number> = { assault: 0, sniper: 0, medic: 0, cqb: 0 };

  for (const s of samples) {
    sums[s.role] += s.fitness;
    counts[s.role] += 1;
  }

  return {
    assault: counts.assault > 0 ? Math.round(sums.assault / counts.assault) : 0,
    sniper: counts.sniper > 0 ? Math.round(sums.sniper / counts.sniper) : 0,
    medic: counts.medic > 0 ? Math.round(sums.medic / counts.medic) : 0,
    cqb: counts.cqb > 0 ? Math.round(sums.cqb / counts.cqb) : 0,
  };
}

export interface BuildTrainingReportInput {
  roundsCompleted: number;
  targetRounds: number;
  stoppedEarly: boolean;
  startGeneration: number;
  endGeneration: number;
  initialAvgFitness: number;
  finalAvgFitness: number;
  initialBestFitness: number;
  finalBestFitness: number;
  initialMutationRate: number;
  finalMutationRate: number;
  durationMs: number;
  squadWins: [number, number, number];
  roleStartAvg: Record<SoldierRole, number>;
  roleEndAvg: Record<SoldierRole, number>;
  roleTotalKills: Record<SoldierRole, number>;
  roleTotalDamage: Record<SoldierRole, number>;
  history: FitnessHistoryPoint[];
}

export function buildTrainingReport(input: BuildTrainingReportInput): TrainingReportPayload {
  const avgImprovementPct = computePercentDelta(input.initialAvgFitness, input.finalAvgFitness);
  const bestImprovementPct = computePercentDelta(input.initialBestFitness, input.finalBestFitness);

  const roleStats: RoleEvolutionStat[] = ALL_ROLES.map((role) => {
    const startAvg = Math.round(input.roleStartAvg[role] || 0);
    const endAvg = Math.round(input.roleEndAvg[role] || 0);
    return {
      role,
      label: ROLE_LABELS[role].name,
      startAvgFitness: startAvg,
      endAvgFitness: endAvg,
      improvementPct: computePercentDelta(startAvg, endAvg),
      totalKills: Math.round(input.roleTotalKills[role] || 0),
      totalDamage: Math.round(input.roleTotalDamage[role] || 0),
    };
  });

  const topRole = [...roleStats].sort((a, b) => b.improvementPct - a.improvementPct)[0];
  let bestSquadIdx = 0;
  for (let i = 1; i < 3; i++) {
    if (input.squadWins[i] > input.squadWins[bestSquadIdx]) {
      bestSquadIdx = i;
    }
  }
  const topSquad = SQUAD_ROSTER[bestSquadIdx];
  const avgSign = avgImprovementPct >= 0 ? '+' : '';
  const roleSign = topRole && topRole.improvementPct >= 0 ? '+' : '';

  const verdict = `Tras ${input.roundsCompleted} ${
    input.roundsCompleted === 1 ? 'ronda' : 'rondas'
  } de neuroevolución (Gen ${input.startGeneration} → Gen ${input.endGeneration}), la fitness media del pelotón pasó de ${input.initialAvgFitness} a ${input.finalAvgFitness} (${avgSign}${avgImprovementPct}%). ${
    topRole
      ? `El rol con mayor salto adaptativo fue ${topRole.label} (${roleSign}${topRole.improvementPct}%, ${topRole.totalKills} bajas acumuladas).`
      : ''
  } ${topSquad ? `${topSquad.name} lideró con ${input.squadWins[bestSquadIdx]} victorias.` : ''}`.trim();

  return {
    roundsCompleted: input.roundsCompleted,
    targetRounds: input.targetRounds,
    stoppedEarly: input.stoppedEarly,
    startGeneration: input.startGeneration,
    endGeneration: input.endGeneration,
    initialAvgFitness: Math.round(input.initialAvgFitness),
    finalAvgFitness: Math.round(input.finalAvgFitness),
    avgImprovementPct,
    initialBestFitness: Math.round(input.initialBestFitness),
    finalBestFitness: Math.round(input.finalBestFitness),
    bestImprovementPct,
    initialMutationRate: input.initialMutationRate,
    finalMutationRate: input.finalMutationRate,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    squadWins: [...input.squadWins] as [number, number, number],
    roleStats,
    history: input.history.slice(-250),
    verdict,
  };
}
