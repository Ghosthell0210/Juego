import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaPhysicsEngine, hasLineOfSight } from './arenaPhysics';
import { fitBrainsToTeamCount } from './arenaNeural';
import {
  AMMO_CATALOG,
  ROLE_WEAPONS,
  WEAPON_CATALOG,
  type ArenaDoor,
  type ArenaMapData,
  type WeaponId,
} from '../shared/types';

function makeCombatMap(overrides: Partial<ArenaMapData> = {}): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Test Combat',
    width: 1600,
    height: 1000,
    seed: 202,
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
    x: 600,
    y: 465,
    length: 70,
    baseAngle: Math.PI / 2,
    swingDir: 1,
    openAngle: 0,
    targetAngle: 0,
    state: 'closed',
    hp: 80,
    maxHp: 80,
    material: 'wood',
    elevation: 0,
    ...overrides,
  };
}

function duel(map: ArenaMapData) {
  const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const a = engine.soldiers.find((s) => s.team === 0)!;
  const b = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== b.id) s.alive = false;
  }
  a.x = 400;
  a.y = 500;
  a.angle = 0;
  a.fireCd = 0;
  a.grenadeQueue = [];
  b.x = 620;
  b.y = 500;
  b.angle = Math.PI;
  b.fireCd = 20;
  b.grenadeQueue = [];
  return { engine, a, b };
}

test('WEAPON_CATALOG and AMMO_CATALOG integrity with optics and role assignments', () => {
  const weaponIds = Object.keys(WEAPON_CATALOG) as WeaponId[];
  assert.ok(weaponIds.length >= 25, `expected rich weapon catalog, got ${weaponIds.length}`);
  for (const id of weaponIds) {
    const spec = WEAPON_CATALOG[id];
    assert.ok(spec.damage > 0 && Number.isFinite(spec.damage), `${id} damage invalid`);
    assert.ok(spec.range > 0 && spec.bulletSpeed > 0, `${id} range/speed invalid`);
    assert.ok(spec.maxAmmo > 0 && spec.reloadTime > 0, `${id} mag/reload invalid`);
    assert.ok(spec.pellets >= 1, `${id} pellets invalid`);
    assert.ok(spec.penetration >= 0 && spec.penetration <= 2.0, `${id} penetration out of range`);
  }
  for (const [role, list] of Object.entries(ROLE_WEAPONS)) {
    assert.ok(list.length > 0, `role ${role} must have assigned weapons`);
    for (const wid of list) {
      assert.ok(WEAPON_CATALOG[wid], `role ${role} references missing weapon ${wid}`);
    }
  }
  for (const ammo of ['fmj', 'ap', 'jhp'] as const) {
    assert.ok(AMMO_CATALOG[ammo].damageMult > 0);
    assert.ok(AMMO_CATALOG[ammo].armorPen > 0);
    assert.ok(AMMO_CATALOG[ammo].bleedMult > 0);
  }
  assert.ok(AMMO_CATALOG.ap.armorPen > AMMO_CATALOG.jhp.armorPen, 'AP must have higher armorPen than JHP');
  assert.ok(AMMO_CATALOG.jhp.bleedMult >= AMMO_CATALOG.fmj.bleedMult, 'JHP must have >= bleedMult than FMJ');
});

test('Shotgun fires multiple pellets while sniper, DMR, SMG, and battle rifle emit single projectiles', () => {
  const map = makeCombatMap();
  const cases: Array<{ wid: WeaponId; expectedPellets: number; expectedKind: string }> = [
    { wid: 'm870', expectedPellets: WEAPON_CATALOG.m870.pellets, expectedKind: 'bullet' },
    { wid: 'awm', expectedPellets: 1, expectedKind: 'sniper' },
    { wid: 'sr25', expectedPellets: 1, expectedKind: 'bullet' },
    { wid: 'mp7', expectedPellets: 1, expectedKind: 'bullet' },
    { wid: 'scar_h', expectedPellets: 1, expectedKind: 'bullet' },
  ];

  for (const c of cases) {
    const { engine, a, b } = duel(map);
    a.weaponId = c.wid;
    a.ammo = 10;
    a.maxAmmo = 10;
    b.x = a.x + 190;
    b.y = a.y;
    a.fireCd = 0;

    let spawned = 0;
    let sawKind = '';
    for (let i = 0; i < 90 && spawned === 0; i++) {
      a.x = 400;
      a.y = 500;
      a.angle = 0;
      a.ammo = 10;
      a.reloading = false;
      a.stunTimer = 0;
      a.flashedTimer = 0;
      b.x = 640;
      b.y = 500;
      engine.step();
      if (engine.projectiles.length > 0) {
        spawned = engine.projectiles.length;
        sawKind = engine.projectiles[0].kind;
      }
    }
    assert.ok(spawned >= c.expectedPellets || c.wid === 'm870', `${c.wid} should fire`);
    if (c.wid === 'm870') {
      assert.ok(WEAPON_CATALOG.m870.pellets > 1, 'm870 must be configured as multi-pellet');
      assert.equal(spawned, c.expectedPellets, `m870 must spawn ${c.expectedPellets} pellets`);
    } else {
      assert.equal(sawKind, c.expectedKind, `${c.wid} projectile kind mismatch`);
    }
  }
});

test('AP vs JHP ammo deals higher damage against armor while JHP excels against unarmored torso', () => {
  const map = makeCombatMap();

  const runShot = (ammoType: 'ap' | 'jhp', withArmor: boolean) => {
    const { engine, a, b } = duel(map);
    a.fireCd = 20;
    b.hasShield = false;
    b.shieldHp = 0;
    b.helmet = 0;
    b.armor = withArmor ? 100 : 0;
    b.hp = 100;
    b.maxHp = 100;
    b.downed = false;
    b.angle = Math.PI;
    // Inyectar proyectil centrado en el torso con RNG determinista vía Math.random stub temporal
    const origRand = Math.random;
    Math.random = () => 0.45; // cae en banda torso
    try {
      (engine as unknown as { projectiles: unknown[] }).projectiles.push({
        id: 9001,
        ownerId: a.id,
        team: a.team,
        kind: 'bullet',
        ammoType,
        weaponId: 'm4a1',
        weapon: 'rifle',
        penetration: 0.72,
        bleedChance: 0.25,
        ricocheted: false,
        penetrated: false,
        x: b.x - 18,
        y: b.y,
        z: 18,
        vx: 1000,
        vy: 0,
        vz: 0,
        damage: 40,
        distLeft: 300,
        fuse: 0,
      });
      engine.step();
      return { hpLost: 100 - b.hp, armorLost: (withArmor ? 100 : 0) - b.armor };
    } finally {
      Math.random = origRand;
    }
  };

  const apArmored = runShot('ap', true);
  const jhpArmored = runShot('jhp', true);
  assert.ok(apArmored.hpLost > jhpArmored.hpLost, `AP (${apArmored.hpLost}) should pierce armor better than JHP (${jhpArmored.hpLost})`);

  const apUnarmored = runShot('ap', false);
  const jhpUnarmored = runShot('jhp', false);
  assert.ok(jhpUnarmored.hpLost >= apUnarmored.hpLost, `JHP (${jhpUnarmored.hpLost}) should hit unarmored torso at least as hard as AP (${apUnarmored.hpLost})`);
});

test('Progressive wood door damage breaches into walkable nav and updates LoS', () => {
  const door = makeDoor({ id: 3, x: 520, y: 465, length: 70, baseAngle: Math.PI / 2, hp: 50, maxHp: 50, material: 'wood', state: 'closed' });
  const map = makeCombatMap({ doors: [door] });
  const { engine, a } = duel(map);
  a.fireCd = 20;

  assert.equal(hasLineOfSight(400, 500, 620, 500, map.obstacles, [], engine.doors), false, 'closed door must block LoS');

  // Disparo pesado que rompe la puerta de madera
  (engine as unknown as { projectiles: unknown[] }).projectiles.push({
    id: 9010,
    ownerId: a.id,
    team: a.team,
    kind: 'sniper',
    ammoType: 'ap',
    weaponId: 'awm',
    weapon: 'sniper',
    penetration: 0.95,
    bleedChance: 0.3,
    ricocheted: false,
    penetrated: false,
    x: 505,
    y: 500,
    z: 18,
    vx: 1400,
    vy: 0,
    vz: 0,
    damage: 70,
    distLeft: 300,
    fuse: 0,
  });

  engine.step();
  assert.equal(engine.doors[0].state, 'breached', 'door with hp depleted must become breached');
  assert.equal(engine.doors[0].hp, 0);
  assert.equal(hasLineOfSight(400, 500, 620, 500, map.obstacles, [], engine.doors), true, 'breached door must clear LoS');
});

test('Steel door mitigates bullet damage and requires sustained hits or explosive breach', () => {
  const door = makeDoor({ id: 4, x: 520, y: 465, length: 70, baseAngle: Math.PI / 2, hp: 120, maxHp: 120, material: 'steel', state: 'closed' });
  const map = makeCombatMap({ doors: [door] });
  const { engine, a } = duel(map);
  a.fireCd = 20;

  const injectBullet = (id: number, dmg: number) => {
    (engine as unknown as { projectiles: unknown[] }).projectiles.push({
      id,
      ownerId: a.id,
      team: a.team,
      kind: 'bullet',
      ammoType: 'fmj',
      weaponId: 'mp5',
      weapon: 'smg',
      penetration: 0.35,
      bleedChance: 0.2,
      ricocheted: false,
      penetrated: false,
      x: 505,
      y: 500,
      z: 18,
      vx: 1200,
      vy: 0,
      vz: 0,
      damage: dmg,
      distLeft: 300,
      fuse: 0,
    });
  };

  injectBullet(9020, 50);
  engine.step();
  assert.equal(engine.doors[0].state, 'closed', 'single light hit must not breach steel door');
  assert.equal(engine.doors[0].hp, 120 - Math.round(50 * 0.72), 'steel door must apply 0.72x bullet damage reduction');

  // Rematar con granada/explosión de impacto
  (engine as unknown as { triggerExplosion: (...args: unknown[]) => void }).triggerExplosion(520, 500, a.team, 90, 90, a.id, 'frag');
  assert.equal(engine.doors[0].state, 'breached', 'explosive blast must breach weakened steel door');
});

test('CQB ballistic shield absorbs frontal light rounds, bleeds AP rounds, and is bypassed from rear', () => {
  const map = makeCombatMap();
  const runShieldShot = (ammoType: 'fmj' | 'ap', pen: number, fromRear: boolean) => {
    const { engine, a, b } = duel(map);
    a.fireCd = 20;
    b.hasShield = true;
    b.shieldHp = 180;
    b.hp = 100;
    b.armor = 0;
    b.helmet = 0;
    b.angle = Math.PI; // mirando hacia -x (a la izquierda)
    (engine as unknown as { projectiles: unknown[] }).projectiles.push({
      id: 9030,
      ownerId: a.id,
      team: a.team,
      kind: 'bullet',
      ammoType,
      weaponId: 'm4a1',
      weapon: 'rifle',
      penetration: pen,
      bleedChance: 0.2,
      ricocheted: false,
      penetrated: false,
      x: fromRear ? b.x + 18 : b.x - 18,
      y: b.y,
      z: 18,
      vx: fromRear ? -1100 : 1100,
      vy: 0,
      vz: 0,
      damage: 40,
      distLeft: 300,
      fuse: 0,
    });
    engine.step();
    return { hpLost: 100 - b.hp, shieldLost: 180 - b.shieldHp };
  };

  const lightFront = runShieldShot('fmj', 0.3, false);
  assert.ok(lightFront.shieldLost > 0, 'shield must absorb frontal hit');
  assert.equal(lightFront.hpLost, 0, 'light low-pen frontal hit must be fully stopped by shield');

  const apFront = runShieldShot('ap', 0.9, false);
  assert.ok(apFront.shieldLost > 0 && apFront.hpLost > 0, 'high-pen AP round must bleed partial damage through shield');

  const rearShot = runShieldShot('fmj', 0.3, true);
  assert.equal(rearShot.shieldLost, 0, 'rear shot must not hit frontal shield');
  assert.ok(rearShot.hpLost > 0, 'rear shot must damage operator HP directly');
});

test('Explosive barrel chain reaction destroys adjacent barrel and destructible low cover', () => {
  const map = makeCombatMap({
    obstacles: [
      { id: 1, x: 600, y: 486, w: 28, h: 28, kind: 'barrel', hp: 20, maxHp: 20, destroyed: false },
      { id: 2, x: 655, y: 486, w: 28, h: 28, kind: 'barrel', hp: 20, maxHp: 20, destroyed: false },
      { id: 3, x: 710, y: 470, w: 40, h: 60, kind: 'cover', hp: 40, maxHp: 40, destroyed: false },
    ],
  });
  const { engine, a } = duel(map);
  a.fireCd = 20;

  (engine as unknown as { triggerExplosion: (...args: unknown[]) => void }).triggerExplosion(614, 500, a.team, 95, 60, a.id, 'frag');
  assert.equal(map.obstacles[0].destroyed, true, 'primary barrel must be destroyed');
  assert.equal(map.obstacles[1].destroyed, true, 'adjacent barrel must chain-detonate');
  assert.equal(map.obstacles[2].destroyed, true, 'destructible cover near chain explosion must break');
});

test('Grenade windup rejects when stunned, flashed, reloading, or empty queue', () => {
  const map = makeCombatMap();
  const { engine, a } = duel(map);

  a.grenadeQueue = [];
  assert.equal(engine.startGrenadeWindup(a, 600, 500, 'frag'), false, 'cannot start windup with empty queue');

  a.grenadeQueue = ['frag'];
  a.stunTimer = 0.5;
  assert.equal(engine.startGrenadeWindup(a, 600, 500, 'frag'), false, 'cannot start windup while stunned');
  a.stunTimer = 0;

  a.flashedTimer = 0.5;
  assert.equal(engine.startGrenadeWindup(a, 600, 500, 'frag'), false, 'cannot start windup while flashed');
  a.flashedTimer = 0;

  a.reloading = true;
  assert.equal(engine.startGrenadeWindup(a, 600, 500, 'frag'), false, 'cannot start windup while reloading');
  a.reloading = false;

  assert.equal(engine.startGrenadeWindup(a, 600, 500, 'frag'), true, 'valid windup must succeed');
  assert.equal(a.pendingGrenade?.kind, 'frag');
});

test('Flashbang blinds enemy and cancels pending enemy grenade windup', () => {
  const map = makeCombatMap();
  const { engine, a, b } = duel(map);
  a.fireCd = 20;
  b.grenadeQueue = ['frag'];
  assert.equal(engine.startGrenadeWindup(b, a.x, a.y, 'frag'), true);
  assert.ok(b.pendingGrenade, 'enemy should have active pending grenade windup');

  a.grenadeQueue = ['flashbang'];
  const thrown = engine.throwGrenade(a, b.x, b.y, 'flashbang');
  assert.equal(thrown, 'flashbang');

  let flashed = false;
  for (let i = 0; i < 120; i++) {
    engine.step();
    if (b.flashedTimer > 0) {
      flashed = true;
      break;
    }
  }
  assert.equal(flashed, true, 'enemy within flashbang radius must be blinded');
  assert.equal(b.pendingGrenade, undefined, 'flashbang must interrupt enemy pending grenade windup');
});

test('M32 launcher respects launcherUnsafe safety when enemy or ally is too close', () => {
  const map = makeCombatMap();
  const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const shooter = engine.soldiers.find((s) => s.team === 0)!;
  const ally = engine.soldiers.find((s) => s.team === 0 && s.id !== shooter.id)!;
  const enemy = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== shooter.id && s.id !== ally.id && s.id !== enemy.id) s.alive = false;
  }

  shooter.weaponId = 'm32';
  shooter.ammo = 6;
  shooter.maxAmmo = 6;
  shooter.fireCd = 0;
  shooter.x = 500;
  shooter.y = 500;
  shooter.angle = 0;
  enemy.fireCd = 20;
  ally.fireCd = 20;

  // Enemigo demasiado cerca (< 68px) -> no debe disparar
  for (let i = 0; i < 20; i++) {
    shooter.x = 500;
    shooter.y = 500;
    shooter.angle = 0;
    enemy.x = 545;
    enemy.y = 500;
    ally.x = 200;
    ally.y = 200;
    engine.step();
  }
  assert.equal(engine.projectiles.filter((p) => p.kind === 'rocket').length, 0, 'M32 must not fire at enemy closer than 68px');

  // Enemigo lejos pero aliado pegado (< 64px del enemigo) -> tampoco debe disparar
  shooter.fireCd = 0;
  for (let i = 0; i < 20; i++) {
    shooter.x = 500;
    shooter.y = 500;
    shooter.angle = 0;
    enemy.x = 760;
    enemy.y = 500;
    ally.x = 735;
    ally.y = 500;
    engine.step();
  }
  assert.equal(engine.projectiles.filter((p) => p.kind === 'rocket').length, 0, 'M32 must not fire when ally is within 64px of target');
});

test('M32 rocket detonates at target distance and breaches closed door on impact', () => {
  const door = makeDoor({ id: 9, x: 580, y: 465, length: 70, baseAngle: Math.PI / 2, hp: 60, maxHp: 60, material: 'wood', state: 'closed' });
  const map = makeCombatMap({ doors: [door] });
  const { engine, a, b } = duel(map);
  a.fireCd = 20;
  b.x = 620;
  b.y = 500;
  b.hp = 100;

  (engine as unknown as { projectiles: unknown[] }).projectiles.push({
    id: 9040,
    ownerId: a.id,
    team: a.team,
    kind: 'rocket',
    ammoType: 'fmj',
    weaponId: 'm32',
    weapon: 'launcher',
    penetration: 0.4,
    bleedChance: 0.1,
    ricocheted: false,
    penetrated: false,
    x: 430,
    y: 500,
    z: 18,
    vx: 620,
    vy: 0,
    vz: 0,
    damage: 85,
    distLeft: 250,
    fuse: 0,
  });

  for (let i = 0; i < 30; i++) {
    b.x = 620;
    b.y = 500;
    engine.step();
    if (engine.doors[0].state === 'breached') break;
  }
  assert.equal(engine.doors[0].state, 'breached', 'M32 rocket impact must breach closed door');
  assert.ok(b.hp < 100 || !b.alive || b.downed, 'enemy behind breached door must take blast splash damage');
});

test('recoilBloom stays bounded and finite across sustained rapid firing', () => {
  const map = makeCombatMap();
  const { engine, a, b } = duel(map);
  a.weaponId = 'm249';
  a.ammo = 200;
  a.maxAmmo = 200;
  b.hp = 50000;
  b.maxHp = 50000;
  b.armor = 5000;
  b.x = 660;
  b.y = 500;

  for (let i = 0; i < 360; i++) {
    if (a.ammo < 20) a.ammo = 200;
    engine.step();
    assert.ok(Number.isFinite(a.recoilBloom), 'recoilBloom must remain finite');
    assert.ok(a.recoilBloom >= 0 && a.recoilBloom <= 1.0, `recoilBloom out of [0,1]: ${a.recoilBloom}`);
    assert.ok(Number.isFinite(a.angle), 'soldier angle must remain finite');
  }
});
