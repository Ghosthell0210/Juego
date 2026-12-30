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

test('Fase B (3): recon drone scans only within 420px without tall walls and preserves contact origin', () => {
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

  // Move enemy onto open same side within 420px of drone
  enemy.x = 760;
  enemy.y = 500;
  engine.drones[0].x = 500;
  engine.drones[0].y = 500;
  engine.step();
  engine.step();

  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].contactCount, 1);
  assert.equal(engine.getAiTelemetryOverlay().blackboards[0].focusTargetId, enemy.id);
});
