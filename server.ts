import dotenv from 'dotenv';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import { verifyFirebaseToken } from './server/firebase-admin.ts';
import { RoomManager } from './server/rooms.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json());

  const roomManager = new RoomManager();

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'EvoRace Bet' });
  });

  app.get('/api/public/summary', (_req, res) => {
    res.json(roomManager.getPublicSummary());
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const client = roomManager.registerConnection(ws);
    ws.send(JSON.stringify({ type: 'ws:connected', clientId: client.clientId }));

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg.type !== 'string') return;

        switch (msg.type) {
          case 'auth:google': {
            const decoded = await verifyFirebaseToken(msg.idToken);
            if (!decoded) {
              ws.send(JSON.stringify({ type: 'error', message: 'Token de Google inválido o expirado.' }));
              return;
            }
            roomManager.authenticateGoogle(
              client,
              decoded.uid,
              decoded.name || decoded.email?.split('@')[0] || 'Piloto',
              decoded.picture,
              typeof msg.credits === 'number' ? msg.credits : undefined
            );
            break;
          }
          case 'auth:guest': {
            roomManager.authenticateGuest(client, String(msg.nickname || ''));
            break;
          }
          case 'auth:logout': {
            roomManager.logout(client);
            break;
          }
          case 'room:join': {
            roomManager.joinRoom(client, String(msg.roomCode || 'GLOBAL'));
            break;
          }
          case 'room:create': {
            roomManager.createPrivateRoom(client);
            break;
          }
          case 'room:config': {
            roomManager.configureRoom(client, {
              arenaSubMode: msg.arenaSubMode,
              arenaMapKey: msg.arenaMapKey,
              weather: msg.weather,
              newSeed: Boolean(msg.newSeed),
            });
            break;
          }
          case 'bet:place': {
            roomManager.placeBet(client, Number(msg.carIndex), Number(msg.amount));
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
            roomManager.setSimControls(client, {
              simSpeed: msg.simSpeed,
              showSensorsRoom: msg.showSensorsRoom,
            });
            break;
          }
          case 'race:next_round': {
            roomManager.nextRoundLobby(client);
            break;
          }
          case 'arena:start_training': {
            roomManager.startTrainingBatch(client, Number(msg.targetRounds));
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
        }
      } catch (err) {
        console.error('WS message error:', err);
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

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EvoRace Bet server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
