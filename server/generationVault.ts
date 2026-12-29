import fs from 'node:fs';
import path from 'node:path';
import {
  GenerationSnapshotSummary,
  SoldierRole,
  SQUAD_ROLE_PATTERN,
} from '../shared/types.ts';
import { ARENA_GENOME_SIZE, ArenaBrain } from './arenaNeural.ts';

interface StoredGenerationSnapshot extends GenerationSnapshotSummary {
  /** 5 canonical role brains (one squad archetype) serialized for A/B duels. */
  brains: { role: SoldierRole; weights: number[] }[];
}

interface PersistedVault {
  version: 1;
  updatedAt: string;
  snapshots: StoredGenerationSnapshot[];
}

const MAX_VAULT_SNAPSHOTS = 20;

export function getDefaultGenerationVaultPath(): string {
  return path.resolve(process.cwd(), '.data', 'generation-vault.json');
}

function extractSquadArchetype(brains: ArenaBrain[]): { role: SoldierRole; weights: number[] }[] {
  const out: { role: SoldierRole; weights: number[] }[] = [];
  for (let slot = 0; slot < 5; slot++) {
    const role = SQUAD_ROLE_PATTERN[slot] ?? 'assault';
    const b = brains[slot] ?? new ArenaBrain(role, undefined, true);
    out.push({
      role,
      weights: Array.from(b.weights),
    });
  }
  return out;
}

function expandToTeamBrains(
  archetype: { role: SoldierRole; weights: number[] }[],
  teamCount: number
): ArenaBrain[] {
  const out: ArenaBrain[] = [];
  for (let slot = 0; slot < 5; slot++) {
    const entry = archetype[slot];
    const role = SQUAD_ROLE_PATTERN[slot] ?? entry?.role ?? 'assault';
    if (entry && Array.isArray(entry.weights) && entry.weights.length === ARENA_GENOME_SIZE) {
      out.push(new ArenaBrain(role, new Float64Array(entry.weights), false));
    } else {
      out.push(new ArenaBrain(role, undefined, true));
    }
  }
  // Ensure array length satisfies callers expecting teamCount * 5 if needed
  const total = Math.max(5, teamCount * 5);
  while (out.length < total) {
    const base = out[out.length % 5];
    out.push(base.clone());
  }
  return out;
}

export class GenerationVaultStore {
  private readonly storePath: string;
  private snapshots: StoredGenerationSnapshot[] = [];

  constructor(storePath = getDefaultGenerationVaultPath()) {
    this.storePath = storePath;
    this.load();
    this.ensureRookieSeed();
  }

  private ensureRookieSeed(): void {
    if (this.snapshots.some((s) => s.id === 'rookie_gen_1')) return;
    const rookies = Array.from({ length: 5 }, (_, i) => new ArenaBrain(SQUAD_ROLE_PATTERN[i], undefined, true));
    this.snapshots.unshift({
      id: 'rookie_gen_1',
      label: 'Gen 1 · Novatos',
      generation: 1,
      bestFitness: 0,
      avgFitness: 0,
      mutationRate: 14,
      savedAt: new Date().toISOString(),
      source: 'rookie',
      brains: extractSquadArchetype(rookies),
    });
    this.save();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as Partial<PersistedVault>;
      if (!raw || raw.version !== 1 || !Array.isArray(raw.snapshots)) return;
      this.snapshots = raw.snapshots.filter(
        (s) =>
          s &&
          typeof s.id === 'string' &&
          typeof s.label === 'string' &&
          Array.isArray(s.brains) &&
          s.brains.length === 5 &&
          s.brains.every(
            (b) =>
              b &&
              Array.isArray(b.weights) &&
              b.weights.length === ARENA_GENOME_SIZE &&
              b.weights.every((w) => typeof w === 'number' && Number.isFinite(w))
          )
      );
    } catch (err) {
      console.warn('No se pudo leer generation-vault.json, reiniciando bóveda:', err instanceof Error ? err.message : String(err));
      this.snapshots = [];
    }
  }

  private save(): void {
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const payload: PersistedVault = {
        version: 1,
        updatedAt: new Date().toISOString(),
        snapshots: this.snapshots,
      };
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, this.storePath);
    } catch (err) {
      console.warn('Error guardando generation-vault.json:', err instanceof Error ? err.message : String(err));
    }
  }

  public listSummaries(): GenerationSnapshotSummary[] {
    return this.snapshots.map(({ brains: _omit, ...summary }) => summary);
  }

  public recordSnapshot(params: {
    generation: number;
    bestFitness: number;
    avgFitness: number;
    mutationRatePct: number;
    brains: ArenaBrain[];
    source: 'milestone' | 'record' | 'manual';
    customLabel?: string;
  }): GenerationSnapshotSummary {
    const id =
      params.source === 'record'
        ? `record_gen_${params.generation}`
        : params.source === 'milestone'
          ? `milestone_gen_${params.generation}`
          : `manual_gen_${params.generation}_${Date.now().toString(36)}`;

    const existing = this.snapshots.find((s) => s.id === id);
    const label =
      params.customLabel?.trim().slice(0, 32) ||
      (params.source === 'record'
        ? `Gen ${params.generation} · Récord (${Math.round(params.bestFitness)})`
        : params.source === 'milestone'
          ? `Gen ${params.generation} · Hito`
          : `Gen ${params.generation} · Manual`);

    const entry: StoredGenerationSnapshot = {
      id,
      label,
      generation: Math.max(1, Math.round(params.generation)),
      bestFitness: Math.round(params.bestFitness),
      avgFitness: Math.round(params.avgFitness),
      mutationRate: Math.round(params.mutationRatePct),
      savedAt: new Date().toISOString(),
      source: params.source,
      brains: extractSquadArchetype(params.brains),
    };

    if (existing) {
      const idx = this.snapshots.indexOf(existing);
      this.snapshots[idx] = entry;
    } else {
      this.snapshots.push(entry);
    }

    // Keep rookie_gen_1 pinned + latest/best up to MAX_VAULT_SNAPSHOTS
    if (this.snapshots.length > MAX_VAULT_SNAPSHOTS) {
      const rookie = this.snapshots.find((s) => s.id === 'rookie_gen_1');
      const rest = this.snapshots.filter((s) => s.id !== 'rookie_gen_1').slice(-(MAX_VAULT_SNAPSHOTS - (rookie ? 1 : 0)));
      this.snapshots = rookie ? [rookie, ...rest] : rest;
    }

    this.save();
    const { brains: _omit, ...summary } = entry;
    return summary;
  }

  public getSnapshot(id: string): GenerationSnapshotSummary | null {
    const found = this.snapshots.find((s) => s.id === id);
    if (!found) return null;
    const { brains: _omit, ...summary } = found;
    return summary;
  }

  public getDuelBrains(snapshotAId: string, snapshotBId: string): {
    labelA: string;
    labelB: string;
    brains: ArenaBrain[];
  } | null {
    const a = this.snapshots.find((s) => s.id === snapshotAId);
    const b = this.snapshots.find((s) => s.id === snapshotBId);
    if (!a || !b) return null;
    const teamA = expandToTeamBrains(a.brains, 1);
    const teamB = expandToTeamBrains(b.brains, 1);
    return {
      labelA: a.label,
      labelB: b.label,
      brains: [...teamA, ...teamB],
    };
  }
}
