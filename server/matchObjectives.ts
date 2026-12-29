import {
  ArenaMapData,
  BombObjectiveSnapshot,
  CaptureZoneSnapshot,
  clampTeamCount,
  LiveOddsSnapshot,
  MatchMode,
  MatchObjectiveState,
  TeamLiveOdds,
  TournamentBracket,
  TournamentMatch,
  WEAPON_CATALOG,
  WeaponClass,
  WeaponId,
} from '../shared/types.ts';
import { ArenaNavGrid } from './arenaNav.ts';

export const DOMINATION_TARGET_SCORE = 100;
export const BOMB_FUSE_SECONDS = 18;
export const BOMB_DEFUSE_SECONDS = 3.2;

export function createCaptureZonesForMap(map: ArenaMapData, navGrid?: ArenaNavGrid): CaptureZoneSnapshot[] {
  const cx = map.width * 0.5;
  const cy = map.height * 0.5;
  const rawSpots = [
    { id: 0, label: 'A', x: map.width * 0.28, y: map.height * 0.36 },
    { id: 1, label: 'B', x: cx, y: cy },
    { id: 2, label: 'C', x: map.width * 0.72, y: map.height * 0.64 },
  ];
  const grid = navGrid ?? new ArenaNavGrid(map);
  return rawSpots.map((spot) => {
    const cell = grid.worldToCell(spot.x, spot.y);
    const walkable = grid.findNearestWalkable(cell.c, cell.r);
    const pt = walkable ? grid.cellToWorld(walkable.c, walkable.r) : { x: spot.x, y: spot.y };
    return {
      id: spot.id,
      label: spot.label,
      x: Math.round(pt.x),
      y: Math.round(pt.y),
      radius: 82,
      ownerTeam: -1,
      progress: 0,
      capturingTeam: -1,
      contested: false,
    };
  });
}

export function createBombObjectiveForMap(
  map: ArenaMapData,
  attackerTeam = 0,
  defenderTeam = 1,
  navGrid?: ArenaNavGrid
): BombObjectiveSnapshot {
  const grid = navGrid ?? new ArenaNavGrid(map);
  const place = (rx: number, ry: number) => {
    const c = grid.worldToCell(rx, ry);
    const w = grid.findNearestWalkable(c.c, c.r);
    const pt = w ? grid.cellToWorld(w.c, w.r) : { x: rx, y: ry };
    return { x: Math.round(pt.x), y: Math.round(pt.y) };
  };
  const siteA = place(map.width * 0.62, map.height * 0.32);
  const siteB = place(map.width * 0.62, map.height * 0.68);
  const atkSpawn = map.teamSpawns[attackerTeam]?.[0] ?? place(map.width * 0.2, map.height * 0.5);
  return {
    phase: 'idle',
    attackerTeam,
    defenderTeam,
    carrierId: -1,
    x: Math.round(atkSpawn.x),
    y: Math.round(atkSpawn.y),
    siteLabel: '',
    timer: BOMB_FUSE_SECONDS,
    maxTimer: BOMB_FUSE_SECONDS,
    defuseProgress: 0,
    sites: [
      { label: 'A', x: siteA.x, y: siteA.y, radius: 68 },
      { label: 'B', x: siteB.x, y: siteB.y, radius: 68 },
    ],
  };
}

export function createInitialObjectives(
  mode: MatchMode,
  map: ArenaMapData,
  teamCount: number,
  navGrid?: ArenaNavGrid
): MatchObjectiveState {
  const safeTeams = clampTeamCount(teamCount);
  return {
    mode,
    targetScore: mode === 'domination' ? DOMINATION_TARGET_SCORE : 0,
    teamScores: new Array(safeTeams).fill(0),
    zones: mode === 'domination' ? createCaptureZonesForMap(map, navGrid) : [],
    bomb: mode === 'demolition' ? createBombObjectiveForMap(map, 0, 1, navGrid) : null,
    firstBloodTeam: -1,
    firstBloodSoldierId: -1,
  };
}

// ===== Torneo eliminatorio (2..6 equipos con BYE automáticos) =====
export function buildTournamentBracket(teamCountRaw: number): TournamentBracket {
  const totalTeams = clampTeamCount(teamCountRaw);
  const bracketSize = totalTeams <= 2 ? 2 : totalTeams <= 4 ? 4 : 8;
  const totalRounds = Math.log2(bracketSize);
  const seeds: number[] = [];
  for (let i = 0; i < totalTeams; i++) seeds.push(i);
  while (seeds.length < bracketSize) seeds.push(-1);

  // Pair top vs bottom (BYEs cleanly distributed to top seeds)
  const matches: TournamentMatch[] = [];
  let round1Count = bracketSize / 2;
  for (let s = 0; s < round1Count; s++) {
    const teamA = seeds[s];
    const teamB = seeds[bracketSize - 1 - s];
    const isBye = teamA >= 0 && teamB < 0;
    const isDoubleEmpty = teamA < 0 && teamB < 0;
    matches.push({
      matchId: `r1_m${s}`,
      round: 1,
      slot: s,
      teamA,
      teamB,
      winnerTeam: isBye ? teamA : -1,
      status: isBye || isDoubleEmpty ? 'bye' : 'pending',
    });
  }

  for (let r = 2; r <= totalRounds; r++) {
    const count = bracketSize / Math.pow(2, r);
    for (let s = 0; s < count; s++) {
      matches.push({
        matchId: `r${r}_m${s}`,
        round: r,
        slot: s,
        teamA: -1,
        teamB: -1,
        winnerTeam: -1,
        status: 'pending',
      });
    }
  }

  // Propagate BYE winners into round 2
  propagateBracketWinners(matches);
  const firstPending = matches.find((m) => m.status === 'pending' && m.teamA >= 0 && m.teamB >= 0) ?? null;
  if (firstPending) firstPending.status = 'active';

  return {
    active: true,
    totalTeams,
    currentRound: firstPending?.round ?? 1,
    activeMatchId: firstPending?.matchId ?? null,
    championTeam: -1,
    matches,
  };
}

function propagateBracketWinners(matches: TournamentMatch[]): void {
  const maxRound = Math.max(...matches.map((m) => m.round));
  for (let r = 1; r < maxRound; r++) {
    const roundMatches = matches.filter((m) => m.round === r).sort((a, b) => a.slot - b.slot);
    for (const m of roundMatches) {
      if (m.winnerTeam < 0) continue;
      const nextSlot = Math.floor(m.slot / 2);
      const next = matches.find((nm) => nm.round === r + 1 && nm.slot === nextSlot);
      if (!next) continue;
      if (m.slot % 2 === 0) next.teamA = m.winnerTeam;
      else next.teamB = m.winnerTeam;
    }
  }
}

export function advanceTournamentBracket(
  bracket: TournamentBracket,
  winnerTeam: number
): TournamentBracket {
  const nextMatches = bracket.matches.map((m) => ({ ...m }));
  const active = nextMatches.find((m) => m.matchId === bracket.activeMatchId);
  if (active) {
    active.winnerTeam = winnerTeam;
    active.status = 'done';
  }
  propagateBracketWinners(nextMatches);

  const maxRound = Math.max(...nextMatches.map((m) => m.round));
  const finalMatch = nextMatches.find((m) => m.round === maxRound && m.slot === 0);
  if (finalMatch && finalMatch.winnerTeam >= 0) {
    return {
      ...bracket,
      active: false,
      activeMatchId: null,
      currentRound: maxRound,
      championTeam: finalMatch.winnerTeam,
      matches: nextMatches,
    };
  }

  const nextPending =
    nextMatches
      .sort((a, b) => a.round - b.round || a.slot - b.slot)
      .find((m) => m.status === 'pending' && m.teamA >= 0 && m.teamB >= 0) ?? null;
  if (nextPending) {
    nextPending.status = 'active';
  }

  return {
    ...bracket,
    active: nextPending !== null,
    activeMatchId: nextPending?.matchId ?? null,
    currentRound: nextPending?.round ?? maxRound,
    championTeam: -1,
    matches: nextMatches,
  };
}

// ===== Cuotas dinámicas híbridas en vivo =====
export interface SoldierOddsInput {
  team: number;
  alive: boolean;
  downed: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  weaponId: WeaponId;
}

export function computeLiveOdds(params: {
  soldiers: SoldierOddsInput[];
  teamCount: number;
  pools: number[];
  objectives?: MatchObjectiveState | null;
  previous?: LiveOddsSnapshot | null;
  phase: 'LOBBY' | 'RACING' | 'FINISHED';
}): LiveOddsSnapshot {
  const { soldiers, teamCount, pools, objectives, previous, phase } = params;
  const safeTeams = clampTeamCount(teamCount);
  const strength = new Array(safeTeams).fill(0);

  for (const s of soldiers) {
    if (s.team < 0 || s.team >= safeTeams) continue;
    if (!s.alive) continue;
    const hpRatio = Math.max(0, s.hp / Math.max(1, s.maxHp));
    const armorBonus = Math.min(0.25, s.armor / 400);
    strength[s.team] += s.downed ? 0.18 : 0.65 + hpRatio * 0.85 + armorBonus;
  }

  if (objectives?.mode === 'domination') {
    const target = Math.max(1, objectives.targetScore);
    for (let t = 0; t < safeTeams; t++) {
      const scoreBonus = ((objectives.teamScores[t] ?? 0) / target) * 2.8;
      strength[t] += scoreBonus;
    }
    for (const z of objectives.zones) {
      if (z.ownerTeam >= 0 && z.ownerTeam < safeTeams) {
        strength[z.ownerTeam] += 0.65;
      }
    }
  } else if (objectives?.mode === 'demolition' && objectives.bomb) {
    if (objectives.bomb.phase === 'planted') {
      const urgency = 1 - Math.max(0, objectives.bomb.timer / Math.max(1, objectives.bomb.maxTimer));
      strength[objectives.bomb.attackerTeam] += 1.4 + urgency * 2.2;
    } else if (objectives.bomb.phase === 'defused') {
      strength[objectives.bomb.defenderTeam] += 99;
    } else if (objectives.bomb.phase === 'detonated') {
      strength[objectives.bomb.attackerTeam] += 99;
    }
  }

  const totalPool = pools.reduce((acc, v) => acc + (v || 0), 0);
  const totalStrength = strength.reduce((acc, v) => acc + v, 0);

  const probs: number[] = [];
  for (let t = 0; t < safeTeams; t++) {
    const modelProb = totalStrength > 0 ? strength[t] / totalStrength : 1 / safeTeams;
    const poolProb = totalPool > 0 ? (pools[t] || 0) / totalPool : 1 / safeTeams;
    const blended = phase === 'LOBBY'
      ? totalPool > 0 ? 0.65 * modelProb + 0.35 * poolProb : modelProb
      : 0.82 * modelProb + 0.18 * poolProb;
    probs.push(Math.max(0.02, Math.min(0.98, blended)));
  }

  const normSum = probs.reduce((acc, v) => acc + v, 0) || 1;
  const teams: TeamLiveOdds[] = probs.map((pRaw, team) => {
    const prob = pRaw / normSum;
    // Margen mínimo 4% para estabilidad de casa
    const odds = Math.max(1.08, Math.min(18, Math.round((0.96 / Math.max(0.05, prob)) * 100) / 100));
    const prevOdds = previous?.teams.find((pt) => pt.team === team)?.odds;
    const trend: 'up' | 'down' | 'flat' =
      prevOdds === undefined || Math.abs(odds - prevOdds) < 0.04
        ? 'flat'
        : odds > prevOdds
          ? 'up'
          : 'down';
    return { team, probability: Math.round(prob * 1000) / 1000, odds, trend };
  });

  const maxProb = Math.max(...teams.map((t) => t.probability));
  const bombUrgent = Boolean(
    objectives?.bomb?.phase === 'planted' && objectives.bomb.timer < 5
  );
  const locked = phase === 'FINISHED' || maxProb >= 0.94 || bombUrgent;
  const lockReason =
    phase === 'FINISHED'
      ? 'Ronda finalizada'
      : bombUrgent
        ? 'Bomba crítica (<5s)'
        : maxProb >= 0.94
          ? 'Ventaja decisiva'
          : undefined;

  // Cuotas por clase de arma (según presencia actual de soldados vivos)
  const classCounts: Record<string, number> = {};
  let aliveTotal = 0;
  for (const s of soldiers) {
    if (!s.alive) continue;
    aliveTotal++;
    const wc: WeaponClass = WEAPON_CATALOG[s.weaponId]?.weaponClass ?? 'carbine';
    classCounts[wc] = (classCounts[wc] ?? 0) + 1;
  }
  const weaponClassOdds: Record<string, number> = {};
  for (const wc of ['carbine', 'rifle', 'smg', 'shotgun', 'sniper', 'dmr', 'lmg', 'launcher'] as WeaponClass[]) {
    const share = aliveTotal > 0 ? Math.max(0.06, (classCounts[wc] ?? 0.4) / aliveTotal) : 0.14;
    weaponClassOdds[wc] = Math.max(1.25, Math.min(12, Math.round((0.92 / share) * 100) / 100));
  }

  return {
    locked,
    ...(lockReason ? { lockReason } : {}),
    teams,
    firstBloodOpen: (objectives?.firstBloodTeam ?? -1) < 0 && phase !== 'FINISHED',
    weaponClassOdds,
    updatedAt: Date.now(),
  };
}
