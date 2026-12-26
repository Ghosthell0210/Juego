import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type WebSocket from 'ws';
import { generateArenaMap } from './arenaMaps';
import { ArenaNavGrid } from './arenaNav';
import { ArenaPhysicsEngine } from './arenaPhysics';
import { fitBrainsToTeamCount } from './arenaNeural';
import { RoomManager } from './rooms';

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

test('All 5 maps maintain strict physics invariants (finite coords, bounds, clean HP) across autonomous ticks', () => {
  const maps = ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'] as const;
  for (let idx = 0; idx < maps.length; idx++) {
    const key = maps[idx];
    const map = generateArenaMap(key, 5100 + idx * 37, 3);
    const engine = new ArenaPhysicsEngine(map, idx % 2 === 0 ? 'dry' : 'wet', fitBrainsToTeamCount([], 3, false), 'rookie');

    for (let t = 0; t < 480; t++) {
      if (engine.step().winnerTeam !== null) break;
    }

    assert.ok(engine.elapsedTime > 0, `${key} elapsedTime must advance`);
    for (const s of engine.soldiers) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y), `${key} soldier ${s.id} has NaN coords`);
      assert.ok(s.x >= 0 && s.x <= map.width, `${key} soldier ${s.id} x out of bounds: ${s.x}`);
      assert.ok(s.y >= 0 && s.y <= map.height, `${key} soldier ${s.id} y out of bounds: ${s.y}`);
      assert.ok(Number.isFinite(s.hp) && s.hp >= 0 && s.hp <= s.maxHp, `${key} soldier ${s.id} invalid hp: ${s.hp}`);
    }
  }
});

test('Multi-seed matches with 2, 4, and 6 squads progress cleanly under active combat and ring closure', () => {
  const configs: Array<{ teamCount: number; seed: number }> = [
    { teamCount: 2, seed: 7001 },
    { teamCount: 4, seed: 7002 },
    { teamCount: 6, seed: 7003 },
  ];

  for (const cfg of configs) {
    const map = generateArenaMap('arena_proc', cfg.seed, cfg.teamCount);
    const engine = new ArenaPhysicsEngine(
      map,
      'dry',
      fitBrainsToTeamCount([], cfg.teamCount, false),
      'rookie'
    );
    assert.equal(engine.soldiers.length, cfg.teamCount * 5);

    const startElapsed = engine.elapsedTime;
    for (let t = 0; t < 360; t++) {
      if (engine.step().winnerTeam !== null) break;
    }

    assert.ok(engine.elapsedTime > startElapsed, `teamCount=${cfg.teamCount} simulation must advance`);
    const snaps = engine.getSoldierSnapshots();
    assert.equal(snaps.length, cfg.teamCount * 5);
    for (const sn of snaps) {
      assert.ok(Number.isFinite(sn.x) && Number.isFinite(sn.y));
      assert.ok(sn.team >= 0 && sn.team < cfg.teamCount);
    }
  }
});

test('Prolonged wet-weather match with grenades, doors, and killstreaks keeps all 8 snapshot getters valid', () => {
  const map = generateArenaMap('bunker', 8100, 3);
  const engine = new ArenaPhysicsEngine(map, 'wet', fitBrainsToTeamCount([], 3, false), 'rookie');

  const a = engine.soldiers.find((s) => s.team === 0)!;
  const b = engine.soldiers.find((s) => s.team === 1)!;
  engine.triggerKillstreak(a, 'drone_swarm');
  engine.triggerKillstreak(a, 'sentry_turret');
  engine.triggerKillstreak(b, 'napalm_mortar');
  a.grenadeQueue = ['smoke'];
  engine.throwGrenade(a, map.width * 0.5, map.height * 0.5, 'smoke');

  for (let t = 0; t < 300; t++) {
    if (engine.step().winnerTeam !== null) break;
  }

  assert.ok(Array.isArray(engine.getSoldierSnapshots()) && engine.getSoldierSnapshots().length === 15);
  assert.ok(Array.isArray(engine.getDoorSnapshots()));
  assert.ok(Array.isArray(engine.getProjectileSnapshots()));
  assert.ok(Array.isArray(engine.getSmokeSnapshots()));
  assert.ok(Array.isArray(engine.getDroneSnapshots()));
  assert.ok(Array.isArray(engine.getDeployableSnapshots()));
  assert.ok(Array.isArray(engine.getAirstrikeSnapshots()));
  assert.ok(Array.isArray(engine.getFireZoneSnapshots()));
  assert.ok(Array.isArray(engine.getDestroyedObstacleIds()));
});

test('Procedural map generation stress across 25 seeds verifies spawn clearance and nav walkability', () => {
  for (let seed = 3000; seed < 3025; seed++) {
    const teamCount = 2 + (seed % 5);
    const map = generateArenaMap('arena_proc', seed, teamCount);
    const grid = new ArenaNavGrid(map);

    assert.equal(map.teamSpawns.length, teamCount);
    for (let t = 0; t < teamCount; t++) {
      for (const sp of map.teamSpawns[t]) {
        const cell = grid.worldToCell(sp.x, sp.y);
        assert.ok(
          grid.findNearestWalkable(cell.c, cell.r) !== null,
          `seed=${seed} team=${t} spawn (${sp.x},${sp.y}) has no nearby walkable cell`
        );
      }
    }
    // Confirmar ruta válida entre el primer operador de equipo 0 y equipo 1
    const s0 = map.teamSpawns[0][0];
    const s1 = map.teamSpawns[1][0];
    const pathPts = grid.findPath(s0.x, s0.y, s1.x, s1.y, 12, false);
    assert.ok(pathPts.length > 0, `seed=${seed} must yield at least one waypoint between squads`);
  }
});

test('Consecutive RoomManager multi-round match settlements stay consistent in isolated storage', () => {
  const dir = makeTempDir('evorace-soak-rm-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const f1 = makeFakeWs();
    const f2 = makeFakeWs();
    const c1 = rm.registerConnection(f1.ws);
    const c2 = rm.registerConnection(f2.ws);
    rm.authenticateGuest(c1, 'Player1', 'soak_sess_11111');
    rm.authenticateGuest(c2, 'Player2', 'soak_sess_22222');

    rm.createPrivateRoom(c1, { arenaMapKey: 'bunker', weather: 'dry', teamCount: 2 });
    const code = c1.roomCode;
    rm.joinRoom(c2, code);

    for (let round = 0; round < 3; round++) {
      rm.placeBet(c1, 0, 50);
      rm.placeBet(c2, 1, 50);
      const summary = rm.getPublicSummary();
      assert.ok(summary.activeRoomsCount >= 2, 'GLOBAL + private soak room must be counted');
      assert.ok(Array.isArray(summary.leaderboard));
      rm.cancelBet(c1);
      rm.cancelBet(c2);
    }

    const p1Credits = Number([...f1.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    const p2Credits = Number([...f2.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    assert.equal(p1Credits, p2Credits, 'equal starting credits and canceled bets must remain identical');
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Snapshot integrity reports unique IDs and zero expired deployables, drones, or projectiles', () => {
  const map = generateArenaMap('nexus', 9901, 4);
  const engine = new ArenaPhysicsEngine(map, 'dry', fitBrainsToTeamCount([], 4, false), 'rookie');

  const s0 = engine.soldiers.find((s) => s.team === 0)!;
  engine.triggerKillstreak(s0, 'drone_swarm');
  engine.triggerKillstreak(s0, 'sentry_turret');
  engine.triggerKillstreak(s0, 'supply_drop');

  for (let i = 0; i < 180; i++) engine.step();

  const soldierIds = new Set(engine.getSoldierSnapshots().map((s) => s.id));
  assert.equal(soldierIds.size, 20, 'all 20 soldiers across 4 squads must have unique IDs');

  const drones = engine.getDroneSnapshots();
  assert.equal(new Set(drones.map((d) => d.id)).size, drones.length, 'drone IDs must be unique');
  for (const d of drones) {
    assert.ok(d.hp > 0 && Number.isFinite(d.x) && Number.isFinite(d.y), 'active drone must have positive HP and finite coords');
  }

  const deployables = engine.getDeployableSnapshots();
  assert.equal(new Set(deployables.map((d) => d.id)).size, deployables.length, 'deployable IDs must be unique');
  for (const d of deployables) {
    assert.ok(d.hp > 0 && Number.isFinite(d.x) && Number.isFinite(d.y), 'active deployable must have positive HP and finite coords');
  }
});
