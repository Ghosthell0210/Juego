import dotenv from 'dotenv';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AchievementId,
  ArenaMapKey,
  ArenaSubMode,
  MatchMode,
  MissionId,
  SimSpeed,
  SquadCustomProfile,
  WeatherMode,
} from './shared/types.ts';
import { verifyFirebaseToken } from './server/firebase-admin.ts';
import { RoomManager } from './server/rooms.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const VALID_MAPS = new Set<ArenaMapKey>(['bunker', 'ruins', 'compound', 'nexus', 'arena_proc']);
const VALID_SUBMODES = new Set<ArenaSubMode>(['rookie', 'training']);
const VALID_WEATHERS = new Set<WeatherMode>(['dry', 'wet']);
const VALID_SPEEDS = new Set<SimSpeed>([1, 2, 4, 25, 50, 100]);
const VALID_MATCH_MODES = new Set<MatchMode>(['elimination', 'domination', 'demolition', 'tournament']);

export class WsRateLimiter {
  private timestamps: number[] = [];
  private readonly windowMs: number;
  private readonly maxMessages: number;
  private lastWarnAt = 0;

  constructor(maxMessages = 45, windowMs = 2000) {
    this.maxMessages = maxMessages;
    this.windowMs = windowMs;
  }

  public allow(nowMs = Date.now()): { allowed: boolean; shouldWarn: boolean } {
    const cutoff = nowMs - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.maxMessages) {
      const shouldWarn = nowMs - this.lastWarnAt > 2000;
      if (shouldWarn) this.lastWarnAt = nowMs;
      return { allowed: false, shouldWarn };
    }
    this.timestamps.push(nowMs);
    return { allowed: true, shouldWarn: false };
  }
}

function safeWsSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send on closed socket
    }
  }
}

export function parseAllowedOrigins(raw = process.env.ALLOWED_ORIGINS || ''): Set<string> {
  const allowed = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
  for (const part of raw.split(',')) {
    const trimmed = part.trim().replace(/\/+$/, '');
    if (trimmed) {
      allowed.add(trimmed);
    }
  }
  if (process.env.APP_URL) {
    const appOrigin = process.env.APP_URL.trim().replace(/\/+$/, '');
    if (appOrigin) {
      allowed.add(appOrigin);
    }
  }
  return allowed;
}

export function isOriginAllowed(origin: string | undefined, allowlist: Set<string>): boolean {
  if (!origin) return true; // Native clients (OkHttp / Android APK) omit Origin header
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowlist.has(normalized);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const allowedOrigins = parseAllowedOrigins();
  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isOriginAllowed(origin, allowedOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      if (!origin || isOriginAllowed(origin, allowedOrigins)) {
        res.status(204).end();
      } else {
        res.status(403).json({ error: 'Origen no permitido' });
      }
      return;
    }
    next();
  });

  const roomManager = new RoomManager();

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'EvoRace Bet', wsPath: '/ws', ts: Date.now() });
  });

  app.get('/api/public/summary', (_req, res) => {
    res.json(roomManager.getPublicSummary());
  });

  app.get('/api/economy/me', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Token requerido' });
      return;
    }
    const decoded = await verifyFirebaseToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Token inválido o expirado' });
      return;
    }
    const account = roomManager
      .getEconomyStore()
      .getOrCreateGoogleUser(
        decoded.uid,
        decoded.name || decoded.email?.split('@')[0] || 'Piloto',
        decoded.picture
      );
    const data = roomManager.getAuthenticatedEconomyData(decoded.uid);
    res.json({ ...data, profile: account });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 32 * 1024,
  });

  const pingSweepHandle = setInterval(() => {
    for (const rawWs of wss.clients) {
      const sock = rawWs as WebSocket & { isAlive?: boolean };
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      try {
        sock.ping();
      } catch {
        // Ignore ping errors on closing socket
      }
    }
  }, 25000);
  wss.on('close', () => clearInterval(pingSweepHandle));

  wss.on('connection', (ws) => {
    const aliveWs = ws as WebSocket & { isAlive?: boolean };
    aliveWs.isAlive = true;
    ws.on('pong', () => {
      aliveWs.isAlive = true;
    });

    const client = roomManager.registerConnection(ws);
    const rateLimiter = new WsRateLimiter(45, 2000);
    safeWsSend(ws, { type: 'ws:connected', clientId: client.clientId });

    ws.on('message', async (raw) => {
      aliveWs.isAlive = true;
      const rate = rateLimiter.allow();
      if (!rate.allowed) {
        if (rate.shouldWarn) {
          safeWsSend(ws, {
            type: 'error',
            message: 'Límite de frecuencia alcanzado. Espera un momento antes de enviar más acciones.',
          });
        }
        return;
      }

      try {
        const text = raw.toString();
        if (text.length > 24 * 1024) return;
        const msg = JSON.parse(text) as Record<string, unknown>;
        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

        switch (msg.type) {
          case 'ws:ping': {
            safeWsSend(ws, { type: 'ws:pong', ts: Date.now() });
            break;
          }
          case 'auth:google': {
            if (typeof msg.idToken !== 'string' || msg.idToken.length < 20) {
              safeWsSend(ws, { type: 'error', message: 'Token de Google ausente.' });
              return;
            }
            const decoded = await verifyFirebaseToken(msg.idToken);
            if (!decoded) {
              safeWsSend(ws, { type: 'error', message: 'Token de Google inválido o expirado.' });
              return;
            }
            roomManager.authenticateGoogle(
              client,
              decoded.uid,
              decoded.name || decoded.email?.split('@')[0] || 'Piloto',
              decoded.picture
            );
            break;
          }
          case 'auth:guest': {
            const nickname = typeof msg.nickname === 'string' ? msg.nickname : '';
            const sessionId =
              typeof msg.guestSessionId === 'string' ? msg.guestSessionId : undefined;
            roomManager.authenticateGuest(client, nickname, sessionId);
            break;
          }
          case 'auth:logout': {
            roomManager.logout(client);
            break;
          }
          case 'room:join': {
            if (typeof msg.roomCode !== 'string' || msg.roomCode.length > 16) return;
            roomManager.joinRoom(client, msg.roomCode);
            break;
          }
          case 'room:create': {
            const mapKey =
              typeof msg.arenaMapKey === 'string' && VALID_MAPS.has(msg.arenaMapKey as ArenaMapKey)
                ? (msg.arenaMapKey as ArenaMapKey)
                : undefined;
            const subMode =
              typeof msg.arenaSubMode === 'string' && VALID_SUBMODES.has(msg.arenaSubMode as ArenaSubMode)
                ? (msg.arenaSubMode as ArenaSubMode)
                : undefined;
            const weather =
              typeof msg.weather === 'string' && VALID_WEATHERS.has(msg.weather as WeatherMode)
                ? (msg.weather as WeatherMode)
                : undefined;
            const teamCount =
              typeof msg.teamCount === 'number' && Number.isFinite(msg.teamCount)
                ? msg.teamCount
                : undefined;
            roomManager.createPrivateRoom(client, {
              arenaMapKey: mapKey,
              arenaSubMode: subMode,
              weather,
              teamCount,
              autoStartTraining: msg.autoStartTraining === true,
              targetRounds:
                typeof msg.targetRounds === 'number' && Number.isFinite(msg.targetRounds)
                  ? msg.targetRounds
                  : undefined,
            });
            break;
          }
          case 'room:config': {
            const subMode =
              typeof msg.arenaSubMode === 'string' && VALID_SUBMODES.has(msg.arenaSubMode as ArenaSubMode)
                ? (msg.arenaSubMode as ArenaSubMode)
                : undefined;
            const mapKey =
              typeof msg.arenaMapKey === 'string' && VALID_MAPS.has(msg.arenaMapKey as ArenaMapKey)
                ? (msg.arenaMapKey as ArenaMapKey)
                : undefined;
            const weather =
              typeof msg.weather === 'string' && VALID_WEATHERS.has(msg.weather as WeatherMode)
                ? (msg.weather as WeatherMode)
                : undefined;
            const teamCount =
              typeof msg.teamCount === 'number' && Number.isFinite(msg.teamCount)
                ? msg.teamCount
                : undefined;
            roomManager.configureRoom(client, {
              arenaSubMode: subMode,
              arenaMapKey: mapKey,
              weather,
              teamCount,
              newSeed: msg.newSeed === true,
            });
            break;
          }
          case 'bet:place': {
            if (typeof msg.carIndex !== 'number' || typeof msg.amount !== 'number') return;
            roomManager.placeBet(client, msg.carIndex, msg.amount);
            break;
          }
          case 'bet:cancel': {
            roomManager.cancelBet(client);
            break;
          }
          case 'user:claim_bonus': {
            roomManager.claimDailyBonus(client);
            break;
          }
          case 'race:start': {
            roomManager.startRace(client);
            break;
          }
          case 'race:controls': {
            const simSpeed =
              typeof msg.simSpeed === 'number' && VALID_SPEEDS.has(msg.simSpeed as SimSpeed)
                ? (msg.simSpeed as SimSpeed)
                : undefined;
            const showSensorsRoom =
              typeof msg.showSensorsRoom === 'boolean' ? msg.showSensorsRoom : undefined;
            roomManager.setSimControls(client, { simSpeed, showSensorsRoom });
            break;
          }
          case 'race:next_round': {
            roomManager.nextRoundLobby(client);
            break;
          }
          case 'arena:start_training': {
            const rounds =
              typeof msg.targetRounds === 'number' && Number.isFinite(msg.targetRounds)
                ? msg.targetRounds
                : 109;
            roomManager.startTrainingBatch(client, rounds);
            break;
          }
          case 'arena:stop_training': {
            roomManager.stopTrainingBatch(client);
            break;
          }
          case 'evo:reset': {
            roomManager.resetEvolution(client);
            break;
          }
          case 'mode:set': {
            if (typeof msg.matchMode === 'string' && VALID_MATCH_MODES.has(msg.matchMode as MatchMode)) {
              roomManager.setMatchMode(client, msg.matchMode as MatchMode);
            }
            break;
          }
          case 'bet:side': {
            if (
              (msg.market === 'first_blood' || msg.market === 'mvp' || msg.market === 'winning_weapon_class') &&
              typeof msg.selection === 'string' &&
              typeof msg.amount === 'number'
            ) {
              roomManager.placeSideBet(client, msg.market, msg.selection.slice(0, 32), msg.amount);
            }
            break;
          }
          case 'squad:update': {
            if (msg.profile && typeof msg.profile === 'object') {
              roomManager.setSquadProfile(client, msg.profile as Partial<SquadCustomProfile>);
            }
            break;
          }
          case 'squad:reset': {
            roomManager.resetSquadProfiles(client);
            break;
          }
          case 'vault:save': {
            const label = typeof msg.label === 'string' ? msg.label : undefined;
            roomManager.saveGenerationSnapshot(client, label);
            break;
          }
          case 'duel:start': {
            if (typeof msg.snapshotAId === 'string' && typeof msg.snapshotBId === 'string') {
              roomManager.startGenerationDuel(client, msg.snapshotAId.slice(0, 64), msg.snapshotBId.slice(0, 64));
            }
            break;
          }
          case 'duel:stop': {
            roomManager.stopGenerationDuel(client);
            break;
          }
          case 'ai:overlay': {
            roomManager.setAiOverlaySubscription(client, msg.enabled === true);
            break;
          }
          case 'progression:get': {
            roomManager.sendProgression(client);
            break;
          }
          case 'mission:claim': {
            if (typeof msg.missionId === 'string') {
              roomManager.claimMission(client, msg.missionId as MissionId);
            }
            break;
          }
          case 'achievement:claim': {
            if (typeof msg.achievementId === 'string') {
              roomManager.claimAchievement(client, msg.achievementId as AchievementId);
            }
            break;
          }
        }
      } catch (err) {
        console.warn('WS message rejected:', err instanceof Error ? err.message : err);
      }
    });

    ws.on('close', () => {
      roomManager.removeConnection(client.clientId);
    });

    ws.on('error', () => {
      roomManager.removeConnection(client.clientId);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  if (process.env.NODE_ENV !== 'test') {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`EvoRace Bet server running on http://0.0.0.0:${PORT}`);
    });
  }
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}
