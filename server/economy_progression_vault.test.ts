import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ACHIEVEMENTS_CATALOG,
  MISSIONS_CATALOG,
  SQUAD_ROLE_PATTERN,
  type AchievementId,
  type MissionId,
} from '../shared/types.ts';
import { ArenaBrain } from './arenaNeural.ts';
import { EconomyStore, type ProgressionEventKind } from './economyStore.ts';
import { GenerationVaultStore } from './generationVault.ts';

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function withEconomy(fn: (store: EconomyStore, filePath: string, dir: string) => void) {
  const dir = tmpDir('evorace-econ-');
  const filePath = path.join(dir, 'economy.json');
  try {
    fn(new EconomyStore(filePath), filePath, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function withVault(fn: (vault: GenerationVaultStore, filePath: string, dir: string) => void) {
  const dir = tmpDir('evorace-vault-');
  const filePath = path.join(dir, 'vault.json');
  try {
    fn(new GenerationVaultStore(filePath), filePath, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ===== 1) EconomyStore accounts, credits & truncation =====
test('EconomyStore creates Google user with 1000 credits and updates name/photo cleanly', () => {
  withEconomy((store, filePath) => {
    const u1 = store.getOrCreateGoogleUser('u1', '  Alpha Pilot  ', 'https://example.com/a.png');
    assert.equal(u1.credits, 1000);
    assert.equal(u1.displayName, 'Alpha Pilot');
    assert.equal(u1.matchesPlayed, 0);

    const u2 = store.getOrCreateGoogleUser('u1', 'Bravo Pilot', 'https://example.com/b.png');
    assert.equal(u2.displayName, 'Bravo Pilot');
    assert.equal(u2.photoURL, 'https://example.com/b.png');

    const reloaded = new EconomyStore(filePath);
    assert.equal(reloaded.getGoogleAccount('u1')?.displayName, 'Bravo Pilot');
  });
});

test('EconomyStore truncates oversized Google displayName & photoURL safely', () => {
  withEconomy((store) => {
    const u = store.getOrCreateGoogleUser('u_long', 'A'.repeat(200), 'https://x.test/' + 'p'.repeat(700));
    assert.equal(u.displayName.length, 64);
    assert.equal(u.photoURL?.length, 512);
  });
});

test('EconomyStore guest creation, name fallback, truncation, update, and deletion', () => {
  withEconomy((store) => {
    const g1 = store.getOrCreateGuest('g_empty', '');
    assert.equal(g1.displayName, 'Invitado');
    assert.equal(g1.credits, 1000);

    const g2 = store.getOrCreateGuest('g_empty', 'Z'.repeat(80));
    assert.equal(g2.displayName.length, 24);

    store.deleteGuest('g_empty');
    // Missing guest falls back to STARTING_CREDITS on getCredits
    assert.equal(store.getCredits(true, 'g_empty'), 1000);
  });
});

const CREDIT_DELTAS: Array<[number, number]> = [
  [-500, 500],
  [-99999, 0],
  [250, 1250],
  [0, 1000],
  [100.6, 1101],
  [-100.6, 899],
  [500_000_000, 100_000_000],
];
for (let i = 0; i < CREDIT_DELTAS.length; i++) {
  const [delta, expected] = CREDIT_DELTAS[i];
  test(`EconomyStore.adjustCredits clamp/rounding case #${i} delta=${delta} -> ${expected}`, () => {
    withEconomy((store) => {
      store.getOrCreateGoogleUser('u_c', 'User');
      assert.equal(store.adjustCredits(false, 'u_c', delta), expected);
    });
  });
}

test('EconomyStore.adjustCredits returns 0 for missing accounts', () => {
  withEconomy((store) => {
    assert.equal(store.adjustCredits(false, 'nope', 100), 0);
    assert.equal(store.adjustCredits(true, 'nope', 100), 0);
  });
});

// ===== 2) Daily bonus cooldown boundary checks =====
const GOOGLE_COOLDOWNS: Array<[number, boolean]> = [
  [0, false],
  [60 * 60 * 1000, false],
  [23 * 60 * 60 * 1000 + 59 * 60 * 1000, false],
  [24 * 60 * 60 * 1000, true],
  [48 * 60 * 60 * 1000, true],
];
for (const [elapsed, allowed] of GOOGLE_COOLDOWNS) {
  test(`EconomyStore Google bonus cooldown elapsed=${Math.round(elapsed / 60000)}m -> allowed=${allowed}`, () => {
    withEconomy((store) => {
      const t0 = Date.UTC(2026, 11, 20, 0, 0, 0);
      store.getOrCreateGoogleUser('ug', 'G');
      store.adjustCredits(false, 'ug', -1000);
      const first = store.claimDailyBonus(false, 'ug', t0);
      assert.equal(first.ok, true);
      store.adjustCredits(false, 'ug', -500);
      const second = store.claimDailyBonus(false, 'ug', t0 + elapsed);
      assert.equal(second.ok, allowed);
    });
  });
}

const GUEST_COOLDOWNS: Array<[number, boolean]> = [
  [0, false],
  [30 * 60 * 1000, false],
  [59 * 60 * 1000, false],
  [60 * 60 * 1000, true],
  [120 * 60 * 1000, true],
];
for (const [elapsed, allowed] of GUEST_COOLDOWNS) {
  test(`EconomyStore Guest bonus cooldown elapsed=${Math.round(elapsed / 60000)}m -> allowed=${allowed}`, () => {
    withEconomy((store) => {
      const t0 = Date.UTC(2026, 11, 20, 0, 0, 0);
      store.getOrCreateGuest('gs', 'Guest');
      store.adjustCredits(true, 'gs', -1000);
      assert.equal(store.claimDailyBonus(true, 'gs', t0).ok, true);
      store.adjustCredits(true, 'gs', -500);
      assert.equal(store.claimDailyBonus(true, 'gs', t0 + elapsed).ok, allowed);
    });
  });
}

test('EconomyStore rejects bonus when credits > 0 or account missing', () => {
  withEconomy((store) => {
    store.getOrCreateGoogleUser('u_rich', 'Rich');
    assert.equal(store.claimDailyBonus(false, 'u_rich').ok, false);
    assert.equal(store.claimDailyBonus(false, 'missing').ok, false);
    assert.equal(store.claimDailyBonus(true, 'missing').ok, false);
  });
});

// ===== 3) Match settlement, proportional payout, rollover, track records, caps & leaderboard =====
for (const winners of [1, 2, 3]) {
  test(`EconomyStore.settleMatchIdempotent splits pot accurately among ${winners} winners`, () => {
    withEconomy((store) => {
      const bets = [];
      for (let i = 0; i < 4; i++) {
        const uid = `u_${i}`;
        store.getOrCreateGoogleUser(uid, `P${i}`);
        const amount = (i + 1) * 100;
        store.adjustCredits(false, uid, -amount);
        bets.push({
          participantKey: `u:${uid}`,
          clientId: `c${i}`,
          uid,
          guestSessionId: null,
          displayName: `P${i}`,
          isGuest: false,
          carIndex: i < winners ? 0 : 1,
          amount,
        });
      }
      const res = store.settleMatchIdempotent({
        matchId: `m_split_${winners}`,
        roomCode: 'GLOBAL',
        gameMode: 'arena',
        trackKey: 'bunker',
        trackSeed: 42,
        weather: 'dry',
        winnerCarIndex: 0,
        winnerCarName: 'Alpha',
        generationReached: 5,
        finishTimeMs: 12000,
        rolloverIn: 200,
        bets,
      });
      assert.ok(res !== null);
      assert.equal(res.rolloverOut, 0);
      const totalPaid = res.payload.settlements.reduce((a, b) => a + b.payout, 0);
      const totalPool = bets.reduce((a, b) => a + b.amount, 0) + 200;
      assert.ok(totalPaid <= totalPool && totalPaid >= totalPool - winners);
      // Duplicate settlement must return null
      assert.equal(
        store.settleMatchIdempotent({
          matchId: `m_split_${winners}`,
          roomCode: 'GLOBAL',
          gameMode: 'arena',
          trackKey: 'bunker',
          trackSeed: 42,
          weather: 'dry',
          winnerCarIndex: 0,
          winnerCarName: 'Alpha',
          generationReached: 5,
          finishTimeMs: 12000,
          rolloverIn: 200,
          bets,
        }),
        null
      );
    });
  });
}

test('EconomyStore track records separate dry vs wet and only overwrite when faster', () => {
  withEconomy((store) => {
    const base = {
      roomCode: 'GLOBAL',
      gameMode: 'arena' as const,
      trackKey: 'bunker' as const,
      trackSeed: 1,
      winnerCarIndex: 0,
      winnerCarName: 'Alpha',
      generationReached: 2,
      rolloverIn: 0,
      bets: [],
    };
    const r1 = store.settleMatchIdempotent({ ...base, matchId: 'tr1', weather: 'dry', finishTimeMs: 10000 })!;
    assert.equal(r1.payload.isNewRecord, true);
    const r2 = store.settleMatchIdempotent({ ...base, matchId: 'tr2', weather: 'dry', finishTimeMs: 12000 })!;
    assert.equal(r2.payload.isNewRecord, false);
    const r3 = store.settleMatchIdempotent({ ...base, matchId: 'tr3', weather: 'dry', finishTimeMs: 8500 })!;
    assert.equal(r3.payload.isNewRecord, true);
    const r4 = store.settleMatchIdempotent({ ...base, matchId: 'tr4', weather: 'wet', finishTimeMs: 15000 })!;
    assert.equal(r4.payload.isNewRecord, true);
    assert.equal(store.getTrackRecords().length, 2);
  });
});

test('EconomyStore recovers cleanly from corrupt JSON, wrong version, and invalid user records', () => {
  const dir = tmpDir('evorace-corrupt-');
  try {
    const f = path.join(dir, 'econ.json');
    fs.writeFileSync(f, '{broken', 'utf8');
    const s1 = new EconomyStore(f);
    assert.equal(s1.getPublicMatches().length, 0);

    fs.writeFileSync(f, JSON.stringify({ version: 99, users: { bad: { credits: 500 } } }), 'utf8');
    const s2 = new EconomyStore(f);
    assert.equal(s2.getLeaderboard().length, 0);

    fs.writeFileSync(f, JSON.stringify({ version: 1, users: { ok: { credits: 1500 }, bad: { credits: 'nan' } } }), 'utf8');
    const s3 = new EconomyStore(f);
    assert.equal(s3.getLeaderboard().length, 1);
    assert.equal(s3.getGoogleAccount('ok')?.credits, 1500);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EconomyStore leaderboard breaks netProfit ties by credits', () => {
  withEconomy((store) => {
    store.getOrCreateGoogleUser('a', 'A');
    store.getOrCreateGoogleUser('b', 'B');
    store.adjustCredits(false, 'b', 400);
    const lb = store.getLeaderboard(10);
    assert.equal(lb[0].uid, 'b');
    assert.equal(lb[1].uid, 'a');
  });
});

test('EconomyStore caps stored matches at 100 and user bets list respects limit', () => {
  withEconomy((store) => {
    store.getOrCreateGoogleUser('u_cap', 'Cap');
    for (let i = 0; i < 115; i++) {
      store.settleMatchIdempotent({
        matchId: `m_cap_${i}`,
        roomCode: 'GLOBAL',
        gameMode: 'arena',
        trackKey: 'nexus',
        trackSeed: i,
        weather: 'dry',
        winnerCarIndex: 0,
        winnerCarName: 'Alpha',
        generationReached: 1,
        finishTimeMs: 10000 + i,
        rolloverIn: 0,
        bets: [{
          participantKey: 'u:u_cap',
          clientId: 'c1',
          uid: 'u_cap',
          guestSessionId: null,
          displayName: 'Cap',
          isGuest: false,
          carIndex: 0,
          amount: 10,
        }],
      });
    }
    assert.equal(store.getPublicMatches(200).length, 100);
    assert.equal(store.getUserBets('u_cap', 10).length, 10);
  });
});

// ===== 4) Progression: all 9 event kinds, all 5 missions, all 6 achievements =====
const EVENT_MAPPINGS: Array<{
  event: ProgressionEventKind;
  mission?: MissionId;
  achievement?: AchievementId;
}> = [
  { event: 'bet_placed', mission: 'daily_bets_2' },
  { event: 'bet_won', mission: 'daily_win_1', achievement: 'ach_first_win' },
  { event: 'side_bet_won', mission: 'daily_win_1', achievement: 'ach_side_bet_win' },
  { event: 'duel_started', mission: 'daily_duel_1' },
  { event: 'duel_completed', achievement: 'ach_gen_duel_3' },
  { event: 'mode_special_played', mission: 'daily_mode_special' },
  { event: 'custom_squad_saved', mission: 'daily_custom_squad', achievement: 'ach_customizer' },
  { event: 'tournament_final', achievement: 'ach_tournament_champ' },
  { event: 'high_roller_bet', achievement: 'ach_high_roller' },
];
for (const entry of EVENT_MAPPINGS) {
  test(`EconomyStore progression event '${entry.event}' updates expected mission/achievement`, () => {
    withEconomy((store) => {
      store.getOrCreateGuest('g_ev', 'Ev');
      const snap = store.recordProgressionEvent(true, 'g_ev', entry.event, 1, Date.UTC(2026, 11, 25));
      if (entry.mission) {
        assert.equal(snap.missions.find((m) => m.id === entry.mission)!.progress, 1);
      }
      if (entry.achievement) {
        assert.equal(snap.achievements.find((a) => a.id === entry.achievement)!.progress, 1);
      }
    });
  });
}

for (const def of MISSIONS_CATALOG) {
  test(`mission lifecycle (${def.id}): incomplete reject -> claim -> double-claim reject -> daily reset`, () => {
    withEconomy((store, filePath) => {
      const day1 = Date.UTC(2026, 11, 22, 10);
      const day2 = Date.UTC(2026, 11, 23, 10);
      store.getOrCreateGoogleUser('u_m', 'M');
      assert.equal(store.claimMission(false, 'u_m', def.id, day1).ok, false);

      const evMap: Record<MissionId, ProgressionEventKind> = {
        daily_bets_2: 'bet_placed',
        daily_win_1: 'bet_won',
        daily_duel_1: 'duel_started',
        daily_mode_special: 'mode_special_played',
        daily_custom_squad: 'custom_squad_saved',
      };
      for (let i = 0; i < def.target + 2; i++) {
        store.recordProgressionEvent(false, 'u_m', evMap[def.id], 1, day1);
      }
      const pre = store.getProgression(false, 'u_m', day1).missions.find((m) => m.id === def.id)!;
      assert.equal(pre.progress, def.target);
      assert.equal(pre.status, 'claimable');

      const claimed = store.claimMission(false, 'u_m', def.id, day1);
      assert.equal(claimed.ok, true);
      if (claimed.ok) {
        assert.equal(claimed.reward, def.rewardCredits);
        assert.equal(claimed.credits, 1000 + def.rewardCredits);
      }
      assert.equal(store.claimMission(false, 'u_m', def.id, day1).ok, false);

      // Persistence & daily reset
      const reloaded = new EconomyStore(filePath);
      assert.equal(reloaded.getProgression(false, 'u_m', day1).missions.find((m) => m.id === def.id)!.status, 'claimed');
      const nextDay = reloaded.getProgression(false, 'u_m', day2).missions.find((m) => m.id === def.id)!;
      assert.equal(nextDay.progress, 0);
      assert.equal(nextDay.status, 'active');
    });
  });
}

for (const def of ACHIEVEMENTS_CATALOG) {
  test(`achievement lifecycle (${def.id}): locked reject -> unlock -> claim -> persists next day`, () => {
    withEconomy((store, filePath) => {
      const day1 = Date.UTC(2026, 11, 22, 10);
      const day2 = Date.UTC(2026, 11, 25, 10);
      store.getOrCreateGoogleUser('u_a', 'A');
      assert.equal(store.claimAchievement(false, 'u_a', def.id, day1).ok, false);

      const evMap: Record<AchievementId, ProgressionEventKind> = {
        ach_first_win: 'bet_won',
        ach_side_bet_win: 'side_bet_won',
        ach_tournament_champ: 'tournament_final',
        ach_gen_duel_3: 'duel_completed',
        ach_customizer: 'custom_squad_saved',
        ach_high_roller: 'high_roller_bet',
      };
      for (let i = 0; i < def.target + 1; i++) {
        store.recordProgressionEvent(false, 'u_a', evMap[def.id], 1, day1);
      }
      const res = store.claimAchievement(false, 'u_a', def.id, day1);
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.credits, 1000 + def.rewardCredits);
      assert.equal(store.claimAchievement(false, 'u_a', def.id, day1).ok, false);

      const reloaded = new EconomyStore(filePath);
      const later = reloaded.getProgression(false, 'u_a', day2).achievements.find((a) => a.id === def.id)!;
      assert.equal(later.unlocked, true);
      assert.equal(later.claimed, true);
    });
  });
}

test('EconomyStore isolates progression between guest and Google accounts with same ID', () => {
  withEconomy((store) => {
    const t = Date.UTC(2026, 11, 25);
    store.getOrCreateGuest('same_id', 'G');
    store.getOrCreateGoogleUser('same_id', 'U');
    store.recordProgressionEvent(true, 'same_id', 'bet_placed', 2, t);
    assert.equal(store.getProgression(true, 'same_id', t).missions.find((m) => m.id === 'daily_bets_2')!.progress, 2);
    assert.equal(store.getProgression(false, 'same_id', t).missions.find((m) => m.id === 'daily_bets_2')!.progress, 0);
  });
});

test('EconomyStore rejects unknown missionId and achievementId gracefully', () => {
  withEconomy((store) => {
    store.getOrCreateGuest('g_bad', 'B');
    assert.equal(store.claimMission(true, 'g_bad', 'not_a_mission' as MissionId).ok, false);
    assert.equal(store.claimAchievement(true, 'g_bad', 'not_an_ach' as AchievementId).ok, false);
  });
});

// ===== 5) GenerationVaultStore matrix =====
const sampleBrains = () =>
  Array.from({ length: 5 }, (_, i) => new ArenaBrain(SQUAD_ROLE_PATTERN[i], undefined, true));

test('GenerationVaultStore seeds rookie_gen_1 automatically and persists to disk', () => {
  withVault((vault, filePath) => {
    assert.equal(vault.listSummaries().length, 1);
    assert.equal(vault.getSnapshot('rookie_gen_1')?.source, 'rookie');
    assert.equal(fs.existsSync(filePath), true);
  });
});

for (const source of ['milestone', 'record', 'manual'] as const) {
  test(`GenerationVaultStore saves and retrieves '${source}' snapshot with label truncation`, () => {
    withVault((vault, filePath) => {
      const saved = vault.recordSnapshot({
        generation: 12,
        bestFitness: 345.6,
        avgFitness: 210.4,
        mutationRatePct: 9.8,
        brains: sampleBrains(),
        source,
        customLabel: 'X'.repeat(60),
      });
      assert.equal(saved.label.length, 32);
      assert.equal(saved.bestFitness, 346);
      assert.equal(saved.avgFitness, 210);
      assert.equal(saved.mutationRate, 10);

      const reloaded = new GenerationVaultStore(filePath);
      assert.equal(reloaded.getSnapshot(saved.id)?.source, source);
    });
  });
}

test('GenerationVaultStore upserts duplicate record/milestone for same generation', () => {
  withVault((vault) => {
    const brains = sampleBrains();
    vault.recordSnapshot({ generation: 10, bestFitness: 100, avgFitness: 50, mutationRatePct: 12, brains, source: 'record' });
    vault.recordSnapshot({ generation: 10, bestFitness: 250, avgFitness: 90, mutationRatePct: 10, brains, source: 'record' });
    const records = vault.listSummaries().filter((s) => s.id === 'record_gen_10');
    assert.equal(records.length, 1);
    assert.equal(records[0].bestFitness, 250);
  });
});

test('GenerationVaultStore caps at 20 snapshots while keeping rookie_gen_1 pinned', () => {
  withVault((vault) => {
    const brains = sampleBrains();
    for (let g = 2; g <= 35; g++) {
      vault.recordSnapshot({ generation: g, bestFitness: g * 10, avgFitness: g * 5, mutationRatePct: 12, brains, source: 'milestone' });
    }
    const list = vault.listSummaries();
    assert.equal(list.length, 20);
    assert.equal(list[0].id, 'rookie_gen_1');
    assert.equal(list[list.length - 1].generation, 35);
  });
});

test('GenerationVaultStore filters corrupted entries, invalid genome sizes, and non-finite weights', () => {
  const dir = tmpDir('evorace-vault-bad-');
  try {
    const f = path.join(dir, 'vault.json');
    fs.writeFileSync(
      f,
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        snapshots: [
          { id: 'bad_len', label: 'Bad', brains: [{ role: 'assault', weights: [1, 2, 3] }] },
          { id: 'bad_nan', label: 'NaN', brains: Array.from({ length: 5 }, () => ({ role: 'assault', weights: Array(414).fill('x') })) },
        ],
      }),
      'utf8'
    );
    const vault = new GenerationVaultStore(f);
    assert.deepEqual(vault.listSummaries().map((s) => s.id), ['rookie_gen_1']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('GenerationVaultStore.getDuelBrains returns 10 independent brains or null when missing', () => {
  withVault((vault) => {
    const b2 = vault.recordSnapshot({ generation: 5, bestFitness: 200, avgFitness: 120, mutationRatePct: 11, brains: sampleBrains(), source: 'manual' });
    assert.equal(vault.getDuelBrains('rookie_gen_1', 'missing_id'), null);
    const duel = vault.getDuelBrains('rookie_gen_1', b2.id);
    assert.ok(duel !== null);
    assert.equal(duel.brains.length, 10);
    assert.notEqual(duel.brains[0], duel.brains[5]);
  });
});
