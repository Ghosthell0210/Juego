import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type WebSocket from 'ws';
import {
  SQUAD_COLOR_PALETTE,
  WEAPON_CATALOG,
  WEAPON_CLASS_SHORT_ES,
  sanitizeSquadCustomProfile,
  type AmmoType,
  type MatchMode,
  type WeaponClass,
  type WeaponId,
} from '../shared/types.ts';
import { WsRateLimiter, isOriginAllowed, parseAllowedOrigins } from '../server.ts';
import { RoomManager } from './rooms.ts';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'evorace-rm-'));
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

function withRoomManager(fn: (rm: RoomManager, dir: string) => void) {
  const dir = makeTempDir();
  const rm = new RoomManager(
    path.join(dir, 'evo.json'),
    path.join(dir, 'econ.json'),
    path.join(dir, 'vault.json')
  );
  try {
    fn(rm, dir);
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ===== 1) WsRateLimiter security tests =====
const RATE_LIMITS: Array<[number, number]> = [
  [1, 1000],
  [5, 1000],
  [10, 2000],
  [45, 2000],
];
for (const [maxMsg, winMs] of RATE_LIMITS) {
  test(`WsRateLimiter allows exactly ${maxMsg} msgs in ${winMs}ms then blocks and recovers`, () => {
    const rl = new WsRateLimiter(maxMsg, winMs);
    const t0 = 10_000;
    for (let i = 0; i < maxMsg; i++) {
      assert.equal(rl.allow(t0 + i).allowed, true);
    }
    const blocked1 = rl.allow(t0 + maxMsg);
    assert.equal(blocked1.allowed, false);
    assert.equal(blocked1.shouldWarn, true);
    const blocked2 = rl.allow(t0 + maxMsg + 50);
    assert.equal(blocked2.allowed, false);
    assert.equal(blocked2.shouldWarn, false);
    // After window expires, allowed again
    assert.equal(rl.allow(t0 + winMs + maxMsg + 10).allowed, true);
  });
}

// ===== 2) CORS / Origin allowlist security matrix =====
const ORIGIN_CASES: Array<{ origin: string | undefined; raw: string; allowed: boolean; label: string }> = [
  { origin: undefined, raw: '', allowed: true, label: 'native client no Origin' },
  { origin: 'http://localhost:3000', raw: '', allowed: true, label: 'default localhost:3000' },
  { origin: 'http://localhost:3000/', raw: '', allowed: true, label: 'trailing slash normalized' },
  { origin: 'http://127.0.0.1:3000', raw: '', allowed: true, label: 'default 127.0.0.1:3000' },
  { origin: 'http://localhost:5173', raw: '', allowed: true, label: 'default vite 5173' },
  { origin: 'http://127.0.0.1:5173', raw: '', allowed: true, label: 'default 127.0.0.1:5173' },
  { origin: 'https://evil.example.com', raw: '', allowed: false, label: 'unknown origin blocked' },
  { origin: 'https://localhost:3000', raw: '', allowed: false, label: 'scheme mismatch blocked' },
  { origin: 'http://localhost:3000.evil.com', raw: '', allowed: false, label: 'spoofed subdomain blocked' },
  { origin: 'null', raw: '', allowed: false, label: 'null origin string blocked' },
  { origin: 'https://app.evorace.gg', raw: ' https://app.evorace.gg/ , https://api.evorace.gg ', allowed: true, label: 'custom trimmed origin' },
  { origin: 'https://api.evorace.gg/', raw: 'https://app.evorace.gg,https://api.evorace.gg', allowed: true, label: 'second custom origin trailing slash' },
  { origin: 'https://other.evorace.gg', raw: 'https://app.evorace.gg,,,', allowed: false, label: 'empty segments ignored' },
  { origin: 'javascript:alert(1)', raw: '', allowed: false, label: 'javascript scheme blocked' },
];
for (const c of ORIGIN_CASES) {
  test(`isOriginAllowed: ${c.label}`, () => {
    const allowlist = parseAllowedOrigins(c.raw);
    assert.equal(isOriginAllowed(c.origin, allowlist), c.allowed);
  });
}

// ===== 3) sanitizeSquadCustomProfile XSS, palette & loadout matrix =====
const BAD_NAMES: Array<[string, string]> = [
  ['<script>alert(1)</script>', 'scriptalert1script'],
  ['Alpha!!!???@@@', 'Alpha'],
  ['   Delta Force   ', 'Delta Force'],
  ['Águilas Ñoñas', 'Águilas Ñoñas'],
  ['A'.repeat(40), 'A'.repeat(18)],
  ['Equipo-99_Pro', 'Equipo-99_Pro'],
  ['!!!', ''],
];
for (let i = 0; i < BAD_NAMES.length; i++) {
  const [raw, expected] = BAD_NAMES[i];
  test(`sanitizeSquadCustomProfile name sanitization #${i}`, () => {
    const out = sanitizeSquadCustomProfile({ name: raw }, 0);
    assert.equal(out.name ?? '', expected);
    assert.ok((out.name?.length ?? 0) <= 18);
  });
}

for (const idx of [-5, -1, 0, 1, 2, 3, 4, 5, 6, 99]) {
  test(`sanitizeSquadCustomProfile clamps squad index ${idx}`, () => {
    const out = sanitizeSquadCustomProfile({ name: 'Test' }, idx);
    assert.ok(out.index >= 0 && out.index <= 5);
  });
}

for (const colorObj of SQUAD_COLOR_PALETTE) {
  test(`sanitizeSquadCustomProfile accepts palette color ${colorObj.id} (case-insensitive)`, () => {
    const out = sanitizeSquadCustomProfile({ color: colorObj.color.toLowerCase() }, 2);
    assert.equal(out.color, colorObj.color);
    assert.equal(out.accent, colorObj.accent);
  });
}

for (const badColor of ['#000000', '#FF00FF', 'red', 'url(evil)', '']) {
  test(`sanitizeSquadCustomProfile rejects non-palette color '${badColor}'`, () => {
    const out = sanitizeSquadCustomProfile({ color: badColor }, 0);
    assert.equal(out.color, undefined);
    assert.equal(out.accent, undefined);
  });
}

for (const ammo of ['fmj', 'ap', 'jhp', 'tracer', 'explosive', ''] as string[]) {
  test(`sanitizeSquadCustomProfile ammo validation '${ammo}'`, () => {
    const out = sanitizeSquadCustomProfile({ slots: [{ ammoType: ammo as AmmoType }] }, 0);
    const valid = ammo === 'fmj' || ammo === 'ap' || ammo === 'jhp';
    assert.equal(out.slots?.[0].ammoType, valid ? ammo : undefined);
  });
}

test('sanitizeSquadCustomProfile caps slots array at 5 and handles non-object entries', () => {
  const out = sanitizeSquadCustomProfile(
    {
      slots: [
        { weaponId: 'm4a1', ammoType: 'ap' },
        null as any,
        { weaponId: 'fake_gun' as WeaponId },
        { weaponId: 'awm', ammoType: 'jhp' },
        { weaponId: 'm870', ammoType: 'fmj' },
        { weaponId: 'barrett', ammoType: 'ap' },
        { weaponId: 'p90', ammoType: 'ap' },
      ],
    },
    0
  );
  assert.equal(out.slots?.length, 5);
  assert.equal(out.slots?.[0].weaponId, 'm4a1');
  assert.equal(out.slots?.[1].weaponId, undefined);
  assert.equal(out.slots?.[2].weaponId, undefined);
  assert.equal(out.slots?.[4].weaponId, 'm870');
});

// ===== 4) RoomManager betting & side-bet market guards =====
const INVALID_CAR_INDICES = [-5, -1, 3, 10, 1.5, NaN, Infinity];
for (const idx of INVALID_CAR_INDICES) {
  test(`RoomManager.placeBet rejects invalid carIndex=${String(idx)}`, () => {
    withRoomManager((rm) => {
      const { ws } = makeFakeWs();
      const c = rm.registerConnection(ws);
      rm.authenticateGuest(c, 'GuardTester', 'guard_sess_001');
      rm.placeBet(c, idx, 100);
      assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), 1000);
    });
  });
}

const INVALID_AMOUNTS = [-100, 0, 5, 9, NaN, Infinity, 9999999];
for (const amt of INVALID_AMOUNTS) {
  test(`RoomManager.placeBet rejects invalid amount=${String(amt)}`, () => {
    withRoomManager((rm) => {
      const { ws } = makeFakeWs();
      const c = rm.registerConnection(ws);
      rm.authenticateGuest(c, 'AmtTester', 'amt_sess_001');
      rm.placeBet(c, 0, amt);
      assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), 1000);
    });
  });
}

// Side bets across ALL 10 winning_weapon_class selections
for (const wc of Object.keys(WEAPON_CLASS_SHORT_ES) as WeaponClass[]) {
  test(`RoomManager.placeSideBet accepts winning_weapon_class='${wc}'`, () => {
    withRoomManager((rm) => {
      const { ws } = makeFakeWs();
      const c = rm.registerConnection(ws);
      rm.authenticateGuest(c, 'ClassBettor', `cls_sess_${wc}`);
      rm.placeSideBet(c, 'winning_weapon_class', wc, 50);
      assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), 950);
      const room = (rm as any).rooms.get(c.roomCode);
      const sb = Array.from(room.sideBets.values())[0] as any;
      assert.equal(sb.market, 'winning_weapon_class');
      assert.equal(sb.selection, wc);
      assert.equal(sb.selectionLabel, WEAPON_CLASS_SHORT_ES[wc]);
    });
  });
}

test('RoomManager.placeSideBet supports MVP market and triggers high_roller achievement at >=500', () => {
  withRoomManager((rm) => {
    const { ws } = makeFakeWs();
    const c = rm.registerConnection(ws);
    rm.authenticateGuest(c, 'MvpBettor', 'mvp_sess_001');
    const room = (rm as any).rooms.get(c.roomCode);
    const solId = room.arenaEngine.soldiers[0].id;
    rm.placeSideBet(c, 'mvp', String(solId), 500);
    assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), 500);
    const prog = rm.getEconomyStore().getProgression(true, c.guestSessionId!);
    assert.equal(prog.achievements.find((a) => a.id === 'ach_high_roller')!.unlocked, true);
  });
});

test('RoomManager.placeSideBet rejects unauthenticated, invalid weapon class, invalid MVP id, and insufficient credits', () => {
  withRoomManager((rm) => {
    const { ws } = makeFakeWs();
    const anon = rm.registerConnection(ws);
    rm.placeSideBet(anon, 'first_blood', '0', 50);

    const { ws: ws2 } = makeFakeWs();
    const c = rm.registerConnection(ws2);
    rm.authenticateGuest(c, 'Valid', 'valid_sb_001');
    rm.placeSideBet(c, 'winning_weapon_class', 'plasma_rifle', 50);
    rm.placeSideBet(c, 'mvp', '999999', 50);
    rm.placeSideBet(c, 'first_blood', '0', 5000);
    const room = (rm as any).rooms.get(c.roomCode);
    assert.equal(room.sideBets.size, 0);
    assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), 1000);
  });
});

test('RoomManager.settleEndOfMatchSideBets settles MVP and winning_weapon_class idempotently', () => {
  withRoomManager((rm) => {
    const { ws } = makeFakeWs();
    const c = rm.registerConnection(ws);
    rm.authenticateGuest(c, 'EndSettle', 'end_sb_001');
    const room = (rm as any).rooms.get(c.roomCode);
    const star = room.arenaEngine.soldiers[0];
    star.fitness = 99999;
    const starClass = WEAPON_CATALOG[star.weaponId].weaponClass;
    rm.placeSideBet(c, 'mvp', String(star.id), 100);
    rm.placeSideBet(c, 'winning_weapon_class', starClass, 100);
    const preSettle = rm.getEconomyStore().getCredits(true, c.guestSessionId!);

    (rm as any).settleEndOfMatchSideBets(room);
    const afterFirst = rm.getEconomyStore().getCredits(true, c.guestSessionId!);
    assert.ok(afterFirst > preSettle);

    (rm as any).settleEndOfMatchSideBets(room);
    assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), afterFirst);
  });
});

// ===== 5) Match modes, squad customization, vault, duels, AI overlay & progression via RoomManager =====
for (const mode of ['elimination', 'domination', 'demolition', 'tournament'] as MatchMode[]) {
  test(`RoomManager.setMatchMode('${mode}') configures private room cleanly`, () => {
    withRoomManager((rm) => {
      const { ws } = makeFakeWs();
      const c = rm.registerConnection(ws);
      rm.authenticateGuest(c, 'ModeHost', `mode_sess_${mode}`);
      rm.createPrivateRoom(c, { teamCount: 4, arenaMapKey: 'bunker' });
      rm.setMatchMode(c, mode);
      const room = (rm as any).rooms.get(c.roomCode);
      assert.equal(room.matchMode, mode);
      if (mode === 'demolition') {
        assert.equal(room.teamCount, 2);
      }
      if (mode === 'tournament') {
        assert.ok(room.tournament !== null && room.tournament.active === true);
      }
    });
  });
}

test('RoomManager squad profile update/reset updates room state & progression and blocks non-host in private room', () => {
  withRoomManager((rm) => {
    const { ws: w1 } = makeFakeWs();
    const { ws: w2 } = makeFakeWs();
    const host = rm.registerConnection(w1);
    const guest = rm.registerConnection(w2);
    rm.authenticateGuest(host, 'Host', 'sq_host_001');
    rm.authenticateGuest(guest, 'Guest', 'sq_guest_001');
    rm.createPrivateRoom(host, { teamCount: 3 });
    rm.joinRoom(guest, host.roomCode);

    // Non-host rejected
    rm.setSquadProfile(guest, { index: 0, name: 'Hijack' });
    const room = (rm as any).rooms.get(host.roomCode);
    assert.equal(room.squadProfiles.length, 0);

    // Host succeeds
    rm.setSquadProfile(host, { index: 0, name: 'Titanes <x>', color: SQUAD_COLOR_PALETTE[4].color });
    assert.equal(room.squadProfiles.length, 1);
    assert.equal(room.squadProfiles[0].name, 'Titanes x');

    rm.resetSquadProfiles(host);
    assert.equal(room.squadProfiles.length, 0);
  });
});

test('RoomManager vault save, duel start/stop, missing snapshot guard, and AI overlay subscription', () => {
  withRoomManager((rm) => {
    const { ws, sent } = makeFakeWs();
    const c = rm.registerConnection(ws);
    rm.authenticateGuest(c, 'LabHost', 'lab_host_001');
    rm.createPrivateRoom(c, { teamCount: 3 });
    const room = (rm as any).rooms.get(c.roomCode);

    rm.saveGenerationSnapshot(c, 'Mi Snapshot Custom');
    const summaries = rm.getGenerationVault().listSummaries();
    assert.ok(summaries.some((s) => s.label === 'Mi Snapshot Custom'));

    rm.startGenerationDuel(c, 'rookie_gen_1', 'does_not_exist');
    assert.equal(room.duelConfig, null);

    rm.setAiOverlaySubscription(c, true);
    assert.equal(room.aiOverlaySubscribers.has(c.clientId), true);
    assert.ok(sent.some((m) => m.type === 'arena:ai_overlay'));

    rm.setAiOverlaySubscription(c, false);
    assert.equal(room.aiOverlaySubscribers.has(c.clientId), false);
  });
});

test('RoomManager claimMission, claimAchievement, sendProgression & logout flow', () => {
  withRoomManager((rm) => {
    const { ws, sent } = makeFakeWs();
    const c = rm.registerConnection(ws);
    rm.authenticateGuest(c, 'ProgUser', 'prog_rm_001');
    rm.placeBet(c, 0, 50);
    rm.placeBet(c, 1, 50);
    rm.sendProgression(c);
    assert.ok(sent.some((m) => m.type === 'user:progression'));

    rm.claimMission(c, 'daily_bets_2');
    assert.equal(rm.getEconomyStore().getCredits(true, c.guestSessionId!), 1000 - 50 + 180);

    rm.claimAchievement(c, 'ach_high_roller');
    rm.logout(c);
    assert.equal(c.authenticated, false);
  });
});

test('RoomManager Google auth, getAuthenticatedEconomyData, getPublicSummary, and disconnect host promotion', () => {
  withRoomManager((rm) => {
    const { ws: w1 } = makeFakeWs();
    const { ws: w2 } = makeFakeWs();
    const c1 = rm.registerConnection(w1);
    const c2 = rm.registerConnection(w2);
    rm.authenticateGoogle(c1, 'uid_1', 'Alpha', 'https://example.com/1.png');
    rm.authenticateGuest(c2, 'Beta', 'beta_001');
    rm.createPrivateRoom(c1, { teamCount: 2 });
    const code = c1.roomCode;
    rm.joinRoom(c2, code);

    const summary = rm.getPublicSummary();
    assert.ok(summary !== null && typeof summary === 'object');
    const econ = rm.getAuthenticatedEconomyData('uid_1');
    assert.ok(econ !== null && typeof econ === 'object');

    rm.removeConnection(c1.clientId);
    const room = (rm as any).rooms.get(code);
    assert.equal(room.hostClientId, c2.clientId);

    rm.removeConnection(c2.clientId);
    assert.equal((rm as any).rooms.has(code), false, 'empty private room should be cleaned up');
  });
});

// Verify compact protocol handles all 28 weapons in arena:soldiers_init
for (const wid of Object.keys(WEAPON_CATALOG) as WeaponId[]) {
  test(`RoomManager soldiers_init encodes weaponId='${wid}' faithfully`, () => {
    withRoomManager((rm) => {
      const { ws, sent } = makeFakeWs();
      const c = rm.registerConnection(ws);
      rm.authenticateGuest(c, 'Proto', `proto_${wid}`);
      rm.createPrivateRoom(c, { teamCount: 2 });
      const room = (rm as any).rooms.get(c.roomCode);
      room.arenaEngine.soldiers[0].weaponId = wid;
      sent.length = 0;
      (rm as any).unicastSoldiersInit(c, room);
      const initMsg = sent.find((m) => m.type === 'arena:soldiers_init') as any;
      assert.ok(initMsg, 'must send arena:soldiers_init');
      assert.ok(JSON.stringify(initMsg).includes(wid), `soldiers_init must include weaponId ${wid}`);
    });
  });
}
