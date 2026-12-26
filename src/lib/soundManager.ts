import {
  ArenaDoor,
  ArenaEventSnapshot,
  ArenaObstacle,
  DoorSnapshot,
  DroneSnapshot,
  RoomPhase,
  SoldierRole,
  SoldierSnapshot,
  WEAPON_CATALOG,
  WeaponId,
  WeatherMode,
} from '../../shared/types.ts';

/**
 * EvoRace Bet — Gestor de Audio Híbrido (Muestras Reales + Respaldo Procedural Web Audio)
 * - Precarga asíncrona y caché de muestras grabadas (CC0 / CC-BY 3.0, ver public/audio/LICENSES.md).
 * - Recorte automático de latencia de arranque al decodificar + variación orgánica de tono.
 * - Compresor maestro y saturador balístico para ráfagas en 2x/4x.
 * - Respaldo procedural instantáneo si algún buffer aún se está descargando o falla la red.
 */

export type AudioAssetKey =
  | 'assault'
  | 'sniper'
  | 'cqb'
  | 'medic'
  | 'drone_shot'
  | 'reload_rifle'
  | 'reload_pistol'
  | 'explosion'
  | 'grenade_throw'
  | 'grenade_bounce'
  | 'armor_hit'
  | 'melee_hit'
  | 'structure_destroy'
  | 'smoke_hiss'
  | 'emp_shock'
  | 'drone_deploy'
  | 'storm_rain'
  | 'ui_click'
  | 'bet_confirm'
  | 'round_start'
  | 'heal_chime'
  | 'kill_stinger'
  | 'victory_fanfare';

export interface AudioAssetSpec {
  urls: readonly string[];
  baseGain: number;
  pitchJitter: number;
  saturate?: boolean;
  priority: 'ui' | 'combat' | 'ambient';
}

export const AUDIO_MANIFEST: Record<AudioAssetKey, AudioAssetSpec> = {
  assault: {
    urls: [
      '/audio/weapons/assault_01.mp3',
      '/audio/weapons/assault_02.mp3',
      '/audio/weapons/assault_03.mp3',
    ],
    baseGain: 0.72,
    pitchJitter: 0.06,
    saturate: true,
    priority: 'combat',
  },
  sniper: {
    urls: ['/audio/weapons/sniper_01.mp3', '/audio/weapons/sniper_02.mp3'],
    baseGain: 0.92,
    pitchJitter: 0.04,
    saturate: true,
    priority: 'combat',
  },
  cqb: {
    urls: ['/audio/weapons/cqb_01.mp3', '/audio/weapons/cqb_02.mp3'],
    baseGain: 0.78,
    pitchJitter: 0.05,
    saturate: true,
    priority: 'combat',
  },
  medic: {
    urls: ['/audio/weapons/medic_01.mp3'],
    baseGain: 0.54,
    pitchJitter: 0.06,
    saturate: true,
    priority: 'combat',
  },
  drone_shot: {
    urls: ['/audio/weapons/drone_01.mp3'],
    baseGain: 0.44,
    pitchJitter: 0.07,
    saturate: true,
    priority: 'combat',
  },
  reload_rifle: {
    urls: ['/audio/weapons/reload_01.mp3'],
    baseGain: 0.48,
    pitchJitter: 0.03,
    priority: 'combat',
  },
  reload_pistol: {
    urls: ['/audio/weapons/reload_pistol.mp3'],
    baseGain: 0.48,
    pitchJitter: 0.03,
    priority: 'combat',
  },
  explosion: {
    urls: ['/audio/combat/explosion_01.mp3'],
    baseGain: 0.88,
    pitchJitter: 0.08,
    saturate: true,
    priority: 'combat',
  },
  grenade_throw: {
    urls: ['/audio/combat/grenade_throw.mp3'],
    baseGain: 0.46,
    pitchJitter: 0.06,
    priority: 'combat',
  },
  grenade_bounce: {
    urls: ['/audio/combat/grenade_bounce_01.mp3', '/audio/combat/grenade_bounce_02.mp3'],
    baseGain: 0.34,
    pitchJitter: 0.09,
    priority: 'combat',
  },
  armor_hit: {
    urls: ['/audio/combat/armor_hit_01.mp3', '/audio/combat/armor_hit_02.mp3'],
    baseGain: 0.36,
    pitchJitter: 0.08,
    priority: 'combat',
  },
  melee_hit: {
    urls: ['/audio/combat/melee_hit.mp3'],
    baseGain: 0.52,
    pitchJitter: 0.07,
    priority: 'combat',
  },
  structure_destroy: {
    urls: ['/audio/combat/structure_destroy.mp3'],
    baseGain: 0.58,
    pitchJitter: 0.07,
    priority: 'combat',
  },
  smoke_hiss: {
    urls: ['/audio/combat/smoke_hiss.mp3'],
    baseGain: 0.38,
    pitchJitter: 0.05,
    priority: 'combat',
  },
  emp_shock: {
    urls: ['/audio/combat/emp_shock.mp3'],
    baseGain: 0.46,
    pitchJitter: 0.05,
    priority: 'combat',
  },
  drone_deploy: {
    urls: ['/audio/combat/drone_deploy.mp3'],
    baseGain: 0.42,
    pitchJitter: 0.04,
    priority: 'combat',
  },
  storm_rain: {
    urls: ['/audio/ambient/storm_rain_loop.wav'],
    baseGain: 0.14,
    pitchJitter: 0,
    priority: 'ambient',
  },
  ui_click: {
    urls: ['/audio/ui/ui_click.wav'],
    baseGain: 0.34,
    pitchJitter: 0.03,
    priority: 'ui',
  },
  bet_confirm: {
    urls: ['/audio/ui/bet_confirm.mp3'],
    baseGain: 0.42,
    pitchJitter: 0,
    priority: 'ui',
  },
  round_start: {
    urls: ['/audio/ui/round_start.mp3'],
    baseGain: 0.48,
    pitchJitter: 0,
    priority: 'ui',
  },
  heal_chime: {
    urls: ['/audio/ui/heal_chime.mp3'],
    baseGain: 0.34,
    pitchJitter: 0.03,
    priority: 'combat',
  },
  kill_stinger: {
    urls: ['/audio/ui/kill_stinger.mp3'],
    baseGain: 0.44,
    pitchJitter: 0.04,
    priority: 'combat',
  },
  victory_fanfare: {
    urls: ['/audio/ui/victory_fanfare.mp3'],
    baseGain: 0.52,
    pitchJitter: 0,
    priority: 'ui',
  },
};

export function extractNewEvents(
  events: ArenaEventSnapshot[],
  lastProcessedSeq: number
): { newEvents: ArenaEventSnapshot[]; nextSeq: number } {
  if (events.length === 0) {
    return { newEvents: [], nextSeq: lastProcessedSeq };
  }
  const newestSeq = events[events.length - 1].seq;
  let seqCursor = newestSeq < lastProcessedSeq ? 0 : lastProcessedSeq;
  const newEvents: ArenaEventSnapshot[] = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.seq <= seqCursor) continue;
    seqCursor = ev.seq;
    newEvents.push(ev);
  }
  return { newEvents, nextSeq: seqCursor };
}

interface DecodedAudioEntry {
  buffer: AudioBuffer;
  onsetSec: number;
}

function detectOnsetSeconds(buffer: AudioBuffer): number {
  try {
    const ch = buffer.getChannelData(0);
    const maxScan = Math.min(ch.length, Math.floor(buffer.sampleRate * 0.06));
    for (let i = 0; i < maxScan; i++) {
      if (Math.abs(ch[i]) >= 0.008) {
        return i / buffer.sampleRate;
      }
    }
  } catch {
    return 0;
  }
  return 0;
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  // Ambiente climático continuo (Lluvia grabada + brisa procedural)
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private crackBuffer: AudioBuffer | null = null;
  private gunSaturator: WaveShaperNode | null = null;

  private decodedBuffers = new Map<string, DecodedAudioEntry>();
  private loadingUrls = new Map<string, Promise<void>>();
  private lastVariantIdx = new Map<AudioAssetKey, number>();
  private preloadStarted = false;

  private muted = false;
  private volume = 0.65;
  private initialized = false;
  private prevSoldierFiring = new Map<number, boolean>();
  private lastProcessedEventSeq = 0;

  private lastShotAt = 0;
  private lastHitAt = 0;
  private lastExplosionAt = 0;
  private lastGrenadeThrowAt = 0;
  private lastHealAt = 0;
  private lastMeleeAt = 0;
  private lastKillAt = 0;
  private lastZonePulseAt = 0;
  private lastDroneShotAt = 0;
  private lastGrenadeBounceAt = 0;
  private lastDestroyAt = 0;
  private lastFlashAt = 0;
  private lastRicochetAt = 0;
  private lastPenetrationAt = 0;
  private lastDoorCreakAt = 0;
  private lastDoorBreachAt = 0;
  private lastShieldBlockAt = 0;
  private lastSimSpeed = 1;
  private prevDroneFiring = new Map<number, boolean>();
  private reusableDestroyedSet = new Set<number>();
  private lifecycleBound = false;

  private handleVisibilityLifecycle = (): void => {
    if (!this.ctx) return;
    if (typeof document !== 'undefined' && document.hidden) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch((err) => {
          console.warn('[SoundManager] suspend on hide failed:', err);
        });
      }
      return;
    }
    if (!this.muted && this.initialized && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch((err) => {
        console.warn('[SoundManager] resume on visible failed:', err);
      });
    }
  };

  private handlePageHide = (): void => {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch((err) => {
        console.warn('[SoundManager] suspend on pagehide failed:', err);
      });
    }
  };

  private bindLifecycleListeners(): void {
    if (this.lifecycleBound || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.lifecycleBound = true;
    document.addEventListener('visibilitychange', this.handleVisibilityLifecycle);
    window.addEventListener('pagehide', this.handlePageHide);
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public needsResume(): boolean {
    return !this.initialized || !this.ctx || this.ctx.state === 'suspended';
  }

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    this.bindLifecycleListeners();

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.setupGraph(this.ctx);
      this.initialized = true;
      this.preloadAssets();
    }

    if (this.ctx.state === 'suspended' && (typeof document === 'undefined' || !document.hidden)) {
      void this.ctx.resume().catch((err) => {
        console.warn('[SoundManager] AudioContext resume failed:', err);
      });
    }
    this.applyMasterGain();
    return true;
  }

  private preloadAssets(): void {
    if (this.preloadStarted || !this.ctx || typeof fetch === 'undefined') return;
    this.preloadStarted = true;

    const ctx = this.ctx;
    const uiKeys: AudioAssetKey[] = [];
    const combatKeys: AudioAssetKey[] = [];
    const ambientKeys: AudioAssetKey[] = [];

    (Object.keys(AUDIO_MANIFEST) as AudioAssetKey[]).forEach((key) => {
      const spec = AUDIO_MANIFEST[key];
      if (spec.priority === 'ui') uiKeys.push(key);
      else if (spec.priority === 'ambient') ambientKeys.push(key);
      else combatKeys.push(key);
    });

    const loadUrl = (url: string): Promise<void> => {
      if (this.decodedBuffers.has(url)) return Promise.resolve();
      const existing = this.loadingUrls.get(url);
      if (existing) return existing;

      const task = fetch(url)
        .then((res) => {
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          return res.arrayBuffer();
        })
        .then((raw) => ctx.decodeAudioData(raw))
        .then((buffer) => {
          if (this.ctx !== ctx) return;
          this.decodedBuffers.set(url, {
            buffer,
            onsetSec: url.endsWith('.wav') ? 0 : detectOnsetSeconds(buffer),
          });
          if (url === AUDIO_MANIFEST.storm_rain.urls[0]) {
            this.attachRainLoopBuffer(ctx, buffer);
          }
        })
        .catch((err) => {
          console.warn(`[SoundManager] Audio fallback active for ${url}:`, err);
        })
        .finally(() => {
          this.loadingUrls.delete(url);
        });

      this.loadingUrls.set(url, task);
      return task;
    };

    const loadGroup = (keys: AudioAssetKey[]) =>
      Promise.allSettled(keys.flatMap((k) => AUDIO_MANIFEST[k].urls.map((u) => loadUrl(u))));

    // Cargar UI primero (baja latencia), luego combate y lluvia ambiente
    void loadGroup(uiKeys).then(() => {
      if (this.ctx !== ctx) return;
      void loadGroup(combatKeys);
      void loadGroup(ambientKeys);
    });
  }

  private attachRainLoopBuffer(ctx: AudioContext, buffer: AudioBuffer): void {
    if (this.ctx !== ctx || !this.compressor || this.rainSource) return;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainGain.connect(this.compressor);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(rainGain);
    src.start();

    this.rainGain = rainGain;
    this.rainSource = src;
  }

  private connectSpatialNode(
    ctx: AudioContext,
    baseDest: AudioNode,
    pan = 0,
    occluded = false
  ): AudioNode {
    let tail: AudioNode = baseDest;
    if (Math.abs(pan) > 0.03 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.88, Math.min(0.88, pan));
      panner.connect(tail);
      tail = panner;
    }
    if (occluded) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 920;
      lp.Q.value = 0.7;
      lp.connect(tail);
      tail = lp;
    }
    return tail;
  }

  private playSampled(
    key: AudioAssetKey,
    options?: {
      intensity?: number;
      delaySec?: number;
      playbackRate?: number;
      maxDurationSec?: number;
      pan?: number;
      occluded?: boolean;
    }
  ): boolean {
    if (!this.ctx || !this.compressor || this.muted) return false;
    const spec = AUDIO_MANIFEST[key];
    const readyEntries: DecodedAudioEntry[] = [];
    for (const url of spec.urls) {
      const entry = this.decodedBuffers.get(url);
      if (entry) readyEntries.push(entry);
    }
    if (readyEntries.length === 0) return false;

    let pickIdx = 0;
    if (readyEntries.length > 1) {
      const prevIdx = this.lastVariantIdx.get(key) ?? -1;
      pickIdx = Math.floor(Math.random() * readyEntries.length);
      if (pickIdx === prevIdx) {
        pickIdx = (pickIdx + 1) % readyEntries.length;
      }
      this.lastVariantIdx.set(key, pickIdx);
    }

    const picked = readyEntries[pickIdx];
    const ctx = this.ctx;
    const when = ctx.currentTime + (options?.delaySec ?? 0);
    const occluded = Boolean(options?.occluded);
    const amp = Math.max(0.08, Math.min(1.2, options?.intensity ?? 1)) * (occluded ? 0.62 : 1.0);
    const jitter = spec.pitchJitter > 0 ? 1 + (Math.random() * 2 - 1) * spec.pitchJitter : 1;
    const rate = (options?.playbackRate ?? 1) * jitter;

    const src = ctx.createBufferSource();
    src.buffer = picked.buffer;
    src.playbackRate.setValueAtTime(Math.max(0.45, Math.min(1.85, rate)), when);

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(spec.baseGain * amp, when);

    const baseDest = spec.saturate && this.gunSaturator ? this.gunSaturator : this.compressor;
    const dest = this.connectSpatialNode(ctx, baseDest, options?.pan ?? 0, occluded);
    src.connect(gainNode);
    gainNode.connect(dest);

    const offset = Math.min(picked.onsetSec, Math.max(0, picked.buffer.duration - 0.02));
    if (options?.maxDurationSec && options.maxDurationSec > 0.04) {
      const playDur = Math.min(options.maxDurationSec, Math.max(0.02, picked.buffer.duration - offset));
      src.start(when, offset, playDur);
    } else {
      src.start(when, offset);
    }
    return true;
  }

  private runWithUnlockedContext(fn: (ctx: AudioContext) => void): void {
    if (this.muted) return;
    if (!this.ctx) {
      this.unlock();
    }
    const ctx = this.ctx;
    if (!ctx || !this.compressor) return;
    if (ctx.state === 'running') {
      fn(ctx);
      return;
    }
    if (ctx.state === 'suspended' && (typeof document === 'undefined' || !document.hidden)) {
      void ctx
        .resume()
        .then(() => {
          if (!this.muted && this.ctx === ctx && ctx.state === 'running' && this.compressor) {
            fn(ctx);
          }
        })
        .catch((err) => {
          console.warn('[SoundManager] resume before playback failed:', err);
        });
    }
  }

  private setupGraph(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 10;
    comp.ratio.value = 7;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    comp.connect(master);
    master.connect(ctx.destination);

    this.compressor = comp;
    this.masterGain = master;

    // Saturador suave para cuerpo balístico sin distorsionar muestras ya masterizadas
    const sat = ctx.createWaveShaper();
    const nSamples = 1024;
    const curve = new Float32Array(nSamples);
    const k = 2.1;
    for (let i = 0; i < nSamples; i++) {
      const x = (i * 2) / nSamples - 1;
      curve[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    sat.curve = curve;
    sat.oversample = '2x';
    sat.connect(comp);
    this.gunSaturator = sat;

    // 1. Buffer de ruido rosa/marrón para brisa de arena y respaldo de lluvia
    const bufferLen = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.06 * white) / 1.06;
      data[i] = white * 0.55 + lastOut * 1.3;
    }
    this.noiseBuffer = buf;

    // 2. Buffer de ruido blanco seco para respaldo procedural instantáneo
    const crackLen = Math.floor(ctx.sampleRate * 1.5);
    const cBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
    const cData = cBuf.getChannelData(0);
    for (let i = 0; i < crackLen; i++) {
      cData[i] = Math.random() * 2 - 1;
    }
    this.crackBuffer = cBuf;

    // 3. Ambiente continuo base (brisa de arena o respaldo hasta que decodifique storm_rain_loop.wav)
    const ambSrc = ctx.createBufferSource();
    ambSrc.buffer = buf;
    ambSrc.loop = true;

    const ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'bandpass';
    ambFilter.frequency.value = 480;
    ambFilter.Q.value = 0.7;

    const ambGain = ctx.createGain();
    ambGain.gain.value = 0;

    ambSrc.connect(ambFilter);
    ambFilter.connect(ambGain);
    ambGain.connect(comp);
    ambSrc.start();

    this.ambientSource = ambSrc;
    this.ambientFilter = ambFilter;
    this.ambientGain = ambGain;
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted) {
      this.unlock();
    }
    this.applyMasterGain();
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.volume > 0 && !this.muted) {
      this.unlock();
    }
    this.applyMasterGain();
  }

  public resetArenaTracking(): void {
    this.prevSoldierFiring.clear();
    this.prevDroneFiring.clear();
    this.lastProcessedEventSeq = 0;
  }

  private updateAmbientBed(phase: RoomPhase, weather: WeatherMode, isTurbo = false): void {
    if (!this.ctx || !this.ambientGain || !this.ambientFilter) return;
    const now = this.ctx.currentTime;
    if (this.muted || phase !== 'RACING' || isTurbo) {
      this.ambientGain.gain.setTargetAtTime(0, now, 0.18);
      if (this.rainGain) {
        this.rainGain.gain.setTargetAtTime(0, now, 0.18);
      }
      return;
    }

    if (weather === 'wet') {
      if (this.rainGain) {
        this.rainGain.gain.setTargetAtTime(AUDIO_MANIFEST.storm_rain.baseGain, now, 0.3);
        this.ambientFilter.frequency.setTargetAtTime(360, now, 0.25);
        this.ambientFilter.Q.setTargetAtTime(0.7, now, 0.25);
        this.ambientGain.gain.setTargetAtTime(0.012, now, 0.25);
      } else {
        this.ambientFilter.frequency.setTargetAtTime(920, now, 0.25);
        this.ambientFilter.Q.setTargetAtTime(0.65, now, 0.25);
        this.ambientGain.gain.setTargetAtTime(0.055, now, 0.25);
      }
    } else {
      if (this.rainGain) {
        this.rainGain.gain.setTargetAtTime(0, now, 0.25);
      }
      this.ambientFilter.frequency.setTargetAtTime(260, now, 0.25);
      this.ambientFilter.Q.setTargetAtTime(0.9, now, 0.25);
      this.ambientGain.gain.setTargetAtTime(0.018, now, 0.25);
    }
  }

  private spatialAttenuation(x: number, y: number, lx: number, ly: number): number {
    const dist = Math.hypot(x - lx, y - ly);
    return Math.max(0.22, Math.min(1.0, 1.05 - dist / 950));
  }

  private spatialPan(x: number, lx: number): number {
    return Math.max(-0.88, Math.min(0.88, (x - lx) / 420));
  }

  private segmentHitsRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number
  ): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    let tmin = 0;
    let tmax = 1;
    if (Math.abs(dx) < 1e-6) {
      if (x1 < rx || x1 > rx + rw) return false;
    } else {
      const inv = 1 / dx;
      let t1 = (rx - x1) * inv;
      let t2 = (rx + rw - x1) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    if (Math.abs(dy) < 1e-6) {
      if (y1 < ry || y1 > ry + rh) return false;
    } else {
      const inv = 1 / dy;
      let t1 = (ry - y1) * inv;
      let t2 = (ry + rh - y1) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    return true;
  }

  private isAudioOccluded(
    ex: number,
    ey: number,
    lx: number,
    ly: number,
    obstacles?: ArenaObstacle[],
    doors?: ArenaDoor[],
    doorSnapshots?: DoorSnapshot[]
  ): boolean {
    if (Math.hypot(ex - lx, ey - ly) < 42) return false;
    if (obstacles) {
      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        if (ob.destroyed || this.reusableDestroyedSet.has(ob.id)) continue;
        if (ob.kind !== 'wall' && ob.kind !== 'pillar') continue;
        if (this.segmentHitsRect(lx, ly, ex, ey, ob.x, ob.y, ob.w, ob.h)) {
          return true;
        }
      }
    }
    if (doors && doors.length > 0) {
      for (let i = 0; i < doors.length; i++) {
        const d = doors[i];
        const snap = doorSnapshots?.find((ds) => ds.id === d.id);
        const state = snap ? snap.state : d.state;
        const openAngle = snap ? snap.openAngle : d.openAngle;
        if (state === 'breached' || openAngle >= 0.55) continue;
        const ang = d.baseAngle + d.swingDir * openAngle * (Math.PI * 0.56);
        const dx2 = d.x + Math.cos(ang) * d.length;
        const dy2 = d.y + Math.sin(ang) * d.length;
        const rdx = ex - lx;
        const rdy = ey - ly;
        const sdx = dx2 - d.x;
        const sdy = dy2 - d.y;
        const denom = rdx * sdy - rdy * sdx;
        if (Math.abs(denom) < 1e-6) continue;
        const qpx = d.x - lx;
        const qpy = d.y - ly;
        const t = (qpx * sdy - qpy * sdx) / denom;
        const u = (qpx * rdy - qpy * rdx) / denom;
        if (t > 0.05 && t < 0.95 && u >= 0 && u <= 1) {
          return true;
        }
      }
    }
    return false;
  }

  public updateFromArenaSnapshots(
    soldiers: SoldierSnapshot[],
    events: ArenaEventSnapshot[],
    focusedSoldierId: number,
    phase: RoomPhase,
    weather: WeatherMode,
    zoneRadius = 960,
    drones: DroneSnapshot[] = [],
    simSpeed = 1,
    spatialContext?: {
      obstacles?: ArenaObstacle[];
      doors?: ArenaDoor[];
      doorSnapshots?: DoorSnapshot[];
      destroyedObstacleIds?: number[];
    }
  ): void {
    this.lastSimSpeed = simSpeed;
    if (!this.ctx || this.ctx.state !== 'running') return;

    const isTurbo = simSpeed >= 25;
    this.updateAmbientBed(phase, weather, isTurbo);

    const { newEvents, nextSeq } = extractNewEvents(events, this.lastProcessedEventSeq);
    this.lastProcessedEventSeq = nextSeq;

    if (phase !== 'RACING' || this.muted) {
      for (const s of soldiers) {
        this.prevSoldierFiring.set(s.id, s.firing);
      }
      for (const d of drones) {
        this.prevDroneFiring.set(d.id, d.firing);
      }
      return;
    }

    this.reusableDestroyedSet.clear();
    const destroyedIds = spatialContext?.destroyedObstacleIds;
    if (destroyedIds) {
      for (let i = 0; i < destroyedIds.length; i++) {
        this.reusableDestroyedSet.add(destroyedIds[i]);
      }
    }

    let listener = soldiers.find((s) => s.id === focusedSoldierId && s.alive);
    if (!listener) {
      let bestFit = -Infinity;
      for (let i = 0; i < soldiers.length; i++) {
        const cand = soldiers[i];
        if (cand.alive && cand.fitness > bestFit) {
          bestFit = cand.fitness;
          listener = cand;
        }
      }
      if (!listener) listener = soldiers[0];
    }
    const lx = listener ? listener.x : 800;
    const ly = listener ? listener.y : 500;
    const obstacles = spatialContext?.obstacles;
    const doors = spatialContext?.doors;
    const doorSnaps = spatialContext?.doorSnapshots;

    // Prioridad espacial en disparos para que el operador enfocado nunca quede bloqueado por disparos lejanos
    const queuedShots: {
      role: SoldierRole;
      weaponId?: WeaponId;
      gain: number;
      isFocused: boolean;
      pan: number;
      occluded: boolean;
    }[] = [];
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      const wasFiring = this.prevSoldierFiring.get(s.id) ?? false;
      this.prevSoldierFiring.set(s.id, s.firing);
      if (!isTurbo && s.firing && !wasFiring) {
        const isFocused = s.id === focusedSoldierId;
        const occluded = isFocused
          ? false
          : this.isAudioOccluded(s.x, s.y, lx, ly, obstacles, doors, doorSnaps);
        const gain = isFocused ? 0.96 : this.spatialAttenuation(s.x, s.y, lx, ly) * 0.72;
        queuedShots.push({
          role: s.role,
          weaponId: s.weaponId,
          gain,
          isFocused,
          pan: isFocused ? 0 : this.spatialPan(s.x, lx),
          occluded,
        });
      }
    }
    if (!isTurbo && queuedShots.length > 0) {
      queuedShots.sort((a, b) => b.gain - a.gain);
      const maxShots = Math.min(3, queuedShots.length);
      for (let i = 0; i < maxShots; i++) {
        this.triggerGunshot(
          queuedShots[i].role,
          queuedShots[i].gain,
          queuedShots[i].isFocused || queuedShots[i].gain >= 0.72,
          i * 0.008,
          queuedShots[i].weaponId,
          queuedShots[i].pan,
          queuedShots[i].occluded
        );
      }
    }

    for (let i = 0; i < drones.length; i++) {
      const dr = drones[i];
      const wasFiring = this.prevDroneFiring.get(dr.id) ?? false;
      this.prevDroneFiring.set(dr.id, dr.firing);
      if (!isTurbo && dr.firing && !wasFiring) {
        this.triggerDroneShot(
          this.spatialAttenuation(dr.x, dr.y, lx, ly) * 0.7,
          this.spatialPan(dr.x, lx)
        );
      }
    }

    for (let i = 0; i < newEvents.length; i++) {
      const ev = newEvents[i];
      const atten = this.spatialAttenuation(ev.x, ev.y, lx, ly);
      const pan = this.spatialPan(ev.x, lx);
      const occluded = this.isAudioOccluded(ev.x, ev.y, lx, ly, obstacles, doors, doorSnaps);
      if (isTurbo) {
        if (ev.kind === 'explosion' || ev.kind === 'flash') {
          this.triggerExplosion(Math.max(0.28, atten * 0.48), 460, false, pan, occluded);
        } else if (ev.kind === 'kill') {
          this.triggerKillStinger(0.35, 450);
        } else if (
          ev.kind === 'streak_airstrike' ||
          ev.kind === 'streak_napalm' ||
          ev.kind === 'streak_smoke_mortar'
        ) {
          this.triggerAirstrikeWarning(0.4);
        } else if (ev.kind === 'claymore_trip') {
          this.triggerExplosion(Math.max(0.35, atten * 0.6), 420, false, pan, occluded);
        }
        continue;
      }

      switch (ev.kind) {
        case 'explosion':
          this.triggerExplosion(
            ev.weapon === 'airstrike' || ev.weapon === 'barrel' || ev.weapon === 'launcher'
              ? Math.max(0.72, atten)
              : Math.max(0.45, atten),
            130,
            ev.weapon === 'airstrike' || ev.weapon === 'barrel' || ev.weapon === 'launcher',
            pan,
            occluded
          );
          break;
        case 'flash':
          this.triggerFlashbang(Math.max(0.4, atten), pan, occluded);
          break;
        case 'ricochet':
          this.triggerRicochetPing(atten * 0.75, pan, occluded);
          break;
        case 'penetration':
          this.triggerPenetrationThud(atten * 0.7, pan, occluded);
          break;
        case 'door_peek':
          this.triggerDoorCreak(atten * 0.65, pan, occluded);
          break;
        case 'door_open':
          this.triggerDoorCreak(atten * 0.85, pan, occluded);
          break;
        case 'door_breach':
          this.triggerDoorBreach(Math.max(0.55, atten), pan, occluded);
          break;
        case 'shield_block':
          this.triggerShieldRicochet(Math.max(0.42, atten), pan, occluded);
          break;
        case 'grenade':
          this.triggerGrenadeThrow(atten, pan, occluded);
          break;
        case 'heal':
        case 'revive':
        case 'bandage':
          this.triggerHealChime(ev.kind === 'revive' ? Math.max(0.55, atten) : atten);
          break;
        case 'downed':
          this.triggerArmorHit(Math.max(0.45, atten), ev.targetId === focusedSoldierId, pan, occluded);
          break;
        case 'melee':
          this.triggerMeleeStrike(atten, pan, occluded);
          break;
        case 'hit':
          this.triggerArmorHit(
            atten * 0.8,
            ev.targetId === focusedSoldierId || ev.actorId === focusedSoldierId,
            pan,
            occluded
          );
          break;
        case 'kill':
          this.triggerKillStinger(ev.actorId === focusedSoldierId ? 0.9 : atten * 0.65);
          break;
        case 'reload':
          if (ev.actorId === focusedSoldierId) {
            const actor = soldiers.find((s) => s.id === ev.actorId);
            this.triggerReloadClick(0.8, actor?.role);
          }
          break;
        case 'emp':
          this.triggerEmpShock(Math.max(0.4, atten), pan, occluded);
          break;
        case 'smoke':
          this.triggerSmokeHiss(Math.max(0.35, atten), pan, occluded);
          break;
        case 'destroy':
          this.triggerStructureDestroy(Math.max(0.38, atten), pan, occluded);
          break;
        case 'streak_drone':
        case 'streak_sentry':
          this.triggerDroneDeploy(Math.max(0.55, atten));
          break;
        case 'streak_supply':
          this.triggerHealChime(Math.max(0.55, atten));
          break;
        case 'streak_jammer':
          this.triggerEmpShock(Math.max(0.45, atten), pan, occluded);
          break;
        case 'streak_airstrike':
          this.triggerAirstrikeWarning(0.85);
          break;
        case 'streak_smoke_mortar':
          this.triggerSmokeHiss(Math.max(0.55, atten), pan, occluded);
          this.triggerAirstrikeWarning(0.45);
          break;
        case 'streak_napalm':
          this.triggerAirstrikeWarning(0.95);
          break;
        case 'streak_trophy':
          this.triggerReloadClick(0.75, 'cqb');
          break;
        case 'trophy_intercept':
          this.triggerShieldRicochet(Math.max(0.6, atten), pan, occluded);
          break;
        case 'streak_kamikaze':
        case 'streak_swarm':
          this.triggerDroneDeploy(Math.max(0.68, atten));
          break;
        case 'streak_medic':
        case 'streak_reinforce':
          this.triggerHealChime(Math.max(0.68, atten));
          break;
        case 'streak_claymore':
          this.triggerReloadClick(0.7, 'assault');
          break;
        case 'claymore_trip':
          this.triggerExplosion(Math.max(0.78, atten), 120, true, pan, occluded);
          break;
        case 'streak_juggernaut':
          this.triggerDoorBreach(Math.max(0.65, atten), pan, occluded);
          break;
      }
    }

    // Pulso de advertencia cuando el anillo de Muerte Súbita está cerrándose
    if (!isTurbo && zoneRadius < 945) {
      const nowMs = performance.now();
      const intervalMs = zoneRadius < 350 ? 1150 : 1850;
      if (nowMs - this.lastZonePulseAt > intervalMs) {
        this.lastZonePulseAt = nowMs;
        this.triggerZonePulse(zoneRadius < 350 ? 0.45 : 0.25);
      }
    }
  }

  private triggerGunshot(
    role: SoldierRole,
    intensity: number,
    highPriority = false,
    delayOffsetSec = 0,
    weaponId?: WeaponId,
    pan = 0,
    occluded = false
  ): void {
    if (!this.ctx || !this.compressor || !this.crackBuffer || this.muted) return;
    const nowMs = performance.now();
    const minCooldown = highPriority ? 18 : 34;
    if (delayOffsetSec === 0 && nowMs - this.lastShotAt < minCooldown) return;
    this.lastShotAt = nowMs;

    const amp = Math.max(0.18, Math.min(1, intensity)) * (occluded ? 0.65 : 1.0);
    const wClass = weaponId ? WEAPON_CATALOG[weaponId]?.weaponClass : undefined;
    const isHeavyCal =
      wClass === 'sniper' || wClass === 'battle_rifle' || wClass === 'dmr' || wClass === 'lmg';
    const sampleKey: AudioAssetKey =
      wClass === 'sniper' || wClass === 'dmr' || role === 'sniper'
        ? 'sniper'
        : wClass === 'shotgun' || wClass === 'launcher' || wClass === 'smg' || role === 'cqb'
        ? 'cqb'
        : wClass === 'pistol' || role === 'medic'
        ? 'medic'
        : 'assault';
    const rate =
      weaponId === 'barrett'
        ? 0.72
        : wClass === 'launcher'
        ? 0.66
        : wClass === 'shotgun'
        ? 0.82
        : wClass === 'lmg'
        ? 0.86
        : wClass === 'battle_rifle'
        ? 0.89
        : wClass === 'dmr'
        ? 0.94
        : wClass === 'pistol'
        ? weaponId === 'deagle'
          ? 0.88
          : 1.15
        : wClass === 'smg'
        ? 1.1
        : wClass === 'carbine'
        ? 1.04
        : 1.0;
    if (
      this.playSampled(sampleKey, {
        intensity:
          wClass === 'launcher' || wClass === 'shotgun' || wClass === 'lmg'
            ? Math.min(1.18, amp * 1.14)
            : amp,
        delaySec: delayOffsetSec,
        playbackRate: rate,
        pan,
        occluded,
      })
    ) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime + delayOffsetSec;
    const jitter = 0.93 + Math.random() * 0.14;
    const satTarget = this.gunSaturator || this.compressor;
    const randOffset = Math.random() * 0.8;

    const isSniper = wClass === 'sniper' || (!wClass && role === 'sniper');
    const isLauncher = wClass === 'launcher';
    const isHeavy = isSniper || wClass === 'battle_rifle' || wClass === 'lmg' || wClass === 'dmr';
    const isPistol = wClass === 'pistol';
    const isCqb = wClass === 'shotgun' || wClass === 'smg' || (!wClass && role === 'cqb');
    const isMedic = isPistol || (!wClass && role === 'medic');

    // 1. Chasquido supersónico / estampido de pólvora según categoría de arma
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.crackBuffer;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = isLauncher ? 'lowpass' : isHeavy || wClass === 'carbine' || wClass === 'rifle' ? 'highpass' : 'bandpass';
    crackFilter.frequency.setValueAtTime(
      (isLauncher
        ? 440
        : isSniper
        ? 1520
        : wClass === 'lmg'
        ? 1380
        : isHeavyCal
        ? 1620
        : isCqb
        ? 1260
        : isMedic
        ? 980
        : 1850) * jitter,
      now
    );
    if (crackFilter.type === 'bandpass') {
      crackFilter.Q.value = isMedic ? 1.4 : 0.9;
    }
    const crackGain = ctx.createGain();
    const crackDur = isLauncher ? 0.14 : isSniper ? 0.19 : wClass === 'lmg' ? 0.11 : isCqb ? 0.052 : isMedic ? 0.042 : 0.072;
    const crackPeak =
      (isLauncher ? 0.72 : isSniper ? 0.88 : isHeavyCal ? 0.76 : isMedic ? 0.36 : isCqb ? 0.48 : 0.66) * amp;
    crackGain.gain.setValueAtTime(crackPeak, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + crackDur);
    crackSrc.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(satTarget);
    crackSrc.start(now, randOffset, crackDur + 0.02);

    // 2. Golpe de presión de cámara (ruido grave denso; el M32 añade "thump" de tubo 40mm)
    const thumpSrc = ctx.createBufferSource();
    thumpSrc.buffer = this.noiseBuffer || this.crackBuffer;
    const thumpLp = ctx.createBiquadFilter();
    thumpLp.type = 'lowpass';
    thumpLp.frequency.setValueAtTime((isLauncher ? 210 : isSniper ? 380 : isHeavyCal ? 330 : isCqb ? 310 : 340) * jitter, now);
    thumpLp.Q.value = isLauncher ? 2.4 : 1.1;
    const thumpGain = ctx.createGain();
    const thumpDur = isLauncher ? 0.16 : isSniper ? 0.14 : 0.06;
    thumpGain.gain.setValueAtTime((isLauncher || isSniper ? 0.94 : isMedic ? 0.38 : 0.68) * amp, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + thumpDur);
    thumpSrc.connect(thumpLp);
    thumpLp.connect(thumpGain);
    thumpGain.connect(satTarget);
    thumpSrc.start(now, randOffset * 0.5, thumpDur + 0.02);

    // 3. Cola acústica de hormigón / eco en arena
    if (!isMedic) {
      const tailSrc = ctx.createBufferSource();
      tailSrc.buffer = this.noiseBuffer || this.crackBuffer;
      const tailBp = ctx.createBiquadFilter();
      tailBp.type = 'lowpass';
      tailBp.frequency.setValueAtTime(isSniper ? 920 : isLauncher ? 540 : 680, now + 0.02);
      tailBp.frequency.exponentialRampToValueAtTime(160, now + (isSniper ? 0.38 : 0.18));
      const tailGain = ctx.createGain();
      const tailDur = isSniper ? 0.42 : 0.19;
      tailGain.gain.setValueAtTime(0.001, now);
      tailGain.gain.linearRampToValueAtTime((isSniper ? 0.28 : 0.14) * amp, now + 0.022);
      tailGain.gain.exponentialRampToValueAtTime(0.001, now + tailDur);
      tailSrc.connect(tailBp);
      tailBp.connect(tailGain);
      tailGain.connect(this.compressor);
      tailSrc.start(now, (randOffset + 0.3) % 1.0, tailDur + 0.02);
    }

    // 4. Cierre metálico del cerrojo / casquillo de latón para operador cercano
    if (amp >= 0.65) {
      const boltSrc = ctx.createBufferSource();
      boltSrc.buffer = this.crackBuffer;
      const boltBp = ctx.createBiquadFilter();
      boltBp.type = 'bandpass';
      boltBp.frequency.value = isMedic ? 2900 : 3400;
      boltBp.Q.value = 4.2;
      const boltGain = ctx.createGain();
      boltGain.gain.setValueAtTime(0.18 * amp, now + 0.006);
      boltGain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      boltSrc.connect(boltBp);
      boltBp.connect(boltGain);
      boltGain.connect(this.compressor);
      boltSrc.start(now + 0.006, 0.1, 0.03);

      const clinkTime = now + (isSniper ? 0.28 : 0.17);
      const clinkOsc = ctx.createOscillator();
      const clinkGain = ctx.createGain();
      clinkOsc.type = 'sine';
      clinkOsc.frequency.value = (isSniper ? 4100 : 5800) * jitter;
      clinkGain.gain.setValueAtTime(0.032 * amp, clinkTime);
      clinkGain.gain.exponentialRampToValueAtTime(0.0008, clinkTime + 0.045);
      clinkOsc.connect(clinkGain);
      clinkGain.connect(this.compressor);
      clinkOsc.start(clinkTime);
      clinkOsc.stop(clinkTime + 0.05);
    }
  }

  private triggerArmorHit(intensity: number, highPriority = false, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHitAt < (highPriority ? 35 : 65)) return;
    this.lastHitAt = nowMs;

    const amp = Math.max(0.15, Math.min(1, intensity));
    if (this.playSampled('armor_hit', { intensity: amp, pan, occluded })) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const buf = this.crackBuffer || this.noiseBuffer;
    if (!buf) return;

    // Golpe seco sobre placa balística de Kevlar/cerámica + esquirla corta
    const thud = ctx.createBufferSource();
    thud.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 340 + Math.random() * 140;
    lp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    thud.connect(lp);
    lp.connect(g);
    g.connect(this.connectSpatialNode(ctx, this.compressor, pan, occluded));
    thud.start(now, Math.random() * 0.5, 0.05);
  }

  private triggerGrenadeThrow(intensity: number, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastGrenadeThrowAt < 180) return;
    this.lastGrenadeThrowAt = nowMs;

    const amp = Math.max(0.2, Math.min(1, intensity));
    if (this.playSampled('grenade_throw', { intensity: amp, pan, occluded })) return;

    const now = this.ctx.currentTime;
    const dest = this.connectSpatialNode(this.ctx, this.compressor, pan, occluded);

    // Clic mecánico de espoleta + ráfaga de lanzamiento
    const buf = this.crackBuffer || this.noiseBuffer;
    if (buf) {
      const pin = this.ctx.createBufferSource();
      pin.buffer = buf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 3200;
      hp.Q.value = 3.5;
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.14 * amp, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      pin.connect(hp);
      hp.connect(pg);
      pg.connect(dest);
      pin.start(now, 0.1, 0.03);
    }

    if (this.noiseBuffer) {
      const whoosh = this.ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(480, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.13);
      bp.Q.value = 1.8;
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.15 * amp, now);
      wg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      whoosh.connect(bp);
      bp.connect(wg);
      wg.connect(dest);
      whoosh.start(now);
      whoosh.stop(now + 0.17);
    }
  }

  private triggerExplosion(
    intensity = 0.85,
    minCooldownMs = 130,
    heavyBlast = false,
    pan = 0,
    occluded = false
  ): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastExplosionAt < minCooldownMs) return;
    this.lastExplosionAt = nowMs;

    const amp = Math.max(0.25, Math.min(1, intensity));
    if (
      this.playSampled('explosion', {
        intensity: heavyBlast ? Math.min(1.15, amp * 1.12) : amp,
        playbackRate: heavyBlast ? 0.86 : 1.0,
        pan,
        occluded,
      })
    ) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const satTarget = this.connectSpatialNode(ctx, this.gunSaturator || this.compressor, pan, occluded);
    const compTarget = this.connectSpatialNode(ctx, this.compressor, pan, occluded);

    // Detonación real sin onda sinusoidal descendente caricaturesca:
    // 1) Estallido seco de onda expansiva saturada
    if (this.crackBuffer) {
      const crack = ctx.createBufferSource();
      crack.buffer = this.crackBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 0.28);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.82 * amp, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      crack.connect(lp);
      lp.connect(cg);
      cg.connect(satTarget);
      crack.start(now, Math.random() * 0.4, 0.32);
    }

    // 2) Retumbo sub-grave y escombros prolongados
    if (this.noiseBuffer) {
      const blast = ctx.createBufferSource();
      blast.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, now);
      lp.frequency.exponentialRampToValueAtTime(85, now + 0.56);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.68 * amp, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

      blast.connect(lp);
      lp.connect(nGain);
      nGain.connect(compTarget);
      blast.start(now);
      blast.stop(now + 0.6);
    }
  }

  private triggerMeleeStrike(intensity = 0.7, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastMeleeAt < 110) return;
    this.lastMeleeAt = nowMs;

    const amp = Math.max(0.2, Math.min(1, intensity));
    if (this.playSampled('melee_hit', { intensity: amp, pan, occluded })) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.compressor, pan, occluded);

    // Golpe seco grave en cuerpo/equipo
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    g.gain.setValueAtTime(0.28 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.125);

    // Crujido táctico de impacto cuerpo a cuerpo
    const buf = this.crackBuffer || this.noiseBuffer;
    if (buf) {
      const crunch = ctx.createBufferSource();
      crunch.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350, now);
      bp.Q.value = 1.25;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22 * amp, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      crunch.connect(bp);
      bp.connect(cg);
      cg.connect(dest);
      crunch.start(now, Math.random() * 0.4, 0.075);
    }
  }

  private triggerStructureDestroy(intensity = 0.65, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDestroyAt < 120) return;
    this.lastDestroyAt = nowMs;

    const amp = Math.max(0.2, Math.min(1, intensity));
    if (this.playSampled('structure_destroy', { intensity: amp, pan, occluded })) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.compressor, pan, occluded);
    const buf = this.crackBuffer || this.noiseBuffer;
    if (buf) {
      const shatter = ctx.createBufferSource();
      shatter.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.18);
      bp.Q.value = 1.1;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.36 * amp, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      shatter.connect(bp);
      bp.connect(sg);
      sg.connect(dest);
      shatter.start(now, Math.random() * 0.4, 0.2);
    }
    if (this.noiseBuffer) {
      const collapse = ctx.createBufferSource();
      collapse.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(290, now);
      lp.frequency.exponentialRampToValueAtTime(85, now + 0.24);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.32 * amp, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      collapse.connect(lp);
      lp.connect(cg);
      cg.connect(dest);
      collapse.start(now, 0, 0.28);
    }
  }

  private triggerHealChime(intensity = 0.8): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHealAt < 340) return;
    this.lastHealAt = nowMs;

    if (this.playSampled('heal_chime', { intensity })) return;

    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.05;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.09 * intensity, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(t0);
      osc.stop(t0 + 0.22);
    });
  }

  private triggerKillStinger(intensity = 0.75, minCooldownMs = 160): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastKillAt < minCooldownMs) return;
    this.lastKillAt = nowMs;

    if (this.playSampled('kill_stinger', { intensity })) return;

    const now = this.ctx.currentTime;
    const notes = [880, 587.33];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.11 * intensity, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(t0);
      osc.stop(t0 + 0.13);
    });
  }

  private triggerZonePulse(intensity = 0.3): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.22);
    g.gain.setValueAtTime(0.08 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  private triggerReloadClick(intensity = 0.7, role?: SoldierRole): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const amp = Math.max(0.2, Math.min(1, intensity));
    const key: AudioAssetKey =
      role === 'medic' || role === 'cqb' ? 'reload_pistol' : 'reload_rifle';
    if (this.playSampled(key, { intensity: amp })) return;

    const buf = this.crackBuffer || this.noiseBuffer;
    if (!buf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Secuencia mecánica realista en 3 pasos: soltar cargador -> encajar nuevo -> montar cerrojo
    const stages: { delay: number; freq: number; q: number; dur: number; gain: number }[] = [
      { delay: 0, freq: 2400, q: 3.4, dur: 0.028, gain: 0.16 },
      { delay: 0.22, freq: 380, q: 1.5, dur: 0.045, gain: 0.24 },
      { delay: 0.46, freq: 3100, q: 3.8, dur: 0.032, gain: 0.2 },
      { delay: 0.51, freq: 2650, q: 3.0, dur: 0.035, gain: 0.22 },
    ];
    for (const st of stages) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = st.freq;
      bp.Q.value = st.q;
      const g = ctx.createGain();
      const t0 = now + st.delay;
      g.gain.setValueAtTime(st.gain * amp, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + st.dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.compressor);
      src.start(t0, Math.random() * 0.4, st.dur + 0.01);
    }
  }

  private triggerEmpShock(intensity = 0.8, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const amp = Math.max(0.2, Math.min(1, intensity));
    if (this.playSampled('emp_shock', { intensity: amp, pan, occluded })) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.compressor, pan, occluded);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.28);
    g.gain.setValueAtTime(0.22 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.31);

    // Chisporroteo eléctrico de descarga PEM
    if (this.crackBuffer) {
      const arc = ctx.createBufferSource();
      arc.buffer = this.crackBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800, now);
      const ag = ctx.createGain();
      ag.gain.setValueAtTime(0.2 * amp, now);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      arc.connect(hp);
      hp.connect(ag);
      ag.connect(dest);
      arc.start(now, Math.random() * 0.4, 0.24);
    }
  }

  private triggerSmokeHiss(intensity = 0.7, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    if (this.playSampled('smoke_hiss', { intensity, pan, occluded })) return;
    if (!this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.setValueAtTime(1600, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.2 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.connectSpatialNode(this.ctx, this.compressor, pan, occluded));
    src.start(now);
    src.stop(now + 0.46);
  }

  private triggerDroneDeploy(intensity = 0.75): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    if (this.playSampled('drone_deploy', { intensity })) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.24);
    g.gain.setValueAtTime(0.14 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  private triggerDroneShot(intensity = 0.65, pan = 0): void {
    if (!this.ctx || !this.compressor || !this.crackBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDroneShotAt < 58) return;
    this.lastDroneShotAt = nowMs;

    const amp = Math.max(0.2, Math.min(1, intensity));
    if (this.playSampled('drone_shot', { intensity: amp, pan })) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const satTarget = this.connectSpatialNode(ctx, this.gunSaturator || this.compressor, pan, false);

    // Estampido balístico corto de torreta ligera (respaldo procedural)
    const src = ctx.createBufferSource();
    src.buffer = this.crackBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1750 + Math.random() * 240;
    bp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    src.connect(bp);
    bp.connect(g);
    g.connect(satTarget);
    src.start(now, Math.random() * 0.6, 0.05);
  }

  private triggerAirstrikeWarning(intensity = 0.85): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;
    // Dos tonos de alerta táctica + pasada de reactor aéreo
    [960, 1280].forEach((freq, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const t0 = now + idx * 0.14;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.095 * intensity, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(t0);
      osc.stop(t0 + 0.12);
    });
    if (this.noiseBuffer) {
      const jet = this.ctx.createBufferSource();
      jet.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(240, now + 0.15);
      bp.frequency.exponentialRampToValueAtTime(1400, now + 1.0);
      bp.frequency.exponentialRampToValueAtTime(320, now + 1.85);
      bp.Q.value = 1.6;
      const jg = this.ctx.createGain();
      jg.gain.setValueAtTime(0.01, now + 0.15);
      jg.gain.linearRampToValueAtTime(0.22 * intensity, now + 0.95);
      jg.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
      jet.connect(bp);
      bp.connect(jg);
      jg.connect(this.compressor);
      jet.start(now + 0.15);
      jet.stop(now + 1.95);
    }
  }

  public playUiClick(): void {
    this.runWithUnlockedContext((ctx) => {
      if (!this.compressor) return;
      if (this.playSampled('ui_click', { intensity: 1 })) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(560, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.032);
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.04);
    });
  }

  public playBetConfirm(): void {
    this.runWithUnlockedContext((ctx) => {
      if (!this.compressor) return;
      if (this.playSampled('bet_confirm', { intensity: 1 })) return;
      const now = ctx.currentTime;
      [587.33, 880].forEach((f, idx) => {
        if (!this.compressor) return;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + idx * 0.065;
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.11, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(t0);
        osc.stop(t0 + 0.15);
      });
    });
  }

  public playRoundStart(): void {
    this.runWithUnlockedContext((ctx) => {
      if (!this.compressor) return;
      if (this.playSampled('round_start', { intensity: 1 })) return;
      const now = ctx.currentTime;
      [440, 554.37, 659.25].forEach((f, idx) => {
        if (!this.compressor) return;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + idx * 0.09;
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.12, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(t0);
        osc.stop(t0 + 0.2);
      });
    });
  }

  public playVictoryFanfare(wonBet: boolean): void {
    this.runWithUnlockedContext((ctx) => {
      if (!this.compressor) return;
      if (
        this.playSampled('victory_fanfare', {
          intensity: wonBet ? 1.0 : 0.78,
          playbackRate: wonBet ? 1.04 : 0.9,
        })
      ) {
        return;
      }
      const now = ctx.currentTime;
      const notes = wonBet ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        if (!this.compressor) return;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + idx * 0.085;
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.13, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(t0);
        osc.stop(t0 + 0.36);
      });
    });
  }

  public playGrenadeBounce(intensity = 0.45): void {
    if (!this.ctx || !this.compressor || this.muted || this.lastSimSpeed >= 25) return;
    if (this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastGrenadeBounceAt < 85) return;
    this.lastGrenadeBounceAt = nowMs;

    const amp = Math.max(0.12, Math.min(0.85, intensity));
    if (this.playSampled('grenade_bounce', { intensity: amp })) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Metallic clink of grenade body off concrete/stone + short damped surface thud
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650 + Math.random() * 420, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.045);
    g.gain.setValueAtTime(0.14 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.06);

    const buf = this.crackBuffer || this.noiseBuffer;
    if (buf) {
      const thud = ctx.createBufferSource();
      thud.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 320;
      bp.Q.value = 1.6;
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.15 * amp, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      thud.connect(bp);
      bp.connect(tg);
      tg.connect(this.compressor);
      thud.start(now, 0.05, 0.04);
    }
  }

  private triggerFlashbang(intensity = 0.85, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastFlashAt < 220) return;
    this.lastFlashAt = nowMs;

    const amp = Math.max(0.25, Math.min(1, intensity)) * (occluded ? 0.55 : 1);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const satTarget = this.connectSpatialNode(ctx, this.gunSaturator || this.compressor, pan, occluded);
    const compTarget = this.connectSpatialNode(ctx, this.compressor, pan, occluded);

    if (this.crackBuffer) {
      const pop = ctx.createBufferSource();
      pop.buffer = this.crackBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.Q.value = 0.9;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.75 * amp, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      pop.connect(bp);
      bp.connect(pg);
      pg.connect(satTarget);
      pop.start(now, Math.random() * 0.3, 0.18);
    }

    if (amp > 0.45) {
      const ringOsc = ctx.createOscillator();
      const rg = ctx.createGain();
      ringOsc.type = 'sine';
      ringOsc.frequency.setValueAtTime(3650, now + 0.02);
      rg.gain.setValueAtTime(0.045 * amp, now + 0.02);
      rg.gain.exponentialRampToValueAtTime(0.0005, now + 0.65);
      ringOsc.connect(rg);
      rg.connect(compTarget);
      ringOsc.start(now + 0.02);
      ringOsc.stop(now + 0.68);
    }
  }

  private triggerRicochetPing(intensity = 0.55, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastRicochetAt < 90) return;
    this.lastRicochetAt = nowMs;

    const amp = Math.max(0.15, Math.min(0.9, intensity)) * (occluded ? 0.6 : 1);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.compressor, pan, occluded);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const startFreq = 2600 + Math.random() * 1400;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(920 + Math.random() * 350, now + 0.11);
    g.gain.setValueAtTime(0.12 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private triggerPenetrationThud(intensity = 0.5, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPenetrationAt < 85) return;
    this.lastPenetrationAt = nowMs;

    const amp = Math.max(0.15, Math.min(0.85, intensity)) * (occluded ? 0.68 : 1);
    const buf = this.crackBuffer || this.noiseBuffer;
    if (!buf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 480 + Math.random() * 160;
    lp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.connectSpatialNode(ctx, this.compressor, pan, occluded));
    src.start(now, Math.random() * 0.4, 0.06);
  }

  private triggerDoorCreak(intensity = 0.6, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDoorCreakAt < 180) return;
    this.lastDoorCreakAt = nowMs;

    const amp = Math.max(0.14, Math.min(0.9, intensity)) * (occluded ? 0.65 : 1);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.compressor, pan, occluded);

    // Chasquido metálico del pestillo + leve crujido de bisagra
    const buf = this.crackBuffer || this.noiseBuffer;
    if (buf) {
      const latch = ctx.createBufferSource();
      latch.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100 + Math.random() * 350;
      bp.Q.value = 3.2;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0.16 * amp, now);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
      latch.connect(bp);
      bp.connect(lg);
      lg.connect(dest);
      latch.start(now, 0.08, 0.04);
    }

    const hinge = ctx.createOscillator();
    const hg = ctx.createGain();
    hinge.type = 'sawtooth';
    hinge.frequency.setValueAtTime(210 + Math.random() * 50, now + 0.02);
    hinge.frequency.exponentialRampToValueAtTime(145, now + 0.19);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 540;
    hg.gain.setValueAtTime(0.055 * amp, now + 0.02);
    hg.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
    hinge.connect(lp);
    lp.connect(hg);
    hg.connect(dest);
    hinge.start(now + 0.02);
    hinge.stop(now + 0.21);
  }

  private triggerDoorBreach(intensity = 0.85, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDoorBreachAt < 140) return;
    this.lastDoorBreachAt = nowMs;

    const amp = Math.max(0.25, Math.min(1.05, intensity)) * (occluded ? 0.68 : 1);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.gunSaturator || this.compressor, pan, occluded);

    // Golpe seco de bota táctica + astillamiento del marco
    if (this.noiseBuffer) {
      const kick = ctx.createBufferSource();
      kick.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(360, now);
      lp.frequency.exponentialRampToValueAtTime(75, now + 0.16);
      const kg = ctx.createGain();
      kg.gain.setValueAtTime(0.55 * amp, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      kick.connect(lp);
      lp.connect(kg);
      kg.connect(dest);
      kick.start(now, 0, 0.18);
    }
    if (this.crackBuffer) {
      const splinter = ctx.createBufferSource();
      splinter.buffer = this.crackBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1420, now + 0.012);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.22);
      bp.Q.value = 1.05;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.46 * amp, now + 0.012);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      splinter.connect(bp);
      bp.connect(sg);
      sg.connect(dest);
      splinter.start(now + 0.012, Math.random() * 0.4, 0.24);
    }
  }

  private triggerShieldRicochet(intensity = 0.65, pan = 0, occluded = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastShieldBlockAt < 65) return;
    this.lastShieldBlockAt = nowMs;

    const amp = Math.max(0.18, Math.min(0.95, intensity)) * (occluded ? 0.62 : 1);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.connectSpatialNode(ctx, this.compressor, pan, occluded);

    // Impacto metálico sobre placa balística AR500 del escudo
    const ping = ctx.createOscillator();
    const pg = ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1850 + Math.random() * 480, now);
    ping.frequency.exponentialRampToValueAtTime(760, now + 0.09);
    pg.gain.setValueAtTime(0.16 * amp, now);
    pg.gain.exponentialRampToValueAtTime(0.0008, now + 0.1);
    ping.connect(pg);
    pg.connect(dest);
    ping.start(now);
    ping.stop(now + 0.11);

    const buf = this.crackBuffer || this.noiseBuffer;
    if (buf) {
      const thud = ctx.createBufferSource();
      thud.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 520;
      bp.Q.value = 1.6;
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.24 * amp, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      thud.connect(bp);
      bp.connect(tg);
      tg.connect(dest);
      thud.start(now, Math.random() * 0.4, 0.05);
    }
  }

  public dispose(): void {
    if (this.lifecycleBound && typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityLifecycle);
      window.removeEventListener('pagehide', this.handlePageHide);
      this.lifecycleBound = false;
    }
    try {
      this.ambientSource?.stop();
      this.rainSource?.stop();
      void this.ctx?.close();
    } catch (err) {
      console.warn('[SoundManager] dispose cleanup warning:', err);
    }
    this.decodedBuffers.clear();
    this.loadingUrls.clear();
    this.rainSource = null;
    this.rainGain = null;
    this.ambientSource = null;
    this.preloadStarted = false;
    this.ctx = null;
    this.initialized = false;
  }
}

export const soundManager = new SoundManager();
