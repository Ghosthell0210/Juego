import {
  ArenaEventSnapshot,
  DroneSnapshot,
  RoomPhase,
  SoldierRole,
  SoldierSnapshot,
  WeatherMode,
} from '../../shared/types.ts';

/**
 * EvoRace Bet — Gestor de Audio Procedural Integral (Web Audio API)
 * Sintetiza sin archivos externos:
 * - Compresor maestro anti-saturación para ráfagas en 2x/4x.
 * - Ambiente climático dinámico (lluvia/tormenta o brisa de arena).
 * - Arena Táctica: Armas por rol con mezcla espacial, impactos en blindaje,
 *   lanzamiento y detonación de granadas, cuerpo a cuerpo, curación, bajas y alerta de zona.
 * - Interfaz y flujo: Clics táctiles, confirmación de apuestas, inicio de ronda y victoria.
 */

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

export class SoundManager {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  // Ambiente climático continuo (Tormenta / Aire de arena)
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private crackBuffer: AudioBuffer | null = null;
  private gunSaturator: WaveShaperNode | null = null;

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
  private lastSimSpeed = 1;
  private prevDroneFiring = new Map<number, boolean>();
  private lifecycleBound = false;

  private handleVisibilityLifecycle = (): void => {
    if (!this.ctx) return;
    if (typeof document !== 'undefined' && document.hidden) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
      return;
    }
    if (!this.muted && this.initialized && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  };

  private handlePageHide = (): void => {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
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
    }

    if (this.ctx.state === 'suspended' && (typeof document === 'undefined' || !document.hidden)) {
      void this.ctx.resume().catch(() => {});
    }
    this.applyMasterGain();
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
        .catch(() => {});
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

    // Saturador no-lineal tanh para golpe balístico realista de armas reales
    const sat = ctx.createWaveShaper();
    const nSamples = 1024;
    const curve = new Float32Array(nSamples);
    const k = 3.6;
    for (let i = 0; i < nSamples; i++) {
      const x = (i * 2) / nSamples - 1;
      curve[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    sat.curve = curve;
    sat.oversample = '2x';
    sat.connect(comp);
    this.gunSaturator = sat;

    // 1. Buffer de ruido rosa/marrón para viento, lluvia y retumbo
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

    // 2. Buffer de ruido blanco seco con transitorio de onda de choque para disparos reales
    const crackLen = Math.floor(ctx.sampleRate * 1.5);
    const cBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
    const cData = cBuf.getChannelData(0);
    for (let i = 0; i < crackLen; i++) {
      cData[i] = Math.random() * 2 - 1;
    }
    this.crackBuffer = cBuf;

    // 3. Ambiente continuo (viento / lluvia en tormenta)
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
      return;
    }

    if (weather === 'wet') {
      this.ambientFilter.frequency.setTargetAtTime(920, now, 0.25);
      this.ambientFilter.Q.setTargetAtTime(0.65, now, 0.25);
      this.ambientGain.gain.setTargetAtTime(0.055, now, 0.25);
    } else {
      this.ambientFilter.frequency.setTargetAtTime(260, now, 0.25);
      this.ambientFilter.Q.setTargetAtTime(0.9, now, 0.25);
      this.ambientGain.gain.setTargetAtTime(0.018, now, 0.25);
    }
  }

  private spatialAttenuation(x: number, y: number, lx: number, ly: number): number {
    const dist = Math.hypot(x - lx, y - ly);
    return Math.max(0.22, Math.min(1.0, 1.05 - dist / 950));
  }

  public updateFromArenaSnapshots(
    soldiers: SoldierSnapshot[],
    events: ArenaEventSnapshot[],
    focusedSoldierId: number,
    phase: RoomPhase,
    weather: WeatherMode,
    zoneRadius = 960,
    drones: DroneSnapshot[] = [],
    simSpeed = 1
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

    // Prioridad espacial en disparos para que el operador enfocado nunca quede bloqueado por disparos lejanos
    const queuedShots: { role: SoldierRole; gain: number; isFocused: boolean }[] = [];
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      const wasFiring = this.prevSoldierFiring.get(s.id) ?? false;
      this.prevSoldierFiring.set(s.id, s.firing);
      if (!isTurbo && s.firing && !wasFiring) {
        const isFocused = s.id === focusedSoldierId;
        const gain = isFocused ? 0.96 : this.spatialAttenuation(s.x, s.y, lx, ly) * 0.72;
        queuedShots.push({ role: s.role, gain, isFocused });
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
          i * 0.008
        );
      }
    }

    for (let i = 0; i < drones.length; i++) {
      const dr = drones[i];
      const wasFiring = this.prevDroneFiring.get(dr.id) ?? false;
      this.prevDroneFiring.set(dr.id, dr.firing);
      if (!isTurbo && dr.firing && !wasFiring) {
        this.triggerDroneShot(this.spatialAttenuation(dr.x, dr.y, lx, ly) * 0.7);
      }
    }

    for (let i = 0; i < newEvents.length; i++) {
      const ev = newEvents[i];
      const atten = this.spatialAttenuation(ev.x, ev.y, lx, ly);
      if (isTurbo) {
        if (ev.kind === 'explosion') {
          this.triggerExplosion(Math.max(0.28, atten * 0.48), 460);
        } else if (ev.kind === 'kill') {
          this.triggerKillStinger(0.35, 450);
        } else if (ev.kind === 'streak_airstrike') {
          this.triggerAirstrikeWarning(0.4);
        }
        continue;
      }

      switch (ev.kind) {
        case 'explosion':
          this.triggerExplosion(
            ev.weapon === 'airstrike' || ev.weapon === 'barrel'
              ? Math.max(0.75, atten)
              : Math.max(0.45, atten)
          );
          break;
        case 'grenade':
          this.triggerGrenadeThrow(atten);
          break;
        case 'heal':
          this.triggerHealChime(atten);
          break;
        case 'melee':
          this.triggerMeleeStrike(atten);
          break;
        case 'hit':
          this.triggerArmorHit(atten * 0.8, ev.targetId === focusedSoldierId || ev.actorId === focusedSoldierId);
          break;
        case 'kill':
          this.triggerKillStinger(ev.actorId === focusedSoldierId ? 0.9 : atten * 0.65);
          break;
        case 'reload':
          if (ev.actorId === focusedSoldierId) {
            this.triggerReloadClick(0.8);
          }
          break;
        case 'emp':
          this.triggerEmpShock(Math.max(0.4, atten));
          break;
        case 'smoke':
          this.triggerSmokeHiss(Math.max(0.35, atten));
          break;
        case 'destroy':
          this.triggerStructureDestroy(Math.max(0.38, atten));
          break;
        case 'streak_drone':
          this.triggerDroneDeploy(Math.max(0.55, atten));
          break;
        case 'streak_airstrike':
          this.triggerAirstrikeWarning(0.85);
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
    delayOffsetSec = 0
  ): void {
    if (!this.ctx || !this.compressor || !this.crackBuffer || this.muted) return;
    const nowMs = performance.now();
    const minCooldown = highPriority ? 18 : 34;
    if (delayOffsetSec === 0 && nowMs - this.lastShotAt < minCooldown) return;
    this.lastShotAt = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime + delayOffsetSec;
    const amp = Math.max(0.18, Math.min(1, intensity));
    const jitter = 0.93 + Math.random() * 0.14;
    const satTarget = this.gunSaturator || this.compressor;
    const randOffset = Math.random() * 0.8;

    const isSniper = role === 'sniper';
    const isCqb = role === 'cqb';
    const isMedic = role === 'medic';

    // 1. Chasquido supersónico / estampido de pólvora (cero barrido sinusoidal)
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.crackBuffer;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = isSniper || role === 'assault' ? 'highpass' : 'bandpass';
    crackFilter.frequency.setValueAtTime(
      (isSniper ? 1650 : isCqb ? 1280 : isMedic ? 980 : 1850) * jitter,
      now
    );
    if (crackFilter.type === 'bandpass') {
      crackFilter.Q.value = isMedic ? 1.4 : 0.9;
    }
    const crackGain = ctx.createGain();
    const crackDur = isSniper ? 0.19 : isCqb ? 0.048 : isMedic ? 0.042 : 0.072;
    const crackPeak = (isSniper ? 0.88 : isMedic ? 0.34 : isCqb ? 0.44 : 0.68) * amp;
    crackGain.gain.setValueAtTime(crackPeak, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + crackDur);
    crackSrc.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(satTarget);
    crackSrc.start(now, randOffset, crackDur + 0.02);

    // 2. Golpe de presión de cámara (ruido grave denso, sin tono musical/láser)
    const thumpSrc = ctx.createBufferSource();
    thumpSrc.buffer = this.noiseBuffer || this.crackBuffer;
    const thumpLp = ctx.createBiquadFilter();
    thumpLp.type = 'lowpass';
    thumpLp.frequency.setValueAtTime((isSniper ? 380 : isCqb ? 310 : 340) * jitter, now);
    thumpLp.Q.value = 1.1;
    const thumpGain = ctx.createGain();
    const thumpDur = isSniper ? 0.14 : 0.055;
    thumpGain.gain.setValueAtTime((isSniper ? 0.92 : isMedic ? 0.38 : 0.64) * amp, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + thumpDur);
    thumpSrc.connect(thumpLp);
    thumpLp.connect(thumpGain);
    thumpGain.connect(satTarget);
    thumpSrc.start(now, randOffset * 0.5, thumpDur + 0.02);

    // 3. Cola acústica de hormigón / eco en arena (para rifles y tirador)
    if (!isMedic) {
      const tailSrc = ctx.createBufferSource();
      tailSrc.buffer = this.noiseBuffer || this.crackBuffer;
      const tailBp = ctx.createBiquadFilter();
      tailBp.type = 'lowpass';
      tailBp.frequency.setValueAtTime(isSniper ? 920 : 680, now + 0.02);
      tailBp.frequency.exponentialRampToValueAtTime(160, now + (isSniper ? 0.38 : 0.16));
      const tailGain = ctx.createGain();
      const tailDur = isSniper ? 0.42 : 0.17;
      tailGain.gain.setValueAtTime(0.001, now);
      tailGain.gain.linearRampToValueAtTime((isSniper ? 0.28 : 0.12) * amp, now + 0.022);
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

      // Tintineo metálico de casquillo cayendo al suelo (~165ms) o ciclo de cerrojo de francotirador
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

  private triggerArmorHit(intensity: number, highPriority = false): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHitAt < (highPriority ? 35 : 65)) return;
    this.lastHitAt = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.15, Math.min(1, intensity));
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
    g.connect(this.compressor);
    thud.start(now, Math.random() * 0.5, 0.05);
  }

  private triggerGrenadeThrow(intensity: number): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastGrenadeThrowAt < 180) return;
    this.lastGrenadeThrowAt = nowMs;

    const now = this.ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));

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
      pg.connect(this.compressor);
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
      wg.connect(this.compressor);
      whoosh.start(now);
      whoosh.stop(now + 0.17);
    }
  }

  private triggerExplosion(intensity = 0.85, minCooldownMs = 130): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastExplosionAt < minCooldownMs) return;
    this.lastExplosionAt = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.25, Math.min(1, intensity));
    const satTarget = this.gunSaturator || this.compressor;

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
      nGain.connect(this.compressor);
      blast.start(now);
      blast.stop(now + 0.6);
    }
  }

  private triggerMeleeStrike(intensity = 0.7): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastMeleeAt < 110) return;
    this.lastMeleeAt = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));

    // Golpe seco grave en cuerpo/equipo
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    g.gain.setValueAtTime(0.28 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.compressor);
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
      cg.connect(this.compressor);
      crunch.start(now, Math.random() * 0.4, 0.075);
    }
  }

  private triggerStructureDestroy(intensity = 0.65): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDestroyAt < 120) return;
    this.lastDestroyAt = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));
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
      sg.connect(this.compressor);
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
      cg.connect(this.compressor);
      collapse.start(now, 0, 0.28);
    }
  }

  private triggerHealChime(intensity = 0.8): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHealAt < 340) return;
    this.lastHealAt = nowMs;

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

  private triggerReloadClick(intensity = 0.7): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const buf = this.crackBuffer || this.noiseBuffer;
    if (!buf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));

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

  private triggerEmpShock(intensity = 0.8): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.28);
    g.gain.setValueAtTime(0.22 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(this.compressor);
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
      ag.connect(this.compressor);
      arc.start(now, Math.random() * 0.4, 0.24);
    }
  }

  private triggerSmokeHiss(intensity = 0.7): void {
    if (!this.ctx || !this.compressor || this.muted || !this.noiseBuffer) return;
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
    g.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.46);
  }

  private triggerDroneDeploy(intensity = 0.75): void {
    if (!this.ctx || !this.compressor || this.muted) return;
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

  private triggerDroneShot(intensity = 0.65): void {
    if (!this.ctx || !this.compressor || !this.crackBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDroneShotAt < 58) return;
    this.lastDroneShotAt = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));
    const satTarget = this.gunSaturator || this.compressor;

    // Estampido balístico corto de torreta ligera (cero láser sine 1320->420Hz)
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

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.max(0.12, Math.min(0.85, intensity));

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

  public dispose(): void {
    if (this.lifecycleBound && typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityLifecycle);
      window.removeEventListener('pagehide', this.handlePageHide);
      this.lifecycleBound = false;
    }
    try {
      this.ambientSource?.stop();
      void this.ctx?.close();
    } catch {
      // ignore cleanup error
    }
    this.ctx = null;
    this.initialized = false;
  }
}

export const soundManager = new SoundManager();
