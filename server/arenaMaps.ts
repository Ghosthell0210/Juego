import {
  ArenaDoor,
  ArenaMapData,
  ArenaMapKey,
  ArenaObstacle,
  clampTeamCount,
  DEFAULT_TEAM_COUNT,
  ElevationZone,
  MapProp,
  RoofZone,
  Vec2,
} from '../shared/types.ts';

const ARENA_W = 1600;
const ARENA_H = 1000;
export const RAMP_RUN_PX = 34;

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildBalancedSpawns(teamCount = DEFAULT_TEAM_COUNT): Vec2[][] {
  const count = clampTeamCount(teamCount);
  const centerX = ARENA_W * 0.5;
  const centerY = ARENA_H * 0.5;
  const aimToCenter = (cx: number, cy: number) => ({
    cx,
    cy,
    angle: Math.atan2(centerY - cy, centerX - cx),
  });

  let anchors: { cx: number; cy: number; angle: number }[];
  if (count === 2) {
    anchors = [aimToCenter(235, 205), aimToCenter(1365, 815)];
  } else if (count === 3) {
    // Mantiene las posiciones exactas de 3 escuadrones por compatibilidad histórica
    anchors = [
      { cx: 235, cy: 205, angle: 0.52 },
      { cx: 1365, cy: 205, angle: Math.PI - 0.52 },
      { cx: 800, cy: 860, angle: -Math.PI / 2 },
    ];
  } else if (count === 4) {
    anchors = [
      aimToCenter(235, 200),
      aimToCenter(1365, 200),
      aimToCenter(1365, 825),
      aimToCenter(235, 825),
    ];
  } else if (count === 5) {
    anchors = [
      aimToCenter(220, 195),
      aimToCenter(1380, 195),
      aimToCenter(1495, 535),
      aimToCenter(800, 870),
      aimToCenter(105, 535),
    ];
  } else {
    anchors = [
      aimToCenter(220, 190),
      aimToCenter(1380, 190),
      aimToCenter(1505, 500),
      aimToCenter(1380, 825),
      aimToCenter(220, 825),
      aimToCenter(95, 500),
    ];
  }

  const offsets = [
    { fwd: 18, side: -34 },
    { fwd: 18, side: 34 },
    { fwd: -26, side: 0 }, // francotirador retrasado
    { fwd: -12, side: -48 }, // médico
    { fwd: 36, side: 0 }, // vanguardia CQB al frente
  ];

  return anchors.map((a) => {
    const fx = Math.cos(a.angle);
    const fy = Math.sin(a.angle);
    const sx = -fy;
    const sy = fx;
    return offsets.map((o) => ({
      x: Math.max(46, Math.min(ARENA_W - 46, Math.round(a.cx + fx * o.fwd + sx * o.side))),
      y: Math.max(46, Math.min(ARENA_H - 46, Math.round(a.cy + fy * o.fwd + sy * o.side))),
    }));
  });
}

function isSpawnPointClear(
  x: number,
  y: number,
  obstacles: ArenaObstacle[],
  doors: ArenaDoor[],
  placed: Vec2[]
): boolean {
  if (x < 42 || x > ARENA_W - 42 || y < 42 || y > ARENA_H - 42) return false;
  const obMargin = 22;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (
      x >= o.x - obMargin &&
      x <= o.x + o.w + obMargin &&
      y >= o.y - obMargin &&
      y <= o.y + o.h + obMargin
    ) {
      return false;
    }
  }
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    const x2 = d.x + Math.cos(d.baseAngle) * d.length;
    const y2 = d.y + Math.sin(d.baseAngle) * d.length;
    const dx = x2 - d.x;
    const dy = y2 - d.y;
    const lenSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - d.x) * dx + (y - d.y) * dy) / lenSq));
    if (Math.hypot(x - (d.x + dx * t), y - (d.y + dy * t)) < 26) return false;
  }
  for (let i = 0; i < placed.length; i++) {
    if (Math.hypot(x - placed[i].x, y - placed[i].y) < 22) return false;
  }
  return true;
}

function ensureSpawnsClear(
  spawns: Vec2[][],
  obstacles: ArenaObstacle[],
  doors: ArenaDoor[]
): Vec2[][] {
  const placed: Vec2[] = [];
  return spawns.map((team) =>
    team.map((pt) => {
      if (isSpawnPointClear(pt.x, pt.y, obstacles, doors, placed)) {
        placed.push(pt);
        return pt;
      }
      const towardCenterAngle = Math.atan2(ARENA_H * 0.5 - pt.y, ARENA_W * 0.5 - pt.x);
      const radii = [20, 38, 56, 76, 98, 124];
      for (const r of radii) {
        for (let k = 0; k < 16; k++) {
          const ang = towardCenterAngle + (k * Math.PI * 2) / 16;
          const cx = Math.round(pt.x + Math.cos(ang) * r);
          const cy = Math.round(pt.y + Math.sin(ang) * r);
          if (isSpawnPointClear(cx, cy, obstacles, doors, placed)) {
            const fixed = { x: cx, y: cy };
            placed.push(fixed);
            return fixed;
          }
        }
      }
      placed.push(pt);
      return pt;
    })
  );
}

type RawObstacle = Omit<ArenaObstacle, 'id' | 'hp' | 'maxHp' | 'destroyed'>;

function processObstacles(
  raw: RawObstacle[],
  elevationZones: ElevationZone[]
): ArenaObstacle[] {
  return raw.map((o, idx) => {
    const maxHp =
      o.kind === 'pillar'
        ? 800
        : o.kind === 'wall'
          ? 260
          : o.kind === 'crate'
            ? 95
            : o.kind === 'barrel'
              ? 45
              : 135;
    const cx = o.x + o.w * 0.5;
    const cy = o.y + o.h * 0.5;
    const elev = o.elevation ?? getElevationAtZones(elevationZones, cx, cy);
    return {
      id: idx + 1,
      x: o.x,
      y: o.y,
      w: o.w,
      h: o.h,
      kind: o.kind,
      material: o.material,
      elevation: elev,
      hp: maxHp,
      maxHp,
      destroyed: false,
    };
  });
}

function overlapsAnySpawn(
  ob: { x: number; y: number; w: number; h: number },
  spawns: Vec2[][],
  margin = 68
): boolean {
  for (const team of spawns) {
    for (const s of team) {
      const closestX = Math.max(ob.x, Math.min(s.x, ob.x + ob.w));
      const closestY = Math.max(ob.y, Math.min(s.y, ob.y + ob.h));
      if (Math.hypot(s.x - closestX, s.y - closestY) < margin) {
        return true;
      }
    }
  }
  return false;
}

function rectsMinClearance(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): number {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
  const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
  return Math.hypot(dx, dy);
}

function hasClearanceFromAll(
  cand: { x: number; y: number; w: number; h: number },
  existing: { x: number; y: number; w: number; h: number }[],
  minClearance = 56
): boolean {
  for (let i = 0; i < existing.length; i++) {
    if (rectsMinClearance(cand, existing[i]) < minClearance) {
      return false;
    }
  }
  return true;
}

export function getElevationAtZones(
  zones: ElevationZone[] | undefined,
  x: number,
  y: number
): number {
  if (!zones || zones.length === 0) return 0;
  let maxZ = 0;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (x < z.x || x > z.x + z.w || y < z.y || y > z.y + z.h) continue;

    let factor = 1;
    if (z.rampSides.includes('w')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (x - z.x) / RAMP_RUN_PX)));
    }
    if (z.rampSides.includes('e')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (z.x + z.w - x) / RAMP_RUN_PX)));
    }
    if (z.rampSides.includes('n')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (y - z.y) / RAMP_RUN_PX)));
    }
    if (z.rampSides.includes('s')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (z.y + z.h - y) / RAMP_RUN_PX)));
    }

    const h = z.elevation * factor;
    if (h > maxZ) maxZ = h;
  }
  return maxZ;
}

export function getMapElevationAt(map: ArenaMapData, x: number, y: number): number {
  return getElevationAtZones(map.elevationZones, x, y);
}

export function generateArenaMap(
  key: ArenaMapKey,
  seed = 4201,
  teamCount = DEFAULT_TEAM_COUNT
): ArenaMapData {
  const normalizedTeamCount = clampTeamCount(teamCount);
  const rawTeamSpawns = buildBalancedSpawns(normalizedTeamCount);

  let rawObstacles: RawObstacle[] = [];
  let elevationZones: ElevationZone[] = [];
  let props: MapProp[] = [];
  let doors: ArenaDoor[] = [];
  let roofZones: RoofZone[] = [];

  if (key === 'bunker') {
    // BÚNKER CENTRAL: complejo fortificado multi-sala con búnker de mando central, fortín norte, baterías E/O y trincheras escalonadas
    elevationZones = [
      {
        id: 1,
        x: 685,
        y: 410,
        w: 230,
        h: 180,
        elevation: 18,
        rampSides: ['n', 's', 'e', 'w'],
        kind: 'platform',
        label: 'Sala de Mando',
      },
      {
        id: 2,
        x: 135,
        y: 375,
        w: 175,
        h: 255,
        elevation: 28,
        rampSides: ['w', 's'],
        kind: 'bunker_roof',
        label: 'Batería Oeste',
      },
      {
        id: 3,
        x: 1290,
        y: 375,
        w: 175,
        h: 255,
        elevation: 28,
        rampSides: ['e', 's'],
        kind: 'bunker_roof',
        label: 'Batería Este',
      },
      {
        id: 4,
        x: 690,
        y: 130,
        w: 220,
        h: 115,
        elevation: 16,
        rampSides: ['n', 'e', 'w'],
        kind: 'bunker_roof',
        label: 'Fortín Norte',
      },
    ];

    rawObstacles = [
      // Muros del búnker interior con 4 accesos amplios (N, S, E, O)
      { x: 645, y: 375, w: 105, h: 28, kind: 'wall', material: 'concrete' },
      { x: 850, y: 375, w: 105, h: 28, kind: 'wall', material: 'concrete' },
      { x: 645, y: 597, w: 105, h: 28, kind: 'wall', material: 'concrete' },
      { x: 850, y: 597, w: 105, h: 28, kind: 'wall', material: 'concrete' },
      { x: 645, y: 403, w: 28, h: 58, kind: 'wall', material: 'concrete' },
      { x: 645, y: 539, w: 28, h: 58, kind: 'wall', material: 'concrete' },
      { x: 927, y: 403, w: 28, h: 58, kind: 'wall', material: 'concrete' },
      { x: 927, y: 539, w: 28, h: 58, kind: 'wall', material: 'concrete' },
      // Núcleo blindado central y mesas tácticas interiores
      { x: 766, y: 468, w: 68, h: 64, kind: 'pillar', material: 'metal' },
      // Fortín Norte (casamata con tronera frontal y flancos)
      { x: 675, y: 110, w: 85, h: 26, kind: 'wall', material: 'concrete' },
      { x: 840, y: 110, w: 85, h: 26, kind: 'wall', material: 'concrete' },
      { x: 720, y: 222, w: 160, h: 24, kind: 'cover', material: 'sandbag' },
      // Parapetos elevados dentro de baterías laterales (cubren tiro hacia el centro)
      { x: 282, y: 408, w: 26, h: 184, kind: 'cover', material: 'sandbag' },
      { x: 1292, y: 408, w: 26, h: 184, kind: 'cover', material: 'sandbag' },
      { x: 165, y: 458, w: 58, h: 58, kind: 'pillar', material: 'concrete' },
      { x: 1377, y: 458, w: 58, h: 58, kind: 'pillar', material: 'concrete' },
      // Trincheras norte, flancos y reductos secundarios
      { x: 420, y: 242, w: 122, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 1058, y: 242, w: 122, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 405, y: 370, w: 28, h: 112, kind: 'cover', material: 'concrete' },
      { x: 1167, y: 370, w: 28, h: 112, kind: 'cover', material: 'concrete' },
      { x: 505, y: 540, w: 66, h: 66, kind: 'pillar', material: 'concrete' },
      { x: 1029, y: 540, w: 66, h: 66, kind: 'pillar', material: 'concrete' },
      { x: 350, y: 590, w: 28, h: 96, kind: 'wall', material: 'concrete' },
      { x: 1222, y: 590, w: 28, h: 96, kind: 'wall', material: 'concrete' },
      // Línea de defensa sur con pasillos amplios hacia el centro
      { x: 595, y: 705, w: 125, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 880, y: 705, w: 125, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 405, y: 735, w: 115, h: 28, kind: 'cover', material: 'concrete' },
      { x: 1080, y: 735, w: 115, h: 28, kind: 'cover', material: 'concrete' },
      { x: 205, y: 705, w: 92, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 1303, y: 705, w: 92, h: 28, kind: 'cover', material: 'sandbag' },
      // Cajas de munición y barriles explosivos en cuellos de botella
      { x: 560, y: 312, w: 26, h: 26, kind: 'barrel' },
      { x: 1014, y: 312, w: 26, h: 26, kind: 'barrel' },
      { x: 560, y: 652, w: 26, h: 26, kind: 'barrel' },
      { x: 1014, y: 652, w: 26, h: 26, kind: 'barrel' },
      { x: 485, y: 455, w: 26, h: 26, kind: 'barrel' },
      { x: 1089, y: 455, w: 26, h: 26, kind: 'barrel' },
      { x: 525, y: 185, w: 32, h: 32, kind: 'crate' },
      { x: 1043, y: 185, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 298, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 668, w: 32, h: 32, kind: 'crate' },
      { x: 350, y: 495, w: 32, h: 32, kind: 'crate' },
      { x: 1218, y: 495, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 175, y: 395, w: 24, h: 24, z: 28, kind: 'antenna' },
      { id: 2, x: 1400, y: 395, w: 24, h: 24, z: 28, kind: 'antenna' },
      { id: 3, x: 700, y: 420, w: 32, h: 32, z: 18, kind: 'vent' },
      { id: 4, x: 870, y: 550, w: 32, h: 32, z: 18, kind: 'vent' },
      { id: 5, x: 788, y: 148, w: 26, h: 26, z: 16, kind: 'vent' },
      { id: 6, x: 350, y: 140, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 7, x: 1230, y: 140, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 8, x: 350, y: 840, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 9, x: 1230, y: 840, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 10, x: 465, y: 695, w: 36, h: 36, z: 0, kind: 'rubble' },
      { id: 11, x: 1100, y: 695, w: 36, h: 36, z: 0, kind: 'rubble' },
    ];
    doors = [
      { id: 1, x: 750, y: 389, length: 100, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 110, maxHp: 110, elevation: 18 },
      { id: 2, x: 750, y: 611, length: 100, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 110, maxHp: 110, elevation: 18 },
      { id: 3, x: 659, y: 461, length: 78, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 65, maxHp: 65, elevation: 18 },
      { id: 4, x: 941, y: 461, length: 78, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 65, maxHp: 65, elevation: 18 },
      { id: 5, x: 760, y: 123, length: 80, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 95, maxHp: 95, elevation: 16 },
    ];
    roofZones = [
      { id: 1, x: 645, y: 375, w: 310, h: 250, height: 84, material: 'concrete' },
      { id: 2, x: 675, y: 110, w: 250, h: 136, height: 76, material: 'concrete' },
    ];
  } else if (key === 'ruins') {
    // RUINAS CRUZADAS: ciudadela antigua escalonada con templo central, torres gemelas, claustros laterales y maleza
    elevationZones = [
      {
        id: 1,
        x: 340,
        y: 155,
        w: 225,
        h: 138,
        elevation: 30,
        rampSides: ['s', 'e'],
        kind: 'ruin_ledge',
        label: 'Atalaya Norte-Oeste',
      },
      {
        id: 2,
        x: 1035,
        y: 155,
        w: 225,
        h: 138,
        elevation: 30,
        rampSides: ['s', 'w'],
        kind: 'ruin_ledge',
        label: 'Atalaya Norte-Este',
      },
      {
        id: 3,
        x: 680,
        y: 635,
        w: 240,
        h: 125,
        elevation: 24,
        rampSides: ['n', 'e', 'w'],
        kind: 'ruin_ledge',
        label: 'Terraza del Altar',
      },
      {
        id: 4,
        x: 565,
        y: 385,
        w: 470,
        h: 195,
        elevation: 14,
        rampSides: ['n', 's', 'e', 'w'],
        kind: 'platform',
        label: 'Nave del Templo',
      },
    ];

    rawObstacles = [
      // Parapetos en las atalayas y altar
      { x: 388, y: 262, w: 130, h: 26, kind: 'cover', material: 'stone' },
      { x: 1082, y: 262, w: 130, h: 26, kind: 'cover', material: 'stone' },
      { x: 725, y: 642, w: 150, h: 26, kind: 'cover', material: 'stone' },
      // Templo central con muros fracturados, columnata interior y santuario
      { x: 545, y: 365, w: 30, h: 128, kind: 'wall', material: 'stone' },
      { x: 1025, y: 365, w: 30, h: 128, kind: 'wall', material: 'stone' },
      { x: 615, y: 355, w: 120, h: 28, kind: 'wall', material: 'stone' },
      { x: 865, y: 355, w: 120, h: 28, kind: 'wall', material: 'stone' },
      { x: 615, y: 575, w: 120, h: 28, kind: 'wall', material: 'stone' },
      { x: 865, y: 575, w: 120, h: 28, kind: 'wall', material: 'stone' },
      { x: 742, y: 452, w: 116, h: 36, kind: 'cover', material: 'stone' },
      { x: 635, y: 445, w: 54, h: 54, kind: 'pillar', material: 'stone' },
      { x: 911, y: 445, w: 54, h: 54, kind: 'pillar', material: 'stone' },
      // Claustros exteriores y arcos derruidos
      { x: 745, y: 215, w: 110, h: 28, kind: 'cover', material: 'stone' },
      { x: 760, y: 120, w: 80, h: 52, kind: 'pillar', material: 'stone' },
      { x: 245, y: 420, w: 72, h: 72, kind: 'pillar', material: 'stone' },
      { x: 1283, y: 420, w: 72, h: 72, kind: 'pillar', material: 'stone' },
      { x: 405, y: 575, w: 105, h: 28, kind: 'cover', material: 'stone' },
      { x: 1090, y: 575, w: 105, h: 28, kind: 'cover', material: 'stone' },
      { x: 215, y: 675, w: 118, h: 30, kind: 'wall', material: 'stone' },
      { x: 1267, y: 675, w: 118, h: 30, kind: 'wall', material: 'stone' },
      { x: 155, y: 505, w: 28, h: 108, kind: 'cover', material: 'stone' },
      { x: 1417, y: 505, w: 28, h: 108, kind: 'cover', material: 'stone' },
      { x: 435, y: 718, w: 96, h: 28, kind: 'cover', material: 'stone' },
      { x: 1069, y: 718, w: 96, h: 28, kind: 'cover', material: 'stone' },
      // Barriles de pólvora y cajas entre escombros
      { x: 495, y: 332, w: 26, h: 26, kind: 'barrel' },
      { x: 1079, y: 332, w: 26, h: 26, kind: 'barrel' },
      { x: 787, y: 522, w: 26, h: 26, kind: 'barrel' },
      { x: 350, y: 460, w: 26, h: 26, kind: 'barrel' },
      { x: 1224, y: 460, w: 26, h: 26, kind: 'barrel' },
      { x: 784, y: 312, w: 32, h: 32, kind: 'crate' },
      { x: 392, y: 395, w: 32, h: 32, kind: 'crate' },
      { x: 1176, y: 395, w: 32, h: 32, kind: 'crate' },
      { x: 560, y: 675, w: 32, h: 32, kind: 'crate' },
      { x: 1008, y: 675, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 140, y: 345, w: 48, h: 48, z: 0, kind: 'foliage' },
      { id: 2, x: 1412, y: 345, w: 48, h: 48, z: 0, kind: 'foliage' },
      { id: 3, x: 600, y: 145, w: 44, h: 44, z: 0, kind: 'foliage' },
      { id: 4, x: 956, y: 145, w: 44, h: 44, z: 0, kind: 'foliage' },
      { id: 5, x: 460, y: 765, w: 46, h: 46, z: 0, kind: 'rubble' },
      { id: 6, x: 1094, y: 765, w: 46, h: 46, z: 0, kind: 'rubble' },
      { id: 7, x: 585, y: 495, w: 36, h: 36, z: 14, kind: 'rubble' },
      { id: 8, x: 980, y: 495, w: 36, h: 36, z: 14, kind: 'rubble' },
      { id: 9, x: 265, y: 585, w: 40, h: 40, z: 0, kind: 'foliage' },
      { id: 10, x: 1295, y: 585, w: 40, h: 40, z: 0, kind: 'foliage' },
    ];
    doors = [
      { id: 1, x: 560, y: 493, length: 84, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 60, maxHp: 60, elevation: 14 },
      { id: 2, x: 1040, y: 493, length: 84, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 60, maxHp: 60, elevation: 14 },
      { id: 3, x: 735, y: 369, length: 130, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 68, maxHp: 68, elevation: 14 },
      { id: 4, x: 735, y: 589, length: 130, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 68, maxHp: 68, elevation: 14 },
    ];
    roofZones = [
      { id: 1, x: 545, y: 355, w: 510, h: 248, height: 78, material: 'stone' },
      { id: 2, x: 680, y: 635, w: 240, h: 125, height: 72, material: 'stone' },
    ];
  } else if (key === 'compound') {
    // COMPLEJO URBANO: complejo portuario con 3 almacenes transitables, contenedores, pasarelas altas y muelles
    elevationZones = [
      {
        id: 1,
        x: 135,
        y: 340,
        w: 118,
        h: 300,
        elevation: 34,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Pasarela Logística O',
      },
      {
        id: 2,
        x: 1347,
        y: 340,
        w: 118,
        h: 300,
        elevation: 34,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Pasarela Logística E',
      },
      {
        id: 3,
        x: 680,
        y: 115,
        w: 240,
        h: 110,
        elevation: 22,
        rampSides: ['e', 'w'],
        kind: 'platform',
        label: 'Muelle Norte',
      },
      {
        id: 4,
        x: 635,
        y: 385,
        w: 330,
        h: 230,
        elevation: 12,
        rampSides: ['n', 's', 'e', 'w'],
        kind: 'platform',
        label: 'Nave Central',
      },
    ];

    rawObstacles = [
      // Almacén Central (interior CQB con 4 puertas reales)
      { x: 615, y: 365, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 850, y: 365, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 615, y: 607, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 850, y: 607, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 615, y: 393, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 615, y: 535, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 957, y: 393, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 957, y: 535, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 745, y: 472, w: 110, h: 56, kind: 'cover', material: 'metal' },
      // Pabellón Oeste (con muros N/S/O y puerta al este hacia la plaza central)
      { x: 335, y: 270, w: 170, h: 28, kind: 'wall', material: 'concrete' },
      { x: 335, y: 475, w: 170, h: 28, kind: 'wall', material: 'concrete' },
      { x: 335, y: 298, w: 28, h: 66, kind: 'wall', material: 'concrete' },
      { x: 335, y: 410, w: 28, h: 65, kind: 'wall', material: 'concrete' },
      { x: 477, y: 298, w: 28, h: 54, kind: 'wall', material: 'concrete' },
      { x: 477, y: 422, w: 28, h: 53, kind: 'wall', material: 'concrete' },
      // Pabellón Este (simétrico con puertas)
      { x: 1095, y: 270, w: 170, h: 28, kind: 'wall', material: 'concrete' },
      { x: 1095, y: 475, w: 170, h: 28, kind: 'wall', material: 'concrete' },
      { x: 1237, y: 298, w: 28, h: 66, kind: 'wall', material: 'concrete' },
      { x: 1237, y: 410, w: 28, h: 65, kind: 'wall', material: 'concrete' },
      { x: 1095, y: 298, w: 28, h: 54, kind: 'wall', material: 'concrete' },
      { x: 1095, y: 422, w: 28, h: 53, kind: 'wall', material: 'concrete' },
      // Barandillas en pasarelas elevadas
      { x: 225, y: 420, w: 24, h: 136, kind: 'cover', material: 'metal' },
      { x: 1351, y: 420, w: 24, h: 136, kind: 'cover', material: 'metal' },
      // Contenedores de carga y coberturas de patio sur/muelle
      { x: 420, y: 650, w: 130, h: 30, kind: 'cover', material: 'sandbag' },
      { x: 1050, y: 650, w: 130, h: 30, kind: 'cover', material: 'sandbag' },
      { x: 285, y: 705, w: 72, h: 72, kind: 'pillar', material: 'concrete' },
      { x: 1243, y: 705, w: 72, h: 72, kind: 'pillar', material: 'concrete' },
      { x: 750, y: 220, w: 100, h: 26, kind: 'cover', material: 'metal' },
      { x: 545, y: 155, w: 42, h: 98, kind: 'wall', material: 'metal' },
      { x: 1013, y: 155, w: 42, h: 98, kind: 'wall', material: 'metal' },
      { x: 560, y: 720, w: 96, h: 28, kind: 'cover', material: 'metal' },
      { x: 944, y: 720, w: 96, h: 28, kind: 'cover', material: 'metal' },
      // Barriles de combustible y palés de carga
      { x: 558, y: 312, w: 26, h: 26, kind: 'barrel' },
      { x: 1016, y: 312, w: 26, h: 26, kind: 'barrel' },
      { x: 485, y: 555, w: 26, h: 26, kind: 'barrel' },
      { x: 1089, y: 555, w: 26, h: 26, kind: 'barrel' },
      { x: 670, y: 685, w: 26, h: 26, kind: 'barrel' },
      { x: 904, y: 685, w: 26, h: 26, kind: 'barrel' },
      { x: 784, y: 312, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 675, w: 32, h: 32, kind: 'crate' },
      { x: 405, y: 368, w: 32, h: 32, kind: 'crate' },
      { x: 1163, y: 368, w: 32, h: 32, kind: 'crate' },
      { x: 260, y: 585, w: 32, h: 32, kind: 'crate' },
      { x: 1308, y: 585, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 710, y: 145, w: 32, h: 32, z: 22, kind: 'vent' },
      { id: 2, x: 860, y: 145, w: 32, h: 32, z: 22, kind: 'vent' },
      { id: 3, x: 175, y: 375, w: 22, h: 22, z: 34, kind: 'lamp' },
      { id: 4, x: 1403, y: 375, w: 22, h: 22, z: 34, kind: 'lamp' },
      { id: 5, x: 525, y: 745, w: 38, h: 26, z: 0, kind: 'rubble' },
      { id: 6, x: 1037, y: 745, w: 38, h: 26, z: 0, kind: 'rubble' },
      { id: 7, x: 660, y: 405, w: 26, h: 26, z: 12, kind: 'vent' },
      { id: 8, x: 915, y: 565, w: 26, h: 26, z: 12, kind: 'vent' },
    ];
    doors = [
      { id: 1, x: 750, y: 379, length: 100, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 105, maxHp: 105, elevation: 12 },
      { id: 2, x: 750, y: 621, length: 100, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 105, maxHp: 105, elevation: 12 },
      { id: 3, x: 629, y: 465, length: 70, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 62, maxHp: 62, elevation: 12 },
      { id: 4, x: 971, y: 465, length: 70, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 62, maxHp: 62, elevation: 12 },
      { id: 5, x: 491, y: 352, length: 70, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 60, maxHp: 60, elevation: 0 },
      { id: 6, x: 1109, y: 352, length: 70, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 60, maxHp: 60, elevation: 0 },
    ];
    roofZones = [
      { id: 1, x: 615, y: 365, w: 370, h: 270, height: 88, material: 'metal' },
      { id: 2, x: 335, y: 270, w: 170, h: 233, height: 74, material: 'concrete' },
      { id: 3, x: 1095, y: 270, w: 170, h: 233, height: 74, material: 'concrete' },
    ];
  } else if (key === 'nexus') {
    // NEXO TÁCTICO: complejo cibernético de reactor simétrico con núcleo elevado, esclusas laterales, puentes N/S y servidores
    elevationZones = [
      {
        id: 1,
        x: 670,
        y: 390,
        w: 260,
        h: 220,
        elevation: 28,
        rampSides: ['n', 's', 'e', 'w'],
        kind: 'core_dais',
        label: 'Núcleo del Reactor',
      },
      {
        id: 2,
        x: 265,
        y: 420,
        w: 150,
        h: 160,
        elevation: 24,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Nodo Oeste',
      },
      {
        id: 3,
        x: 1185,
        y: 420,
        w: 150,
        h: 160,
        elevation: 24,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Nodo Este',
      },
      {
        id: 4,
        x: 700,
        y: 135,
        w: 200,
        h: 100,
        elevation: 20,
        rampSides: ['e', 'w'],
        kind: 'catwalk',
        label: 'Puente Norte',
      },
      {
        id: 5,
        x: 700,
        y: 660,
        w: 200,
        h: 92,
        elevation: 18,
        rampSides: ['e', 'w'],
        kind: 'catwalk',
        label: 'Puente Sur',
      },
    ];

    rawObstacles = [
      // Anillo de contención alrededor del núcleo (con 4 puertas blindadas)
      { x: 695, y: 310, w: 210, h: 28, kind: 'wall', material: 'cyber' },
      { x: 695, y: 662, w: 210, h: 28, kind: 'wall', material: 'cyber' },
      { x: 560, y: 385, w: 30, h: 230, kind: 'wall', material: 'cyber' },
      { x: 1010, y: 385, w: 30, h: 230, kind: 'wall', material: 'cyber' },
      // Núcleo del reactor
      { x: 765, y: 455, w: 70, h: 90, kind: 'pillar', material: 'cyber' },
      // Esclusas laterales (salas de servidores Oeste y Este)
      { x: 425, y: 310, w: 80, h: 28, kind: 'wall', material: 'cyber' },
      { x: 1095, y: 310, w: 80, h: 28, kind: 'wall', material: 'cyber' },
      { x: 425, y: 662, w: 80, h: 28, kind: 'wall', material: 'cyber' },
      { x: 1095, y: 662, w: 80, h: 28, kind: 'wall', material: 'cyber' },
      // Racks y deflectores perimetrales
      { x: 385, y: 205, w: 118, h: 28, kind: 'cover', material: 'cyber' },
      { x: 1097, y: 205, w: 118, h: 28, kind: 'cover', material: 'cyber' },
      { x: 390, y: 465, w: 24, h: 70, kind: 'cover', material: 'cyber' },
      { x: 1186, y: 465, w: 24, h: 70, kind: 'cover', material: 'cyber' },
      { x: 465, y: 735, w: 130, h: 28, kind: 'cover', material: 'cyber' },
      { x: 1005, y: 735, w: 130, h: 28, kind: 'cover', material: 'cyber' },
      { x: 175, y: 340, w: 66, h: 66, kind: 'pillar', material: 'metal' },
      { x: 1359, y: 340, w: 66, h: 66, kind: 'pillar', material: 'metal' },
      { x: 175, y: 605, w: 66, h: 66, kind: 'pillar', material: 'metal' },
      { x: 1359, y: 605, w: 66, h: 66, kind: 'pillar', material: 'metal' },
      { x: 745, y: 145, w: 110, h: 26, kind: 'cover', material: 'cyber' },
      { x: 745, y: 722, w: 110, h: 26, kind: 'cover', material: 'cyber' },
      // Celdas de energía (barriles) y nodos de datos (cajas)
      { x: 618, y: 336, w: 26, h: 26, kind: 'barrel' },
      { x: 956, y: 336, w: 26, h: 26, kind: 'barrel' },
      { x: 618, y: 638, w: 26, h: 26, kind: 'barrel' },
      { x: 956, y: 638, w: 26, h: 26, kind: 'barrel' },
      { x: 485, y: 405, w: 26, h: 26, kind: 'barrel' },
      { x: 1089, y: 405, w: 26, h: 26, kind: 'barrel' },
      { x: 468, y: 484, w: 32, h: 32, kind: 'crate' },
      { x: 1100, y: 484, w: 32, h: 32, kind: 'crate' },
      { x: 560, y: 205, w: 32, h: 32, kind: 'crate' },
      { x: 1008, y: 205, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 790, y: 405, w: 20, h: 42, z: 28, kind: 'conduit' },
      { id: 2, x: 790, y: 553, w: 20, h: 42, z: 28, kind: 'conduit' },
      { id: 3, x: 315, y: 488, w: 22, h: 22, z: 24, kind: 'antenna' },
      { id: 4, x: 1263, y: 488, w: 22, h: 22, z: 24, kind: 'antenna' },
      { id: 5, x: 640, y: 185, w: 24, h: 24, z: 0, kind: 'banner' },
      { id: 6, x: 940, y: 185, w: 24, h: 24, z: 0, kind: 'banner' },
      { id: 7, x: 695, y: 490, w: 20, h: 36, z: 28, kind: 'conduit' },
      { id: 8, x: 885, y: 490, w: 20, h: 36, z: 28, kind: 'conduit' },
    ];
    doors = [
      { id: 1, x: 575, y: 324, length: 120, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 120, maxHp: 120, elevation: 0 },
      { id: 2, x: 905, y: 324, length: 120, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 120, maxHp: 120, elevation: 0 },
      { id: 3, x: 575, y: 676, length: 120, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 120, maxHp: 120, elevation: 0 },
      { id: 4, x: 905, y: 676, length: 120, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 120, maxHp: 120, elevation: 0 },
    ];
    roofZones = [
      { id: 1, x: 560, y: 310, w: 480, h: 380, height: 92, material: 'cyber' },
    ];
  } else {
    // ARENA PROCEDURAL: arquitectura modular compleja según semilla (búnker, puente fortificado o ciudadela) + 16 pares validados
    const rng = mulberry32(seed || 7711);
    const themePool: readonly RoofZone['material'][] = ['concrete', 'metal', 'stone', 'cyber'];
    const themeMat: RoofZone['material'] = themePool[Math.abs(seed || 7711) % themePool.length];
    const layoutVariant = Math.abs(seed || 7711) % 3;
    const platY = Math.round(350 + rng() * 140);

    elevationZones = [
      {
        id: 1,
        x: 680,
        y: 395,
        w: 240,
        h: 210,
        elevation: 22,
        rampSides: ['n', 's', 'e', 'w'],
        kind: layoutVariant === 2 ? 'core_dais' : 'platform',
        label: layoutVariant === 0 ? 'Búnker Central' : layoutVariant === 1 ? 'Puente Táctico' : 'Ciudadela',
      },
      {
        id: 2,
        x: 240,
        y: platY,
        w: 155,
        h: 190,
        elevation: 26,
        rampSides: ['e', 'w'],
        kind: 'platform',
      },
      {
        id: 3,
        x: ARENA_W - 240 - 155,
        y: platY,
        w: 155,
        h: 190,
        elevation: 26,
        rampSides: ['e', 'w'],
        kind: 'platform',
      },
    ];

    if (layoutVariant === 0) {
      // Búnker central con 2 puertas reales + núcleo interior
      rawObstacles = [
        { x: 645, y: 370, w: 105, h: 28, kind: 'wall', material: themeMat },
        { x: 850, y: 370, w: 105, h: 28, kind: 'wall', material: themeMat },
        { x: 645, y: 602, w: 105, h: 28, kind: 'wall', material: themeMat },
        { x: 850, y: 602, w: 105, h: 28, kind: 'wall', material: themeMat },
        { x: 766, y: 468, w: 68, h: 64, kind: 'pillar', material: 'metal' },
      ];
      doors = [
        { id: 1, x: 750, y: 384, length: 100, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 105, maxHp: 105, elevation: 22 },
        { id: 2, x: 750, y: 616, length: 100, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 105, maxHp: 105, elevation: 22 },
      ];
      roofZones = [
        { id: 1, x: 645, y: 370, w: 310, h: 260, height: 84, material: themeMat },
      ];
    } else if (layoutVariant === 1) {
      // Puente fortificado con plataformas norte/sur y parapetos
      elevationZones.push(
        { id: 4, x: 700, y: 145, w: 200, h: 105, elevation: 18, rampSides: ['e', 'w'], kind: 'catwalk', label: 'Atalaya N' },
        { id: 5, x: 700, y: 660, w: 200, h: 95, elevation: 18, rampSides: ['e', 'w'], kind: 'catwalk', label: 'Atalaya S' }
      );
      rawObstacles = [
        { x: 760, y: 460, w: 80, h: 80, kind: 'pillar', material: themeMat },
        { x: 735, y: 224, w: 130, h: 24, kind: 'cover', material: themeMat },
        { x: 735, y: 664, w: 130, h: 24, kind: 'cover', material: themeMat },
      ];
    } else {
      // Ciudadela con 4 torres de flanco alrededor de plataforma central
      rawObstacles = [
        { x: 760, y: 460, w: 80, h: 80, kind: 'pillar', material: themeMat },
        { x: 635, y: 360, w: 85, h: 28, kind: 'wall', material: themeMat },
        { x: 880, y: 360, w: 85, h: 28, kind: 'wall', material: themeMat },
        { x: 635, y: 612, w: 85, h: 28, kind: 'wall', material: themeMat },
        { x: 880, y: 612, w: 85, h: 28, kind: 'wall', material: themeMat },
      ];
      doors = [
        { id: 1, x: 720, y: 374, length: 160, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 70, maxHp: 70, elevation: 22 },
      ];
    }

    let attempts = 0;
    let pairsPlaced = 0;
    while (pairsPlaced < 16 && attempts < 140) {
      attempts++;
      const roll = rng();
      const kind: ArenaObstacle['kind'] =
        roll > 0.80
          ? 'barrel'
          : roll > 0.65
            ? 'crate'
            : roll > 0.32
              ? 'cover'
              : rng() > 0.45
                ? 'wall'
                : 'pillar';
      const horiz = rng() > 0.5;
      const w =
        kind === 'barrel'
          ? 26
          : kind === 'crate'
            ? 32
            : kind === 'cover'
              ? horiz
                ? 104
                : 28
              : kind === 'wall'
                ? horiz
                  ? 112
                  : 30
                : 62 + Math.floor(rng() * 18);
      const h =
        kind === 'barrel'
          ? 26
          : kind === 'crate'
            ? 32
            : kind === 'cover'
              ? horiz
                ? 28
                : 104
              : kind === 'wall'
                ? horiz
                  ? 30
                  : 112
                : w;

      const x = Math.round(165 + rng() * 575);
      const y = Math.round(135 + rng() * 685);

      const mat: ArenaObstacle['material'] =
        kind === 'cover' && rng() > 0.55 ? 'sandbag' : themeMat;
      const leftOb: RawObstacle = { x, y, w, h, kind, material: mat };
      const rightOb: RawObstacle = { x: ARENA_W - x - w, y, w, h, kind, material: mat };

      if (overlapsAnySpawn(leftOb, rawTeamSpawns) || overlapsAnySpawn(rightOb, rawTeamSpawns)) {
        continue;
      }
      const blocksRamp = (ob: RawObstacle) =>
        elevationZones.some((z) => {
          const pad = 40;
          if (ob.x + ob.w < z.x - pad || ob.x > z.x + z.w + pad || ob.y + ob.h < z.y - pad || ob.y > z.y + z.h + pad) {
            return false;
          }
          if (z.rampSides.includes('w') && ob.x < z.x + 36 && ob.x + ob.w > z.x - pad) return true;
          if (z.rampSides.includes('e') && ob.x < z.x + z.w + pad && ob.x + ob.w > z.x + z.w - 36) return true;
          if (z.rampSides.includes('n') && ob.y < z.y + 36 && ob.y + ob.h > z.y - pad) return true;
          if (z.rampSides.includes('s') && ob.y < z.y + z.h + pad && ob.y + ob.h > z.y + z.h - 36) return true;
          return false;
        });
      if (blocksRamp(leftOb) || blocksRamp(rightOb)) {
        continue;
      }
      if (!hasClearanceFromAll(leftOb, rawObstacles, 58)) {
        continue;
      }
      const mirrorFarEnough =
        Math.abs(leftOb.x + leftOb.w * 0.5 - (rightOb.x + rightOb.w * 0.5)) > w + 58;
      if (mirrorFarEnough && !hasClearanceFromAll(rightOb, rawObstacles, 58)) {
        continue;
      }

      rawObstacles.push(leftOb);
      if (mirrorFarEnough) {
        rawObstacles.push(rightOb);
      }
      pairsPlaced++;
    }

    props = [
      { id: 1, x: 705, y: 425, w: 24, h: 24, z: 22, kind: 'vent' },
      { id: 2, x: 870, y: 550, w: 24, h: 24, z: 22, kind: 'vent' },
      { id: 3, x: 305, y: platY + 75, w: 20, h: 20, z: 26, kind: 'antenna' },
      { id: 4, x: ARENA_W - 325, y: platY + 75, w: 20, h: 20, z: 26, kind: 'antenna' },
      { id: 5, x: 520, y: 200, w: 22, h: 22, z: 0, kind: 'lamp' },
      { id: 6, x: 1058, y: 200, w: 22, h: 22, z: 0, kind: 'lamp' },
      { id: 7, x: 520, y: 795, w: 22, h: 22, z: 0, kind: 'lamp' },
      { id: 8, x: 1058, y: 795, w: 22, h: 22, z: 0, kind: 'lamp' },
    ];
  }

  const obstacles = processObstacles(rawObstacles, elevationZones);
  const teamSpawns = ensureSpawnsClear(rawTeamSpawns, obstacles, doors);

  return {
    key,
    name:
      key === 'arena_proc'
        ? `Arena Procedural #${seed % 10000}`
        : key === 'bunker'
          ? 'Búnker Central'
          : key === 'ruins'
            ? 'Ruinas Cruzadas'
            : key === 'compound'
              ? 'Complejo Urbano'
              : 'Nexo Táctico',
    seed,
    width: ARENA_W,
    height: ARENA_H,
    obstacles,
    elevationZones,
    props,
    doors,
    roofZones,
    teamSpawns,
    teamCount: normalizedTeamCount,
  };
}
