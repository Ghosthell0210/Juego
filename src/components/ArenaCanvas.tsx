import React, { useEffect, useRef } from 'react';
import {
  AI_STATE_LABELS,
  AiTelemetryOverlay,
  AirstrikeSnapshot,
  ArenaDoor,
  ArenaEventSnapshot,
  ArenaMapData,
  ArenaObstacle,
  DeployableSnapshot,
  DoorSnapshot,
  DroneSnapshot,
  FireZoneSnapshot,
  MatchObjectiveState,
  ProjectileSnapshot,
  ROLE_LABELS,
  RoomPhase,
  SmokeCloudSnapshot,
  SoldierSnapshot,
  SquadMeta,
  WEAPON_CATALOG,
  WeaponClass,
  WeatherMode,
} from '../../shared/types.ts';
import { soundManager } from '../lib/soundManager.ts';

interface ArenaCanvasProps {
  arenaMap: ArenaMapData;
  weather: WeatherMode;
  soldiersRef: React.MutableRefObject<SoldierSnapshot[]>;
  projectilesRef: React.MutableRefObject<ProjectileSnapshot[]>;
  smokeCloudsRef: React.MutableRefObject<SmokeCloudSnapshot[]>;
  dronesRef: React.MutableRefObject<DroneSnapshot[]>;
  deployablesRef?: React.MutableRefObject<DeployableSnapshot[]>;
  doorsRef?: React.MutableRefObject<DoorSnapshot[]>;
  airstrikesRef: React.MutableRefObject<AirstrikeSnapshot[]>;
  fireZonesRef?: React.MutableRefObject<FireZoneSnapshot[]>;
  destroyedObstaclesRef: React.MutableRefObject<number[]>;
  arenaEventsRef: React.MutableRefObject<ArenaEventSnapshot[]>;
  zoneRadiusRef: React.MutableRefObject<number>;
  squadsMeta: SquadMeta[];
  focusedSoldierId: number;
  onSelectSoldier: (id: number) => void;
  showSensors: boolean;
  showAiDebug?: boolean;
  showAiOverlay?: boolean;
  objectivesRef?: React.MutableRefObject<MatchObjectiveState | null>;
  aiOverlayRef?: React.MutableRefObject<AiTelemetryOverlay | null>;
  generation: number;
  phase: RoomPhase;
}

interface VisualPulse {
  kind: ArenaEventSnapshot['kind'];
  x: number;
  y: number;
  team: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

interface ArenaParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  rgb: string;
}

interface ScorchDecal {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

interface ShellCasing {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  life: number;
  maxLife: number;
}

interface SoldierAnimState {
  prevX: number;
  prevY: number;
  walkPhase: number;
  wasFiring: boolean;
  recoil: number;
  throwElapsed: number;
  throwBlend: number;
}

const WALL_RAY_ANGLES = [-1.0472, -0.349066, 0.349066, 1.0472];
const MAX_RAY_RANGE = 220;

function seededRand(seed: number) {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function buildStaticArenaCanvas(arenaMap: ArenaMapData, weather: WeatherMode): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = arenaMap.width;
  off.height = arenaMap.height;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const rand = seededRand(arenaMap.seed + (weather === 'wet' ? 7919 : 101));

  // Base cromática diferenciada por mapa y clima
  const bgGrad = ctx.createRadialGradient(
    arenaMap.width * 0.5,
    arenaMap.height * 0.5,
    80,
    arenaMap.width * 0.5,
    arenaMap.height * 0.5,
    arenaMap.width * 0.72
  );
  if (arenaMap.key === 'ruins') {
    bgGrad.addColorStop(0, weather === 'wet' ? '#161412' : '#262019');
    bgGrad.addColorStop(1, weather === 'wet' ? '#0B0A09' : '#14110D');
  } else if (arenaMap.key === 'nexus') {
    bgGrad.addColorStop(0, weather === 'wet' ? '#081420' : '#0D1C2E');
    bgGrad.addColorStop(1, '#040912');
  } else if (arenaMap.key === 'compound') {
    bgGrad.addColorStop(0, weather === 'wet' ? '#11161F' : '#1B2129');
    bgGrad.addColorStop(1, '#0B0E14');
  } else if (arenaMap.key === 'bunker') {
    bgGrad.addColorStop(0, weather === 'wet' ? '#0F151E' : '#181E27');
    bgGrad.addColorStop(1, '#090D13');
  } else if (weather === 'wet') {
    bgGrad.addColorStop(0, '#0C1320');
    bgGrad.addColorStop(1, '#060A12');
  } else {
    bgGrad.addColorStop(0, '#121927');
    bgGrad.addColorStop(1, '#090E18');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, arenaMap.width, arenaMap.height);

  // Losas modulares de suelo (200x200) con juntas, remaches y variación tonal
  const slabSize = 200;
  const cols = Math.ceil(arenaMap.width / slabSize);
  const rows = Math.ceil(arenaMap.height / slabSize);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = c * slabSize;
      const sy = r * slabSize;
      const shade = rand();
      ctx.fillStyle =
        shade > 0.6
          ? weather === 'wet'
            ? 'rgba(30, 41, 59, 0.14)'
            : 'rgba(51, 65, 85, 0.12)'
          : 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(sx + 2, sy + 2, slabSize - 4, slabSize - 4);

      // Remaches en esquinas de cada losa
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.fillRect(sx + 7, sy + 7, 2.5, 2.5);
      ctx.fillRect(sx + slabSize - 9.5, sy + 7, 2.5, 2.5);
      ctx.fillRect(sx + 7, sy + slabSize - 9.5, 2.5, 2.5);
      ctx.fillRect(sx + slabSize - 9.5, sy + slabSize - 9.5, 2.5, 2.5);

      // Etiqueta de sector táctica
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.fillText(`S-${String(r * cols + c + 1).padStart(2, '0')}`, sx + 14, sy + 20);
    }
  }

  // Juntas de dilatación principales y subdivisión secundaria
  ctx.strokeStyle = weather === 'wet' ? 'rgba(30, 41, 59, 0.42)' : 'rgba(51, 65, 85, 0.34)';
  ctx.lineWidth = 1.5;
  for (let gx = 0; gx <= arenaMap.width; gx += slabSize) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, arenaMap.height);
    ctx.stroke();
  }
  for (let gy = 0; gy <= arenaMap.height; gy += slabSize) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(arenaMap.width, gy);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(51, 65, 85, 0.16)';
  ctx.lineWidth = 1;
  for (let gx = 100; gx < arenaMap.width; gx += slabSize) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, arenaMap.height);
    ctx.stroke();
  }
  for (let gy = 100; gy < arenaMap.height; gy += slabSize) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(arenaMap.width, gy);
    ctx.stroke();
  }

  // Manchas de desgaste / charcos húmedos deterministas
  for (let i = 0; i < 24; i++) {
    const px = 60 + rand() * (arenaMap.width - 120);
    const py = 60 + rand() * (arenaMap.height - 120);
    const rx = 20 + rand() * 50;
    const ry = 14 + rand() * 36;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle =
      weather === 'wet' ? 'rgba(56, 189, 248, 0.05)' : 'rgba(2, 6, 23, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Retícula táctica central pintada (estética militar industrial)
  const cx = arenaMap.width * 0.5;
  const cy = arenaMap.height * 0.5;
  ctx.strokeStyle = 'rgba(214, 184, 124, 0.2)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 128, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(214, 184, 124, 0.12)';
  ctx.beginPath();
  ctx.arc(cx, cy, 68, 0, Math.PI * 2);
  ctx.stroke();
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 118, cy + Math.sin(ang) * 118);
    ctx.lineTo(cx + Math.cos(ang) * 134, cy + Math.sin(ang) * 134);
    ctx.stroke();
  }

  // Plataformas elevadas y rampas tácticas (sincronizadas con nav/colisiones 34px)
  const rampRun = 34;
  for (const ez of arenaMap.elevationZones ?? []) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.fillRect(ez.x + 5, ez.y + 6, ez.w, ez.h);

    ctx.fillStyle =
      arenaMap.key === 'ruins'
        ? 'rgba(72, 60, 48, 0.52)'
        : arenaMap.key === 'nexus'
          ? 'rgba(14, 52, 74, 0.56)'
          : 'rgba(41, 52, 68, 0.58)';
    ctx.fillRect(ez.x, ez.y, ez.w, ez.h);
    ctx.strokeStyle = arenaMap.key === 'nexus' ? 'rgba(34, 211, 238, 0.45)' : 'rgba(226, 232, 240, 0.3)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(ez.x, ez.y, ez.w, ez.h);

    // Rampas direccionales
    ctx.fillStyle = arenaMap.key === 'nexus' ? 'rgba(34, 211, 238, 0.16)' : 'rgba(245, 158, 11, 0.16)';
    if (ez.rampSides.includes('w')) ctx.fillRect(ez.x, ez.y, rampRun, ez.h);
    if (ez.rampSides.includes('e')) ctx.fillRect(ez.x + ez.w - rampRun, ez.y, rampRun, ez.h);
    if (ez.rampSides.includes('n')) ctx.fillRect(ez.x, ez.y, ez.w, rampRun);
    if (ez.rampSides.includes('s')) ctx.fillRect(ez.x, ez.y + ez.h - rampRun, ez.w, rampRun);

    if (ez.label) {
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.32)';
      ctx.fillText(ez.label.toUpperCase(), ez.x + rampRun + 6, ez.y + 18);
    }
    ctx.restore();
  }

  // Zonas interiores techadas (plano táctico CQB en 2D)
  for (const rz of arenaMap.roofZones ?? []) {
    ctx.save();
    ctx.fillStyle =
      rz.material === 'cyber' ? 'rgba(14, 116, 144, 0.10)' : 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(rz.x, rz.y, rz.w, rz.h);
    ctx.strokeStyle =
      rz.material === 'cyber' ? 'rgba(34, 211, 238, 0.25)' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(rz.x, rz.y, rz.w, rz.h);
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Elementos ambientales decorativos en 2D
  for (const pr of arenaMap.props ?? []) {
    const px = pr.x + pr.w * 0.5;
    const py = pr.y + pr.h * 0.5;
    ctx.save();
    if (pr.kind === 'foliage') {
      ctx.fillStyle = 'rgba(34, 84, 48, 0.55)';
      ctx.beginPath();
      ctx.arc(px, py, Math.max(pr.w, pr.h) * 0.48, 0, Math.PI * 2);
      ctx.fill();
    } else if (pr.kind === 'rubble') {
      ctx.fillStyle = 'rgba(87, 75, 62, 0.55)';
      ctx.fillRect(pr.x, pr.y, pr.w, pr.h);
    } else if (pr.kind === 'conduit' || pr.kind === 'antenna') {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(51, 65, 85, 0.55)';
      ctx.fillRect(pr.x, pr.y, pr.w, pr.h);
    }
    ctx.restore();
  }

  // Perímetro exterior de barreras Jersey con franja ámbar/negro industrial
  ctx.strokeStyle = '#3B4148';
  ctx.lineWidth = 12;
  ctx.strokeRect(7, 7, arenaMap.width - 14, arenaMap.height - 14);
  ctx.strokeStyle = arenaMap.key === 'nexus' ? 'rgba(34, 211, 238, 0.72)' : 'rgba(202, 138, 36, 0.72)';
  ctx.lineWidth = 2.6;
  ctx.setLineDash([18, 14]);
  ctx.strokeRect(12, 12, arenaMap.width - 24, arenaMap.height - 24);
  ctx.setLineDash([]);

  return off;
}

const _reusableDestroyedSet = new Set<number>();

function drawArenaObstacles(
  ctx: CanvasRenderingContext2D,
  obstacles: ArenaObstacle[],
  destroyedIds: number[]
) {
  _reusableDestroyedSet.clear();
  for (let i = 0; i < destroyedIds.length; i++) {
    _reusableDestroyedSet.add(destroyedIds[i]);
  }
  const hasDestroyed = destroyedIds.length > 0;

  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (ob.destroyed || (hasDestroyed && _reusableDestroyedSet.has(ob.id))) {
      // Restos oscuros / escombros discretos en el suelo
      ctx.save();
      ctx.fillStyle = ob.kind === 'barrel' ? 'rgba(15, 23, 42, 0.55)' : 'rgba(15, 23, 42, 0.35)';
      ctx.beginPath();
      ctx.ellipse(
        ob.x + ob.w * 0.5,
        ob.y + ob.h * 0.5,
        ob.w * 0.55,
        ob.h * 0.55,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
      continue;
    }

    ctx.save();

    if (ob.kind === 'barrel') {
      const cx = ob.x + ob.w * 0.5;
      const cy = ob.y + ob.h * 0.5;
      const rad = Math.min(ob.w, ob.h) * 0.5;

      // Sombra
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath();
      ctx.arc(cx + 4, cy + 5, rad, 0, Math.PI * 2);
      ctx.fill();

      // Barril explosivo rojo peligro
      const bGrad = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.3, 2, cx, cy, rad);
      bGrad.addColorStop(0, '#EF4444');
      bGrad.addColorStop(1, '#7F1D1D');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.68, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(cx + rad * 0.28, cy - rad * 0.25, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    // Sombra profunda direccional
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.roundRect(ob.x + 6, ob.y + 7, ob.w, ob.h, ob.kind === 'pillar' ? 9 : 4);
    ctx.fill();

    if (ob.kind === 'wall') {
      const grad = ctx.createLinearGradient(ob.x, ob.y, ob.x, ob.y + ob.h);
      if (ob.material === 'stone') {
        grad.addColorStop(0, '#6B5D4D');
        grad.addColorStop(0.35, '#4A3F34');
        grad.addColorStop(1, '#2B241D');
      } else if (ob.material === 'cyber') {
        grad.addColorStop(0, '#164E63');
        grad.addColorStop(0.4, '#0F2940');
        grad.addColorStop(1, '#091526');
      } else {
        grad.addColorStop(0, '#334155');
        grad.addColorStop(0.25, '#1E293B');
        grad.addColorStop(1, '#0F172A');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);

      ctx.strokeStyle = ob.material === 'cyber' ? '#22D3EE' : ob.material === 'stone' ? '#8C7A66' : '#64748B';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);

      ctx.fillStyle = '#283548';
      ctx.fillRect(ob.x + 5, ob.y + 5, Math.max(2, ob.w - 10), Math.max(2, ob.h - 10));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      if (ob.w >= ob.h) {
        for (let segX = ob.x + 36; segX < ob.x + ob.w - 16; segX += 36) {
          ctx.beginPath();
          ctx.moveTo(segX, ob.y + 4);
          ctx.lineTo(segX, ob.y + ob.h - 4);
          ctx.stroke();
        }
      } else {
        for (let segY = ob.y + 36; segY < ob.y + ob.h - 16; segY += 36) {
          ctx.beginPath();
          ctx.moveTo(ob.x + 4, segY);
          ctx.lineTo(ob.x + ob.w - 4, segY);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
      ctx.beginPath();
      ctx.moveTo(ob.x + 1, ob.y + ob.h - 1);
      ctx.lineTo(ob.x + 1, ob.y + 1);
      ctx.lineTo(ob.x + ob.w - 1, ob.y + 1);
      ctx.stroke();
    } else if (ob.kind === 'cover') {
      ctx.fillStyle = '#273244';
      ctx.beginPath();
      ctx.roundRect(ob.x, ob.y, ob.w, ob.h, 6);
      ctx.fill();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const horiz = ob.w >= ob.h;
      const step = 18;
      ctx.fillStyle = '#3B485C';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      if (horiz) {
        for (let bx = ob.x + 4; bx < ob.x + ob.w - 14; bx += step) {
          const bw = Math.min(step - 2, ob.x + ob.w - 4 - bx);
          ctx.beginPath();
          ctx.roundRect(bx, ob.y + 4, bw, Math.max(6, ob.h - 8), 3);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        for (let by = ob.y + 4; by < ob.y + ob.h - 14; by += step) {
          const bh = Math.min(step - 2, ob.y + ob.h - 4 - by);
          ctx.beginPath();
          ctx.roundRect(ob.x + 4, by, Math.max(6, ob.w - 8), bh, 3);
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(ob.x + 3, ob.y + 3, Math.max(2, ob.w - 6), Math.max(2, ob.h - 6));
    } else if (ob.kind === 'crate') {
      // Caja táctica de suministros reforzada
      ctx.fillStyle = '#57432B';
      ctx.beginPath();
      ctx.roundRect(ob.x, ob.y, ob.w, ob.h, 4);
      ctx.fill();
      ctx.strokeStyle = '#A16207';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ob.x + 4, ob.y + 4);
      ctx.lineTo(ob.x + ob.w - 4, ob.y + ob.h - 4);
      ctx.moveTo(ob.x + ob.w - 4, ob.y + 4);
      ctx.lineTo(ob.x + 4, ob.y + ob.h - 4);
      ctx.stroke();
    } else {
      const pGrad = ctx.createLinearGradient(ob.x, ob.y, ob.x + ob.w, ob.y + ob.h);
      pGrad.addColorStop(0, '#24324A');
      pGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.roundRect(ob.x, ob.y, ob.w, ob.h, 9);
      ctx.fill();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const inset = Math.min(12, Math.floor(Math.min(ob.w, ob.h) * 0.24));
      ctx.fillStyle = '#0B1220';
      ctx.beginPath();
      ctx.roundRect(ob.x + inset, ob.y + inset, ob.w - inset * 2, ob.h - inset * 2, 4);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#38BDF8';
      ctx.globalAlpha = 0.65;
      ctx.fillRect(ob.x + 5, ob.y + 5, 3, 3);
      ctx.fillRect(ob.x + ob.w - 8, ob.y + 5, 3, 3);
      ctx.fillRect(ob.x + 5, ob.y + ob.h - 8, 3, 3);
      ctx.fillRect(ob.x + ob.w - 8, ob.y + ob.h - 8, 3, 3);
    }

    ctx.restore();
  }
}

function drawArenaDoors2D(
  ctx: CanvasRenderingContext2D,
  mapDoors: ArenaDoor[] | undefined,
  doorSnaps: DoorSnapshot[]
) {
  if (!mapDoors || mapDoors.length === 0) return;
  for (let i = 0; i < mapDoors.length; i++) {
    const d = mapDoors[i];
    const snap = doorSnaps.find((ds) => ds.id === d.id);
    const state = snap ? snap.state : d.state;
    const openAngle = snap ? snap.openAngle : d.openAngle;

    const ex = d.x + Math.cos(d.baseAngle) * d.length;
    const ey = d.y + Math.sin(d.baseAngle) * d.length;

    ctx.save();
    // Marco de bisagra y cerradura
    ctx.fillStyle = d.material === 'steel' ? '#94A3B8' : '#78350F';
    ctx.beginPath();
    ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2);
    ctx.arc(ex, ey, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Arco sutil de apertura
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);

    if (state === 'breached') {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + Math.cos(d.baseAngle + d.swingDir * 0.45) * (d.length * 0.3), d.y + Math.sin(d.baseAngle + d.swingDir * 0.45) * (d.length * 0.3));
      ctx.stroke();
      ctx.restore();
      continue;
    }

    const leafAng = d.baseAngle + d.swingDir * openAngle * (Math.PI * 0.56);
    const lx2 = d.x + Math.cos(leafAng) * d.length;
    const ly2 = d.y + Math.sin(leafAng) * d.length;

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(d.x + 2, d.y + 3);
    ctx.lineTo(lx2 + 2, ly2 + 3);
    ctx.stroke();

    ctx.strokeStyle = d.material === 'steel' ? '#CBD5E1' : '#D97706';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(lx2, ly2);
    ctx.stroke();

    ctx.strokeStyle = d.material === 'steel' ? '#38BDF8' : '#78350F';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }
}

function drawAirstrikes2D(
  ctx: CanvasRenderingContext2D,
  airstrikes: AirstrikeSnapshot[],
  squadsMeta: SquadMeta[],
  nowMs: number
) {
  for (let i = 0; i < airstrikes.length; i++) {
    const as = airstrikes[i];
    const sq = squadsMeta[as.team] || squadsMeta[0];
    const dx = as.endX - as.startX;
    const dy = as.endY - as.startY;
    const len = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);
    const pulse = 0.55 + Math.sin(nowMs * 0.018) * 0.35;

    ctx.save();
    ctx.translate(as.startX, as.startY);
    ctx.rotate(ang);

    // Corredor de peligro aéreo (HE, Humo o Napalm)
    const isSmoke = as.kind === 'smoke';
    const isNapalm = as.kind === 'napalm';
    const laneRgb = isSmoke ? '203, 213, 225' : isNapalm ? '249, 115, 22' : '244, 63, 94';
    const strokeHex = isSmoke ? '#E2E8F0' : isNapalm ? '#FB923C' : '#FB7185';
    ctx.fillStyle =
      as.phase === 'striking'
        ? `rgba(${laneRgb}, 0.28)`
        : `rgba(${laneRgb}, ${(0.1 + pulse * 0.12).toFixed(2)})`;
    ctx.beginPath();
    ctx.roundRect(-as.radius * 0.4, -as.radius * 0.68, len + as.radius * 0.8, as.radius * 1.36, as.radius * 0.68);
    ctx.fill();

    ctx.strokeStyle =
      as.phase === 'striking' ? strokeHex : `rgba(${laneRgb}, ${(0.55 + pulse * 0.4).toFixed(2)})`;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([12, 8]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Puntos de impacto esperados
    for (const frac of [0.14, 0.38, 0.62, 0.86]) {
      const bx = len * frac;
      ctx.strokeStyle = 'rgba(254, 202, 202, 0.6)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, 0, 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cazabombardero sobrevolando el corredor durante el ataque
    if (as.phase === 'striking') {
      const jetX = len * (as.progress * 1.25 - 0.12);
      // Sombra en el suelo
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.moveTo(jetX + 26, 18);
      ctx.lineTo(jetX - 18, -14);
      ctx.lineTo(jetX - 10, 18);
      ctx.lineTo(jetX - 18, 50);
      ctx.closePath();
      ctx.fill();

      // Estelas
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(jetX - 18, -16);
      ctx.lineTo(jetX - 95, -16);
      ctx.moveTo(jetX - 18, 16);
      ctx.lineTo(jetX - 95, 16);
      ctx.stroke();

      // Silueta del caza táctico
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = sq.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(jetX + 26, 0);
      ctx.lineTo(jetX - 16, -24);
      ctx.lineTo(jetX - 10, 0);
      ctx.lineTo(jetX - 16, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawDrones2D(
  ctx: CanvasRenderingContext2D,
  drones: DroneSnapshot[],
  squadsMeta: SquadMeta[],
  nowMs: number
) {
  const rotorSpin = nowMs * 0.032;
  for (let i = 0; i < drones.length; i++) {
    const dr = drones[i];
    const sq = squadsMeta[dr.team] || squadsMeta[0];
    const isHunter = dr.kind === 'hunter';
    const isKamikaze = dr.kind === 'kamikaze';
    const isSwarm = dr.kind === 'swarm';

    ctx.save();
    ctx.translate(dr.x, dr.y);

    // Sombra elevada proyectada
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(8, 13, 12, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Elevación visual
    ctx.translate(0, -10);

    // Chispas PEM si aturdido
    if (dr.stunned) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, 18, rotorSpin * 0.3, rotorSpin * 0.3 + Math.PI * 1.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.save();
    ctx.rotate(dr.angle);

    // 4 brazos y rotores giratorios
    const arms: [number, number][] = [
      [8, -8],
      [8, 8],
      [-8, -8],
      [-8, 8],
    ];
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2.2;
    for (const [ax, ay] of arms) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ax, ay);
      ctx.stroke();

      ctx.strokeStyle = isKamikaze
        ? 'rgba(239, 68, 68, 0.9)'
        : isHunter
        ? 'rgba(251, 113, 133, 0.72)'
        : isSwarm
        ? 'rgba(56, 189, 248, 0.8)'
        : 'rgba(103, 232, 249, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(ax, ay, isSwarm ? 3.8 : 5.2, rotorSpin, rotorSpin + Math.PI * 1.35);
      ctx.stroke();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 2.2;
    }

    // Chasis central
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = isKamikaze ? '#EF4444' : sq.color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (isHunter || isKamikaze) {
      ctx.moveTo(isKamikaze ? 12 : 10, 0);
      ctx.lineTo(-7, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 7);
    } else if (isSwarm) {
      ctx.arc(0, 0, 4.8, 0, Math.PI * 2);
    } else {
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Núcleo óptico y fogonazo
    ctx.fillStyle = isKamikaze ? '#EF4444' : isHunter ? '#F43F5E' : isSwarm ? '#38BDF8' : '#22D3EE';
    ctx.beginPath();
    ctx.arc(2.5, 0, isKamikaze ? 3.2 : 2.5, 0, Math.PI * 2);
    ctx.fill();

    if (dr.firing) {
      ctx.fillStyle = '#A5F3FC';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(18, -3);
      ctx.lineTo(18, 3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Barra de vida compacta sobre el dron
    const hpPct = Math.max(0, Math.min(1, dr.hp / Math.max(1, dr.maxHp)));
    ctx.fillStyle = 'rgba(6, 8, 13, 0.85)';
    ctx.fillRect(-12, -19, 24, 3.2);
    ctx.fillStyle = isHunter ? '#FB7185' : sq.color;
    ctx.fillRect(-11.5, -18.5, 23 * hpPct, 2.2);

    ctx.restore();
  }
}

function drawDeployables2D(
  ctx: CanvasRenderingContext2D,
  deployables: DeployableSnapshot[],
  squadsMeta: SquadMeta[],
  nowMs: number
) {
  for (let i = 0; i < deployables.length; i++) {
    const dp = deployables[i];
    const sq = squadsMeta[dp.team] || squadsMeta[0];
    ctx.save();
    ctx.translate(dp.x, dp.y);

    if (dp.kind === 'sentry_turret') {
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = sq.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.rotate(dp.angle);
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, -2.5, 16, 5);
      if (dp.active) {
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(24, -3.5);
        ctx.lineTo(24, 3.5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (dp.kind === 'supply_drop') {
      ctx.fillStyle = '#3F5327';
      ctx.strokeStyle = sq.color;
      ctx.lineWidth = 1.8;
      ctx.fillRect(-11, -8, 22, 16);
      ctx.strokeRect(-11, -8, 22, 16);
      ctx.fillStyle = '#34D399';
      ctx.fillRect(-4, -1.5, 8, 3);
      ctx.fillRect(-1.5, -4, 3, 8);
    } else if (dp.kind === 'trophy_system') {
      const pulseR = 18 + ((nowMs * 0.09) % 145);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#67E8F9';
      ctx.beginPath();
      ctx.arc(0, 0, 4, nowMs * 0.01, nowMs * 0.01 + Math.PI * 1.2);
      ctx.stroke();
    } else if (dp.kind === 'claymore_mine') {
      ctx.save();
      ctx.rotate(dp.angle);
      // Cono láser frontal
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(75, -34);
      ctx.lineTo(75, 34);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(75, -34);
      ctx.moveTo(0, 0);
      ctx.lineTo(75, 34);
      ctx.stroke();
      ctx.fillStyle = '#365314';
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4, -9, 8, 18);
      ctx.strokeRect(-4, -9, 8, 18);
      ctx.restore();
    } else if (dp.kind === 'field_medic') {
      const pulseR = 20 + ((nowMs * 0.06) % 85);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.34)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#064E3B';
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#A7F3D0';
      ctx.fillRect(-5, -1.8, 10, 3.6);
      ctx.fillRect(-1.8, -5, 3.6, 10);
    } else {
      const pulseR = 24 + ((nowMs * 0.08) % 145);
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#1E1B4B';
      ctx.strokeStyle = '#E879F9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const hpPct = Math.max(0, Math.min(1, dp.hp / Math.max(1, dp.maxHp)));
    ctx.fillStyle = 'rgba(6, 8, 13, 0.85)';
    ctx.fillRect(-12, -18, 24, 3);
    ctx.fillStyle = sq.color;
    ctx.fillRect(-11.5, -17.5, 23 * hpPct, 2);
    ctx.restore();
  }
}

function drawDetailedSoldier(
  ctx: CanvasRenderingContext2D,
  s: SoldierSnapshot,
  squad: SquadMeta,
  isFocused: boolean,
  weather: WeatherMode,
  anim: SoldierAnimState | undefined
) {
  const walkPhase = anim?.walkPhase ?? 0;
  const recoil = anim?.recoil ?? (s.firing ? 2.8 : 0);
  const cosA = Math.cos(s.angle);
  const sinA = Math.sin(s.angle);
  const svx = s.vx ?? 0;
  const svy = s.vy ?? 0;
  const fwdVel = svx * cosA + svy * sinA;
  const latVel = -svx * sinA + svy * cosA;
  const fwdDir = fwdVel >= -8 ? 1 : -1;
  const stride =
    s.alive && !s.jumping ? Math.sin(walkPhase * fwdDir) * (s.crouching ? 2.6 : 4.5) : 0;
  const latShift =
    s.alive && !s.jumping ? Math.max(-2.2, Math.min(2.2, latVel * 0.015)) * Math.cos(walkPhase) : 0;
  const zHeight = s.alive ? Math.max(0, s.z || 0) : 0;
  const jumpScale = 1 + zHeight * 0.012;
  const crouchScale = s.alive && s.crouching && zHeight < 2 ? 0.86 : 1;

  ctx.save();
  ctx.translate(s.x, s.y);

  // Sombra proyectada en el suelo (se desplaza y reduce al saltar)
  ctx.save();
  ctx.rotate(s.angle);
  const shadowScale = Math.max(0.62, 1 - zHeight * 0.014);
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.54 * shadowScale).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(
    -1.5 + zHeight * 0.35,
    2.5 + zHeight * 0.45,
    16 * shadowScale * crouchScale,
    13.5 * shadowScale * crouchScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  // Anillo de enfoque
  if (isFocused && s.alive) {
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.92)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Aura de curación activa
  if (s.alive && s.healing) {
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 23, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Anillo de recarga táctica (ámbar giratorio)
  if (s.alive && s.reloading) {
    const phaseRot = (performance.now() * 0.008) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 21, phaseRot, phaseRot + Math.PI * 1.3);
    ctx.stroke();
  }

  // Chispas PEM o destello Flash si está aturdido
  if (s.alive && (s.stunned || s.flashed)) {
    const sparkAng = (performance.now() * 0.015) % (Math.PI * 2);
    ctx.strokeStyle = s.flashed ? 'rgba(255, 255, 255, 0.96)' : 'rgba(34, 211, 238, 0.95)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, 22, sparkAng, sparkAng + Math.PI * 1.65);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Anillo de emergencia para operador abatido (caído) o sangrado activo
  if (s.alive && s.downed) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.95)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.alive && (s.bleedRate ?? 0) > 0) {
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Indicador frontal de arma apoyada en cobertura
  if (s.alive && s.braced && !s.downed) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 20, s.angle - 0.55, s.angle + 0.55);
    ctx.stroke();
  }

  ctx.translate(0, -zHeight * 0.42);
  ctx.scale(jumpScale * crouchScale, jumpScale * crouchScale);
  ctx.rotate(s.angle);

  if (!s.alive) {
    ctx.globalAlpha = 0.34;
  } else if (s.downed) {
    ctx.globalAlpha = 0.78;
  }

  // Cono de linterna táctica (interiores CQB y Tormenta Nocturna)
  if (s.alive && !s.downed && (s.lightOn || weather === 'wet')) {
    const beam = ctx.createLinearGradient(12, 0, weather === 'wet' ? 185 : 145, 0);
    beam.addColorStop(0, weather === 'wet' ? 'rgba(224, 242, 254, 0.25)' : 'rgba(224, 242, 254, 0.16)');
    beam.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(11, -5);
    ctx.lineTo(weather === 'wet' ? 185 : 145, weather === 'wet' ? -52 : -38);
    ctx.lineTo(weather === 'wet' ? 185 : 145, weather === 'wet' ? 52 : 38);
    ctx.lineTo(11, 5);
    ctx.closePath();
    ctx.fill();
  }

  const mainColor = s.alive ? squad.color : '#475569';
  const accentColor = s.alive ? squad.accent : '#94A3B8';

  // Botas y piernas articuladas con ciclo de marcha y desplazamiento lateral
  if (s.alive) {
    ctx.fillStyle = '#090D16';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1;
    // Pierna izquierda
    ctx.beginPath();
    ctx.roundRect(-4 + stride, -8.5 + latShift, 9, 4.4, 2);
    ctx.fill();
    ctx.stroke();
    // Pierna derecha
    ctx.beginPath();
    ctx.roundRect(-4 - stride, 4.1 - latShift, 9, 4.4, 2);
    ctx.fill();
    ctx.stroke();
  }

  // Mochila / capa dorsal por rol
  if (s.role === 'medic') {
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(-16, -8, 7.5, 16, 2.5);
    ctx.fill();
    ctx.fillStyle = '#10B981';
    ctx.fillRect(-13.8, -1.5, 4.6, 3);
    ctx.fillRect(-13, -3.5, 3, 7);
  } else if (s.role === 'sniper') {
    // Capa ghillie / capucha de reconocimiento
    ctx.fillStyle = '#1B2838';
    ctx.beginPath();
    ctx.moveTo(-17.5, -10);
    ctx.lineTo(-4, -10.5);
    ctx.lineTo(-4, 10.5);
    ctx.lineTo(-17.5, 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (s.role === 'cqb') {
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-15.5, -8.2, 6.5, 16.4, 2);
    ctx.fill();
  } else {
    // Asalto: mochila con antena de comunicaciones
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-15, -7.2, 6, 14.4, 2);
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-13, -5.5);
    ctx.lineTo(-19, -8.5);
    ctx.stroke();
  }

  // Torso / chaleco porta-placas balístico (~1.25x escala)
  const shoulderSpan = s.role === 'cqb' ? 13.5 : s.role === 'sniper' ? 10.6 : 12;
  ctx.fillStyle = mainColor;
  ctx.beginPath();
  ctx.roundRect(-8.5, -shoulderSpan, 16, shoulderSpan * 2, 6);
  ctx.fill();

  ctx.strokeStyle = s.inCover && s.alive ? '#38BDF8' : '#090D16';
  ctx.lineWidth = s.inCover && s.alive ? 2 : 1.3;
  ctx.stroke();

  // Detalles del chaleco (placas pectorales / hombreras CQB)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.fillRect(-4, -shoulderSpan * 0.65, 9, shoulderSpan * 1.3);

  if (s.role === 'cqb') {
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 0.8;
    ctx.fillRect(-6, -13.8, 10.5, 4);
    ctx.strokeRect(-6, -13.8, 10.5, 4);
    ctx.fillRect(-6, 9.8, 10.5, 4);
    ctx.strokeRect(-6, 9.8, 10.5, 4);
  }

  // Brazos articulados sosteniendo el arma (retroceso suave, recarga y lanzamiento de granada)
  ctx.save();
  ctx.translate(-recoil, 0);

  const reloadOffset = s.alive && s.reloading ? Math.sin(performance.now() * 0.015) * 4 : 0;
  const throwEl = anim?.throwElapsed ?? 0;
  const throwBlend = anim?.throwBlend ?? (s.throwing ? 1 : 0);
  const throwWindup = s.alive && s.throwing && throwEl < 0.135;
  const throwExtend =
    s.alive && throwBlend > 0.02
      ? (throwEl < 0.135
          ? -4.5 * Math.min(1, throwEl / 0.135)
          : 9.5 * Math.max(0, 1 - (throwEl - 0.135) / 0.28)) * throwBlend
      : 0;

  // Brazo izquierdo de apoyo + brazo derecho en empuñadura (o preparación/lanzamiento de granada)
  ctx.strokeStyle = mainColor;
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(2, -shoulderSpan * 0.72);
  ctx.lineTo(11 - Math.abs(reloadOffset) * 0.8, -1.5 + reloadOffset * 0.4);
  ctx.moveTo(1, shoulderSpan * 0.72);
  ctx.lineTo(7 + throwExtend, 3.8 + throwExtend * 0.35);
  ctx.stroke();

  // Guantes tácticos
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(11 - Math.abs(reloadOffset) * 0.8, -1.2 + reloadOffset * 0.4, 2.3, 0, Math.PI * 2);
  ctx.arc(7 + throwExtend, 3.6 + throwExtend * 0.35, 2.3, 0, Math.PI * 2);
  ctx.fill();

  // Granada visible en mano únicamente durante la preparación previa a soltarla (0..0.135s)
  if (throwWindup) {
    ctx.fillStyle = '#4D7C0F';
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(7 + throwExtend + 2.2, 3.6 + throwExtend * 0.35, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Arma detallada realista específica por categoría (10 clases)
  ctx.save();
  ctx.translate(0, 2.4);
  const wSpec = s.weaponId ? WEAPON_CATALOG[s.weaponId] : undefined;
  const wClass: WeaponClass =
    wSpec?.weaponClass ??
    (s.role === 'sniper' ? 'sniper' : s.role === 'cqb' ? 'smg' : s.role === 'medic' ? 'carbine' : 'rifle');
  let muzX = 24;
  if (wClass === 'sniper' || wClass === 'dmr') {
    const len = wClass === 'sniper' ? 30 : 26;
    ctx.fillStyle = '#0F141B';
    ctx.fillRect(-1, -1.9, len, 3.6);
    ctx.fillStyle = '#2B333E';
    ctx.fillRect(4, -2.7, 10, 5.4);
    ctx.fillStyle = '#64707D';
    ctx.fillRect(len - 4, -1.5, 4.5, 3);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(7, -3.4, 6, 1.5);
    muzX = len + 1;
  } else if (wClass === 'lmg') {
    ctx.fillStyle = '#0F141B';
    ctx.fillRect(0, -2.4, 27, 4.8);
    ctx.fillStyle = '#6E5F47';
    ctx.fillRect(6, 1.8, 7.5, 4.6); // caja de munición lateral/inferior
    ctx.fillStyle = '#4B5563';
    ctx.fillRect(21, -1.7, 6, 3.4);
    muzX = 28;
  } else if (wClass === 'launcher') {
    ctx.fillStyle = '#11161E';
    ctx.fillRect(1, -2.4, 21, 4.8);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(8, 0, 4.5, 0, Math.PI * 2); // tambor giratorio 40mm
    ctx.fill();
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(17, -1.9, 4.5, 3.8);
    muzX = 22.5;
  } else if (wClass === 'shotgun') {
    ctx.fillStyle = '#0F141B';
    ctx.fillRect(1, -2.2, 23, 4.4);
    ctx.fillStyle = '#374151';
    ctx.fillRect(11, -2.5, 7, 5.0);
    muzX = 24.5;
  } else if (wClass === 'pistol') {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(4, -1.4, 12, 2.8);
    ctx.fillStyle = '#475569';
    ctx.fillRect(12, -1.1, 4.5, 2.2);
    muzX = 17;
  } else if (wClass === 'smg') {
    ctx.fillStyle = '#0F141B';
    ctx.fillRect(1, -2.1, 18, 4.2);
    ctx.fillStyle = '#1E2530';
    ctx.fillRect(12, -1.5, 5.5, 3.0);
    ctx.fillStyle = '#2E3642';
    ctx.fillRect(7, 1.4, 4.5, 2.6);
    muzX = 19.5;
  } else {
    const rLen = wClass === 'battle_rifle' ? 25 : wClass === 'carbine' ? 21 : 23;
    ctx.fillStyle = '#11161E';
    ctx.fillRect(1, -1.9, rLen, 3.8);
    ctx.fillStyle = wClass === 'battle_rifle' || wClass === 'carbine' ? '#6E5F47' : '#2C3440';
    ctx.fillRect(5, -2.4, 7, 4.8);
    ctx.fillStyle = '#4B5563';
    ctx.fillRect(rLen - 5, -1.3, 4.5, 2.6);
    muzX = rLen + 1;
  }

  // Fogonazo de pólvora al disparar
  if (s.alive && s.firing) {
    ctx.fillStyle = wClass === 'launcher' ? 'rgba(255, 160, 48, 0.95)' : 'rgba(255, 196, 86, 0.92)';
    ctx.beginPath();
    ctx.moveTo(muzX, 0);
    ctx.lineTo(muzX + (wClass === 'launcher' || wClass === 'sniper' ? 14 : 11), -4.5);
    ctx.lineTo(muzX + 8.5, 0);
    ctx.lineTo(muzX + (wClass === 'launcher' || wClass === 'sniper' ? 14 : 11), 4.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();

  // Aura dorada de blindaje pesado Juggernaut
  if (s.alive && s.juggernaut) {
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Escudo balístico frontal del operador CQB
  if (s.alive && s.hasShield && (s.shieldHp ?? 0) > 0 && !s.downed) {
    ctx.save();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 6.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(4, 0, 15, -0.78, 0.78);
    ctx.stroke();

    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(4, 0, 15, -0.35, 0.35);
    ctx.stroke();
    ctx.restore();
  }

  // Arco de golpe cuerpo a cuerpo
  if (s.alive && s.meleeing) {
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(5, 0, 23, -1.0, 1.0);
    ctx.stroke();
  }

  // Casco táctico y visor
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(1, 0, 7.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = mainColor;
  ctx.beginPath();
  ctx.arc(0.5, 0, 6.2, 0, Math.PI * 2);
  ctx.fill();

  // Franja dorsal de identificación en casco
  ctx.fillStyle = accentColor;
  ctx.fillRect(-3.5, -1.1, 4.5, 2.2);

  // Visor táctico frontal
  ctx.fillStyle = s.alive ? (s.role === 'sniper' ? '#38BDF8' : '#E2E8F0') : '#64748B';
  ctx.beginPath();
  ctx.arc(4.2, 0, 2.9, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.fill();

  ctx.restore();

  // Barra de vida y etiqueta fuera de rotación
  ctx.save();
  if (s.alive) {
    const barW = 30;
    const barH = 4.2;
    const bx = s.x - barW * 0.5;
    const by = s.y - 26 - zHeight * 0.42;
    const hpPct = Math.max(0, Math.min(1, s.hp / Math.max(1, s.maxHp)));

    ctx.fillStyle = 'rgba(6, 8, 13, 0.9)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    ctx.fillStyle = hpPct > 0.5 ? squad.color : hpPct > 0.25 ? '#FBBF24' : '#F43F5E';
    ctx.fillRect(bx, by, barW * hpPct, barH);

    // Barra compacta de cargador / recarga debajo de HP
    const ammoPct = s.maxAmmo > 0 ? Math.max(0, Math.min(1, s.ammo / s.maxAmmo)) : 1;
    ctx.fillStyle = 'rgba(6, 8, 13, 0.85)';
    ctx.fillRect(bx - 1, by + barH + 1, barW + 2, 2.2);
    ctx.fillStyle = s.reloading ? '#FBBF24' : '#38BDF8';
    ctx.fillRect(bx, by + barH + 1.2, barW * (s.reloading ? 1 : ammoPct), 1.8);

    const roleCode = ROLE_LABELS[s.role].short;
    const stanceSuffix = s.stunned
      ? '·PEM'
      : s.reloading
      ? '·REC'
      : s.crouching
      ? '·AG'
      : s.aiming
      ? '·MIRA'
      : '';
    const tag = `${squad.code}${(s.id % 5) + 1}·${roleCode}${stanceSuffix}${s.streak >= 2 ? `·R${s.streak}` : ''}`;
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = isFocused ? '#67E8F9' : s.streak >= 2 ? '#FDE047' : '#F1F5F9';
    ctx.fillText(tag, s.x, by - 2);
  } else {
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(248, 113, 113, 0.78)';
    ctx.fillText('KIA', s.x, s.y - 18);
  }
  ctx.restore();
}

export const ArenaCanvas: React.FC<ArenaCanvasProps> = ({
  arenaMap,
  weather,
  soldiersRef,
  projectilesRef,
  smokeCloudsRef,
  dronesRef,
  deployablesRef,
  doorsRef,
  airstrikesRef,
  fireZonesRef,
  destroyedObstaclesRef,
  arenaEventsRef,
  zoneRadiusRef,
  squadsMeta,
  focusedSoldierId,
  onSelectSoldier,
  showSensors,
  showAiDebug = false,
  showAiOverlay = false,
  objectivesRef,
  aiOverlayRef,
  generation,
  phase,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const interpSoldiersRef = useRef<SoldierSnapshot[]>([]);
  const soldierAnimRef = useRef<Map<number, SoldierAnimState>>(new Map());
  const pulsesRef = useRef<VisualPulse[]>([]);
  const particlesRef = useRef<ArenaParticle[]>([]);
  const decalsRef = useRef<ScorchDecal[]>([]);
  const casingsRef = useRef<ShellCasing[]>([]);
  const lastProcessedSeqRef = useRef<number>(0);
  const lightningAlphaRef = useRef<number>(0);
  const mapCacheRef = useRef<{
    key: string;
    canvas: HTMLCanvasElement;
  } | null>(null);

  const rainSeedsRef = useRef<{ x: number; y: number; len: number; spd: number }[]>(
    Array.from({ length: 85 }, () => ({
      x: Math.random() * 1600,
      y: Math.random() * 1000,
      len: 14 + Math.random() * 16,
      spd: 460 + Math.random() * 260,
    }))
  );

  useEffect(() => {
    interpSoldiersRef.current = [];
    soldierAnimRef.current.clear();
    pulsesRef.current = [];
    particlesRef.current = [];
    decalsRef.current = [];
    casingsRef.current = [];
    lastProcessedSeqRef.current = 0;
  }, [arenaMap.key, arenaMap.seed, generation]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let disposed = false;
    let lastRenderMs = performance.now();
    const grenadePrevVel = new Map<number, { vx: number; vy: number; vz: number }>();
    const activeGrenadeIds = new Set<number>();

    const render = () => {
      rafId = 0;
      if (disposed || document.hidden) return;
      const nowMs = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastRenderMs) / 1000));
      lastRenderMs = nowMs;
      const frameScale = dt * 60;
      const parent = canvas.parentElement;
      if (parent) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = parent.clientWidth;
        const h = parent.clientHeight;
        if (
          w > 0 &&
          h > 0 &&
          (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr))
        ) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
      }

      const cw = canvas.width;
      const ch = canvas.height;
      if (cw < 40 || ch < 40) {
        rafId = requestAnimationFrame(render);
        return;
      }

      const cacheKey = `${arenaMap.key}:${arenaMap.seed}:${weather}:${arenaMap.width}x${arenaMap.height}`;
      if (!mapCacheRef.current || mapCacheRef.current.key !== cacheKey) {
        mapCacheRef.current = {
          key: cacheKey,
          canvas: buildStaticArenaCanvas(arenaMap, weather),
        };
      }

      ctx.save();
      ctx.fillStyle = '#06080D';
      ctx.fillRect(0, 0, cw, ch);

      const pad = 12;
      const scale = Math.min(
        (cw - pad * 2) / arenaMap.width,
        (ch - pad * 2) / arenaMap.height
      );
      const offsetX = (cw - arenaMap.width * scale) * 0.5;
      const offsetY = (ch - arenaMap.height * scale) * 0.5;

      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      // Escenario pre-renderizado (suelo, losas, perímetro) + obstáculos destructibles y puertas dinámicas
      ctx.drawImage(mapCacheRef.current.canvas, 0, 0);
      drawArenaObstacles(ctx, arenaMap.obstacles, destroyedObstaclesRef.current);
      drawArenaDoors2D(ctx, arenaMap.doors, doorsRef?.current ?? []);

      // Puntos de despliegue de los 3 escuadrones en fase LOBBY
      if (phase === 'LOBBY') {
        arenaMap.teamSpawns.forEach((spawns, teamIdx) => {
          const sq = squadsMeta[teamIdx];
          if (!sq || spawns.length === 0) return;
          const avgX = spawns.reduce((a, p) => a + p.x, 0) / spawns.length;
          const avgY = spawns.reduce((a, p) => a + p.y, 0) / spawns.length;
          ctx.save();
          ctx.strokeStyle = `${sq.color}66`;
          ctx.fillStyle = `${sq.color}14`;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.arc(avgX, avgY, 74, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        });
      }

      // Cráteres persistentes de explosiones
      for (let i = 0; i < decalsRef.current.length; i++) {
        const d = decalsRef.current[i];
        ctx.save();
        const grad = ctx.createRadialGradient(d.x, d.y, 4, d.x, d.y, d.radius);
        grad.addColorStop(0, `rgba(2, 6, 23, ${(d.alpha * 0.78).toFixed(2)})`);
        grad.addColorStop(0.55, `rgba(30, 41, 59, ${(d.alpha * 0.35).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Casquillos eyectados en el suelo
      for (let i = casingsRef.current.length - 1; i >= 0; i--) {
        const cs = casingsRef.current[i];
        cs.life += frameScale;
        if (cs.life >= cs.maxLife) {
          casingsRef.current.splice(i, 1);
          continue;
        }
        if (cs.life < 12) {
          cs.x += cs.vx * dt;
          cs.y += cs.vy * dt;
          const drag = Math.pow(0.88, frameScale);
          cs.vx *= drag;
          cs.vy *= drag;
          cs.rot += cs.vrot * frameScale;
        }
        const a = Math.max(0.15, (1 - cs.life / cs.maxLife) * 0.85);
        ctx.save();
        ctx.translate(cs.x, cs.y);
        ctx.rotate(cs.rot);
        ctx.fillStyle = `rgba(251, 191, 36, ${a.toFixed(2)})`;
        ctx.fillRect(-2.2, -0.9, 4.4, 1.8);
        ctx.restore();
      }

      // Anillo de Muerte Súbita
      const cx = arenaMap.width * 0.5;
      const cy = arenaMap.height * 0.5;
      const zr = zoneRadiusRef.current;
      if (zr < 950) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, arenaMap.width, arenaMap.height);
        ctx.arc(cx, cy, Math.max(1, zr), 0, Math.PI * 2, true);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
        ctx.fill();

        ctx.strokeStyle = 'rgba(251, 113, 133, 0.88)';
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 10]);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1, zr), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Leer eventos nuevos SIN mutar arenaEventsRef.current (compatibilidad total con CombatLog)
      const events = arenaEventsRef.current;
      if (events.length > 0) {
        const newestSeq = events[events.length - 1].seq;
        if (newestSeq < lastProcessedSeqRef.current) {
          lastProcessedSeqRef.current = 0;
        }
        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          if (ev.seq <= lastProcessedSeqRef.current) continue;
          lastProcessedSeqRef.current = ev.seq;

          if (
            ev.kind === 'explosion' ||
            ev.kind === 'flash' ||
            ev.kind === 'emp' ||
            ev.kind === 'smoke' ||
            ev.kind === 'heal' ||
            ev.kind === 'revive' ||
            ev.kind === 'bandage' ||
            ev.kind === 'downed' ||
            ev.kind === 'melee' ||
            ev.kind === 'hit' ||
            ev.kind === 'ricochet' ||
            ev.kind === 'penetration' ||
            ev.kind === 'kill' ||
            ev.kind === 'destroy' ||
            ev.kind === 'streak_drone' ||
            ev.kind === 'streak_sentry' ||
            ev.kind === 'streak_supply' ||
            ev.kind === 'streak_jammer' ||
            ev.kind === 'streak_airstrike' ||
            ev.kind === 'streak_smoke_mortar' ||
            ev.kind === 'streak_napalm' ||
            ev.kind === 'streak_trophy' ||
            ev.kind === 'streak_kamikaze' ||
            ev.kind === 'streak_swarm' ||
            ev.kind === 'streak_medic' ||
            ev.kind === 'streak_claymore' ||
            ev.kind === 'streak_juggernaut' ||
            ev.kind === 'streak_reinforce' ||
            ev.kind === 'trophy_intercept' ||
            ev.kind === 'claymore_trip'
          ) {
            pulsesRef.current.push({
              kind: ev.kind,
              x: ev.x,
              y: ev.y,
              team: ev.team,
              maxRadius: ev.radius,
              life: 0,
              maxLife:
                ev.kind === 'explosion' || ev.kind === 'flash' || ev.kind === 'claymore_trip'
                  ? 28
                  : ev.kind === 'emp' || ev.kind === 'smoke'
                  ? 30
                  : ev.kind === 'streak_drone' ||
                    ev.kind === 'streak_sentry' ||
                    ev.kind === 'streak_supply' ||
                    ev.kind === 'streak_jammer' ||
                    ev.kind === 'streak_airstrike' ||
                    ev.kind === 'streak_smoke_mortar' ||
                    ev.kind === 'streak_napalm' ||
                    ev.kind === 'streak_trophy' ||
                    ev.kind === 'streak_kamikaze' ||
                    ev.kind === 'streak_swarm' ||
                    ev.kind === 'streak_medic' ||
                    ev.kind === 'streak_claymore' ||
                    ev.kind === 'streak_juggernaut' ||
                    ev.kind === 'streak_reinforce'
                  ? 34
                  : ev.kind === 'heal' || ev.kind === 'revive' || ev.kind === 'bandage'
                  ? 26
                  : ev.kind === 'kill' || ev.kind === 'downed'
                  ? 24
                  : ev.kind === 'destroy' || ev.kind === 'trophy_intercept'
                  ? 20
                  : 12,
            });
          }

          if (ev.kind === 'explosion' || ev.kind === 'claymore_trip') {
            decalsRef.current.push({
              x: ev.x,
              y: ev.y,
              radius: Math.max(28, ev.radius * 0.58),
              alpha: 0.94,
            });
            if (decalsRef.current.length > 28) {
              decalsRef.current.shift();
            }
            for (let p = 0; p < 32; p++) {
              const ang = (p / 32) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
              const isSmoke = p % 3 === 0;
              const spd = isSmoke ? 32 + Math.random() * 88 : 95 + Math.random() * 240;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: isSmoke ? 32 + Math.random() * 14 : 18 + Math.random() * 12,
                size: isSmoke ? 6 + Math.random() * 6 : 2.5 + Math.random() * 3.8,
                rgb: isSmoke ? '71, 85, 105' : p % 2 === 0 ? '251, 146, 60' : '254, 240, 138',
              });
            }
          } else if (ev.kind === 'flash') {
            for (let p = 0; p < 16; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 95 + Math.random() * 180;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 16 + Math.random() * 8,
                size: 3 + Math.random() * 2.5,
                rgb: '255, 255, 255',
              });
            }
          } else if (ev.kind === 'ricochet') {
            for (let p = 0; p < 7; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 80 + Math.random() * 140;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 11,
                size: 2.1,
                rgb: '253, 224, 71',
              });
            }
          } else if (ev.kind === 'penetration') {
            for (let p = 0; p < 7; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 28 + Math.random() * 68;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 16,
                size: 3.2,
                rgb: '203, 213, 225',
              });
            }
          } else if (ev.kind === 'emp') {
            for (let p = 0; p < 16; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 75 + Math.random() * 165;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 20 + Math.random() * 10,
                size: 2.6 + Math.random() * 2.5,
                rgb: p % 2 === 0 ? '34, 211, 238' : '165, 243, 252',
              });
            }
          } else if (ev.kind === 'smoke') {
            for (let p = 0; p < 14; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 25 + Math.random() * 85;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 28 + Math.random() * 14,
                size: 5 + Math.random() * 5.5,
                rgb: '203, 213, 225',
              });
            }
          } else if (ev.kind === 'hit') {
            for (let p = 0; p < 6; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 35 + Math.random() * 90;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 12,
                size: 2.2,
                rgb: '248, 113, 113',
              });
            }
          } else if (ev.kind === 'kill') {
            for (let p = 0; p < 10; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 40 + Math.random() * 110;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 18,
                size: 2.8,
                rgb: '251, 113, 133',
              });
            }
          } else if (ev.kind === 'destroy' || ev.kind === 'door_breach') {
            for (let p = 0; p < 12; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 50 + Math.random() * 145;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 18 + Math.random() * 10,
                size: 2.5 + Math.random() * 2.5,
                rgb: p % 2 === 0 ? '251, 191, 36' : '148, 163, 184',
              });
            }
          } else if (ev.kind === 'shield_block') {
            for (let p = 0; p < 6; p++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 65 + Math.random() * 115;
              particlesRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0,
                maxLife: 10,
                size: 2.0,
                rgb: '103, 232, 249',
              });
            }
          }
        }
      }

      // Renderizar pulsos visuales
      for (let i = pulsesRef.current.length - 1; i >= 0; i--) {
        const pulse = pulsesRef.current[i];
        pulse.life += frameScale;
        if (pulse.life >= pulse.maxLife) {
          pulsesRef.current.splice(i, 1);
          continue;
        }
        const prog = pulse.life / pulse.maxLife;
        const alpha = 1 - prog;
        ctx.save();
        if (pulse.kind === 'explosion' || pulse.kind === 'claymore_trip') {
          const r = pulse.maxRadius * (0.24 + prog * 0.92);
          const fireGrad = ctx.createRadialGradient(pulse.x, pulse.y, r * 0.08, pulse.x, pulse.y, r);
          fireGrad.addColorStop(0, `rgba(255, 251, 235, ${(alpha * 0.92).toFixed(2)})`);
          fireGrad.addColorStop(0.32, `rgba(251, 191, 36, ${(alpha * 0.72).toFixed(2)})`);
          fireGrad.addColorStop(0.68, `rgba(234, 88, 12, ${(alpha * 0.44).toFixed(2)})`);
          fireGrad.addColorStop(1, 'rgba(153, 27, 27, 0)');
          ctx.fillStyle = fireGrad;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
          ctx.fill();

          if (prog < 0.34) {
            const flashAlpha = (1 - prog / 0.34) * 0.95;
            ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(pulse.x, pulse.y, r * 0.42, 0, Math.PI * 2);
            ctx.fill();
          }

          // Jagged blast corona spikes
          ctx.fillStyle = `rgba(253, 224, 71, ${(alpha * 0.48).toFixed(2)})`;
          ctx.beginPath();
          const spikes = 12;
          for (let sp = 0; sp < spikes * 2; sp++) {
            const a = (sp / (spikes * 2)) * Math.PI * 2 + pulse.x * 0.01;
            const sr = sp % 2 === 0 ? r * 0.84 : r * 0.42;
            const px = pulse.x + Math.cos(a) * sr;
            const py = pulse.y + Math.sin(a) * sr;
            if (sp === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();

          // Concentric outer shockwave ring + secondary inner wave
          ctx.strokeStyle = `rgba(254, 240, 138, ${(alpha * 0.88).toFixed(2)})`;
          ctx.lineWidth = Math.max(1.2, 3.8 * alpha);
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r * 1.08, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = `rgba(251, 146, 60, ${(alpha * 0.65).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r * 0.72, 0, Math.PI * 2);
          ctx.stroke();
        } else if (pulse.kind === 'flash') {
          const r = pulse.maxRadius * (0.18 + prog * 0.9);
          ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.55).toFixed(2)})`;
          ctx.strokeStyle = `rgba(186, 230, 253, ${(alpha * 0.95).toFixed(2)})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pulse.kind === 'emp' || pulse.kind === 'streak_jammer') {
          const r = pulse.maxRadius * (0.2 + prog * 0.85);
          ctx.fillStyle = `rgba(34, 211, 238, ${(alpha * 0.22).toFixed(2)})`;
          ctx.strokeStyle = `rgba(103, 232, 249, ${(alpha * 0.92).toFixed(2)})`;
          ctx.lineWidth = 2.8;
          ctx.setLineDash([8, 5]);
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (pulse.kind === 'smoke') {
          const r = pulse.maxRadius * (0.3 + prog * 0.72);
          ctx.fillStyle = `rgba(203, 213, 225, ${(alpha * 0.35).toFixed(2)})`;
          ctx.strokeStyle = `rgba(226, 232, 240, ${(alpha * 0.65).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pulse.kind === 'heal' || pulse.kind === 'revive' || pulse.kind === 'bandage' || pulse.kind === 'streak_supply') {
          const r = Math.max(16, pulse.maxRadius) * (0.2 + prog * 0.8);
          ctx.strokeStyle = `rgba(52, 211, 153, ${(alpha * 0.72).toFixed(2)})`;
          ctx.fillStyle = `rgba(16, 185, 129, ${(alpha * 0.14).toFixed(2)})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (pulse.kind === 'melee') {
          ctx.strokeStyle = `rgba(248, 250, 252, ${(alpha * 0.82).toFixed(2)})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, 14 + prog * 18, 0, Math.PI * 2);
          ctx.stroke();
        } else if (pulse.kind === 'kill' || pulse.kind === 'downed') {
          ctx.strokeStyle =
            pulse.kind === 'downed'
              ? `rgba(245, 158, 11, ${(alpha * 0.88).toFixed(2)})`
              : `rgba(244, 63, 94, ${(alpha * 0.85).toFixed(2)})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, 12 + prog * 28, 0, Math.PI * 2);
          ctx.stroke();
        } else if (pulse.kind === 'destroy' || pulse.kind === 'ricochet') {
          ctx.strokeStyle = `rgba(251, 191, 36, ${(alpha * 0.84).toFixed(2)})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, 8 + prog * Math.max(18, pulse.maxRadius * 0.75), 0, Math.PI * 2);
          ctx.stroke();
        } else if (
          pulse.kind === 'streak_drone' ||
          pulse.kind === 'streak_sentry' ||
          pulse.kind === 'streak_airstrike' ||
          pulse.kind === 'streak_smoke_mortar' ||
          pulse.kind === 'streak_napalm' ||
          pulse.kind === 'streak_trophy' ||
          pulse.kind === 'streak_kamikaze' ||
          pulse.kind === 'streak_swarm' ||
          pulse.kind === 'streak_medic' ||
          pulse.kind === 'streak_claymore' ||
          pulse.kind === 'streak_juggernaut' ||
          pulse.kind === 'streak_reinforce' ||
          pulse.kind === 'trophy_intercept'
        ) {
          ctx.strokeStyle =
            pulse.kind === 'streak_airstrike' || pulse.kind === 'streak_kamikaze'
              ? `rgba(251, 113, 133, ${(alpha * 0.9).toFixed(2)})`
              : pulse.kind === 'streak_napalm' || pulse.kind === 'streak_juggernaut'
              ? `rgba(251, 146, 60, ${(alpha * 0.92).toFixed(2)})`
              : pulse.kind === 'streak_medic' || pulse.kind === 'streak_reinforce'
              ? `rgba(52, 211, 153, ${(alpha * 0.9).toFixed(2)})`
              : pulse.kind === 'streak_smoke_mortar'
              ? `rgba(226, 232, 240, ${(alpha * 0.85).toFixed(2)})`
              : `rgba(34, 211, 238, ${(alpha * 0.9).toFixed(2)})`;
          ctx.lineWidth = 2.6;
          ctx.setLineDash([7, 4]);
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, 16 + prog * 48, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // Renderizar partículas
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const pt = particlesRef.current[i];
        pt.life += frameScale;
        if (pt.life >= pt.maxLife) {
          particlesRef.current.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        const a = (1 - pt.life / pt.maxLife) * 0.82;
        ctx.fillStyle = `rgba(${pt.rgb}, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (1 - (pt.life / pt.maxLife) * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }

      // Interpolación 30 Hz -> 60 fps + animación de marcha y retroceso
      const targetSoldiers = soldiersRef.current;
      if (interpSoldiersRef.current.length !== targetSoldiers.length) {
        interpSoldiersRef.current = targetSoldiers.map((s) => ({
          ...s,
          rays: [...s.rays] as [number, number, number, number],
        }));
      } else {
        for (let i = 0; i < targetSoldiers.length; i++) {
          const t = targetSoldiers[i];
          const cur = interpSoldiersRef.current[i];
          const dist = Math.hypot(t.x - cur.x, t.y - cur.y);
          if (dist > 110 || phase === 'LOBBY') {
            interpSoldiersRef.current[i] = {
              ...t,
              rays: [...t.rays] as [number, number, number, number],
            };
          } else {
            const posAlpha = 1 - Math.exp(-38 * dt);
            cur.x += (t.x - cur.x) * posAlpha;
            cur.y += (t.y - cur.y) * posAlpha;
            cur.z += ((t.z ?? 0) - (cur.z ?? 0)) * posAlpha;
            let diff = t.angle - cur.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            cur.angle += diff * posAlpha;
            cur.hp = t.hp;
            cur.maxHp = t.maxHp;
            cur.weaponId = t.weaponId;
            cur.ammoType = t.ammoType;
            cur.armor = t.armor;
            cur.maxArmor = t.maxArmor;
            cur.helmet = t.helmet;
            cur.maxHelmet = t.maxHelmet;
            cur.stamina = t.stamina;
            cur.suppression = t.suppression;
            cur.bleedRate = t.bleedRate;
            cur.downed = t.downed;
            cur.downedTimer = t.downedTimer;
            cur.flashed = t.flashed;
            cur.braced = t.braced;
            cur.wounds = t.wounds;
            cur.alive = t.alive;
            cur.firing = t.firing;
            cur.meleeing = t.meleeing;
            cur.healing = t.healing;
            cur.inCover = t.inCover;
            cur.aiming = t.aiming;
            cur.crouching = t.crouching;
            cur.jumping = t.jumping;
            cur.reloading = t.reloading;
            cur.stunned = t.stunned;
            cur.throwing = t.throwing;
            cur.vx = t.vx;
            cur.vy = t.vy;
            cur.ammo = t.ammo;
            cur.maxAmmo = t.maxAmmo;
            cur.grenadesLeft = t.grenadesLeft;
            cur.kills = t.kills;
            cur.streak = t.streak;
            cur.damageDealt = t.damageDealt;
            cur.fitness = t.fitness;
            cur.rays = t.rays;
            cur.aiState = t.aiState;
            cur.aiPath = t.aiPath;
            cur.hasShield = t.hasShield;
            cur.shieldHp = t.shieldHp;
            cur.maxShieldHp = t.maxShieldHp;
            cur.lightOn = t.lightOn;
            cur.juggernaut = t.juggernaut;
            cur.tacticalAction = t.tacticalAction;
            cur.opticKind = t.opticKind;
          }
        }
      }

      const soldiers = interpSoldiersRef.current;
      for (let i = 0; i < soldiers.length; i++) {
        const s = soldiers[i];
        let anim = soldierAnimRef.current.get(s.id);
        if (!anim) {
          anim = {
            prevX: s.x,
            prevY: s.y,
            walkPhase: 0,
            wasFiring: false,
            recoil: 0,
            throwElapsed: 0,
            throwBlend: 0,
          };
          soldierAnimRef.current.set(s.id, anim);
        }
        const moveDist = Math.hypot(s.x - anim.prevX, s.y - anim.prevY);
        if (s.alive && moveDist > 0.25 && moveDist < 40) {
          anim.walkPhase += moveDist * 0.34;
        }
        anim.prevX = s.x;
        anim.prevY = s.y;
        const throwAlpha = 1 - Math.exp(-(s.throwing ? 22 : 10) * dt);
        anim.throwBlend += ((s.alive && s.throwing ? 1 : 0) - anim.throwBlend) * throwAlpha;
        if (s.alive && s.throwing) {
          anim.throwElapsed = Math.min(0.45, anim.throwElapsed + dt);
        } else if (anim.throwBlend > 0.04) {
          anim.throwElapsed = Math.min(0.45, Math.max(anim.throwElapsed, 0.135) + dt);
        } else {
          anim.throwElapsed = 0;
        }

        if (s.alive && s.firing && !anim.wasFiring) {
          anim.recoil = 3.2;
          // Eyectar casquillo lateral + bocanada de humo de boca
          const sideAngle = s.angle + Math.PI * 0.55;
          casingsRef.current.push({
            x: s.x + Math.cos(s.angle) * 8,
            y: s.y + Math.sin(s.angle) * 8,
            vx: Math.cos(sideAngle) * (48 + Math.random() * 28),
            vy: Math.sin(sideAngle) * (48 + Math.random() * 28),
            rot: Math.random() * Math.PI,
            vrot: (Math.random() - 0.5) * 0.45,
            life: 0,
            maxLife: 150,
          });
          if (casingsRef.current.length > 90) {
            casingsRef.current.shift();
          }
          const muzDist = s.role === 'sniper' ? 30 : s.role === 'cqb' ? 20 : 24;
          particlesRef.current.push({
            x: s.x + Math.cos(s.angle) * muzDist,
            y: s.y + Math.sin(s.angle) * muzDist,
            vx: Math.cos(s.angle) * 28,
            vy: Math.sin(s.angle) * 28,
            life: 0,
            maxLife: 14,
            size: 3.5,
            rgb: '203, 213, 225',
          });
        } else {
          anim.recoil *= Math.pow(0.72, frameScale);
        }
        anim.wasFiring = s.firing;
      }

      // Rayos de visión del soldado enfocado (sin asignaciones por frame)
      let raySoldier: SoldierSnapshot | undefined;
      let bestAliveFit = -Infinity;
      for (let i = 0; i < soldiers.length; i++) {
        const cand = soldiers[i];
        if (!cand.alive) continue;
        if (cand.id === focusedSoldierId) {
          raySoldier = cand;
          break;
        }
        if (cand.fitness > bestAliveFit) {
          bestAliveFit = cand.fitness;
          raySoldier = cand;
        }
      }
      if (showSensors && raySoldier && raySoldier.alive) {
        for (let r = 0; r < 4; r++) {
          const distNorm = raySoldier.rays[r];
          const distPx = distNorm * MAX_RAY_RANGE;
          const a = raySoldier.angle + WALL_RAY_ANGLES[r];
          const ex = raySoldier.x + Math.cos(a) * distPx;
          const ey = raySoldier.y + Math.sin(a) * distPx;

          ctx.strokeStyle =
            distNorm < 0.3 ? 'rgba(244, 63, 94, 0.72)' : 'rgba(34, 211, 238, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(raySoldier.x, raySoldier.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          ctx.fillStyle = 'rgba(34, 211, 238, 0.78)';
          ctx.beginPath();
          ctx.arc(ex, ey, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Rutas A* opcionales (botón "Rutas e IA")
      if (showAiDebug) {
        ctx.save();
        for (let i = 0; i < soldiers.length; i++) {
          const s = soldiers[i];
          if (!s.alive || !s.aiPath || s.aiPath.length === 0) continue;
          const sq = squadsMeta[s.team] || squadsMeta[0];
          ctx.strokeStyle = sq.color;
          ctx.globalAlpha = s.id === focusedSoldierId ? 0.92 : 0.62;
          ctx.lineWidth = s.id === focusedSoldierId ? 2.6 : 1.7;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          for (let p = 0; p < s.aiPath.length; p++) {
            ctx.lineTo(s.aiPath[p].x, s.aiPath[p].y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          const lastPt = s.aiPath[s.aiPath.length - 1];
          ctx.fillStyle = sq.color;
          ctx.beginPath();
          ctx.arc(lastPt.x, lastPt.y, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Dibujar los 15 soldados (caídos debajo, vivos encima, sin copiar arreglos cada frame)
      for (let pass = 0; pass < 2; pass++) {
        const drawAlive = pass === 1;
        for (let i = 0; i < soldiers.length; i++) {
          const s = soldiers[i];
          if (s.alive !== drawAlive) continue;
          const sq = squadsMeta[s.team] || squadsMeta[0];
          drawDetailedSoldier(
            ctx,
            s,
            sq,
            s.id === focusedSoldierId,
            weather,
            soldierAnimRef.current.get(s.id)
          );
          if (showAiDebug && s.alive && s.aiState) {
            const label = AI_STATE_LABELS[s.aiState] ?? s.aiState;
            ctx.save();
            ctx.font = '700 9.5px "JetBrains Mono", monospace';
            const tw = Math.max(46, label.length * 6.2 + 12);
            const lx = s.x - tw * 0.5;
            const ly = s.y - 54 - Math.max(0, s.z || 0) * 0.42;
            ctx.fillStyle = 'rgba(10, 14, 20, 0.9)';
            ctx.beginPath();
            ctx.roundRect(lx, ly, tw, 15, 4);
            ctx.fill();
            ctx.strokeStyle = sq.color;
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.fillStyle = '#F8FAFC';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, s.x, ly + 8);
            ctx.restore();
          }
        }
      }

      // Dibujar balas FMJ, proyectiles de precisión y granadas
      const projs = projectilesRef.current;
      activeGrenadeIds.clear();
      for (let i = 0; i < projs.length; i++) {
        const p = projs[i];

        if (p.kind === 'grenade') {
          activeGrenadeIds.add(p.id);
          const gType = p.grenadeType ?? 'frag';
          const gz = Math.max(0, p.z ?? 12);
          const curVz = p.vz ?? 0;
          const prevVel = grenadePrevVel.get(p.id);
          if (prevVel) {
            const floorBounce = prevVel.vz < -18 && curVz > 10;
            const wallBounce = prevVel.vx * p.vx < -400 || prevVel.vy * p.vy < -400;
            if (floorBounce || wallBounce) {
              const spd3d = Math.hypot(p.vx, p.vy, curVz);
              soundManager.playGrenadeBounce(Math.min(1.0, spd3d / 260));
              for (let bp = 0; bp < 4; bp++) {
                const ang = Math.random() * Math.PI * 2;
                particlesRef.current.push({
                  x: p.x,
                  y: p.y,
                  vx: Math.cos(ang) * (24 + Math.random() * 28),
                  vy: Math.sin(ang) * (24 + Math.random() * 28),
                  life: 0,
                  maxLife: 10,
                  size: 2.1,
                  rgb: '203, 213, 225',
                });
              }
            }
          }
          grenadePrevVel.set(p.id, { vx: p.vx, vy: p.vy, vz: curVz });

          const gScale = 1 + gz * 0.008;
          const spd2d = Math.hypot(p.vx, p.vy);
          const gSpin = (performance.now() * (0.005 + Math.min(0.015, spd2d * 0.00004)) + p.id) % (Math.PI * 2);
          ctx.save();
          // Sombra en el suelo directamente debajo del arco parabólico
          const shScale = Math.max(0.45, 1 - gz * 0.007);
          ctx.fillStyle = `rgba(0,0,0,${(0.46 * shScale).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(p.x + 2, p.y + 3, 6 * shScale, 4.5 * shScale, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.translate(p.x, p.y - gz * 0.45);
          ctx.scale(gScale, gScale);
          ctx.rotate(gSpin);

          if (gType === 'emp') {
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(-5.5, -4, 11, 8);
            ctx.fillStyle = '#22D3EE';
            ctx.fillRect(-2.5, -4.3, 5, 8.6);
          } else if (gType === 'smoke') {
            ctx.fillStyle = '#64748B';
            ctx.beginPath();
            ctx.roundRect(-6.5, -3.5, 13, 7, 2);
            ctx.fill();
            ctx.fillStyle = '#F8FAFC';
            ctx.fillRect(-2, -3.6, 4, 7.2);
          } else if (gType === 'flashbang') {
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.roundRect(-6, -3.5, 12, 7, 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(-2, -3.7, 4, 7.4);
          } else {
            ctx.fillStyle = '#3F6212';
            ctx.beginPath();
            ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#EF4444';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = '#94A3B8';
            ctx.fillRect(2, -6.5, 3, 3.2);
          }
          ctx.restore();
          continue;
        }

        const spd = Math.hypot(p.vx, p.vy) || 1;
        const nx = p.vx / spd;
        const ny = p.vy / spd;
        if (p.kind === 'rocket') {
          const ang = Math.atan2(p.vy, p.vx);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(ang);
          const trailGrad = ctx.createLinearGradient(-28, 0, 0, 0);
          trailGrad.addColorStop(0, 'rgba(251, 146, 60, 0)');
          trailGrad.addColorStop(1, 'rgba(253, 224, 71, 0.88)');
          ctx.strokeStyle = trailGrad;
          ctx.lineWidth = 4.2;
          ctx.beginPath();
          ctx.moveTo(-28, 0);
          ctx.lineTo(0, 0);
          ctx.stroke();
          ctx.fillStyle = '#F59E0B';
          ctx.beginPath();
          ctx.roundRect(-4, -2.6, 9, 5.2, 2);
          ctx.fill();
          ctx.restore();
          continue;
        }
        const tailLen = p.kind === 'sniper' ? 34 : p.kind === 'drone' ? 16 : 18;
        const tx = p.x - nx * tailLen;
        const ty = p.y - ny * tailLen;

        const wakeGrad = ctx.createLinearGradient(tx, ty, p.x, p.y);
        wakeGrad.addColorStop(0, 'rgba(203, 213, 225, 0)');
        wakeGrad.addColorStop(
          1,
          p.ricocheted
            ? 'rgba(253, 224, 71, 0.72)'
            : p.ammoType === 'ap'
            ? 'rgba(56, 189, 248, 0.56)'
            : p.ammoType === 'jhp'
            ? 'rgba(251, 113, 133, 0.56)'
            : p.kind === 'sniper'
            ? 'rgba(255, 226, 154, 0.56)'
            : 'rgba(245, 195, 110, 0.42)'
        );
        ctx.strokeStyle = wakeGrad;
        ctx.lineWidth = p.kind === 'sniper' ? 2.1 : 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        // Punta balística (FMJ cobre, AP acero-cian, JHP carmesí)
        ctx.strokeStyle =
          p.ammoType === 'ap' ? '#38BDF8' : p.ammoType === 'jhp' ? '#FB7185' : '#F59E0B';
        ctx.lineWidth = p.kind === 'sniper' ? 2.8 : 2.2;
        ctx.beginPath();
        ctx.moveTo(p.x - nx * (p.kind === 'sniper' ? 6 : 4), p.y - ny * (p.kind === 'sniper' ? 6 : 4));
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.kind === 'sniper' ? 1.7 : 1.3, 0, Math.PI * 2);
        ctx.fill();
      }

      if (fireZonesRef?.current && fireZonesRef.current.length > 0) {
        const fzs = fireZonesRef.current;
        for (let i = 0; i < fzs.length; i++) {
          const fz = fzs[i];
          const flick = 0.85 + Math.sin(nowMs * 0.018 + fz.id * 1.7) * 0.15;
          const fade = Math.min(1, Math.max(0.25, fz.ttl / 2.0));
          const rad = fz.radius * flick;
          const grad = ctx.createRadialGradient(fz.x, fz.y, rad * 0.12, fz.x, fz.y, rad);
          grad.addColorStop(0, `rgba(254, 240, 138, ${(0.55 * fade).toFixed(2)})`);
          grad.addColorStop(0.55, `rgba(249, 115, 22, ${(0.44 * fade).toFixed(2)})`);
          grad.addColorStop(1, 'rgba(185, 28, 28, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(fz.x, fz.y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (deployablesRef?.current && deployablesRef.current.length > 0) {
        drawDeployables2D(ctx, deployablesRef.current, squadsMeta, nowMs);
      }
      drawAirstrikes2D(ctx, airstrikesRef.current, squadsMeta, nowMs);
      drawDrones2D(ctx, dronesRef.current, squadsMeta, nowMs);

      // Cortinas de humo táctico activas
      const smokeClouds = smokeCloudsRef.current;
      for (let i = 0; i < smokeClouds.length; i++) {
        const sm = smokeClouds[i];
        const fade = Math.min(1, Math.max(0.15, sm.ttl / 2.2));
        ctx.save();
        const grad = ctx.createRadialGradient(sm.x, sm.y, sm.radius * 0.12, sm.x, sm.y, sm.radius);
        grad.addColorStop(0, `rgba(203, 213, 225, ${(0.56 * fade).toFixed(2)})`);
        grad.addColorStop(0.58, `rgba(148, 163, 184, ${(0.42 * fade).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(100, 116, 139, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sm.x, sm.y, sm.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(226, 232, 240, ${(0.35 * fade).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(sm.x, sm.y, sm.radius * 0.92, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Lluvia y relámpagos atmosféricos en Tormenta Nocturna
      if (weather === 'wet') {
        ctx.strokeStyle = 'rgba(148, 197, 255, 0.22)';
        ctx.lineWidth = 1.2;
        for (const drop of rainSeedsRef.current) {
          drop.x -= drop.spd * dt * 0.3125;
          drop.y += drop.spd * dt;
          if (drop.y > arenaMap.height) {
            drop.y = -20;
            drop.x = Math.random() * arenaMap.width;
          }
          if (drop.x < 0) drop.x += arenaMap.width;
          ctx.beginPath();
          ctx.moveTo(drop.x, drop.y);
          ctx.lineTo(drop.x - drop.len * 0.3, drop.y + drop.len);
          ctx.stroke();
        }

        if (phase === 'RACING' && lightningAlphaRef.current <= 0.01 && Math.random() < 0.0022 * frameScale) {
          lightningAlphaRef.current = 0.14;
        }
        if (lightningAlphaRef.current > 0.005) {
          ctx.fillStyle = `rgba(186, 230, 253, ${lightningAlphaRef.current.toFixed(3)})`;
          ctx.fillRect(0, 0, arenaMap.width, arenaMap.height);
          lightningAlphaRef.current *= Math.pow(0.84, frameScale);
        }
      }

      for (const gid of grenadePrevVel.keys()) {
        if (!activeGrenadeIds.has(gid)) {
          grenadePrevVel.delete(gid);
        }
      }

      // Superposición de objetivos (Dominación / Demolición)
      const obj = objectivesRef?.current;
      if (obj) {
        if (obj.mode === 'domination') {
          for (const z of obj.zones) {
            const ownerMeta = z.ownerTeam >= 0 ? squadsMeta.find((s) => s.index === z.ownerTeam) : null;
            const zColor = z.contested ? '#F59E0B' : ownerMeta?.color ?? '#94A3B8';
            ctx.save();
            ctx.globalAlpha = 0.16;
            ctx.fillStyle = zColor;
            ctx.beginPath();
            ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = zColor;
            ctx.lineWidth = z.contested ? 3 : 2;
            ctx.setLineDash(z.contested ? [8, 6] : []);
            ctx.beginPath();
            ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            if (z.progress > 0) {
              ctx.lineWidth = 4;
              ctx.beginPath();
              ctx.arc(z.x, z.y, z.radius - 6, -Math.PI / 2, -Math.PI / 2 + (z.progress / 100) * Math.PI * 2);
              ctx.stroke();
            }
            ctx.font = 'bold 20px "Chakra Petch", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(z.contested ? `${z.label}!` : z.label, z.x, z.y);
            ctx.restore();
          }
        } else if (obj.mode === 'demolition' && obj.bomb) {
          const bomb = obj.bomb;
          for (const site of bomb.sites) {
            const isPlantedHere = bomb.phase === 'planted' && bomb.siteLabel === site.label;
            ctx.save();
            ctx.strokeStyle = isPlantedHere ? '#F43F5E' : '#F59E0B';
            ctx.lineWidth = isPlantedHere ? 3 : 2;
            ctx.setLineDash([7, 5]);
            ctx.beginPath();
            ctx.arc(site.x, site.y, site.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 18px "Chakra Petch", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = isPlantedHere ? '#FDA4AF' : '#FDE68A';
            ctx.fillText(isPlantedHere ? `${site.label} · ${bomb.timer.toFixed(1)}s` : `Sitio ${site.label}`, site.x, site.y);
            ctx.restore();
          }
          if (bomb.phase === 'idle' || bomb.phase === 'planted' || bomb.phase === 'carried') {
            ctx.save();
            ctx.fillStyle = bomb.phase === 'planted' ? '#F43F5E' : '#F59E0B';
            ctx.beginPath();
            ctx.arc(bomb.x, bomb.y, bomb.phase === 'planted' ? 11 : 8, 0, Math.PI * 2);
            ctx.fill();
            if (bomb.phase === 'planted' && bomb.defuseProgress > 0) {
              ctx.strokeStyle = '#10B981';
              ctx.lineWidth = 4;
              ctx.beginPath();
              ctx.arc(bomb.x, bomb.y, 18, -Math.PI / 2, -Math.PI / 2 + bomb.defuseProgress * Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      // Vista IA en vivo: mapa de calor de influencia + pizarra táctica de escuadrón
      const aiOverlay = showAiOverlay ? aiOverlayRef?.current : null;
      if (aiOverlay && aiOverlay.cols > 0 && aiOverlay.rows > 0) {
        const cellW = arenaMap.width / aiOverlay.cols;
        const cellH = arenaMap.height / aiOverlay.rows;
        ctx.save();
        for (let r = 0; r < aiOverlay.rows; r++) {
          for (let c = 0; c < aiOverlay.cols; c++) {
            const val = aiOverlay.heat[r * aiOverlay.cols + c] ?? 0;
            if (val < 6) continue;
            const alpha = Math.min(0.42, (val / 100) * 0.42);
            ctx.fillStyle = val > 65 ? `rgba(244, 63, 94, ${alpha.toFixed(2)})` : val > 35 ? `rgba(245, 158, 11, ${alpha.toFixed(2)})` : `rgba(6, 182, 212, ${alpha.toFixed(2)})`;
            ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
          }
        }
        const liveSols = soldiersRef.current;
        for (const bb of aiOverlay.blackboards) {
          const sq = squadsMeta.find((s) => s.index === bb.team);
          const color = sq?.color ?? '#06B6D4';
          const focusTarget = bb.focusTargetId >= 0 ? liveSols.find((s) => s.id === bb.focusTargetId && s.alive) : null;
          if (focusTarget) {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([4, 4]);
            for (const roleId of [bb.suppressorId, bb.flankerId, bb.breacherId]) {
              if (roleId < 0) continue;
              const actor = liveSols.find((s) => s.id === roleId && s.alive);
              if (!actor) continue;
              ctx.beginPath();
              ctx.moveTo(actor.x, actor.y);
              ctx.lineTo(focusTarget.x, focusTarget.y);
              ctx.stroke();
            }
            ctx.setLineDash([]);
          }
        }
        ctx.restore();
      }

      ctx.restore();
      if (!document.hidden && !disposed) {
        rafId = requestAnimationFrame(render);
      }
    };

    const scheduleRender = () => {
      if (disposed || document.hidden || rafId !== 0) return;
      lastRenderMs = performance.now();
      rafId = requestAnimationFrame(render);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        scheduleRender();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    scheduleRender();
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      rafId = 0;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    arenaMap,
    weather,
    soldiersRef,
    projectilesRef,
    smokeCloudsRef,
    dronesRef,
    deployablesRef,
    doorsRef,
    airstrikesRef,
    destroyedObstaclesRef,
    arenaEventsRef,
    zoneRadiusRef,
    squadsMeta,
    focusedSoldierId,
    showSensors,
    showAiDebug,
    phase,
  ]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = canvas.width / rect.width;
    const px = (e.clientX - rect.left) * dpr;
    const py = (e.clientY - rect.top) * dpr;

    const pad = 12;
    const scale = Math.min(
      (canvas.width - pad * 2) / arenaMap.width,
      (canvas.height - pad * 2) / arenaMap.height
    );
    const offsetX = (canvas.width - arenaMap.width * scale) * 0.5;
    const offsetY = (canvas.height - arenaMap.height * scale) * 0.5;
    const wx = (px - offsetX) / scale;
    const wy = (py - offsetY) / scale;

    let closestId = -1;
    let closestDist = 42;
    for (const s of soldiersRef.current) {
      const d = Math.hypot(s.x - wx, s.y - wy);
      if (d < closestDist) {
        closestDist = d;
        closestId = s.id;
      }
    }
    if (closestId >= 0) {
      onSelectSoldier(closestId);
    }
  };

  return (
    <div className="relative flex-1 w-full min-h-[360px] bg-[#06080D] rounded-xl border border-[#243044] overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        aria-label="Arena táctica 2D con 3 escuadrones de 5 soldados autónomos. Haz clic en un soldado para enfocar sus sensores y audio."
        className="absolute inset-0 w-full h-full block cursor-crosshair"
      />
    </div>
  );
};
