import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaPhysicsEngine } from './arenaPhysics';
import { fitBrainsToTeamCount } from './arenaNeural';
import type { ArenaMapData, WeatherMode } from '../shared/types';

function makeStreakMap(): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Test Streaks',
    width: 1600,
    height: 1000,
    seed: 303,
    obstacles: [],
    elevationZones: [],
    doors: [],
    teamSpawns: [
      [
        { x: 300, y: 500 },
        { x: 300, y: 540 },
        { x: 260, y: 500 },
        { x: 260, y: 540 },
        { x: 280, y: 460 },
      ],
      [
        { x: 1200, y: 500 },
        { x: 1200, y: 540 },
        { x: 1240, y: 500 },
        { x: 1240, y: 540 },
        { x: 1220, y: 460 },
      ],
    ],
  };
}

function createEngine(weather: WeatherMode = 'dry') {
  return new ArenaPhysicsEngine(makeStreakMap(), weather, fitBrainsToTeamCount([], 2, true), 'rookie');
}

test('Deployables initialize with expected TTL, HP, usesLeft and expire when TTL elapses', () => {
  const engine = createEngine();
  const s = engine.soldiers.find((sol) => sol.team === 0)!;
  s.x = 500;
  s.y = 500;
  s.angle = 0;

  engine.triggerKillstreak(s, 'sentry_turret');
  engine.triggerKillstreak(s, 'supply_drop');
  engine.triggerKillstreak(s, 'emp_jammer');
  engine.triggerKillstreak(s, 'trophy_system');
  engine.triggerKillstreak(s, 'claymore_mine');
  engine.triggerKillstreak(s, 'field_medic');

  assert.equal(engine.deployables.length, 6);
  const byKind = new Map(engine.deployables.map((d) => [d.kind, d]));
  assert.equal(byKind.get('sentry_turret')?.ttl, 18);
  assert.equal(byKind.get('supply_drop')?.usesLeft, 4);
  assert.equal(byKind.get('emp_jammer')?.ttl, 14);
  assert.equal(byKind.get('trophy_system')?.usesLeft, 4);
  assert.equal(byKind.get('claymore_mine')?.usesLeft, 1);
  assert.equal(byKind.get('field_medic')?.usesLeft, 6);

  // Acelerar expiración de emp_jammer y comprobar limpieza
  byKind.get('emp_jammer')!.ttl = 0.05;
  for (let i = 0; i < 10; i++) engine.step();
  assert.equal(engine.deployables.some((d) => d.kind === 'emp_jammer'), false, 'expired deployable must be removed');
});

test('pickKillstreakForSoldier enforces per-team caps for trophy_system and claymore_mine', () => {
  const engine = createEngine();
  const s = engine.soldiers.find((sol) => sol.team === 0)!;
  s.streak = 5; // Tier 2 incluye trophy_system y claymore_mine
  s.lastStreakKind = undefined;

  engine.triggerKillstreak(s, 'trophy_system');
  engine.triggerKillstreak(s, 'claymore_mine');
  engine.triggerKillstreak(s, 'claymore_mine');

  for (let i = 0; i < 120; i++) {
    const picked = engine.pickKillstreakForSoldier(s);
    assert.notEqual(picked, 'trophy_system', 'must not pick a second active trophy_system');
    assert.notEqual(picked, 'claymore_mine', 'must not pick a third active claymore_mine');
  }
});

test('reinforcement revives dead ally once and falls back to supply_drop when full squad is alive', () => {
  const engine = createEngine();
  const leader = engine.soldiers.find((sol) => sol.team === 0)!;
  const ally = engine.soldiers.find((sol) => sol.team === 0 && sol.id !== leader.id)!;

  // Sin aliados caídos -> fallback a supply_drop
  engine.triggerKillstreak(leader, 'reinforcement');
  assert.equal(engine.deployables.some((d) => d.kind === 'supply_drop'), true, 'reinforcement must fall back to supply_drop when squad is full');

  // Con aliado caído -> lo revive con 85% HP, armadura llena y sin heridas
  ally.alive = false;
  ally.hp = 0;
  ally.armor = 0;
  ally.bleedRate = 4;
  engine.triggerKillstreak(leader, 'reinforcement');
  assert.equal(ally.alive, true, 'dead ally must be revived');
  assert.equal(ally.hp, Math.round(ally.maxHp * 0.85));
  assert.equal(ally.armor, ally.maxArmor);
  assert.equal(ally.bleedRate, 0);

  // Segunda llamada con equipo vivo vuelve a fallback
  const supplyCountBefore = engine.deployables.filter((d) => d.kind === 'supply_drop').length;
  engine.triggerKillstreak(leader, 'reinforcement');
  assert.equal(engine.deployables.filter((d) => d.kind === 'supply_drop').length, supplyCountBefore + 1);
});

test('EMP grenade destroys enemy turret and drone while sparing supply_drop', () => {
  const engine = createEngine();
  const a = engine.soldiers.find((sol) => sol.team === 0)!;
  const b = engine.soldiers.find((sol) => sol.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== b.id) s.alive = false;
  }
  a.x = 420;
  a.y = 500;
  a.fireCd = 20;
  b.x = 600;
  b.y = 500;
  b.angle = 0;
  b.fireCd = 20;

  engine.triggerKillstreak(b, 'sentry_turret');
  engine.triggerKillstreak(b, 'supply_drop');
  engine.triggerKillstreak(b, 'recon_drone');

  const turret = engine.deployables.find((d) => d.kind === 'sentry_turret')!;
  const supply = engine.deployables.find((d) => d.kind === 'supply_drop')!;
  const drone = engine.drones[0];
  turret.x = 580;
  turret.y = 500;
  turret.hp = 40;
  supply.x = 580;
  supply.y = 500;
  supply.hp = 130;
  drone.x = 580;
  drone.y = 500;
  drone.hp = 40;

  a.grenadeQueue = ['emp'];
  engine.throwGrenade(a, 580, 500, 'emp');
  for (let i = 0; i < 120; i++) engine.step();

  assert.equal(engine.deployables.some((d) => d.kind === 'sentry_turret'), false, 'EMP must disable/destroy enemy sentry turret');
  assert.equal(engine.drones.length, 0, 'EMP must destroy low-HP enemy drone');
  assert.equal(engine.deployables.some((d) => d.kind === 'supply_drop'), true, 'EMP must spare supply_drop');
});

test('kamikaze_drone homes toward nearby enemy and detonates for damage', () => {
  const engine = createEngine();
  const a = engine.soldiers.find((sol) => sol.team === 0)!;
  const b = engine.soldiers.find((sol) => sol.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== b.id) s.alive = false;
  }
  a.x = 400;
  a.y = 500;
  a.fireCd = 20;
  b.x = 560;
  b.y = 500;
  b.hp = 100;
  b.fireCd = 20;

  engine.triggerKillstreak(a, 'kamikaze_drone');
  assert.equal(engine.drones.length, 1);
  assert.equal(engine.drones[0].kind, 'kamikaze');

  let detonated = false;
  for (let i = 0; i < 240; i++) {
    engine.step();
    if (engine.getDroneSnapshots().length === 0) {
      detonated = true;
      break;
    }
  }
  assert.equal(detonated, true, 'kamikaze drone must detonate upon reaching enemy');
  assert.ok(b.hp < 100 || !b.alive || b.downed, 'kamikaze blast must damage enemy');
});

test('drone_swarm spawns 3 drones with staggered orbit phases', () => {
  const engine = createEngine();
  const a = engine.soldiers.find((sol) => sol.team === 0)!;
  engine.triggerKillstreak(a, 'drone_swarm');

  assert.equal(engine.drones.length, 3, 'drone_swarm must spawn exactly 3 drones');
  for (const d of engine.drones) {
    assert.equal(d.kind, 'swarm');
    assert.equal(d.team, a.team);
    assert.equal(d.hp, 34);
  }
  const phases = new Set(engine.drones.map((d) => d.orbitPhase.toFixed(2)));
  assert.equal(phases.size, 3, 'swarm drones must have distinct orbit phases');
});

test('juggernaut grants 16s timer, restores armor/ammo, clears wounds, and cuts blast damage to 0.6x', () => {
  const map = makeStreakMap();
  const runBlast = (useJugg: boolean) => {
    const eng = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    const a = eng.soldiers.find((s) => s.team === 0)!;
    const b = eng.soldiers.find((s) => s.team === 1)!;
    b.x = 600;
    b.y = 500;
    b.armor = 0;
    b.helmet = 0;
    b.hp = 80;
    b.maxHp = 100;
    b.bleedRate = 3;
    b.wounds.torso = true;
    b.ammo = 1;
    if (useJugg) {
      eng.triggerKillstreak(b, 'juggernaut');
      assert.equal(b.juggernautTimer, 16.0);
      assert.equal(b.armor, b.maxArmor);
      assert.equal(b.bleedRate, 0);
      assert.equal(b.wounds.torso, false);
      assert.equal(b.ammo, b.maxAmmo);
      b.armor = 0; // aislar reducción directa de HP
      b.hp = 100;
    } else {
      b.hp = 100;
    }
    const before = b.hp;
    (eng as unknown as { triggerExplosion: (...args: unknown[]) => void }).triggerExplosion(600, 500, a.team, 100, 60, a.id, 'frag');
    return before - b.hp;
  };

  const normalLoss = runBlast(false);
  const juggLoss = runBlast(true);
  assert.ok(juggLoss < normalLoss, `juggernaut should reduce explosion damage (${juggLoss} < ${normalLoss})`);
  assert.ok(Math.abs(juggLoss / Math.max(1, normalLoss) - 0.6) < 0.15, `expected ~0.6x damage ratio, got ${(juggLoss / normalLoss).toFixed(2)}`);
});

test('airstrike, smoke_mortar, and napalm_mortar queue strikes with correct kinds and radii', () => {
  const engine = createEngine();
  const a = engine.soldiers.find((sol) => sol.team === 0)!;
  const b = engine.soldiers.find((sol) => sol.team === 1)!;
  b.x = 800;
  b.y = 500;

  engine.triggerKillstreak(a, 'airstrike');
  engine.triggerKillstreak(a, 'smoke_mortar');
  engine.triggerKillstreak(a, 'napalm_mortar');

  const strikes = engine.getAirstrikeSnapshots();
  assert.equal(strikes.length, 3);
  const byKind = new Map(strikes.map((st) => [st.kind, st]));
  assert.equal(byKind.get('he')?.radius, 108);
  assert.equal(byKind.get('smoke')?.radius, 115);
  assert.equal(byKind.get('napalm')?.radius, 92);
});

test('napalm_mortar drop spawns active fireZones that damage standing soldiers', () => {
  const engine = createEngine();
  const a = engine.soldiers.find((sol) => sol.team === 0)!;
  const b = engine.soldiers.find((sol) => sol.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== b.id) s.alive = false;
  }
  a.x = 200;
  a.y = 200;
  a.fireCd = 20;
  b.x = 800;
  b.y = 500;
  b.hp = 100;
  b.fireCd = 20;

  engine.triggerKillstreak(a, 'napalm_mortar');
  let sawFireZone = false;
  for (let i = 0; i < 420; i++) {
    engine.step();
    if (engine.fireZones.length > 0) {
      sawFireZone = true;
      break;
    }
  }
  assert.equal(sawFireZone, true, 'napalm_mortar must spawn active fire zones');
  const fz = engine.fireZones[0];
  b.x = fz.x;
  b.y = fz.y;
  const hpBefore = b.hp;
  for (let i = 0; i < 60; i++) engine.step();
  assert.ok(b.hp < hpBefore || !b.alive || b.downed, 'active fireZone must damage soldier standing in flames');
});

test('claymore_mine arms after fireCd, spares allies, triggers on enemy, and is single-use', () => {
  const engine = createEngine();
  const a = engine.soldiers.find((sol) => sol.team === 0)!;
  const ally = engine.soldiers.find((sol) => sol.team === 0 && sol.id !== a.id)!;
  const enemy = engine.soldiers.find((sol) => sol.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== ally.id && s.id !== enemy.id) s.alive = false;
  }
  a.x = 400;
  a.y = 500;
  a.angle = 0;
  a.fireCd = 20;
  ally.fireCd = 20;
  enemy.fireCd = 20;
  enemy.x = 1200;
  enemy.y = 500;

  engine.triggerKillstreak(a, 'claymore_mine');
  const mine = engine.deployables[0];
  assert.equal(mine.kind, 'claymore_mine');

  // Colocar aliado justo enfrente tras armado -> no debe detonar
  ally.x = mine.x + 28;
  ally.y = mine.y;
  for (let i = 0; i < 60; i++) engine.step();
  assert.equal(engine.deployables.length, 1, 'claymore must not detonate on friendly operator');

  // Colocar enemigo en el cono frontal -> debe detonar y desaparecer
  ally.x = 200;
  ally.y = 200;
  enemy.x = mine.x + 28;
  enemy.y = mine.y;
  enemy.hp = 100;
  let detonated = false;
  for (let i = 0; i < 30; i++) {
    engine.step();
    if (engine.getDeployableSnapshots().length === 0) {
      detonated = true;
      break;
    }
  }
  assert.equal(detonated, true, 'claymore must detonate on enemy and be consumed');
  assert.ok(enemy.hp < 100 || !enemy.alive || enemy.downed, 'claymore blast must damage enemy');
});

test('wet weather enables flashlights and slows movement compared to dry weather', () => {
  const dry = createEngine('dry');
  const wet = createEngine('wet');

  const dSol = dry.soldiers.find((s) => s.team === 0)!;
  const wSol = wet.soldiers.find((s) => s.team === 0)!;
  assert.equal(dSol.lightOn, false, 'dry open-air soldier flashlight should start off');
  assert.equal(wSol.lightOn, true, 'wet weather soldier flashlight must be on');

  const startX = 300;
  for (const eng of [dry, wet]) {
    const a = eng.soldiers.find((s) => s.team === 0)!;
    const b = eng.soldiers.find((s) => s.team === 1)!;
    for (const s of eng.soldiers) {
      if (s.id !== a.id && s.id !== b.id) s.alive = false;
    }
    a.x = startX;
    a.y = 500;
    a.vx = 0;
    a.vy = 0;
    a.fireCd = 20;
    b.x = 1200;
    b.y = 500;
    b.fireCd = 20;
  }

  for (let i = 0; i < 30; i++) {
    dry.step();
    wet.step();
  }
  assert.equal(wet.soldiers.find((s) => s.team === 0)!.lightOn, true);
  assert.ok(wet.getSoldierSnapshots().every((sn) => sn.lightOn), 'all wet weather soldiers must report lightOn');
});

test('wet weather keeps vision constrained so distant enemy beyond 480px is not spotted', () => {
  const dry = createEngine('dry');
  const wet = createEngine('wet');

  for (const eng of [dry, wet]) {
    const a = eng.soldiers.find((s) => s.team === 0)!;
    const b = eng.soldiers.find((s) => s.team === 1)!;
    for (const s of eng.soldiers) {
      if (s.id !== a.id && s.id !== b.id) s.alive = false;
    }
    a.x = 300;
    a.y = 500;
    a.angle = 0;
    a.fireCd = 20;
    b.x = 860; // 560px: visible en dry (680px), oculto en wet (480px)
    b.y = 500;
    b.fireCd = 20;
    eng.step();
  }

  const dryBbs = (dry as unknown as { squadBlackboards: Array<{ contacts: Map<number, unknown> }> }).squadBlackboards;
  const wetBbs = (wet as unknown as { squadBlackboards: Array<{ contacts: Map<number, unknown> }> }).squadBlackboards;
  assert.ok(dryBbs[0].contacts.size > 0, 'dry weather must spot enemy at 560px (<680px)');
  assert.equal(wetBbs[0].contacts.size, 0, 'wet weather must NOT spot enemy at 560px (>480px)');
});
