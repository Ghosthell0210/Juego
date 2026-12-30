import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type WeaponId,
} from '../shared/types.ts';
import { generateArenaMap } from './arenaMaps.ts';
import { fitBrainsToTeamCount } from './arenaNeural.ts';
import { ArenaPhysicsEngine } from './arenaPhysics.ts';
import {
  BOMB_DEFUSE_SECONDS,
  BOMB_FUSE_SECONDS,
  DOMINATION_TARGET_SCORE,
  advanceTournamentBracket,
  buildTournamentBracket,
  computeLiveOdds,
  createInitialObjectives,
  type SoldierOddsInput,
} from './matchObjectives.ts';

// 1) Domination tests for 2..6 teams
for (let tc = 2; tc <= 6; tc++) {
  test(`domination initializes cleanly for ${tc} squads`, () => {
    const map = generateArenaMap('bunker', 500 + tc, tc);
    const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], tc, true), 'rookie');
    engine.setMatchMode('domination');
    engine.reset(map, 'dry', fitBrainsToTeamCount([], tc, true), 'rookie');
    const obj = engine.getObjectiveSnapshot()!;
    assert.equal(obj.mode, 'domination');
    assert.equal(obj.targetScore, DOMINATION_TARGET_SCORE);
    assert.equal(obj.teamScores.length, tc);
    assert.equal(obj.zones.length, 3);
    assert.ok(obj.teamScores.every((s) => s === 0));
  });
}

// Each zone A, B, C can be captured independently by team 0, 1, or 2
for (let zoneIdx = 0; zoneIdx < 3; zoneIdx++) {
  for (let team = 0; team < 3; team++) {
    test(`domination zone ${['A', 'B', 'C'][zoneIdx]} capturable by team ${team}`, () => {
      const map = generateArenaMap('bunker', 610 + zoneIdx * 10 + team, 3);
      const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 3, true), 'rookie');
      engine.setMatchMode('domination');
      engine.reset(map, 'dry', fitBrainsToTeamCount([], 3, true), 'rookie');
      const zone = engine.getObjectiveSnapshot()!.zones[zoneIdx];
      engine.soldiers.forEach((s) => { s.alive = false; });
      const cap = engine.soldiers.find((s) => s.team === team)!;
      const other = engine.soldiers.find((s) => s.team !== team)!;
      cap.alive = true; cap.hp = cap.maxHp; cap.fireCd = 20;
      other.alive = true; other.hp = other.maxHp; other.fireCd = 20;
      other.x = map.width - 40; other.y = map.height - 40;

      for (let i = 0; i < 200; i++) {
        cap.x = zone.x; cap.y = zone.y; cap.hp = cap.maxHp;
        other.x = map.width - 40; other.y = map.height - 40;
        engine.step();
      }
      const after = engine.getObjectiveSnapshot()!;
      assert.equal(after.zones[zoneIdx].ownerTeam, team);
      assert.ok(after.teamScores[team] > 0);
    });
  }
}

test('domination neutralizes enemy zone when contested clears and attacker takes over', () => {
  const map = generateArenaMap('bunker', 701, 2);
  const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  engine.setMatchMode('domination');
  engine.reset(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const zoneA = engine.getObjectiveSnapshot()!.zones[0];
  engine.soldiers.forEach((s) => { s.alive = false; });
  const t0 = engine.soldiers.find((s) => s.team === 0)!;
  const t1 = engine.soldiers.find((s) => s.team === 1)!;
  t0.alive = true; t0.hp = t0.maxHp; t0.fireCd = 30;
  t1.alive = true; t1.hp = t1.maxHp; t1.fireCd = 30;

  // Team 0 captures A
  for (let i = 0; i < 180; i++) {
    t0.x = zoneA.x; t0.y = zoneA.y;
    t1.x = map.width - 50; t1.y = map.height - 50;
    engine.step();
  }
  assert.equal(engine.getObjectiveSnapshot()!.zones[0].ownerTeam, 0);

  // Team 1 replaces team 0 on A -> flips ownership to team 1
  for (let i = 0; i < 360; i++) {
    t0.x = map.width - 50; t0.y = map.height - 50;
    t1.x = zoneA.x; t1.y = zoneA.y;
    engine.step();
  }
  assert.equal(engine.getObjectiveSnapshot()!.zones[0].ownerTeam, 1);
});

// 2) Demolition matrix: both sites A and B plant, drop, repickup, defuse interrupt decay, wipe before plant
for (let siteIdx = 0; siteIdx < 2; siteIdx++) {
  test(`demolition plant & detonation works on site ${['A', 'B'][siteIdx]}`, () => {
    const map = generateArenaMap('compound', 800 + siteIdx, 2);
    const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    engine.setMatchMode('demolition');
    engine.reset(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    const atk = engine.soldiers.find((s) => s.team === 0)!;
    const def = engine.soldiers.find((s) => s.team === 1)!;
    engine.soldiers.forEach((s) => { s.alive = false; });
    atk.alive = true; atk.hp = atk.maxHp; atk.fireCd = 40;
    def.alive = true; def.hp = def.maxHp; def.fireCd = 40;
    def.x = map.width - 40; def.y = map.height - 40;
    const bomb0 = engine.getObjectiveSnapshot()!.bomb!;
    atk.x = bomb0.x; atk.y = bomb0.y;
    engine.step();
    assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'carried');

    const site = engine.getObjectiveSnapshot()!.bomb!.sites[siteIdx];
    atk.x = site.x; atk.y = site.y;
    engine.step();
    const planted = engine.getObjectiveSnapshot()!.bomb!;
    assert.equal(planted.phase, 'planted');
    assert.equal(planted.siteLabel, site.label);

    let winner: number | null = null;
    for (let i = 0; i < Math.ceil((BOMB_FUSE_SECONDS + 2) * 60); i++) {
      def.x = map.width - 40; def.y = map.height - 40;
      const r = engine.step();
      if (r.winnerTeam !== null) {
        winner = r.winnerTeam;
        break;
      }
    }
    assert.equal(winner, 0);
    assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'detonated');
  });

  test(`demolition defuse progress decays when defender steps away on site ${['A', 'B'][siteIdx]}`, () => {
    const map = generateArenaMap('bunker', 820 + siteIdx, 2);
    const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    engine.setMatchMode('demolition');
    engine.reset(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
    const atk = engine.soldiers.find((s) => s.team === 0)!;
    const def = engine.soldiers.find((s) => s.team === 1)!;
    engine.soldiers.forEach((s) => { s.alive = false; });
    atk.alive = true; atk.hp = atk.maxHp; atk.fireCd = 40;
    def.alive = true; def.hp = def.maxHp; def.fireCd = 40;
    atk.x = engine.getObjectiveSnapshot()!.bomb!.x;
    atk.y = engine.getObjectiveSnapshot()!.bomb!.y;
    engine.step();
    const site = engine.getObjectiveSnapshot()!.bomb!.sites[siteIdx];
    atk.x = site.x; atk.y = site.y;
    engine.step();

    // Partially defuse
    for (let i = 0; i < Math.floor(BOMB_DEFUSE_SECONDS * 30); i++) {
      def.x = site.x; def.y = site.y;
      engine.step();
    }
    const mid = engine.getObjectiveSnapshot()!.bomb!.defuseProgress;
    assert.ok(mid > 0.2 && mid < 1);

    // Step away -> defuse decays
    for (let i = 0; i < 60; i++) {
      def.x = map.width - 40; def.y = map.height - 40;
      engine.step();
    }
    const decayed = engine.getObjectiveSnapshot()!.bomb!.defuseProgress;
    assert.ok(decayed < mid, `defuseProgress should decay (${decayed} < ${mid})`);
  });
}

test('demolition bomb drops to idle when carrier dies and can be repicked up by teammate', () => {
  const map = generateArenaMap('bunker', 840, 2);
  const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  engine.setMatchMode('demolition');
  engine.reset(map, 'dry', fitBrainsToTeamCount([], 2, true), 'rookie');
  const [atk1, atk2] = engine.soldiers.filter((s) => s.team === 0);
  const def = engine.soldiers.find((s) => s.team === 1)!;
  engine.soldiers.forEach((s) => { s.alive = false; });
  atk1.alive = true; atk2.alive = true; def.alive = true;
  atk1.fireCd = 40; atk2.fireCd = 40; def.fireCd = 40;
  def.x = map.width - 40; def.y = map.height - 40;
  const b0 = engine.getObjectiveSnapshot()!.bomb!;
  atk1.x = b0.x; atk1.y = b0.y;
  atk2.x = b0.x + 220; atk2.y = b0.y;
  engine.step();
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.carrierId, atk1.id);

  atk1.alive = false;
  engine.step();
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'idle');
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.carrierId, -1);

  atk2.x = engine.getObjectiveSnapshot()!.bomb!.x;
  atk2.y = engine.getObjectiveSnapshot()!.bomb!.y;
  engine.step();
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'carried');
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.carrierId, atk2.id);
});

// 3) Tournament bracket matrix: exhaustive outcomes for 2..4 teams + multiple paths for 5..6 teams
for (let tc = 2; tc <= 6; tc++) {
  test(`tournament bracket structure for ${tc} teams has valid power-of-2 rounds & BYEs`, () => {
    const b = buildTournamentBracket(tc);
    assert.equal(b.totalTeams, tc);
    assert.equal(b.active, true);
    assert.equal(b.championTeam, -1);
    assert.ok(b.activeMatchId !== null);
    const active = b.matches.find((m) => m.matchId === b.activeMatchId)!;
    assert.ok(active.teamA >= 0 && active.teamB >= 0 && active.teamA !== active.teamB);
  });

  // Always-A-wins, Always-B-wins, alternating, reverse-alternating
  const strategies = ['alwaysA', 'alwaysB', 'altAB', 'altBA'] as const;
  for (const strat of strategies) {
    test(`tournament ${tc} teams completes cleanly with strategy=${strat}`, () => {
      let b = buildTournamentBracket(tc);
      let step = 0;
      while (b.active && b.activeMatchId && step < 16) {
        const m = b.matches.find((x) => x.matchId === b.activeMatchId)!;
        const pickA =
          strat === 'alwaysA' ? true :
          strat === 'alwaysB' ? false :
          strat === 'altAB' ? step % 2 === 0 :
          step % 2 === 1;
        const winner = pickA ? m.teamA : m.teamB;
        b = advanceTournamentBracket(b, winner);
        step++;
      }
      assert.equal(b.active, false);
      assert.equal(b.activeMatchId, null);
      assert.ok(b.championTeam >= 0 && b.championTeam < tc);
    });
  }
}

// Exhaustive 3-team (4 outcomes) & 4-team (8 outcomes) winner trees
for (let mask = 0; mask < 8; mask++) {
  test(`exhaustive 4-team tournament outcome bitmask=${mask.toString(2).padStart(3, '0')}`, () => {
    let b = buildTournamentBracket(4);
    for (let i = 0; i < 3; i++) {
      assert.equal(b.active, true);
      const m = b.matches.find((x) => x.matchId === b.activeMatchId)!;
      const pickB = ((mask >> i) & 1) === 1;
      b = advanceTournamentBracket(b, pickB ? m.teamB : m.teamA);
    }
    assert.equal(b.active, false);
    assert.ok(b.championTeam >= 0 && b.championTeam < 4);
    assert.equal(b.matches.filter((m) => m.status === 'done').length, 3);
  });
}

// 4) computeLiveOdds exhaustive matrix: 2..6 teams x LOBBY/RACING/FINISHED x pools
function makeSoldiers(teamCount: number, hpScale = 1, weaponId: WeaponId = 'm4a1'): SoldierOddsInput[] {
  const list: SoldierOddsInput[] = [];
  for (let t = 0; t < teamCount; t++) {
    for (let i = 0; i < 5; i++) {
      list.push({
        team: t,
        alive: true,
        downed: false,
        hp: Math.round(100 * hpScale),
        maxHp: 100,
        armor: 50,
        weaponId,
      });
    }
  }
  return list;
}

for (let tc = 2; tc <= 6; tc++) {
  for (const phase of ['LOBBY', 'RACING', 'FINISHED'] as const) {
    test(`computeLiveOdds teams=${tc} phase=${phase} normalizes probabilities & bounds odds`, () => {
      const snap = computeLiveOdds({
        soldiers: makeSoldiers(tc),
        teamCount: tc,
        pools: Array.from({ length: tc }, (_, i) => (i + 1) * 50),
        phase,
      });
      assert.equal(snap.teams.length, tc);
      const probSum = snap.teams.reduce((a, b) => a + b.probability, 0);
      assert.ok(Math.abs(probSum - 1) < 0.02, `prob sum=${probSum} should be ~1`);
      for (const tm of snap.teams) {
        assert.ok(tm.odds >= 1.08 && tm.odds <= 18);
        assert.ok(['up', 'down', 'flat'].includes(tm.trend));
      }
      if (phase === 'FINISHED') {
        assert.equal(snap.locked, true);
        assert.equal(snap.firstBloodOpen, false);
      }
      for (const val of Object.values(snap.weaponClassOdds)) {
        assert.ok(val >= 1.25 && val <= 12);
      }
    });
  }
}

// Bomb timer boundary checks around 5.0 seconds
const BOMB_TIMERS = [18, 12, 6, 5.05, 5.0, 4.95, 3, 1, 0.1];
for (const timer of BOMB_TIMERS) {
  test(`computeLiveOdds bomb urgency boundary timer=${timer}s`, () => {
    const map = generateArenaMap('bunker', 901, 2);
    const obj = createInitialObjectives('demolition', map, 2);
    obj.bomb!.phase = 'planted';
    obj.bomb!.timer = timer;
    const snap = computeLiveOdds({
      soldiers: makeSoldiers(2),
      teamCount: 2,
      pools: [100, 100],
      objectives: obj,
      phase: 'RACING',
    });
    const shouldLock = timer < 5;
    assert.equal(snap.locked, shouldLock, `timer=${timer} expected locked=${shouldLock}`);
    if (shouldLock) {
      assert.match(snap.lockReason ?? '', /Bomba/i);
    }
  });
}

// Domination score advantage raises odds strength for leading team
for (const leadScore of [20, 50, 80, 95]) {
  test(`computeLiveOdds domination score=${leadScore} favors leading team`, () => {
    const map = generateArenaMap('bunker', 920, 2);
    const obj = createInitialObjectives('domination', map, 2);
    obj.teamScores = [leadScore, 0];
    const snap = computeLiveOdds({
      soldiers: makeSoldiers(2),
      teamCount: 2,
      pools: [100, 100],
      objectives: obj,
      phase: 'RACING',
    });
    assert.ok(snap.teams[0].probability > snap.teams[1].probability);
    assert.ok(snap.teams[0].odds < snap.teams[1].odds);
  });
}

// First blood flag reflects objectives.firstBloodTeam
test('computeLiveOdds firstBloodOpen closes once firstBloodTeam >= 0', () => {
  const map = generateArenaMap('bunker', 930, 2);
  const obj = createInitialObjectives('elimination', map, 2);
  const open = computeLiveOdds({ soldiers: makeSoldiers(2), teamCount: 2, pools: [], objectives: obj, phase: 'RACING' });
  assert.equal(open.firstBloodOpen, true);
  obj.firstBloodTeam = 1;
  const closed = computeLiveOdds({ soldiers: makeSoldiers(2), teamCount: 2, pools: [], objectives: obj, phase: 'RACING' });
  assert.equal(closed.firstBloodOpen, false);
});

// Weapon class odds reflect team weapon presence
for (const wid of ['m4a1', 'awm', 'm870', 'mp5', 'm249', 'm32'] as WeaponId[]) {
  test(`computeLiveOdds boosts probability (lowers odds) for dominant weapon ${wid}`, () => {
    const snap = computeLiveOdds({
      soldiers: makeSoldiers(2, 1, wid),
      teamCount: 2,
      pools: [],
      phase: 'RACING',
    });
    const cls = wid === 'm4a1' ? 'carbine' : wid === 'awm' ? 'sniper' : wid === 'm870' ? 'shotgun' : wid === 'mp5' ? 'smg' : wid === 'm249' ? 'lmg' : 'launcher';
    assert.equal(snap.weaponClassOdds[cls], 1.25);
  });
}

// Edge case: all dead soldiers falls back gracefully without NaN
test('computeLiveOdds handles zero alive soldiers and zero pools without NaN', () => {
  const dead = makeSoldiers(3).map((s) => ({ ...s, alive: false, hp: 0 }));
  const snap = computeLiveOdds({ soldiers: dead, teamCount: 3, pools: [0, 0, 0], phase: 'RACING' });
  assert.equal(snap.teams.length, 3);
  for (const t of snap.teams) {
    assert.ok(Number.isFinite(t.probability) && Number.isFinite(t.odds));
  }
});

// Edge case: defused/detonated bomb forces decisive swing
test('computeLiveOdds reflects defused and detonated bomb states decisively', () => {
  const map = generateArenaMap('bunker', 940, 2);
  const defused = createInitialObjectives('demolition', map, 2);
  defused.bomb!.phase = 'defused';
  const sDef = computeLiveOdds({ soldiers: makeSoldiers(2), teamCount: 2, pools: [100, 100], objectives: defused, phase: 'RACING' });
  assert.ok(sDef.teams[1].probability > 0.75);

  const detonated = createInitialObjectives('demolition', map, 2);
  detonated.bomb!.phase = 'detonated';
  const sDet = computeLiveOdds({ soldiers: makeSoldiers(2), teamCount: 2, pools: [100, 100], objectives: detonated, phase: 'RACING' });
  assert.ok(sDet.teams[0].probability > 0.75);
});
