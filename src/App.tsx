import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  ArrowLeft,
  Box,
  Gift,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RotateCcw,
  Route,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AchievementId,
  AiTelemetryOverlay,
  AirstrikeKind,
  AirstrikeSnapshot,
  AMMO_CATALOG,
  AmmoType,
  ArenaEventSnapshot,
  ArenaMapData,
  ArenaMapKey,
  ArenaSubMode,
  ArenaWeaponKind,
  BetMarketType,
  DEFAULT_TEAM_COUNT,
  DeployableKind,
  DeployableSnapshot,
  DoorSnapshot,
  DoorState,
  DroneKind,
  DroneSnapshot,
  FireZoneSnapshot,
  FitnessHistoryPoint,
  getSquadsMeta,
  GraphicsQualitySetting,
  GraphicsQualityTier,
  GrenadeKind,
  MatchMode,
  MatchObjectiveState,
  MissionId,
  OpticKind,
  ProgressionSnapshot,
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
  SquadCustomProfile,
  TacticalActionKind,
  TrainingReportPayload,
  WEAPON_CATALOG,
  WeaponId,
  WeatherMode,
} from '../shared/types.ts';
import { Arena3DCanvas } from './components/Arena3DCanvas.tsx';
import { ArenaCanvas } from './components/ArenaCanvas.tsx';
import { OfflineArenaController } from './lib/offlineArena.ts';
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
import { SquadCustomizerModal } from './components/SquadCustomizerModal.tsx';
import { MissionsModal } from './components/MissionsModal.tsx';
import { GenerationDuelModal } from './components/GenerationDuelModal.tsx';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import {
  PersistentUserProfile,
  syncOrCreateUserProfile,
} from './lib/firestoreStore.ts';
import { getWsUrl } from './lib/serverEndpoint.ts';
import { soundManager } from './lib/soundManager.ts';

type MobileTab = 'bet' | 'leaderboard';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

const IDX_TO_ROLE: SoldierRole[] = ['assault', 'sniper', 'medic', 'cqb'];
const IDX_TO_PROJ = ['bullet', 'sniper', 'grenade', 'drone', 'rocket'] as const;
const IDX_TO_GRENADE: GrenadeKind[] = ['frag', 'emp', 'smoke', 'flashbang'];
const IDX_TO_DRONE: DroneKind[] = ['recon', 'hunter', 'kamikaze', 'swarm'];
const IDX_TO_DEPLOYABLE: DeployableKind[] = [
  'sentry_turret',
  'supply_drop',
  'emp_jammer',
  'trophy_system',
  'claymore_mine',
  'field_medic',
];
const IDX_TO_AIRSTRIKE_KIND: AirstrikeKind[] = ['he', 'smoke', 'napalm'];
const IDX_TO_AMMO: AmmoType[] = ['fmj', 'ap', 'jhp'];
const IDX_TO_WEAPON_ID: WeaponId[] = [
  'mk18',
  'scar_h',
  'ak103',
  'm24',
  'mk14',
  'awm',
  'm870',
  'mpx',
  'p90',
  'mp5',
  'vector',
  'usp45',
  'm4a1',
  'hk416',
  'g36c',
  'famas',
  'fal',
  'm249',
  'pkm',
  'sr25',
  'vss',
  'barrett',
  'saiga12',
  'aa12',
  'ump45',
  'mp7',
  'deagle',
  'm32',
];
const IDX_TO_DOOR_STATE: DoorState[] = ['closed', 'ajar', 'open', 'breached'];
const IDX_TO_OPTIC: OpticKind[] = ['holo', 'acog', 'scope', 'iron'];
const IDX_TO_TACTICAL_ACTION: TacticalActionKind[] = [
  'none',
  'kick_door',
  'peek_door',
  'pie_corner',
  'shield_advance',
];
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
  'flash',
  'ricochet',
  'penetration',
  'downed',
  'revive',
  'bandage',
  'streak_sentry',
  'streak_supply',
  'streak_jammer',
  'door_peek',
  'door_open',
  'door_breach',
  'shield_block',
  'streak_smoke_mortar',
  'streak_napalm',
  'streak_trophy',
  'streak_kamikaze',
  'streak_swarm',
  'streak_medic',
  'streak_claymore',
  'streak_juggernaut',
  'streak_reinforce',
  'trophy_intercept',
  'claymore_trip',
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
  'shotgun',
  'pistol',
  'flashbang',
  'sentry',
  'jammer',
  'bleed',
  'shield',
  'claymore',
  'napalm',
  'carbine',
  'battle_rifle',
  'lmg',
  'dmr',
  'launcher',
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
  const deployablesRef = useRef<DeployableSnapshot[]>([]);
  const doorsRef = useRef<DoorSnapshot[]>([]);
  const arenaMapRef = useRef<ArenaMapData | null>(null);
  const airstrikesRef = useRef<AirstrikeSnapshot[]>([]);
  const fireZonesRef = useRef<FireZoneSnapshot[]>([]);
  const destroyedObstaclesRef = useRef<number[]>([]);
  const arenaEventsRef = useRef<ArenaEventSnapshot[]>([]);
  const zoneRadiusRef = useRef<number>(960);
  const objectivesRef = useRef<MatchObjectiveState | null>(null);
  const aiOverlayRef = useRef<AiTelemetryOverlay | null>(null);
  const profileRef = useRef<PersistentUserProfile | null>(null);
  const firebaseUserRef = useRef<User | null>(null);
  const guestNicknameRef = useRef<string | null>(null);
  const guestSessionIdRef = useRef<string | null>(
    typeof window !== 'undefined' ? window.sessionStorage.getItem('evorace_guest_session_id') : null
  );
  const myParticipantKeyRef = useRef<string | null>(null);
  const myClientIdRef = useRef<string>('');
  const focusedSoldierIdRef = useRef<number>(0);
  const roomPhaseRef = useRef<RoomPhase>('LOBBY');
  const weatherRef = useRef<WeatherMode>('dry');
  const simSpeedRef = useRef<SimSpeed>(1);

  const offlineCtrlRef = useRef<OfflineArenaController | null>(null);
  const offlineModeRef = useRef<boolean>(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [wsReady, setWsReady] = useState(false);
  const [myClientId, setMyClientId] = useState<string>('');
  const [myParticipantKey, setMyParticipantKey] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [leaderboardSoldiers, setLeaderboardSoldiers] = useState<SoldierSnapshot[]>([]);
  const [zoneRadius, setZoneRadius] = useState<number>(960);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [generation, setGeneration] = useState(1);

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
  const [showSensorsLocal, setShowSensorsLocal] = useState(false);
  const [showAiDebug, setShowAiDebug] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('bet');

  const [audioMuted, setAudioMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.65);

  const [roomsOpen, setRoomsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [missionsOpen, setMissionsOpen] = useState(false);
  const [duelsOpen, setDuelsOpen] = useState(false);
  const [showAiOverlay, setShowAiOverlay] = useState(false);
  const [progression, setProgression] = useState<ProgressionSnapshot | null>(null);
  const [finishResult, setFinishResult] = useState<RaceFinishPayload | null>(null);
  const [trainingReportModal, setTrainingReportModal] = useState<TrainingReportPayload | null>(null);
  const [combatLogVersion, setCombatLogVersion] = useState(0);
  const isAutostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d');
  const [qualitySetting, setQualitySetting] = useState<GraphicsQualitySetting>(() => {
    if (typeof window === 'undefined') return 'auto';
    const saved = window.localStorage.getItem('evorace_gfx_quality');
    return saved === 'low' || saved === 'medium' || saved === 'high' || saved === 'auto'
      ? saved
      : 'auto';
  });
  const [resolvedQuality, setResolvedQuality] = useState<GraphicsQualityTier>('medium');
  const [screen, setScreen] = useState<'menu' | 'game'>(isAutostart ? 'game' : 'menu');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canFullscreen =
    typeof document !== 'undefined' && Boolean(document.documentElement?.requestFullscreen);
  const lastTrainingLaunchAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    soundManager.playUiClick();
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignorado en WebViews o navegadores que restringen Fullscreen API
    }
  }, []);

  const handleChangeQuality = (next: GraphicsQualitySetting) => {
    soundManager.playUiClick();
    setQualitySetting(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('evorace_gfx_quality', next);
    }
  };

  const handleLaunchTurboTraining = (rounds = 109) => {
    soundManager.unlock();
    const now = Date.now();
    if (now - lastTrainingLaunchAtRef.current < 1200) {
      setPanelOpen(true);
      setScreen('game');
      return;
    }
    lastTrainingLaunchAtRef.current = now;

    const isPrivateHostNow = Boolean(
      room &&
        !room.isGlobal &&
        (room.hostClientId === myClientId || (firebaseUser?.uid && room.hostUid === firebaseUser.uid))
    );
    if (isPrivateHostNow && room) {
      if (room.trainingBatch?.active) {
        setPanelOpen(true);
        setScreen('game');
        return;
      }
      sendWs({ type: 'arena:start_training', targetRounds: rounds });
    } else {
      sendWs({
        type: 'room:create',
        arenaSubMode: 'training',
        arenaMapKey: room?.arenaMap.key,
        weather: room?.weather,
        teamCount: room?.teamCount,
        autoStartTraining: true,
        targetRounds: rounds,
      });
    }
    setPanelOpen(true);
    setScreen('game');
  };

  const handleSelectMode = (arenaSubMode: ArenaSubMode) => {
    soundManager.playUiClick();
    if (arenaSubMode === 'training') {
      handleLaunchTurboTraining(109);
      return;
    }
    simSpeedRef.current = 1;
    if (room && !room.isGlobal) {
      const isPrivateHostNow =
        room.hostClientId === myClientId ||
        Boolean(firebaseUser?.uid && room.hostUid === firebaseUser.uid);
      if (!isPrivateHostNow) {
        sendWs({ type: 'room:join', roomCode: 'GLOBAL' });
      } else {
        if (room.trainingBatch?.active) {
          sendWs({ type: 'arena:stop_training' });
        }
        if (room.simSpeed > 1) {
          sendWs({ type: 'race:controls', simSpeed: 1 });
        }
        sendWs({ type: 'room:config', arenaSubMode: 'rookie' });
      }
    } else if (room?.isGlobal) {
      if (room.simSpeed > 1) {
        sendWs({ type: 'race:controls', simSpeed: 1 });
      }
      if (room.phase === 'LOBBY') {
        sendWs({ type: 'room:config', arenaSubMode: 'rookie' });
      }
    }
    setPanelOpen(false);
    setScreen('game');
  };

  useEffect(() => {
    focusedSoldierIdRef.current = focusedSoldierId;
  }, [focusedSoldierId]);

  // Desbloqueo y recuperación automática de AudioContext en interacciones del usuario
  useEffect(() => {
    const unlockAudio = () => {
      if (soundManager.needsResume()) {
        soundManager.unlock();
      }
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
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
      } else if (e.key >= '1' && e.key <= '6') {
        const sq = Number(e.key) - 1;
        const maxSquads = room?.squadsMeta?.length ?? room?.teamCount ?? DEFAULT_TEAM_COUNT;
        if (sq < maxSquads) {
          setSelectedSquadId(sq);
          setFocusedSoldierId(sq * 5);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleMute, room?.squadsMeta?.length, room?.teamCount]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    if (offlineModeRef.current && offlineCtrlRef.current) {
      offlineCtrlRef.current.handleCommand(payload);
      return;
    }
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const enterOfflineMode = useCallback(() => {
    if (offlineModeRef.current) return;
    offlineModeRef.current = true;
    setOfflineMode(true);
    setFinishResult(null);
    setMyClientId('offline-local');
    setMyParticipantKey('offline:local');
    if (!guestNicknameRef.current && !firebaseUserRef.current) {
      guestNicknameRef.current = 'Offline';
      setGuestNickname('Offline');
    }
    const ctrl = new OfflineArenaController({
      onRoomState: (st) => {
        const prevPhase = roomPhaseRef.current;
        roomPhaseRef.current = st.phase;
        weatherRef.current = st.weather;
        simSpeedRef.current = st.simSpeed;
        zoneRadiusRef.current = st.zoneRadius;
        arenaMapRef.current = st.arenaMap;
        if (prevPhase !== 'RACING' && st.phase === 'RACING') {
          soundManager.playRoundStart();
        }
        if (st.phase === 'RACING' || (st.phase === 'LOBBY' && !st.lastFinish)) {
          setFinishResult(null);
        }
        genRef.current = st.arenaGeneration;
        mutRef.current = st.arenaMutationRate;
        zoneHudRef.current = st.zoneRadius;
        setRoom(st);
        setZoneRadius(st.zoneRadius);
        setGeneration(st.arenaGeneration);
        setElapsedMs(st.elapsedMs);
      },
      onArenaInit: (frame) => {
        soldiersRef.current = frame.soldiers;
        projectilesRef.current = frame.projectiles;
        smokeCloudsRef.current = frame.smokeClouds;
        dronesRef.current = frame.drones;
        deployablesRef.current = frame.deployables;
        doorsRef.current = frame.doors;
        airstrikesRef.current = frame.airstrikes;
        fireZonesRef.current = frame.fireZones;
        destroyedObstaclesRef.current = frame.destroyedObstacleIds;
        arenaEventsRef.current = [];
        soundManager.resetArenaTracking();
        setCombatLogVersion((v) => v + 1);
        setLeaderboardSoldiers(frame.soldiers);
        setZoneRadius(frame.zoneRadius);
        zoneRadiusRef.current = frame.zoneRadius;
        if (frame.objectives !== undefined) {
          objectivesRef.current = frame.objectives;
        }
      },
      onArenaFrame: (frame) => {
        zoneRadiusRef.current = frame.zoneRadius;
        if (frame.objectives !== undefined) {
          objectivesRef.current = frame.objectives;
        }
        soldiersRef.current = frame.soldiers;
        projectilesRef.current = frame.projectiles;
        smokeCloudsRef.current = frame.smokeClouds;
        dronesRef.current = frame.drones;
        deployablesRef.current = frame.deployables;
        doorsRef.current = frame.doors;
        airstrikesRef.current = frame.airstrikes;
        fireZonesRef.current = frame.fireZones;
        destroyedObstaclesRef.current = frame.destroyedObstacleIds;
        if (frame.events.length > 0) {
          arenaEventsRef.current.push(...frame.events);
          if (arenaEventsRef.current.length > 80) {
            arenaEventsRef.current.splice(0, arenaEventsRef.current.length - 80);
          }
          if (frame.events.some((e) => e.kind !== 'hit' && e.kind !== 'shield_block')) {
            setCombatLogVersion((v) => v + 1);
          }
        }
        soundManager.updateFromArenaSnapshots(
          frame.soldiers,
          frame.events,
          focusedSoldierIdRef.current,
          roomPhaseRef.current,
          weatherRef.current,
          frame.zoneRadius,
          frame.drones,
          simSpeedRef.current,
          {
            obstacles: arenaMapRef.current?.obstacles,
            doors: arenaMapRef.current?.doors,
            doorSnapshots: frame.doors,
            destroyedObstacleIds: frame.destroyedObstacleIds,
          }
        );
        const now = performance.now();
        if (now - lastHudSyncRef.current >= 180) {
          lastHudSyncRef.current = now;
          setLeaderboardSoldiers(frame.soldiers);
          setZoneRadius(frame.zoneRadius);
        }
      },
      onCredits: (c) => setMyCredits(c),
      onAiOverlay: (ov) => {
        aiOverlayRef.current = ov;
      },
      onFinish: (payload) => {
        setFinishResult(payload);
        soundManager.playVictoryFanfare(
          payload.settlements.some((s) => s.status === 'won')
        );
      },
      onToast: showToast,
    });
    offlineCtrlRef.current = ctrl;
    ctrl.startLoop();
    setScreen('game');
    showToast('Modo offline activo: motor local con créditos independientes.');
  }, [showToast]);

  const exitOfflineMode = useCallback(() => {
    if (!offlineModeRef.current) return;
    offlineCtrlRef.current?.stop();
    offlineCtrlRef.current = null;
    offlineModeRef.current = false;
    setOfflineMode(false);
    setFinishResult(null);
    fireZonesRef.current = [];
    setRoom(null);
    setMyCredits(userProfile?.credits ?? 1000);
    setMyClientId('');
    setMyParticipantKey(null);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'room:join', roomCode: 'GLOBAL' }));
    }
    showToast('Volviendo al servidor online...');
  }, [showToast, userProfile]);

  // Conexión WebSocket persistente con heartbeat y recuperación para Android WebView
  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let lastPongAt = Date.now();
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const scheduleReconnect = (delayMs = 1500) => {
      if (closed || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delayMs);
    };

    const connect = () => {
      if (closed) return;
      const existing = wsRef.current;
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
        return;
      }
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = async () => {
        lastPongAt = Date.now();
        setWsReady(true);
        const u = firebaseUserRef.current;
        if (u) {
          const idToken = await u.getIdToken();
          ws.send(
            JSON.stringify({
              type: 'auth:google',
              idToken,
            })
          );
        } else if (guestNicknameRef.current) {
          ws.send(
            JSON.stringify({
              type: 'auth:guest',
              nickname: guestNicknameRef.current,
              guestSessionId: guestSessionIdRef.current ?? undefined,
            })
          );
        }
      };

      ws.onmessage = async (ev) => {
        lastPongAt = Date.now();
        if (offlineModeRef.current) return;
        try {
          const msg = JSON.parse(ev.data);
          switch (msg.type) {
            case 'ws:pong':
              break;
            case 'ws:connected':
              myClientIdRef.current = msg.clientId;
              setMyClientId(msg.clientId);
              if (isAutostart && !firebaseUserRef.current && !guestNicknameRef.current) {
                const autoNick = 'PilotoAuto';
                guestNicknameRef.current = autoNick;
                setGuestNickname(autoNick);
                setMyCredits(1000);
                ws.send(
                  JSON.stringify({
                    type: 'auth:guest',
                    nickname: autoNick,
                    guestSessionId: guestSessionIdRef.current ?? undefined,
                  })
                );
              }
              break;
            case 'user:session':
              if (typeof msg.guestSessionId === 'string' && msg.guestSessionId.length >= 8) {
                guestSessionIdRef.current = msg.guestSessionId;
                if (typeof window !== 'undefined') {
                  window.sessionStorage.setItem('evorace_guest_session_id', msg.guestSessionId);
                }
              }
              if (typeof msg.participantKey === 'string') {
                myParticipantKeyRef.current = msg.participantKey;
                setMyParticipantKey(msg.participantKey);
              }
              if (typeof msg.credits === 'number') {
                setMyCredits(msg.credits);
              }
              break;
            case 'room:state': {
              const st: RoomSnapshot = msg.state;
              const prevPhase = roomPhaseRef.current;
              roomPhaseRef.current = st.phase;
              weatherRef.current = st.weather;
              simSpeedRef.current = st.simSpeed;
              zoneRadiusRef.current = st.zoneRadius;
              arenaMapRef.current = st.arenaMap;
              if (st.objectives !== undefined) {
                objectivesRef.current = st.objectives;
              }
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
              setElapsedMs(st.elapsedMs);
              break;
            }
            case 'arena:soldiers_init': {
              soldiersRef.current = msg.soldiers;
              projectilesRef.current = msg.projectiles || [];
              smokeCloudsRef.current = msg.smokeClouds || [];
              dronesRef.current = msg.drones || [];
              deployablesRef.current = msg.deployables || [];
              doorsRef.current = msg.doors || [];
              airstrikesRef.current = msg.airstrikes || [];
              fireZonesRef.current = msg.fireZones || [];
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
                zr,
                msg.drones || [],
                simSpeedRef.current,
                {
                  obstacles: arenaMapRef.current?.obstacles,
                  doors: arenaMapRef.current?.doors,
                  doorSnapshots: doorsRef.current,
                  destroyedObstacleIds: destroyedObstaclesRef.current,
                }
              );
              break;
            }
            case 'arena:frame': {
              zoneRadiusRef.current = msg.zr;
              if (msg.obj) {
                objectivesRef.current = msg.obj as MatchObjectiveState;
              }

              const decodedSoldiers: SoldierSnapshot[] = msg.s.map((arr: any[]) => {
                const rawPath = Array.isArray(arr[22]) ? arr[22] : [];
                const aiPath: { x: number; y: number }[] = [];
                for (let pi = 0; pi + 1 < rawPath.length; pi += 2) {
                  aiPath.push({ x: Number(rawPath[pi]), y: Number(rawPath[pi + 1]) });
                }
                const flags = Number(arr[8]) || 0;
                const role = IDX_TO_ROLE[arr[2]] ?? 'assault';
                return {
                  id: arr[0],
                  team: arr[1],
                  role,
                  weaponId: typeof arr[25] === 'number' ? IDX_TO_WEAPON_ID[arr[25]] : undefined,
                  ammoType: typeof arr[26] === 'number' ? IDX_TO_AMMO[arr[26]] : undefined,
                  x: arr[3],
                  y: arr[4],
                  z: arr[18] ?? 0,
                  vx: arr[23] ?? 0,
                  vy: arr[24] ?? 0,
                  angle: arr[5],
                  hp: arr[6],
                  maxHp: arr[7],
                  armor: arr[27] ?? 0,
                  maxArmor: arr[28] ?? 0,
                  helmet: arr[29] ?? 0,
                  maxHelmet: arr[30] ?? 0,
                  stamina: arr[31] ?? 100,
                  suppression: arr[32] ?? 0,
                  bleedRate: typeof arr[33] === 'number' ? arr[33] / 10 : 0,
                  downed: Boolean(flags & 2048),
                  downedTimer: typeof arr[34] === 'number' ? arr[34] / 10 : 0,
                  flashed: Boolean(flags & 4096),
                  braced: Boolean(flags & 8192),
                  wounds: {
                    head: Boolean(flags & 16384),
                    torso: Boolean(flags & 32768),
                    arms: Boolean(flags & 65536),
                    legs: Boolean(flags & 131072),
                  },
                  alive: Boolean(flags & 1),
                  firing: Boolean(flags & 2),
                  meleeing: Boolean(flags & 4),
                  healing: Boolean(flags & 8),
                  inCover: Boolean(flags & 16),
                  aiming: Boolean(flags & 32),
                  crouching: Boolean(flags & 64),
                  jumping: Boolean(flags & 128),
                  reloading: Boolean(flags & 256),
                  stunned: Boolean(flags & 512),
                  throwing: Boolean(flags & 1024),
                  hasShield: Boolean(flags & 262144),
                  lightOn: Boolean(flags & 524288),
                  juggernaut: Boolean(flags & 1048576),
                  ammo: arr[15] ?? 0,
                  maxAmmo: arr[16] ?? 20,
                  grenadesLeft: arr[17] ?? 0,
                  kills: arr[9],
                  streak: arr[19] ?? 0,
                  damageDealt: arr[10],
                  fitness:
                    arr[20] ??
                    arr[10] * 3 + arr[9] * 420 + (flags & 1 ? 300 + arr[6] * 2 : 0),
                  rays: [arr[11], arr[12], arr[13], arr[14]],
                  aiState: typeof arr[21] === 'string' ? (arr[21] as SoldierSnapshot['aiState']) : undefined,
                  aiPath: aiPath.length > 0 ? aiPath : undefined,
                  shieldHp: arr[35] ?? 0,
                  maxShieldHp: arr[36] ?? 0,
                  tacticalAction:
                    typeof arr[37] === 'number' ? IDX_TO_TACTICAL_ACTION[arr[37]] ?? 'none' : 'none',
                  opticKind: typeof arr[38] === 'number' ? IDX_TO_OPTIC[arr[38]] ?? 'iron' : 'iron',
                };
              });

              const decodedProj: ProjectileSnapshot[] = (msg.p || []).map((arr: number[]) => {
                const kind = IDX_TO_PROJ[arr[2]] ?? 'bullet';
                const pFlags = arr[12] ?? 0;
                return {
                  id: arr[0],
                  team: arr[1],
                  kind,
                  grenadeType: kind === 'grenade' ? IDX_TO_GRENADE[arr[8] ?? 0] ?? 'frag' : undefined,
                  ammoType: typeof arr[11] === 'number' ? IDX_TO_AMMO[arr[11]] : undefined,
                  weaponId: typeof arr[13] === 'number' && arr[13] >= 0 ? IDX_TO_WEAPON_ID[arr[13]] : undefined,
                  ricocheted: Boolean(pFlags & 1),
                  penetrated: Boolean(pFlags & 2),
                  x: arr[3],
                  y: arr[4],
                  z: arr[9] ?? 0,
                  vx: arr[5],
                  vy: arr[6],
                  vz: arr[10] ?? 0,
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

              const decodedDeployables: DeployableSnapshot[] = (msg.dp || []).map((arr: number[]) => ({
                id: arr[0],
                ownerId: arr[1],
                team: arr[2],
                kind: IDX_TO_DEPLOYABLE[arr[3]] ?? 'sentry_turret',
                x: arr[4],
                y: arr[5],
                z: arr[6],
                angle: arr[7],
                hp: arr[8],
                maxHp: arr[9],
                ttl: arr[10],
                active: Boolean(arr[11]),
                usesLeft: arr[12] ?? 0,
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
                kind: typeof arr[10] === 'number' ? IDX_TO_AIRSTRIKE_KIND[arr[10]] ?? 'he' : 'he',
              }));

              const decodedFireZones: FireZoneSnapshot[] = (msg.fz || []).map((arr: number[]) => ({
                id: arr[0],
                x: arr[1],
                y: arr[2],
                radius: arr[3],
                ttl: arr[4],
                team: arr[5],
              }));

              const decodedDoors: DoorSnapshot[] = Array.isArray(msg.drs)
                ? msg.drs.map((arr: number[]) => ({
                    id: arr[0],
                    openAngle: (arr[1] ?? 0) / 100,
                    state: IDX_TO_DOOR_STATE[arr[2]] ?? 'closed',
                    hp: arr[3] ?? 0,
                  }))
                : doorsRef.current;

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
              deployablesRef.current = decodedDeployables;
              doorsRef.current = decodedDoors;
              airstrikesRef.current = decodedAirstrikes;
              fireZonesRef.current = decodedFireZones;
              destroyedObstaclesRef.current = Array.isArray(msg.do) ? msg.do : [];
              if (decodedEvents.length > 0) {
                arenaEventsRef.current.push(...decodedEvents);
                if (arenaEventsRef.current.length > 80) {
                  arenaEventsRef.current.splice(0, arenaEventsRef.current.length - 80);
                }
                if (decodedEvents.some((e) => e.kind !== 'hit' && e.kind !== 'shield_block')) {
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
                decodedDrones,
                simSpeedRef.current,
                {
                  obstacles: arenaMapRef.current?.obstacles,
                  doors: arenaMapRef.current?.doors,
                  doorSnapshots: decodedDoors,
                  destroyedObstacleIds: destroyedObstaclesRef.current,
                }
              );

              const now = performance.now();
              if (msg.gen !== genRef.current) {
                genRef.current = msg.gen;
                setGeneration(msg.gen);
              }
              if (msg.mut !== mutRef.current) {
                mutRef.current = msg.mut;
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
              if (typeof msg.arenaMutationRate === 'number') {
                mutRef.current = msg.arenaMutationRate;
              }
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
            case 'user:progression':
              if (msg.progression) setProgression(msg.progression as ProgressionSnapshot);
              break;
            case 'room:live_odds':
              if (msg.liveOdds) {
                setRoom((prev) => (prev ? { ...prev, liveOdds: msg.liveOdds } : prev));
              }
              break;
            case 'arena:ai_overlay':
              if (msg.overlay) aiOverlayRef.current = msg.overlay as AiTelemetryOverlay;
              break;
            case 'arena:duel_completed':
              if (msg.result) {
                showToast(`Duelo finalizado · Ganador: ${msg.result.winnerSide === 'draw' ? 'Empate' : msg.result.winnerSide === 'A' ? msg.result.snapshotALabel : msg.result.snapshotBLabel}`);
              }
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
                  (myParticipantKeyRef.current && s.participantKey === myParticipantKeyRef.current) ||
                  s.clientId === myClientIdRef.current
              );
              soundManager.playVictoryFanfare(mySettle?.status === 'won');
              if (mySettle) {
                setMyCredits(mySettle.newCredits);
                if (profileRef.current) {
                  const updated = {
                    ...profileRef.current,
                    credits: mySettle.newCredits,
                  };
                  profileRef.current = updated;
                  setUserProfile(updated);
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
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsReady(false);
        scheduleReconnect(1500);
      };
    };

    const ensureConnectionHealthy = () => {
      if (closed) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connect();
        return;
      }
      if (ws.readyState === WebSocket.OPEN) {
        if (Date.now() - lastPongAt > 35000) {
          try {
            ws.close();
          } catch {
            // Ignorar cierre de socket obsoleto
          }
          wsRef.current = null;
          connect();
        } else {
          try {
            ws.send(JSON.stringify({ type: 'ws:ping' }));
          } catch {
            // Ignorar fallo de ping
          }
        }
      }
    };

    pingTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      ensureConnectionHealthy();
    }, 15000);

    const onResume = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      ensureConnectionHealthy();
    };

    window.addEventListener('online', onResume);
    window.addEventListener('pageshow', onResume);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onResume);
    }

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      window.removeEventListener('online', onResume);
      window.removeEventListener('pageshow', onResume);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onResume);
      }
      wsRef.current?.close();
      offlineCtrlRef.current?.stop();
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

          const pKey = `u:${user.uid}`;
          myParticipantKeyRef.current = pKey;
          setMyParticipantKey(pKey);

          if (wsRef.current?.readyState === WebSocket.OPEN) {
            const idToken = await user.getIdToken();
            wsRef.current.send(
              JSON.stringify({
                type: 'auth:google',
                idToken,
              })
            );
          }
        } catch (err) {
          setAuthError('No se pudo cargar tu perfil verificado.');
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
    sendWs({
      type: 'auth:guest',
      nickname: clean,
      guestSessionId: guestSessionIdRef.current ?? undefined,
    });
  };

  const handleLogout = async () => {
    sendWs({ type: 'auth:logout' });
    if (firebaseUser) {
      await signOut(auth);
    }
    guestNicknameRef.current = null;
    guestSessionIdRef.current = null;
    myParticipantKeyRef.current = null;
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem('evorace_guest_session_id');
    }
    setGuestNickname(null);
    setMyParticipantKey(null);
    setRoom(null);
    soldiersRef.current = [];
    projectilesRef.current = [];
    smokeCloudsRef.current = [];
    dronesRef.current = [];
    deployablesRef.current = [];
    doorsRef.current = [];
    arenaMapRef.current = null;
    airstrikesRef.current = [];
    fireZonesRef.current = [];
    destroyedObstaclesRef.current = [];
    arenaEventsRef.current = [];
    soundManager.resetArenaTracking();
    setCombatLogVersion((v) => v + 1);
    setLeaderboardSoldiers([]);
    setFinishResult(null);
    setScreen('menu');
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
  const myBet = room?.bets.find(
    (b) => (myParticipantKey && b.participantKey === myParticipantKey) || b.clientId === myClientId
  );
  const isPrivateHost = Boolean(
    room &&
      !room.isGlobal &&
      (room.hostClientId === myClientId || (firebaseUser?.uid && room.hostUid === firebaseUser.uid))
  );
  const isHostOrGlobal = Boolean(offlineMode || (room && (room.isGlobal || isPrivateHost)));

  // Datos de telemetría para barra superior dedicada fuera del mapa
  const activeSquads = room?.squadsMeta?.length
    ? room.squadsMeta
    : getSquadsMeta(room?.teamCount ?? DEFAULT_TEAM_COUNT);
  useEffect(() => {
    if (selectedSquadId >= activeSquads.length) {
      setSelectedSquadId(0);
      setFocusedSoldierId(0);
    }
  }, [activeSquads.length, selectedSquadId]);
  const squadAliveCounts = activeSquads.map(
    (sq) => leaderboardSoldiers.filter((s) => s.team === sq.index && s.alive && !s.downed).length
  );
  const focusedSoldier = leaderboardSoldiers.find((s) => s.id === focusedSoldierId);
  const focusedSquadMeta = focusedSoldier
    ? activeSquads[focusedSoldier.team] ?? SQUAD_ROSTER[focusedSoldier.team] ?? activeSquads[0]
    : activeSquads[0];
  const focusedWeaponSpec = focusedSoldier?.weaponId
    ? WEAPON_CATALOG[focusedSoldier.weaponId]
    : undefined;
  const focusedAmmoSpec = focusedSoldier?.ammoType
    ? AMMO_CATALOG[focusedSoldier.ammoType]
    : undefined;
  const formattedTime = (elapsedMs / 1000).toFixed(2);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!isAuthenticated || screen === 'menu') {
      document.body.dataset.state = 'title';
    } else if (finishResult) {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [isAuthenticated, screen, finishResult]);

  // 1) Pantalla de Autenticación aislada (sin el juego detrás)
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#06080D] text-slate-100 flex items-center justify-center p-4">
        {!authChecked && (
          <div className="text-xs font-mono text-slate-400">Verificando sesión...</div>
        )}
        <AuthModal
          open={authChecked && !isAuthenticated}
          onGoogleLogin={handleGoogleLogin}
          onGuestLogin={handleGuestLogin}
          loading={authLoading}
          error={authError}
        />
        {authChecked && !isAuthenticated && (
          <button
            type="button"
            onClick={enterOfflineMode}
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-40 min-h-[40px] px-4 rounded-xl bg-[#0F1420] hover:bg-slate-800 border border-amber-400/50 text-amber-300 font-display font-bold text-xs flex items-center gap-2 shadow-lg ${focusRing}`}
          >
            <WifiOff className="w-4 h-4" aria-hidden="true" />
            <span>Jugar en Modo Offline</span>
          </button>
        )}
        {toast && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-[#0F1420] border border-cyan-400/60 text-white px-4 py-2.5 rounded-lg text-xs font-semibold shadow-lg">
            {toast}
          </div>
        )}
      </div>
    );
  }

  // 2) Pantalla de Menú Principal independiente (sin arena ni paneles de juego debajo)
  if (screen === 'menu') {
    return (
      <>
        <ModeSelectScreen
          room={room}
          myCredits={myCredits}
          displayName={activeDisplayName}
          isHostOrGlobal={isHostOrGlobal}
          wsReady={wsReady}
          onSelectMode={handleSelectMode}
          onSelectMatchMode={(matchMode: MatchMode) => {
            soundManager.playUiClick();
            sendWs({ type: 'mode:set', matchMode });
          }}
          onConfigRoom={(cfg) => {
            soundManager.playUiClick();
            sendWs({ type: 'room:config', ...cfg });
          }}
          onOpenRooms={() => {
            soundManager.playUiClick();
            setRoomsOpen(true);
          }}
          onOpenHistory={() => {
            soundManager.playUiClick();
            setHistoryOpen(true);
          }}
          onOpenMissions={() => {
            soundManager.playUiClick();
            sendWs({ type: 'progression:get' });
            setMissionsOpen(true);
          }}
          onOpenCustomizer={() => {
            soundManager.playUiClick();
            setCustomizerOpen(true);
          }}
          onOpenDuels={() => {
            soundManager.playUiClick();
            setDuelsOpen(true);
          }}
          onResumeBattle={() => {
            soundManager.playUiClick();
            setScreen('game');
          }}
          onClaimBonus={() => sendWs({ type: 'user:claim_bonus' })}
          onLogout={handleLogout}
        />

        <div aria-live="polite" className="sr-only">
          {toast || ''}
        </div>
        {toast && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-[#0F1420] border border-cyan-400/60 text-white px-4 py-2.5 rounded-lg text-xs font-semibold shadow-lg">
            {toast}
          </div>
        )}

        {room && (
          <RoomsModal
            open={roomsOpen}
            onClose={() => setRoomsOpen(false)}
            room={room}
            onJoinRoom={(code) => sendWs({ type: 'room:join', roomCode: code })}
            onCreatePrivateRoom={(teamCount) => sendWs({ type: 'room:create', teamCount })}
          />
        )}

        <HistoryModal
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          firebaseUser={firebaseUser}
        />

        <TrainingReportModal
          report={trainingReportModal}
          onClose={() => setTrainingReportModal(null)}
          onRunAnother={(rounds) => {
            setTrainingReportModal(null);
            handleLaunchTurboTraining(rounds);
          }}
        />
        {room && (
          <SquadCustomizerModal
            open={customizerOpen}
            squadsMeta={room.squadsMeta || SQUAD_ROSTER}
            squadProfiles={room.squadProfiles || []}
            canEdit={isHostOrGlobal && room.phase === 'LOBBY'}
            onSaveProfile={(profile: SquadCustomProfile) => {
              sendWs({ type: 'squad:update', profile });
              showToast('Escuadrón actualizado');
            }}
            onResetAll={() => {
              sendWs({ type: 'squad:reset' });
              showToast('Escuadrones restaurados');
            }}
            onClose={() => setCustomizerOpen(false)}
          />
        )}
        <MissionsModal
          open={missionsOpen}
          progression={progression}
          onClaimMission={(missionId: MissionId) => sendWs({ type: 'mission:claim', missionId })}
          onClaimAchievement={(achievementId: AchievementId) => sendWs({ type: 'achievement:claim', achievementId })}
          onClose={() => setMissionsOpen(false)}
        />
        {room && (
          <GenerationDuelModal
            open={duelsOpen}
            vault={room.generationVault || []}
            duelConfig={room.duelConfig ?? null}
            lastDuelResult={room.lastDuelResult ?? null}
            canControl={isHostOrGlobal && room.phase !== 'RACING'}
            currentGeneration={room.arenaGeneration}
            onSaveSnapshot={(label) => {
              sendWs({ type: 'vault:save', label });
              showToast('Generación guardada en bóveda');
            }}
            onStartDuel={(snapshotAId, snapshotBId) => {
              sendWs({ type: 'duel:start', snapshotAId, snapshotBId });
              setDuelsOpen(false);
              setScreen('game');
            }}
            onStopDuel={() => sendWs({ type: 'duel:stop' })}
            onClose={() => setDuelsOpen(false)}
          />
        )}
      </>
    );
  }

  // 3) Pantalla de Juego en Vivo (HUD compacto + Campo de batalla al 100% + Panel plegable opcional)
  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden flex flex-col bg-[#06080D] text-slate-100 overflow-x-hidden safe-pt safe-pb safe-px">
      {/* HUD Superior Compacto de Partida */}
      <header className="min-h-[54px] border-b border-[#243044] bg-[#0B0F19] px-2.5 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Izquierda: Volver al Menú + Telemetría en vivo */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              soundManager.playUiClick();
              setRoomsOpen(false);
              setHistoryOpen(false);
              setScreen('menu');
            }}
            className={`min-h-[38px] px-2.5 rounded-lg bg-[#0F1420] hover:bg-slate-800 border border-[#243044] text-xs font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 whitespace-nowrap ${focusRing}`}
          >
            <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Menú</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundManager.playUiClick();
              if (offlineMode) exitOfflineMode();
              else enterOfflineMode();
            }}
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${focusRing} ${
              offlineMode
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                : 'bg-[#0F1420] hover:bg-slate-800 border-[#243044] text-slate-300 hover:text-white'
            }`}
          >
            {offlineMode ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>Volver Online</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <span>Offline</span>
              </>
            )}
          </button>

          {room && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span className="font-display font-bold text-sm text-white">
                {room.arenaMap.name}
              </span>
              <span
                className={
                  room.weather === 'wet'
                    ? 'text-cyan-300 font-semibold hidden sm:inline'
                    : 'text-amber-300 font-semibold hidden sm:inline'
                }
              >
                {room.weather === 'wet' ? 'Tormenta' : 'Despejado'}
              </span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-300">Gen {generation}</span>
              <span className="font-mono tabular-nums font-bold text-cyan-300">
                {formattedTime}s
              </span>
              <span className="inline-flex items-center gap-2 font-mono tabular-nums font-semibold">
                {activeSquads.map((sq, idx) => (
                  <span key={sq.index} style={{ color: sq.color }}>
                    {sq.code} {squadAliveCounts[idx]}/5
                  </span>
                ))}
              </span>
              {room.trainingBatch?.active && (
                <span className="font-mono tabular-nums font-bold text-amber-300">
                  Lote {room.trainingBatch.completedRounds}/{room.trainingBatch.targetRounds}
                </span>
              )}
              {zoneRadius < 950 && (
                <span className="font-mono tabular-nums font-semibold text-rose-300">
                  Zona {zoneRadius}m
                </span>
              )}
              {focusedSoldier && (
                <span className="hidden xl:inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-200 pl-2 border-l border-[#243044]">
                  <span
                    className="w-2.5 h-2.5 rounded-sm inline-block"
                    style={{ backgroundColor: focusedSquadMeta?.color }}
                    aria-hidden="true"
                  />
                  <span>
                    {focusedSquadMeta?.code}
                    {(focusedSoldier.id % 5) + 1}·{ROLE_LABELS[focusedSoldier.role].short}
                  </span>
                  {focusedWeaponSpec && (
                    <span className="text-slate-300">
                      {focusedWeaponSpec.shortName}
                      {focusedAmmoSpec ? `·${focusedAmmoSpec.label}` : ''}
                    </span>
                  )}
                  <span className={focusedSoldier.downed ? 'text-amber-300 font-bold' : 'text-slate-400'}>
                    {!focusedSoldier.alive
                      ? 'KIA'
                      : focusedSoldier.downed
                      ? `CAÍDO ${Math.ceil(focusedSoldier.downedTimer ?? 0)}s`
                      : `${focusedSoldier.hp} HP`}
                  </span>
                  {focusedSoldier.alive && !focusedSoldier.downed && (
                    <span className="text-cyan-300">
                      {focusedSoldier.reloading
                        ? 'REC'
                        : `${focusedSoldier.ammo}/${focusedSoldier.maxAmmo}`}
                    </span>
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Derecha: Acción de Ronda, Vista 2D/3D, IA, Audio, Panel Táctico y Créditos */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {room?.phase === 'LOBBY' && isHostOrGlobal && !room.trainingBatch?.active && (
            <button
              type="button"
              onClick={() => {
                soundManager.unlock();
                sendWs({ type: 'race:start' });
              }}
              className={`min-h-[38px] px-3 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-xs flex items-center gap-1.5 whitespace-nowrap ${focusRing}`}
            >
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Iniciar Combate</span>
            </button>
          )}

          {room?.phase === 'FINISHED' && isHostOrGlobal && (
            <button
              type="button"
              onClick={() => {
                soundManager.playUiClick();
                sendWs({ type: 'race:next_round' });
              }}
              className={`min-h-[38px] px-3 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-xs flex items-center gap-1.5 whitespace-nowrap ${focusRing}`}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Siguiente Ronda</span>
            </button>
          )}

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
              className={`min-h-[34px] px-2 rounded-md text-xs font-mono font-bold transition-colors ${focusRing} ${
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
              className={`min-h-[34px] px-2 rounded-md text-xs font-mono font-bold flex items-center gap-1 transition-colors ${focusRing} ${
                viewMode === '3d'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" aria-hidden="true" />
              3D
            </button>
          </div>

          {viewMode === '3d' && (
            <label className="flex items-center gap-1 bg-[#090D16] border border-[#243044] rounded-lg px-2 min-h-[38px] text-[11px] text-slate-300">
              <span className="hidden xl:inline text-slate-400">Calidad:</span>
              <select
                aria-label="Nivel gráfico 3D"
                value={qualitySetting}
                onChange={(e) => handleChangeQuality(e.target.value as GraphicsQualitySetting)}
                className={`bg-transparent text-cyan-300 font-mono font-semibold outline-none cursor-pointer ${focusRing}`}
              >
                <option value="auto" className="bg-[#0B0F19]">
                  Auto ({resolvedQuality === 'low' ? 'Bajo' : resolvedQuality === 'medium' ? 'Medio' : 'Alto'})
                </option>
                <option value="low" className="bg-[#0B0F19]">Bajo</option>
                <option value="medium" className="bg-[#0B0F19]">Medio</option>
                <option value="high" className="bg-[#0B0F19]">Alto</option>
              </select>
            </label>
          )}

          <button
            type="button"
            aria-pressed={showAiDebug}
            onClick={() => {
              soundManager.playUiClick();
              setShowAiDebug((v) => !v);
            }}
            title="Mostrar rutas A* y estado táctico de la IA"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${focusRing} ${
              showAiDebug
                ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                : 'bg-[#090D16] border-[#243044] text-slate-200 hover:text-white'
            }`}
          >
            <Route className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">IA</span>
          </button>

          <div className="flex items-center gap-1 bg-[#090D16] border border-[#243044] rounded-lg px-1.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={!audioMuted}
              aria-label={audioMuted ? 'Activar audio procedural (tecla M)' : 'Silenciar audio procedural (tecla M)'}
              title="Audio procedural (tecla M)"
              className={`min-h-[36px] px-1.5 flex items-center gap-1 text-xs font-semibold rounded-md ${
                audioMuted ? 'text-slate-400' : 'text-cyan-300'
              } ${focusRing}`}
            >
              {audioMuted ? (
                <VolumeX className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              )}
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
              className={`w-14 accent-cyan-400 cursor-pointer hidden md:block ${focusRing}`}
            />
          </div>

          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            aria-expanded={panelOpen}
            aria-label={panelOpen ? 'Ocultar panel de apuestas (tecla P)' : 'Mostrar panel de apuestas y telemetría (tecla P)'}
            title="Panel de apuestas y estadísticas (tecla P)"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${focusRing} ${
              panelOpen
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-[#090D16] hover:bg-slate-800 border-[#243044] text-slate-200'
            }`}
          >
            {panelOpen ? (
              <PanelRightClose className="w-4 h-4 text-cyan-400" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="w-4 h-4 text-cyan-400" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Apuestas</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundManager.playUiClick();
              setRoomsOpen(true);
            }}
            disabled={!room}
            title="Salas multijugador y saldo"
            className={`min-h-[40px] px-2.5 rounded-lg bg-[#090D16] hover:bg-slate-800 border border-[#243044] text-xs font-mono font-bold tabular-nums text-amber-300 flex items-center gap-1.5 ${focusRing}`}
          >
            <Users className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>
              {myCredits.toLocaleString()}
              <span className="hidden sm:inline"> pts</span>
            </span>
          </button>

          {myCredits === 0 && (
            <button
              type="button"
              onClick={() => sendWs({ type: 'user:claim_bonus' })}
              className={`min-h-[40px] px-2.5 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-xs rounded-lg flex items-center gap-1 whitespace-nowrap ${focusRing}`}
            >
              <Gift className="w-3.5 h-3.5" aria-hidden="true" />
              +500
            </button>
          )}

          {canFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              className={`min-h-[40px] px-2.5 rounded-lg bg-[#090D16] hover:bg-slate-800 border border-[#243044] text-slate-300 hover:text-white flex items-center justify-center ${focusRing}`}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </header>

      {/* Escenario Principal (Campo de Batalla al 100% + Panel Plegable Opcional) */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-2 sm:p-3 w-full lg:overflow-hidden relative">
        {/* Escenario Canvas 2D / 3D */}
        <section
          aria-label={`Arena táctica de combate ${viewMode.toUpperCase()}`}
          className="flex-1 min-h-[380px] sm:min-h-[500px] lg:min-h-0 lg:h-full flex flex-col relative"
        >
          {/* Barra compacta de apuesta rápida antes de iniciar combate cuando el panel lateral está cerrado */}
          {room?.phase === 'LOBBY' && !panelOpen && !room.trainingBatch?.active && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 bg-[#0B0F19]/95 border border-[#243044] rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-center gap-2 shadow-lg max-w-[96%]">
              <span className="text-[11px] font-semibold text-slate-300 hidden sm:inline">
                Apuesta rápida:
              </span>
              <div className="flex items-center gap-1">
                {activeSquads.map((sq) => {
                  const sel = selectedSquadId === sq.index;
                  return (
                    <button
                      key={sq.index}
                      type="button"
                      onClick={() => handleSelectSquad(sq.index)}
                      className={`min-h-[30px] px-2 rounded-md text-[11px] font-mono font-bold border transition-colors ${focusRing} ${
                        sel
                          ? 'bg-slate-800 border-cyan-400 text-white'
                          : 'bg-[#090D16] border-[#243044] text-slate-300 hover:text-white'
                      }`}
                    >
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1"
                        style={{ backgroundColor: sq.color }}
                        aria-hidden="true"
                      />
                      {sq.code}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-1">
                {[50, 100, 250].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={myCredits + (myBet?.amount || 0) < amt}
                    onClick={() => {
                      soundManager.playBetConfirm();
                      sendWs({ type: 'bet:place', carIndex: selectedSquadId, amount: amt });
                    }}
                    className={`min-h-[30px] px-2 rounded-md bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 text-[11px] font-mono font-bold disabled:opacity-40 ${focusRing}`}
                  >
                    {amt}
                  </button>
                ))}
              </div>
              {myBet && (
                <span className="text-[11px] font-mono font-bold text-amber-300">
                  {activeSquads[myBet.carIndex]?.code ?? SQUAD_ROSTER[myBet.carIndex]?.code}: {myBet.amount}
                </span>
              )}
            </div>
          )}

          {room && focusedSoldier && (
            <aside
              aria-label="Telemetría médica y balística del operador enfocado"
              className={`pointer-events-none absolute top-3 left-3 z-10 w-[238px] bg-[#0B0F19]/90 border border-[#243044] rounded-lg p-2.5 text-[11px] font-mono tabular-nums shadow-lg flex-col gap-1.5 ${
                room.phase === 'LOBBY' && !panelOpen && !room.trainingBatch?.active
                  ? 'hidden xl:flex'
                  : 'flex'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ backgroundColor: focusedSquadMeta?.color }}
                    aria-hidden="true"
                  />
                  <span className="font-bold text-white truncate">
                    {focusedSquadMeta?.code}
                    {(focusedSoldier.id % 5) + 1} · {focusedWeaponSpec?.shortName ?? ROLE_LABELS[focusedSoldier.role].short}
                  </span>
                  {focusedAmmoSpec && (
                    <span className="text-[10px] text-cyan-300 font-bold">
                      {focusedAmmoSpec.label}
                    </span>
                  )}
                </div>
                <span
                  className={
                    !focusedSoldier.alive
                      ? 'text-rose-400 font-bold'
                      : focusedSoldier.downed
                      ? 'text-amber-300 font-bold'
                      : 'text-emerald-300 font-bold'
                  }
                >
                  {!focusedSoldier.alive
                    ? 'KIA'
                    : focusedSoldier.downed
                    ? `CAÍDO ${Math.ceil(focusedSoldier.downedTimer ?? 0)}s`
                    : `${focusedSoldier.hp}/${focusedSoldier.maxHp}`}
                </span>
              </div>

              {focusedSoldier.alive && (
                <>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                    <div>
                      <div className="flex justify-between text-slate-300">
                        <span>CASCO</span>
                        <span>{focusedSoldier.helmet ?? 0}</span>
                      </div>
                      <div className="h-1 bg-slate-900 rounded-full overflow-hidden mt-0.5">
                        <div
                          className="h-full bg-sky-400"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(
                                100,
                                Math.round(
                                  ((focusedSoldier.helmet ?? 0) /
                                    Math.max(1, focusedSoldier.maxHelmet ?? 1)) *
                                    100
                                )
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-300">
                        <span>CHALECO</span>
                        <span>{focusedSoldier.armor ?? 0}</span>
                      </div>
                      <div className="h-1 bg-slate-900 rounded-full overflow-hidden mt-0.5">
                        <div
                          className="h-full bg-cyan-400"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(
                                100,
                                Math.round(
                                  ((focusedSoldier.armor ?? 0) /
                                    Math.max(1, focusedSoldier.maxArmor ?? 1)) *
                                    100
                                )
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400">
                        <span>ESTAMINA</span>
                        <span>{Math.round(focusedSoldier.stamina ?? 100)}%</span>
                      </div>
                      <div className="h-1 bg-slate-900 rounded-full overflow-hidden mt-0.5">
                        <div
                          className="h-full bg-emerald-400"
                          style={{ width: `${Math.max(0, Math.min(100, focusedSoldier.stamina ?? 100))}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400">
                        <span>SUPRESIÓN</span>
                        <span>{Math.round(focusedSoldier.suppression ?? 0)}%</span>
                      </div>
                      <div className="h-1 bg-slate-900 rounded-full overflow-hidden mt-0.5">
                        <div
                          className="h-full bg-amber-400"
                          style={{ width: `${Math.max(0, Math.min(100, focusedSoldier.suppression ?? 0))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  {focusedSoldier.hasShield && (
                    <div className="text-[10px]">
                      <div className="flex justify-between text-sky-300">
                        <span>ESCUDO BALÍSTICO</span>
                        <span>{focusedSoldier.shieldHp ?? 0}</span>
                      </div>
                      <div className="h-1 bg-slate-900 rounded-full overflow-hidden mt-0.5">
                        <div
                          className="h-full bg-sky-400"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(
                                100,
                                Math.round(
                                  ((focusedSoldier.shieldHp ?? 0) /
                                    Math.max(1, focusedSoldier.maxShieldHp ?? 1)) *
                                    100
                                )
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {(focusedSoldier.wounds?.head ||
                    focusedSoldier.wounds?.torso ||
                    focusedSoldier.wounds?.arms ||
                    focusedSoldier.wounds?.legs ||
                    (focusedSoldier.bleedRate ?? 0) > 0 ||
                    focusedSoldier.braced ||
                    focusedSoldier.flashed) && (
                    <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] pt-0.5 border-t border-[#1E293B]">
                      {focusedSoldier.braced && <span className="text-sky-300 font-bold">APOYADO</span>}
                      {focusedSoldier.flashed && <span className="text-white font-bold">ATURDIDO FLASH</span>}
                      {(focusedSoldier.bleedRate ?? 0) > 0 && (
                        <span className="text-rose-400 font-bold">
                          SANGRADO {(focusedSoldier.bleedRate ?? 0).toFixed(1)}/s
                        </span>
                      )}
                      {focusedSoldier.wounds?.head && <span className="text-rose-300">CABEZA</span>}
                      {focusedSoldier.wounds?.torso && <span className="text-rose-300">TORSO</span>}
                      {focusedSoldier.wounds?.arms && <span className="text-amber-300">BRAZOS</span>}
                      {focusedSoldier.wounds?.legs && <span className="text-amber-300">PIERNAS</span>}
                    </div>
                  )}
                </>
              )}
            </aside>
          )}

          {room ? (
            viewMode === '3d' ? (
              <Arena3DCanvas
                arenaMap={room.arenaMap}
                weather={room.weather}
                soldiersRef={soldiersRef}
                projectilesRef={projectilesRef}
                smokeCloudsRef={smokeCloudsRef}
                dronesRef={dronesRef}
                deployablesRef={deployablesRef}
                doorsRef={doorsRef}
                airstrikesRef={airstrikesRef}
                fireZonesRef={fireZonesRef}
                destroyedObstaclesRef={destroyedObstaclesRef}
                arenaEventsRef={arenaEventsRef}
                zoneRadiusRef={zoneRadiusRef}
                squadsMeta={room.squadsMeta || SQUAD_ROSTER}
                focusedSoldierId={focusedSoldierId}
                onSelectSoldier={handleSelectSoldier}
                showSensors={showSensorsLocal}
                showAiDebug={showAiDebug}
                objectivesRef={objectivesRef}
                phase={room.phase}
                qualitySetting={qualitySetting}
                onResolvedQuality={setResolvedQuality}
              />
            ) : (
              <ArenaCanvas
                arenaMap={room.arenaMap}
                weather={room.weather}
                soldiersRef={soldiersRef}
                projectilesRef={projectilesRef}
                smokeCloudsRef={smokeCloudsRef}
                dronesRef={dronesRef}
                deployablesRef={deployablesRef}
                doorsRef={doorsRef}
                airstrikesRef={airstrikesRef}
                fireZonesRef={fireZonesRef}
                destroyedObstaclesRef={destroyedObstaclesRef}
                arenaEventsRef={arenaEventsRef}
                zoneRadiusRef={zoneRadiusRef}
                squadsMeta={room.squadsMeta || SQUAD_ROSTER}
                focusedSoldierId={focusedSoldierId}
                onSelectSoldier={handleSelectSoldier}
                showSensors={showSensorsLocal}
                showAiDebug={showAiDebug}
                showAiOverlay={showAiOverlay}
                objectivesRef={objectivesRef}
                aiOverlayRef={aiOverlayRef}
                generation={generation}
                phase={room.phase}
              />
            )
          ) : (
            <div className="flex-1 bg-[#0F1420] border border-[#243044] rounded-xl flex flex-col items-center justify-center gap-3 text-sm text-slate-300">
              <span>{wsReady ? 'Cargando arena...' : 'Conectando al servidor de simulación 60 Hz...'}</span>
              {!wsReady && !offlineMode && (
                <button
                  type="button"
                  onClick={enterOfflineMode}
                  className={`min-h-[38px] px-4 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 font-display font-bold text-xs flex items-center gap-1.5 ${focusRing}`}
                >
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Abrir Modo Offline</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Columna Lateral Plegable (Apuestas + Telemetría, oculta por defecto en combate) */}
        {room && panelOpen && (
          <aside
            aria-label="Apuestas y clasificación"
            className="w-full lg:w-[380px] shrink-0 flex flex-col gap-3 lg:h-full lg:overflow-y-auto lg:pr-1"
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
                Escuadrones ({leaderboardSoldiers.length || activeSquads.length * 5})
              </button>
            </div>

            <div className={`${mobileTab === 'leaderboard' ? 'block' : 'hidden'} lg:block`}>
              <FitnessTrendChart
                history={room.arenaFitnessHistory}
                generation={generation}
                canReset={!room.isGlobal && isPrivateHost && room.phase !== 'RACING'}
                isGlobalRoom={room.isGlobal}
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
                myParticipantKey={myParticipantKey}
                myCredits={myCredits}
                selectedSquadId={selectedSquadId}
                onSelectSquad={handleSelectSquad}
                onConfigRoom={(cfg: {
                  arenaSubMode?: ArenaSubMode;
                  arenaMapKey?: ArenaMapKey;
                  weather?: WeatherMode;
                  teamCount?: number;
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
                onLaunchTurboTraining={handleLaunchTurboTraining}
                onSelectMatchMode={(matchMode: MatchMode) => {
                  soundManager.playUiClick();
                  sendWs({ type: 'mode:set', matchMode });
                }}
                onPlaceSideBet={(market: Exclude<BetMarketType, 'winner'>, selection: string, amount: number) => {
                  soundManager.playBetConfirm();
                  sendWs({ type: 'bet:side', market, selection, amount });
                }}
                onOpenCustomizer={() => {
                  soundManager.playUiClick();
                  setCustomizerOpen(true);
                }}
                onOpenMissions={() => {
                  soundManager.playUiClick();
                  sendWs({ type: 'progression:get' });
                  setMissionsOpen(true);
                }}
                onOpenDuels={() => {
                  soundManager.playUiClick();
                  setDuelsOpen(true);
                }}
                showAiOverlay={showAiOverlay}
                onToggleAiOverlay={() => {
                  soundManager.playUiClick();
                  setShowAiOverlay((prev) => {
                    const next = !prev;
                    sendWs({ type: 'ai:overlay', enabled: next });
                    return next;
                  });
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
          onCreatePrivateRoom={(teamCount) => sendWs({ type: 'room:create', teamCount })}
        />
      )}

      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        firebaseUser={firebaseUser}
      />

      <RaceResultModal
        result={finishResult}
        myClientId={myClientId}
        myUid={firebaseUser?.uid ?? null}
        myParticipantKey={myParticipantKey}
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
          handleLaunchTurboTraining(rounds);
        }}
      />

      {room && (
        <SquadCustomizerModal
          open={customizerOpen}
          squadsMeta={room.squadsMeta || SQUAD_ROSTER}
          squadProfiles={room.squadProfiles || []}
          canEdit={isHostOrGlobal && room.phase === 'LOBBY'}
          onSaveProfile={(profile: SquadCustomProfile) => {
            sendWs({ type: 'squad:update', profile });
            showToast('Escuadrón actualizado');
          }}
          onResetAll={() => {
            sendWs({ type: 'squad:reset' });
            showToast('Escuadrones restaurados');
          }}
          onClose={() => setCustomizerOpen(false)}
        />
      )}

      <MissionsModal
        open={missionsOpen}
        progression={progression}
        onClaimMission={(missionId: MissionId) => sendWs({ type: 'mission:claim', missionId })}
        onClaimAchievement={(achievementId: AchievementId) => sendWs({ type: 'achievement:claim', achievementId })}
        onClose={() => setMissionsOpen(false)}
      />

      {room && (
        <GenerationDuelModal
          open={duelsOpen}
          vault={room.generationVault || []}
          duelConfig={room.duelConfig ?? null}
          lastDuelResult={room.lastDuelResult ?? null}
          canControl={isHostOrGlobal && room.phase !== 'RACING'}
          currentGeneration={room.arenaGeneration}
          onSaveSnapshot={(label) => {
            sendWs({ type: 'vault:save', label });
            showToast('Generación guardada en bóveda');
          }}
          onStartDuel={(snapshotAId, snapshotBId) => {
            sendWs({ type: 'duel:start', snapshotAId, snapshotBId });
            setDuelsOpen(false);
          }}
          onStopDuel={() => sendWs({ type: 'duel:stop' })}
          onClose={() => setDuelsOpen(false)}
        />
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
