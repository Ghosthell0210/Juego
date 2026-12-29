import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type WebSocket from 'ws';
import {
  SQUAD_COLOR_PALETTE,
  sanitizeSquadCustomProfile,
  SQUAD_ROLE_PATTERN,
} from '../shared/types.ts';
import { generateArenaMap } from './arenaMaps.ts';
import { ArenaNavGrid } from './arenaNav.ts';
import { ArenaBrain } from './arenaNeural.ts';
import { ArenaPhysicsEngine } from './arenaPhysics.ts';
import { EconomyStore } from './economyStore.ts';
import { GenerationVaultStore } from './generationVault.ts';
import {
  BOMB_DEFUSE_SECONDS,
  BOMB_FUSE_SECONDS,
  DOMINATION_TARGET_SCORE,
  advanceTournamentBracket,
  buildTournamentBracket,
  computeLiveOdds,
  createInitialObjectives,
} from './matchObjectives.ts';
import { RoomManager } from './rooms.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeWs() {
  const sent: Array<Record<string, unknown>> = [];
  const ws = {
    readyState: 1,
    OPEN: 1,
    bufferedAmount: 0,
    send(raw: string) {
      sent.push(JSON.parse(raw));
    },
    close() {
      ws.readyState = 3;
    },
  };
  return { ws: ws as unknown as WebSocket, sent };
}

test('Domination mode captures zones, freezes when contested, accumulates score, and finishes at 100 pts', () => {
  const map = generateArenaMap('bunker', 4201, 2);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'rookie');
  engine.setMatchMode('domination');
  engine.reset(map, 'dry', undefined, 'rookie');

  const initialObj = engine.getObjectiveSnapshot();
  assert.ok(initialObj !== null);
  assert.equal(initialObj.mode, 'domination');
  assert.equal(initialObj.zones.length, 3);
  assert.equal(initialObj.targetScore, DOMINATION_TARGET_SCORE);

  const zoneA = initialObj.zones[0];
  const soldiers = engine.soldiers;
  // Isolate team 0 inside zone A and team 1 far away
  soldiers.forEach((s) => {
    s.alive = false;
  });
  const t0a = soldiers.find((s) => s.team === 0)!;
  const t1a = soldiers.find((s) => s.team === 1)!;
  t0a.alive = true;
  t0a.hp = t0a.maxHp;
  t0a.x = zoneA.x;
  t0a.y = zoneA.y;
  t1a.alive = true;
  t1a.hp = t1a.maxHp;
  t1a.x = map.width - 60;
  t1a.y = map.height - 60;

  // Step until zone A is captured by team 0
  for (let i = 0; i < 180; i++) {
    t0a.x = zoneA.x;
    t0a.y = zoneA.y;
    t1a.x = map.width - 60;
    t1a.y = map.height - 60;
    engine.step();
  }
  const afterCap = engine.getObjectiveSnapshot()!;
  assert.equal(afterCap.zones[0].ownerTeam, 0, 'team 0 should capture zone A');
  assert.ok(afterCap.teamScores[0] > 0, 'team 0 should accumulate domination points');

  // Put enemy in zone A too -> contested freezes progress
  const progressBefore = afterCap.zones[0].progress;
  t0a.x = zoneA.x;
  t0a.y = zoneA.y;
  t1a.x = zoneA.x + 8;
  t1a.y = zoneA.y + 8;
  engine.step();
  const contestedObj = engine.getObjectiveSnapshot()!;
  assert.equal(contestedObj.zones[0].contested, true, 'zone A should be marked contested');
  assert.equal(contestedObj.zones[0].progress, progressBefore, 'contested zone progress must not shift');

  // Move team 1 away and run until team 0 hits 100 pts (capture all zones for speed)
  const zoneB = contestedObj.zones[1];
  const zoneC = contestedObj.zones[2];
  const t0b = soldiers.filter((s) => s.team === 0)[1];
  const t0c = soldiers.filter((s) => s.team === 0)[2];
  t0b.alive = true;
  t0b.hp = t0b.maxHp;
  t0c.alive = true;
  t0c.hp = t0c.maxHp;

  let finished = false;
  for (let i = 0; i < 1600; i++) {
    t0a.x = zoneA.x; t0a.y = zoneA.y; t0a.hp = t0a.maxHp;
    t0b.x = zoneB.x; t0b.y = zoneB.y; t0b.hp = t0b.maxHp;
    t0c.x = zoneC.x; t0c.y = zoneC.y; t0c.hp = t0c.maxHp;
    t1a.x = map.width - 60; t1a.y = map.height - 60; t1a.hp = t1a.maxHp;
    const res = engine.step();
    if (res.winnerTeam !== null) {
      assert.equal(res.winnerTeam, 0);
      finished = true;
      break;
    }
  }
  assert.equal(finished, true, 'domination should finish when a team reaches 100 pts');
});

test('Demolition mode supports pickup, plant, detonation victory, and planted bomb persists after attackers wiped', () => {
  const map = generateArenaMap('compound', 9001, 2);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'rookie');
  engine.setMatchMode('demolition');
  engine.reset(map, 'dry', undefined, 'rookie');

  const obj0 = engine.getObjectiveSnapshot()!;
  assert.equal(obj0.mode, 'demolition');
  assert.ok(obj0.bomb !== null);
  assert.equal(obj0.bomb.phase, 'idle');

  const attacker = engine.soldiers.find((s) => s.team === 0)!;
  const defender = engine.soldiers.find((s) => s.team === 1)!;
  engine.soldiers.forEach((s) => { s.alive = false; });
  attacker.alive = true;
  attacker.hp = attacker.maxHp;
  attacker.x = obj0.bomb.x;
  attacker.y = obj0.bomb.y;
  defender.alive = true;
  defender.hp = defender.maxHp;
  defender.x = map.width - 50;
  defender.y = map.height - 50;

  engine.step();
  const carried = engine.getObjectiveSnapshot()!.bomb!;
  assert.equal(carried.phase, 'carried');
  assert.equal(carried.carrierId, attacker.id);

  // Move attacker to site A to plant
  const siteA = carried.sites[0];
  attacker.x = siteA.x;
  attacker.y = siteA.y;
  engine.step();
  const planted = engine.getObjectiveSnapshot()!.bomb!;
  assert.equal(planted.phase, 'planted');
  assert.equal(planted.siteLabel, 'A');

  // Wipe attackers — match must stay live while bomb is planted
  attacker.alive = false;
  const keepGoing = engine.step();
  assert.equal(keepGoing.winnerTeam, null, 'round must not end immediately when attackers die with planted bomb');

  // Keep defender away until fuse expires -> attacker detonates and wins
  let detonatedWin = false;
  const steps = Math.ceil((BOMB_FUSE_SECONDS + 3) * 60);
  for (let i = 0; i < steps; i++) {
    defender.x = map.width - 50;
    defender.y = map.height - 50;
    defender.hp = defender.maxHp;
    const r = engine.step();
    if (r.winnerTeam !== null) {
      assert.equal(r.winnerTeam, 0, 'attackers win on bomb detonation');
      detonatedWin = true;
      break;
    }
  }
  assert.equal(detonatedWin, true, 'bomb detonation must finish round for attackers');
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'detonated');
});

test('Demolition defender can defuse planted bomb to win', () => {
  const map = generateArenaMap('bunker', 1234, 2);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'rookie');
  engine.setMatchMode('demolition');
  engine.reset(map, 'dry', undefined, 'rookie');

  const attacker = engine.soldiers.find((s) => s.team === 0)!;
  const defender = engine.soldiers.find((s) => s.team === 1)!;
  engine.soldiers.forEach((s) => { s.alive = false; });
  attacker.alive = true;
  attacker.x = engine.getObjectiveSnapshot()!.bomb!.x;
  attacker.y = engine.getObjectiveSnapshot()!.bomb!.y;
  defender.alive = true;
  defender.x = map.width - 60;
  defender.y = map.height - 60;
  engine.step();

  const site = engine.getObjectiveSnapshot()!.bomb!.sites[0];
  attacker.x = site.x;
  attacker.y = site.y;
  engine.step();
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'planted');

  // Remove attacker and place defender directly on bomb
  attacker.alive = false;
  let defusedWin = false;
  const maxSteps = Math.ceil((BOMB_DEFUSE_SECONDS + 3) * 60);
  for (let i = 0; i < maxSteps; i++) {
    defender.x = site.x;
    defender.y = site.y;
    defender.hp = defender.maxHp;
    const r = engine.step();
    if (r.winnerTeam !== null) {
      assert.equal(r.winnerTeam, 1, 'defenders win when bomb is defused');
      defusedWin = true;
      break;
    }
  }
  assert.equal(defusedWin, true);
  assert.equal(engine.getObjectiveSnapshot()!.bomb!.phase, 'defused');
});

test('Tournament brackets build and auto-advance with BYEs for 2..6 teams until champion is crowned', () => {
  for (let teams = 2; teams <= 6; teams++) {
    let bracket = buildTournamentBracket(teams);
    assert.equal(bracket.totalTeams, teams);
    assert.equal(bracket.active, true);
    assert.ok(bracket.activeMatchId !== null, `teams=${teams} must have initial active match`);

    let guard = 0;
    while (bracket.active && bracket.activeMatchId && guard < 12) {
      guard++;
      const active = bracket.matches.find((m) => m.matchId === bracket.activeMatchId)!;
      assert.ok(active.teamA >= 0 && active.teamB >= 0, 'active match must have two real teams');
      bracket = advanceTournamentBracket(bracket, active.teamA);
    }

    assert.equal(bracket.active, false, `teams=${teams} should conclude tournament`);
    assert.equal(bracket.championTeam >= 0 && bracket.championTeam < teams, true);
    assert.equal(bracket.activeMatchId, null);
  }
});

test('computeLiveOdds blends pool and tactical state, computes trend, and locks on dominance or urgent bomb', () => {
  const map = generateArenaMap('bunker', 55);
  const evenSoldiers = [0, 1].flatMap((team) =>
    Array.from({ length: 5 }, () => ({
      team,
      alive: true,
      downed: false,
      hp: 100,
      maxHp: 100,
      armor: 50,
      weaponId: 'm4a1' as const,
    }))
  );
  const initial = computeLiveOdds({
    soldiers: evenSoldiers,
    teamCount: 2,
    pools: [100, 100],
    phase: 'RACING',
  });
  assert.equal(initial.locked, false);
  assert.equal(initial.teams.length, 2);
  assert.ok(Math.abs(initial.teams[0].odds - initial.teams[1].odds) < 0.05);

  // Team 1 loses most operators -> team 0 odds drop, team 1 odds rise
  const dominated = evenSoldiers.map((s, idx) =>
    s.team === 1 && idx > 5 ? { ...s, alive: false, hp: 0 } : s.team === 1 ? { ...s, hp: 10 } : s
  );
  const skewed = computeLiveOdds({
    soldiers: dominated,
    teamCount: 2,
    pools: [100, 100],
    previous: initial,
    phase: 'RACING',
  });
  assert.ok(skewed.teams[0].odds < initial.teams[0].odds);
  assert.ok(skewed.teams[1].odds > initial.teams[1].odds);
  assert.equal(skewed.teams[1].trend, 'up');

  // Lock triggers when maxProb >= 0.94 (e.g. team 1 wiped or heavy pool + tactical dominance)
  const wiped = evenSoldiers.map((s) => (s.team === 1 ? { ...s, alive: false, hp: 0 } : s));
  const decisive = computeLiveOdds({
    soldiers: wiped,
    teamCount: 2,
    pools: [900, 100],
    previous: skewed,
    phase: 'RACING',
  });
  assert.equal(decisive.locked, true, 'must lock when one team dominates strongly (maxProb >= 0.94)');

  // Bomb < 5s forces lock even when teams are equal
  const demoObj = createInitialObjectives('demolition', map, 2);
  demoObj.bomb!.phase = 'planted';
  demoObj.bomb!.timer = 3.5;
  const bombLocked = computeLiveOdds({
    soldiers: evenSoldiers,
    teamCount: 2,
    pools: [100, 100],
    objectives: demoObj,
    phase: 'RACING',
  });
  assert.equal(bombLocked.locked, true);
  assert.match(bombLocked.lockReason ?? '', /Bomba/i);
});

test('RoomManager places side bets and settles first_blood immediately without double deduction', () => {
  const dir = makeTempDir('evorace-sidebet-');
  const mgr = new RoomManager(
    path.join(dir, 'evo.json'),
    path.join(dir, 'econ.json'),
    path.join(dir, 'vault.json')
  );
  try {
    const getCredits = (c: typeof client) => (mgr as any).getClientCredits(c) as number;
    const { ws, sent } = makeFakeWs();
    const client = mgr.registerConnection(ws);
    mgr.authenticateGuest(client, 'SideBettor');
    const startCredits = getCredits(client);

    mgr.placeSideBet(client, 'first_blood', '0', 100);
    assert.equal(getCredits(client), startCredits - 100);

    const fbRoom = (mgr as unknown as { rooms: Map<string, any> }).rooms.get(client.roomCode);
    assert.ok(fbRoom);
    assert.equal(fbRoom.sideBets.size, 1);

    // Reject invalid selection / amount below minimum
    mgr.placeSideBet(client, 'first_blood', '99', 100);
    assert.equal(fbRoom.sideBets.size, 1, 'invalid selection side bet should be rejected');
    mgr.placeSideBet(client, 'first_blood', '0', 5);
    assert.equal(fbRoom.sideBets.size, 1, 'below-minimum side bet should be rejected');

    // Trigger first blood settlement for team 0
    (mgr as any).settleFirstBloodSideBets(fbRoom, 0);
    const settledBet = Array.from(fbRoom.sideBets.values())[0] as any;
    assert.equal(settledBet.status, 'won');
    assert.ok(getCredits(client) > startCredits - 100, 'winner payout must credit user');

    // Calling again must be idempotent
    const creditsAfterSettle = getCredits(client);
    (mgr as any).settleFirstBloodSideBets(fbRoom, 0);
    assert.equal(getCredits(client), creditsAfterSettle);
    assert.ok(sent.some((m) => m.type === 'room:state'));
  } finally {
    mgr.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EconomyStore missions and achievements reset daily by YYYY-MM-DD and block double claims', () => {
  const dir = makeTempDir('evorace-prog-');
  try {
    const store = new EconomyStore(path.join(dir, 'econ.json'));
    const g = store.getOrCreateGuest('guest_prog_1', 'Tester');
    const day1 = Date.UTC(2026, 11, 20, 12, 0, 0);
    const day2 = Date.UTC(2026, 11, 21, 12, 0, 0);

    store.recordProgressionEvent(true, g.sessionId, 'bet_placed', 1, day1);
    store.recordProgressionEvent(true, g.sessionId, 'bet_placed', 1, day1);
    const snap1 = store.getProgression(true, g.sessionId, day1);
    const betMission = snap1.missions.find((m) => m.id === 'daily_bets_2')!;
    assert.equal(betMission.status, 'claimable');

    const startCredits = store.getCredits(true, g.sessionId);
    const claim1 = store.claimMission(true, g.sessionId, 'daily_bets_2', day1);
    assert.equal(claim1.ok, true);
    if (claim1.ok) {
      assert.equal(claim1.credits, startCredits + betMission.rewardCredits);
    }

    const claim2 = store.claimMission(true, g.sessionId, 'daily_bets_2', day1);
    assert.equal(claim2.ok, false, 'double claim on same mission must fail');

    // Achievement persists across day change
    store.recordProgressionEvent(true, g.sessionId, 'custom_squad_saved', 1, day1);
    store.recordProgressionEvent(true, g.sessionId, 'custom_squad_saved', 1, day2);
    const snap2 = store.getProgression(true, g.sessionId, day2);
    assert.notEqual(snap2.dayKey, snap1.dayKey);
    assert.equal(snap2.missions.find((m) => m.id === 'daily_bets_2')!.progress, 0, 'daily mission resets next day');
    assert.equal(snap2.achievements.find((a) => a.id === 'ach_customizer')!.unlocked, true, 'achievement persists across days');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('GenerationVaultStore seeds rookie_gen_1, recovers from corrupt JSON, caps at 20, and RoomManager duels restore state', () => {
  const dir = makeTempDir('evorace-vault-');
  try {
    const vaultPath = path.join(dir, 'vault.json');
    fs.writeFileSync(vaultPath, '{invalid json', 'utf8');

    const vault = new GenerationVaultStore(vaultPath);
    const initialList = vault.listSummaries();
    assert.equal(initialList.length, 1);
    assert.equal(initialList[0].id, 'rookie_gen_1');

    const sampleBrains = Array.from({ length: 5 }, (_, i) => new ArenaBrain(SQUAD_ROLE_PATTERN[i], undefined, true));
    for (let g = 2; g <= 26; g++) {
      vault.recordSnapshot({
        generation: g,
        bestFitness: g * 10,
        avgFitness: g * 6,
        mutationRatePct: 12,
        brains: sampleBrains,
        source: 'milestone',
      });
    }
    const capped = vault.listSummaries();
    assert.equal(capped.length, 20, 'vault must cap at 20 snapshots');
    assert.equal(capped.some((s) => s.id === 'rookie_gen_1'), true, 'rookie_gen_1 must stay pinned');

    // RoomManager isolated duel restores preDuelTeamCount
    const mgr = new RoomManager(
      path.join(dir, 'evo.json'),
      path.join(dir, 'econ.json'),
      vaultPath
    );
    try {
      const { ws } = makeFakeWs();
      const client = mgr.registerConnection(ws);
      mgr.authenticateGuest(client, 'DuelHost');
      mgr.createPrivateRoom(client, {
        arenaMapKey: 'bunker',
        arenaSubMode: 'rookie',
        weather: 'dry',
        teamCount: 4,
      });
      const room = (mgr as any).rooms.get(client.roomCode);
      assert.equal(room.teamCount, 4);

      const list = mgr.getGenerationVault().listSummaries();
      mgr.startGenerationDuel(client, list[0].id, list[list.length - 1].id);
      assert.equal(room.duelConfig?.active, true);
      assert.equal(room.teamCount, 2, 'duel must temporarily switch to 2 teams');

      mgr.stopGenerationDuel(client);
      assert.equal(room.duelConfig, null);
      assert.equal(room.teamCount, 4, 'stopping duel must restore preDuelTeamCount');
    } finally {
      mgr.stop();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ArenaNavGrid.getInfluenceHeatmap quantizes to 0..100 and ArenaPhysicsEngine exports AI blackboard telemetry', () => {
  const map = generateArenaMap('bunker', 777, 3);
  const grid = new ArenaNavGrid(map);
  grid.stampInfluence(map.width * 0.5, map.height * 0.5, 160, 5);
  const hm = grid.getInfluenceHeatmap(20, 13);
  assert.equal(hm.cols, 20);
  assert.equal(hm.rows, 13);
  assert.equal(hm.heat.length, 20 * 13);
  assert.ok(hm.heat.every((v) => v >= 0 && v <= 100 && Number.isInteger(v)));
  const expectedPeak = Math.min(100, Math.round((grid.getInfluenceAt(map.width * 0.5, map.height * 0.5) / 12) * 100));
  assert.ok(expectedPeak > 0, 'stamped center cell should have positive heat');
  assert.ok(Math.max(...hm.heat) >= expectedPeak, `heatmap peak should be at least quantized center heat (${expectedPeak})`);

  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'rookie');
  engine.reset(map, 'dry', undefined, 'rookie');
  engine.step();
  const overlay = engine.getAiTelemetryOverlay();
  assert.equal(overlay.cols, 20);
  assert.equal(overlay.rows, 13);
  assert.equal(overlay.heat.length, 260);
  assert.equal(overlay.blackboards.length, 3);
});

test('sanitizeSquadCustomProfile validates fields and ArenaPhysicsEngine applies slot weapon/ammo overrides', () => {
  const chosenColor = SQUAD_COLOR_PALETTE[3];
  const sanitized = sanitizeSquadCustomProfile(
    {
      name: '  Fuerza Delta <script> XXXXXXXXXXXX  ',
      color: chosenColor.color,
      slots: [
        { weaponId: 'barrett', ammoType: 'ap' },
        { weaponId: 'invalid_gun' as any, ammoType: 'laser' as any },
      ],
    },
    1
  );
  assert.equal(sanitized.index, 1);
  assert.ok((sanitized.name?.length ?? 0) <= 18);
  assert.ok(!sanitized.name?.includes('<'));
  assert.equal(sanitized.color, chosenColor.color);
  assert.equal(sanitized.accent, chosenColor.accent);
  assert.equal(sanitized.slots?.[0].weaponId, 'barrett');
  assert.equal(sanitized.slots?.[0].ammoType, 'ap');
  assert.equal(sanitized.slots?.[1].weaponId, undefined);
  assert.equal(sanitized.slots?.[1].ammoType, undefined);

  const map = generateArenaMap('bunker', 101, 2);
  const engine = new ArenaPhysicsEngine(map, 'dry', undefined, 'rookie');
  engine.setSquadProfiles([sanitized]);
  engine.reset(map, 'dry', undefined, 'rookie');
  const slot0Team1 = engine.soldiers.find((s) => s.team === 1 && s.id % 5 === 0)!;
  assert.equal(slot0Team1.weaponId, 'barrett');
  assert.equal(slot0Team1.ammoType, 'ap');
});
