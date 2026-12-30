import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS_CATALOG,
  AI_STATE_LABELS,
  AMMO_CATALOG,
  DEFAULT_TEAM_COUNT,
  MATCH_MODE_LABELS,
  MAX_TEAM_COUNT,
  MIN_TEAM_COUNT,
  MISSIONS_CATALOG,
  ROLE_LABELS,
  ROLE_WEAPONS,
  SQUAD_COLOR_PALETTE,
  SQUAD_ROLE_PATTERN,
  SQUAD_ROSTER,
  STREAK_LABELS,
  WEAPON_CATALOG,
  WEAPON_CLASS_LABELS,
  WEAPON_CLASS_SHORT_ES,
  applySquadProfiles,
  clampTeamCount,
  getSquadsMeta,
  sanitizeSquadCustomProfile,
  type AmmoType,
  type MatchMode,
  type SoldierAIState,
  type SoldierRole,
  type StreakKind,
  type WeaponClass,
  type WeaponId,
} from '../shared/types.ts';
import { fitBrainsToTeamCount } from './arenaNeural.ts';
import { ArenaPhysicsEngine } from './arenaPhysics.ts';
import type { ArenaMapData } from '../shared/types.ts';

const ALL_WEAPONS = Object.keys(WEAPON_CATALOG) as WeaponId[];
const ALL_AMMOS: AmmoType[] = ['fmj', 'ap', 'jhp'];
const ALL_ROLES: SoldierRole[] = ['assault', 'sniper', 'cqb', 'medic'];
const ALL_CLASSES = Object.keys(WEAPON_CLASS_LABELS) as WeaponClass[];
const ALL_STREAKS = Object.keys(STREAK_LABELS) as StreakKind[];
const ALL_AI_STATES = Object.keys(AI_STATE_LABELS) as SoldierAIState[];
const ALL_MODES = Object.keys(MATCH_MODE_LABELS) as MatchMode[];

function makeFlatMap(seed = 101): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Matrix Flat Arena',
    width: 1600,
    height: 1000,
    seed,
    obstacles: [],
    elevationZones: [],
    doors: [],
    teamSpawns: [
      [
        { x: 200, y: 500 },
        { x: 200, y: 540 },
        { x: 240, y: 500 },
        { x: 240, y: 540 },
        { x: 220, y: 460 },
      ],
      [
        { x: 1380, y: 500 },
        { x: 1380, y: 540 },
        { x: 1340, y: 500 },
        { x: 1340, y: 540 },
        { x: 1360, y: 460 },
      ],
    ],
  };
}

function makeIsolatedEngine(weaponId: WeaponId, ammoType: AmmoType, enemyArmor = 0) {
  const map = makeFlatMap(300 + ALL_WEAPONS.indexOf(weaponId));
  const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const a = engine.soldiers.find((s) => s.team === 0)!;
  const b = engine.soldiers.find((s) => s.team === 1)!;
  for (const s of engine.soldiers) {
    if (s.id !== a.id && s.id !== b.id) s.alive = false;
  }
  a.x = 400;
  a.y = 500;
  a.angle = 0;
  a.weaponId = weaponId;
  a.ammoType = ammoType;
  a.magSize = WEAPON_CATALOG[weaponId].maxAmmo;
  a.ammo = a.magSize;
  a.fireCd = 0;
  a.reloadTimer = 0;
  a.grenadeQueue = [];
  a.stunTimer = 0;
  a.flashTimer = 0;
  a.recoilBloom = 0;

  b.x = 580;
  b.y = 500;
  b.angle = Math.PI;
  b.hp = b.maxHp;
  b.armor = enemyArmor;
  b.fireCd = 30;
  b.grenadeQueue = [];
  b.crouching = false;
  b.shieldHp = 0;
  return { engine, a, b };
}

function fireOneShotDirectly(
  engine: ArenaPhysicsEngine,
  shooter: ArenaPhysicsEngine['soldiers'][number],
  targetX: number,
  targetY: number
) {
  const spec = WEAPON_CATALOG[shooter.weaponId];
  const ammo = AMMO_CATALOG[shooter.ammoType];
  const dx = targetX - shooter.x;
  const dy = targetY - shooter.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const angle = Math.atan2(dy, dx);
  shooter.angle = angle;
  for (let p = 0; p < spec.pellets; p++) {
    engine.projectiles.push({
      id: 9000 + p,
      x: shooter.x + Math.cos(angle) * 14,
      y: shooter.y + Math.sin(angle) * 14,
      prevX: shooter.x,
      prevY: shooter.y,
      vx: Math.cos(angle) * spec.bulletSpeed,
      vy: Math.sin(angle) * spec.bulletSpeed,
      dist: 0,
      maxRange: Math.max(spec.range, dist + 80),
      damage: spec.damage * ammo.damageMult,
      penetration: spec.penetration * ammo.coverPenMult,
      armorPen: ammo.armorPen,
      bleedChance: spec.bleedChance * ammo.bleedMult,
      team: shooter.team,
      ownerId: shooter.id,
      weaponId: shooter.weaponId,
      ammoType: shooter.ammoType,
      color: '#fff',
      elevation: 0,
      isRocket: spec.weaponClass === 'launcher',
      blastRadius: spec.blastRadius,
    } as any);
  }
  shooter.ammo = Math.max(0, shooter.ammo - 1);
  shooter.fireCd = spec.fireCd;
  shooter.recoilBloom = Math.min(1.5, shooter.recoilBloom + spec.recoilStep);
}

// 1) Individual integrity contract for all 28 weapons
for (const wid of ALL_WEAPONS) {
  test(`weapon catalog integrity: ${wid}`, () => {
    const spec = WEAPON_CATALOG[wid];
    assert.equal(spec.id, wid);
    assert.ok(spec.name.trim().length >= 2);
    assert.ok(spec.shortName.trim().length >= 2);
    assert.ok(ALL_ROLES.includes(spec.role), `${wid} has invalid role ${spec.role}`);
    assert.ok(ALL_CLASSES.includes(spec.weaponClass), `${wid} has invalid class ${spec.weaponClass}`);
    assert.ok(WEAPON_CLASS_SHORT_ES[spec.weaponClass].length > 0);
    assert.ok(Number.isFinite(spec.fireCd) && spec.fireCd > 0.04 && spec.fireCd <= 5);
    assert.ok(Number.isFinite(spec.damage) && spec.damage > 0 && spec.damage <= 250);
    assert.ok(Number.isInteger(spec.pellets) && spec.pellets >= 1 && spec.pellets <= 16);
    assert.ok(Number.isFinite(spec.bulletSpeed) && spec.bulletSpeed >= 200 && spec.bulletSpeed <= 2000);
    assert.ok(Number.isFinite(spec.range) && spec.range >= 120 && spec.range <= 1600);
    assert.ok(Number.isFinite(spec.spread) && spec.spread >= 0 && spec.spread <= 1);
    assert.ok(Number.isFinite(spec.recoilStep) && spec.recoilStep >= 0 && spec.recoilStep <= 1);
    assert.ok(Number.isFinite(spec.penetration) && spec.penetration >= 0 && spec.penetration <= 2);
    assert.ok(Number.isFinite(spec.bleedChance) && spec.bleedChance >= 0 && spec.bleedChance <= 1);
    assert.ok(Number.isInteger(spec.maxAmmo) && spec.maxAmmo >= 1 && spec.maxAmmo <= 250);
    assert.ok(Number.isFinite(spec.reloadTime) && spec.reloadTime >= 0.4 && spec.reloadTime <= 6);
    assert.ok(spec.preferredDist > 0 && spec.preferredDist <= spec.range);
    if (spec.weaponClass === 'launcher') {
      assert.ok((spec.blastRadius ?? 0) > 0, `${wid} launcher must define blastRadius`);
    }
    if (spec.weaponClass === 'shotgun') {
      assert.ok(spec.pellets >= 4, `${wid} shotgun should emit multiple pellets`);
    }
  });
}

// 2) All 28 x 3 = 84 weapon+ammo ballistic hits in real ArenaPhysicsEngine
for (const wid of ALL_WEAPONS) {
  for (const ammo of ALL_AMMOS) {
    test(`ballistic matrix ${wid} + ${ammo} hits target with finite state`, () => {
      const { engine, a, b } = makeIsolatedEngine(wid, ammo, 50);
      const spec = WEAPON_CATALOG[wid];
      const hpBefore = b.hp;
      const armorBefore = b.armor;

      fireOneShotDirectly(engine, a, b.x, b.y);
      assert.equal(engine.projectiles.length, spec.pellets);
      assert.equal(a.ammo, a.magSize - 1);

      for (let i = 0; i < 45; i++) {
        engine.step();
        if (b.hp < hpBefore || b.armor < armorBefore || !b.alive) break;
      }

      const damaged = b.hp < hpBefore || b.armor < armorBefore || !b.alive;
      assert.equal(damaged, true, `${wid}+${ammo} must damage target at 180px`);
      assert.ok(Number.isFinite(b.hp) && b.hp >= 0);
      assert.ok(Number.isFinite(b.armor) && b.armor >= 0);
      const snaps = engine.getSoldierSnapshots();
      const sa = snaps.find((s) => s.id === a.id)!;
      assert.equal(sa.weaponId, wid);
    });
  }
}

// 3) Per-weapon armor penetration comparison (AP vs JHP) on all 28 weapons
for (const wid of ALL_WEAPONS) {
  test(`ammo tradeoff check for ${wid}: AP armorPen exceeds JHP armorPen`, () => {
    const spec = WEAPON_CATALOG[wid];
    const apEffPen = spec.penetration * AMMO_CATALOG.ap.coverPenMult;
    const jhpEffPen = spec.penetration * AMMO_CATALOG.jhp.coverPenMult;
    assert.ok(apEffPen > jhpEffPen, `${wid} AP cover penetration must exceed JHP`);
    assert.ok(AMMO_CATALOG.ap.armorPen > AMMO_CATALOG.jhp.armorPen);
    assert.ok(AMMO_CATALOG.jhp.damageMult > AMMO_CATALOG.ap.damageMult);
    assert.ok(AMMO_CATALOG.jhp.bleedMult > AMMO_CATALOG.ap.bleedMult);
  });
}

// 4) Per-weapon custom squad profile override + reload lifecycle inside engine
for (const wid of ALL_WEAPONS) {
  test(`squad profile override & reload cycle for ${wid}`, () => {
    const profile = sanitizeSquadCustomProfile(
      {
        name: `W_${wid}`,
        color: SQUAD_COLOR_PALETTE[0].color,
        slots: [{ weaponId: wid, ammoType: 'ap' }],
      },
      0
    );
    assert.equal(profile.slots?.[0].weaponId, wid);
    assert.equal(profile.slots?.[0].ammoType, 'ap');

    const map = makeFlatMap(700);
    const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    engine.setSquadProfiles([profile]);
    engine.reset(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');

    const slot0 = engine.soldiers.find((s) => s.team === 0 && s.id % 5 === 0)!;
    assert.equal(slot0.weaponId, wid);
    assert.equal(slot0.ammoType, 'ap');
    assert.equal(slot0.magSize, WEAPON_CATALOG[wid].maxAmmo);

    slot0.ammo = Math.max(0, slot0.magSize - 1);
    const started = engine.startReload(slot0);
    assert.equal(started, true, `${wid} must enter reload when below maxAmmo`);
    assert.ok(slot0.reloadTimer > 0 && Number.isFinite(slot0.reloadTimer));
  });
}

// 5) Per-weapon ADS multipliers & preferred range sanity
for (const wid of ALL_WEAPONS) {
  test(`ADS & recoil bounds for ${wid}`, () => {
    const spec = WEAPON_CATALOG[wid];
    assert.ok(spec.aimSpreadMult > 0 && spec.aimSpreadMult < 1, `${wid} ADS must tighten spread`);
    assert.ok(spec.aimRangeMult >= 1 && spec.aimRangeMult <= 1.6, `${wid} ADS must preserve/extend range`);
    assert.ok(spec.aimSpeedMult > 0.3 && spec.aimSpeedMult <= 1, `${wid} ADS speed mult sane`);
    const adsRange = spec.range * spec.aimRangeMult;
    assert.ok(adsRange >= spec.preferredDist);
  });
}

// 6) Catalogs: ammo, roles, classes, streaks, AI states, match modes, palette, missions, achievements
for (const ammo of ALL_AMMOS) {
  test(`AMMO_CATALOG integrity: ${ammo}`, () => {
    const spec = AMMO_CATALOG[ammo];
    assert.equal(spec.id, ammo);
    assert.ok(spec.label.length > 0);
    assert.ok(spec.damageMult > 0 && spec.damageMult <= 2);
    assert.ok(spec.armorPen >= 0 && spec.armorPen <= 1);
    assert.ok(spec.coverPenMult > 0 && spec.coverPenMult <= 2.5);
    assert.ok(spec.bleedMult > 0 && spec.bleedMult <= 2.5);
    assert.ok(Number.isFinite(spec.ricochetBonus));
  });
}

for (const role of ALL_ROLES) {
  test(`role catalog integrity: ${role}`, () => {
    assert.ok(ROLE_LABELS[role].short.length > 0);
    assert.ok(ROLE_LABELS[role].name.length > 0);
    const list = ROLE_WEAPONS[role];
    assert.ok(list.length >= 2, `${role} should have multiple weapon options`);
    for (const wid of list) {
      assert.ok(WEAPON_CATALOG[wid], `${role} references valid weapon ${wid}`);
    }
  });
}

for (const cls of ALL_CLASSES) {
  test(`weapon class labels & presence: ${cls}`, () => {
    assert.ok(WEAPON_CLASS_LABELS[cls].length > 0);
    assert.ok(WEAPON_CLASS_SHORT_ES[cls].length > 0);
    assert.ok(ALL_WEAPONS.some((w) => WEAPON_CATALOG[w].weaponClass === cls), `class ${cls} has at least 1 weapon`);
  });
}

for (const st of ALL_STREAKS) {
  test(`killstreak label integrity: ${st}`, () => {
    assert.ok(STREAK_LABELS[st].trim().length >= 3);
  });
}

for (const aiState of ALL_AI_STATES) {
  test(`AI state label integrity: ${aiState}`, () => {
    assert.ok(AI_STATE_LABELS[aiState].trim().length >= 2);
  });
}

for (const mode of ALL_MODES) {
  test(`match mode label integrity: ${mode}`, () => {
    const info = MATCH_MODE_LABELS[mode];
    assert.ok(info.label.length >= 3);
    assert.ok(info.short.length >= 2);
    assert.ok(info.desc.length >= 10);
  });
}

for (let i = 0; i < SQUAD_COLOR_PALETTE.length; i++) {
  const c = SQUAD_COLOR_PALETTE[i];
  test(`squad palette entry valid hex & unique: ${c.id}`, () => {
    assert.match(c.color, /^#[0-9A-Fa-f]{6}$/);
    assert.match(c.accent, /^#[0-9A-Fa-f]{6}$/);
    assert.equal(SQUAD_COLOR_PALETTE.filter((x) => x.id === c.id).length, 1);
    assert.equal(SQUAD_COLOR_PALETTE.filter((x) => x.color.toLowerCase() === c.color.toLowerCase()).length, 1);
  });
}

for (const m of MISSIONS_CATALOG) {
  test(`mission catalog entry valid: ${m.id}`, () => {
    assert.ok(m.title.length >= 4);
    assert.ok(m.description.length >= 10);
    assert.ok(Number.isInteger(m.target) && m.target >= 1);
    assert.ok(Number.isInteger(m.rewardCredits) && m.rewardCredits >= 50);
  });
}

for (const a of ACHIEVEMENTS_CATALOG) {
  test(`achievement catalog entry valid: ${a.id}`, () => {
    assert.ok(a.title.length >= 4);
    assert.ok(a.description.length >= 10);
    assert.ok(Number.isInteger(a.target) && a.target >= 1);
    assert.ok(Number.isInteger(a.rewardCredits) && a.rewardCredits >= 100);
  });
}

const CLAMP_CASES: Array<[unknown, number]> = [
  [undefined, DEFAULT_TEAM_COUNT],
  [null, DEFAULT_TEAM_COUNT],
  [NaN, DEFAULT_TEAM_COUNT],
  [Infinity, DEFAULT_TEAM_COUNT],
  [-Infinity, DEFAULT_TEAM_COUNT],
  ['abc', DEFAULT_TEAM_COUNT],
  [-10, MIN_TEAM_COUNT],
  [0, MIN_TEAM_COUNT],
  [1, MIN_TEAM_COUNT],
  [2, 2],
  [3, 3],
  [4, 4],
  [5, 5],
  [6, 6],
  [7, MAX_TEAM_COUNT],
  [999, MAX_TEAM_COUNT],
  ['4', 4],
  [3.6, 4],
  [2.2, 2],
];
for (let i = 0; i < CLAMP_CASES.length; i++) {
  const [input, expected] = CLAMP_CASES[i];
  test(`clampTeamCount case #${i}: ${String(input)} -> ${expected}`, () => {
    assert.equal(clampTeamCount(input), expected);
  });
}

test('SQUAD_ROSTER, SQUAD_ROLE_PATTERN, getSquadsMeta, and applySquadProfiles immutability', () => {
  assert.equal(SQUAD_ROSTER.length, MAX_TEAM_COUNT);
  assert.equal(SQUAD_ROLE_PATTERN.length, 5);
  assert.equal(getSquadsMeta(2).length, 2);
  assert.equal(getSquadsMeta(6).length, 6);
  const base = getSquadsMeta(3);
  const custom = sanitizeSquadCustomProfile({ name: 'Alfa X', color: SQUAD_COLOR_PALETTE[2].color }, 1);
  const merged = applySquadProfiles(base, [custom]);
  assert.equal(merged[1].name, 'Alfa X');
  assert.equal(merged[1].color, SQUAD_COLOR_PALETTE[2].color);
  assert.notEqual(base[1].name, 'Alfa X', 'applySquadProfiles must not mutate input array');
});
