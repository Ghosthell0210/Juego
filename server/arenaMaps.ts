import {
  ArenaDoor,
  ArenaMapData,
  ArenaMapKey,
  ArenaObstacle,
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

function buildBalancedSpawns(): Vec2[][] {
  // 3 escuadrones equidistantes del centro (800, 500) con 5 soldados por escuadrón
  const anchors: { cx: number; cy: number; angle: number }[] = [
    { cx: 235, cy: 205, angle: 0.52 },
    { cx: 1365, cy: 205, angle: Math.PI - 0.52 },
    { cx: 800, cy: 860, angle: -Math.PI / 2 },
  ];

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
      x: Math.round(a.cx + fx * o.fwd + sx * o.side),
      y: Math.round(a.cy + fy * o.fwd + sy * o.side),
    }));
  });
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

export function generateArenaMap(key: ArenaMapKey, seed = 4201): ArenaMapData {
  const teamSpawns = buildBalancedSpawns();

  let rawObstacles: RawObstacle[] = [];
  let elevationZones: ElevationZone[] = [];
  let props: MapProp[] = [];
  let doors: ArenaDoor[] = [];
  let roofZones: RoofZone[] = [];

  if (key === 'bunker') {
    // BÚNKER CENTRAL: complejo fortificado con cámara interior (4 entradas), plataformas de tiro elevadas E/O y trincheras perimetrales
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
        x: 150,
        y: 375,
        w: 165,
        h: 250,
        elevation: 28,
        rampSides: ['w', 's'],
        kind: 'bunker_roof',
        label: 'Batería Oeste',
      },
      {
        id: 3,
        x: 1285,
        y: 375,
        w: 165,
        h: 250,
        elevation: 28,
        rampSides: ['e', 's'],
        kind: 'bunker_roof',
        label: 'Batería Este',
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
      // Núcleo blindado central
      { x: 766, y: 468, w: 68, h: 64, kind: 'pillar', material: 'metal' },
      // Parapetos elevados dentro de baterías laterales (cubren tiro hacia el centro)
      { x: 282, y: 410, w: 26, h: 175, kind: 'cover', material: 'sandbag' },
      { x: 1292, y: 410, w: 26, h: 175, kind: 'cover', material: 'sandbag' },
      // Trincheras norte, sur y flancos
      { x: 430, y: 245, w: 112, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 1058, y: 245, w: 112, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 405, y: 380, w: 28, h: 105, kind: 'cover', material: 'concrete' },
      { x: 1167, y: 380, w: 28, h: 105, kind: 'cover', material: 'concrete' },
      { x: 765, y: 165, w: 70, h: 68, kind: 'pillar', material: 'concrete' },
      { x: 515, y: 545, w: 66, h: 66, kind: 'pillar', material: 'concrete' },
      { x: 1019, y: 545, w: 66, h: 66, kind: 'pillar', material: 'concrete' },
      { x: 615, y: 710, w: 120, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 865, y: 710, w: 120, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 415, y: 745, w: 105, h: 28, kind: 'cover', material: 'concrete' },
      { x: 1080, y: 745, w: 105, h: 28, kind: 'cover', material: 'concrete' },
      // Cajas y barriles en cuellos de botella
      { x: 565, y: 320, w: 26, h: 26, kind: 'barrel' },
      { x: 1009, y: 320, w: 26, h: 26, kind: 'barrel' },
      { x: 565, y: 655, w: 26, h: 26, kind: 'barrel' },
      { x: 1009, y: 655, w: 26, h: 26, kind: 'barrel' },
      { x: 530, y: 195, w: 32, h: 32, kind: 'crate' },
      { x: 1038, y: 195, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 300, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 666, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 175, y: 395, w: 24, h: 24, z: 28, kind: 'antenna' },
      { id: 2, x: 1400, y: 395, w: 24, h: 24, z: 28, kind: 'antenna' },
      { id: 3, x: 700, y: 420, w: 32, h: 32, z: 18, kind: 'vent' },
      { id: 4, x: 870, y: 550, w: 32, h: 32, z: 18, kind: 'vent' },
      { id: 5, x: 350, y: 140, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 6, x: 1230, y: 140, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 7, x: 350, y: 840, w: 20, h: 20, z: 0, kind: 'lamp' },
      { id: 8, x: 1230, y: 840, w: 20, h: 20, z: 0, kind: 'lamp' },
    ];
    doors = [
      { id: 1, x: 750, y: 389, length: 100, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 110, maxHp: 110, elevation: 18 },
      { id: 2, x: 750, y: 611, length: 100, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 110, maxHp: 110, elevation: 18 },
      { id: 3, x: 659, y: 461, length: 78, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 65, maxHp: 65, elevation: 18 },
      { id: 4, x: 941, y: 461, length: 78, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 65, maxHp: 65, elevation: 18 },
    ];
    roofZones = [
      { id: 1, x: 645, y: 375, w: 310, h: 250, height: 84, material: 'concrete' },
    ];
  } else if (key === 'ruins') {
    // RUINAS CRUZADAS: ciudadela antigua fracturada, arcos rotos, cornisas altas y vegetación táctica
    elevationZones = [
      {
        id: 1,
        x: 340,
        y: 165,
        w: 220,
        h: 135,
        elevation: 30,
        rampSides: ['s', 'e'],
        kind: 'ruin_ledge',
        label: 'Atalaya Norte-Oeste',
      },
      {
        id: 2,
        x: 1040,
        y: 165,
        w: 220,
        h: 135,
        elevation: 30,
        rampSides: ['s', 'w'],
        kind: 'ruin_ledge',
        label: 'Atalaya Norte-Este',
      },
      {
        id: 3,
        x: 680,
        y: 660,
        w: 240,
        h: 130,
        elevation: 24,
        rampSides: ['n', 'e', 'w'],
        kind: 'ruin_ledge',
        label: 'Terraza del Altar',
      },
    ];

    rawObstacles = [
      // Parapetos en las cornisas elevadas
      { x: 390, y: 266, w: 125, h: 26, kind: 'cover', material: 'stone' },
      { x: 1085, y: 266, w: 125, h: 26, kind: 'cover', material: 'stone' },
      { x: 725, y: 664, w: 150, h: 26, kind: 'cover', material: 'stone' },
      // Columnata central y muros de templo rotos
      { x: 745, y: 220, w: 110, h: 28, kind: 'cover', material: 'stone' },
      { x: 545, y: 375, w: 30, h: 130, kind: 'wall', material: 'stone' },
      { x: 1025, y: 375, w: 30, h: 130, kind: 'wall', material: 'stone' },
      { x: 735, y: 455, w: 130, h: 34, kind: 'cover', material: 'stone' },
      { x: 260, y: 430, w: 72, h: 72, kind: 'pillar', material: 'stone' },
      { x: 1268, y: 430, w: 72, h: 72, kind: 'pillar', material: 'stone' },
      { x: 425, y: 590, w: 110, h: 28, kind: 'cover', material: 'stone' },
      { x: 1065, y: 590, w: 110, h: 28, kind: 'cover', material: 'stone' },
      { x: 220, y: 690, w: 115, h: 30, kind: 'wall', material: 'stone' },
      { x: 1265, y: 690, w: 115, h: 30, kind: 'wall', material: 'stone' },
      { x: 165, y: 510, w: 28, h: 105, kind: 'cover', material: 'stone' },
      { x: 1407, y: 510, w: 28, h: 105, kind: 'cover', material: 'stone' },
      { x: 760, y: 125, w: 80, h: 52, kind: 'pillar', material: 'stone' },
      // Barriles y cajas olvidadas entre escombros
      { x: 510, y: 335, w: 26, h: 26, kind: 'barrel' },
      { x: 1064, y: 335, w: 26, h: 26, kind: 'barrel' },
      { x: 787, y: 530, w: 26, h: 26, kind: 'barrel' },
      { x: 770, y: 355, w: 32, h: 32, kind: 'crate' },
      { x: 400, y: 405, w: 32, h: 32, kind: 'crate' },
      { x: 1168, y: 405, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 145, y: 350, w: 48, h: 48, z: 0, kind: 'foliage' },
      { id: 2, x: 1410, y: 350, w: 48, h: 48, z: 0, kind: 'foliage' },
      { id: 3, x: 600, y: 150, w: 44, h: 44, z: 0, kind: 'foliage' },
      { id: 4, x: 960, y: 150, w: 44, h: 44, z: 0, kind: 'foliage' },
      { id: 5, x: 460, y: 740, w: 46, h: 46, z: 0, kind: 'rubble' },
      { id: 6, x: 1100, y: 740, w: 46, h: 46, z: 0, kind: 'rubble' },
      { id: 7, x: 645, y: 445, w: 36, h: 36, z: 0, kind: 'rubble' },
      { id: 8, x: 920, y: 445, w: 36, h: 36, z: 0, kind: 'rubble' },
    ];
    doors = [
      { id: 1, x: 560, y: 505, length: 85, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 60, maxHp: 60, elevation: 0 },
      { id: 2, x: 1040, y: 505, length: 85, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 60, maxHp: 60, elevation: 0 },
    ];
    roofZones = [
      { id: 1, x: 545, y: 375, w: 510, h: 215, height: 78, material: 'stone' },
    ];
  } else if (key === 'compound') {
    // COMPLEJO URBANO: almacenes interiores con puertas reales, callejones CQB y pasarelas metálicas elevadas
    elevationZones = [
      {
        id: 1,
        x: 150,
        y: 340,
        w: 115,
        h: 300,
        elevation: 34,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Pasarela Logística O',
      },
      {
        id: 2,
        x: 1335,
        y: 340,
        w: 115,
        h: 300,
        elevation: 34,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Pasarela Logística E',
      },
      {
        id: 3,
        x: 680,
        y: 120,
        w: 240,
        h: 110,
        elevation: 22,
        rampSides: ['e', 'w'],
        kind: 'platform',
        label: 'Muelle Norte',
      },
    ];

    rawObstacles = [
      // Almacén Central (interior CQB con puertas amplias N, S, E, O)
      { x: 615, y: 365, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 850, y: 365, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 615, y: 607, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 850, y: 607, w: 135, h: 28, kind: 'wall', material: 'concrete' },
      { x: 615, y: 393, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 615, y: 535, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 957, y: 393, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      { x: 957, y: 535, w: 28, h: 72, kind: 'wall', material: 'concrete' },
      // Mesa/cobertura táctica dentro del almacén
      { x: 745, y: 472, w: 110, h: 56, kind: 'cover', material: 'metal' },
      // Almacenes laterales (pabellón Oeste y Este con accesos)
      { x: 350, y: 270, w: 155, h: 28, kind: 'wall', material: 'concrete' },
      { x: 350, y: 465, w: 155, h: 28, kind: 'wall', material: 'concrete' },
      { x: 1095, y: 270, w: 155, h: 28, kind: 'wall', material: 'concrete' },
      { x: 1095, y: 465, w: 155, h: 28, kind: 'wall', material: 'concrete' },
      // Barandillas de cobertura en pasarelas
      { x: 235, y: 425, w: 24, h: 130, kind: 'cover', material: 'metal' },
      { x: 1341, y: 425, w: 24, h: 130, kind: 'cover', material: 'metal' },
      // Coberturas de patio sur y muelles
      { x: 430, y: 655, w: 130, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 1040, y: 655, w: 130, h: 28, kind: 'cover', material: 'sandbag' },
      { x: 310, y: 720, w: 72, h: 72, kind: 'pillar', material: 'concrete' },
      { x: 1218, y: 720, w: 72, h: 72, kind: 'pillar', material: 'concrete' },
      { x: 750, y: 222, w: 100, h: 26, kind: 'cover', material: 'metal' },
      // Barriles de combustible y cajas de carga
      { x: 560, y: 315, w: 26, h: 26, kind: 'barrel' },
      { x: 1014, y: 315, w: 26, h: 26, kind: 'barrel' },
      { x: 485, y: 545, w: 26, h: 26, kind: 'barrel' },
      { x: 1089, y: 545, w: 26, h: 26, kind: 'barrel' },
      { x: 784, y: 315, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 675, w: 32, h: 32, kind: 'crate' },
      { x: 425, y: 365, w: 32, h: 32, kind: 'crate' },
      { x: 1143, y: 365, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 710, y: 145, w: 32, h: 32, z: 22, kind: 'vent' },
      { id: 2, x: 860, y: 145, w: 32, h: 32, z: 22, kind: 'vent' },
      { id: 3, x: 185, y: 375, w: 22, h: 22, z: 34, kind: 'lamp' },
      { id: 4, x: 1395, y: 375, w: 22, h: 22, z: 34, kind: 'lamp' },
      { id: 5, x: 540, y: 740, w: 38, h: 26, z: 0, kind: 'rubble' },
      { id: 6, x: 1020, y: 740, w: 38, h: 26, z: 0, kind: 'rubble' },
    ];
    doors = [
      { id: 1, x: 750, y: 379, length: 100, baseAngle: 0, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 105, maxHp: 105, elevation: 0 },
      { id: 2, x: 750, y: 621, length: 100, baseAngle: 0, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'steel', hp: 105, maxHp: 105, elevation: 0 },
      { id: 3, x: 629, y: 465, length: 70, baseAngle: Math.PI / 2, swingDir: -1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 62, maxHp: 62, elevation: 0 },
      { id: 4, x: 971, y: 465, length: 70, baseAngle: Math.PI / 2, swingDir: 1, openAngle: 0, targetAngle: 0, state: 'closed', material: 'wood', hp: 62, maxHp: 62, elevation: 0 },
    ];
    roofZones = [
      { id: 1, x: 615, y: 365, w: 370, h: 270, height: 88, material: 'metal' },
      { id: 2, x: 350, y: 270, w: 155, h: 223, height: 74, material: 'concrete' },
      { id: 3, x: 1095, y: 270, w: 155, h: 223, height: 74, material: 'concrete' },
    ];
  } else if (key === 'nexus') {
    // NEXO TÁCTICO: complejo cibernético de reactor simétrico con núcleo elevado, corredores laterales y racks blindados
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
        x: 280,
        y: 430,
        w: 140,
        h: 140,
        elevation: 24,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Nodo Oeste',
      },
      {
        id: 3,
        x: 1180,
        y: 430,
        w: 140,
        h: 140,
        elevation: 24,
        rampSides: ['n', 's'],
        kind: 'catwalk',
        label: 'Nodo Este',
      },
    ];

    rawObstacles = [
      // Anillo de contención alrededor del núcleo (con 4 puertas amplias)
      { x: 695, y: 310, w: 210, h: 28, kind: 'wall', material: 'cyber' },
      { x: 695, y: 662, w: 210, h: 28, kind: 'wall', material: 'cyber' },
      { x: 560, y: 385, w: 30, h: 230, kind: 'wall', material: 'cyber' },
      { x: 1010, y: 385, w: 30, h: 230, kind: 'wall', material: 'cyber' },
      // Núcleo del reactor
      { x: 765, y: 455, w: 70, h: 90, kind: 'pillar', material: 'cyber' },
      // Racks y deflectores perimetrales
      { x: 375, y: 215, w: 115, h: 28, kind: 'cover', material: 'cyber' },
      { x: 1110, y: 215, w: 115, h: 28, kind: 'cover', material: 'cyber' },
      { x: 392, y: 465, w: 24, h: 70, kind: 'cover', material: 'cyber' },
      { x: 1184, y: 465, w: 24, h: 70, kind: 'cover', material: 'cyber' },
      { x: 485, y: 745, w: 125, h: 28, kind: 'cover', material: 'cyber' },
      { x: 990, y: 745, w: 125, h: 28, kind: 'cover', material: 'cyber' },
      { x: 200, y: 340, w: 66, h: 66, kind: 'pillar', material: 'metal' },
      { x: 1334, y: 340, w: 66, h: 66, kind: 'pillar', material: 'metal' },
      { x: 745, y: 150, w: 110, h: 28, kind: 'cover', material: 'cyber' },
      { x: 745, y: 755, w: 110, h: 28, kind: 'cover', material: 'cyber' },
      // Celdas de energía (barriles) y nodos (cajas)
      { x: 618, y: 336, w: 26, h: 26, kind: 'barrel' },
      { x: 956, y: 336, w: 26, h: 26, kind: 'barrel' },
      { x: 618, y: 638, w: 26, h: 26, kind: 'barrel' },
      { x: 956, y: 638, w: 26, h: 26, kind: 'barrel' },
      { x: 468, y: 484, w: 32, h: 32, kind: 'crate' },
      { x: 1100, y: 484, w: 32, h: 32, kind: 'crate' },
    ];

    props = [
      { id: 1, x: 790, y: 405, w: 20, h: 42, z: 28, kind: 'conduit' },
      { id: 2, x: 790, y: 553, w: 20, h: 42, z: 28, kind: 'conduit' },
      { id: 3, x: 315, y: 488, w: 22, h: 22, z: 24, kind: 'antenna' },
      { id: 4, x: 1263, y: 488, w: 22, h: 22, z: 24, kind: 'antenna' },
      { id: 5, x: 640, y: 200, w: 24, h: 24, z: 0, kind: 'banner' },
      { id: 6, x: 940, y: 200, w: 24, h: 24, z: 0, kind: 'banner' },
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
    // ARENA PROCEDURAL: elevaciones simétricas + obstáculos con pasillos validados (>= 58px)
    const rng = mulberry32(seed || 7711);
    const platY = Math.round(350 + rng() * 140);
    elevationZones = [
      {
        id: 1,
        x: 690,
        y: 410,
        w: 220,
        h: 180,
        elevation: 22,
        rampSides: ['n', 's'],
        kind: 'platform',
        label: 'Meseta Central',
      },
      {
        id: 2,
        x: 250,
        y: platY,
        w: 145,
        h: 180,
        elevation: 26,
        rampSides: ['e', 'w'],
        kind: 'platform',
      },
      {
        id: 3,
        x: ARENA_W - 250 - 145,
        y: platY,
        w: 145,
        h: 180,
        elevation: 26,
        rampSides: ['e', 'w'],
        kind: 'platform',
      },
    ];

    rawObstacles = [
      {
        x: 755,
        y: 455,
        w: 90,
        h: 90,
        kind: rng() > 0.4 ? 'pillar' : 'cover',
        material: 'concrete',
      },
    ];

    let attempts = 0;
    let pairsPlaced = 0;
    while (pairsPlaced < 10 && attempts < 70) {
      attempts++;
      const roll = rng();
      const kind: ArenaObstacle['kind'] =
        roll > 0.78
          ? 'barrel'
          : roll > 0.62
            ? 'crate'
            : roll > 0.28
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
                ? 106
                : 28
              : kind === 'wall'
                ? horiz
                  ? 112
                  : 30
                : 64 + Math.floor(rng() * 20);
      const h =
        kind === 'barrel'
          ? 26
          : kind === 'crate'
            ? 32
            : kind === 'cover'
              ? horiz
                ? 28
                : 106
              : kind === 'wall'
                ? horiz
                  ? 30
                  : 112
                : w;

      const x = Math.round(190 + rng() * 545);
      const y = Math.round(145 + rng() * 665);

      const leftOb: RawObstacle = { x, y, w, h, kind, material: 'concrete' };
      const rightOb: RawObstacle = { x: ARENA_W - x - w, y, w, h, kind, material: 'concrete' };

      if (overlapsAnySpawn(leftOb, teamSpawns) || overlapsAnySpawn(rightOb, teamSpawns)) {
        continue;
      }
      const blocksRamp = (ob: RawObstacle) =>
        elevationZones.some((z) => {
          const pad = 28;
          if (ob.x + ob.w < z.x - pad || ob.x > z.x + z.w + pad || ob.y + ob.h < z.y - pad || ob.y > z.y + z.h + pad) {
            return false;
          }
          if (z.rampSides.includes('w') && ob.x < z.x + 36 && ob.x + ob.w > z.x - 28) return true;
          if (z.rampSides.includes('e') && ob.x < z.x + z.w + 28 && ob.x + ob.w > z.x + z.w - 36) return true;
          if (z.rampSides.includes('n') && ob.y < z.y + 36 && ob.y + ob.h > z.y - 28) return true;
          if (z.rampSides.includes('s') && ob.y < z.y + z.h + 28 && ob.y + ob.h > z.y + z.h - 36) return true;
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
      { id: 3, x: 310, y: platY + 75, w: 20, h: 20, z: 26, kind: 'antenna' },
      { id: 4, x: ARENA_W - 330, y: platY + 75, w: 20, h: 20, z: 26, kind: 'antenna' },
    ];
  }

  const obstacles = processObstacles(rawObstacles, elevationZones);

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
  };
}
