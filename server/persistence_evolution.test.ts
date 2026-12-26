import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ARENA_GENOME_SIZE,
  ARENA_NN_INPUTS,
  ARENA_NN_OUTPUTS,
  ArenaBrain,
  evolveArenaSquads,
  fitBrainsToTeamCount,
} from './arenaNeural';
import {
  deserializeArenaBrains,
  loadEvolutionState,
  saveEvolutionState,
  serializeArenaBrains,
} from './evolutionStore';
import { EconomyStore } from './economyStore';
import {
  buildTrainingReport,
  computePercentDelta,
  computeRoleAverageFitness,
  summarizeFitnessHistory,
} from '../shared/evolutionStats';
import { SQUAD_ROLE_PATTERN } from '../shared/types';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('evolutionStore and EconomyStore recover cleanly from corrupt, truncated, or wrong-version JSON', () => {
  const dir = makeTempDir('evorace-corrupt-');
  try {
    const evoPath = path.join(dir, 'evo.json');
    const econPath = path.join(dir, 'econ.json');

    assert.equal(loadEvolutionState(evoPath), null, 'missing evolution file must return null');

    fs.writeFileSync(evoPath, '{broken json', 'utf8');
    assert.equal(loadEvolutionState(evoPath), null, 'truncated evolution JSON must return null');

    fs.writeFileSync(evoPath, JSON.stringify({ version: 99, arena: {} }), 'utf8');
    assert.equal(loadEvolutionState(evoPath), null, 'wrong version evolution JSON must return null');

    fs.writeFileSync(econPath, '{{not-valid-json', 'utf8');
    const store = new EconomyStore(econPath);
    const guest = store.getOrCreateGuest('recovered_guest_1', 'Phoenix');
    assert.ok(guest.credits > 0, 'EconomyStore must initialize clean state after corrupt JSON');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('evolutionStore resets incompatible genome sizes cleanly to gen 1 rookie brains', () => {
  const dir = makeTempDir('evorace-legacy-');
  try {
    const evoPath = path.join(dir, 'evo.json');
    fs.writeFileSync(
      evoPath,
      JSON.stringify({
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        arena: {
          generation: 42,
          mutationRate: 0.18,
          bestFitnessRecord: 999,
          rollingAvgFitness: 500,
          brains: [{ role: 'assault', weights: [0.1, 0.2] }],
          history: [{ generation: 1, avgFitness: 100, bestFitness: 200, mutationRate: 14 }],
        },
      }),
      'utf8'
    );

    const loaded = loadEvolutionState(evoPath);
    assert.ok(loaded !== null);
    assert.equal(loaded.arena.generation, 1, 'incompatible genome must reset to gen 1');
    assert.equal(loaded.arena.brains.length, 15, 'reset must create 15 default rookie brains');
    assert.equal(loaded.arena.brains[0].weights.length, ARENA_GENOME_SIZE);
    assert.equal(loaded.arena.history.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('evolutionStore persists and caps history at 250 entries across 2 to 6 team brain counts', () => {
  const dir = makeTempDir('evorace-persist-');
  try {
    const evoPath = path.join(dir, 'evo.json');
    const history = Array.from({ length: 310 }, (_, idx) => ({
      generation: idx + 1,
      avgFitness: 100 + idx,
      bestFitness: 150 + idx,
      mutationRate: 14,
    }));

    for (const teamCount of [2, 3, 4, 5, 6]) {
      const brains = fitBrainsToTeamCount([], teamCount, true);
      saveEvolutionState(
        {
          version: 1,
          updatedAt: new Date().toISOString(),
          arena: {
            generation: 12,
            mutationRate: 0.16,
            bestFitnessRecord: 880,
            rollingAvgFitness: 620,
            brains: serializeArenaBrains(brains),
            history,
          },
        },
        evoPath
      );

      const loaded = loadEvolutionState(evoPath);
      assert.ok(loaded !== null);
      assert.equal(loaded.arena.brains.length, teamCount * 5);
      assert.equal(loaded.arena.history.length, 250, 'history must be capped at 250 entries');
      assert.equal(loaded.arena.history[0].generation, 61, 'cap must keep latest 250 entries');
      assert.equal(loaded.arena.bestFitnessRecord, 880);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ArenaBrain forward outputs remain strictly inside [-1, 1] and clone/serialize are lossless', () => {
  const brain = new ArenaBrain('sniper', undefined, false);
  const input = new Float64Array(ARENA_NN_INPUTS);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin(i * 1.37) * 5;
  }

  const out = brain.forward(input);
  assert.equal(out.length, ARENA_NN_OUTPUTS);
  for (let i = 0; i < out.length; i++) {
    assert.ok(Number.isFinite(out[i]) && out[i] >= -1 && out[i] <= 1, `output[${i}]=${out[i]} out of [-1,1]`);
  }

  const cloned = brain.clone();
  const roundTripped = deserializeArenaBrains(serializeArenaBrains([brain]))[0];
  assert.deepEqual(Array.from(cloned.weights), Array.from(brain.weights));
  assert.deepEqual(Array.from(roundTripped.weights), Array.from(brain.weights));
  assert.deepEqual(Array.from(roundTripped.forward(input)), Array.from(out));
});

test('evolveArenaSquads preserves role champions, clamps weights and mutationRate, and handles negative/equal fitness', () => {
  const brains = fitBrainsToTeamCount([], 3, false);
  const soldiers = brains.map((brain, idx) => ({
    team: Math.floor(idx / 5),
    role: SQUAD_ROLE_PATTERN[idx % 5],
    brain,
    fitness: idx % 5 === 0 ? 500 : -20, // campeón claro en slot 0 de cada rol
  }));

  const evolved = evolveArenaSquads(soldiers, 400, 0.14, 100);
  assert.equal(evolved.nextBrains.length, brains.length);
  assert.equal(evolved.improved, true);
  assert.equal(evolved.bestFitness, 500);
  assert.ok(evolved.nextMutationRate >= 0.06 && evolved.nextMutationRate <= 0.24);
  for (const b of evolved.nextBrains) {
    for (let i = 0; i < b.weights.length; i++) {
      assert.ok(Number.isFinite(b.weights[i]) && b.weights[i] >= -4 && b.weights[i] <= 4);
    }
  }

  // Fitness idéntico y negativo no debe generar NaN ni salir de límites
  const flatSoldiers = brains.map((brain, idx) => ({
    team: Math.floor(idx / 5),
    role: SQUAD_ROLE_PATTERN[idx % 5],
    brain: brain.clone(),
    fitness: -50,
  }));
  const flatRes = evolveArenaSquads(flatSoldiers, 500, 0.23, 0);
  assert.ok(Number.isFinite(flatRes.bestFitness));
  assert.ok(flatRes.nextMutationRate >= 0.06 && flatRes.nextMutationRate <= 0.24);
});

test('evolutionStats handles empty history, single generation, zero deltas, and ties cleanly', () => {
  const emptySummary = summarizeFitnessHistory([]);
  assert.equal(emptySummary.count, 0);
  assert.equal(emptySummary.avgDeltaPct, 0);
  assert.equal(computePercentDelta(0, 100), 10000);

  const singleSummary = summarizeFitnessHistory([
    { generation: 5, avgFitness: 200, bestFitness: 300, mutationRate: 14 },
  ]);
  assert.equal(singleSummary.count, 1);
  assert.equal(singleSummary.avgDeltaPct, 0);

  const roleAvg = computeRoleAverageFitness([
    { role: 'assault', fitness: 100 },
    { role: 'assault', fitness: 200 },
  ]);
  assert.equal(roleAvg.assault, 150);
  assert.equal(roleAvg.sniper, 0);

  const report = buildTrainingReport({
    stoppedEarly: false,
    startGeneration: 1,
    endGeneration: 10,
    roundsCompleted: 10,
    targetRounds: 10,
    durationMs: 4000,
    initialAvgFitness: 100,
    finalAvgFitness: 150,
    initialBestFitness: 200,
    finalBestFitness: 300,
    initialMutationRate: 14,
    finalMutationRate: 12,
    roleStartAvg: { assault: 100, sniper: 100, medic: 100, cqb: 100 },
    roleEndAvg: { assault: 150, sniper: 140, medic: 160, cqb: 130 },
    roleTotalKills: { assault: 10, sniper: 8, medic: 4, cqb: 12 },
    roleTotalDamage: { assault: 900, sniper: 700, medic: 300, cqb: 1100 },
    squadWins: [5, 5],
    history: [
      { generation: 1, avgFitness: 100, bestFitness: 200, mutationRate: 14 },
      { generation: 10, avgFitness: 150, bestFitness: 300, mutationRate: 12 },
    ],
  });
  assert.equal(report.roundsCompleted, 10);
  assert.equal(report.avgImprovementPct, 50);
  assert.equal(report.squadWins.length, 2);
});
