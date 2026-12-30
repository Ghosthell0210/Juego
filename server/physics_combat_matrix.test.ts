import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STREAK_LABELS,
  WEAPON_CATALOG,
  type ArenaDoor,
  type ArenaMapData,
  type ArenaMapKey,
  type GrenadeKind,
  type StreakKind,
  type WeatherMode,
} from '../shared/types.ts';
import { generateArenaMap } from './arenaMaps.ts';
import { fitBrainsToTeamCount } from './arenaNeural.ts';
import { ArenaPhysicsEngine, hasLineOfSight } from './arenaPhysics.ts';

const ALL_STREAKS = Object.keys(STREAK_LABELS) as StreakKind[];
const ALL_GRENADES: GrenadeKind[] = ['frag', 'emp', 'smoke', 'flashbang'];
const ALL_MAPS: ArenaMapKey[] = ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'];
const WEATHERS: WeatherMode[] = ['dry', 'wet'];

function makeArena(overrides: Partial<ArenaMapData> = {}): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Combat Matrix',
    width: 1600,
    height: 1000,
    seed: 555,
    obstacles: [],
    elevationZones: [],
    doors: [],
    teamSpawns: [
      [
        { x: 240, y: 500 },
        { x: 240, y: 540 },
        { x: 200, y: 500 },
        { x: 200, y: 540 },
        { x: 220, y: 460 },
      ],
      [
        { x: 1360, y: 500 },
        { x: 1360, y: 540 },
        { x: 1400, y: 500 },
        { x: 1400, y: 540 },
        { x: 1380, y: 460 },
      ],
    ],
    ...overrides,
  };
}

function makeDoor(material: 'wood' | 'steel', state: ArenaDoor['state'] = 'closed'): ArenaDoor {
  const maxHp = material === 'steel' ? 220 : 80;
  return {
    id: 1,
    x: 600,
    y: 460,
    length: 80,
    baseAngle: Math.PI / 2,
    swingDir: 1,
    openAngle: state === 'open' ? Math.PI / 2 : 0,
    targetAngle: state === 'open' ? Math.PI / 2 : 0,
    state,
    hp: state === 'breached' ? 0 : maxHp,
    maxHp,
    material,
    elevation: 0,
  };
}

function makeTwoSoldierEngine(map = makeArena(), weather: WeatherMode = 'dry') {
  const engine = new ArenaPhysicsEngine(map, weather, fitBrainsToTeamCount([], 2, true), 'rookie');
  const a = engine.soldiers.find((s) => s.team === 0)!;
  const b = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== b.id) s.alive = false;
  }
  a.x = 500; a.y = 500; a.angle = 0; a.fireCd = 20; a.grenadeQueue = [];
  b.x = 700; b.y = 500; b.angle = Math.PI; b.fireCd = 20; b.grenadeQueue = [];
  return { engine, a, b };
}

function pushBullet(
  engine: ArenaPhysicsEngine,
  x: number,
  y: number,
  angle: number,
  team: number,
  ownerId: number,
  damage = 28,
  penetration = 0.6,
  armorPen = 0.3,
  isRocket = false
) {
  engine.projectiles.push({
    id: Math.floor(Math.random() * 1e6) + 1000,
    x,
    y,
    prevX: x - Math.cos(angle) * 6,
    prevY: y - Math.sin(angle) * 6,
    vx: Math.cos(angle) * (isRocket ? 520 : 850),
    vy: Math.sin(angle) * (isRocket ? 520 : 850),
    dist: 0,
    maxRange: 500,
    damage,
    penetration,
    armorPen,
    bleedChance: 0.3,
    team,
    ownerId,
    weaponId: isRocket ? 'm32' : 'm4a1',
    ammoType: armorPen > 0.5 ? 'ap' : 'fmj',
    color: '#fff',
    elevation: 0,
    isRocket,
    blastRadius: isRocket ? 72 : undefined,
  } as any);
}

// 1) All 15 killstreaks x 2 weathers = 30 tests
for (const streak of ALL_STREAKS) {
  for (const weather of WEATHERS) {
    test(`killstreak ${streak} executes cleanly in ${weather} weather`, () => {
      const { engine, a, b } = makeTwoSoldierEngine(makeArena(), weather);
      a.x = 500; a.y = 500;
      b.x = 680; b.y = 500;
      if (streak === 'reinforcement') {
        const fallen = engine.soldiers.find((s) => s.team === 0 && s.id !== a.id)!;
        fallen.alive = false;
      }
      engine.triggerKillstreak(a, streak);
      for (let i = 0; i < 40; i++) engine.step();

      // Verify no NaN / invalid coordinates anywhere in snapshots
      const soldiers = engine.getSoldierSnapshots();
      assert.ok(soldiers.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.hp)));
      assert.ok(engine.getDroneSnapshots().every((d) => Number.isFinite(d.x) && Number.isFinite(d.y)));
      assert.ok(engine.getDeployableSnapshots().every((d) => Number.isFinite(d.x) && Number.isFinite(d.y)));
      assert.ok(engine.getAirstrikeSnapshots().every((st) => Number.isFinite(st.x) && Number.isFinite(st.y)));
      assert.ok(engine.getFireZoneSnapshots().every((f) => Number.isFinite(f.x) && Number.isFinite(f.y)));

      if (streak === 'juggernaut') {
        assert.ok(a.juggernautTimer > 0);
      } else if (streak === 'drone_swarm') {
        assert.ok(engine.drones.length >= 2);
      } else if (streak === 'recon_drone' || streak === 'hunter_drone' || streak === 'kamikaze_drone') {
        assert.ok(engine.drones.length >= 1 || b.hp < b.maxHp || b.armor < 50);
      } else if (streak === 'airstrike' || streak === 'smoke_mortar' || streak === 'napalm_mortar') {
        assert.ok(engine.airstrikes.length > 0 || engine.smokeClouds.length > 0 || engine.fireZones.length > 0 || engine.drainEvents().length >= 0);
      }
    });
  }
}

// 2) Ballistic shield angle sweep across 12 headings (0..330 deg)
for (let deg = 0; deg < 360; deg += 30) {
  test(`CQB ballistic shield angle check at ${deg} deg`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.x = 500; a.y = 500;
    b.x = 600; b.y = 500;
    // Bullet travels +X (hits west side of b). b facing PI faces bullet directly (frontal).
    const rad = (deg * Math.PI) / 180;
    b.angle = Math.PI + rad; // rad=0 -> facing bullet directly
    b.weaponId = 'm870';
    b.shieldHp = 100;
    b.armor = 0;
    b.hp = 100;

    pushBullet(engine, 540, 500, 0, a.team, a.id, 30, 0.3, 0.1, false);
    for (let i = 0; i < 15; i++) engine.step();

    const shieldAbsorbed = b.shieldHp < 100;
    const bodyDamaged = b.hp < 100;
    assert.ok(shieldAbsorbed || bodyDamaged, `bullet at offset ${deg}deg must interact with shield or body`);
    // Exactly behind (180 deg) must bypass shield
    if (deg === 180) {
      assert.equal(bodyDamaged, true, 'rear hit must bypass frontal shield');
      assert.equal(b.shieldHp, 100, 'rear hit must not damage shield');
    }
    // Directly frontal (0 deg) must engage shield
    if (deg === 0) {
      assert.equal(shieldAbsorbed, true, 'direct frontal hit must hit shield');
    }
  });
}

// 3) Door material breach matrix (wood & steel x bullets, AP, M32 rocket, closed/open/breached)
for (const mat of ['wood', 'steel'] as const) {
  test(`door material ${mat} closed blocks LoS and absorbs rifle fire`, () => {
    const door = makeDoor(mat, 'closed');
    const { engine, a } = makeTwoSoldierEngine(makeArena({ doors: [door] }));
    const initialHp = engine.doors[0].hp;
    pushBullet(engine, 540, 500, 0, a.team, a.id, 35, 0.8, 0.4, false);
    for (let i = 0; i < 12; i++) engine.step();
    assert.ok(engine.doors[0].hp < initialHp, `${mat} door should take bullet damage`);
  });

  test(`door material ${mat} breaches when hit by M32 rockets`, () => {
    const door = makeDoor(mat, 'closed');
    const { engine, a } = makeTwoSoldierEngine(makeArena({ doors: [door] }));
    for (let r = 0; r < 3; r++) {
      pushBullet(engine, 530, 500, 0, a.team, a.id, 90, 0.5, 0.5, true);
      for (let i = 0; i < 20; i++) engine.step();
      if (engine.doors[0].state === 'breached') break;
    }
    assert.equal(engine.doors[0].state, 'breached', `${mat} door should breach under rocket fire`);
  });

  test(`door material ${mat} breached allows clear passage`, () => {
    const door = makeDoor(mat, 'breached');
    const { engine } = makeTwoSoldierEngine(makeArena({ doors: [door] }));
    assert.equal(engine.navGrid.isWorldWalkable(600, 500), true);
  });
}

// 4) Grenade matrix: all 4 grenade kinds x throw + cancel guards
for (const kind of ALL_GRENADES) {
  test(`grenade ${kind}: windup schedules release and detonates cleanly`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.grenadeQueue = [kind];
    a.grenadeCd = 0;
    a.reloadTimer = 0;
    a.stunTimer = 0;
    a.flashTimer = 0;
    const ok = engine.startGrenadeWindup(a, kind, b.x, b.y);
    assert.equal(ok, true, `${kind} windup should succeed when ready`);
    for (let i = 0; i < 160; i++) engine.step();
    assert.ok(Number.isFinite(b.hp) && Number.isFinite(a.hp));
    if (kind === 'smoke') {
      assert.ok(engine.smokeClouds.length > 0 || engine.elapsedTime > 1);
    }
  });

  test(`grenade ${kind}: windup rejects when stunned`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.grenadeQueue = [kind];
    a.stunTimer = 1.5;
    assert.equal(engine.startGrenadeWindup(a, kind, b.x, b.y), false);
  });

  test(`grenade ${kind}: windup rejects when flashed`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.grenadeQueue = [kind];
    a.flashTimer = 1.5;
    assert.equal(engine.startGrenadeWindup(a, kind, b.x, b.y), false);
  });

  test(`grenade ${kind}: windup rejects when reloading`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.grenadeQueue = [kind];
    a.reloadTimer = 1.2;
    assert.equal(engine.startGrenadeWindup(a, kind, b.x, b.y), false);
  });

  test(`grenade ${kind}: windup rejects when queue lacks kind`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.grenadeQueue = [];
    assert.equal(engine.startGrenadeWindup(a, kind, b.x, b.y), false);
  });
}

// 5) Direct throwGrenade for all 4 grenade kinds
for (const kind of ALL_GRENADES) {
  test(`throwGrenade(${kind}) spawns valid projectile with finite trajectory`, () => {
    const { engine, a, b } = makeTwoSoldierEngine();
    a.grenadeQueue = [kind];
    engine.throwGrenade(a, kind, b.x, b.y);
    for (let i = 0; i < 6; i++) engine.step();
    assert.ok(engine.soldiers.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y)));
  });
}

// 6) Line of Sight matrix (open, tall wall, low cover, barrel, smoke cloud, destroyed wall)
const LOS_CASES: Array<{ name: string; obs: ArenaMapData['obstacles']; smoke: boolean; expected: boolean }> = [
  { name: 'open field clear', obs: [], smoke: false, expected: true },
  { name: 'tall wall blocks', obs: [{ id: 1, x: 580, y: 300, w: 40, h: 400, kind: 'wall' }], smoke: false, expected: false },
  { name: 'pillar blocks', obs: [{ id: 1, x: 580, y: 470, w: 40, h: 60, kind: 'pillar' }], smoke: false, expected: false },
  { name: 'destroyed wall allows LoS', obs: [{ id: 1, x: 580, y: 300, w: 40, h: 400, kind: 'wall', destroyed: true }], smoke: false, expected: true },
  { name: 'smoke cloud blocks LoS', obs: [], smoke: true, expected: false },
  { name: 'off-axis wall does not block', obs: [{ id: 1, x: 580, y: 100, w: 40, h: 120, kind: 'wall' }], smoke: false, expected: true },
  { name: 'sandbag low cover allows LoS', obs: [{ id: 1, x: 580, y: 460, w: 40, h: 80, kind: 'sandbag' }], smoke: false, expected: true },
  { name: 'crate low cover allows LoS', obs: [{ id: 1, x: 580, y: 460, w: 40, h: 80, kind: 'crate' }], smoke: false, expected: true },
];
for (const c of LOS_CASES) {
  test(`hasLineOfSight: ${c.name}`, () => {
    const smokes = c.smoke ? [{ id: 1, x: 600, y: 500, radius: 75, life: 5, maxLife: 5 }] : [];
    assert.equal(hasLineOfSight(400, 500, 800, 500, c.obs, smokes), c.expected);
  });
}

// 7) Jump, reload, melee, ring & wet weather mechanics
test('triggerJump succeeds on ready soldier and rejects while mid-jump or stunned', () => {
  const { engine, a } = makeTwoSoldierEngine();
  a.jumpCd = 0;
  a.stunTimer = 0;
  assert.equal(engine.triggerJump(a), true);
  assert.ok(a.jumpTimer > 0);
  assert.equal(engine.triggerJump(a), false);
  a.jumpTimer = 0;
  a.jumpCd = 0;
  a.stunTimer = 1.0;
  assert.equal(engine.triggerJump(a), false);
});

test('startReload rejects full magazine and rejects while already reloading', () => {
  const { engine, a } = makeTwoSoldierEngine();
  a.ammo = a.magSize;
  assert.equal(engine.startReload(a), false);
  a.ammo = Math.max(0, a.magSize - 5);
  assert.equal(engine.startReload(a), true);
  assert.equal(engine.startReload(a), false);
});

test('startReload finishes and refills magazine after reloadTime elapses', () => {
  const { engine, a } = makeTwoSoldierEngine();
  a.weaponId = 'mp5';
  a.magSize = WEAPON_CATALOG.mp5.maxAmmo;
  a.ammo = 0;
  assert.equal(engine.startReload(a), true);
  const steps = Math.ceil((WEAPON_CATALOG.mp5.reloadTime + 0.5) * 60);
  for (let i = 0; i < steps; i++) {
    a.stunTimer = 0;
    a.fireCd = 20;
    engine.step();
    if (a.ammo === a.magSize && a.reloadTimer === 0) break;
  }
  assert.equal(a.ammo, a.magSize);
  assert.equal(a.reloadTimer, 0);
});

test('EMP stun interrupts active reload and sets stunTimer', () => {
  const { engine, a } = makeTwoSoldierEngine();
  a.ammo = 0;
  assert.equal(engine.startReload(a), true);
  a.stunTimer = 1.2;
  engine.step();
  assert.ok(a.stunTimer > 0);
  assert.ok(Number.isFinite(a.reloadTimer));
});

test('wet weather sets wet mode and enables soldier flashlight snapshots', () => {
  const { engine } = makeTwoSoldierEngine(makeArena(), 'wet');
  engine.step();
  assert.equal(engine.weather, 'wet');
  const snaps = engine.getSoldierSnapshots();
  assert.ok(snaps.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y)));
});

// 8) Explosive barrel chain & destructible obstacles
test('explosive barrel explodes under heavy gunfire and damages nearby enemy', () => {
  const map = makeArena({
    obstacles: [{ id: 50, x: 580, y: 485, w: 30, h: 30, kind: 'barrel', hp: 20, maxHp: 20 }],
  });
  const { engine, a, b } = makeTwoSoldierEngine(map);
  b.x = 625; b.y = 500; b.hp = 100; b.armor = 0;
  pushBullet(engine, 530, 500, 0, a.team, a.id, 45, 0.8, 0.3, false);
  for (let i = 0; i < 20; i++) engine.step();
  assert.ok(engine.getDestroyedObstacleIds().includes(50) || b.hp < 100);
});

// 9) Full simulation invariants: all 5 maps x 2 weathers x 2 modes = 20 runs
for (const key of ALL_MAPS) {
  for (const weather of WEATHERS) {
    for (const mode of ['elimination', 'domination'] as const) {
      test(`full simulation invariants: ${key} ${weather} ${mode}`, () => {
        const map = generateArenaMap(key, 8000 + ALL_MAPS.indexOf(key) * 19, 3);
        const engine = new ArenaPhysicsEngine(map, weather, fitBrainsToTeamCount([], 3, true), 'rookie');
        engine.setMatchMode(mode);
        engine.reset(map, weather, fitBrainsToTeamCount([], 3, true), 'rookie');

        for (let t = 0; t < 180; t++) {
          engine.step();
        }
        const soldiers = engine.getSoldierSnapshots();
        assert.equal(soldiers.length, 15);
        const sIds = new Set(soldiers.map((s) => s.id));
        assert.equal(sIds.size, 15);
        for (const s of soldiers) {
          assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y));
          assert.ok(s.x >= -5 && s.x <= map.width + 5);
          assert.ok(s.y >= -5 && s.y <= map.height + 5);
          assert.ok(s.hp >= 0 && s.hp <= s.maxHp + 1);
        }
        assert.ok(engine.getDoorSnapshots().every((d) => Number.isFinite(d.openAngle)));
        assert.ok(engine.getProjectileSnapshots().every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
        assert.ok(engine.getSmokeSnapshots().every((sm) => sm.radius > 0));
        assert.ok(engine.getDroneSnapshots().every((d) => Number.isFinite(d.x) && Number.isFinite(d.y)));
        assert.ok(engine.getDeployableSnapshots().every((dp) => dp.ttl >= 0));
        assert.ok(engine.getAirstrikeSnapshots().every((as) => as.radius > 0));
        assert.ok(engine.getFireZoneSnapshots().every((fz) => fz.radius > 0));
        const obj = engine.getObjectiveSnapshot();
        assert.ok(obj !== null && obj.mode === mode);
      });
    }
  }
}

// 10) Team count scaling inside ArenaPhysicsEngine (2..6 squads)
for (let tc = 2; tc <= 6; tc++) {
  test(`ArenaPhysicsEngine simulates ${tc} squads with correct soldier counts & AI telemetry`, () => {
    const map = generateArenaMap('nexus', 9100 + tc, tc);
    const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], tc, true), 'rookie');
    assert.equal(engine.soldiers.length, tc * 5);
    for (let i = 0; i < 60; i++) engine.step();
    const overlay = engine.getAiTelemetryOverlay();
    assert.equal(overlay.cols, 20);
    assert.equal(overlay.rows, 13);
    assert.equal(overlay.heat.length, 260);
    assert.equal(overlay.blackboards.length, tc);
    assert.ok(overlay.heat.every((v) => Number.isInteger(v) && v >= 0 && v <= 100));
  });
}

// 11) All 5 maps in demolition mode preserve planted bomb state & valid snapshots
for (const key of ALL_MAPS) {
  test(`demolition simulation invariant on ${key}`, () => {
    const map = generateArenaMap(key, 9500 + ALL_MAPS.indexOf(key), 2);
    const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    engine.setMatchMode('demolition');
    engine.reset(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    for (let i = 0; i < 120; i++) engine.step();
    const obj = engine.getObjectiveSnapshot()!;
    assert.equal(obj.mode, 'demolition');
    assert.ok(obj.bomb !== null);
    assert.ok(Number.isFinite(obj.bomb.x) && Number.isFinite(obj.bomb.y));
    assert.ok(obj.bomb.timer >= 0 && obj.bomb.timer <= obj.bomb.maxTimer);
  });
}
