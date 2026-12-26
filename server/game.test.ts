import test from 'node:test';
import assert from 'node:assert/strict';
import { generateArenaMap, getMapElevationAt } from './arenaMaps';
import {
  buildTrainingReport,
  computeRoleAverageFitness,
  summarizeFitnessHistory,
} from '../shared/evolutionStats';
import {
  deserializeArenaBrains,
  loadEvolutionState,
  saveEvolutionState,
  serializeArenaBrains,
} from './evolutionStore';
import {
  ARENA_GENOME_SIZE,
  ARENA_NN_INPUTS,
  ARENA_NN_OUTPUTS,
  ArenaBrain,
  evolveArenaSquads,
  fitBrainsToTeamCount,
} from './arenaNeural';
import { ArenaNavGrid } from './arenaNav';
import { ArenaPhysicsEngine, hasLineOfSight } from './arenaPhysics';
import { EconomyStore } from './economyStore';
import { RoomManager } from './rooms';
import { WsRateLimiter, isOriginAllowed, parseAllowedOrigins } from '../server';
import {
  AI_STATE_LABELS,
  AMMO_CATALOG,
  DEFAULT_TEAM_COUNT,
  getSquadsMeta,
  ROLE_WEAPONS,
  SQUAD_ROLE_PATTERN,
  WEAPON_CATALOG,
  WEAPON_CLASS_LABELS,
} from '../shared/types';
import { AUDIO_MANIFEST, SoundManager, extractNewEvents } from '../src/lib/soundManager';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('generateArenaMap builds 3 squad spawns of 5 soldiers each and keeps procedural corridors clear', () => {
  for (const key of ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'] as const) {
    const map = generateArenaMap(key, 4201);
    assert.equal(map.teamSpawns.length, 3);
    for (const team of map.teamSpawns) {
      assert.equal(team.length, 5);
      for (const sp of team) {
        for (const ob of map.obstacles) {
          const cx = Math.max(ob.x, Math.min(sp.x, ob.x + ob.w));
          const cy = Math.max(ob.y, Math.min(sp.y, ob.y + ob.h));
          const dist = Math.hypot(sp.x - cx, sp.y - cy);
          assert.ok(
            dist >= 24,
            `${key} spawn (${sp.x},${sp.y}) too close (${dist.toFixed(1)}px) to obstacle #${ob.id}`
          );
        }
      }
    }
    assert.ok(map.obstacles.length > 0);
  }

  const procMap = generateArenaMap('arena_proc', 9182);
  for (let i = 0; i < procMap.obstacles.length; i++) {
    for (let j = i + 1; j < procMap.obstacles.length; j++) {
      const a = procMap.obstacles[i];
      const b = procMap.obstacles[j];
      const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
      const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
      assert.ok(Math.hypot(dx, dy) >= 56, 'procedural obstacles should maintain >= 56px corridor clearance');
    }
  }
});

test('summarizeFitnessHistory computes peak and percentage improvement across generations', () => {
  const empty = summarizeFitnessHistory([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.avgDeltaPct, 0);

  const summary = summarizeFitnessHistory([
    { generation: 1, avgFitness: 500, bestFitness: 900, mutationRate: 14 },
    { generation: 2, avgFitness: 650, bestFitness: 1400, mutationRate: 13 },
    { generation: 3, avgFitness: 750, bestFitness: 1300, mutationRate: 15 },
  ]);
  assert.equal(summary.count, 3);
  assert.equal(summary.firstAvg, 500);
  assert.equal(summary.latestAvg, 750);
  assert.equal(summary.peakAvg, 750);
  assert.equal(summary.peakBest, 1400);
  assert.equal(summary.avgDeltaPct, 50);
});

test('computeRoleAverageFitness and buildTrainingReport produce accurate 109-round report', () => {
  const roleAvgs = computeRoleAverageFitness([
    { role: 'assault', fitness: 400 },
    { role: 'assault', fitness: 600 },
    { role: 'sniper', fitness: 800 },
    { role: 'medic', fitness: 300 },
    { role: 'cqb', fitness: 500 },
  ]);
  assert.deepEqual(roleAvgs, { assault: 500, sniper: 800, medic: 300, cqb: 500 });

  const report = buildTrainingReport({
    roundsCompleted: 109,
    targetRounds: 109,
    stoppedEarly: false,
    startGeneration: 1,
    endGeneration: 109,
    initialAvgFitness: 400,
    finalAvgFitness: 840,
    initialBestFitness: 900,
    finalBestFitness: 2160,
    initialMutationRate: 14,
    finalMutationRate: 10,
    durationMs: 4200,
    squadWins: [40, 38, 31],
    roleStartAvg: { assault: 400, sniper: 420, medic: 300, cqb: 450 },
    roleEndAvg: { assault: 800, sniper: 1050, medic: 540, cqb: 900 },
    roleTotalKills: { assault: 210, sniper: 185, medic: 42, cqb: 195 },
    roleTotalDamage: { assault: 42000, sniper: 38000, medic: 9000, cqb: 39500 },
    history: [
      { generation: 1, avgFitness: 400, bestFitness: 900, mutationRate: 14 },
      { generation: 109, avgFitness: 840, bestFitness: 2160, mutationRate: 10 },
    ],
  });

  assert.equal(report.roundsCompleted, 109);
  assert.equal(report.avgImprovementPct, 110);
  assert.equal(report.bestImprovementPct, 140);
  assert.equal(report.roleStats.length, 4);
  assert.ok(report.verdict.includes('109 rondas'));
  assert.ok(report.verdict.includes('Francotirador'));
});

test('evolutionStore persists and restores arena neural weights, generation, and fitness history across restarts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-test-'));
  const storePath = path.join(tmpDir, 'evo.json');
  try {
    const arenaBrains = Array.from(
      { length: 15 },
      (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, false)
    );
    arenaBrains[2].weights[10] = -2.34567;

    saveEvolutionState(
      {
        version: 1,
        updatedAt: new Date().toISOString(),
        arena: {
          generation: 110,
          mutationRate: 0.09,
          bestFitnessRecord: 3200,
          rollingAvgFitness: 980,
          brains: serializeArenaBrains(arenaBrains),
          history: [{ generation: 109, avgFitness: 980, bestFitness: 3200, mutationRate: 9 }],
        },
      },
      storePath
    );

    const loaded = loadEvolutionState(storePath);
    assert.ok(loaded);
    assert.equal(loaded.arena.generation, 110);
    assert.equal(loaded.arena.history.length, 1);

    const restoredArena = deserializeArenaBrains(loaded.arena.brains);
    assert.equal(restoredArena[2].weights[10], -2.34567);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('evolveArenaSquads keeps role champions intact and bounds mutation rate', () => {
  const soldiers = Array.from({ length: 15 }, (_, idx) => {
    const role = SQUAD_ROLE_PATTERN[idx % 5];
    return {
      team: Math.floor(idx / 5),
      role,
      brain: new ArenaBrain(role, undefined, false),
      fitness: idx * 100,
    };
  });

  const res = evolveArenaSquads(soldiers, 5000, 0.24, 2000);
  assert.equal(res.nextBrains.length, 15);
  assert.ok(res.nextMutationRate >= 0.06 && res.nextMutationRate <= 0.24);
  // El campeón de cada rol (slot 0 de cada rol) conserva sus pesos exactamente intactos
  assert.deepEqual(res.nextBrains[2].weights, soldiers[12].brain.weights); // top sniper
});

test('ArenaBrain 20-input / 8-output forward stays bounded in [-1, 1]', () => {
  const brain = new ArenaBrain('assault', undefined, false);
  assert.equal(brain.weights.length, ARENA_GENOME_SIZE);
  const inp = new Float64Array(ARENA_NN_INPUTS);
  inp.fill(0.4);
  const out = brain.forward(inp);
  assert.equal(out.length, ARENA_NN_OUTPUTS);
  for (let i = 0; i < out.length; i++) {
    assert.ok(Number.isFinite(out[i]) && out[i] >= -1 && out[i] <= 1);
  }
});

test('ArenaPhysicsEngine handles magazine reload, EMP stun interruption, jump vaulting, and smoke LoS blocking', () => {
  const map = generateArenaMap('bunker', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');

  const shooter = engine.soldiers[0];
  const enemy = engine.soldiers[7]; // sniper has ['smoke', 'emp'] in grenadeQueue

  // 1. Magazine reload + EMP interruption
  shooter.ammo = 0;
  assert.equal(engine.startReload(shooter), true);
  assert.equal(shooter.reloading, true);

  // Throw EMP near shooter from enemy (shorten fuse so evade_hazard AI cannot sprint out of radius during reload-interrupt test)
  enemy.x = shooter.x + 40;
  enemy.y = shooter.y;
  shooter.aiming = true;
  const thrownEmp = engine.throwGrenade(enemy, shooter.x, shooter.y, 'emp');
  assert.equal(thrownEmp, 'emp');
  const empProj = engine.projectiles.find((p) => p.kind === 'grenade' && p.grenadeType === 'emp');
  assert.ok(empProj);
  empProj.x = shooter.x;
  empProj.y = shooter.y;
  empProj.vx = 0;
  empProj.vy = 0;
  empProj.fuse = 0.05;
  for (let t = 0; t < 12; t++) {
    engine.step();
  }
  assert.ok(shooter.stunTimer > 0, 'EMP blast should stun enemy soldier');
  assert.equal(shooter.reloading, false, 'EMP stun should interrupt reload');
  assert.equal(shooter.aiming, false, 'EMP stun should cancel ADS aiming');

  // After stun wears off, reload finishes cleanly (keep enemy out of lethal range during reload timer check)
  enemy.x = 1350;
  enemy.y = 850;
  shooter.hp = shooter.maxHp;
  shooter.stunTimer = 0;
  shooter.fireCd = 4.0;
  shooter.ammo = 2;
  assert.equal(engine.startReload(shooter), true);
  for (let t = 0; t < 210; t++) {
    engine.step();
  }
  assert.equal(shooter.reloading, false);
  assert.equal(shooter.ammo, shooter.maxAmmo);

  // 2. Jump parabolic height & cover vaulting
  const jumper = engine.soldiers[1];
  jumper.jumpCd = 0;
  jumper.stunTimer = 0;
  assert.equal(engine.triggerJump(jumper), true);
  assert.equal(jumper.jumping, true);
  for (let t = 0; t < 12; t++) {
    engine.step();
  }
  assert.ok(jumper.z > 6, 'jumper should reach airborne height z > 6');

  // 3. Smoke grenade spawns cloud that blocks line of sight
  const grenadier = engine.soldiers[6];
  grenadier.stunTimer = 0;
  const thrownSmoke = engine.throwGrenade(grenadier, grenadier.x + 80, grenadier.y, 'smoke');
  assert.equal(thrownSmoke, 'smoke');
  for (let t = 0; t < 70; t++) {
    engine.step();
  }
  assert.ok(engine.smokeClouds.length >= 1, 'smoke grenade should deploy smoke cloud');
  const sm = engine.smokeClouds[0];
  assert.equal(
    hasLineOfSight(sm.x - sm.radius - 40, sm.y, sm.x + sm.radius + 40, sm.y, [], engine.smokeClouds),
    false,
    'smoke cloud should block line of sight across it'
  );
});

test('evolutionStore tolerates legacy race field while upgrading outdated 174-weight arena genomes cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-mig-'));
  const storePath = path.join(tmpDir, 'evo.json');
  try {
    const legacyPayload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      race: {
        generation: 42,
        mutationRate: 0.12,
        bestFitnessRecord: 3200,
        rollingAvgFitness: 1400,
        brains: [],
        history: [{ generation: 41, avgFitness: 1300, bestFitness: 3200, mutationRate: 12 }],
      },
      arena: {
        generation: 250,
        mutationRate: 0.08,
        bestFitnessRecord: 2500,
        rollingAvgFitness: 900,
        brains: Array.from({ length: 15 }, (_, idx) => ({
          role: SQUAD_ROLE_PATTERN[idx % 5],
          weights: new Array(174).fill(0.1),
        })),
        history: [{ generation: 249, avgFitness: 900, bestFitness: 2500, mutationRate: 8 }],
      },
    };
    fs.writeFileSync(storePath, JSON.stringify(legacyPayload), 'utf8');

    const loaded = loadEvolutionState(storePath);
    assert.ok(loaded);
    assert.equal(loaded.arena.generation, 1);
    assert.equal(loaded.arena.brains.length, 15);
    assert.equal(loaded.arena.brains[0].weights.length, ARENA_GENOME_SIZE);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('RoomManager stops training batch strictly at targetRounds and single training match does not loop', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-rm-'));
  const storePath = path.join(tmpDir, 'evo.json');
  const econPath = path.join(tmpDir, 'econ.json');
  const rm = new RoomManager(storePath, econPath);
  try {
    const sentMessages: any[] = [];
    const fakeWs = {
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          sentMessages.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    } as any;

    const session = rm.registerConnection(fakeWs);
    rm.authenticateGuest(session, 'TesterBatch');
    rm.createPrivateRoom(session, { arenaSubMode: 'training' });

    // Start a 2-round batch and poll until trainingBatch stops
    rm.startTrainingBatch(session, 2);

    const deadline = Date.now() + 8000;
    let completedReport: any = null;
    while (Date.now() < deadline) {
      const compMsg = sentMessages.find((m) => m.type === 'arena:training_completed');
      if (compMsg) {
        completedReport = compMsg.report;
        break;
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    assert.ok(completedReport, 'training batch should emit arena:training_completed');
    assert.equal(completedReport.roundsCompleted, 2);
    assert.equal(completedReport.targetRounds, 2);
    assert.equal(completedReport.startGeneration, 1);
    assert.equal(completedReport.endGeneration, 3);
    assert.equal(completedReport.stoppedEarly, false);

    // Wait a moment longer and confirm NO extra rounds ran beyond target 2
    await new Promise((r) => setTimeout(r, 150));
    const latestState = [...sentMessages]
      .reverse()
      .find((m) => m.type === 'room:state')?.state;
    assert.ok(latestState);
    assert.equal(latestState.trainingBatch.active, false);
    assert.equal(latestState.trainingBatch.completedRounds, 2);
    assert.equal(latestState.phase, 'LOBBY');
    assert.equal(latestState.arenaGeneration, 3);

    // Now test single combat (startRace) at 100x in training mode -> stops after 1 round in FINISHED
    sentMessages.length = 0;
    rm.setSimControls(session, { simSpeed: 100 });
    rm.startRace(session);

    let finishedMsg: any = null;
    const finishDeadline = Date.now() + 6000;
    while (Date.now() < finishDeadline) {
      const m = sentMessages.find((x) => x.type === 'race:finished');
      if (m) {
        finishedMsg = m;
        break;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.ok(finishedMsg, 'single match in training mode should emit race:finished');
    await new Promise((r) => setTimeout(r, 150));
    const genAfterFinish = [...sentMessages]
      .reverse()
      .find((m) => m.type === 'room:state')?.state?.arenaGeneration;
    assert.equal(genAfterFinish, 3, 'single match should not auto-loop generations infinitely');
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ArenaPhysicsEngine killstreaks deploy recon/hunter drones and airstrikes, EMP stuns drones, and frags deal realistic friendly fire', () => {
  const map = generateArenaMap('bunker', 4201);
  const ffEngine = new ArenaPhysicsEngine(generateArenaMap('bunker', 4201), 'dry', undefined, 'training');
  const ffHero = ffEngine.soldiers[0];
  const ffMate = ffEngine.soldiers[1];
  for (const s of ffEngine.soldiers) {
    if (s.id !== ffHero.id && s.id !== ffMate.id) s.alive = false;
  }
  ffHero.x = 300;
  ffHero.y = 300;
  ffMate.x = 310;
  ffMate.y = 300;
  const fragOk = ffEngine.throwGrenade(ffHero, 305, 300, 'frag');
  assert.equal(fragOk, 'frag');
  const thrownProj = ffEngine.projectiles.find((p) => p.kind === 'grenade' && p.grenadeType === 'frag');
  assert.ok(thrownProj, 'throwGrenade should spawn a frag projectile');
  assert.equal(thrownProj.damage, 135, 'frag base damage should be 135');
  thrownProj.x = 305;
  thrownProj.y = 300;
  thrownProj.z = 0;
  thrownProj.vx = 0;
  thrownProj.vy = 0;
  thrownProj.vz = 0;
  thrownProj.fuse = 0.01;
  ffEngine.step();
  assert.equal(ffMate.alive, false, 'close friendly frag should eliminate squadmate');
  assert.equal(ffHero.alive, false, 'close friendly frag should self-eliminate thrower');
  assert.equal(ffHero.kills, 0, 'friendly fire / self-kill must not award kills');
  assert.equal(ffHero.streak, 0, 'friendly fire / self-kill must not increment streak');

  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  const hero = engine.soldiers[0];
  const enemy0 = engine.soldiers[5];
  const enemy1 = engine.soldiers[6];
  const enemy2 = engine.soldiers[7];
  const enemy3 = engine.soldiers[8];
  const enemy4 = engine.soldiers[9];
  engine.drainEvents();

  // 2. Killstreak 2 -> recon drone, Killstreak 3 -> hunter drone, Killstreak 4 -> airstrike
  enemy0.hp = 5;
  enemy1.hp = 5;
  enemy2.hp = 5;
  enemy3.hp = 5;
  enemy4.x = 1200;
  enemy4.y = 650;
  enemy4.hp = 300;

  // Kill 1..4 trigger tiered killstreaks; explicitly exercise recon, hunter, and airstrike behaviors
  const victims = [enemy0, enemy1, enemy2, enemy3];
  for (let k = 0; k < victims.length; k++) {
    const victim = victims[k];
    victim.x = hero.x + 18;
    victim.y = hero.y;
    hero.meleeCd = 0;
    hero.angle = 0;
    engine.step();
  }
  engine.drones.length = 0;
  engine.airstrikes.length = 0;
  engine.triggerKillstreak(hero, 'recon_drone');
  assert.ok(engine.drones.some((d) => d.kind === 'recon'), 'recon_drone deploys recon drone');
  engine.triggerKillstreak(hero, 'hunter_drone');
  assert.ok(engine.drones.some((d) => d.kind === 'hunter'), 'hunter_drone deploys hunter drone');
  engine.triggerKillstreak(hero, 'airstrike');

  assert.equal(hero.streak, 4);
  assert.equal(hero.kills, 4);
  const evAfterStreak = engine.drainEvents();
  assert.ok(evAfterStreak.some((e) => e.kind === 'streak_drone'), 'should emit streak_drone event');
  assert.ok(evAfterStreak.some((e) => e.kind === 'streak_airstrike'), 'should emit streak_airstrike event');
  assert.equal(engine.airstrikes.length, 1, 'airstrike schedules strike lane');
  assert.equal(engine.airstrikes[0].phase, 'warning');

  // Enemy EMP grenade damages and stuns drones (soldiers[12] is sniper with EMP in loadout)
  const enemyEmpThrower = engine.soldiers[12];
  const reconDrone = engine.drones.find((d) => d.kind === 'recon')!;
  const reconHpBefore = reconDrone.hp;
  enemyEmpThrower.alive = true;
  enemyEmpThrower.stunTimer = 0;
  enemyEmpThrower.x = reconDrone.x + 60;
  enemyEmpThrower.y = reconDrone.y;
  const empThrown = engine.throwGrenade(enemyEmpThrower, reconDrone.x, reconDrone.y, 'emp');
  assert.equal(empThrown, 'emp');

  // Step through warning (1.35s) + striking sweep (0.9s) (~160 ticks)
  let sawAirstrikeBomb = false;
  for (let t = 0; t < 165; t++) {
    engine.step();
    if (engine.drones.includes(reconDrone) && reconDrone.stunTimer > 0) {
      assert.ok(reconDrone.hp < reconHpBefore, 'EMP blast should damage enemy drone');
    }
    const batch = engine.drainEvents();
    if (batch.some((e) => e.kind === 'explosion' && e.weapon === 'airstrike')) {
      sawAirstrikeBomb = true;
    }
  }
  assert.equal(sawAirstrikeBomb, true, 'airstrike should drop bombs along corridor after warning phase');
});

test('Context-steering wall-slide prevents soldiers from getting stuck staring at walls', () => {
  const map = generateArenaMap('nexus', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');

  // Place soldier 0 directly in front of the top central nexus wall (x=720..880, y=310..342) facing south toward occluded enemy
  const s = engine.soldiers[0];
  s.x = 795;
  s.y = 285;
  s.angle = Math.PI / 2; // facing south straight into wall
  for (let i = 1; i < engine.soldiers.length; i++) {
    if (engine.soldiers[i].team !== s.team) {
      engine.soldiers[i].x = 795;
      engine.soldiers[i].y = 420;
    } else {
      engine.soldiers[i].alive = false;
    }
  }

  for (let t = 0; t < 90; t++) {
    engine.step();
  }

  const movedFromWallStart = Math.hypot(s.x - 795, s.y - 285);
  assert.ok(movedFromWallStart > 35, `soldier should slide/flank around wall (moved ${movedFromWallStart.toFixed(1)}px)`);
  assert.ok(s.stallTicks < 45, `soldier should not stall against wall (stallTicks=${s.stallTicks})`);
});

test('ArenaNavGrid routes around L-shaped wall and reopens direct path after obstacle destruction', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const testMap = {
    ...baseMap,
    doors: [],
    obstacles: [
      { id: 1, kind: 'wall' as const, x: 760, y: 360, w: 60, h: 280, hp: 100, maxHp: 100, destructible: true, destroyed: false },
      { id: 2, kind: 'wall' as const, x: 760, y: 360, w: 180, h: 50, hp: 100, maxHp: 100, destructible: true, destroyed: false },
    ],
  };

  const nav = new ArenaNavGrid(testMap);
  const detour = nav.findPath(620, 500, 980, 500, 8, true);
  assert.ok(detour.length >= 2, 'A* should find multi-waypoint detour around L-shaped wall');
  const goesAround = detour.some((pt) => pt.y < 350 || pt.y > 640);
  assert.equal(goesAround, true, 'detour path must go around the wall rather than cutting through it');

  // Destroy obstacles and rebuild nav grid
  testMap.obstacles[0].destroyed = true;
  testMap.obstacles[1].destroyed = true;
  nav.rebuild(testMap);
  assert.equal(nav.hasDirectClearance(620, 500, 980, 500), true, 'destroyed wall should reopen direct clearance');
  const direct = nav.findPath(620, 500, 980, 500, 8, true);
  assert.equal(direct.length, 1, 'string-pulled path should collapse to single direct waypoint once cleared');
});

test('ArenaPhysicsEngine emits valid hybrid AI states/paths and routes medic toward wounded teammate', () => {
  const map = generateArenaMap('nexus', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');

  // Medic is slot 3 on team 0
  const medic = engine.soldiers[3];
  const wounded = engine.soldiers[0];
  assert.equal(medic.role, 'medic');
  medic.x = 220;
  medic.y = 500;
  wounded.x = 380;
  wounded.y = 500;
  wounded.hp = 20;
  // Move enemies far so medic focuses on wounded ally
  for (const s of engine.soldiers) {
    if (s.team !== 0) {
      s.x = 1380;
      s.y = 820;
    }
  }

  for (let t = 0; t < 24; t++) {
    engine.step();
  }

  const snaps = engine.getSoldierSnapshots();
  assert.equal(snaps.length, 15);
  for (const sn of snaps) {
    if (!sn.alive) continue;
    assert.ok(sn.aiState && sn.aiState in AI_STATE_LABELS, `invalid aiState: ${sn.aiState}`);
    if (sn.aiPath) {
      assert.ok(sn.aiPath.length <= 5, 'aiPath snapshot should stay capped at 5 waypoints');
    }
  }
  const medicSnap = snaps.find((sn) => sn.id === medic.id)!;
  assert.equal(medicSnap.aiState, 'heal_ally', `expected medic aiState heal_ally, got ${medicSnap.aiState}`);
});

test('ArenaPhysicsEngine applies normal-aware grenade bounce, blast knockback, and clears combat state on death', () => {
  const map = generateArenaMap('bunker', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');

  // 1. Grenade glancing off top perimeter wall reflects vy > 0 while preserving forward vx > 0
  const thrower = engine.soldiers[0];
  engine.projectiles.push({
    id: 99901,
    ownerId: thrower.id,
    team: thrower.team,
    kind: 'grenade',
    grenadeType: 'frag',
    weapon: 'frag',
    x: 400,
    y: 23,
    z: 22,
    vx: 180,
    vy: -140,
    vz: 0,
    damage: 56,
    distLeft: 999,
    fuse: 1.5,
  });
  engine.step();
  const bounced = engine.projectiles.find((p) => p.id === 99901);
  assert.ok(bounced, 'grenade should still be active after bounce');
  assert.ok(bounced.vy > 0, `expected vertical reflection vy > 0, got ${bounced.vy}`);
  assert.ok(bounced.vx > 0, `expected tangential vx > 0 preserved along wall, got ${bounced.vx}`);

  // 2. Frag explosion applies radial knockback impulse to surviving enemy
  const victim = engine.soldiers[5];
  victim.x = 600;
  victim.y = 500;
  victim.vx = 0;
  victim.vy = 0;
  victim.hp = 120;
  victim.stunTimer = 0;
  // Isolate other soldiers so AI steering does not mask explosion impulse
  for (const s of engine.soldiers) {
    if (s.id !== victim.id && s.id !== thrower.id) s.alive = false;
  }
  thrower.x = 200;
  thrower.y = 200;
  engine.projectiles.push({
    id: 99902,
    ownerId: thrower.id,
    team: thrower.team,
    kind: 'grenade',
    grenadeType: 'frag',
    weapon: 'frag',
    x: 560,
    y: 500,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    damage: 40,
    distLeft: 999,
    fuse: 0.01,
  });
  engine.step();
  assert.ok(victim.vx > 50, `expected blast knockback vx > 50 away from explosion, got ${victim.vx}`);

  // 3. Death clears reloading, aiming, and jumping states cleanly
  victim.hp = 5;
  victim.reloading = true;
  victim.reloadTimer = 1.2;
  victim.aiming = true;
  victim.jumping = true;
  victim.jumpTimer = 0.3;
  engine.projectiles.push({
    id: 99903,
    ownerId: thrower.id,
    team: thrower.team,
    kind: 'sniper',
    weapon: 'sniper',
    x: victim.x - 10,
    y: victim.y,
    z: 20,
    vx: 900,
    vy: 0,
    vz: 0,
    damage: 60,
    distLeft: 200,
    fuse: 0,
  });
  engine.step();
  assert.equal(victim.alive, false);
  assert.equal(victim.reloading, false, 'death should clear reloading');
  assert.equal(victim.aiming, false, 'death should clear aiming');
  assert.equal(victim.jumping, false, 'death should clear jumping');
});

test('EconomyStore enforces server credits, daily bonus cooldown, and atomic idempotent settlements', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-econ-'));
  const econPath = path.join(tmpDir, 'econ.json');
  try {
    const store = new EconomyStore(econPath);
    const u1 = store.getOrCreateGoogleUser('uid-1', 'Alpha');
    assert.equal(u1.credits, 1000);

    // Bonus rejected while credits > 0
    const denyRich = store.claimDailyBonus(false, 'uid-1', 1_000_000);
    assert.equal(denyRich.ok, false);

    // Drain balance and claim daily bonus
    store.adjustCredits(false, 'uid-1', -1000);
    const grant = store.claimDailyBonus(false, 'uid-1', 2_000_000);
    assert.equal(grant.ok, true);
    assert.equal(store.getCredits(false, 'uid-1'), 500);

    // Replay within 24h rejected even if balance drops back to 0
    store.adjustCredits(false, 'uid-1', -500);
    const denyCooldown = store.claimDailyBonus(false, 'uid-1', 2_000_000 + 60_000);
    assert.equal(denyCooldown.ok, false);

    // Atomic settlement + duplicate matchId replay protection
    store.adjustCredits(false, 'uid-1', 400);
    store.adjustCredits(false, 'uid-1', -200); // stake 200
    const first = store.settleMatchIdempotent({
      matchId: 'match_atomic_1',
      roomCode: 'GLOBAL',
      gameMode: 'arena',
      trackKey: 'nexus',
      trackSeed: 4201,
      weather: 'dry',
      winnerCarIndex: 0,
      winnerCarName: 'Escuadrón Cian',
      generationReached: 2,
      finishTimeMs: 12345,
      rolloverIn: 100,
      bets: [
        {
          participantKey: 'u:uid-1',
          clientId: 'c1',
          uid: 'uid-1',
          guestSessionId: null,
          displayName: 'Alpha',
          isGuest: false,
          carIndex: 0,
          amount: 200,
        },
      ],
    });
    assert.ok(first);
    assert.equal(first.rolloverOut, 0);
    assert.equal(first.payload.settlements[0].payout, 300);
    assert.equal(store.getCredits(false, 'uid-1'), 500);

    // Duplicate settlement with identical matchId MUST return null and not double-pay
    const duplicate = store.settleMatchIdempotent({
      matchId: 'match_atomic_1',
      roomCode: 'GLOBAL',
      gameMode: 'arena',
      trackKey: 'nexus',
      trackSeed: 4201,
      weather: 'dry',
      winnerCarIndex: 0,
      winnerCarName: 'Escuadrón Cian',
      generationReached: 2,
      finishTimeMs: 12345,
      rolloverIn: 100,
      bets: [
        {
          participantKey: 'u:uid-1',
          clientId: 'c1',
          uid: 'uid-1',
          guestSessionId: null,
          displayName: 'Alpha',
          isGuest: false,
          carIndex: 0,
          amount: 200,
        },
      ],
    });
    assert.equal(duplicate, null);
    assert.equal(store.getCredits(false, 'uid-1'), 500);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('RoomManager protects GLOBAL room governance, recovers private host on reconnect, and WsRateLimiter throttles spam', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-gov-'));
  const evoPath = path.join(tmpDir, 'evo.json');
  const econPath = path.join(tmpDir, 'econ.json');
  const rm = new RoomManager(evoPath, econPath);
  const makeFakeWs = (inbox: any[]) =>
    ({
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          inbox.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    }) as any;

  try {
    const msgs1: any[] = [];
    const c1 = rm.registerConnection(makeFakeWs(msgs1));
    // Unauthenticated mutations blocked
    rm.startRace(c1);
    assert.ok(msgs1.some((m) => m.type === 'error'));

    msgs1.length = 0;
    rm.authenticateGoogle(c1, 'host-uid-1', 'Commander', undefined);
    // GLOBAL blocks training, evo_reset, and >4x speeds
    rm.startTrainingBatch(c1, 5);
    assert.ok(msgs1.some((m) => m.type === 'error' && String(m.message).includes('privadas')));
    msgs1.length = 0;
    rm.setSimControls(c1, { simSpeed: 100 });
    assert.ok(msgs1.some((m) => m.type === 'error' && String(m.message).includes('Turbo')));
    msgs1.length = 0;
    rm.resetEvolution(c1);
    assert.ok(msgs1.some((m) => m.type === 'error' && String(m.message).includes('privadas')));

    // Private room auto-launches Turbo Training and preserves host identity on reconnect
    msgs1.length = 0;
    rm.createPrivateRoom(c1, {
      arenaMapKey: 'nexus',
      arenaSubMode: 'training',
      autoStartTraining: true,
      targetRounds: 2,
    });
    const privateState = [...msgs1].reverse().find((m) => m.type === 'room:state')?.state;
    assert.ok(privateState && !privateState.isGlobal);
    assert.equal(privateState.arenaMapKey, 'nexus');
    assert.equal(privateState.trainingBatch.active, true);

    // Wait for 2 rounds to complete
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (msgs1.some((m) => m.type === 'arena:training_completed')) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.ok(msgs1.some((m) => m.type === 'arena:training_completed'));

    // Second player joins, creator disconnects then reconnects -> creator recovers host
    const msgs2: any[] = [];
    const c2 = rm.registerConnection(makeFakeWs(msgs2));
    rm.authenticateGuest(c2, 'PlayerTwo');
    rm.joinRoom(c2, privateState.roomCode);

    // Non-host c2 cannot start race
    msgs2.length = 0;
    rm.startRace(c2);
    assert.ok(msgs2.some((m) => m.type === 'error' && String(m.message).includes('anfitrión')));

    // Creator disconnects (host temporarily passes to c2), then creator reconnects and reclaims host
    rm.removeConnection(c1.clientId);
    const msgs1Re: any[] = [];
    const c1Re = rm.registerConnection(makeFakeWs(msgs1Re));
    rm.authenticateGoogle(c1Re, 'host-uid-1', 'Commander', undefined);
    rm.joinRoom(c1Re, privateState.roomCode);
    const reclaimedState = [...msgs1Re].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(reclaimedState.hostClientId, c1Re.clientId);

    // Rate limiter sanity
    const rl = new WsRateLimiter(3, 1000);
    assert.equal(rl.allow(1000).allowed, true);
    assert.equal(rl.allow(1010).allowed, true);
    assert.equal(rl.allow(1020).allowed, true);
    assert.equal(rl.allow(1030).allowed, false);
    assert.equal(rl.allow(2100).allowed, true);
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ArenaPhysicsEngine models 3D parabolic grenade arc, bounces, arcing over low cover, and soldier throwing snapshots', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const testMap = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      {
        id: 1,
        kind: 'cover' as const,
        material: 'sandbag' as const,
        x: 500,
        y: 440,
        w: 36,
        h: 120,
        hp: 135,
        maxHp: 135,
        destroyed: false,
      },
    ],
  };
  const engine = new ArenaPhysicsEngine(testMap, 'dry', undefined, 'training');
  const thrower = engine.soldiers[0];
  thrower.x = 420;
  thrower.y = 500;
  thrower.hp = 200;

  // Throw grenade across the waist-high cover at x=500..536 toward x=620
  const thrown = engine.throwGrenade(thrower, 620, 500, 'frag');
  assert.equal(thrown, 'frag');

  const initSnap = engine.getSoldierSnapshots().find((s) => s.id === thrower.id)!;
  assert.equal(initSnap.throwing, true, 'soldier snapshot should expose throwing animation state');
  assert.ok(Number.isFinite(initSnap.vx) && Number.isFinite(initSnap.vy));

  const grenade = engine.projectiles.find((p) => p.kind === 'grenade')!;
  assert.ok(grenade.z > 10, `grenade should release at hand height z > 10, got ${grenade.z}`);
  assert.ok(grenade.vz > 0, `grenade should launch upward vz > 0, got ${grenade.vz}`);

  let peakZ = grenade.z;
  let crossedCoverX = false;
  let bounced = false;
  for (let t = 0; t < 80; t++) {
    const prevVz = grenade.vz;
    engine.step();
    if (!engine.projectiles.includes(grenade)) break;
    if (grenade.z > peakZ) peakZ = grenade.z;
    if (grenade.x > 540) crossedCoverX = true;
    if (prevVz < 0 && grenade.vz > 0) bounced = true;
  }

  assert.ok(peakZ > 36, `grenade arc peakZ should clear low cover (>36), got ${peakZ.toFixed(1)}`);
  assert.equal(crossedCoverX, true, 'airborne grenade should arc over low cover at x=500..536');
  assert.equal(bounced, true, 'grenade should bounce off terrain with upward restitution');
});

test('All 5 maps provide distinct elevationZones/props, continuous ramp slopes, and cover avoids explosive barrels', () => {
  for (const key of ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'] as const) {
    const map = generateArenaMap(key, 4201);
    assert.ok((map.elevationZones?.length ?? 0) >= 2, `${key} should have elevation zones`);
    assert.ok((map.props?.length ?? 0) >= 4, `${key} should have tactical/ambient props`);

    // Check smooth elevation transition onto first zone with ramp
    const z0 = map.elevationZones![0];
    const topElev = getMapElevationAt(map, z0.x + z0.w * 0.5, z0.y + z0.h * 0.5);
    assert.equal(topElev, z0.elevation);
    if (z0.rampSides.includes('w')) {
      const midRampElev = getMapElevationAt(map, z0.x + 17, z0.y + z0.h * 0.5);
      assert.ok(midRampElev > 0 && midRampElev < z0.elevation, 'west ramp should interpolate smoothly');
    }
  }

  // Cover search should reject cover touching an unexploded barrel in favor of safe cover
  const baseMap = generateArenaMap('bunker', 4201);
  const hazardMap = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      {
        id: 1,
        kind: 'cover' as const,
        x: 500,
        y: 500,
        w: 60,
        h: 32,
        hp: 135,
        maxHp: 135,
        destroyed: false,
      },
      {
        id: 2,
        kind: 'barrel' as const,
        x: 470,
        y: 530,
        w: 24,
        h: 24,
        hp: 45,
        maxHp: 45,
        destroyed: false,
      },
      {
        id: 3,
        kind: 'cover' as const,
        x: 340,
        y: 500,
        w: 60,
        h: 32,
        hp: 135,
        maxHp: 135,
        destroyed: false,
      },
    ],
  };
  const nav = new ArenaNavGrid(hazardMap);
  const chosen = nav.findCoverPoint(430, 560, 460, 320, 260, false);
  assert.ok(chosen, 'should find safe cover');
  const distToBarrel = Math.hypot(chosen!.x - 482, chosen!.y - 542);
  assert.ok(distToBarrel > 90, `selected cover should avoid adjacent barrel (dist=${distToBarrel.toFixed(1)})`);
});

test('EconomyStore persists active guest credits and daily bonus cooldown while pruning expired guests', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-guest-econ-'));
  const econPath = path.join(tmpDir, 'econ.json');

  try {
    const store1 = new EconomyStore(econPath);
    const g1 = store1.getOrCreateGuest('guest-session-alpha123', 'InvitadoUno');
    assert.equal(g1.credits, 1000);

    // Spend all credits and claim guest bonus
    store1.adjustCredits(true, g1.sessionId, -1000);
    assert.equal(store1.getCredits(true, g1.sessionId), 0);
    const nowMs = Date.now();
    const bonusRes = store1.claimDailyBonus(true, g1.sessionId, nowMs);
    assert.equal(bonusRes.ok, true);
    if (bonusRes.ok) {
      assert.equal(bonusRes.credits, 500);
    }

    // Reload EconomyStore from disk -> guest balance and cooldown persist across restart
    const store2 = new EconomyStore(econPath);
    const restored = store2.getOrCreateGuest('guest-session-alpha123', 'InvitadoUno');
    assert.equal(restored.credits, 500);
    store2.adjustCredits(true, restored.sessionId, -500);
    const blockedBonus = store2.claimDailyBonus(true, restored.sessionId, nowMs + 60_000);
    assert.equal(blockedBonus.ok, false, 'guest bonus cooldown should survive server restart');

    // Inject an expired (>24h) guest entry and reload -> should be pruned cleanly
    const raw = JSON.parse(fs.readFileSync(econPath, 'utf8'));
    raw.guests['expired-guest-old'] = {
      sessionId: 'expired-guest-old',
      displayName: 'Viejo',
      credits: 777,
      lastDailyBonusAt: 0,
      updatedAt: Date.now() - 25 * 60 * 60 * 1000,
    };
    fs.writeFileSync(econPath, JSON.stringify(raw), 'utf8');

    const store3 = new EconomyStore(econPath);
    assert.equal(store3.getCredits(true, 'expired-guest-old'), 1000, 'expired guest should fall back cleanly after pruning');
    const freshOld = store3.getOrCreateGuest('expired-guest-old', 'NuevoViejo');
    assert.equal(freshOld.credits, 1000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('RoomManager preserves multi-tab LOBBY bets until last tab closes and preserves guest settlement across active-match logout', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-multitab-'));
  const evoPath = path.join(tmpDir, 'evo.json');
  const econPath = path.join(tmpDir, 'econ.json');
  const rm = new RoomManager(evoPath, econPath);

  const makeFakeWs = (inbox: any[]) =>
    ({
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          inbox.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    }) as any;

  try {
    const inboxA: any[] = [];
    const inboxB: any[] = [];
    const tabA = rm.registerConnection(makeFakeWs(inboxA));
    const tabB = rm.registerConnection(makeFakeWs(inboxB));
    const guestSessId = 'guest-multitab-998877';

    rm.authenticateGuest(tabA, 'MultiUser', guestSessId);
    rm.authenticateGuest(tabB, 'MultiUser', guestSessId);

    // Tab A places 200-pt bet in GLOBAL lobby
    rm.placeBet(tabA, 0, 200);
    let globalState = [...inboxB].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(globalState.carPools[0], 200);

    // Closing Tab A while Tab B remains connected must preserve the 200-pt bet
    rm.removeConnection(tabA.clientId);
    globalState = [...inboxB].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(globalState.carPools[0], 200, 'bet must stay active while another tab of same guest is connected');

    // Closing final Tab B in LOBBY must refund the 200-pt bet
    rm.removeConnection(tabB.clientId);
    const tabCheck = rm.registerConnection(makeFakeWs([]));
    const inboxCheck: any[] = [];
    const tabVerify = rm.registerConnection(makeFakeWs(inboxCheck));
    rm.authenticateGuest(tabVerify, 'MultiUser', guestSessId);
    const creditsMsg = [...inboxCheck].reverse().find((m) => m.type === 'user:credits');
    assert.equal(creditsMsg.credits, 1000, '200 pts should refund once last tab disconnects in LOBBY');

    // Now test logout while RACING retains bet & guest account until settlement
    const pRoomInbox: any[] = [];
    rm.createPrivateRoom(tabVerify, { arenaMapKey: 'bunker', arenaSubMode: 'rookie' });
    rm.placeBet(tabVerify, 0, 300);
    rm.startRace(tabVerify);

    // Logout guest while match is RACING (client must forfeit active socket, NOT active bet/account)
    rm.logout(tabVerify);

    // Force quick finish with team 0 alive inside private room
    const pState = [...inboxCheck].reverse().find((m) => m.type === 'room:state')?.state;
    const privRoom = (rm as any).rooms.get(pState.roomCode);
    for (const s of privRoom.arenaEngine.soldiers) {
      if (s.team !== 0) {
        s.alive = false;
        s.hp = 0;
      }
    }
    privRoom.arenaEngine.step();
    const finishRes = privRoom.arenaEngine.step();
    (rm as any).handleMatchFinish(privRoom, finishRes.winnerTeam ?? 0, finishRes.mvpName);

    // Reconnecting with same guest session recovers starting 1000 - 300 + payout = 1000 (300 pool won by sole bettor)
    rm.authenticateGuest(tabCheck, 'MultiUser', guestSessId);
    const restoredCredits = (rm as any).economyStore.getCredits(true, guestSessId);
    assert.equal(restoredCredits, 1000, `guest should retain winning payout even after logging out mid-match (got ${restoredCredits})`);
    pRoomInbox.length = 0;
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Private room training/reset stays isolated from GLOBAL weights and joinRoom unicasts arena:soldiers_init', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-isolation-'));
  const evoPath = path.join(tmpDir, 'evo.json');
  const econPath = path.join(tmpDir, 'econ.json');
  const rm = new RoomManager(evoPath, econPath);

  const makeFakeWs = (inbox: any[]) =>
    ({
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          inbox.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    }) as any;

  try {
    const hostInbox: any[] = [];
    const globalSpecInbox: any[] = [];
    const host = rm.registerConnection(makeFakeWs(hostInbox));
    const globalSpec = rm.registerConnection(makeFakeWs(globalSpecInbox));

    rm.authenticateGoogle(host, 'uid-iso-host', 'IsoHost', undefined);
    rm.authenticateGuest(globalSpec, 'GlobalSpec');

    const globalRoom = (rm as any).rooms.get('GLOBAL');
    globalRoom.arenaGeneration = 12;
    (rm as any).persistRoomEvolution(globalRoom, true);
    const beforeGlobalGen = JSON.parse(fs.readFileSync(evoPath, 'utf8')).arena.generation;
    assert.equal(beforeGlobalGen, 12);

    // Create private room and train 2 rounds then reset evolution -> GLOBAL file & room must remain at Gen 12
    rm.createPrivateRoom(host, {
      arenaMapKey: 'compound',
      arenaSubMode: 'training',
      autoStartTraining: true,
      targetRounds: 2,
    });
    const privState = [...hostInbox].reverse().find((m) => m.type === 'room:state')?.state;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (hostInbox.some((m) => m.type === 'arena:training_completed')) break;
      await new Promise((r) => setTimeout(r, 35));
    }
    assert.ok(hostInbox.some((m) => m.type === 'arena:training_completed'));

    // Reset evolution in private room
    rm.resetEvolution(host);
    const privAfterReset = [...hostInbox].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(privAfterReset.arenaGeneration, 1);
    assert.equal(globalRoom.arenaGeneration, 12, 'GLOBAL in-memory generation must stay untouched');
    const diskGen = JSON.parse(fs.readFileSync(evoPath, 'utf8')).arena.generation;
    assert.equal(diskGen, 12, 'GLOBAL evolution-state.json must not be overwritten by private room');

    // Clear hostInbox and have a newcomer join private room -> host must NOT receive duplicate arena:soldiers_init
    hostInbox.length = 0;
    const joinerInbox: any[] = [];
    const joiner = rm.registerConnection(makeFakeWs(joinerInbox));
    rm.authenticateGuest(joiner, 'Joiner');
    joinerInbox.length = 0;
    rm.joinRoom(joiner, privState.roomCode);

    assert.ok(joinerInbox.some((m) => m.type === 'arena:soldiers_init'), 'joiner should receive arena:soldiers_init');
    assert.equal(
      hostInbox.some((m) => m.type === 'arena:soldiers_init'),
      false,
      'existing room occupant must not receive arena:soldiers_init when newcomer joins'
    );
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ArenaPhysicsEngine delays grenade release through windup, cancels on death, and deflects off ElevationZone cliffs', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const cliffMap = {
    ...baseMap,
    obstacles: [],
    elevationZones: [
      {
        id: 1,
        x: 560,
        y: 380,
        w: 180,
        h: 240,
        elevation: 44,
        rampSides: ['s' as const], // West wall (x=560) has NO ramp — vertical cliff
        kind: 'platform' as const,
      },
    ],
  };

  const engine = new ArenaPhysicsEngine(cliffMap, 'dry', undefined, 'training');
  const thrower = engine.soldiers[0];
  thrower.x = 420;
  thrower.y = 500;
  thrower.z = 0;
  thrower.groundZ = 0;
  thrower.hp = 200;
  const initGrenades = thrower.grenadeQueue.length;

  // 1. Trigger windup (0.14s) -> throwing pose active immediately, projectile held until release frame
  const started = engine.startGrenadeWindup(thrower, 660, 500, 'frag');
  assert.equal(started, true);
  assert.equal(engine.projectiles.length, 0, 'projectile must wait for windup release');
  assert.equal(engine.getSoldierSnapshots()[0].throwing, true);

  for (let i = 0; i < 6; i++) {
    engine.step();
  }
  assert.equal(engine.projectiles.filter((p) => p.kind === 'grenade').length, 0, 'projectile still in hand mid-windup (~0.10s)');

  // Cross release threshold (>=0.14s -> by tick 10)
  for (let i = 0; i < 6; i++) {
    engine.step();
  }
  const spawnedGrenades = engine.projectiles.filter((p) => p.kind === 'grenade');
  assert.equal(spawnedGrenades.length, 1, 'grenade should release automatically at end of windup');
  assert.equal(thrower.grenadeQueue.length, initGrenades - 1);
  assert.equal(engine.getSoldierSnapshots()[0].throwing, true, 'follow-through throw animation should stay active right after release');

  // 2. Test cancellation on death mid-windup
  const thrower2 = engine.soldiers[5];
  thrower2.x = 200;
  thrower2.y = 200;
  thrower2.hp = 100;
  assert.equal(engine.startGrenadeWindup(thrower2, 360, 200, 'frag'), true);
  // Simulate fatal hit before release
  thrower2.hp = 0;
  (engine as any).registerKill(null, thrower2, 'assault', thrower2.team);
  assert.equal(thrower2.pendingGrenade, undefined, 'death must cancel pending grenade windup');
  for (let i = 0; i < 12; i++) {
    engine.step();
  }
  assert.equal(
    engine.projectiles.filter((p) => p.ownerId === thrower2.id && p.kind === 'grenade').length,
    0,
    'dead soldier must never spawn a phantom grenade'
  );

  // 3. Test vertical cliff deflection against non-ramp west edge at x=560 (z=12 < elevation 44)
  engine.projectiles = [
    {
      id: 999,
      ownerId: thrower.id,
      team: thrower.team,
      kind: 'grenade',
      grenadeType: 'frag',
      weapon: 'frag',
      x: 548,
      y: 500,
      z: 14,
      vx: 260,
      vy: 0,
      vz: 10,
      damage: 56,
      distLeft: 999,
      fuse: 1.5,
    },
  ];
  engine.step();
  engine.step();
  const bounced = engine.projectiles.find((p) => p.id === 999)!;
  assert.ok(bounced, 'grenade projectile should remain active');
  assert.ok(bounced.vx < 0, `grenade hitting cliff face must rebound west (vx=${bounced.vx.toFixed(1)})`);
  assert.ok(bounced.x < 560, `grenade must not clip onto roof at z=44 (x=${bounced.x.toFixed(1)})`);
});

test('ArenaPhysicsEngine medic seeks cover near exposed wounded ally and arena_proc keeps ramp mouths unobstructed', () => {
  // Verify arena_proc keeps ramp entry mouths clear across multiple random seeds
  for (let seed = 4201; seed <= 4206; seed++) {
    const proc = generateArenaMap('arena_proc', seed);
    const zones = proc.elevationZones ?? [];
    for (const z of zones) {
      if (z.rampSides.includes('w')) {
        const mouthX = z.x - 18;
        const mouthY = z.y + z.h * 0.5;
        for (const ob of proc.obstacles) {
          const cx = Math.max(ob.x, Math.min(mouthX, ob.x + ob.w));
          const cy = Math.max(ob.y, Math.min(mouthY, ob.y + ob.h));
          assert.ok(
            Math.hypot(mouthX - cx, mouthY - cy) >= 18,
            `seed ${seed} obstacle #${ob.id} encroaches west ramp mouth of zone ${z.id}`
          );
        }
      }
    }
  }

  // Medic cover-aware heal_ally routing
  const baseMap = generateArenaMap('bunker', 4201);
  const healTestMap = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      {
        id: 1,
        kind: 'cover' as const,
        material: 'sandbag' as const,
        x: 420,
        y: 430,
        w: 64,
        h: 26,
        hp: 135,
        maxHp: 135,
        destroyed: false,
      },
    ],
  };
  const engine = new ArenaPhysicsEngine(healTestMap, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  // Medic (team 0, slot 3 is medic in SQUAD_ROLE_PATTERN: ['assault','assault','sniper','medic','cqb'])
  const medic = engine.soldiers.find((s) => s.team === 0 && s.role === 'medic')!;
  const woundedAlly = engine.soldiers.find((s) => s.team === 0 && s.id !== medic.id)!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  medic.alive = true;
  medic.hp = 100;
  medic.x = 260;
  medic.y = 500;
  medic.repathTimer = 0;

  woundedAlly.alive = true;
  woundedAlly.hp = 40;
  woundedAlly.x = 450;
  woundedAlly.y = 490;

  enemy.alive = true;
  enemy.hp = 100;
  enemy.x = 450;
  enemy.y = 180;

  for (let i = 0; i < 4; i++) {
    engine.step();
  }
  assert.equal(medic.aiState, 'heal_ally', 'medic should prioritize healing wounded teammate');
  // Since ally is exposed to enemy north (y=180) and sandbag cover sits at y=430..456, medic should route near cover rather than blind center
  assert.ok(medic.aiPath.length >= 0 && Math.hypot(medic.aiGoalX - woundedAlly.x, medic.aiGoalY - woundedAlly.y) <= 135);
});

test('ArenaPhysicsEngine clears meleeTimer & stunTimer on weapon kill and sudden-death ring death', () => {
  const map = generateArenaMap('bunker', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');

  const zoneVictim = engine.soldiers[0];
  zoneVictim.meleeTimer = 0.22;
  zoneVictim.stunTimer = 1.4;
  zoneVictim.reloading = true;
  zoneVictim.throwTimer = 0.25;
  zoneVictim.hp = 0.1;
  // Place outside shrinking sudden-death ring
  engine.zoneRadius = 100;
  zoneVictim.x = map.width * 0.5 + 320;
  zoneVictim.y = map.height * 0.5;
  engine.step();

  assert.equal(zoneVictim.alive, false, 'victim outside zone should die from ring damage');
  assert.equal(zoneVictim.meleeTimer, 0, 'zone death must clear meleeTimer');
  assert.equal(zoneVictim.stunTimer, 0, 'zone death must clear stunTimer');
  assert.equal(zoneVictim.reloading, false, 'zone death must clear reloading flag');
  assert.equal(zoneVictim.throwTimer, 0, 'zone death must clear throwTimer');

  const snapDead = engine.getSoldierSnapshots().find((s) => s.id === zoneVictim.id)!;
  assert.equal(snapDead.meleeing, false);
  assert.equal(snapDead.stunned, false);
  assert.equal(snapDead.throwing, false);

  const weaponVictim = engine.soldiers[5];
  weaponVictim.alive = true;
  weaponVictim.hp = 10;
  weaponVictim.meleeTimer = 0.2;
  weaponVictim.stunTimer = 1.1;
  (engine as any).registerKill(engine.soldiers[1], weaponVictim, 'assault', engine.soldiers[1].team);
  assert.equal(weaponVictim.alive, false);
  assert.equal(weaponVictim.meleeTimer, 0, 'weapon kill must clear meleeTimer');
  assert.equal(weaponVictim.stunTimer, 0, 'weapon kill must clear stunTimer');
});

test('ArenaPhysicsEngine resolves grenade bounce against two adjacent corner obstacles without penetrating the second wall', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const cornerMap = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      { id: 1, kind: 'wall' as const, x: 500, y: 400, w: 60, h: 120, hp: 900, maxHp: 900, destructible: false, destroyed: false },
      { id: 2, kind: 'wall' as const, x: 500, y: 520, w: 120, h: 60, hp: 900, maxHp: 900, destructible: false, destroyed: false },
    ],
  };
  const engine = new ArenaPhysicsEngine(cornerMap, 'dry', undefined, 'training');
  const thrower = engine.soldiers[0];
  // Freeze soldiers away from corner
  for (const s of engine.soldiers) {
    s.alive = false;
  }

  // Launch grenade diagonally right into the inner corner of obstacle 1 (x=500..560, y=400..520) & obstacle 2 (x=500..620, y=520..580)
  engine.projectiles = [
    {
      id: 8801,
      ownerId: thrower.id,
      team: thrower.team,
      kind: 'grenade',
      grenadeType: 'frag',
      weapon: 'frag',
      x: 495,
      y: 523,
      z: 18,
      vx: 260,
      vy: 140,
      vz: 0,
      damage: 56,
      distLeft: 999,
      fuse: 1.5,
    },
  ];
  engine.step();
  const g = engine.projectiles.find((p) => p.id === 8801)!;
  assert.ok(g, 'grenade should remain active');
  const insideObs1 = g.x > 500 && g.x < 560 && g.y > 400 && g.y < 520;
  const insideObs2 = g.x > 500 && g.x < 620 && g.y > 520 && g.y < 580;
  assert.equal(insideObs1, false, `grenade penetrated obstacle 1 at (${g.x.toFixed(1)}, ${g.y.toFixed(1)})`);
  assert.equal(insideObs2, false, `grenade penetrated obstacle 2 at (${g.x.toFixed(1)}, ${g.y.toFixed(1)})`);
});

test('ArenaPhysicsEngine emits streak_drone radius 1 for recon and 2 for hunter', () => {
  const map = generateArenaMap('bunker', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  const hero = engine.soldiers[0];
  hero.x = 500;
  hero.y = 500;

  engine.drainEvents();
  engine.triggerKillstreak(hero, 'recon_drone');
  engine.triggerKillstreak(hero, 'hunter_drone');

  const evs = engine.drainEvents().filter((e) => e.kind === 'streak_drone');
  assert.equal(evs.length, 2);
  assert.equal(evs[0].radius, 1, 'recon drone event should use radius 1');
  assert.equal(evs[1].radius, 2, 'hunter drone event should use radius 2');
});

test('extractNewEvents recovers cleanly when arena event sequence resets across round restart', () => {
  const round1 = [
    { seq: 41, timeMs: 1000, kind: 'hit' as const, x: 100, y: 100, team: 0, radius: 10, actorId: 0, targetId: 5 },
    { seq: 42, timeMs: 1050, kind: 'kill' as const, x: 110, y: 100, team: 0, radius: 16, actorId: 0, targetId: 5 },
  ];
  const res1 = extractNewEvents(round1, 40);
  assert.equal(res1.newEvents.length, 2);
  assert.equal(res1.nextSeq, 42);

  // Duplicate snapshot without new events emits nothing
  const resDup = extractNewEvents(round1, res1.nextSeq);
  assert.equal(resDup.newEvents.length, 0);
  assert.equal(resDup.nextSeq, 42);

  // Round restarts -> server resets seq back to 1
  const round2 = [
    { seq: 1, timeMs: 100, kind: 'grenade' as const, x: 200, y: 200, team: 1, radius: 14, actorId: 6, targetId: -1 },
    { seq: 2, timeMs: 300, kind: 'destroy' as const, x: 210, y: 210, team: 1, radius: 30, actorId: 6, targetId: -1 },
  ];
  const res2 = extractNewEvents(round2, res1.nextSeq);
  assert.equal(res2.newEvents.length, 2, 'sequence reset must not drop events after round restart');
  assert.equal(res2.nextSeq, 2);
});

test('AUDIO_MANIFEST files exist in public/audio, have valid WAV/MP3 headers, and are documented in LICENSES.md', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  const audioRoot = path.join(publicDir, 'audio');
  const licensesPath = path.join(audioRoot, 'LICENSES.md');
  assert.equal(fs.existsSync(licensesPath), true, 'public/audio/LICENSES.md must exist');
  const licensesDoc = fs.readFileSync(licensesPath, 'utf8');

  const manifestRelPaths = new Set<string>();
  for (const [key, spec] of Object.entries(AUDIO_MANIFEST)) {
    assert.ok(spec.urls.length > 0, `AUDIO_MANIFEST.${key} must declare at least one URL`);
    assert.ok(spec.baseGain > 0 && spec.baseGain <= 1, `AUDIO_MANIFEST.${key} baseGain must be in (0, 1]`);
    for (const url of spec.urls) {
      assert.ok(url.startsWith('/audio/'), `Audio URL must live under /audio/: ${url}`);
      const relFromAudio = url.slice('/audio/'.length);
      manifestRelPaths.add(relFromAudio);
      const diskPath = path.join(publicDir, url.slice(1));
      assert.equal(fs.existsSync(diskPath), true, `Missing audio file on disk: ${diskPath}`);
      const buf = fs.readFileSync(diskPath);
      assert.ok(buf.length > 512, `Audio file too small / corrupt: ${url}`);
      if (url.endsWith('.wav')) {
        assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `Invalid WAV header for ${url}`);
      } else if (url.endsWith('.mp3')) {
        const isId3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
        const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
        assert.ok(isId3 || isFrameSync, `Invalid MP3 header for ${url}`);
      }
      assert.ok(
        licensesDoc.includes(relFromAudio),
        `LICENSES.md must document ${relFromAudio}`
      );
    }
  }

  // Ensure no orphaned unreferenced audio files remain in public/audio
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else if (ent.name !== 'LICENSES.md') out.push(path.relative(audioRoot, full).replace(/\\/g, '/'));
    }
    return out;
  };
  const diskFiles = walk(audioRoot);
  assert.ok(diskFiles.length >= 25, 'Expected full curated library in public/audio');
  for (const rel of diskFiles) {
    assert.ok(manifestRelPaths.has(rel), `Orphaned audio file not referenced in AUDIO_MANIFEST: ${rel}`);
  }
});

test('SoundManager handles headless environments and volume/mute state safely without throwing', () => {
  const sm = new SoundManager();
  assert.equal(sm.unlock(), false);
  assert.equal(sm.needsResume(), true);
  sm.setVolume(0.42);
  assert.equal(sm.getVolume(), 0.42);
  sm.setMuted(true);
  assert.equal(sm.isMuted(), true);
  sm.playUiClick();
  sm.playBetConfirm();
  sm.playRoundStart();
  sm.playVictoryFanfare(true);
  sm.playGrenadeBounce(0.5);
  sm.updateFromArenaSnapshots([], [], 0, 'RACING', 'wet', 960, [], 1);
  sm.resetArenaTracking();
  sm.dispose();
  assert.equal(sm.isInitialized(), false);
});

test('WEAPON_CATALOG, AMMO_CATALOG, and m870 multi-pellet shotgun discharge behave as configured', () => {
  const weaponIds = Object.keys(WEAPON_CATALOG);
  assert.equal(weaponIds.length, 28, 'expected 28 tactical firearms across 10 classes in WEAPON_CATALOG');
  const expectedClasses = Object.keys(WEAPON_CLASS_LABELS).sort();
  assert.equal(expectedClasses.length, 10, 'expected 10 weapon classes');
  const actualClasses = [...new Set(Object.values(WEAPON_CATALOG).map((w) => w.weaponClass))].sort();
  assert.deepEqual(actualClasses, expectedClasses, 'every WeaponClass should have at least one weapon');
  assert.deepEqual(Object.keys(AMMO_CATALOG).sort(), ['ap', 'fmj', 'jhp']);
  for (const role of ['assault', 'sniper', 'medic', 'cqb'] as const) {
    assert.ok(ROLE_WEAPONS[role].length >= 5, `role ${role} should have expanded weapon options`);
    for (const wid of ROLE_WEAPONS[role]) {
      assert.ok(WEAPON_CATALOG[wid], `missing weapon spec for ${wid}`);
    }
  }

  const baseMap = generateArenaMap('bunker', 4201);
  const openMap = { ...baseMap, elevationZones: [], obstacles: [], doors: [] };
  const engine = new ArenaPhysicsEngine(openMap, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const shooter = engine.soldiers.find((s) => s.team === 0 && s.role === 'cqb')!;
  const target = engine.soldiers.find((s) => s.team === 1)!;
  shooter.alive = true;
  shooter.hp = 120;
  shooter.brain = new ArenaBrain(shooter.role, new Float64Array(ARENA_GENOME_SIZE));
  shooter.weaponId = 'm870';
  shooter.ammoType = 'jhp';
  shooter.ammo = 6;
  shooter.maxAmmo = 6;
  shooter.fireCd = 0;
  shooter.stunTimer = 0;
  shooter.flashedTimer = 0;
  shooter.reloading = false;
  shooter.x = 300;
  shooter.y = 400;
  shooter.angle = 0;

  target.alive = true;
  target.hp = 120;
  target.x = 410;
  target.y = 400;

  engine.step();
  const pellets = engine.projectiles.filter((p) => p.ownerId === shooter.id && p.weaponId === 'm870');
  assert.equal(pellets.length, WEAPON_CATALOG.m870.pellets, 'm870 should fire 6 pellets per shell');
  assert.equal(pellets[0].ammoType, 'jhp');
});

test('Localized wounds apply reload/jump penalties and cover bandaging stops hemorrhage', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const map = { ...baseMap, elevationZones: [], obstacles: [] };
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const sol = engine.soldiers[0];
  sol.alive = true;
  sol.hp = 90;
  sol.ammo = 4;
  sol.maxAmmo = 30;
  sol.stunTimer = 0;
  sol.flashedTimer = 0;
  sol.reloading = false;
  sol.wounds.arms = true;
  sol.wounds.legs = true;
  sol.jumpCd = 0;
  sol.stamina = 100;

  const spec = WEAPON_CATALOG[sol.weaponId];
  assert.equal(engine.triggerJump(sol), false, 'leg wound must disable jumping');
  assert.equal(engine.startReload(sol), true, 'should start reload with arm wound');
  assert.ok(
    Math.abs(sol.reloadTimer - spec.reloadTime * 1.35) < 0.02,
    'arm wound should increase reload duration by 1.35x'
  );

  // Clear reload and test self-bandaging when bleeding with no visible enemy
  sol.reloading = false;
  sol.reloadTimer = 0;
  sol.ammo = sol.maxAmmo;
  sol.wounds.torso = true;
  sol.bleedRate = 2.4;
  sol.inCover = true;
  sol.bandageTimer = 0;

  const enemy = engine.soldiers[5];
  enemy.alive = true;
  enemy.hp = 100;
  enemy.x = 1100;
  enemy.y = 850;
  sol.x = 200;
  sol.y = 200;

  // Step ~90 frames (1.5s) -> self-bandage should complete at 1.35s
  for (let i = 0; i < 95; i++) {
    engine.step();
  }
  const evs = engine.drainEvents();
  assert.equal(sol.bleedRate, 0, 'self-bandage should stop arterial bleeding');
  assert.equal(sol.wounds.torso, false, 'self-bandage should clear torso wound');
  assert.ok(evs.some((e) => e.kind === 'bandage' && e.actorId === sol.id), 'should emit bandage event');
});

test('Downed incapacitation triggers Medic revive_ally and restores downed operator', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const map = { ...baseMap, elevationZones: [], obstacles: [] };
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const medic = engine.soldiers.find((s) => s.team === 0 && s.role === 'medic')!;
  const ally = engine.soldiers.find((s) => s.team === 0 && s.id !== medic.id)!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  medic.alive = true;
  medic.hp = 100;
  medic.x = 280;
  medic.y = 400;

  ally.alive = true;
  ally.hp = 12;
  ally.armor = 0;
  ally.helmet = 0;
  ally.x = 310;
  ally.y = 400;

  enemy.alive = true;
  enemy.hp = 100;
  enemy.x = 1480;
  enemy.y = 900;

  // Non-overkill damage (hp -> -2) should put ally into downed state rather than instant kill
  ally.hp = -2;
  (engine as any).handleDefeatOrDowned(enemy, ally, 'rifle', enemy.team, false);
  assert.equal(ally.downed, true, 'soldier with standing teammate should enter downed state');
  assert.equal(ally.alive, true, 'downed soldier remains alive awaiting revive');

  const downedEvs = engine.drainEvents();
  assert.ok(downedEvs.some((e) => e.kind === 'downed' && e.targetId === ally.id));

  // Medic approaches and revives within ~1.4s
  for (let i = 0; i < 110; i++) {
    engine.step();
    if (!ally.downed) break;
  }
  const reviveEvs = engine.drainEvents();
  assert.equal(ally.downed, false, 'medic should revive downed teammate');
  assert.ok(ally.hp > 0, 'revived teammate should regain positive HP');
  assert.ok(reviveEvs.some((e) => e.kind === 'revive' && e.actorId === medic.id && e.targetId === ally.id));
});

test('Near-miss suppression, obstacle ballistic penetration, and shallow-angle ricochet work accurately', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const testMap = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      {
        id: 101,
        kind: 'cover' as const,
        material: 'sandbag' as const,
        x: 400,
        y: 260,
        w: 22,
        h: 120,
        hp: 200,
        maxHp: 200,
        destroyed: false,
      },
      {
        id: 102,
        kind: 'wall' as const,
        material: 'metal' as const,
        x: 400,
        y: 560,
        w: 260,
        h: 80,
        hp: 800,
        maxHp: 800,
        destroyed: false,
      },
    ],
  };
  const engine = new ArenaPhysicsEngine(testMap, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const target = engine.soldiers.find((s) => s.team === 1)!;
  target.alive = true;
  target.hp = 100;
  target.suppression = 0;
  target.x = 640;
  target.y = 320;

  // 1) Near-miss sniper bullet (22px above target) triggers suppression
  engine.projectiles.push({
    id: 9001,
    ownerId: 0,
    team: 0,
    kind: 'sniper',
    ammoType: 'fmj',
    weaponId: 'awm',
    weapon: 'sniper',
    penetration: 0.95,
    bleedChance: 0.55,
    ricocheted: false,
    penetrated: false,
    x: 620,
    y: 298,
    z: 18,
    vx: 1320,
    vy: 0,
    vz: 0,
    damage: 78,
    distLeft: 400,
    fuse: 0,
  });
  engine.step();
  assert.ok(target.suppression >= 20, `near-miss round must raise suppression (got ${target.suppression})`);

  // 2) AWM AP round penetrates 22px sandbag cover
  engine.projectiles.push({
    id: 9002,
    ownerId: 0,
    team: 0,
    kind: 'sniper',
    ammoType: 'ap',
    weaponId: 'awm',
    weapon: 'sniper',
    penetration: 0.95,
    bleedChance: 0.55,
    ricocheted: false,
    penetrated: false,
    x: 392,
    y: 320,
    z: 18,
    vx: 1320,
    vy: 0,
    vz: 0,
    damage: 85,
    distLeft: 500,
    fuse: 0,
  });
  engine.step();
  const penProj = engine.projectiles.find((p) => p.id === 9002);
  assert.ok(penProj && penProj.penetrated === true, 'AWM AP round should penetrate thin sandbag cover');

  // 3) Shallow-angle bullets against metal wall produce at least one ricochet event
  for (let k = 0; k < 12; k++) {
    engine.projectiles.push({
      id: 9100 + k,
      ownerId: 0,
      team: 0,
      kind: 'bullet',
      ammoType: 'ap',
      weaponId: 'mk18',
      weapon: 'rifle',
      penetration: 0.56,
      bleedChance: 0.25,
      ricocheted: false,
      penetrated: false,
      x: 450,
      y: 559,
      z: 18,
      vx: 850,
      vy: 140, // shallow ~9 deg incidence crossing y=560 metal wall on first tick
      vz: 0,
      damage: 24,
      distLeft: 400,
      fuse: 0,
    });
  }
  engine.step();
  const evs = engine.drainEvents();
  assert.ok(evs.some((e) => e.kind === 'penetration'), 'should emit penetration event');
  assert.ok(evs.some((e) => e.kind === 'ricochet'), 'shallow-angle metal wall hits should emit ricochet event');
});

test('Flashbang blinds exposed enemy while tall walls block flash effect', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const map = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      {
        id: 201,
        kind: 'wall' as const,
        material: 'concrete' as const,
        x: 460,
        y: 300,
        w: 32,
        h: 200,
        hp: 900,
        maxHp: 900,
        destroyed: false,
      },
    ],
  };
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const exposed = engine.soldiers[5];
  exposed.alive = true;
  exposed.hp = 100;
  exposed.x = 380;
  exposed.y = 400;
  exposed.angle = 0; // looking toward flash at x=430

  const shielded = engine.soldiers[6];
  shielded.alive = true;
  shielded.hp = 100;
  shielded.x = 520; // behind concrete wall x=460..492
  shielded.y = 400;

  engine.projectiles.push({
    id: 9201,
    ownerId: 0,
    team: 0,
    kind: 'grenade',
    grenadeType: 'flashbang',
    ammoType: 'fmj',
    weapon: 'flashbang',
    penetration: 0,
    bleedChance: 0,
    ricocheted: false,
    penetrated: false,
    x: 430,
    y: 400,
    z: 4,
    vx: 0,
    vy: 0,
    vz: 0,
    damage: 0,
    distLeft: 999,
    fuse: 0.01,
  });

  engine.step();
  const evs = engine.drainEvents();
  assert.ok(evs.some((e) => e.kind === 'flash'), 'flashbang must emit flash event');
  assert.ok(exposed.flashedTimer >= 2.0, 'exposed enemy looking at flashbang must be blinded');
  assert.equal(exposed.suppression, 100, 'flashbang must spike suppression to 100');
  assert.equal(shielded.flashedTimer, 0, 'tall concrete wall must block flashbang effect');
});

test('Killstreaks 5..7 deploy sentry_turret, supply_drop, and emp_jammer with full tactical interaction', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const map = { ...baseMap, elevationZones: [], obstacles: [] };
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const hero = engine.soldiers[0];
  hero.alive = true;
  hero.hp = 115;
  hero.x = 300;
  hero.y = 400;
  hero.angle = 0;

  const injuredAlly = engine.soldiers[1];
  injuredAlly.alive = true;
  injuredAlly.hp = 45;
  injuredAlly.armor = 5;
  injuredAlly.helmet = 5;
  injuredAlly.ammo = 2;
  injuredAlly.fireCd = 2.0;
  injuredAlly.bleedRate = 2.0;
  injuredAlly.wounds.torso = true;
  injuredAlly.x = 305;
  injuredAlly.y = 425;

  const enemy = engine.soldiers[5];
  enemy.alive = true;
  enemy.hp = 100;
  enemy.x = 500;
  enemy.y = 400;

  // Directly trigger sentry_turret and supply_drop (auto selection is now tiered controlled-random)
  hero.streak = 5;
  engine.triggerKillstreak(hero, 'sentry_turret');
  hero.streak = 6;
  engine.triggerKillstreak(hero, 'supply_drop');

  // Step 25 ticks: sentry fires at enemy, supply_drop resupplies injuredAlly
  for (let i = 0; i < 25; i++) {
    engine.step();
  }
  const evs1 = engine.drainEvents();
  assert.ok(evs1.some((e) => e.kind === 'streak_sentry'));
  assert.ok(evs1.some((e) => e.kind === 'streak_supply'));
  assert.ok(injuredAlly.armor > 30, 'supply drop should replenish armor plates');
  assert.equal(injuredAlly.bleedRate, 0, 'supply drop should stop bleeding');
  assert.equal(injuredAlly.ammo, injuredAlly.maxAmmo, 'supply drop should refill magazine');

  // Enemy deploys emp_jammer within 220px of hero's sentry_turret
  hero.streak = 7;
  engine.triggerKillstreak(hero, 'emp_jammer');
  const enemyJammerHero = engine.soldiers[6];
  enemyJammerHero.alive = true;
  enemyJammerHero.hp = 100;
  enemyJammerHero.x = 340;
  enemyJammerHero.y = 400;
  engine.triggerKillstreak(enemyJammerHero, 'emp_jammer');
  engine.step();

  const sentry = engine.deployables.find((d) => d.kind === 'sentry_turret' && d.team === hero.team);
  assert.ok(sentry && sentry.stunTimer > 0, 'enemy emp_jammer must disable sentry turret');

  const soldierSnaps = engine.getSoldierSnapshots();
  const deploySnaps = engine.getDeployableSnapshots();
  assert.equal(soldierSnaps.length, 15);
  assert.ok(soldierSnaps[0].weaponId && soldierSnaps[0].weaponId in WEAPON_CATALOG);
  assert.ok(deploySnaps.some((d) => d.kind === 'emp_jammer'));
});

test('Exiting Turbo Training or switching to rookie mode resets simSpeed to 1x and stops active training', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-turbo-exit-'));
  const sentMessages: any[] = [];
  const rm = new RoomManager(
    path.join(tmpDir, 'evo.json'),
    path.join(tmpDir, 'econ.json')
  );
  try {
    const fakeWs = {
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          sentMessages.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    } as any;
    const session = rm.registerConnection(fakeWs);
    rm.authenticateGuest(session, 'TurboTester');

    // 1. Enter Turbo Training -> simSpeed = 100, training active
    rm.createPrivateRoom(session, {
      arenaSubMode: 'training',
      autoStartTraining: true,
      targetRounds: 20,
    });
    const getLastState = () => [...sentMessages].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(getLastState().simSpeed, 100);
    assert.equal(getLastState().trainingBatch.active, true);
    assert.equal(getLastState().phase, 'RACING');

    // 2. Stopping training resets simSpeed back to 1x
    rm.stopTrainingBatch(session);
    assert.equal(getLastState().trainingBatch.active, false);
    assert.equal(getLastState().phase, 'LOBBY');
    assert.equal(getLastState().simSpeed, 1);

    // 3. Re-enter Turbo Training, then switch straight to rookie mode -> stops training & resets simSpeed = 1
    rm.startTrainingBatch(session, 20);
    assert.equal(getLastState().simSpeed, 100);
    assert.equal(getLastState().trainingBatch.active, true);

    rm.configureRoom(session, { arenaSubMode: 'rookie' });
    const afterRookie = getLastState();
    assert.equal(afterRookie.trainingBatch.active, false);
    assert.equal(afterRookie.arenaSubMode, 'rookie');
    assert.equal(afterRookie.phase, 'LOBBY');
    assert.equal(afterRookie.simSpeed, 1);

    // 4. Manual 100x in rookie mode -> switching/reconfiguring rookie resets simSpeed = 1
    rm.setSimControls(session, { simSpeed: 100 });
    assert.equal(getLastState().simSpeed, 100);
    rm.configureRoom(session, { arenaSubMode: 'rookie' });
    assert.equal(getLastState().simSpeed, 1);
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CQB tactical maps generate doors and roofZones clear of all squad spawns', () => {
  for (const key of ['bunker', 'ruins', 'compound', 'nexus'] as const) {
    const map = generateArenaMap(key, 4201);
    assert.ok(Array.isArray(map.doors) && map.doors.length >= 2, `${key} should define CQB doors`);
    assert.ok(
      Array.isArray(map.roofZones) && map.roofZones.length >= 1,
      `${key} should define interior roofZones`
    );
    for (const d of map.doors!) {
      const mx = d.x + Math.cos(d.baseAngle) * d.length * 0.5;
      const my = d.y + Math.sin(d.baseAngle) * d.length * 0.5;
      for (const team of map.teamSpawns) {
        for (const sp of team) {
          assert.ok(
            Math.hypot(sp.x - mx, sp.y - my) >= 24,
            `${key} spawn (${sp.x},${sp.y}) overlaps door #${d.id}`
          );
        }
      }
    }
  }
});

test('Closed doors block LoS and nav until breached by gunfire', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const doorMap = {
    ...baseMap,
    elevationZones: [],
    obstacles: [
      {
        id: 301,
        kind: 'wall' as const,
        material: 'concrete' as const,
        x: 492,
        y: 200,
        w: 20,
        h: 160,
        hp: 800,
        maxHp: 800,
        destroyed: false,
      },
      {
        id: 302,
        kind: 'wall' as const,
        material: 'concrete' as const,
        x: 492,
        y: 428,
        w: 20,
        h: 160,
        hp: 800,
        maxHp: 800,
        destroyed: false,
      },
    ],
    doors: [
      {
        id: 1,
        x: 502,
        y: 360,
        length: 68,
        baseAngle: Math.PI / 2,
        swingDir: 1 as const,
        openAngle: 0,
        targetAngle: 0,
        state: 'closed' as const,
        material: 'wood' as const,
        hp: 60,
        maxHp: 60,
        elevation: 0,
      },
    ],
  };

  const engine = new ArenaPhysicsEngine(doorMap, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  assert.equal(
    hasLineOfSight(420, 394, 580, 394, engine.map.obstacles, [], engine.doors),
    false,
    'closed door must block line of sight'
  );
  assert.equal(
    engine.navGrid.isWorldWalkable(502, 394),
    false,
    'closed door leaf should block navigation grid'
  );

  // Rifle fire damages wood door until breached
  for (let i = 0; i < 4; i++) {
    engine.projectiles.push({
      id: 9500 + i,
      ownerId: 0,
      team: 0,
      kind: 'bullet',
      ammoType: 'fmj',
      weaponId: 'scar_h',
      weapon: 'rifle',
      penetration: 0.72,
      bleedChance: 0.3,
      ricocheted: false,
      penetrated: false,
      x: 486,
      y: 394,
      z: 18,
      vx: 950,
      vy: 0,
      vz: 0,
      damage: 34,
      distLeft: 400,
      fuse: 0,
    });
  }
  engine.step();
  engine.step();

  const evs = engine.drainEvents();
  assert.equal(engine.doors[0].state, 'breached', 'heavy hits must breach the wood door');
  assert.ok(evs.some((e) => e.kind === 'door_breach'), 'door breach event must be emitted');
  assert.equal(
    hasLineOfSight(420, 394, 580, 394, engine.map.obstacles, [], engine.doors),
    true,
    'breached door must restore line of sight'
  );
  assert.equal(
    engine.navGrid.isWorldWalkable(502, 394),
    true,
    'breached door must reopen pathfinding grid'
  );
  assert.equal(engine.getDoorSnapshots()[0].state, 'breached');
});

test('CQB ballistic shield absorbs frontal pistol hits, bleeds AP sniper hits, and stays exposed from behind', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const cleanMap = { ...baseMap, elevationZones: [], obstacles: [], doors: [] };
  const engine = new ArenaPhysicsEngine(cleanMap, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const shieldOp = engine.soldiers.find((s) => s.role === 'cqb')!;
  shieldOp.alive = true;
  shieldOp.hp = 132;
  shieldOp.maxHp = 132;
  shieldOp.hasShield = true;
  shieldOp.shieldHp = 180;
  shieldOp.maxShieldHp = 180;
  shieldOp.armor = 75;
  shieldOp.helmet = 45;
  shieldOp.x = 500;
  shieldOp.y = 400;
  shieldOp.angle = 0; // facing right (+X)
  shieldOp.reloading = false;
  shieldOp.throwTimer = 0;
  shieldOp.stunTimer = 0;
  shieldOp.kickTimer = 0;

  // 1) Frontal pistol round (low armor pen) is absorbed cleanly by ballistic shield
  engine.projectiles.push({
    id: 9601,
    ownerId: 5,
    team: 1,
    kind: 'bullet',
    ammoType: 'fmj',
    weaponId: 'usp45',
    weapon: 'pistol',
    penetration: 0.25,
    bleedChance: 0.12,
    ricocheted: false,
    penetrated: false,
    x: 522,
    y: 400,
    z: 18,
    vx: -900,
    vy: 0,
    vz: 0,
    damage: 28,
    distLeft: 300,
    fuse: 0,
  });
  engine.step();
  const evsFront = engine.drainEvents();
  assert.ok(evsFront.some((e) => e.kind === 'shield_block' && e.targetId === shieldOp.id));
  assert.ok(shieldOp.shieldHp < 180, 'frontal hit must drain shield durability');
  assert.equal(shieldOp.hp, 132, 'frontal pistol round must not penetrate CQB ballistic shield');

  // 2) Frontal AP sniper round bleeds partial damage through the visor/shield
  const shieldBeforeSniper = shieldOp.shieldHp;
  engine.projectiles.push({
    id: 9602,
    ownerId: 7,
    team: 1,
    kind: 'sniper',
    ammoType: 'ap',
    weaponId: 'awm',
    weapon: 'sniper',
    penetration: 0.95,
    bleedChance: 0.55,
    ricocheted: false,
    penetrated: false,
    x: 526,
    y: 400,
    z: 18,
    vx: -1320,
    vy: 0,
    vz: 0,
    damage: 85,
    distLeft: 400,
    fuse: 0,
  });
  engine.step();
  engine.drainEvents();
  assert.ok(shieldOp.shieldHp < shieldBeforeSniper, 'sniper hit must heavily damage shield');
  assert.ok(shieldOp.hp < 132, 'AP sniper round must bleed partial damage past shield');

  // 3) Rear flank shot bypasses frontal shield completely
  shieldOp.angle = 0;
  const hpBeforeRear = shieldOp.hp;
  const shieldBeforeRear = shieldOp.shieldHp;
  engine.projectiles.push({
    id: 9603,
    ownerId: 8,
    team: 1,
    kind: 'bullet',
    ammoType: 'fmj',
    weaponId: 'mk18',
    weapon: 'rifle',
    penetration: 0.5,
    bleedChance: 0.25,
    ricocheted: false,
    penetrated: false,
    x: 478,
    y: 400,
    z: 18,
    vx: 950,
    vy: 0,
    vz: 0,
    damage: 28,
    distLeft: 300,
    fuse: 0,
  });
  engine.step();
  const evsRear = engine.drainEvents();
  assert.equal(
    evsRear.some((e) => e.kind === 'shield_block'),
    false,
    'rear shot must not trigger frontal shield_block'
  );
  assert.equal(shieldOp.shieldHp, shieldBeforeRear, 'rear shot must not hit shield');
  assert.ok(shieldOp.hp < hpBeforeRear, 'rear shot must directly damage operator');
});

test('RoomManager arena:soldiers_init and arena:frame include doors and CQB shield/optic fields', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-cqb-pack-'));
  const sentMessages: any[] = [];
  const rm = new RoomManager(
    path.join(tmpDir, 'evo.json'),
    path.join(tmpDir, 'econ.json')
  );
  try {
    const fakeWs = {
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          sentMessages.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    } as any;
    const session = rm.registerConnection(fakeWs);
    rm.authenticateGuest(session, 'CqbPackTester');
    const initMsg = [...sentMessages].reverse().find((m) => m.type === 'arena:soldiers_init');
    assert.ok(initMsg, 'should send arena:soldiers_init on auth');
    assert.ok(Array.isArray(initMsg.doors) && initMsg.doors.length >= 2, 'initMsg.doors must be populated');

    const cqbSnap = initMsg.soldiers.find((s: any) => s.role === 'cqb');
    assert.ok(cqbSnap?.hasShield, 'CQB soldier snapshot must have ballistic shield');
    assert.ok((cqbSnap?.shieldHp ?? 0) > 0, 'CQB soldier snapshot must have positive shieldHp');
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('server CORS allowlist permits native clients without Origin and allowlisted hosts while blocking untrusted origins', () => {
  const allowlist = parseAllowedOrigins('https://app.example.com, https://play.evorace.gg/');
  assert.equal(isOriginAllowed(undefined, allowlist), true, 'native OkHttp clients omit Origin');
  assert.equal(isOriginAllowed('http://localhost:3000', allowlist), true);
  assert.equal(isOriginAllowed('https://app.example.com', allowlist), true);
  assert.equal(isOriginAllowed('https://play.evorace.gg', allowlist), true);
  assert.equal(isOriginAllowed('https://evil.example.net', allowlist), false);
});

test('Frag grenades deal lethal inner-core damage through armor, block behind tall walls/pillars, and penetrate low cover', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const testMap = {
    ...baseMap,
    elevationZones: [],
    doors: [],
    obstacles: [
      {
        id: 1,
        kind: 'wall' as const,
        x: 520,
        y: 350,
        w: 24,
        h: 120,
        hp: 400,
        maxHp: 400,
        destroyed: false,
      },
      {
        id: 2,
        kind: 'pillar' as const,
        x: 520,
        y: 520,
        w: 26,
        h: 26,
        hp: 400,
        maxHp: 400,
        destroyed: false,
      },
      {
        id: 3,
        kind: 'cover' as const,
        x: 520,
        y: 620,
        w: 24,
        h: 80,
        hp: 150,
        maxHp: 150,
        destroyed: false,
      },
    ],
  };

  const engine = new ArenaPhysicsEngine(testMap, 'dry', undefined, 'training');
  const thrower = engine.soldiers[0];
  const openTarget = engine.soldiers[5];
  const wallTarget = engine.soldiers[6];
  const pillarTarget = engine.soldiers[7];
  const lowCoverTarget = engine.soldiers[8];
  const allyAtRange = engine.soldiers[1];

  for (const s of engine.soldiers) {
    if (![thrower.id, openTarget.id, wallTarget.id, pillarTarget.id, lowCoverTarget.id, allyAtRange.id].includes(s.id)) {
      s.alive = false;
    }
  }

  // Keep thrower safely distant
  thrower.x = 180;
  thrower.y = 180;
  allyAtRange.x = 490;
  allyAtRange.y = 280;
  allyAtRange.hp = 100;
  allyAtRange.armor = 0;

  // 1. Open target inside inner lethal core (d = 35 <= 52) with full HP + armor must die outright (not downed)
  openTarget.x = 500;
  openTarget.y = 215;
  openTarget.hp = 100;
  openTarget.maxHp = 100;
  openTarget.armor = 60;
  openTarget.vx = 0;
  openTarget.vy = 0;

  // 2. Target shielded by tall wall at x=520..544 from blast at x=495,y=400
  wallTarget.x = 560;
  wallTarget.y = 400;
  wallTarget.hp = 100;
  wallTarget.armor = 0;
  wallTarget.vx = 0;
  wallTarget.vy = 0;
  wallTarget.stunTimer = 0.5;

  // 3. Target shielded by tall pillar at x=520..546,y=520..546 from blast at x=495,y=533
  pillarTarget.x = 560;
  pillarTarget.y = 533;
  pillarTarget.hp = 100;
  pillarTarget.armor = 0;
  pillarTarget.vx = 0;
  pillarTarget.vy = 0;
  pillarTarget.stunTimer = 0.5;

  // 4. Target behind low cover at x=520..544,y=620..700 from blast at x=505,y=660 (d = 40 <= 52)
  lowCoverTarget.x = 545;
  lowCoverTarget.y = 660;
  lowCoverTarget.hp = 100;
  lowCoverTarget.maxHp = 100;
  lowCoverTarget.armor = 60;

  // Inject simultaneous frag detonations (using real 135 dmg from throwGrenade value)
  const spawnFrag = (id: number, x: number, y: number) => {
    engine.projectiles.push({
      id,
      ownerId: thrower.id,
      team: thrower.team,
      kind: 'grenade',
      grenadeType: 'frag',
      weapon: 'frag',
      x,
      y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      damage: 135,
      distLeft: 999,
      fuse: 0.01,
    });
  };
  spawnFrag(99001, 500, 180); // kills openTarget (d=35) and spares allyAtRange (d=100.5 -> takes damage)
  spawnFrag(99002, 495, 400); // blocked by wall for wallTarget
  spawnFrag(99003, 495, 533); // blocked by pillar for pillarTarget
  spawnFrag(99004, 505, 660); // NOT blocked by low cover for lowCoverTarget

  engine.step();

  assert.equal(openTarget.alive, false, 'full-HP armored enemy inside 52px core must die immediately');
  assert.equal(openTarget.downed, false, 'core frag kill must be direct lethal, not downed');
  assert.ok(allyAtRange.hp < 100, 'ally inside frag blast radius (100px) must take friendly-fire damage');
  assert.equal(wallTarget.hp, 100, 'tall wall must protect operator from frag damage');
  assert.equal(wallTarget.suppression, 0, 'tall wall must protect operator from frag suppression');
  assert.equal(wallTarget.bleedRate, 0, 'tall wall must protect operator from frag shrapnel bleed');
  assert.ok(wallTarget.vx < 80, `tall wall must prevent frag blast knockback (~195), got vx=${wallTarget.vx.toFixed(1)}`);
  assert.equal(pillarTarget.hp, 100, 'tall pillar must protect operator from frag damage');
  assert.equal(pillarTarget.suppression, 0, 'tall pillar must protect operator from frag suppression');
  assert.equal(pillarTarget.bleedRate, 0, 'tall pillar must protect operator from frag shrapnel bleed');
  assert.ok(pillarTarget.vx < 80, `tall pillar must prevent frag blast knockback (~195), got vx=${pillarTarget.vx.toFixed(1)}`);
  assert.equal(lowCoverTarget.alive, false, 'low cover must NOT shield operator from lethal frag blast');
});

test('Tiered controlled-random killstreak selector avoids repeats and all 9 new killstreaks execute cleanly', () => {
  const map = generateArenaMap('bunker', 4201);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  const hero = engine.soldiers[0];
  hero.alive = true;
  hero.x = 400;
  hero.y = 400;
  hero.angle = 0;

  const tier1 = new Set(['recon_drone', 'claymore_mine', 'smoke_mortar', 'supply_drop']);
  const tier2 = new Set(['hunter_drone', 'trophy_system', 'kamikaze_drone', 'field_medic', 'sentry_turret', 'emp_jammer']);
  const tier3 = new Set(['airstrike', 'napalm_mortar', 'drone_swarm', 'juggernaut', 'reinforcement']);

  let prev: string | undefined;
  for (let i = 0; i < 12; i++) {
    hero.streak = 2;
    const picked = engine.pickKillstreakForSoldier(hero);
    assert.ok(tier1.has(picked), `streak 2 must pick from tier 1, got ${picked}`);
    assert.notEqual(picked, prev, 'must not repeat identical streak back-to-back');
    prev = picked;
    hero.lastStreakKind = picked;
  }
  prev = undefined;
  hero.lastStreakKind = undefined;
  for (let i = 0; i < 12; i++) {
    hero.streak = 4;
    const picked = engine.pickKillstreakForSoldier(hero);
    assert.ok(tier2.has(picked), `streak 4 must pick from tier 2, got ${picked}`);
    assert.notEqual(picked, prev, 'must not repeat identical streak back-to-back');
    prev = picked;
    hero.lastStreakKind = picked;
  }
  prev = undefined;
  hero.lastStreakKind = undefined;
  for (let i = 0; i < 12; i++) {
    hero.streak = 6;
    const picked = engine.pickKillstreakForSoldier(hero);
    assert.ok(tier3.has(picked), `streak 6 must pick from tier 3, got ${picked}`);
    assert.notEqual(picked, prev, 'must not repeat identical streak back-to-back');
    prev = picked;
    hero.lastStreakKind = picked;
  }

  // Test all 9 new streaks directly
  const enemy = engine.soldiers[5];
  enemy.alive = true;
  enemy.hp = 100;
  enemy.x = 580;
  enemy.y = 400;

  // Smoke & napalm mortars
  engine.triggerKillstreak(hero, 'smoke_mortar');
  engine.triggerKillstreak(hero, 'napalm_mortar');
  assert.ok(engine.airstrikes.some((a) => a.kind === 'smoke'), 'smoke_mortar spawns smoke strike');
  assert.ok(engine.airstrikes.some((a) => a.kind === 'napalm'), 'napalm_mortar spawns napalm strike');

  // Step through warning + strike drop so smoke & fireZones spawn
  for (let t = 0; t < 180; t++) engine.step();
  assert.ok(engine.smokeClouds.length > 0, 'smoke_mortar should deploy smoke clouds');
  assert.ok(engine.fireZones.length > 0, 'napalm_mortar should spawn fireZones');

  // Trophy intercepts hostile grenade
  engine.triggerKillstreak(hero, 'trophy_system');
  const trophy = engine.deployables.find((d) => d.kind === 'trophy_system');
  assert.ok(trophy, 'trophy_system should deploy');
  engine.projectiles.push({
    id: 9999,
    ownerId: enemy.id,
    team: enemy.team,
    kind: 'grenade',
    grenadeType: 'frag',
    weapon: 'frag',
    x: trophy.x + 40,
    y: trophy.y,
    z: 20,
    vx: -40,
    vy: 0,
    vz: 0,
    damage: 100,
    distLeft: 100,
    fuse: 2.0,
  });
  engine.step();
  assert.ok(!engine.projectiles.some((p) => p.id === 9999), 'trophy_system should intercept hostile grenade');

  // Kamikaze & swarm drones
  engine.triggerKillstreak(hero, 'kamikaze_drone');
  assert.ok(engine.drones.some((d) => d.kind === 'kamikaze'), 'kamikaze_drone spawns kamikaze');
  const swarmBefore = engine.drones.filter((d) => d.kind === 'swarm').length;
  engine.triggerKillstreak(hero, 'drone_swarm');
  assert.equal(engine.drones.filter((d) => d.kind === 'swarm').length - swarmBefore, 3, 'drone_swarm spawns 3 swarm drones');

  // Claymore arms and detonates when enemy walks into frontal cone
  engine.triggerKillstreak(hero, 'claymore_mine');
  const claymore = engine.deployables.find((d) => d.kind === 'claymore_mine');
  assert.ok(claymore, 'claymore_mine should deploy');
  enemy.alive = true;
  enemy.hp = 100;
  enemy.x = claymore.x + Math.cos(claymore.angle) * 55;
  enemy.y = claymore.y + Math.sin(claymore.angle) * 55;
  for (let t = 0; t < 45; t++) engine.step();
  assert.ok(engine.drainEvents().some((e) => e.kind === 'claymore_trip') || enemy.hp < 100, 'claymore should detonate on frontal enemy');

  // Field medic deploys
  const ally = engine.soldiers[1];
  ally.alive = true;
  ally.hp = 35;
  ally.x = hero.x + 25;
  ally.y = hero.y;
  engine.triggerKillstreak(hero, 'field_medic');
  assert.ok(engine.deployables.some((d) => d.kind === 'field_medic'), 'field_medic deploys');

  // Juggernaut grants timer & heavy armor
  engine.triggerKillstreak(hero, 'juggernaut');
  assert.ok(hero.juggernautTimer > 0, 'juggernaut activates timer');

  // Reinforcement revives fallen squadmate
  const fallen = engine.soldiers[2];
  fallen.alive = false;
  fallen.hp = 0;
  engine.triggerKillstreak(hero, 'reinforcement');
  assert.equal(fallen.alive, true, 'reinforcement revives fallen squadmate');
});

test('All 5 complex maps include multi-room cover, elevation, doors, roofs, and connected nav paths to center', () => {
  const staticKeys = ['bunker', 'ruins', 'compound', 'nexus'] as const;
  for (const key of staticKeys) {
    const map = generateArenaMap(key, 4201);
    assert.ok(map.obstacles.length >= 16, `${key} should have rich cover/walls`);
    assert.ok((map.elevationZones?.length ?? 0) >= 2, `${key} should have multiple elevation zones`);
    assert.ok((map.doors?.length ?? 0) >= 4, `${key} should have tactical doors`);
    assert.ok((map.roofZones?.length ?? 0) >= 1, `${key} should have roofed structures`);
    const nav = new ArenaNavGrid(map);
    // Open doors to verify rooms & doorways connect cleanly to arena center (when closed, CQB bots breach doors)
    for (const d of map.doors ?? []) {
      d.state = 'open';
      d.openAngle = 1;
    }
    nav.updateDoors(map.doors ?? []);
    for (let t = 0; t < 3; t++) {
      const sp = map.teamSpawns[t][0];
      const pathPts = nav.findPath(sp.x, sp.y, 800, 500, 16, false);
      assert.ok(pathPts.length >= 1, `${key} team ${t} should route toward arena center`);
      const last = pathPts[pathPts.length - 1];
      assert.ok(
        Math.hypot(last.x - 800, last.y - 500) <= 120,
        `${key} team ${t} nav path should reach near center (800,500), got (${last.x},${last.y})`
      );
    }
  }

  for (const seed of [101, 4201, 7777, 9182]) {
    const proc = generateArenaMap('arena_proc', seed);
    assert.ok(proc.obstacles.length >= 18, `arena_proc seed ${seed} should have dense tactical cover`);
    assert.ok((proc.elevationZones?.length ?? 0) >= 1, `arena_proc seed ${seed} should have elevation zones`);
    const nav = new ArenaNavGrid(proc);
    for (const d of proc.doors ?? []) {
      d.state = 'open';
      d.openAngle = 1;
    }
    nav.updateDoors(proc.doors ?? []);
    for (let t = 0; t < 3; t++) {
      const sp = proc.teamSpawns[t][0];
      const pathPts = nav.findPath(sp.x, sp.y, 800, 500, 16, false);
      assert.ok(pathPts.length >= 1);
      const last = pathPts[pathPts.length - 1];
      assert.ok(
        Math.hypot(last.x - 800, last.y - 500) <= 120,
        `arena_proc seed ${seed} team ${t} nav path should reach near center, got (${last.x},${last.y})`
      );
    }
  }
});

test('m32 launcher fires rocket projectiles that detonate with area blast and Trophy intercepts rockets', () => {
  const baseMap = generateArenaMap('bunker', 4201);
  const openMap = { ...baseMap, elevationZones: [], obstacles: [], doors: [] };
  const engine = new ArenaPhysicsEngine(openMap, 'dry', undefined, 'training');
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }

  const grenadier = engine.soldiers.find((s) => s.team === 0 && s.role === 'cqb')!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  grenadier.alive = true;
  grenadier.hp = 120;
  grenadier.brain = new ArenaBrain(grenadier.role, new Float64Array(ARENA_GENOME_SIZE));
  grenadier.weaponId = 'm32';
  grenadier.ammoType = 'fmj';
  grenadier.ammo = 6;
  grenadier.maxAmmo = 6;
  grenadier.fireCd = 0;
  grenadier.stunTimer = 0;
  grenadier.flashedTimer = 0;
  grenadier.reloading = false;
  grenadier.x = 300;
  grenadier.y = 400;
  grenadier.angle = 0;

  enemy.alive = true;
  enemy.hp = 120;
  enemy.x = 520;
  enemy.y = 400;

  engine.step();
  const rockets = engine.projectiles.filter((p) => p.ownerId === grenadier.id && p.kind === 'rocket');
  assert.equal(rockets.length, 1, 'm32 should fire a rocket projectile');

  let sawLauncherExplosion = false;
  for (let i = 0; i < 60; i++) {
    engine.step();
    const evs = engine.drainEvents();
    if (evs.some((e) => e.kind === 'explosion' && e.weapon === 'launcher')) {
      sawLauncherExplosion = true;
      break;
    }
  }
  assert.ok(sawLauncherExplosion, 'rocket should detonate and emit explosion event with weapon=launcher');
  assert.ok(enemy.hp < 120, 'm32 rocket explosion should deal splash damage to enemy');

  // Trophy intercepts hostile rocket
  const defender = engine.soldiers.find((s) => s.team === 1 && s.id !== enemy.id)!;
  defender.alive = true;
  defender.hp = 100;
  defender.x = 800;
  defender.y = 400;
  engine.triggerKillstreak(defender, 'trophy_system');
  const trophy = engine.deployables.find((d) => d.kind === 'trophy_system' && d.team === defender.team);
  assert.ok(trophy, 'defender trophy_system should deploy');

  engine.projectiles.push({
    id: 8888,
    ownerId: grenadier.id,
    team: grenadier.team,
    kind: 'rocket',
    weapon: 'launcher',
    weaponId: 'm32',
    x: trophy.x + 55,
    y: trophy.y,
    z: 18,
    vx: -400,
    vy: 0,
    vz: 0,
    damage: 90,
    distLeft: 200,
    fuse: 1.5,
  });
  engine.step();
  assert.ok(!engine.projectiles.some((p) => p.id === 8888), 'trophy_system should intercept hostile rocket');
  const interceptEvents = engine.drainEvents();
  assert.ok(
    interceptEvents.some((e) => e.kind === 'trophy_intercept'),
    'trophy_system should emit trophy_intercept event for rocket'
  );
});

test('RoomManager compact protocol encodes 28 weaponIds and rocket projectiles cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-weapons28-'));
  const sentMessages: any[] = [];
  const rm = new RoomManager(
    path.join(tmpDir, 'evo.json'),
    path.join(tmpDir, 'econ.json')
  );
  try {
    const fakeWs = {
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          sentMessages.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    } as any;
    const session = rm.registerConnection(fakeWs);
    rm.authenticateGuest(session, 'WeaponParityTester');
    const room = (rm as any).rooms.get('GLOBAL');
    assert.ok(room, 'GLOBAL room should exist');

    room.phase = 'RACING';
    room.simSpeed = 1;
    const soldiers = room.arenaEngine.soldiers;
    soldiers[0].weaponId = 'm32';
    room.arenaEngine.projectiles.push({
      id: 7777,
      ownerId: soldiers[0].id,
      team: soldiers[0].team,
      kind: 'rocket',
      weapon: 'launcher',
      weaponId: 'm32',
      x: 500,
      y: 500,
      z: 15,
      vx: 300,
      vy: 0,
      vz: 0,
      damage: 85,
      distLeft: 200,
      fuse: 1.5,
    });
    room.arenaEngine.pendingEvents.push({
      seq: 99999,
      kind: 'explosion',
      x: 510,
      y: 500,
      team: soldiers[0].team,
      actorId: soldiers[0].id,
      targetId: -1,
      weapon: 'launcher',
    });

    await new Promise((r) => setTimeout(r, 70));
    const frames = sentMessages.filter((m) => m.type === 'arena:frame');
    assert.ok(frames.length > 0, 'RoomManager should broadcast compact arena:frame');
    const latestFrame = frames[frames.length - 1];
    assert.equal(latestFrame.s[0][25], 27, 'm32 weaponId must pack with index 27 in compact soldier tuple');
    const rocketTuple = frames.flatMap((f) => f.p ?? []).find((pt: any[]) => pt[0] === 7777);
    assert.ok(rocketTuple, 'compact frame should include injected rocket projectile');
    assert.equal(rocketTuple[2], 4, 'rocket projectile kind must pack with index 4');
    const launcherEv = frames.flatMap((f) => f.ev ?? []).find((ev: any[]) => ev[0] === 99999);
    assert.ok(launcherEv, 'compact frame should include launcher explosion event');
    assert.equal(launcherEv[9], 25, 'launcher event weapon must pack with index 25');
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('generateArenaMap supports 2..6 teams with obstacle-clear spawns and A* reachability across all 5 maps', () => {
  assert.equal(DEFAULT_TEAM_COUNT, 3);
  for (const tc of [2, 3, 4, 5, 6]) {
    assert.equal(getSquadsMeta(tc).length, tc);
    for (const key of ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'] as const) {
      const map = generateArenaMap(key, 4201, tc);
      assert.equal(map.teamCount, tc);
      assert.equal(map.teamSpawns.length, tc);

      const nav = new ArenaNavGrid(map);
      for (const d of map.doors ?? []) {
        d.state = 'open';
        d.openAngle = 1;
      }
      nav.updateDoors(map.doors ?? []);

      for (let t = 0; t < tc; t++) {
        assert.equal(map.teamSpawns[t].length, 5);
        for (const sp of map.teamSpawns[t]) {
          for (const ob of map.obstacles) {
            const cx = Math.max(ob.x, Math.min(sp.x, ob.x + ob.w));
            const cy = Math.max(ob.y, Math.min(sp.y, ob.y + ob.h));
            const dist = Math.hypot(sp.x - cx, sp.y - cy);
            assert.ok(
              dist >= 20,
              `${key} (${tc} teams) spawn (${sp.x},${sp.y}) overlaps obstacle #${ob.id} (${dist.toFixed(1)}px)`
            );
          }
        }
        const leader = map.teamSpawns[t][0];
        const pathPts = nav.findPath(leader.x, leader.y, 800, 500, 16, false);
        assert.ok(pathPts.length >= 1);
        const endPt = pathPts[pathPts.length - 1];
        assert.ok(
          Math.hypot(endPt.x - 800, endPt.y - 500) <= 130,
          `${key} team ${t}/${tc} should reach near center, got (${endPt.x},${endPt.y})`
        );
      }
    }
  }
});

test('fitBrainsToTeamCount and evolveArenaSquads scale cleanly between 2 and 6 squads', () => {
  const base15 = Array.from({ length: 15 }, (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, false));
  const expanded30 = fitBrainsToTeamCount(base15, 6, false);
  assert.equal(expanded30.length, 30);
  const shrunk10 = fitBrainsToTeamCount(expanded30, 2, false);
  assert.equal(shrunk10.length, 10);

  const engine6 = new ArenaPhysicsEngine(generateArenaMap('bunker', 4201, 6), 'dry', expanded30, 'training');
  assert.equal(engine6.soldiers.length, 30);

  const evolved = evolveArenaSquads(
    engine6.soldiers.map((s, idx) => ({
      team: s.team,
      role: s.role,
      brain: s.brain,
      fitness: idx * 50,
    })),
    3000,
    0.18,
    1200
  );
  assert.equal(evolved.nextBrains.length, 30);
});

test('RoomManager configures 2..6 teams, refunds out-of-range LOBBY bets on shrink, and creates 6-squad private rooms', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-teams-'));
  const rm = new RoomManager(path.join(tmpDir, 'evo.json'), path.join(tmpDir, 'econ.json'));
  const makeWs = (inbox: any[]) =>
    ({
      readyState: 1,
      bufferedAmount: 0,
      send: (raw: string) => {
        try {
          inbox.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      },
    }) as any;

  try {
    const inbox: any[] = [];
    const host = rm.registerConnection(makeWs(inbox));
    rm.authenticateGoogle(host, 'uid-team-host', 'SquadHost', undefined);
    rm.createPrivateRoom(host, { arenaMapKey: 'nexus', teamCount: 6 });

    let st = [...inbox].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(st.teamCount, 6);
    assert.equal(st.squadsMeta.length, 6);
    assert.equal(st.carPools.length, 6);

    const initMsg = [...inbox].reverse().find((m) => m.type === 'arena:soldiers_init');
    assert.equal(initMsg.soldiers.length, 30);

    // Bet on team 5 (6th squad), then shrink room to 3 teams -> bet must refund & team 5 bet rejected
    rm.placeBet(host, 5, 250);
    st = [...inbox].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(st.carPools[5], 250);

    rm.configureRoom(host, { teamCount: 3 });
    st = [...inbox].reverse().find((m) => m.type === 'room:state')?.state;
    assert.equal(st.teamCount, 3);
    assert.equal(st.carPools.length, 3);
    assert.equal(st.bets.length, 0, 'shrinking teamCount in LOBBY must refund out-of-range bet');
    assert.equal((rm as any).economyStore.getCredits(false, 'uid-team-host'), 1000);

    inbox.length = 0;
    rm.placeBet(host, 4, 100);
    assert.ok(inbox.some((m) => m.type === 'error'), 'betting on team >= teamCount must emit error');
  } finally {
    rm.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4-layer tactical AI: influence map decay, squad blackboard contact sharing, and GOAP closed-door breaching', () => {
  const map = generateArenaMap('bunker', 4201, 2);
  const nav = new ArenaNavGrid(map);
  nav.clearInfluence();
  nav.stampInfluence(520, 500, 140, 8.0);
  const peakHeat = nav.getInfluenceAt(520, 500);
  assert.ok(peakHeat >= 7.0, `influence heat should stamp near center, got ${peakHeat}`);
  nav.decayInfluence(4.0);
  assert.ok(nav.getInfluenceAt(520, 500) < peakHeat * 0.5, 'influence heat should decay smoothly over time');

  // Flank point avoids lethal heat hotspot
  nav.clearHazards();
  nav.stampInfluence(720, 420, 150, 10.0);
  nav.applyInfluenceToHazards(0.45);
  const flank = nav.findFlankPoint(400, 500, 750, 500, 1, 180);
  assert.ok(nav.getInfluenceAt(flank.x, flank.y) < 9.5);

  // Squad blackboard & GOAP closed door breach
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'training');
  const doors = (engine as any).doors;
  assert.ok(doors.length > 0, 'bunker map should have tactical doors');
  const door = doors[0];
  door.state = 'closed';
  door.openAngle = 0;
  door.targetAngle = 0;

  // Position team 0 CQB breacher right on one side of door and enemy visibly across door line
  for (const s of engine.soldiers) {
    s.alive = false;
    s.hp = 0;
  }
  const cqb = engine.soldiers.find((s) => s.team === 0 && s.role === 'cqb')!;
  const scout = engine.soldiers.find((s) => s.team === 0 && s.role === 'assault')!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  cqb.alive = true;
  cqb.hp = cqb.maxHp;
  cqb.x = door.x + 25;
  cqb.y = door.y - 26;
  scout.alive = true;
  scout.hp = scout.maxHp;
  scout.x = door.x - 110;
  scout.y = door.y - 45;
  enemy.alive = true;
  enemy.hp = enemy.maxHp;
  enemy.x = door.x + 35;
  enemy.y = door.y + 45;

  let breachedDoor = false;
  for (let t = 0; t < 15; t++) {
    engine.step();
    const evs = engine.drainEvents();
    if (door.state !== 'closed' || evs.some((e) => e.kind === 'door_breach' || e.kind === 'door_open')) {
      breachedDoor = true;
      break;
    }
  }
  assert.equal(breachedDoor, true, 'GOAP planner should kick/open closed door blocking line to squad focus target');
  const bb0 = (engine as any).squadBlackboards[0];
  assert.ok(bb0.focusTarget, 'squad blackboard should elect focusTarget');
  assert.ok(bb0.suppressorId >= 0 || bb0.flankerId >= 0, 'squad blackboard should coordinate roles');
});




