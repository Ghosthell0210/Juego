import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaPhysicsEngine } from './arenaPhysics';
import { fitBrainsToTeamCount } from './arenaNeural';
import type { ArenaMapData, ArenaObstacle } from '../shared/types';

function makeWall(id: number, x: number, y: number, w: number, h: number): ArenaObstacle {
  return {
    id,
    x,
    y,
    w,
    h,
    kind: 'wall',
    hp: 9999,
    maxHp: 9999,
    destroyed: false,
  };
}

function makeControlledMap(obstacles: ArenaObstacle[] = []): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Test Non-Omniscience',
    width: 1600,
    height: 1000,
    seed: 707,
    obstacles,
    elevationZones: [],
    doors: [],
    teamSpawns: [
      [
        { x: 260, y: 500 },
        { x: 260, y: 540 },
        { x: 220, y: 500 },
        { x: 220, y: 540 },
        { x: 240, y: 460 },
      ],
      [
        { x: 1320, y: 500 },
        { x: 1320, y: 540 },
        { x: 1360, y: 500 },
        { x: 1360, y: 540 },
        { x: 1340, y: 460 },
      ],
    ],
  };
}

function isolatePair(engine: ArenaPhysicsEngine) {
  const ally = engine.soldiers.find((s) => s.team === 0)!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    s.alive = s.id === ally.id || s.id === enemy.id;
    s.downed = false;
    s.vx = 0;
    s.vy = 0;
  }
  return { ally, enemy };
}

test('Fase A (1): enemy behind a wall / outside LoS never becomes focusTarget', () => {
  const wall = makeWall(1, 760, 0, 80, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const { ally, enemy } = isolatePair(engine);
  ally.x = 500;
  ally.y = 500;
  enemy.x = 1100;
  enemy.y = 500;

  for (let i = 0; i < 6; i++) engine.step();

  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.blackboards[0].contactCount, 0);
  assert.equal(overlay.blackboards[0].focusTargetId, -1);
  assert.equal(ally.lastEnemyId, -1);
  assert.equal(ally.aiming, false);
});

test('Fase A (2): moving an unseen enemy does not alter agent goal or targeting', () => {
  const wall = makeWall(1, 760, 0, 80, 1000);
  const engineA = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const engineB = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');

  // Share exact identical brains so NN outputs are identical across both runs
  for (let i = 0; i < engineA.soldiers.length; i++) {
    engineB.soldiers[i].brain = engineA.soldiers[i].brain;
  }

  const pairA = isolatePair(engineA);
  const pairB = isolatePair(engineB);

  pairA.ally.x = 500;
  pairA.ally.y = 500;
  pairA.ally.angle = 0;
  pairA.enemy.x = 1050;
  pairA.enemy.y = 200;

  pairB.ally.x = 500;
  pairB.ally.y = 500;
  pairB.ally.angle = 0;
  pairB.enemy.x = 1400;
  pairB.enemy.y = 880;

  engineA.step();
  engineB.step();

  assert.equal(pairA.ally.aiState, pairB.ally.aiState);
  assert.equal(pairA.ally.aiGoalX, pairB.ally.aiGoalX);
  assert.equal(pairA.ally.aiGoalY, pairB.ally.aiGoalY);
  assert.equal(pairA.ally.angle, pairB.ally.angle);
  assert.equal(pairA.ally.lastEnemyId, -1);
  assert.equal(pairB.ally.lastEnemyId, -1);
});

test('Fase A (3): seen enemy lost behind cover stays valid contact using last-known position during TTL', () => {
  const wall = makeWall(1, 760, 0, 80, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const { ally, enemy } = isolatePair(engine);

  // Place both on the same side of the wall first so ally sees enemy clearly
  ally.x = 400;
  ally.y = 500;
  ally.angle = 0;
  enemy.x = 640;
  enemy.y = 500;
  engine.step();

  const seenX = ally.lastEnemyX;
  const seenY = ally.lastEnemyY;
  assert.equal(ally.lastEnemyId, enemy.id);
  assert.ok(Math.abs(seenX - 640) < 25, `Expected lastEnemyX near 640, got ${seenX}`);

  // Hide enemy behind wall and move far away while still inside contact TTL
  enemy.x = 1400;
  enemy.y = 120;
  enemy.vx = 0;
  enemy.vy = 0;
  for (let i = 0; i < 10; i++) engine.step();

  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.blackboards[0].contactCount, 1);
  assert.equal(overlay.blackboards[0].focusTargetId, enemy.id);
  assert.ok(Math.abs(ally.lastEnemyX - seenX) < 1e-3, 'Contact X must NOT magically track moved unseen enemy');
  assert.ok(Math.abs(ally.lastEnemyY - seenY) < 1e-3, 'Contact Y must NOT magically track moved unseen enemy');
});

test('Fase A (4): after contact TTL expires, agent drops contact and does not re-locate enemy globally', () => {
  const wall = makeWall(1, 760, 0, 80, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const { ally, enemy } = isolatePair(engine);

  ally.x = 400;
  ally.y = 500;
  ally.angle = 0;
  enemy.x = 620;
  enemy.y = 500;
  engine.step();
  engine.step();

  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].focusTargetId, enemy.id);

  // Move enemy behind wall and advance simulation past 6.5s contact TTL (DT = 1/60 -> 405 ticks = 6.75s)
  enemy.x = 1250;
  enemy.y = 500;
  for (let i = 0; i < 405; i++) {
    // Keep ally safely on left side of wall so it cannot re-establish LoS
    ally.x = Math.min(ally.x, 520);
    ally.hp = ally.maxHp; // prevent storm damage outside shrinking ring from killing ally
    enemy.x = 1250;
    enemy.y = 500;
    enemy.hp = enemy.maxHp;
    engine.step();
  }

  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.blackboards[0].contactCount, 0);
  assert.equal(overlay.blackboards[0].focusTargetId, -1);
  assert.equal(ally.lastEnemyId, -1);
});

test('Fase A (5): directly visible enemy is detected, recorded in contacts, and selected as focusTarget', () => {
  const engine = new ArenaPhysicsEngine(makeControlledMap(), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const { ally, enemy } = isolatePair(engine);

  ally.x = 450;
  ally.y = 500;
  ally.angle = 0;
  enemy.x = 750;
  enemy.y = 500;

  engine.step();
  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].contactCount, 1);
  assert.equal(ally.lastEnemyId, enemy.id);

  // Next tick updates SquadBlackboard from recorded contacts
  engine.step();
  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.blackboards[0].contactCount, 1);
  assert.equal(overlay.blackboards[0].focusTargetId, enemy.id);
});

test('Fase A (6): death of a tracked enemy clears the squad contact and focusTarget', () => {
  const engine = new ArenaPhysicsEngine(makeControlledMap(), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const { ally, enemy } = isolatePair(engine);

  ally.x = 450;
  ally.y = 500;
  enemy.x = 700;
  enemy.y = 500;
  engine.step();
  engine.step();

  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].focusTargetId, enemy.id);

  enemy.alive = false;
  enemy.hp = 0;
  engine.step();

  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.blackboards[0].contactCount, 0);
  assert.equal(overlay.blackboards[0].focusTargetId, -1);
  assert.equal(ally.lastEnemyId, -1);
});

test('Fase A (7): no fallback selects unknown enemy even when reloading, wounded, or carrying grenades', () => {
  const wall = makeWall(1, 760, 0, 80, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const { ally, enemy } = isolatePair(engine);

  ally.x = 500;
  ally.y = 500;
  ally.hp = 35;
  ally.ammo = 0;
  ally.reloading = true;
  ally.reloadTimer = 1.5;
  ally.grenadeQueue = ['frag', 'flashbang'];
  ally.grenadeCd = 0;

  // Outside LoS AND beyond visionRange
  enemy.x = 1480;
  enemy.y = 500;

  engine.step();

  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.blackboards[0].contactCount, 0);
  assert.equal(overlay.blackboards[0].focusTargetId, -1);
  assert.equal(ally.lastEnemyId, -1);
  assert.equal(ally.pendingGrenade, undefined);
  assert.notEqual(ally.aiState, 'reload_cover');
  assert.notEqual(ally.aiState, 'retreat');
});

test('Fase B (1): squad radio enforces range limit (520px) and delay (0.25s) using last-known coordinates', () => {
  const wall = makeWall(1, 680, 0, 60, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const team0 = engine.soldiers.filter((s) => s.team === 0);
  const spotter = team0[0];
  const nearMate = team0[1];
  const farMate = team0[2];
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  for (const s of engine.soldiers) {
    s.alive = s.id === spotter.id || s.id === nearMate.id || s.id === farMate.id || s.id === enemy.id;
    s.downed = false;
    s.vx = 0;
    s.vy = 0;
  }

  // Spotter sees enemy on right side? Keep spotter and enemy on right side, mates on left side of wall so ONLY radio can inform mates
  spotter.x = 880;
  spotter.y = 500;
  enemy.x = 1080;
  enemy.y = 500;
  nearMate.x = 560; // 320px from spotter (<= 520px), behind wall
  nearMate.y = 500;
  farMate.x = 180; // 700px from spotter (> 520px), behind wall
  farMate.y = 500;

  engine.step();
  assert.equal(spotter.lastEnemyId, enemy.id);
  // Before SQUAD_RADIO_DELAY (0.25s), mates must NOT have received the radio contact yet
  assert.equal(nearMate.lastEnemyId, -1);
  assert.equal(farMate.lastEnemyId, -1);

  // Move enemy out of spotter LoS (still inside TTL) and advance past 0.25s delay (20 ticks = 0.33s)
  enemy.x = 1520;
  enemy.y = 920;
  const seenX = spotter.lastEnemyX;
  for (let i = 0; i < 20; i++) {
    spotter.x = 880;
    spotter.y = 500;
    nearMate.x = 560;
    nearMate.y = 500;
    farMate.x = 180;
    farMate.y = 500;
    enemy.x = 1520;
    enemy.y = 920;
    engine.step();
  }

  assert.equal(nearMate.lastEnemyId, enemy.id, 'Nearby teammate must receive relayed contact after radio delay');
  assert.ok(Math.abs(nearMate.lastEnemyX - seenX) < 1e-3, 'Relayed contact must keep last-known position, not live enemy X');
  assert.equal(farMate.lastEnemyId, -1, 'Distant teammate beyond 520px radio range must NOT receive contact');
});

test('Fase B (2): enemy EMP jammer blocks radio contact relay between teammates', () => {
  const wall = makeWall(1, 680, 0, 60, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const team0 = engine.soldiers.filter((s) => s.team === 0);
  const spotter = team0[0];
  const nearMate = team0[1];
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  for (const s of engine.soldiers) {
    s.alive = s.id === spotter.id || s.id === nearMate.id || s.id === enemy.id;
    s.downed = false;
  }

  spotter.x = 860;
  spotter.y = 500;
  enemy.x = 1040;
  enemy.y = 500;
  nearMate.x = 560;
  nearMate.y = 500;

  // Enemy EMP jammer covering the receiver
  engine.deployables.push({
    id: 901,
    ownerId: enemy.id,
    team: 1,
    kind: 'emp_jammer',
    x: nearMate.x,
    y: nearMate.y,
    z: 0,
    angle: 0,
    hp: 100,
    maxHp: 100,
    ttl: 12,
    fireCd: 0,
    activeTimer: 12,
    stunTimer: 0,
    usesLeft: 1,
  });

  for (let i = 0; i < 25; i++) {
    spotter.x = 860;
    spotter.y = 500;
    nearMate.x = 560;
    nearMate.y = 500;
    enemy.x = 1040;
    enemy.y = 500;
    engine.step();
  }

  assert.equal(spotter.lastEnemyId, enemy.id, 'Spotter still has direct local sight');
  assert.equal(nearMate.lastEnemyId, -1, 'Jammed teammate must NOT receive squad radio contact');
});

test('Fase B (3): recon drone scans only within 420px without tall walls and respects radio delay', () => {
  const wall = makeWall(1, 900, 0, 60, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const ally = engine.soldiers.find((s) => s.team === 0)!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  for (const s of engine.soldiers) {
    s.alive = s.id === ally.id || s.id === enemy.id;
    s.downed = false;
  }

  ally.x = 200;
  ally.y = 500;
  enemy.x = 1150; // behind tall wall
  enemy.y = 500;

  engine.drones.push({
    id: 501,
    ownerId: ally.id,
    team: 0,
    kind: 'recon',
    x: 420,
    y: 500,
    z: 80,
    angle: 0,
    hp: 70,
    maxHp: 70,
    ttl: 12,
    fireCd: 10,
    firingTimer: 0,
    stunTimer: 0,
    orbitPhase: 0,
  });

  engine.step();
  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].contactCount, 0, 'Recon drone must NOT spot enemy beyond 420px or behind tall wall');

  // Move enemy onto open same side within 420px of drone, but separate ally from enemy with a wall so only drone sees enemy
  engine.map.obstacles.push(makeWall(2, 420, 0, 40, 1000));
  enemy.x = 760;
  enemy.y = 500;
  engine.drones[0].x = 500;
  engine.drones[0].y = 500;
  engine.step();
  engine.step();

  // Contact exists in blackboard, but before SQUAD_RADIO_DELAY (0.25s) it must NOT become focusTarget or ally memory
  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].contactCount, 1);
  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].focusTargetId, -1);
  assert.equal(ally.lastEnemyId, -1);

  // Advance past 0.25s (20 ticks = 0.33s) keeping drone within 520px of ally
  for (let i = 0; i < 20; i++) {
    ally.x = 200;
    ally.y = 500;
    engine.drones[0].x = 500;
    engine.drones[0].y = 500;
    enemy.x = 760;
    enemy.y = 500;
    engine.step();
  }

  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].contactCount, 1);
  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].focusTargetId, enemy.id);
  assert.equal(ally.lastEnemyId, enemy.id);
});

function copyBrains(src: ArenaPhysicsEngine, dst: ArenaPhysicsEngine) {
  for (let i = 0; i < src.soldiers.length; i++) {
    dst.soldiers[i].brain = src.soldiers[i].brain;
  }
}

function makeDoor(id: number, x: number, y: number) {
  return {
    id,
    x,
    y,
    length: 70,
    baseAngle: Math.PI / 2,
    swingDir: 1 as const,
    openAngle: 0,
    targetAngle: 0,
    state: 'closed' as const,
    material: 'wood' as const,
    hp: 100,
    maxHp: 100,
    elevation: 0,
  };
}

test('CHATGPT-004 (1): out-of-range agent gets no tactical roles and its decisions are invariant to unseen enemy', () => {
  const wall = makeWall(1, 680, 0, 60, 1000);
  const mapA = makeControlledMap([wall]);
  const mapB = makeControlledMap([wall]);
  mapA.doors = [makeDoor(1, 210, 465)];
  mapB.doors = [makeDoor(1, 210, 465)];

  const engineA = new ArenaPhysicsEngine(mapA, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const engineB = new ArenaPhysicsEngine(mapB, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  copyBrains(engineA, engineB);

  const setup = (eng: ArenaPhysicsEngine, enemyY: number) => {
    const t0 = eng.soldiers.filter((s) => s.team === 0);
    const spotter = t0[0];
    const farMate = t0[1];
    const enemy = eng.soldiers.find((s) => s.team === 1)!;
    for (const s of eng.soldiers) {
      s.alive = s.id === spotter.id || s.id === farMate.id || s.id === enemy.id;
      s.downed = false;
      s.vx = 0;
      s.vy = 0;
    }
    spotter.x = 880;
    spotter.y = 500;
    spotter.angle = 0;
    enemy.x = 1080;
    enemy.y = enemyY;
    farMate.x = 180; // 700px from spotter (> 520px radio range), behind wall and next to closed door
    farMate.y = 500;
    farMate.angle = 0;
    return { spotter, farMate, enemy };
  };

  const a = setup(engineA, 500);
  const b = setup(engineB, 560);

  for (let i = 0; i < 24; i++) {
    a.spotter.x = 880; a.spotter.y = 500; a.farMate.x = 180; a.farMate.y = 500; a.enemy.x = 1080; a.enemy.y = 500;
    b.spotter.x = 880; b.spotter.y = 500; b.farMate.x = 180; b.farMate.y = 500; b.enemy.x = 1080; b.enemy.y = 560;
    engineA.step();
    engineB.step();
  }

  const bbA = engineA.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bbA.focusTargetId, a.enemy.id);
  assert.equal(bbA.suppressorId, a.spotter.id, 'Spotter who sees enemy can be suppressor');
  assert.notEqual(bbA.suppressorId, a.farMate.id, 'Out-of-range teammate must NOT be suppressor');
  assert.notEqual(bbA.flankerId, a.farMate.id, 'Out-of-range teammate must NOT be flanker');
  assert.notEqual(bbA.breacherId, a.farMate.id, 'Out-of-range teammate must NOT be breacher');
  assert.equal(a.farMate.lastEnemyId, -1);

  // Per-agent behavioral invariance despite unseen enemy at different position
  assert.equal(a.farMate.aiState, b.farMate.aiState);
  assert.equal(a.farMate.aiGoalX, b.farMate.aiGoalX);
  assert.equal(a.farMate.aiGoalY, b.farMate.aiGoalY);
  assert.equal(a.farMate.angle, b.farMate.angle);
});

test('CHATGPT-004 (2): in-range teammate receives role and contact only AFTER 0.25s delay even under continuous sight', () => {
  const wall = makeWall(1, 680, 0, 60, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const t0 = engine.soldiers.filter((s) => s.team === 0);
  const spotter = t0[0];
  const nearMate = t0[1];
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  for (const s of engine.soldiers) {
    s.alive = s.id === spotter.id || s.id === nearMate.id || s.id === enemy.id;
    s.downed = false;
  }

  // Spotter sees enemy continuously; nearMate is 320px away behind wall
  for (let i = 0; i < 10; i++) { // ~0.167s < 0.25s SQUAD_RADIO_DELAY
    spotter.x = 880; spotter.y = 500;
    nearMate.x = 560; nearMate.y = 500;
    enemy.x = 1060; enemy.y = 500;
    engine.step();
  }

  const bbBefore = engine.getAiTelemetryOverlay().blackboards[0];
  assert.equal(spotter.lastEnemyId, enemy.id);
  assert.equal(nearMate.lastEnemyId, -1, 'Before 0.25s delay, nearMate must NOT have contact');
  assert.notEqual(bbBefore.suppressorId, nearMate.id);
  assert.notEqual(bbBefore.flankerId, nearMate.id);
  assert.notEqual(bbBefore.breacherId, nearMate.id);

  // Continue tracking enemy past 0.25s (deliveredAt must NOT keep resetting)
  for (let i = 0; i < 15; i++) { // total 25 ticks = ~0.417s > 0.25s
    spotter.x = 880; spotter.y = 500;
    nearMate.x = 560; nearMate.y = 500;
    enemy.x = 1060; enemy.y = 500;
    engine.step();
  }

  const bbAfter = engine.getAiTelemetryOverlay().blackboards[0];
  assert.equal(nearMate.lastEnemyId, enemy.id, 'After 0.25s delay under continuous sight, nearMate must receive contact');
  assert.ok(
    bbAfter.suppressorId === nearMate.id || bbAfter.flankerId === nearMate.id,
    'After 0.25s delay, nearMate becomes eligible for shared tactical role'
  );
});

test('CHATGPT-004 (3): EMP-jammed teammate is excluded from blackboard roles and decisions remain invariant', () => {
  const wall = makeWall(1, 680, 0, 60, 1000);
  const mapA = makeControlledMap([wall]);
  const mapB = makeControlledMap([wall]);
  mapA.doors = [makeDoor(1, 580, 465)];
  mapB.doors = [makeDoor(1, 580, 465)];

  const engineA = new ArenaPhysicsEngine(mapA, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const engineB = new ArenaPhysicsEngine(mapB, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  copyBrains(engineA, engineB);

  const setup = (eng: ArenaPhysicsEngine, enemyY: number) => {
    const t0 = eng.soldiers.filter((s) => s.team === 0);
    const spotter = t0[0];
    const jammedMate = t0[1];
    const enemy = eng.soldiers.find((s) => s.team === 1)!;
    for (const s of eng.soldiers) {
      s.alive = s.id === spotter.id || s.id === jammedMate.id || s.id === enemy.id;
      s.downed = false;
    }
    spotter.x = 880; spotter.y = 500;
    jammedMate.x = 560; jammedMate.y = 500; jammedMate.angle = 0;
    enemy.x = 1080; enemy.y = enemyY;
    eng.deployables.push({
      id: 910,
      ownerId: enemy.id,
      team: 1,
      kind: 'emp_jammer',
      x: 560,
      y: 500,
      z: 0,
      angle: 0,
      hp: 100,
      maxHp: 100,
      ttl: 12,
      fireCd: 0,
      activeTimer: 12,
      stunTimer: 0,
      usesLeft: 1,
    });
    return { spotter, jammedMate, enemy };
  };

  const a = setup(engineA, 500);
  const b = setup(engineB, 560);

  for (let i = 0; i < 25; i++) {
    a.spotter.x = 880; a.spotter.y = 500; a.jammedMate.x = 560; a.jammedMate.y = 500; a.enemy.x = 1080; a.enemy.y = 500;
    b.spotter.x = 880; b.spotter.y = 500; b.jammedMate.x = 560; b.jammedMate.y = 500; b.enemy.x = 1080; b.enemy.y = 560;
    engineA.step();
    engineB.step();
  }

  const bbA = engineA.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bbA.focusTargetId, a.enemy.id);
  assert.equal(a.jammedMate.lastEnemyId, -1);
  assert.notEqual(bbA.suppressorId, a.jammedMate.id);
  assert.notEqual(bbA.flankerId, a.jammedMate.id);
  assert.notEqual(bbA.breacherId, a.jammedMate.id);

  assert.equal(a.jammedMate.aiState, b.jammedMate.aiState);
  assert.equal(a.jammedMate.aiGoalX, b.jammedMate.aiGoalX);
  assert.equal(a.jammedMate.aiGoalY, b.jammedMate.aiGoalY);
  assert.equal(a.jammedMate.angle, b.jammedMate.angle);
});

test('CHATGPT-004 (4): recon drone enforces receiver range (520px), delay (0.25s), EMP block on drone/receiver, and last-known pos', () => {
  const wall = makeWall(1, 920, 0, 60, 1000);
  const engine = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const t0 = engine.soldiers.filter((s) => s.team === 0);
  const nearMate = t0[0];
  const jammedMate = t0[1];
  const farMate = t0[2];
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  for (const s of engine.soldiers) {
    s.alive = s.id === nearMate.id || s.id === jammedMate.id || s.id === farMate.id || s.id === enemy.id;
    s.downed = false;
  }

  // Place a second wall separating teammates from enemy so ONLY the recon drone can inform them
  engine.map.obstacles.push(makeWall(2, 620, 0, 50, 1000));

  engine.drones.push({
    id: 601,
    ownerId: nearMate.id,
    team: 0,
    kind: 'recon',
    x: 720,
    y: 500,
    z: 80,
    angle: 0,
    hp: 70,
    maxHp: 70,
    ttl: 15,
    fireCd: 10,
    firingTimer: 0,
    stunTimer: 0,
    orbitPhase: 0,
  });

  // Jam only jammedMate (far enough from drone at x=720 that drone is NOT jammed: |400-720|=320 > 220)
  engine.deployables.push({
    id: 920,
    ownerId: enemy.id,
    team: 1,
    kind: 'emp_jammer',
    x: 400,
    y: 700,
    z: 0,
    angle: 0,
    hp: 100,
    maxHp: 100,
    ttl: 15,
    fireCd: 0,
    activeTimer: 15,
    stunTimer: 0,
    usesLeft: 1,
  });

  const pinActors = (ex: number, ey: number) => {
    nearMate.x = 400; nearMate.y = 350;   // dist to drone (720,500) = 353px (<= 520px)
    jammedMate.x = 400; jammedMate.y = 700; // dist to drone = 377px (<= 520px), inside EMP jammer
    farMate.x = 120; farMate.y = 500;     // dist to drone = 600px (> 520px)
    enemy.x = ex; enemy.y = ey;
    engine.drones[0].x = 720; engine.drones[0].y = 500;
  };

  // Initial scan (tick 1-3): still inside 0.25s delay
  for (let i = 0; i < 3; i++) {
    pinActors(840, 500);
    engine.step();
  }
  let bb = engine.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bb.contactCount, 1);
  assert.equal(bb.focusTargetId, -1, 'Recon contact must NOT activate before 0.25s');
  assert.equal(nearMate.lastEnemyId, -1);
  assert.equal(jammedMate.lastEnemyId, -1);
  assert.equal(farMate.lastEnemyId, -1);

  // Move enemy behind tall wall (outside drone LoS) and advance past 0.25s delay
  for (let i = 0; i < 20; i++) {
    pinActors(1300, 120);
    engine.step();
  }

  bb = engine.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bb.focusTargetId, enemy.id);
  assert.equal(nearMate.lastEnemyId, enemy.id, 'In-range unjammed mate receives recon contact after delay');
  assert.ok(Math.abs(nearMate.lastEnemyX - 840) < 25, `Recon contact must keep last-known X (~840), got ${nearMate.lastEnemyX}`);
  assert.ok(Math.abs(nearMate.lastEnemyY - 500) < 25, `Recon contact must keep last-known Y (~500), got ${nearMate.lastEnemyY}`);
  assert.equal(jammedMate.lastEnemyId, -1, 'Jammed mate must NOT receive recon contact');
  assert.equal(farMate.lastEnemyId, -1, 'Out-of-range mate (> 520px from drone) must NOT receive recon contact');
  assert.equal(bb.suppressorId, nearMate.id);
  assert.equal(bb.flankerId, -1, 'Neither jammedMate nor farMate may receive flanker role');
});

test('CHATGPT-004 (5): EMP jammer on recon drone itself blocks scanning and contact delivery', () => {
  const engine = new ArenaPhysicsEngine(makeControlledMap(), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const ally = engine.soldiers.find((s) => s.team === 0)!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  for (const s of engine.soldiers) {
    s.alive = s.id === ally.id || s.id === enemy.id;
    s.downed = false;
  }

  // Separate ally and enemy by wall so only recon drone can spot enemy
  engine.map.obstacles.push(makeWall(1, 500, 0, 50, 1000));
  engine.drones.push({
    id: 602,
    ownerId: ally.id,
    team: 0,
    kind: 'recon',
    x: 700,
    y: 500,
    z: 80,
    angle: 0,
    hp: 70,
    maxHp: 70,
    ttl: 15,
    fireCd: 10,
    firingTimer: 0,
    stunTimer: 0,
    orbitPhase: 0,
  });
  engine.deployables.push({
    id: 925,
    ownerId: enemy.id,
    team: 1,
    kind: 'emp_jammer',
    x: 700,
    y: 500,
    z: 0,
    angle: 0,
    hp: 100,
    maxHp: 100,
    ttl: 15,
    fireCd: 0,
    activeTimer: 15,
    stunTimer: 0,
    usesLeft: 1,
  });

  for (let i = 0; i < 25; i++) {
    ally.x = 300; ally.y = 500;
    enemy.x = 820; enemy.y = 500;
    engine.drones[0].x = 700; engine.drones[0].y = 500;
    engine.step();
  }

  const bb = engine.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bb.contactCount, 0);
  assert.equal(bb.focusTargetId, -1);
  assert.equal(bb.suppressorId, -1);
  assert.equal(ally.lastEnemyId, -1);
});

test('CHATGPT-004 (6): TTL expiry and enemy death clear tactical roles and individual decisions', () => {
  // Part A: TTL expiry clears roles & memory
  const wall = makeWall(1, 760, 0, 80, 1000);
  const engTtl = new ArenaPhysicsEngine(makeControlledMap([wall]), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const pairTtl = isolatePair(engTtl);
  pairTtl.ally.x = 400; pairTtl.ally.y = 500; pairTtl.ally.angle = 0;
  pairTtl.enemy.x = 620; pairTtl.enemy.y = 500;
  engTtl.step();
  engTtl.step();
  assert.equal(engTtl.getAiTelemetryOverlay().blackboards[0].suppressorId, pairTtl.ally.id);

  for (let i = 0; i < 405; i++) {
    pairTtl.ally.x = Math.min(pairTtl.ally.x, 520);
    pairTtl.ally.hp = pairTtl.ally.maxHp;
    pairTtl.enemy.x = 1250;
    pairTtl.enemy.y = 500;
    pairTtl.enemy.hp = pairTtl.enemy.maxHp;
    engTtl.step();
  }
  const bbTtl = engTtl.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bbTtl.contactCount, 0);
  assert.equal(bbTtl.focusTargetId, -1);
  assert.equal(bbTtl.suppressorId, -1);
  assert.equal(bbTtl.flankerId, -1);
  assert.equal(bbTtl.breacherId, -1);
  assert.equal(pairTtl.ally.lastEnemyId, -1);

  // Part B: Enemy death clears roles & memory immediately
  const engDead = new ArenaPhysicsEngine(makeControlledMap(), 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const pairDead = isolatePair(engDead);
  pairDead.ally.x = 450; pairDead.ally.y = 500;
  pairDead.enemy.x = 700; pairDead.enemy.y = 500;
  engDead.step();
  engDead.step();
  assert.equal(engDead.getAiTelemetryOverlay().blackboards[0].suppressorId, pairDead.ally.id);

  pairDead.enemy.alive = false;
  pairDead.enemy.hp = 0;
  engDead.step();
  const bbDead = engDead.getAiTelemetryOverlay().blackboards[0];
  assert.equal(bbDead.contactCount, 0);
  assert.equal(bbDead.focusTargetId, -1);
  assert.equal(bbDead.suppressorId, -1);
  assert.equal(bbDead.flankerId, -1);
  assert.equal(bbDead.breacherId, -1);
  assert.equal(pairDead.ally.lastEnemyId, -1);
});

