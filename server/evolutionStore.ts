import fs from 'node:fs';
import path from 'node:path';
import {
  FitnessHistoryPoint,
  SoldierRole,
  SQUAD_ROLE_PATTERN,
} from '../shared/types.ts';
import { ARENA_GENOME_SIZE, ArenaBrain } from './arenaNeural.ts';

export interface PersistedArenaEvolution {
  generation: number;
  mutationRate: number;
  bestFitnessRecord: number;
  rollingAvgFitness: number;
  brains: { role: SoldierRole; weights: number[] }[];
  history: FitnessHistoryPoint[];
}

export interface PersistedEvolutionState {
  version: 1;
  updatedAt: string;
  arena: PersistedArenaEvolution;
}

const VALID_ROLES = new Set<SoldierRole>(['assault', 'sniper', 'medic', 'cqb']);

export function getDefaultEvolutionStorePath(): string {
  return path.resolve(process.cwd(), '.data', 'evolution-state.json');
}

function isFiniteNumberArray(arr: unknown, expectedLength: number): arr is number[] {
  return (
    Array.isArray(arr) &&
    arr.length === expectedLength &&
    arr.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

function sanitizeHistory(raw: unknown): FitnessHistoryPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: FitnessHistoryPoint[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof item.generation === 'number' &&
      Number.isFinite(item.generation) &&
      typeof item.avgFitness === 'number' &&
      Number.isFinite(item.avgFitness) &&
      typeof item.bestFitness === 'number' &&
      Number.isFinite(item.bestFitness) &&
      typeof item.mutationRate === 'number' &&
      Number.isFinite(item.mutationRate)
    ) {
      out.push({
        generation: Math.max(1, Math.round(item.generation)),
        avgFitness: Math.round(item.avgFitness),
        bestFitness: Math.round(item.bestFitness),
        mutationRate: Math.round(item.mutationRate),
      });
    }
  }
  return out.slice(-250);
}

/**
 * Loads arena evolution state cleanly, tolerating legacy files that included a `race` section
 * or outdated genome sizes (resetting incompatible arena weights cleanly to gen 1).
 */
export function loadEvolutionState(
  storePath = getDefaultEvolutionStorePath()
): PersistedEvolutionState | null {
  try {
    if (!fs.existsSync(storePath)) return null;
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1) {
      return null;
    }

    const arenaRaw = parsed.arena;
    const arenaBrains = Array.isArray(arenaRaw?.brains) ? arenaRaw.brains : [];
    const arenaValid =
      arenaRaw &&
      arenaBrains.length >= 10 &&
      arenaBrains.length <= 30 &&
      arenaBrains.length % 5 === 0 &&
      arenaBrains.every(
        (entry: unknown) =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          VALID_ROLES.has((entry as { role: SoldierRole }).role) &&
          isFiniteNumberArray((entry as { weights: unknown }).weights, ARENA_GENOME_SIZE)
      );

    if (!arenaValid) {
      return {
        version: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        arena: {
          generation: 1,
          mutationRate: 0.14,
          bestFitnessRecord: 0,
          rollingAvgFitness: 0,
          brains: serializeArenaBrains(
            Array.from(
              { length: 15 },
              (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5] ?? 'assault', undefined, true)
            )
          ),
          history: [],
        },
      };
    }

    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      arena: {
        generation: Math.max(1, Math.round(Number(arenaRaw.generation) || 1)),
        mutationRate: Math.max(0.06, Math.min(0.28, Number(arenaRaw.mutationRate) || 0.14)),
        bestFitnessRecord: Math.max(0, Number(arenaRaw.bestFitnessRecord) || 0),
        rollingAvgFitness: Math.max(0, Number(arenaRaw.rollingAvgFitness) || 0),
        brains: arenaBrains.map((entry: { role: SoldierRole; weights: number[] }, idx: number) => ({
          role: SQUAD_ROLE_PATTERN[idx % 5] ?? entry.role,
          weights: entry.weights,
        })),
        history: sanitizeHistory(arenaRaw.history),
      },
    };
  } catch {
    return null;
  }
}

export function saveEvolutionState(
  state: PersistedEvolutionState,
  storePath = getDefaultEvolutionStorePath()
): void {
  try {
    const dir = path.dirname(storePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${storePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
    fs.renameSync(tmpPath, storePath);
  } catch (err) {
    console.error('Error guardando evolución neuronal en disco:', err);
  }
}

export function serializeArenaBrains(
  brains: ArenaBrain[]
): { role: SoldierRole; weights: number[] }[] {
  return brains.map((b) => ({
    role: b.role,
    weights: Array.from(b.weights),
  }));
}

export function deserializeArenaBrains(
  serialized: { role: SoldierRole; weights: number[] }[]
): ArenaBrain[] {
  return serialized.map((entry, idx) => {
    const role = SQUAD_ROLE_PATTERN[idx % 5] ?? entry.role;
    return new ArenaBrain(role, new Float64Array(entry.weights), false);
  });
}
