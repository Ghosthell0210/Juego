import { ArenaMapData, ArenaMapKey, ArenaObstacle, Vec2 } from '../shared/types.ts';

const ARENA_W = 1600;
const ARENA_H = 1000;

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
    { cx: 245, cy: 215, angle: 0.52 },
    { cx: 1355, cy: 215, angle: Math.PI - 0.52 },
    { cx: 800, cy: 845, angle: -Math.PI / 2 },
  ];

  const offsets = [
    { fwd: 18, side: -32 },
    { fwd: 18, side: 32 },
    { fwd: -28, side: 0 }, // francotirador retrasado
    { fwd: -12, side: -46 }, // médico
    { fwd: 34, side: 0 }, // vanguardia CQB al frente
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

function processObstacles(raw: Omit<ArenaObstacle, 'id' | 'hp' | 'maxHp' | 'destroyed'>[]): ArenaObstacle[] {
  return raw.map((o, idx) => {
    const maxHp = o.kind === 'pillar' ? 800 : o.kind === 'wall' ? 250 : o.kind === 'crate' ? 90 : o.kind === 'barrel' ? 45 : 130;
    return {
      id: idx + 1,
      x: o.x,
      y: o.y,
      w: o.w,
      h: o.h,
      kind: o.kind,
      hp: maxHp,
      maxHp,
      destroyed: false,
    };
  });
}

function overlapsAnySpawn(ob: { x: number; y: number; w: number; h: number }, spawns: Vec2[][], margin = 68): boolean {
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

export function generateArenaMap(key: ArenaMapKey, seed = 4201): ArenaMapData {
  const teamSpawns = buildBalancedSpawns();

  let rawObstacles: Omit<ArenaObstacle, 'id' | 'hp' | 'maxHp' | 'destroyed'>[] = [];

  if (key === 'bunker') {
    rawObstacles = [
      { x: 700, y: 390, w: 72, h: 28, kind: 'wall' },
      { x: 828, y: 390, w: 72, h: 28, kind: 'wall' },
      { x: 700, y: 582, w: 72, h: 28, kind: 'wall' },
      { x: 828, y: 582, w: 72, h: 28, kind: 'wall' },
      { x: 764, y: 468, w: 72, h: 64, kind: 'pillar' },
      { x: 430, y: 260, w: 96, h: 28, kind: 'cover' },
      { x: 380, y: 380, w: 28, h: 100, kind: 'cover' },
      { x: 1074, y: 260, w: 96, h: 28, kind: 'cover' },
      { x: 1192, y: 380, w: 28, h: 100, kind: 'cover' },
      { x: 640, y: 700, w: 110, h: 28, kind: 'cover' },
      { x: 850, y: 700, w: 110, h: 28, kind: 'cover' },
      { x: 765, y: 175, w: 70, h: 70, kind: 'pillar' },
      { x: 520, y: 530, w: 68, h: 68, kind: 'pillar' },
      { x: 1012, y: 530, w: 68, h: 68, kind: 'pillar' },
      { x: 245, y: 560, w: 105, h: 30, kind: 'cover' },
      { x: 1250, y: 560, w: 105, h: 30, kind: 'cover' },
      // Flancos exteriores y posiciones elevadas de cobertura intermedia
      { x: 180, y: 390, w: 28, h: 96, kind: 'cover' },
      { x: 1392, y: 390, w: 28, h: 96, kind: 'cover' },
      { x: 470, y: 760, w: 96, h: 28, kind: 'cover' },
      { x: 1034, y: 760, w: 96, h: 28, kind: 'cover' },
      // Barriles explosivos y cajas de suministros estratégicas
      { x: 650, y: 350, w: 26, h: 26, kind: 'barrel' },
      { x: 924, y: 350, w: 26, h: 26, kind: 'barrel' },
      { x: 650, y: 630, w: 26, h: 26, kind: 'barrel' },
      { x: 924, y: 630, w: 26, h: 26, kind: 'barrel' },
      { x: 530, y: 220, w: 32, h: 32, kind: 'crate' },
      { x: 1038, y: 220, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 315, w: 32, h: 32, kind: 'crate' },
    ];
  } else if (key === 'ruins') {
    rawObstacles = [
      { x: 470, y: 195, w: 120, h: 26, kind: 'cover' },
      { x: 1010, y: 195, w: 120, h: 26, kind: 'cover' },
      { x: 745, y: 265, w: 110, h: 28, kind: 'cover' },
      { x: 560, y: 390, w: 30, h: 125, kind: 'wall' },
      { x: 1010, y: 390, w: 30, h: 125, kind: 'wall' },
      { x: 735, y: 470, w: 130, h: 32, kind: 'cover' },
      { x: 310, y: 450, w: 75, h: 75, kind: 'pillar' },
      { x: 1215, y: 450, w: 75, h: 75, kind: 'pillar' },
      { x: 465, y: 650, w: 130, h: 28, kind: 'cover' },
      { x: 1005, y: 650, w: 130, h: 28, kind: 'cover' },
      { x: 260, y: 745, w: 110, h: 30, kind: 'wall' },
      { x: 1230, y: 745, w: 110, h: 30, kind: 'wall' },
      // Arcos de ruina laterales y bloques tácticos
      { x: 185, y: 540, w: 28, h: 105, kind: 'cover' },
      { x: 1387, y: 540, w: 28, h: 105, kind: 'cover' },
      { x: 760, y: 140, w: 80, h: 48, kind: 'pillar' },
      { x: 530, y: 340, w: 26, h: 26, kind: 'barrel' },
      { x: 1044, y: 340, w: 26, h: 26, kind: 'barrel' },
      { x: 787, y: 545, w: 26, h: 26, kind: 'barrel' },
      { x: 770, y: 380, w: 32, h: 32, kind: 'crate' },
      { x: 770, y: 600, w: 32, h: 32, kind: 'crate' },
      { x: 410, y: 420, w: 32, h: 32, kind: 'crate' },
      { x: 1158, y: 420, w: 32, h: 32, kind: 'crate' },
    ];
  } else if (key === 'compound') {
    rawObstacles = [
      { x: 460, y: 160, w: 32, h: 170, kind: 'wall' },
      { x: 1108, y: 160, w: 32, h: 170, kind: 'wall' },
      { x: 640, y: 220, w: 320, h: 30, kind: 'wall' },
      { x: 310, y: 380, w: 165, h: 30, kind: 'wall' },
      { x: 1125, y: 380, w: 165, h: 30, kind: 'wall' },
      { x: 620, y: 420, w: 32, h: 160, kind: 'wall' },
      { x: 948, y: 420, w: 32, h: 160, kind: 'wall' },
      { x: 740, y: 472, w: 120, h: 56, kind: 'cover' },
      { x: 450, y: 610, w: 140, h: 30, kind: 'cover' },
      { x: 1010, y: 610, w: 140, h: 30, kind: 'cover' },
      { x: 300, y: 710, w: 72, h: 72, kind: 'pillar' },
      { x: 1228, y: 710, w: 72, h: 72, kind: 'pillar' },
      { x: 660, y: 680, w: 30, h: 90, kind: 'cover' },
      { x: 910, y: 680, w: 30, h: 90, kind: 'cover' },
      // Parapetos de patio exterior para rutas de flanqueo
      { x: 185, y: 475, w: 85, h: 28, kind: 'cover' },
      { x: 1330, y: 475, w: 85, h: 28, kind: 'cover' },
      { x: 600, y: 350, w: 26, h: 26, kind: 'barrel' },
      { x: 974, y: 350, w: 26, h: 26, kind: 'barrel' },
      { x: 495, y: 515, w: 26, h: 26, kind: 'barrel' },
      { x: 1079, y: 515, w: 26, h: 26, kind: 'barrel' },
      { x: 780, y: 360, w: 32, h: 32, kind: 'crate' },
      { x: 784, y: 612, w: 32, h: 32, kind: 'crate' },
    ];
  } else if (key === 'nexus') {
    rawObstacles = [
      { x: 720, y: 310, w: 160, h: 32, kind: 'wall' },
      { x: 720, y: 658, w: 160, h: 32, kind: 'wall' },
      { x: 580, y: 380, w: 32, h: 240, kind: 'wall' },
      { x: 988, y: 380, w: 32, h: 240, kind: 'wall' },
      { x: 765, y: 445, w: 70, h: 110, kind: 'pillar' },
      { x: 380, y: 220, w: 110, h: 30, kind: 'cover' },
      { x: 1110, y: 220, w: 110, h: 30, kind: 'cover' },
      { x: 320, y: 480, w: 30, h: 140, kind: 'cover' },
      { x: 1250, y: 480, w: 30, h: 140, kind: 'cover' },
      { x: 500, y: 740, w: 120, h: 30, kind: 'cover' },
      { x: 980, y: 740, w: 120, h: 30, kind: 'cover' },
      { x: 225, y: 345, w: 65, h: 65, kind: 'pillar' },
      { x: 1310, y: 345, w: 65, h: 65, kind: 'pillar' },
      { x: 750, y: 160, w: 100, h: 30, kind: 'cover' },
      { x: 750, y: 745, w: 100, h: 30, kind: 'cover' },
      // Contrafuertes de pasillos diagonales
      { x: 430, y: 360, w: 28, h: 80, kind: 'cover' },
      { x: 1142, y: 360, w: 28, h: 80, kind: 'cover' },
      { x: 620, y: 340, w: 26, h: 26, kind: 'barrel' },
      { x: 954, y: 340, w: 26, h: 26, kind: 'barrel' },
      { x: 620, y: 634, w: 26, h: 26, kind: 'barrel' },
      { x: 954, y: 634, w: 26, h: 26, kind: 'barrel' },
      { x: 480, y: 480, w: 32, h: 32, kind: 'crate' },
      { x: 1088, y: 480, w: 32, h: 32, kind: 'crate' },
    ];
  } else {
    // Arena Procedural con validación estricta de pasillos (>= 56 px entre obstáculos sólidos)
    const rng = mulberry32(seed || 7711);
    rawObstacles = [
      { x: 755, y: 455, w: 90, h: 90, kind: rng() > 0.4 ? 'pillar' : 'cover' },
    ];

    let attempts = 0;
    let pairsPlaced = 0;
    while (pairsPlaced < 10 && attempts < 60) {
      attempts++;
      const roll = rng();
      const kind: ArenaObstacle['kind'] =
        roll > 0.78 ? 'barrel' : roll > 0.62 ? 'crate' : roll > 0.28 ? 'cover' : rng() > 0.45 ? 'wall' : 'pillar';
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

      const leftOb = { x, y, w, h, kind };
      const rightOb = { x: ARENA_W - x - w, y, w, h, kind };

      if (overlapsAnySpawn(leftOb, teamSpawns) || overlapsAnySpawn(rightOb, teamSpawns)) {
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
  }

  const obstacles = processObstacles(rawObstacles);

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
    teamSpawns,
  };
}
