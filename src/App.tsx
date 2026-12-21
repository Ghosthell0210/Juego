import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  Box,
  Gift,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  Route,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AirstrikeSnapshot,
  ArenaEventSnapshot,
  ArenaMapKey,
  ArenaSubMode,
  ArenaWeaponKind,
  DroneKind,
  DroneSnapshot,
  FitnessHistoryPoint,
  GrenadeKind,
  ProjectileSnapshot,
  RaceFinishPayload,
  ROLE_LABELS,
  RoomPhase,
  RoomSnapshot,
  SimSpeed,
  SmokeCloudSnapshot,
  SoldierRole,
  SoldierSnapshot,
  SQUAD_ROSTER,
  TrainingReportPayload,
  WeatherMode,
} from '../shared/types.ts';
import { Arena3DCanvas } from './components/Arena3DCanvas.tsx';
import { ArenaCanvas } from './components/ArenaCanvas.tsx';
import { ArenaLeaderboard } from './components/ArenaLeaderboard.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { BettingPanel } from './components/BettingPanel.tsx';
import { CombatLog } from './components/CombatLog.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FitnessTrendChart } from './components/FitnessTrendChart.tsx';
import { HistoryModal } from './components/HistoryModal.tsx';
import { ModeSelectScreen } from './components/ModeSelectScreen.tsx';
import { RaceResultModal } from './components/RaceResultModal.tsx';
import { RoomsModal } from './components/RoomsModal.tsx';
import { TrainingReportModal } from './components/TrainingReportModal.tsx';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import {
  persistDailyBonus,
  persistRaceSettlement,
  PersistentUserProfile,
  syncOrCreateUserProfile,
} from './lib/firestoreStore.ts';
import { soundManager } from './lib/soundManager.ts';

type MobileTab = 'bet' | 'leaderboard';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

const IDX_TO_ROLE: SoldierRole[] = ['assault', 'sniper', 'medic', 'cqb'];
const IDX_TO_PROJ = ['bullet', 'sniper', 'grenade', 'drone'] as const;
const IDX_TO_GRENADE: GrenadeKind[] = ['frag', 'emp', 'smoke'];
const IDX_TO_DRONE: DroneKind[] = ['recon', 'hunter'];
const IDX_TO_EV = [
  'kill',
  'grenade',
  'explosion',
  'heal',
  'melee',
  'hit',
  'destroy',
  'reload',
  'emp',
  'smoke',
  'streak_drone',
  'streak_airstrike',
] as const;
const IDX_TO_WEAPON: ArenaWeaponKind[] = [
  'rifle',
  'sniper',
  'smg',
  'grenade',
  'frag',
  'emp',
  'smoke',
  'melee',
  'zone',
  'drone',
  'airstrike',
  'barrel',
];

function mergeHistoryPoints(
  existing: FitnessHistoryPoint[],
  incoming: FitnessHistoryPoint[]
): FitnessHistoryPoint[] {
  if (incoming.length === 0) return existing;
  const next = [...existing];
  for (const pt of incoming) {
    if (next.length > 0 && next[next.length - 1].generation === pt.generation) {
      next[next.length - 1] = pt;
    } else {
      next.push(pt);
    }
  }
  return next.length > 250 ? next.slice(next.length - 250) : next;
}

function EvoRaceApp() {
  const wsRef = useRef<WebSocket | null>(null);
  const soldiersRef = useRef<SoldierSnapshot[]>([]);
  const projectilesRef = useRef<ProjectileSnapshot[]>([]);
  const smokeCloudsRef = useRef<SmokeCloudSnapshot[]>([]);
  const dronesRef = useRef<DroneSnapshot[]>([]);
  const airstrikesRef = useRef<AirstrikeSnapshot[]>([]);
  const destroyedObstaclesRef = useRef<number[]>([]);
  const arenaEventsRef = useRef<ArenaEventSnapshot[]>([]);
  const zoneRadiusRef = useRef<number>(960);
  const profileRef = useRef<PersistentUserProfile | null>(null);
  const firebaseUserRef = useRef<User | null>(null);
  const guestNicknameRef = useRef<string | null>(null);
  const myClientIdRef = useRef<string>('');
  const focusedSoldierIdRef = useRef<number>(0);
  const roomPhaseRef = useRef<RoomPhase>('LOBBY');
  const weatherRef = useRef<WeatherMode>('dry');

  const [wsReady, setWsReady] = useState(false);
  const [myClientId, setMyClientId] = useState<string>('');
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [leaderboardSoldiers, setLeaderboardSoldiers] = useState<SoldierSnapshot[]>([]);
  const [zoneRadius, setZoneRadius] = useState<number>(960);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [generation, setGeneration] = useState(1);
  const [mutationRate, setMutationRate] = useState(14);

  const lastHudSyncRef = useRef<number>(0);
  const genRef = useRef<number>(1);
  const mutRef = useRef<number>(14);
  const zoneHudRef = useRef<number>(960);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<PersistentUserProfile | null>(null);
  const [guestNickname, setGuestNickname] = useState<string | null>(null);
  const [myCredits, setMyCredits] = useState<number>(1000);

  const [authChecked, setAuthChecked] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [focusedSoldierId, setFocusedSoldierId] = useState<number>(0);
  const [selectedSquadId, setSelectedSquadId] = useState<number>(0);
  const [showSensorsLocal, setShowSensorsLocal] = useState(true);
  const [showAiDebug, setShowAiDebug] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [mobileTab, setMobileTab] = useState<MobileTab>('bet');

  const [audioMuted, setAudioMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.65);

  const [roomsOpen, setRoomsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [finishResult, setFinishResult] = useState<RaceFinishPayload | null>(null);
  const [trainingReportModal, setTrainingReportModal] = useState<TrainingReportPayload | null>(null);
  const [combatLogVersion, setCombatLogVersion] = useState(0);
  const isAutostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d');
  const [showModeSelect, setShowModeSelect] = useState(!isAutostart);

  const handleSelectMode = (arenaSubMode: ArenaSubMode) => {
    soundManager.playUiClick();
    sendWs({ type: 'room:config', arenaSubMode });
    if (arenaSubMode === 'training') {
      sendWs({ type: 'race:controls', simSpeed: 100 });
    }
    setShowModeSelect(false);
  };

  useEffect(() => {
    focusedSoldierIdRef.current = focusedSoldierId;
  }, [focusedSoldierId]);

  // Desbloqueo seguro de AudioContext en la primera interacción del usuario
  useEffect(() => {
    const unlockAudio = () => {
      if (!soundManager.isInitialized()) {
        soundManager.unlock();
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      soundManager.dispose();
    };
  }, []);

  const toggleMute = useCallback(() => {
    soundManager.unlock();
    setAudioMuted((prev) => {
      const next = !prev;
      soundManager.setMuted(next);
      return next;
    });
  }, []);

  const handleVolumeChange = (val: number) => {
    soundManager.unlock();
    setAudioVolume(val);
    soundManager.setVolume(val);
    if (val > 0 && audioMuted) {
      setAudioMuted(false);
      soundManager.setMuted(false);
    }
  };

  // Atajos de teclado globales (M audio, P ampliar mapa, 1-0 seleccionar coche / 1-3 escuadrón)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setPanelOpen((v) => !v);
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        soundManager.playUiClick();
        setViewMode((m) => (m === '3d' ? '2d' : '3d'));
      } else if (e.key === '1' || e.key === '2' || e.key === '3') {
        const sq = Number(e.key) - 1;
        setSelectedSquadId(sq);
        setFocusedSoldierId(sq * 5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleMute]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Conexión WebSocket persistente
  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = async () => {
        setWsReady(true);
        const u = firebaseUserRef.current;
        if (u && profileRef.current) {
          const idToken = await u.getIdToken();
          ws.send(
            JSON.stringify({
              type: 'auth:google',
              idToken,
              credits: profileRef.current.credits,
            })
          );
        } else if (guestNicknameRef.current) {
          ws.send(JSON.stringify({ type: 'auth:guest', nickname: guestNicknameRef.current }));
        }
      };

      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          switch (msg.type) {
            case 'ws:connected':
              myClientIdRef.current = msg.clientId;
              setMyClientId(msg.clientId);
              if (isAutostart && !firebaseUserRef.current && !guestNicknameRef.current) {
                const autoNick = 'PilotoAuto';
                guestNicknameRef.current = autoNick;
                setGuestNickname(autoNick);
                setMyCredits(1000);
                ws.send(JSON.stringify({ type: 'auth:guest', nickname: autoNick }));
              }
              break;
            case 'room:state': {
              const st: RoomSnapshot = msg.state;
              const prevPhase = roomPhaseRef.current;
              roomPhaseRef.current = st.phase;
              weatherRef.current = st.weather;
              zoneRadiusRef.current = st.zoneRadius;
              if (prevPhase !== 'RACING' && st.phase === 'RACING') {
                soundManager.playRoundStart();
              }
              if (st.phase === 'RACING' || (st.phase === 'LOBBY' && !st.lastFinish)) {
                setFinishResult(null);
              }
              const activeGen = st.arenaGeneration;
              const activeMut = st.arenaMutationRate;
              genRef.current = activeGen;
              mutRef.current = activeMut;
              zoneHudRef.current = st.zoneRadius;
              setRoom(st);
              setZoneRadius(st.zoneRadius);
              setGeneration(activeGen);
              setMutationRate(activeMut);
              setElapsedMs(st.elapsedMs);
              break;
            }
            case 'arena:soldiers_init': {
              soldiersRef.current = msg.soldiers;
              projectilesRef.current = msg.projectiles || [];
              smokeCloudsRef.current = msg.smokeClouds || [];
              dronesRef.current = msg.drones || [];
              airstrikesRef.current = msg.airstrikes || [];
              destroyedObstaclesRef.current = msg.destroyedObstacleIds || [];
              arenaEventsRef.current = [];
              soundManager.resetArenaTracking();
              setCombatLogVersion((v) => v + 1);
              const zr = typeof msg.zoneRadius === 'number' ? msg.zoneRadius : 960;
              zoneRadiusRef.current = zr;
              zoneHudRef.current = zr;
              lastHudSyncRef.current = performance.now();
              setZoneRadius(zr);
              setLeaderboardSoldiers(msg.soldiers);
              soundManager.updateFromArenaSnapshots(
                msg.soldiers,
                [],
                focusedSoldierIdRef.current,
                roomPhaseRef.current,
                weatherRef.current,
                zr
              );
              break;
            }
            case 'arena:frame': {
              zoneRadiusRef.current = msg.zr;

              const decodedSoldiers: SoldierSnapshot[] = msg.s.map((arr: any[]) => {
                const rawPath = Array.isArray(arr[22]) ? arr[22] : [];
                const aiPath: { x: number; y: number }[] = [];
                for (let pi = 0; pi + 1 < rawPath.length; pi += 2) {
                  aiPath.push({ x: Number(rawPath[pi]), y: Number(rawPath[pi + 1]) });
                }
                return {
                  id: arr[0],
                  team: arr[1],
                  role: IDX_TO_ROLE[arr[2]] ?? 'assault',
                  x: arr[3],
                  y: arr[4],
                  z: arr[18] ?? 0,
                  angle: arr[5],
                  hp: arr[6],
                  maxHp: arr[7],
                  alive: Boolean(arr[8] & 1),
                  firing: Boolean(arr[8] & 2),
                  meleeing: Boolean(arr[8] & 4),
                  healing: Boolean(arr[8] & 8),
                  inCover: Boolean(arr[8] & 16),
                  aiming: Boolean(arr[8] & 32),
                  crouching: Boolean(arr[8] & 64),
                  jumping: Boolean(arr[8] & 128),
                  reloading: Boolean(arr[8] & 256),
                  stunned: Boolean(arr[8] & 512),
                  ammo: arr[15] ?? 0,
                  maxAmmo: arr[16] ?? 20,
                  grenadesLeft: arr[17] ?? 0,
                  kills: arr[9],
                  streak: arr[19] ?? 0,
                  damageDealt: arr[10],
                  fitness:
                    arr[20] ??
                    arr[10] * 3 + arr[9] * 420 + (arr[8] & 1 ? 300 + arr[6] * 2 : 0),
                  rays: [arr[11], arr[12], arr[13], arr[14]],
                  aiState: typeof arr[21] === 'string' ? (arr[21] as SoldierSnapshot['aiState']) : undefined,
                  aiPath: aiPath.length > 0 ? aiPath : undefined,
                };
              });

              const decodedProj: ProjectileSnapshot[] = (msg.p || []).map((arr: number[]) => {
                const kind = IDX_TO_PROJ[arr[2]] ?? 'bullet';
                return {
                  id: arr[0],
                  team: arr[1],
                  kind,
                  grenadeType: kind === 'grenade' ? IDX_TO_GRENADE[arr[8] ?? 0] ?? 'frag' : undefined,
                  x: arr[3],
                  y: arr[4],
                  vx: arr[5],
                  vy: arr[6],
                  fuse: arr[7] > 0 ? arr[7] : undefined,
                };
              });

              const decodedSmoke: SmokeCloudSnapshot[] = (msg.sm || []).map((arr: number[]) => ({
                id: arr[0],
                x: arr[1],
                y: arr[2],
                radius: arr[3],
                ttl: arr[4],
                team: arr[5],
              }));

              const decodedDrones: DroneSnapshot[] = (msg.dr || []).map((arr: number[]) => ({
                id: arr[0],
                ownerId: arr[1],
                team: arr[2],
                kind: IDX_TO_DRONE[arr[3]] ?? 'recon',
                x: arr[4],
                y: arr[5],
                z: arr[6],
                angle: arr[7],
                hp: arr[8],
                maxHp: arr[9],
                stunned: Boolean(arr[10] & 1),
                firing: Boolean(arr[10] & 2),
              }));

              const decodedAirstrikes: AirstrikeSnapshot[] = (msg.as || []).map((arr: number[]) => ({
                id: arr[0],
                ownerId: arr[1],
                team: arr[2],
                startX: arr[3],
                startY: arr[4],
                endX: arr[5],
                endY: arr[6],
                radius: arr[7],
                phase: arr[8] === 0 ? 'warning' : 'striking',
                progress: arr[9],
              }));

              const decodedEvents: ArenaEventSnapshot[] = (msg.ev || []).map((arr: number[]) => ({
                seq: arr[0],
                timeMs: arr[1],
                kind: IDX_TO_EV[arr[2]] ?? 'hit',
                x: arr[3],
                y: arr[4],
                team: arr[5],
                radius: arr[6],
                actorId: arr[7] ?? -1,
                targetId: arr[8] ?? -1,
                weapon: arr[9] >= 0 ? IDX_TO_WEAPON[arr[9]] : undefined,
              }));

              soldiersRef.current = decodedSoldiers;
              projectilesRef.current = decodedProj;
              smokeCloudsRef.current = decodedSmoke;
              dronesRef.current = decodedDrones;
              airstrikesRef.current = decodedAirstrikes;
              destroyedObstaclesRef.current = Array.isArray(msg.do) ? msg.do : [];
              if (decodedEvents.length > 0) {
                arenaEventsRef.current.push(...decodedEvents);
                if (arenaEventsRef.current.length > 80) {
                  arenaEventsRef.current.splice(0, arenaEventsRef.current.length - 80);
                }
                if (decodedEvents.some((e) => e.kind !== 'hit')) {
                  setCombatLogVersion((v) => v + 1);
                }
              }

              soundManager.updateFromArenaSnapshots(
                decodedSoldiers,
                decodedEvents,
                focusedSoldierIdRef.current,
                roomPhaseRef.current,
                weatherRef.current,
                msg.zr,
                decodedDrones
              );

              const now = performance.now();
              if (msg.gen !== genRef.current) {
                genRef.current = msg.gen;
                setGeneration(msg.gen);
              }
              if (msg.mut !== mutRef.current) {
                mutRef.current = msg.mut;
                setMutationRate(msg.mut);
              }
              if (now - lastHudSyncRef.current >= 95) {
                lastHudSyncRef.current = now;
                setElapsedMs(msg.t);
                if (msg.zr !== zoneHudRef.current) {
                  zoneHudRef.current = msg.zr;
                  setZoneRadius(msg.zr);
                }
                setLeaderboardSoldiers(decodedSoldiers);
              }
              break;
            }
            case 'evo:next_gen':
              if (msg.historyPoint) {
                const pt: FitnessHistoryPoint = msg.historyPoint;
                setRoom((prev) => {
                  if (!prev) return prev;
                  return {
                    ...prev,
                    arenaGeneration: msg.generation ?? prev.arenaGeneration,
                    arenaMutationRate: msg.mutationRate ?? prev.arenaMutationRate,
                    arenaBestFitnessRecord: msg.bestFitness ?? prev.arenaBestFitnessRecord,
                    arenaFitnessHistory: mergeHistoryPoints(prev.arenaFitnessHistory, [pt]),
                  };
                });
              }
              showToast(
                `Generación ${msg.generation} iniciada · Mutación ${msg.mutationRate}%${
                  msg.improved ? ' (Nuevo avance)' : ''
                }`
              );
              break;
            case 'arena:training_progress': {
              const incomingPoints: FitnessHistoryPoint[] = Array.isArray(msg.historyPoints)
                ? msg.historyPoints
                : [];
              setGeneration(msg.arenaGeneration);
              setMutationRate(msg.arenaMutationRate);
              setRoom((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  arenaGeneration: msg.arenaGeneration ?? prev.arenaGeneration,
                  arenaMutationRate: msg.arenaMutationRate ?? prev.arenaMutationRate,
                  arenaBestFitnessRecord:
                    msg.arenaBestFitnessRecord ?? prev.arenaBestFitnessRecord,
                  trainingBatch: msg.trainingBatch ?? prev.trainingBatch,
                  arenaFitnessHistory: mergeHistoryPoints(
                    prev.arenaFitnessHistory,
                    incomingPoints
                  ),
                };
              });
              break;
            }
            case 'arena:training_completed': {
              const report: TrainingReportPayload = msg.report;
              setTrainingReportModal(report);
              showToast(
                `Entrenamiento completado: ${report.roundsCompleted} rondas (Gen ${report.startGeneration} → ${report.endGeneration})`
              );
              break;
            }
            case 'user:credits':
              setMyCredits(msg.credits);
              break;
            case 'user:bonus_claimed': {
              setMyCredits(msg.credits);
              showToast('Bono diario de +500 pts acreditado');
              if (firebaseUserRef.current && profileRef.current) {
                const updated = {
                  ...profileRef.current,
                  credits: msg.credits,
                  lastDailyBonusAt: msg.claimedAtIso,
                };
                profileRef.current = updated;
                setUserProfile(updated);
                await persistDailyBonus(
                  firebaseUserRef.current.uid,
                  msg.credits,
                  msg.claimedAtIso
                );
              }
              break;
            }
            case 'race:finished': {
              roomPhaseRef.current = 'FINISHED';
              const finishPayload: RaceFinishPayload = msg.payload;
              setFinishResult(finishPayload);
              const mySettle = finishPayload.settlements.find(
                (s) =>
                  (firebaseUserRef.current && !s.isGuest && s.uid === firebaseUserRef.current.uid) ||
                  s.clientId === myClientIdRef.current
              );
              soundManager.playVictoryFanfare(mySettle?.status === 'won');
              if (mySettle) {
                setMyCredits(mySettle.newCredits);
              }
              if (firebaseUserRef.current && profileRef.current) {
                try {
                  const nextProf = await persistRaceSettlement(
                    firebaseUserRef.current,
                    profileRef.current,
                    finishPayload
                  );
                  profileRef.current = nextProf;
                  setUserProfile(nextProf);
                  setMyCredits(nextProf.credits);
                } catch (err) {
                  console.error('Error guardando liquidación en Firestore:', err);
                }
              }
              break;
            }
            case 'error':
              showToast(msg.message || 'Error en la sala');
              break;
          }
        } catch (err) {
          console.error('Error procesando mensaje WS:', err);
        }
      };

      ws.onclose = () => {
        setWsReady(false);
        if (!closed) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [showToast]);

  // Sincronizar saldo personal desde room.participants
  useEffect(() => {
    if (!room || !myClientId) return;
    const me = room.participants.find((p) => p.clientId === myClientId);
    if (me) {
      setMyCredits(me.credits);
    }
  }, [room, myClientId]);

  // Listener de Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      firebaseUserRef.current = user;
      setFirebaseUser(user);
      if (user) {
        try {
          setAuthLoading(true);
          const prof = await syncOrCreateUserProfile(user);
          profileRef.current = prof;
          setUserProfile(prof);
          setMyCredits(prof.credits);
          guestNicknameRef.current = null;
          setGuestNickname(null);

          if (wsRef.current?.readyState === WebSocket.OPEN) {
            const idToken = await user.getIdToken();
            wsRef.current.send(
              JSON.stringify({
                type: 'auth:google',
                idToken,
                credits: prof.credits,
              })
            );
          }
        } catch (err) {
          setAuthError('No se pudo cargar tu perfil desde Firestore.');
          console.error(err);
        } finally {
          setAuthLoading(false);
          setAuthChecked(true);
        }
      } else {
        profileRef.current = null;
        setUserProfile(null);
        setAuthChecked(true);
      }
    });
    return () => unsub();
  }, []);

  const handleGoogleLogin = async () => {
    soundManager.unlock();
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      showToast('Sesión de Google iniciada correctamente');
    } catch (err: any) {
      const code = err?.code || '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `El dominio "${host}" no está autorizado en Firebase Auth. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains, o entra ahora con "Entrar como Invitado".`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'El navegador bloqueó la ventana emergente de Google. Permite pop-ups para este sitio o entra como Invitado.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Inicio de sesión cancelado. Puedes reintentar o entrar como Invitado.');
      } else {
        setAuthError(
          err?.message || 'No se pudo iniciar sesión con Google. Prueba con "Entrar como Invitado".'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGuestLogin = (nickname: string) => {
    soundManager.unlock();
    const clean = nickname.trim() || 'PilotoInvitado';
    guestNicknameRef.current = clean;
    setGuestNickname(clean);
    setMyCredits(1000);
    sendWs({ type: 'auth:guest', nickname: clean });
  };

  const handleLogout = async () => {
    sendWs({ type: 'auth:logout' });
    if (firebaseUser) {
      await signOut(auth);
    }
    guestNicknameRef.current = null;
    setGuestNickname(null);
    setRoom(null);
    soldiersRef.current = [];
    projectilesRef.current = [];
    smokeCloudsRef.current = [];
    dronesRef.current = [];
    airstrikesRef.current = [];
    destroyedObstaclesRef.current = [];
    arenaEventsRef.current = [];
    soundManager.resetArenaTracking();
    setCombatLogVersion((v) => v + 1);
    setLeaderboardSoldiers([]);
    setFinishResult(null);
  };

  const handleSelectSoldier = useCallback((id: number) => {
    soundManager.playUiClick();
    setFocusedSoldierId(id);
    setSelectedSquadId(Math.floor(id / 5));
  }, []);

  const handleSelectSquad = useCallback((team: number) => {
    soundManager.playUiClick();
    setSelectedSquadId(team);
    setFocusedSoldierId(team * 5);
  }, []);

  const isAuthenticated = Boolean(firebaseUser || guestNickname);
  const activeDisplayName = userProfile?.displayName || guestNickname || 'Operador';
  const myBet = room?.bets.find((b) => b.clientId === myClientId);
  const isHostOrGlobal = Boolean(room && (room.isGlobal || room.hostClientId === myClientId));

  // Datos de telemetría para barra superior dedicada fuera del mapa
  const squadAliveCounts = [0, 1, 2].map(
    (t) => leaderboardSoldiers.filter((s) => s.team === t && s.alive).length
  );
  const focusedSoldier = leaderboardSoldiers.find((s) => s.id === focusedSoldierId);
  const focusedSquadMeta = focusedSoldier ? SQUAD_ROSTER[focusedSoldier.team] : SQUAD_ROSTER[0];
  const formattedTime = (elapsedMs / 1000).toFixed(2);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!isAuthenticated || showModeSelect) {
      document.body.dataset.state = 'title';
    } else if (finishResult) {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [isAuthenticated, showModeSelect, finishResult]);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#06080D] text-slate-100 overflow-x-hidden">
      {/* Barra Superior (3 Zonas · >=44px táctil) */}
      <header className="min-h-[56px] border-b border-[#243044] bg-[#0B0F19] px-2.5 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
        {/* Zona 1: Wordmark */}
        <div className="flex items-center shrink-0">
          <span className="font-display font-bold text-base sm:text-lg tracking-tight text-white whitespace-nowrap">
            EvoRace Bet
          </span>
        </div>

        {/* Zona 2: Navegación */}
        <nav
          aria-label="Navegación principal"
          className="flex items-center gap-1 sm:gap-5 text-xs sm:text-sm font-semibold text-slate-300"
        >
          <button
            type="button"
            onClick={() => {
              setRoomsOpen(false);
              setHistoryOpen(false);
            }}
            className={`min-h-[44px] px-2 sm:px-2.5 hover:text-white transition-colors whitespace-nowrap shrink-0 text-white rounded-lg ${focusRing}`}
          >
            <span className="sm:hidden">Arena</span>
            <span className="hidden sm:inline">Arena en Vivo</span>
          </button>
          <button
            type="button"
            onClick={() => setRoomsOpen(true)}
            disabled={!room}
            className={`min-h-[44px] px-2 sm:px-2.5 hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 flex items-center gap-1.5 rounded-lg ${focusRing}`}
          >
            <Users className="w-4 h-4 text-cyan-400 hidden sm:inline" aria-hidden="true" />
            Salas {room ? `(${room.roomCode})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setShowModeSelect(true)}
            disabled={room?.phase === 'RACING'}
            title={room?.phase === 'RACING' ? 'Disponible al finalizar la ronda actual' : 'Cambiar submodo de arena'}
            className={`min-h-[44px] px-2 sm:px-2.5 text-cyan-400 hover:text-cyan-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 rounded-lg ${focusRing}`}
          >
            Submodo
          </button>
        </nav>

        {/* Zona 3: Saldo + Bono Diario + Cuenta */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isAuthenticated && (
            <>
              <div className="text-right hidden sm:block">
                <div className="text-xs font-mono font-bold tabular-nums text-amber-300">
                  {myCredits.toLocaleString()} pts
                </div>
                <div className="text-[11px] text-slate-300 truncate max-w-[130px]">
                  {activeDisplayName}
                </div>
              </div>

              {myCredits === 0 && (
                <button
                  type="button"
                  onClick={() => sendWs({ type: 'user:claim_bonus' })}
                  className={`min-h-[44px] px-3 py-1.5 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 ${focusRing}`}
                >
                  <Gift className="w-4 h-4" aria-hidden="true" />
                  Bono +500
                </button>
              )}

              <button
                type="button"
                onClick={handleLogout}
                aria-label="Cambiar cuenta o cerrar sesión"
                title="Cambiar cuenta o salir"
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#0F1420] hover:bg-slate-800 border border-[#243044] rounded-lg text-slate-200 hover:text-white transition-colors shrink-0 ${focusRing}`}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Barra de Telemetría Dedicada (Fuera del Mapa, Cero Obstrucción) */}
      {room && (
        <div
          aria-label="Barra de telemetría de escenario y controles de vista"
          className="border-b border-[#243044] bg-[#0F1420] px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="font-display font-bold text-sm text-white">
              {room.arenaMap.name}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className={room.weather === 'wet' ? 'text-cyan-300 font-semibold' : 'text-amber-300 font-semibold'}>
              {room.weather === 'wet' ? 'Tormenta' : 'Despejado'}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-200">
              Gen {generation}
            </span>
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-300 hidden sm:inline">
              Mut {mutationRate}%
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-bold text-cyan-300">
              {formattedTime}s
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>

            <span className="inline-flex items-center gap-2 font-mono tabular-nums font-semibold">
              {SQUAD_ROSTER.map((sq, idx) => (
                <span key={sq.index} style={{ color: sq.color }}>
                  {sq.code} {squadAliveCounts[idx]}/5
                </span>
              ))}
            </span>
            {room.trainingBatch?.active && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-bold text-amber-300">
                  Lote {room.trainingBatch.completedRounds}/{room.trainingBatch.targetRounds}
                </span>
              </>
            )}
            {zoneRadius < 950 && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-rose-300">
                  Zona {zoneRadius}m
                </span>
              </>
            )}
            {focusedSoldier && (
              <>
                <span className="text-slate-600 hidden md:inline" aria-hidden="true">·</span>
                <span className="hidden md:inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-200">
                  <span
                    className="w-2.5 h-2.5 rounded-sm inline-block"
                    style={{ backgroundColor: focusedSquadMeta?.color }}
                    aria-hidden="true"
                  />
                  <span>
                    {focusedSquadMeta?.code}
                    {(focusedSoldier.id % 5) + 1}·{ROLE_LABELS[focusedSoldier.role].short}
                  </span>
                  <span className="text-slate-400">
                    {focusedSoldier.alive ? `${focusedSoldier.hp} HP` : 'KIA'}
                  </span>
                  {focusedSoldier.alive && (
                    <>
                      <span className="text-cyan-300">
                        {focusedSoldier.reloading
                          ? 'REC'
                          : `${focusedSoldier.ammo}/${focusedSoldier.maxAmmo}`}
                      </span>
                      <span className="text-slate-400">{focusedSoldier.grenadesLeft}G</span>
                      {focusedSoldier.stunned ? (
                        <span className="text-cyan-300 font-bold">PEM</span>
                      ) : focusedSoldier.jumping ? (
                        <span className="text-emerald-300 font-bold">SALTO</span>
                      ) : focusedSoldier.crouching ? (
                        <span className="text-amber-300 font-bold">AGACHADO</span>
                      ) : focusedSoldier.aiming ? (
                        <span className="text-sky-300 font-bold">MIRA</span>
                      ) : null}
                    </>
                  )}
                  <span className="text-amber-300">{focusedSoldier.kills}B</span>
                  {focusedSoldier.streak >= 2 && (
                    <span
                      className="text-rose-300 font-bold"
                      title="Racha de bajas activa"
                    >
                      R{focusedSoldier.streak}
                    </span>
                  )}
                </span>
              </>
            )}
          </div>

          {/* Controles rápidos de Vista 2D/3D, Audio y Expansión de Mapa */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Modo de visualización 2D o 3D"
              className="flex items-center gap-0.5 bg-[#090D16] border border-[#243044] rounded-lg p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === '2d'}
                onClick={() => {
                  soundManager.playUiClick();
                  setViewMode('2d');
                }}
                title="Mapa táctico 2D (tecla V)"
                className={`min-h-[36px] px-2.5 rounded-md text-xs font-mono font-bold transition-colors ${focusRing} ${
                  viewMode === '2d'
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                2D
              </button>
              <button
                type="button"
                aria-pressed={viewMode === '3d'}
                onClick={() => {
                  soundManager.playUiClick();
                  setViewMode('3d');
                }}
                title="Modelado 3D interactivo (tecla V)"
                className={`min-h-[36px] px-2.5 rounded-md text-xs font-mono font-bold flex items-center gap-1 transition-colors ${focusRing} ${
                  viewMode === '3d'
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Box className="w-3.5 h-3.5" aria-hidden="true" />
                3D
              </button>
            </div>

            <button
              type="button"
              aria-pressed={showAiDebug}
              onClick={() => {
                soundManager.playUiClick();
                setShowAiDebug((v) => !v);
              }}
              title="Mostrar rutas A* y estado táctico de la IA"
              className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${focusRing} ${
                showAiDebug
                  ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                  : 'bg-[#090D16] border-[#243044] text-slate-200 hover:text-white'
              }`}
            >
              <Route className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Rutas e IA</span>
            </button>

            <div className="flex items-center gap-1.5 bg-[#090D16] border border-[#243044] rounded-lg px-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-pressed={!audioMuted}
                aria-label={audioMuted ? 'Activar audio procedural (tecla M)' : 'Silenciar audio procedural (tecla M)'}
                title="Audio procedural (tecla M)"
                className={`min-h-[40px] px-2 flex items-center gap-1.5 text-xs font-semibold rounded-md ${
                  audioMuted ? 'text-slate-400' : 'text-cyan-300'
                } ${focusRing}`}
              >
                {audioMuted ? (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{audioMuted ? 'Silencio' : 'Audio'}</span>
              </button>
              <label htmlFor="audio-volume-slider" className="sr-only">
                Volumen del simulador
              </label>
              <input
                id="audio-volume-slider"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMuted ? 0 : audioVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className={`w-16 accent-cyan-400 cursor-pointer hidden sm:block ${focusRing}`}
              />
            </div>

            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              aria-expanded={panelOpen}
              aria-label={panelOpen ? 'Ocultar panel lateral para ampliar mapa (tecla P)' : 'Mostrar panel de apuestas y telemetría (tecla P)'}
              title="Ampliar o contraer mapa (tecla P)"
              className={`hidden lg:inline-flex min-h-[40px] px-3 py-1.5 bg-[#090D16] hover:bg-slate-800 border border-[#243044] rounded-lg text-xs font-semibold text-slate-200 items-center gap-1.5 whitespace-nowrap ${focusRing}`}
            >
              {panelOpen ? (
                <>
                  <PanelRightClose className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                  Ampliar mapa
                </>
              ) : (
                <>
                  <PanelRightOpen className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                  Mostrar panel
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Escenario Principal (Mapa Grande sin Obstrucciones + Panel Plegable) */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-2.5 sm:p-3.5 w-full lg:overflow-hidden">
        {/* Escenario Canvas 2D / 3D */}
        <section
          aria-label={`Arena táctica de combate ${viewMode.toUpperCase()}`}
          className="flex-1 min-h-[360px] sm:min-h-[460px] lg:min-h-0 lg:h-full flex flex-col"
        >
          {room ? (
            viewMode === '3d' ? (
              <Arena3DCanvas
                arenaMap={room.arenaMap}
                weather={room.weather}
                soldiersRef={soldiersRef}
                projectilesRef={projectilesRef}
                smokeCloudsRef={smokeCloudsRef}
                dronesRef={dronesRef}
                airstrikesRef={airstrikesRef}
                destroyedObstaclesRef={destroyedObstaclesRef}
                arenaEventsRef={arenaEventsRef}
                zoneRadiusRef={zoneRadiusRef}
                squadsMeta={room.squadsMeta || SQUAD_ROSTER}
                focusedSoldierId={focusedSoldierId}
                onSelectSoldier={handleSelectSoldier}
                showSensors={showSensorsLocal}
                showAiDebug={showAiDebug}
                phase={room.phase}
              />
            ) : (
              <ArenaCanvas
                arenaMap={room.arenaMap}
                weather={room.weather}
                soldiersRef={soldiersRef}
                projectilesRef={projectilesRef}
                smokeCloudsRef={smokeCloudsRef}
                dronesRef={dronesRef}
                airstrikesRef={airstrikesRef}
                destroyedObstaclesRef={destroyedObstaclesRef}
                arenaEventsRef={arenaEventsRef}
                zoneRadiusRef={zoneRadiusRef}
                squadsMeta={room.squadsMeta || SQUAD_ROSTER}
                focusedSoldierId={focusedSoldierId}
                onSelectSoldier={handleSelectSoldier}
                showSensors={showSensorsLocal}
                showAiDebug={showAiDebug}
                generation={generation}
                phase={room.phase}
              />
            )
          ) : (
            <div className="flex-1 bg-[#0F1420] border border-[#243044] rounded-xl flex items-center justify-center text-sm text-slate-300">
              {wsReady ? 'Cargando arena...' : 'Conectando al servidor de simulación 60 Hz...'}
            </div>
          )}
        </section>

        {/* Columna Lateral Plegable (Apuestas + Telemetría) */}
        {room && (
          <aside
            aria-label="Apuestas y clasificación"
            className={`w-full lg:w-[380px] shrink-0 flex flex-col gap-3 lg:h-full lg:overflow-y-auto lg:pr-1 transition-opacity duration-200 ${
              panelOpen ? 'flex' : 'flex lg:hidden'
            }`}
          >
            {/* Selector táctil móvil vertical */}
            <div
              role="tablist"
              aria-label="Vista móvil"
              className="grid grid-cols-2 gap-1 p-1 bg-[#0F1420] border border-[#243044] rounded-lg lg:hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'bet'}
                onClick={() => setMobileTab('bet')}
                className={`min-h-[44px] py-2 text-xs font-bold rounded-md transition-colors ${focusRing} ${
                  mobileTab === 'bet' ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'
                }`}
              >
                Apuestas ({myCredits.toLocaleString()} pts)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'leaderboard'}
                onClick={() => setMobileTab('leaderboard')}
                className={`min-h-[44px] py-2 text-xs font-bold rounded-md transition-colors ${focusRing} ${
                  mobileTab === 'leaderboard' ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'
                }`}
              >
                Escuadrones (15)
              </button>
            </div>

            <div className={`${mobileTab === 'leaderboard' ? 'block' : 'hidden'} lg:block`}>
              <FitnessTrendChart
                history={room.arenaFitnessHistory}
                generation={generation}
                canReset={isHostOrGlobal && room.phase !== 'RACING'}
                onResetEvolution={() => {
                  soundManager.playUiClick();
                  sendWs({ type: 'evo:reset' });
                  showToast('Cerebros reiniciados a Generación 1');
                }}
              />
            </div>

            <div className={`${mobileTab === 'bet' ? 'block' : 'hidden'} lg:block`}>
              <BettingPanel
                room={room}
                myClientId={myClientId}
                myCredits={myCredits}
                selectedSquadId={selectedSquadId}
                onSelectSquad={handleSelectSquad}
                onConfigRoom={(cfg: {
                  arenaSubMode?: ArenaSubMode;
                  arenaMapKey?: ArenaMapKey;
                  weather?: WeatherMode;
                  newSeed?: boolean;
                }) => {
                  soundManager.playUiClick();
                  sendWs({ type: 'room:config', ...cfg });
                }}
                onPlaceBet={(carIndex, amount) => {
                  soundManager.playBetConfirm();
                  sendWs({ type: 'bet:place', carIndex, amount });
                }}
                onCancelBet={() => {
                  soundManager.playUiClick();
                  sendWs({ type: 'bet:cancel' });
                }}
                onStartRace={() => {
                  soundManager.unlock();
                  sendWs({ type: 'race:start' });
                }}
                onNextRound={() => {
                  soundManager.playUiClick();
                  sendWs({ type: 'race:next_round' });
                }}
                onSetControls={(ctrl: { simSpeed?: SimSpeed }) => {
                  soundManager.playUiClick();
                  sendWs({ type: 'race:controls', ...ctrl });
                }}
                showSensorsLocal={showSensorsLocal}
                onToggleSensorsLocal={() => {
                  soundManager.playUiClick();
                  setShowSensorsLocal((v) => !v);
                }}
                onStartTrainingBatch={(rounds) => {
                  soundManager.unlock();
                  sendWs({ type: 'arena:start_training', targetRounds: rounds });
                }}
                onStopTrainingBatch={() => {
                  soundManager.playUiClick();
                  sendWs({ type: 'arena:stop_training' });
                }}
                onOpenTrainingReport={() => {
                  soundManager.playUiClick();
                  if (room.lastTrainingReport) {
                    setTrainingReportModal(room.lastTrainingReport);
                  }
                }}
              />
            </div>

            <div className={`${mobileTab === 'leaderboard' ? 'block' : 'hidden'} lg:block space-y-3`}>
              <ArenaLeaderboard
                soldiers={leaderboardSoldiers}
                squadPools={room.carPools}
                squadsMeta={room.squadsMeta || SQUAD_ROSTER}
                focusedSoldierId={focusedSoldierId}
                myBetSquadIndex={myBet?.carIndex}
                onSelectSoldier={handleSelectSoldier}
              />
              <CombatLog
                arenaEventsRef={arenaEventsRef}
                version={combatLogVersion}
                squadsMeta={room.squadsMeta || SQUAD_ROSTER}
                phase={room.phase}
                onSelectSoldier={handleSelectSoldier}
              />
            </div>
          </aside>
        )}
      </main>

      {/* Región accesible aria-live para anuncios de evolución y estado */}
      <div aria-live="polite" className="sr-only">
        {toast || ''}
      </div>

      {/* Toast visual discreto */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-[#0F1420] border border-cyan-400/60 text-white px-4 py-2.5 rounded-lg text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {/* Modales */}
      <AuthModal
        open={authChecked && !isAuthenticated}
        onGoogleLogin={handleGoogleLogin}
        onGuestLogin={handleGuestLogin}
        loading={authLoading}
        error={authError}
      />

      {room && (
        <RoomsModal
          open={roomsOpen}
          onClose={() => setRoomsOpen(false)}
          room={room}
          onJoinRoom={(code) => sendWs({ type: 'room:join', roomCode: code })}
          onCreatePrivateRoom={() => sendWs({ type: 'room:create' })}
        />
      )}

      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        googleUid={firebaseUser?.uid || null}
      />

      <RaceResultModal
        result={finishResult}
        myClientId={myClientId}
        isHostOrGlobal={isHostOrGlobal}
        onNextRound={() => {
          setFinishResult(null);
          sendWs({ type: 'race:next_round' });
        }}
        onDismiss={() => setFinishResult(null)}
      />

      <TrainingReportModal
        report={trainingReportModal}
        onClose={() => setTrainingReportModal(null)}
        onRunAnother={(rounds) => {
          setTrainingReportModal(null);
          soundManager.unlock();
          sendWs({ type: 'arena:start_training', targetRounds: rounds });
        }}
      />

      {showModeSelect && isAuthenticated && (
        <ModeSelectScreen onSelectMode={handleSelectMode} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <EvoRaceApp />
    </ErrorBoundary>
  );
}
