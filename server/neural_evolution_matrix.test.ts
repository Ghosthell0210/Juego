import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SQUAD_ROLE_PATTERN,
  type FitnessHistoryPoint,
  type SoldierRole,
} from '../shared/types.ts';
import {
  buildTrainingReport,
  computePercentDelta,
  computeRoleAverageFitness,
  summarizeFitnessHistory,
} from '../shared/evolutionStats.ts';
import {
  ARENA_GENOME_SIZE,
  ARENA_NN_HIDDEN,
  ARENA_NN_INPUTS,
  ARENA_NN_OUTPUTS,
  ArenaBrain,
  evolveArenaSquads,
  fitBrainsToTeamCount,
  type ArenaEvolutionSoldier,
} from './arenaNeural.ts';
import {
  deserializeArenaBrains,
  loadEvolutionState,
  saveEvolutionState,
  serializeArenaBrains,
} from './evolutionStore.ts';

const ALL_ROLES: SoldierRole[] = ['assault', 'sniper', 'medic', 'cqb'];

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-nn-'));
}

// ===== 1) ArenaBrain tests across roles, inputs, clones =====
for (const role of ALL_ROLES) {
  for (const isRookie of [true, false]) {
    test(`ArenaBrain (${role}, rookie=${isRookie}): exact genome size & finite bounded forward`, () => {
      const b = new ArenaBrain(role, undefined, isRookie);
      assert.equal(b.weights.length, ARENA_GENOME_SIZE);
      assert.equal(ARENA_GENOME_SIZE, ARENA_NN_INPUTS * ARENA_NN_HIDDEN + ARENA_NN_HIDDEN + ARENA_NN_HIDDEN * ARENA_NN_OUTPUTS + ARENA_NN_OUTPUTS);
      assert.ok(b.weights.every((w) => Number.isFinite(w)));

      const inputs = new Float64Array(ARENA_NN_INPUTS);
      inputs.fill(0.5);
      const out = b.forward(inputs);
      assert.equal(out.length, ARENA_NN_OUTPUTS);
      assert.ok(out.every((v) => Number.isFinite(v) && v >= -1 && v <= 1));
    });
  }
}

const INPUT_PATTERNS: Array<{ name: string; fill: (i: number) => number }> = [
  { name: 'all zeros', fill: () => 0 },
  { name: 'all ones', fill: () => 1 },
  { name: 'all negative ones', fill: () => -1 },
  { name: 'extreme positive', fill: () => 1000 },
  { name: 'extreme negative', fill: () => -1000 },
  { name: 'alternating sign', fill: (i) => (i % 2 === 0 ? 1 : -1) },
  { name: 'ramp', fill: (i) => (i / ARENA_NN_INPUTS) * 2 - 1 },
];
for (const pat of INPUT_PATTERNS) {
  test(`ArenaBrain.forward bounded & deterministic on ${pat.name}`, () => {
    const b = new ArenaBrain('assault', undefined, false);
    const inp = Float64Array.from({ length: ARENA_NN_INPUTS }, (_, i) => pat.fill(i));
    const out1 = Array.from(b.forward(inp));
    const out2 = Array.from(b.forward(inp));
    assert.deepEqual(out1, out2);
    assert.ok(out1.every((v) => Number.isFinite(v) && v >= -1 && v <= 1));
  });
}

test('ArenaBrain.clone isolates weights from original mutation', () => {
  const b1 = new ArenaBrain('sniper', undefined, false);
  const b2 = b1.clone();
  b2.weights[0] = 3.5;
  assert.notEqual(b1.weights[0], b2.weights[0]);
});

// ===== 2) fitBrainsToTeamCount: all 6 source sizes x 5 target team counts = 30 tests =====
for (let srcTeams = 1; srcTeams <= 6; srcTeams++) {
  for (let dstTeams = 2; dstTeams <= 6; dstTeams++) {
    test(`fitBrainsToTeamCount (${srcTeams} -> ${dstTeams} teams) preserves length & roles`, () => {
      const src = Array.from(
        { length: srcTeams * 5 },
        (_, i) => new ArenaBrain(SQUAD_ROLE_PATTERN[i % 5], undefined, true)
      );
      const fitted = fitBrainsToTeamCount(src, dstTeams, true);
      assert.equal(fitted.length, dstTeams * 5);
      for (let i = 0; i < fitted.length; i++) {
        assert.equal(fitted[i].role, SQUAD_ROLE_PATTERN[i % 5]);
        assert.equal(fitted[i].weights.length, ARENA_GENOME_SIZE);
        assert.ok(fitted[i].weights.every((w) => Number.isFinite(w)));
      }
    });
  }
}

test('fitBrainsToTeamCount handles empty source array by synthesizing rookies', () => {
  const fitted = fitBrainsToTeamCount([], 3, true);
  assert.equal(fitted.length, 15);
  assert.ok(fitted.every((b) => b.weights.length === ARENA_GENOME_SIZE));
});

// ===== 3) evolveArenaSquads across team counts 2..6 and edge cases =====
for (let tc = 2; tc <= 6; tc++) {
  test(`evolveArenaSquads preserves role champions intact for ${tc} teams`, () => {
    const soldiers: ArenaEvolutionSoldier[] = [];
    for (let i = 0; i < tc * 5; i++) {
      soldiers.push({
        team: Math.floor(i / 5),
        role: SQUAD_ROLE_PATTERN[i % 5],
        brain: new ArenaBrain(SQUAD_ROLE_PATTERN[i % 5], undefined, true),
        fitness: i * 15,
      });
    }
    const bestAssault = soldiers.filter((s) => s.role === 'assault').sort((a, b) => b.fitness - a.fitness)[0];
    const res = evolveArenaSquads(soldiers, 0, 0.14, 0);
    assert.equal(res.nextBrains.length, tc * 5);
    assert.ok(res.nextMutationRate >= 0.06 && res.nextMutationRate <= 0.24);
    assert.ok(res.nextBrains.every((b) => b.weights.every((w) => w >= -4 && w <= 4 && Number.isFinite(w))));
    // First assault slot keeps exact champion weights
    const firstAssaultOut = res.nextBrains.find((b) => b.role === 'assault')!;
    assert.deepEqual(Array.from(firstAssaultOut.weights), Array.from(bestAssault.brain.weights));
  });
}

test('evolveArenaSquads increases mutation rate on stagnation and decreases on improvement', () => {
  const soldiers: ArenaEvolutionSoldier[] = Array.from({ length: 10 }, (_, i) => ({
    team: Math.floor(i / 5),
    role: SQUAD_ROLE_PATTERN[i % 5],
    brain: new ArenaBrain(SQUAD_ROLE_PATTERN[i % 5], undefined, true),
    fitness: 50,
  }));
  const stagnant = evolveArenaSquads(soldiers, 500, 0.14, 100);
  assert.equal(stagnant.improved, false);
  assert.ok(stagnant.nextMutationRate > 0.14);

  soldiers.forEach((s) => { s.fitness = 900; });
  const boosted = evolveArenaSquads(soldiers, 100, 0.14, 100);
  assert.equal(boosted.improved, true);
  assert.ok(boosted.nextMutationRate < 0.14);
});

test('evolveArenaSquads clamps negative/huge fitness without NaN', () => {
  const soldiers: ArenaEvolutionSoldier[] = Array.from({ length: 10 }, (_, i) => ({
    team: Math.floor(i / 5),
    role: SQUAD_ROLE_PATTERN[i % 5],
    brain: new ArenaBrain(SQUAD_ROLE_PATTERN[i % 5], undefined, true),
    fitness: i % 2 === 0 ? -250 : 0,
  }));
  const res = evolveArenaSquads(soldiers, 0, 0.24, 0);
  assert.ok(res.nextMutationRate <= 0.24 && res.nextMutationRate >= 0.06);
  assert.ok(Number.isFinite(res.bestFitness));
  assert.ok(Number.isFinite(res.nextRollingAvg));
});

// ===== 4) evolutionStore persistence & corruption recovery =====
test('evolutionStore serialize/deserialize round-trip is lossless', () => {
  const original = fitBrainsToTeamCount([], 3, false);
  const ser = serializeArenaBrains(original);
  const deser = deserializeArenaBrains(ser);
  assert.equal(deser.length, original.length);
  for (let i = 0; i < original.length; i++) {
    assert.equal(deser[i].role, original[i].role);
    assert.deepEqual(Array.from(deser[i].weights), Array.from(original[i].weights));
  }
});

test('evolutionStore handles missing file, corrupt JSON, wrong version, and invalid brain lengths', () => {
  const dir = tmpDir();
  try {
    const f = path.join(dir, 'evo.json');
    assert.equal(loadEvolutionState(f), null);

    fs.writeFileSync(f, '{bad', 'utf8');
    assert.equal(loadEvolutionState(f), null);

    fs.writeFileSync(f, JSON.stringify({ version: 2 }), 'utf8');
    assert.equal(loadEvolutionState(f), null);

    // Invalid brain count (5 < 10) resets cleanly to gen 1 with 15 rookie brains
    fs.writeFileSync(f, JSON.stringify({
      version: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      arena: { generation: 99, brains: serializeArenaBrains(Array.from({ length: 5 }, (_, i) => new ArenaBrain(SQUAD_ROLE_PATTERN[i], undefined, true))) },
    }), 'utf8');
    const reset = loadEvolutionState(f);
    assert.ok(reset !== null);
    assert.equal(reset.arena.generation, 1);
    assert.equal(reset.arena.brains.length, 15);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('evolutionStore clamps mutationRate & sanitizes/caps history at 250', () => {
  const dir = tmpDir();
  try {
    const f = path.join(dir, 'evo.json');
    const history: FitnessHistoryPoint[] = Array.from({ length: 280 }, (_, i) => ({
      generation: i + 1,
      avgFitness: 100 + i,
      bestFitness: 200 + i,
      mutationRate: 12,
    }));
    saveEvolutionState({
      version: 1,
      updatedAt: new Date().toISOString(),
      arena: {
        generation: 280,
        mutationRate: 0.99,
        bestFitnessRecord: 500,
        rollingAvgFitness: 300,
        brains: serializeArenaBrains(fitBrainsToTeamCount([], 3, true)),
        history,
      },
    }, f);
    const loaded = loadEvolutionState(f)!;
    assert.equal(loaded.arena.mutationRate, 0.28);
    assert.equal(loaded.arena.history.length, 250);
    assert.equal(loaded.arena.history[0].generation, 31);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ===== 5) shared/evolutionStats exhaustive unit tests =====
const DELTA_CASES: Array<[number, number, number]> = [
  [0, 0, 0],
  [0, 50, 5000],
  [100, 150, 50],
  [100, 50, -50],
  [-100, -50, 50],
  [200, 200, 0],
];
for (const [s, e, expected] of DELTA_CASES) {
  test(`computePercentDelta(${s}, ${e}) === ${expected}`, () => {
    assert.equal(computePercentDelta(s, e), expected);
  });
}

test('summarizeFitnessHistory handles empty, single, and peak tracking', () => {
  assert.equal(summarizeFitnessHistory([]).count, 0);
  const single = summarizeFitnessHistory([{ generation: 1, avgFitness: 40, bestFitness: 80, mutationRate: 14 }]);
  assert.equal(single.avgDeltaPct, 0);
  assert.equal(single.peakBest, 80);

  const multi = summarizeFitnessHistory([
    { generation: 1, avgFitness: 100, bestFitness: 150, mutationRate: 14 },
    { generation: 2, avgFitness: 180, bestFitness: 300, mutationRate: 12 },
    { generation: 3, avgFitness: 150, bestFitness: 250, mutationRate: 13 },
  ]);
  assert.equal(multi.count, 3);
  assert.equal(multi.peakAvg, 180);
  assert.equal(multi.peakBest, 300);
  assert.equal(multi.avgDeltaPct, 50);
});

test('computeRoleAverageFitness handles partial and empty role sets', () => {
  assert.deepEqual(computeRoleAverageFitness([]), { assault: 0, sniper: 0, medic: 0, cqb: 0 });
  const avgs = computeRoleAverageFitness([
    { role: 'assault', fitness: 100 },
    { role: 'assault', fitness: 200 },
    { role: 'medic', fitness: 90 },
  ]);
  assert.deepEqual(avgs, { assault: 150, sniper: 0, medic: 90, cqb: 0 });
});

test('buildTrainingReport formats singular/plural verdict, clamps durationMs, and slices history', () => {
  const rep = buildTrainingReport({
    roundsCompleted: 1,
    targetRounds: 10,
    stoppedEarly: true,
    startGeneration: 1,
    endGeneration: 2,
    initialAvgFitness: 100,
    finalAvgFitness: 140,
    initialBestFitness: 150,
    finalBestFitness: 220,
    initialMutationRate: 14,
    finalMutationRate: 12,
    durationMs: -50,
    squadWins: [0, 1, 0],
    roleStartAvg: { assault: 100, sniper: 100, medic: 100, cqb: 100 },
    roleEndAvg: { assault: 120, sniper: 180, medic: 110, cqb: 130 },
    roleTotalKills: { assault: 3, sniper: 7, medic: 1, cqb: 2 },
    roleTotalDamage: { assault: 300, sniper: 700, medic: 100, cqb: 200 },
    history: Array.from({ length: 300 }, (_, i) => ({ generation: i + 1, avgFitness: i, bestFitness: i + 10, mutationRate: 12 })),
  });
  assert.equal(rep.durationMs, 0);
  assert.equal(rep.history.length, 250);
  assert.match(rep.verdict, /1 ronda /);
  assert.equal(rep.avgImprovementPct, 40);
  assert.equal(rep.roleStats.length, 4);
});
