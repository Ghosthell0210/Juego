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

export class SoundManager {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  // Ambiente climático continuo (Tormenta / Aire de arena)
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;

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
  private prevDroneFiring = new Map<number, boolean>();

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.setupGraph(this.ctx);
      this.initialized = true;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.applyMasterGain();
    return true;
  }

  private setupGraph(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    comp.connect(master);
    master.connect(ctx.destination);

    this.compressor = comp;
    this.masterGain = master;

    // 1. Buffer de ruido blanco/rosa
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

    // 4. Ambiente continuo (viento / lluvia en tormenta)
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

  private updateAmbientBed(phase: RoomPhase, weather: WeatherMode): void {
    if (!this.ctx || !this.ambientGain || !this.ambientFilter) return;
    const now = this.ctx.currentTime;
    if (this.muted || phase !== 'RACING') {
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
    drones: DroneSnapshot[] = []
  ): void {
    if (!this.ctx) return;
    if (this.ctx.state !== 'running') return;

    this.updateAmbientBed(phase, weather);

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
      listener = [...soldiers].filter((s) => s.alive).sort((a, b) => b.fitness - a.fitness)[0] || soldiers[0];
    }
    const lx = listener ? listener.x : 800;
    const ly = listener ? listener.y : 500;

    for (const s of soldiers) {
      const wasFiring = this.prevSoldierFiring.get(s.id) ?? false;
      this.prevSoldierFiring.set(s.id, s.firing);
      if (s.firing && !wasFiring) {
        const gain =
          s.id === focusedSoldierId ? 0.95 : this.spatialAttenuation(s.x, s.y, lx, ly) * 0.72;
        this.triggerGunshot(s.role, gain);
      }
    }

    for (const dr of drones) {
      const wasFiring = this.prevDroneFiring.get(dr.id) ?? false;
      this.prevDroneFiring.set(dr.id, dr.firing);
      if (dr.firing && !wasFiring) {
        this.triggerDroneShot(this.spatialAttenuation(dr.x, dr.y, lx, ly) * 0.7);
      }
    }

    for (const ev of events) {
      if (ev.seq <= this.lastProcessedEventSeq) continue;
      this.lastProcessedEventSeq = ev.seq;

      const atten = this.spatialAttenuation(ev.x, ev.y, lx, ly);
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
          this.triggerArmorHit(atten * 0.8);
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
        case 'streak_drone':
          this.triggerDroneDeploy(Math.max(0.55, atten));
          break;
        case 'streak_airstrike':
          this.triggerAirstrikeWarning(0.85);
          break;
      }
    }

    // Pulso de advertencia cuando el anillo de Muerte Súbita está cerrándose
    if (zoneRadius < 945) {
      const nowMs = performance.now();
      const intervalMs = zoneRadius < 350 ? 1150 : 1850;
      if (nowMs - this.lastZonePulseAt > intervalMs) {
        this.lastZonePulseAt = nowMs;
        this.triggerZonePulse(zoneRadius < 350 ? 0.45 : 0.25);
      }
    }
  }

  private triggerGunshot(role: SoldierRole, intensity: number): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastShotAt < 45) return;
    this.lastShotAt = nowMs;

    const now = this.ctx.currentTime;
    const amp = Math.max(0.15, Math.min(1, intensity));

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(
        role === 'sniper' ? 1950 : role === 'cqb' ? 1180 : role === 'medic' ? 1620 : 1460,
        now
      );
      filter.Q.value = role === 'sniper' ? 2.5 : 1.35;

      const gain = this.ctx.createGain();
      const dur = role === 'sniper' ? 0.18 : role === 'cqb' ? 0.06 : 0.095;
      gain.gain.setValueAtTime((role === 'sniper' ? 0.36 : 0.22) * amp, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);
      src.start(now);
      src.stop(now + dur + 0.01);
    }

    const punch = this.ctx.createOscillator();
    const pGain = this.ctx.createGain();
    punch.type = role === 'sniper' ? 'sawtooth' : 'triangle';
    punch.frequency.setValueAtTime(role === 'sniper' ? 310 : role === 'cqb' ? 175 : 210, now);
    punch.frequency.exponentialRampToValueAtTime(46, now + 0.075);
    pGain.gain.setValueAtTime((role === 'sniper' ? 0.26 : 0.15) * amp, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    punch.connect(pGain);
    pGain.connect(this.compressor);
    punch.start(now);
    punch.stop(now + 0.085);
  }

  private triggerArmorHit(intensity: number): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHitAt < 65) return;
    this.lastHitAt = nowMs;

    const now = this.ctx.currentTime;
    const amp = Math.max(0.15, Math.min(1, intensity));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.055);
    g.gain.setValueAtTime(0.16 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  private triggerGrenadeThrow(intensity: number): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastGrenadeThrowAt < 180) return;
    this.lastGrenadeThrowAt = nowMs;

    const now = this.ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1, intensity));

    // Clic de anilla + silbido de lanzamiento
    const click = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1350, now);
    click.frequency.exponentialRampToValueAtTime(640, now + 0.04);
    cg.gain.setValueAtTime(0.14 * amp, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    click.connect(cg);
    cg.connect(this.compressor);
    click.start(now);
    click.stop(now + 0.05);

    if (this.noiseBuffer) {
      const whoosh = this.ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1400, now + 0.14);
      bp.Q.value = 2.0;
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

  private triggerExplosion(intensity = 0.85): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastExplosionAt < 140) return;
    this.lastExplosionAt = nowMs;

    const now = this.ctx.currentTime;
    const amp = Math.max(0.25, Math.min(1, intensity));

    const boom = this.ctx.createOscillator();
    const boomGain = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(118, now);
    boom.frequency.exponentialRampToValueAtTime(24, now + 0.38);
    boomGain.gain.setValueAtTime(0.48 * amp, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    boom.connect(boomGain);
    boomGain.connect(this.compressor);
    boom.start(now);
    boom.stop(now + 0.42);

    if (this.noiseBuffer) {
      const blast = this.ctx.createBufferSource();
      blast.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1100, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.36);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.36 * amp, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.37);

      blast.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.compressor);
      blast.start(now);
      blast.stop(now + 0.38);
    }
  }

  private triggerMeleeStrike(intensity = 0.7): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastMeleeAt < 110) return;
    this.lastMeleeAt = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.11);
    g.gain.setValueAtTime(0.28 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.125);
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

  private triggerKillStinger(intensity = 0.75): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastKillAt < 160) return;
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
    const now = this.ctx.currentTime;
    [980, 1420].forEach((freq, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      const t0 = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.065 * intensity, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(t0);
      osc.stop(t0 + 0.045);
    });
  }

  private triggerEmpShock(intensity = 0.8): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.28);
    g.gain.setValueAtTime(0.24 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.31);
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
    if (!this.ctx || !this.compressor || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDroneShotAt < 70) return;
    this.lastDroneShotAt = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.065);
    g.gain.setValueAtTime(0.11 * Math.max(0.2, intensity), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.075);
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
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(560, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.032);
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playBetConfirm(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    [587.33, 880].forEach((f, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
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
  }

  public playRoundStart(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    [440, 554.37, 659.25].forEach((f, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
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
  }

  public playVictoryFanfare(wonBet: boolean): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const notes = wonBet ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.compressor) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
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
  }

  public dispose(): void {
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
