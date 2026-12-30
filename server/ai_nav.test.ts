import test from 'node:test';
import assert from 'node:assert/strict';
import { generateArenaMap } from './arenaMaps';
import { ArenaNavGrid } from './arenaNav';
import { ArenaPhysicsEngine } from './arenaPhysics';
import { fitBrainsToTeamCount } from './arenaNeural';
import type { ArenaDoor, ArenaMapData } from '../shared/types';

function makeOpenMap(overrides: Partial<ArenaMapData> = {}): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Test AI Nav',
    width: 1600,
    height: 1000,
    seed: 101,
    obstacles: [],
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
    ...overrides,
  };
}

function makeDoor(overrides: Partial<ArenaDoor> = {}): ArenaDoor {
  return {
    id: 1,
    x: 400,
    y: 470,
    length: 70,
    baseAngle: Math.PI / 2,
    swingDir: 1,
    openAngle: 0,
    targetAngle: 0,
    state: 'closed',
    hp: 90,
    maxHp: 90,
    material: 'wood',
    elevation: 0,
    ...overrides,
  };
}

test('Utility AI prioritizes evading active fire zones over combat and flanking', () => {
  const map = makeOpenMap();
  const brains = fitBrainsToTeamCount([], 2, true);
  const engine = new ArenaPhysicsEngine(map, 'dry', brains, 'rookie');

  // Dejar un atacante vivo y un enemigo lejano visible
  const sol = engine.soldiers[0];
  sol.x = 600;
  sol.y = 500;
  sol.hp = 100;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  enemy.x = 850;
  enemy.y = 500;
  for (const s of engine.soldiers) {
    if (s.id !== sol.id && s.id !== enemy.id) s.alive = false;
  }

  engine.fireZones.push({
    id: 77,
    x: sol.x,
    y: sol.y,
    radius: 65,
    ttl: 6,
    tickCd: 0.2,
    team: 1,
    ownerId: enemy.id,
  });

  engine.step();
  assert.equal(sol.aiState, 'evade_hazard', 'soldier standing in fire zone must switch to evade_hazard');
});

test('Utility AI prioritizes returning inside closing ring over flanking', () => {
  const map = makeOpenMap();
  const brains = fitBrainsToTeamCount([], 2, true);
  const engine = new ArenaPhysicsEngine(map, 'dry', brains, 'rookie');

  const sol = engine.soldiers[0];
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== sol.id && s.id !== enemy.id) s.alive = false;
  }

  // Situar al soldado fuera del 88% del radio de la zona segura
  (engine as unknown as { zoneRadius: number }).zoneRadius = 300;
  sol.x = map.width * 0.5 + 310;
  sol.y = map.height * 0.5;
  enemy.x = sol.x + 180;
  enemy.y = sol.y;

  const startDist = Math.hypot(sol.x - map.width * 0.5, sol.y - map.height * 0.5);
  for (let i = 0; i < 20; i++) engine.step();
  const endDist = Math.hypot(sol.x - map.width * 0.5, sol.y - map.height * 0.5);

  assert.equal(sol.aiState, 'advance', 'soldier outside ring threshold should advance back toward center');
  assert.ok(endDist < startDist, `expected soldier to move closer to ring center (${startDist.toFixed(1)} -> ${endDist.toFixed(1)})`);
});

test('Utility AI medic prioritizes healing wounded ally over flanking and assigns non-medic flanker', () => {
  const map = makeOpenMap();
  const brains = fitBrainsToTeamCount([], 2, true);
  const engine = new ArenaPhysicsEngine(map, 'dry', brains, 'rookie');

  const team0 = engine.soldiers.filter((s) => s.team === 0);
  const medic = team0.find((s) => s.role === 'medic')!;
  const wounded = team0.find((s) => s.role === 'assault')!;
  const cqb = team0.find((s) => s.role === 'cqb')!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;

  medic.x = 500;
  medic.y = 500;
  medic.hp = 95;
  wounded.x = 540;
  wounded.y = 500;
  wounded.hp = 35;
  wounded.maxHp = 100;
  cqb.x = 520;
  cqb.y = 440;
  enemy.x = 760;
  enemy.y = 500;

  engine.step();
  const bbs = (engine as unknown as { squadBlackboards: Array<{ flankerId: number; woundedAlly: { id: number } | null }> }).squadBlackboards;
  assert.equal(bbs[0].woundedAlly?.id, wounded.id, 'blackboard must register wounded ally');
  assert.notEqual(bbs[0].flankerId, medic.id, 'medic must not be chosen as flanker when ally is wounded');
  assert.equal(medic.aiState, 'heal_ally', 'medic with healthy HP must prioritize healing wounded ally');
});

test('Squad blackboard tracks enemy contacts, expires them after 6.5s, and assigns suppressorId', () => {
  const map = makeOpenMap();
  const brains = fitBrainsToTeamCount([], 2, true);
  const engine = new ArenaPhysicsEngine(map, 'dry', brains, 'rookie');

  const team0 = engine.soldiers.filter((s) => s.team === 0);
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.team === 1 && s.id !== enemy.id) s.alive = false;
  }
  team0.forEach((s, i) => {
    s.x = 400;
    s.y = 420 + i * 35;
  });
  enemy.x = 680;
  enemy.y = 500;
  enemy.fireCd = 10;

  // Tick 1: percepción individual registra el enemigo visible en bb.contacts (sin omnisciencia global)
  engine.step();
  // Tick 2: la pizarra asigna foco y suppressorId exclusivamente a partir de contactos válidos
  engine.step();
  const bbs = (engine as unknown as {
    squadBlackboards: Array<{
      suppressorId: number;
      contacts: Map<number, { x: number; y: number; seenAt: number }>;
    }>;
  }).squadBlackboards;

  assert.ok(bbs[0].suppressorId >= 0, 'blackboard must assign a suppressorId when focus target exists');
  assert.ok(bbs[0].contacts.has(enemy.id), 'visible enemy must be stored in squad contact memory');

  // Forzar memoria obsoleta (> 6.5s) y alejar enemigo fuera de visión
  const entry = bbs[0].contacts.get(enemy.id)!;
  entry.seenAt = engine.elapsedTime - 7.0;
  enemy.x = 1520;
  enemy.y = 920;

  engine.step();
  assert.equal(bbs[0].contacts.has(enemy.id), false, 'contact older than 6.5s must expire from blackboard');
});

test('Influence map clamps cell heat at 12, decays exponentially, and routes A* around hot zones', () => {
  const map = makeOpenMap();
  const grid = new ArenaNavGrid(map);

  // Acumulación excesiva debe quedar acotada a 12
  for (let i = 0; i < 10; i++) {
    grid.stampInfluence(800, 500, 120, 5);
  }
  assert.equal(grid.getInfluenceAt(800, 500), 12, 'influence heat must clamp at 12');

  const afterDecay = (() => {
    grid.decayInfluence(2.0);
    return grid.getInfluenceAt(800, 500);
  })();
  assert.ok(afterDecay > 0 && afterDecay < 12, `expected exponential decay between 0 and 12, got ${afterDecay}`);
  assert.ok(Math.abs(afterDecay - 12 * Math.exp(-0.22 * 2.0)) < 0.05, 'decay must follow exp(-0.22 * dt)');

  // A* debe desviar fuera del corredor central muy caliente
  grid.clearHazards();
  grid.clearInfluence();
  grid.stampInfluence(800, 500, 140, 12);
  grid.applyInfluenceToHazards(2.0);
  const path = grid.findPath(480, 500, 1120, 500, 8, true);
  assert.ok(path.length > 0, 'path must be returned');
  const maxVerticalDeviation = Math.max(...path.map((p) => Math.abs(p.y - 500)));
  assert.ok(maxVerticalDeviation > 60, `expected A* to detour around hot zone, max |dy|=${maxVerticalDeviation}`);
});

test('ArenaNavGrid rebuild updates A* paths when destructible obstacles are destroyed', () => {
  const wall = {
    id: 10,
    x: 780,
    y: 260,
    w: 44,
    h: 480,
    kind: 'crate' as const,
    destructible: true,
    hp: 60,
    maxHp: 60,
    destroyed: false,
  };
  const map = makeOpenMap({ obstacles: [wall] });
  const grid = new ArenaNavGrid(map);

  assert.equal(grid.hasDirectClearance(600, 500, 1000, 500), false, 'intact crate wall must block direct clearance');
  const detour = grid.findPath(600, 500, 1000, 500, 8, false);
  const detourDeviation = Math.max(...detour.map((p) => Math.abs(p.y - 500)));
  assert.ok(detourDeviation > 150, 'path must route around intact destructible wall');

  wall.destroyed = true;
  grid.rebuild(map);
  assert.equal(grid.hasDirectClearance(600, 500, 1000, 500), true, 'destroyed wall must free direct clearance');
  const direct = grid.findPath(600, 500, 1000, 500, 8, false);
  assert.equal(direct.length, 1, 'direct path should collapse to goal waypoint once obstacle is destroyed');
});

test('ArenaNavGrid blocks closed doors in A* and opens pathing when door is open or breached', () => {
  const door = makeDoor({ id: 5, x: 800, y: 460, length: 80, baseAngle: Math.PI / 2, state: 'closed', openAngle: 0 });
  const map = makeOpenMap({
    obstacles: [
      { id: 1, x: 785, y: 20, w: 30, h: 430, kind: 'wall', hp: 9999, maxHp: 9999, destroyed: false },
      { id: 2, x: 785, y: 550, w: 30, h: 430, kind: 'wall', hp: 9999, maxHp: 9999, destroyed: false },
    ],
    doors: [door],
  });
  const grid = new ArenaNavGrid(map);

  assert.equal(grid.isWorldWalkable(800, 500), false, 'closed door cell must be blocked in nav grid');
  assert.equal(grid.hasDirectClearance(680, 500, 920, 500), false, 'closed door must block direct clearance');

  door.state = 'open';
  door.openAngle = 0.9;
  grid.updateDoors([door]);
  assert.equal(grid.isWorldWalkable(800, 500), true, 'open door cell must become walkable');
  assert.equal(grid.hasDirectClearance(680, 500, 920, 500), true, 'open door must allow direct clearance');

  door.state = 'breached';
  door.openAngle = 0;
  grid.updateDoors([door]);
  assert.equal(grid.isWorldWalkable(800, 500), true, 'breached door must remain walkable even with angle 0');
});

test('ArenaNavGrid respects elevation zones without ramps and allows stepping onto ramps', () => {
  const map = makeOpenMap({
    elevationZones: [
      { id: 1, x: 640, y: 360, w: 320, h: 280, elevation: 40, rampSides: ['w'], kind: 'platform' },
    ],
  });
  const grid = new ArenaNavGrid(map);

  // Cruzar por el borde este (sin rampa) debe bloquear atajo directo
  assert.equal(grid.hasDirectClearance(1020, 500, 800, 500), false, 'non-ramp high cliff must block direct clearance');
  // Cruzar por el borde oeste (con rampa) debe permitir el paso
  assert.equal(grid.hasDirectClearance(560, 500, 740, 500), true, 'ramp side must allow direct clearance onto elevation zone');
});

test('ArenaNavGrid findBestHighGround prefers nearby elevated zone away from danger and heat', () => {
  const map = makeOpenMap({
    elevationZones: [
      { id: 1, x: 420, y: 400, w: 180, h: 180, elevation: 42, rampSides: ['e', 'w'], kind: 'platform' },
      { id: 2, x: 660, y: 400, w: 180, h: 180, elevation: 42, rampSides: ['e', 'w'], kind: 'platform' },
    ],
  });
  const grid = new ArenaNavGrid(map);
  grid.stampInfluence(510, 490, 140, 12);
  grid.addHazard({ x: 510, y: 490, radius: 140, weight: 8 });

  const best = grid.findBestHighGround(560, 490, 1200, 490, 400);
  assert.ok(best !== null, 'findBestHighGround must return a valid elevated point');
  assert.ok(best.x >= 660, `expected safer eastern high ground (>=660), got x=${best.x}`);
});

test('ArenaNavGrid findCoverPoint avoids positions adjacent to unexploded explosive barrels', () => {
  const map = makeOpenMap({
    obstacles: [
      { id: 1, x: 580, y: 460, w: 60, h: 80, kind: 'cover', hp: 100, maxHp: 100, destroyed: false },
      { id: 2, x: 550, y: 485, w: 28, h: 28, kind: 'barrel', hp: 40, maxHp: 40, destroyed: false },
      { id: 3, x: 580, y: 260, w: 60, h: 80, kind: 'cover', hp: 100, maxHp: 100, destroyed: false },
    ],
  });
  const grid = new ArenaNavGrid(map);
  const cover = grid.findCoverPoint(480, 380, 900, 380, 360, false);
  assert.ok(cover !== null, 'findCoverPoint must return a cover candidate');
  const distToBarrel = Math.hypot(cover.x - 564, cover.y - 499);
  assert.ok(distToBarrel > 110, `expected cover outside barrel blast zone (>110px), got ${distToBarrel.toFixed(1)}px`);
});

test('generateArenaMap supports 2 to 6 teams with clear non-overlapping spawns across seeds', () => {
  for (const teamCount of [2, 3, 4, 5, 6]) {
    for (const seed of [1001, 4242, 9876]) {
      const map = generateArenaMap('arena_proc', seed, teamCount);
      assert.equal(map.teamSpawns.length, teamCount, `expected ${teamCount} team spawns`);
      const flatSpawns = map.teamSpawns.flat();
      assert.equal(flatSpawns.length, teamCount * 5, 'each team must have 5 spawn slots');

      for (const sp of flatSpawns) {
        assert.ok(sp.x > 20 && sp.x < map.width - 20, `spawn x out of bounds: ${sp.x}`);
        assert.ok(sp.y > 20 && sp.y < map.height - 20, `spawn y out of bounds: ${sp.y}`);
        for (const ob of map.obstacles) {
          const cx = Math.max(ob.x, Math.min(sp.x, ob.x + ob.w));
          const cy = Math.max(ob.y, Math.min(sp.y, ob.y + ob.h));
          const dist = Math.hypot(sp.x - cx, sp.y - cy);
          assert.ok(dist >= 20, `teamCount=${teamCount} seed=${seed} spawn too close to obstacle #${ob.id}: ${dist.toFixed(1)}`);
        }
      }
    }
  }
});

test('GOAP door breacher planning activates near closed door on route and ignores far doors', () => {
  const nearDoor = makeDoor({ id: 1, x: 520, y: 465, length: 70, baseAngle: Math.PI / 2, state: 'closed' });
  const farDoor = makeDoor({ id: 2, x: 1120, y: 120, length: 70, baseAngle: Math.PI / 2, state: 'closed' });
  const map = makeOpenMap({ doors: [nearDoor, farDoor] });
  const brains = fitBrainsToTeamCount([], 2, true);
  const engine = new ArenaPhysicsEngine(map, 'dry', brains, 'rookie');

  const cqb = engine.soldiers.find((s) => s.team === 0 && s.role === 'cqb')!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== cqb.id && s.id !== enemy.id) s.alive = false;
  }

  cqb.x = 450;
  cqb.y = 500;
  enemy.x = 680;
  enemy.y = 500;

  // Tick 1: percepción individual registra el contacto visible en la pizarra (sin omnisciencia)
  engine.step();
  // Tick 2: la pizarra asigna al CQB como breacher hacia la puerta cerrada usando el contacto válido
  engine.step();
  const bbs = (engine as unknown as { squadBlackboards: Array<{ breacherId: number; breachDoorId: number }> }).squadBlackboards;
  assert.equal(bbs[0].breacherId, cqb.id, 'CQB near closed door on enemy sightline must be assigned as breacher');
  assert.equal(bbs[0].breachDoorId, nearDoor.id, 'breacher must target the near closed door');

  // Ahora abrir la puerta cercana y dejar solo la lejana: no debe planificar brecha
  engine.doors[0].state = 'open';
  engine.doors[0].openAngle = 0.9;
  engine.step();
  assert.equal(bbs[0].breacherId, -1, 'far door outside 205px must not trigger GOAP breacher');
  assert.equal(bbs[0].breachDoorId, -1, 'far door id must remain unassigned');
});
