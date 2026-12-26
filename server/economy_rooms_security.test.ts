import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type WebSocket from 'ws';
import { EconomyStore } from './economyStore';
import { RoomManager } from './rooms';
import { WsRateLimiter, isOriginAllowed, parseAllowedOrigins } from '../server';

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

test('EconomyStore enforces idempotent match settlement and prevents double payout', () => {
  const dir = makeTempDir('evorace-econ-idem-');
  try {
    const store = new EconomyStore(path.join(dir, 'economy.json'));
    const guest = store.getOrCreateGuest('guest_sess_1111', 'Alice');
    store.adjustCredits(true, guest.sessionId, -100);

    const params = {
      matchId: 'match-idem-1',
      roomCode: 'GLOBAL',
      gameMode: 'arena' as const,
      trackKey: 'bunker' as const,
      trackSeed: 42,
      weather: 'dry' as const,
      winnerCarIndex: 0,
      winnerCarName: 'ALPHA',
      generationReached: 2,
      finishTimeMs: 12000,
      rolloverIn: 0,
      bets: [
        {
          participantKey: `g:${guest.sessionId}`,
          clientId: 'c1',
          uid: null,
          guestSessionId: guest.sessionId,
          displayName: 'Alice',
          isGuest: true,
          carIndex: 0,
          amount: 100,
        },
      ],
    };

    const first = store.settleMatchIdempotent(params);
    assert.ok(first !== null, 'first settlement must succeed');
    const creditsAfterFirst = store.getCredits(true, guest.sessionId);

    const second = store.settleMatchIdempotent(params);
    assert.equal(second, null, 'duplicate matchId settlement must be rejected');
    assert.equal(store.getCredits(true, guest.sessionId), creditsAfterFirst, 'credits must not change on duplicate settle');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EconomyStore rolls over entire pot when no bettor picks the winning squad', () => {
  const dir = makeTempDir('evorace-econ-roll-');
  try {
    const store = new EconomyStore(path.join(dir, 'economy.json'));
    const guest = store.getOrCreateGuest('guest_sess_2222', 'Bob');
    const result = store.settleMatchIdempotent({
      matchId: 'match-roll-1',
      roomCode: 'GLOBAL',
      gameMode: 'arena',
      trackKey: 'ruins',
      trackSeed: 12,
      weather: 'wet',
      winnerCarIndex: 2,
      winnerCarName: 'CHARLIE',
      generationReached: 3,
      finishTimeMs: 15000,
      rolloverIn: 250,
      bets: [
        {
          participantKey: `g:${guest.sessionId}`,
          clientId: 'c1',
          uid: null,
          guestSessionId: guest.sessionId,
          displayName: 'Bob',
          isGuest: true,
          carIndex: 0,
          amount: 150,
        },
      ],
    });
    assert.ok(result !== null);
    assert.equal(result.rolloverOut, 400, 'rolloverOut must carry rolloverIn (250) + losing stake (150)');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EconomyStore caps stored matches/bets and sorts leaderboard by netProfit', () => {
  const dir = makeTempDir('evorace-econ-cap-');
  try {
    const store = new EconomyStore(path.join(dir, 'economy.json'));
    const high = store.getOrCreateGoogleUser('u_high', 'HighRoller');
    const low = store.getOrCreateGoogleUser('u_low', 'LowRoller');

    // Simular 115 partidas con 4 apuestas c/u (460 apuestas totales > cap 400)
    for (let i = 0; i < 115; i++) {
      store.settleMatchIdempotent({
        matchId: `m-${i}`,
        roomCode: 'GLOBAL',
        gameMode: 'arena',
        trackKey: 'nexus',
        trackSeed: i + 1,
        weather: 'dry',
        winnerCarIndex: 0,
        winnerCarName: 'ALPHA',
        generationReached: i + 1,
        finishTimeMs: 9000,
        rolloverIn: 0,
        bets: [
          {
            participantKey: `u:${high.uid}`,
            clientId: 'c1',
            uid: high.uid,
            guestSessionId: null,
            displayName: 'HighRoller',
            isGuest: false,
            carIndex: 0,
            amount: 50,
          },
          {
            participantKey: `u:${low.uid}`,
            clientId: 'c2',
            uid: low.uid,
            guestSessionId: null,
            displayName: 'LowRoller',
            isGuest: false,
            carIndex: 1,
            amount: 50,
          },
          {
            participantKey: `u:${high.uid}`,
            clientId: 'c1',
            uid: high.uid,
            guestSessionId: null,
            displayName: 'HighRoller',
            isGuest: false,
            carIndex: 0,
            amount: 20,
          },
          {
            participantKey: `u:${low.uid}`,
            clientId: 'c2',
            uid: low.uid,
            guestSessionId: null,
            displayName: 'LowRoller',
            isGuest: false,
            carIndex: 1,
            amount: 20,
          },
        ],
      });
    }

    assert.ok(store.getPublicMatches(200).length <= 100, 'matches must cap at 100');
    assert.ok(store.getUserBets(high.uid, 500).length <= 400, 'bets must cap at 400');

    const lb = store.getLeaderboard(10);
    assert.ok(lb.length >= 2);
    assert.equal(lb[0].uid, high.uid, 'top earner must lead leaderboard');
    assert.ok(lb[0].netProfit >= lb[1].netProfit, 'leaderboard must be sorted descending by netProfit');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EconomyStore enforces separate daily bonus cooldowns (Google 24h vs Guest 1h) and requires 0 credits', () => {
  const dir = makeTempDir('evorace-econ-bonus-');
  try {
    const store = new EconomyStore(path.join(dir, 'economy.json'));
    const gUser = store.getOrCreateGoogleUser('u_bonus', 'BonusUser');
    const guest = store.getOrCreateGuest('guest_bonus_99', 'BonusGuest');
    const now = Date.now();

    // Rechaza si el saldo es > 0
    assert.equal(store.claimDailyBonus(false, gUser.uid, now).ok, false);
    assert.equal(store.claimDailyBonus(true, guest.sessionId, now).ok, false);

    // Vaciar saldo a 0 -> ambos pueden reclamar
    store.adjustCredits(false, gUser.uid, -store.getCredits(false, gUser.uid));
    store.adjustCredits(true, guest.sessionId, -store.getCredits(true, guest.sessionId));
    assert.equal(store.claimDailyBonus(false, gUser.uid, now).ok, true);
    assert.equal(store.claimDailyBonus(true, guest.sessionId, now).ok, true);

    // Vaciar de nuevo y comprobar cooldown a los 2h
    store.adjustCredits(false, gUser.uid, -store.getCredits(false, gUser.uid));
    store.adjustCredits(true, guest.sessionId, -store.getCredits(true, guest.sessionId));
    const twoHoursLater = now + 2 * 60 * 60 * 1000;
    assert.equal(store.claimDailyBonus(true, guest.sessionId, twoHoursLater).ok, true, 'guest 1h cooldown must allow claim after 2h');
    assert.equal(store.claimDailyBonus(false, gUser.uid, twoHoursLater).ok, false, 'google 24h cooldown must block claim after 2h');

    const oneDayLater = now + 24 * 60 * 60 * 1000 + 1000;
    assert.equal(store.claimDailyBonus(false, gUser.uid, oneDayLater).ok, true, 'google claim must succeed after 24h');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RoomManager rejects unauthenticated bets, invalid carIndex, below-min bets, and insufficient credits', () => {
  const dir = makeTempDir('evorace-rm-val-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const f1 = makeFakeWs();
    const c1 = rm.registerConnection(f1.ws);

    rm.placeBet(c1, 0, 100);
    assert.ok(f1.sent.some((m) => m.type === 'error' && String(m.message).includes('Inicia sesión')));

    f1.sent.length = 0;
    rm.authenticateGuest(c1, 'Tester', 'guest_val_12345');
    rm.placeBet(c1, 9, 100);
    assert.ok(f1.sent.some((m) => m.type === 'error' && String(m.message).includes('Escuadrón inválido')));

    f1.sent.length = 0;
    rm.placeBet(c1, 0, 5);
    assert.ok(f1.sent.some((m) => m.type === 'error' && String(m.message).includes('mínima')));

    f1.sent.length = 0;
    rm.placeBet(c1, 0, 999999);
    assert.ok(f1.sent.some((m) => m.type === 'error' && String(m.message).includes('Saldo insuficiente')));
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RoomManager supports replacing and canceling bets in LOBBY with exact credit refunds', () => {
  const dir = makeTempDir('evorace-rm-bet-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const f1 = makeFakeWs();
    const c1 = rm.registerConnection(f1.ws);
    rm.authenticateGuest(c1, 'Bettor', 'guest_bet_12345');

    const startMsg = [...f1.sent].reverse().find((m) => m.type === 'user:credits')!;
    const initial = Number(startMsg.credits);

    rm.placeBet(c1, 0, 100);
    let after = Number([...f1.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    assert.equal(after, initial - 100);

    // Reemplazar apuesta por 250 -> debe reembolsar 100 antes de descontar 250
    rm.placeBet(c1, 1, 250);
    after = Number([...f1.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    assert.equal(after, initial - 250);

    rm.cancelBet(c1);
    after = Number([...f1.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    assert.equal(after, initial);
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RoomManager sanitizes guest nicknames and preserves valid session IDs', () => {
  const dir = makeTempDir('evorace-rm-nick-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const f1 = makeFakeWs();
    const c1 = rm.registerConnection(f1.ws);
    rm.authenticateGuest(c1, '<script>alert(1)</script> Alpha_Super_Long_Nickname_12345', 'valid_sess_98765');

    assert.equal(c1.guestSessionId, 'valid_sess_98765');
    assert.ok(c1.displayName.length <= 24, `nickname must be capped at 24 chars, got ${c1.displayName.length}`);
    assert.equal(c1.displayName.includes('<'), false, 'HTML angle brackets must be stripped');
    assert.equal(c1.displayName.includes('>'), false);
    assert.equal(c1.displayName.includes('('), false);

    // SessionId inválido debe regenerar uno seguro
    const f2 = makeFakeWs();
    const c2 = rm.registerConnection(f2.ws);
    rm.authenticateGuest(c2, '!!!', 'bad!');
    assert.notEqual(c2.guestSessionId, 'bad!');
    assert.ok(c2.displayName.startsWith('Invitado-'), 'empty sanitized nickname must fall back to Invitado-XXXX');
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RoomManager handles invalid room join, normalized code join, and host promotion on disconnect', () => {
  const dir = makeTempDir('evorace-rm-host-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const f1 = makeFakeWs();
    const f2 = makeFakeWs();
    const c1 = rm.registerConnection(f1.ws);
    const c2 = rm.registerConnection(f2.ws);
    rm.authenticateGuest(c1, 'Host', 'host_sess_12345');
    rm.authenticateGuest(c2, 'Guest', 'guest_sess_54321');

    rm.joinRoom(c2, 'no_existe_xyz');
    assert.ok(f2.sent.some((m) => m.type === 'error' && String(m.message).includes('no existe')));

    rm.createPrivateRoom(c1, { arenaMapKey: 'bunker', weather: 'dry', teamCount: 4 });
    const code = c1.roomCode;
    assert.notEqual(code, 'GLOBAL');

    // Unirse usando minúsculas y espacios
    rm.joinRoom(c2, `  ${code.toLowerCase()}  `);
    assert.equal(c2.roomCode, code);

    // Al desconectarse el host, c2 debe convertirse en el nuevo host
    rm.removeConnection(c1.clientId);
    const roomState = [...f2.sent].reverse().find((m) => m.type === 'room:state') as { state?: { hostClientId?: string } };
    assert.equal(roomState?.state?.hostClientId, c2.clientId, 'second player must be promoted to host');
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RoomManager blocks turbo training in GLOBAL, clamps targetRounds, refunds bets, and resets speed on stop', () => {
  const dir = makeTempDir('evorace-rm-train-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const f1 = makeFakeWs();
    const c1 = rm.registerConnection(f1.ws);
    rm.authenticateGuest(c1, 'Trainer', 'trainer_sess_12345');

    // En GLOBAL debe rechazarse
    rm.startTrainingBatch(c1, 50);
    assert.ok(f1.sent.some((m) => m.type === 'error'), 'training batch must be rejected in GLOBAL room');

    // En sala privada: apostar, iniciar con targetRounds > 1000 -> debe reembolsar y acotar a 1000
    rm.createPrivateRoom(c1, { arenaMapKey: 'bunker', weather: 'dry', teamCount: 3 });
    const beforeCredits = Number([...f1.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    rm.placeBet(c1, 0, 120);
    rm.startTrainingBatch(c1, 9999);

    const afterStartCredits = Number([...f1.sent].reverse().find((m) => m.type === 'user:credits')!.credits);
    assert.equal(afterStartCredits, beforeCredits, 'pending lobby bet must be refunded when starting training batch');

    const startState = [...f1.sent].reverse().find((m) => m.type === 'room:state') as {
      state?: { simSpeed?: number; trainingBatch?: { active?: boolean; targetRounds?: number } };
    };
    assert.equal(startState.state?.trainingBatch?.active, true);
    assert.equal(startState.state?.trainingBatch?.targetRounds, 1000, 'targetRounds must clamp to 1000');

    rm.stopTrainingBatch(c1);
    const stopState = [...f1.sent].reverse().find((m) => m.type === 'room:state') as {
      state?: { simSpeed?: number; trainingBatch?: { active?: boolean } };
    };
    assert.equal(stopState.state?.trainingBatch?.active, false);
    assert.equal(stopState.state?.simSpeed, 1, 'simSpeed must reset to 1 after stopping training batch');
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RoomManager isolates private room configuration and broadcasts from GLOBAL', () => {
  const dir = makeTempDir('evorace-rm-iso-');
  const rm = new RoomManager(path.join(dir, 'evo.json'), path.join(dir, 'econ.json'));
  try {
    const fGlobal = makeFakeWs();
    const fPriv = makeFakeWs();
    const cGlobal = rm.registerConnection(fGlobal.ws);
    const cPriv = rm.registerConnection(fPriv.ws);
    rm.authenticateGuest(cGlobal, 'GlobalViewer', 'global_sess_12345');
    rm.authenticateGuest(cPriv, 'PrivHost', 'priv_sess_12345');

    rm.createPrivateRoom(cPriv, { arenaMapKey: 'nexus', weather: 'wet', teamCount: 6 });
    const privCode = cPriv.roomCode;
    fGlobal.sent.length = 0;

    rm.configureRoom(cPriv, { arenaMapKey: 'ruins', weather: 'dry', teamCount: 5 });
    const privState = [...fPriv.sent].reverse().find((m) => m.type === 'room:state') as {
      state?: { roomCode?: string; teamCount?: number; arenaMapKey?: string; weather?: string };
    };
    assert.equal(privState.state?.roomCode, privCode);
    assert.equal(privState.state?.teamCount, 5);
    assert.equal(privState.state?.arenaMapKey, 'ruins');
    assert.equal(privState.state?.weather, 'dry');
    assert.equal(
      fGlobal.sent.some((m) => m.type === 'room:state' && (m as { state?: { roomCode?: string } }).state?.roomCode === privCode),
      false,
      'private room updates must never leak into GLOBAL connections'
    );
  } finally {
    rm.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('WsRateLimiter enforces sliding window quota and throttles warning logs', () => {
  const limiter = new WsRateLimiter(3, 1000);
  const t0 = 10_000;
  assert.equal(limiter.allow(t0).allowed, true);
  assert.equal(limiter.allow(t0 + 10).allowed, true);
  assert.equal(limiter.allow(t0 + 20).allowed, true);

  const blocked1 = limiter.allow(t0 + 30);
  assert.equal(blocked1.allowed, false);
  assert.equal(blocked1.shouldWarn, true, 'first rejection should emit warning');

  const blocked2 = limiter.allow(t0 + 40);
  assert.equal(blocked2.allowed, false);
  assert.equal(blocked2.shouldWarn, false, 'subsequent rejections inside throttle window must suppress warning');

  assert.equal(limiter.allow(t0 + 1200).allowed, true, 'quota must reset after sliding window passes');
});

test('parseAllowedOrigins and isOriginAllowed normalize trailing slashes and block untrusted origins', () => {
  const allowed = parseAllowedOrigins('https://evorace.example/, https://app.evorace.example');
  assert.equal(isOriginAllowed('https://evorace.example', allowed), true);
  assert.equal(isOriginAllowed('https://evorace.example/', allowed), true);
  assert.equal(isOriginAllowed('https://app.evorace.example', allowed), true);
  assert.equal(isOriginAllowed('https://evil.example', allowed), false, 'untrusted origin must be denied');
});
