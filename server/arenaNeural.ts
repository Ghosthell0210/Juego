import { clampTeamCount, DEFAULT_TEAM_COUNT, SoldierRole, SQUAD_ROLE_PATTERN } from '../shared/types.ts';

/**
 * EvoArena — Red Neuronal Especializada por Rol (Zero-Dependency)
 * Arquitectura: 20 Entradas -> 14 Neuronas Ocultas (tanh) -> 8 Salidas (tanh)
 * Entradas:
 *   0..3: 4 sensores de obstáculos/muros
 *   4..6: distancia enemigo, ángulo relativo enemigo, línea de visión (1 / -1)
 *   7..8: distancia a cobertura cercana, ángulo relativo a cobertura
 *   9..11: HP normalizada, ángulo a aliado herido/centro, distancia normalizada a zona segura
 *   12..17: munición normalizada, recargando, agachado, granadas disponibles, amenaza de granada entrante, enemigo agachado/cubierto
 *   18..19: peligro de ataque aéreo entrante, proximidad de dron enemigo
 * Salidas:
 *   0: avance (-1..1)
 *   1: strafe (-1..1)
 *   2: giroPunteria (-1..1)
 *   3: disparo / acción principal (-1..1)
 *   4: usarMira / apuntado preciso (> 0.1)
 *   5: agacharse (> 0.18)
 *   6: saltar / sortear obstáculo (> 0.55)
 *   7: granada táctica (> 0.35 lanza granada; < -0.45 recarga táctica)
 */

export const ARENA_NN_INPUTS = 20;
export const ARENA_NN_HIDDEN = 14;
export const ARENA_NN_OUTPUTS = 8;
export const ARENA_GENOME_SIZE =
  ARENA_NN_INPUTS * ARENA_NN_HIDDEN +
  ARENA_NN_HIDDEN +
  ARENA_NN_HIDDEN * ARENA_NN_OUTPUTS +
  ARENA_NN_OUTPUTS; // 280 + 14 + 112 + 8 = 414

export class ArenaBrain {
  public readonly weights: Float64Array;
  public readonly role: SoldierRole;
  private readonly hiddenBuffer: Float64Array;
  private readonly outputBuffer: Float64Array;

  constructor(role: SoldierRole, weights?: Float64Array, isRookie = false) {
    this.role = role;
    this.weights = weights ? new Float64Array(weights) : new Float64Array(ARENA_GENOME_SIZE);
    this.hiddenBuffer = new Float64Array(ARENA_NN_HIDDEN);
    this.outputBuffer = new Float64Array(ARENA_NN_OUTPUTS);
    if (!weights) {
      this.randomize(isRookie);
    }
  }

  public randomize(isRookie = false): void {
    const scaleIH = Math.sqrt(2 / (ARENA_NN_INPUTS + ARENA_NN_HIDDEN)) * (isRookie ? 1.0 : 1.45);
    const scaleHO = Math.sqrt(2 / (ARENA_NN_HIDDEN + ARENA_NN_OUTPUTS)) * (isRookie ? 1.0 : 1.45);
    let idx = 0;

    for (let i = 0; i < ARENA_NN_INPUTS * ARENA_NN_HIDDEN; i++) {
      this.weights[idx++] = (Math.random() * 2 - 1) * scaleIH;
    }
    for (let h = 0; h < ARENA_NN_HIDDEN; h++) {
      this.weights[idx++] = (Math.random() * 2 - 1) * (isRookie ? 0.5 : 0.35);
    }
    for (let i = 0; i < ARENA_NN_HIDDEN * ARENA_NN_OUTPUTS; i++) {
      this.weights[idx++] = (Math.random() * 2 - 1) * scaleHO;
    }

    if (isRookie) {
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // avance sin sesgo
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // strafe
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // giro
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // disparo aleatorio
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // mira ADS
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // agacharse
      this.weights[idx++] = -0.3 + (Math.random() * 2 - 1) * 0.2; // salto esporádico
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.25; // granada / recarga
    } else {
      const forwardBias =
        this.role === 'cqb' ? 0.52 : this.role === 'sniper' ? 0.08 : 0.3;
      this.weights[idx++] = forwardBias + (Math.random() - 0.5) * 0.24; // avance
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.25; // strafe
      this.weights[idx++] = (Math.random() * 2 - 1) * 0.2; // giro de puntería
      this.weights[idx++] = 0.28 + Math.random() * 0.28; // disparo
      this.weights[idx++] =
        (this.role === 'sniper' ? 0.35 : 0.12) + (Math.random() - 0.5) * 0.22; // mira ADS
      this.weights[idx++] =
        (this.role === 'sniper' ? 0.18 : -0.05) + (Math.random() - 0.5) * 0.25; // agacharse
      this.weights[idx++] = -0.25 + (Math.random() - 0.5) * 0.25; // salto táctico
      this.weights[idx++] = (Math.random() - 0.45) * 0.3; // granada / recarga táctica
    }
  }

  public forward(inputs: Float64Array): Float64Array {
    const w = this.weights;
    const hBuf = this.hiddenBuffer;
    const oBuf = this.outputBuffer;

    const biasHOffset = ARENA_NN_INPUTS * ARENA_NN_HIDDEN;
    const weightHOOffset = biasHOffset + ARENA_NN_HIDDEN;
    const biasOOffset = weightHOOffset + ARENA_NN_HIDDEN * ARENA_NN_OUTPUTS;

    for (let h = 0; h < ARENA_NN_HIDDEN; h++) {
      let sum = w[biasHOffset + h];
      const rowOffset = h * ARENA_NN_INPUTS;
      for (let i = 0; i < ARENA_NN_INPUTS; i++) {
        sum += inputs[i] * w[rowOffset + i];
      }
      hBuf[h] = Math.tanh(sum);
    }

    for (let o = 0; o < ARENA_NN_OUTPUTS; o++) {
      let sum = w[biasOOffset + o];
      const rowOffset = weightHOOffset + o * ARENA_NN_HIDDEN;
      for (let h = 0; h < ARENA_NN_HIDDEN; h++) {
        sum += hBuf[h] * w[rowOffset + h];
      }
      oBuf[o] = Math.tanh(sum);
    }

    return oBuf;
  }

  public clone(): ArenaBrain {
    return new ArenaBrain(this.role, this.weights);
  }
}

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export interface ArenaEvolutionSoldier {
  team: number;
  role: SoldierRole;
  brain: ArenaBrain;
  fitness: number;
}

export interface ArenaEvolutionResult {
  nextBrains: ArenaBrain[];
  nextMutationRate: number;
  improved: boolean;
  bestFitness: number;
  nextRollingAvg: number;
}

/**
 * Neuroevolución por especialidad de rol con elitismo reforzado:
 * Mantiene intacto al campeón de cada rol, realiza ajuste fino en el segundo mejor,
 * y usa un promedio móvil de fitness para regular la mutación sin destruir lo aprendido.
 */
export function evolveArenaSquads(
  soldiers: ArenaEvolutionSoldier[],
  previousBestFitness: number,
  currentMutationRate: number,
  previousRollingAvg = 0
): ArenaEvolutionResult {
  const bestFitness = Math.max(0, ...soldiers.map((s) => s.fitness));
  const avgFitness =
    soldiers.length > 0
      ? soldiers.reduce((acc, s) => acc + s.fitness, 0) / soldiers.length
      : 0;
  const baselineAvg = previousRollingAvg > 0 ? previousRollingAvg : avgFitness * 0.94;
  const improved =
    avgFitness > baselineAvg + 8 || bestFitness > previousBestFitness + 25;
  const nextRollingAvg =
    previousRollingAvg > 0 ? previousRollingAvg * 0.82 + avgFitness * 0.18 : avgFitness;

  const nextMutationRate = improved
    ? Math.max(0.06, currentMutationRate * 0.91)
    : Math.min(0.24, currentMutationRate + 0.014);

  const mutationSigma = improved ? 0.11 : 0.135 + (nextMutationRate - 0.06) * 0.62;

  // Agrupar por rol ordenados por fitness descendente
  const byRole = new Map<SoldierRole, ArenaEvolutionSoldier[]>();
  for (const s of soldiers) {
    let arr = byRole.get(s.role);
    if (!arr) {
      arr = [];
      byRole.set(s.role, arr);
    }
    arr.push(s);
  }
  for (const arr of byRole.values()) {
    arr.sort((a, b) => b.fitness - a.fitness);
  }

  const roleSlotIndex = new Map<SoldierRole, number>();
  const nextBrains: ArenaBrain[] = [];

  for (let i = 0; i < soldiers.length; i++) {
    const slot = soldiers[i];
    const pool = byRole.get(slot.role) || [slot];
    const used = roleSlotIndex.get(slot.role) || 0;
    roleSlotIndex.set(slot.role, used + 1);

    // Plaza 0 de cada rol: el campeón pasa exactamente intacto
    if (used === 0 && pool.length > 0) {
      nextBrains.push(pool[0].brain.clone());
      continue;
    }

    // Plaza 1 de cada rol: ajuste fino conservador alrededor del mejor o segundo mejor
    const isFineTune = used === 1;
    const p1 = isFineTune
      ? pool[0].brain
      : pool[Math.min(pool.length - 1, Math.floor(Math.pow(Math.random(), 2.15) * pool.length))].brain;
    const p2 = isFineTune
      ? (pool[1]?.brain ?? pool[0].brain)
      : pool[Math.min(pool.length - 1, Math.floor(Math.pow(Math.random(), 2.0) * pool.length))].brain;

    const childWeights = new Float64Array(ARENA_GENOME_SIZE);
    const localMutRate = isFineTune ? nextMutationRate * 0.42 : nextMutationRate;
    const localSigma = isFineTune ? mutationSigma * 0.36 : mutationSigma;

    for (let g = 0; g < ARENA_GENOME_SIZE; g++) {
      let gene = Math.random() < 0.68 ? p1.weights[g] : p2.weights[g];
      if (Math.random() < 0.22) {
        gene = (p1.weights[g] + p2.weights[g]) * 0.5;
      }
      if (Math.random() < localMutRate) {
        gene += gaussianRandom() * localSigma;
      }
      childWeights[g] = Math.max(-4.0, Math.min(4.0, gene));
    }

    nextBrains.push(new ArenaBrain(slot.role, childWeights));
  }

  return {
    nextBrains,
    nextMutationRate,
    improved,
    bestFitness: Math.max(previousBestFitness, bestFitness),
    nextRollingAvg,
  };
}

export function fitBrainsToTeamCount(
  brains: ArenaBrain[],
  teamCount = DEFAULT_TEAM_COUNT,
  isRookie = false
): ArenaBrain[] {
  const teams = clampTeamCount(teamCount);
  const targetCount = teams * 5;
  const byRole = new Map<SoldierRole, ArenaBrain[]>();
  for (let i = 0; i < brains.length; i++) {
    const b = brains[i];
    let arr = byRole.get(b.role);
    if (!arr) {
      arr = [];
      byRole.set(b.role, arr);
    }
    arr.push(b);
  }
  const usedByRole = new Map<SoldierRole, number>();
  const out: ArenaBrain[] = [];
  for (let i = 0; i < targetCount; i++) {
    const role = SQUAD_ROLE_PATTERN[i % 5] ?? 'assault';
    const pool = byRole.get(role);
    const used = usedByRole.get(role) || 0;
    usedByRole.set(role, used + 1);
    if (pool && pool.length > 0) {
      out.push(pool[used % pool.length].clone());
    } else {
      out.push(new ArenaBrain(role, undefined, isRookie));
    }
  }
  return out;
}
