import { ArenaDoor, ArenaMapData, ArenaObstacle, ElevationZone, Vec2 } from '../shared/types.ts';
import { getMapElevationAt, RAMP_RUN_PX } from './arenaMaps.ts';

/**
 * EvoArena — Navegación A* dinámica con elevaciones/rampas, coste de peligros y búsqueda de cobertura.
 * Malla de 40x25 celdas (40px por celda sobre 1600x1000) optimizada con typed arrays
 * para funcionar a 60 Hz incluso con aceleración 25x–100x sin presión de GC.
 */

export const NAV_CELL_SIZE = 40;
const INF = 1e9;
const DIRS: readonly [number, number, number][] = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, 1.4142],
  [-1, 1, 1.4142],
  [1, -1, 1.4142],
  [-1, -1, 1.4142],
];

export interface HazardZone {
  x: number;
  y: number;
  radius: number;
  weight: number;
}

function segmentHitsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const minX = rx;
  const maxX = rx + rw;
  const minY = ry;
  const maxY = ry + rh;

  const p = [-dx, dx, -dy, dy];
  const q = [x1 - minX, maxX - x1, y1 - minY, maxY - y1];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-8) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function isPointOnRampEdge(zones: ElevationZone[] | undefined, x: number, y: number): boolean {
  if (!zones) return false;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const pad = RAMP_RUN_PX + 14;
    if (x < z.x - pad || x > z.x + z.w + pad || y < z.y - pad || y > z.y + z.h + pad) continue;
    if (z.rampSides.includes('w') && Math.abs(x - z.x) <= pad && y >= z.y - 10 && y <= z.y + z.h + 10) return true;
    if (z.rampSides.includes('e') && Math.abs(x - (z.x + z.w)) <= pad && y >= z.y - 10 && y <= z.y + z.h + 10) return true;
    if (z.rampSides.includes('n') && Math.abs(y - z.y) <= pad && x >= z.x - 10 && x <= z.x + z.w + 10) return true;
    if (z.rampSides.includes('s') && Math.abs(y - (z.y + z.h)) <= pad && x >= z.x - 10 && x <= z.x + z.w + 10) return true;
  }
  return false;
}

export class ArenaNavGrid {
  public readonly cols: number;
  public readonly rows: number;
  public readonly width: number;
  public readonly height: number;
  public readonly cellSize: number;

  private readonly blocked: Uint8Array;
  private readonly doorBlocked: Uint8Array;
  private readonly cellElevation: Float32Array;
  private readonly cellRamp: Uint8Array;
  private readonly wallPenalty: Float32Array;
  private readonly dangerCost: Float32Array;
  private readonly influenceHeat: Float32Array;
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly closed: Uint8Array;
  private readonly inOpen: Uint8Array;
  private readonly openHeap: Int32Array;
  private readonly stamp: Int32Array;
  private runId = 1;

  private map: ArenaMapData;
  private doors: ArenaDoor[] = [];

  constructor(map: ArenaMapData, cellSize = NAV_CELL_SIZE) {
    this.map = map;
    this.cellSize = cellSize;
    this.width = map.width;
    this.height = map.height;
    this.cols = Math.ceil(map.width / cellSize);
    this.rows = Math.ceil(map.height / cellSize);
    const total = this.cols * this.rows;

    this.blocked = new Uint8Array(total);
    this.doorBlocked = new Uint8Array(total);
    this.cellElevation = new Float32Array(total);
    this.cellRamp = new Uint8Array(total);
    this.wallPenalty = new Float32Array(total);
    this.dangerCost = new Float32Array(total);
    this.influenceHeat = new Float32Array(total);
    this.gScore = new Float32Array(total);
    this.fScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.closed = new Uint8Array(total);
    this.inOpen = new Uint8Array(total);
    this.openHeap = new Int32Array(total);
    this.stamp = new Int32Array(total);

    this.rebuild(map);
  }

  public rebuild(map: ArenaMapData): void {
    this.map = map;
    this.blocked.fill(0);
    this.wallPenalty.fill(0);
    this.cellElevation.fill(0);
    this.cellRamp.fill(0);

    const clearance = 14;
    for (let r = 0; r < this.rows; r++) {
      const cy = (r + 0.5) * this.cellSize;
      for (let c = 0; c < this.cols; c++) {
        const cx = (c + 0.5) * this.cellSize;
        const idx = r * this.cols + c;

        this.cellElevation[idx] = getMapElevationAt(map, cx, cy);
        this.cellRamp[idx] = isPointOnRampEdge(map.elevationZones, cx, cy) ? 1 : 0;

        // Mantener margen de seguridad respecto al borde
        if (cx < 20 || cx > this.width - 20 || cy < 20 || cy > this.height - 20) {
          this.blocked[idx] = 1;
          continue;
        }

        let isBlocked = false;
        let minEdgeDist = 999;

        for (let i = 0; i < map.obstacles.length; i++) {
          const ob = map.obstacles[i];
          if (ob.destroyed) continue;
          const clx = Math.max(ob.x, Math.min(cx, ob.x + ob.w));
          const cly = Math.max(ob.y, Math.min(cy, ob.y + ob.h));
          const d = Math.hypot(cx - clx, cy - cly);
          if (d < clearance) {
            isBlocked = true;
            break;
          }
          if (d < minEdgeDist) minEdgeDist = d;
        }

        if (isBlocked) {
          this.blocked[idx] = 1;
        } else if (minEdgeDist < 34) {
          this.wallPenalty[idx] = 0.5;
        }
      }
    }
    this.updateDoors(this.doors.length > 0 ? this.doors : map.doors ?? []);
  }

  public updateDoors(doors: ArenaDoor[]): void {
    this.doors = doors;
    this.doorBlocked.fill(0);
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.state === 'open' || d.state === 'breached' || d.openAngle >= 0.45) continue;
      const ang = d.baseAngle + d.swingDir * d.openAngle * (Math.PI * 0.56);
      const ex = d.x + Math.cos(ang) * d.length;
      const ey = d.y + Math.sin(ang) * d.length;
      const steps = Math.max(4, Math.ceil(d.length / 10));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = d.x + (ex - d.x) * t;
        const py = d.y + (ey - d.y) * t;
        const cell = this.worldToCell(px, py);
        this.doorBlocked[cell.r * this.cols + cell.c] = 1;
      }
    }
  }

  public clearHazards(): void {
    this.dangerCost.fill(0);
  }

  public clearInfluence(): void {
    this.influenceHeat.fill(0);
  }

  public decayInfluence(dt: number): void {
    const decay = Math.exp(-0.22 * dt);
    for (let i = 0; i < this.influenceHeat.length; i++) {
      const v = this.influenceHeat[i] * decay;
      this.influenceHeat[i] = v < 0.01 ? 0 : v;
    }
  }

  public stampInfluence(x: number, y: number, radius: number, amount: number): void {
    const minC = Math.max(0, Math.floor((x - radius) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.floor((x + radius) / this.cellSize));
    const minR = Math.max(0, Math.floor((y - radius) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.floor((y + radius) / this.cellSize));
    const rSq = radius * radius;
    for (let r = minR; r <= maxR; r++) {
      const cy = (r + 0.5) * this.cellSize;
      for (let c = minC; c <= maxC; c++) {
        const cx = (c + 0.5) * this.cellSize;
        const dSq = (cx - x) * (cx - x) + (cy - y) * (cy - y);
        if (dSq <= rSq) {
          const falloff = 1 - Math.sqrt(dSq) / Math.max(1, radius);
          const idx = r * this.cols + c;
          this.influenceHeat[idx] = Math.min(12, this.influenceHeat[idx] + amount * (0.35 + 0.65 * falloff));
        }
      }
    }
  }

  public getInfluenceAt(x: number, y: number): number {
    const cell = this.worldToCell(x, y);
    return this.influenceHeat[cell.r * this.cols + cell.c];
  }

  public getInfluenceHeatmap(maxCols = 20, maxRows = 13): { cols: number; rows: number; heat: number[] } {
    const outCols = Math.max(4, Math.min(this.cols, maxCols));
    const outRows = Math.max(3, Math.min(this.rows, maxRows));
    const heat = new Array<number>(outCols * outRows).fill(0);
    for (let r = 0; r < outRows; r++) {
      const srcR0 = Math.floor((r * this.rows) / outRows);
      const srcR1 = Math.max(srcR0 + 1, Math.floor(((r + 1) * this.rows) / outRows));
      for (let c = 0; c < outCols; c++) {
        const srcC0 = Math.floor((c * this.cols) / outCols);
        const srcC1 = Math.max(srcC0 + 1, Math.floor(((c + 1) * this.cols) / outCols));
        let peak = 0;
        for (let sr = srcR0; sr < srcR1; sr++) {
          for (let sc = srcC0; sc < srcC1; sc++) {
            const v = this.influenceHeat[sr * this.cols + sc];
            if (v > peak) peak = v;
          }
        }
        heat[r * outCols + c] = Math.min(100, Math.round((peak / 12) * 100));
      }
    }
    return { cols: outCols, rows: outRows, heat };
  }

  public applyInfluenceToHazards(weightScale = 0.45): void {
    for (let i = 0; i < this.dangerCost.length; i++) {
      if (this.influenceHeat[i] > 0.05) {
        this.dangerCost[i] += this.influenceHeat[i] * weightScale;
      }
    }
  }

  public addHazard(hz: HazardZone): void {
    const minC = Math.max(0, Math.floor((hz.x - hz.radius) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.floor((hz.x + hz.radius) / this.cellSize));
    const minR = Math.max(0, Math.floor((hz.y - hz.radius) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.floor((hz.y + hz.radius) / this.cellSize));
    const rSq = hz.radius * hz.radius;

    for (let r = minR; r <= maxR; r++) {
      const cy = (r + 0.5) * this.cellSize;
      for (let c = minC; c <= maxC; c++) {
        const cx = (c + 0.5) * this.cellSize;
        const dSq = (cx - hz.x) * (cx - hz.x) + (cy - hz.y) * (cy - hz.y);
        if (dSq <= rSq) {
          const falloff = 1 - Math.sqrt(dSq) / Math.max(1, hz.radius);
          this.dangerCost[r * this.cols + c] += hz.weight * (0.4 + 0.6 * falloff);
        }
      }
    }
  }

  public worldToCell(x: number, y: number): { c: number; r: number } {
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.cellSize)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor(y / this.cellSize)));
    return { c, r };
  }

  public cellToWorld(c: number, r: number): Vec2 {
    return {
      x: (c + 0.5) * this.cellSize,
      y: (r + 0.5) * this.cellSize,
    };
  }

  public isBlocked(c: number, r: number): boolean {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return true;
    const idx = r * this.cols + c;
    return this.blocked[idx] === 1 || this.doorBlocked[idx] === 1;
  }

  public isWorldWalkable(x: number, y: number): boolean {
    const cell = this.worldToCell(x, y);
    return !this.isBlocked(cell.c, cell.r);
  }

  private canStepBetweenCells(fromIdx: number, toIdx: number): boolean {
    const dz = Math.abs(this.cellElevation[fromIdx] - this.cellElevation[toIdx]);
    if (dz <= 9) return true;
    return this.cellRamp[fromIdx] === 1 || this.cellRamp[toIdx] === 1;
  }

  public findNearestWalkable(c: number, r: number): { c: number; r: number } | null {
    if (!this.isBlocked(c, r)) return { c, r };
    for (let rad = 1; rad <= 5; rad++) {
      let best: { c: number; r: number } | null = null;
      let bestD = Infinity;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (!this.isBlocked(nc, nr)) {
            const d = dc * dc + dr * dr;
            if (d < bestD) {
              bestD = d;
              best = { c: nc, r: nr };
            }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  public hasDirectClearance(x1: number, y1: number, x2: number, y2: number, pad = 11): boolean {
    for (let i = 0; i < this.map.obstacles.length; i++) {
      const ob = this.map.obstacles[i];
      if (ob.destroyed) continue;
      if (segmentHitsRect(x1, y1, x2, y2, ob.x - pad, ob.y - pad, ob.w + pad * 2, ob.h + pad * 2)) {
        return false;
      }
    }
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.state === 'open' || d.state === 'breached' || d.openAngle >= 0.45) continue;
      const ang = d.baseAngle + d.swingDir * d.openAngle * (Math.PI * 0.56);
      const dx2 = d.x + Math.cos(ang) * d.length;
      const dy2 = d.y + Math.sin(ang) * d.length;
      const rdx = x2 - x1;
      const rdy = y2 - y1;
      const sdx = dx2 - d.x;
      const sdy = dy2 - d.y;
      const denom = rdx * sdy - rdy * sdx;
      if (Math.abs(denom) < 1e-6) continue;
      const qpx = d.x - x1;
      const qpy = d.y - y1;
      const t = (qpx * sdy - qpy * sdx) / denom;
      const u = (qpx * rdy - qpy * rdx) / denom;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return false;
    }
    // Verificar que el atajo no cruce un borde abrupto de plataforma sin rampa
    const zones = this.map.elevationZones;
    if (zones && zones.length > 0) {
      const dist = Math.hypot(x2 - x1, y2 - y1);
      const samples = Math.min(12, Math.max(2, Math.ceil(dist / 36)));
      let prevZ = getMapElevationAt(this.map, x1, y1);
      for (let s = 1; s <= samples; s++) {
        const t = s / samples;
        const sx = x1 + (x2 - x1) * t;
        const sy = y1 + (y2 - y1) * t;
        const curZ = getMapElevationAt(this.map, sx, sy);
        if (Math.abs(curZ - prevZ) > 12 && !isPointOnRampEdge(zones, sx, sy)) {
          return false;
        }
        prevZ = curZ;
      }
    }
    return true;
  }

  /**
   * Encuentra una ruta A* suavizada desde (sx, sy) hasta (gx, gy).
   * Evita cortar esquinas en diagonal, respeta rampas de elevación y zonas de peligro activas.
   */
  public findPath(
    sx: number,
    sy: number,
    gx: number,
    gy: number,
    maxWaypoints = 6,
    avoidHazards = true
  ): Vec2[] {
    const startRaw = this.worldToCell(sx, sy);
    const goalRaw = this.worldToCell(gx, gy);
    const start = this.findNearestWalkable(startRaw.c, startRaw.r);
    const goal = this.findNearestWalkable(goalRaw.c, goalRaw.r);
    if (!start || !goal) return [{ x: gx, y: gy }];

    const startIdx = start.r * this.cols + start.c;
    const goalIdx = goal.r * this.cols + goal.c;
    if (startIdx === goalIdx) return [{ x: gx, y: gy }];

    if (!avoidHazards && this.hasDirectClearance(sx, sy, gx, gy, 14)) {
      return [{ x: gx, y: gy }];
    }

    this.runId += 1;
    if (this.runId >= 2_000_000_000) {
      this.stamp.fill(0);
      this.runId = 1;
    }
    const rid = this.runId;

    let heapSize = 0;
    const heapPush = (node: number) => {
      let i = heapSize++;
      this.openHeap[i] = node;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.fScore[this.openHeap[p]] <= this.fScore[this.openHeap[i]]) break;
        const tmp = this.openHeap[p];
        this.openHeap[p] = this.openHeap[i];
        this.openHeap[i] = tmp;
        i = p;
      }
    };
    const heapPop = (): number => {
      const top = this.openHeap[0];
      heapSize--;
      if (heapSize > 0) {
        this.openHeap[0] = this.openHeap[heapSize];
        let i = 0;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let smallest = i;
          if (l < heapSize && this.fScore[this.openHeap[l]] < this.fScore[this.openHeap[smallest]]) {
            smallest = l;
          }
          if (r < heapSize && this.fScore[this.openHeap[r]] < this.fScore[this.openHeap[smallest]]) {
            smallest = r;
          }
          if (smallest === i) break;
          const tmp = this.openHeap[smallest];
          this.openHeap[smallest] = this.openHeap[i];
          this.openHeap[i] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    this.stamp[startIdx] = rid;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = Math.hypot(goal.c - start.c, goal.r - start.r);
    this.cameFrom[startIdx] = -1;
    this.closed[startIdx] = 0;
    this.inOpen[startIdx] = 1;
    heapPush(startIdx);

    let found = false;
    let closestIdx = startIdx;
    let closestH = this.fScore[startIdx];
    let iterations = 0;

    while (heapSize > 0 && iterations < 540) {
      iterations++;
      const cur = heapPop();
      if (this.closed[cur] === 1 && this.stamp[cur] === rid) continue;
      this.closed[cur] = 1;
      this.inOpen[cur] = 0;

      if (cur === goalIdx) {
        found = true;
        break;
      }

      const cr = Math.floor(cur / this.cols);
      const cc = cur - cr * this.cols;
      const curG = this.gScore[cur];

      for (let d = 0; d < DIRS.length; d++) {
        const dc = DIRS[d][0];
        const dr = DIRS[d][1];
        const stepCost = DIRS[d][2];
        const nc = cc + dc;
        const nr = cr + dr;
        if (this.isBlocked(nc, nr)) continue;

        if (dc !== 0 && dr !== 0) {
          if (this.isBlocked(cc + dc, cr) || this.isBlocked(cc, cr + dr)) continue;
        }

        const nIdx = nr * this.cols + nc;
        if (!this.canStepBetweenCells(cur, nIdx)) continue;
        if (this.stamp[nIdx] === rid && this.closed[nIdx] === 1) continue;

        const hazard = avoidHazards ? this.dangerCost[nIdx] : 0;
        const tentativeG = curG + stepCost + this.wallPenalty[nIdx] + hazard;

        const isNewVisit = this.stamp[nIdx] !== rid;
        if (isNewVisit || tentativeG < this.gScore[nIdx]) {
          this.stamp[nIdx] = rid;
          this.closed[nIdx] = 0;
          this.cameFrom[nIdx] = cur;
          this.gScore[nIdx] = tentativeG;
          const h = Math.hypot(goal.c - nc, goal.r - nr);
          this.fScore[nIdx] = tentativeG + h;
          if (h < closestH) {
            closestH = h;
            closestIdx = nIdx;
          }
          if (isNewVisit || this.inOpen[nIdx] !== 1) {
            this.inOpen[nIdx] = 1;
            heapPush(nIdx);
          }
        }
      }
    }

    const endIdx = found ? goalIdx : closestIdx;
    const rawPts: Vec2[] = [];
    let trace = endIdx;
    while (trace !== -1 && trace !== startIdx) {
      const r = Math.floor(trace / this.cols);
      const c = trace - r * this.cols;
      rawPts.push(this.cellToWorld(c, r));
      trace = this.cameFrom[trace];
    }
    rawPts.reverse();
    if (found && rawPts.length > 0) {
      rawPts[rawPts.length - 1] = { x: gx, y: gy };
    } else if (rawPts.length === 0) {
      return [{ x: gx, y: gy }];
    }

    // String-pulling suave respetando rampas y peligros
    const smoothed: Vec2[] = [];
    let anchorX = sx;
    let anchorY = sy;
    let i = 0;
    while (i < rawPts.length) {
      let farthest = i;
      for (let j = Math.min(rawPts.length - 1, i + 12); j > i; j--) {
        if (this.hasDirectClearance(anchorX, anchorY, rawPts[j].x, rawPts[j].y, 12)) {
          const mx = (anchorX + rawPts[j].x) * 0.5;
          const my = (anchorY + rawPts[j].y) * 0.5;
          const mc = this.worldToCell(mx, my);
          if (!avoidHazards || this.dangerCost[mc.r * this.cols + mc.c] < 1.8) {
            farthest = j;
            break;
          }
        }
      }
      smoothed.push({
        x: Math.round(rawPts[farthest].x),
        y: Math.round(rawPts[farthest].y),
      });
      anchorX = rawPts[farthest].x;
      anchorY = rawPts[farthest].y;
      i = farthest + 1;
      if (smoothed.length >= maxWaypoints) break;
    }

    return smoothed;
  }

  private nearUnexplodedBarrel(px: number, py: number): number {
    let penalty = 0;
    for (let i = 0; i < this.map.obstacles.length; i++) {
      const ob = this.map.obstacles[i];
      if (ob.destroyed || ob.kind !== 'barrel') continue;
      const bx = ob.x + ob.w * 0.5;
      const by = ob.y + ob.h * 0.5;
      const d = Math.hypot(px - bx, py - by);
      if (d < 110) {
        penalty += (110 - d) * 1.4;
      }
    }
    return penalty;
  }

  /**
   * Busca el mejor punto de cobertura cercano (cara opuesta + esquinas de asomo)
   * evitando barriles explosivos y premiando altura táctica cuando conviene.
   */
  public findCoverPoint(
    sx: number,
    sy: number,
    threatX: number,
    threatY: number,
    maxSearchDist = 280,
    preferElevation = false
  ): Vec2 | null {
    let best: Vec2 | null = null;
    let bestScore = -INF;

    for (let i = 0; i < this.map.obstacles.length; i++) {
      const ob = this.map.obstacles[i];
      if (ob.destroyed || ob.kind === 'barrel') continue;
      const cx = ob.x + ob.w * 0.5;
      const cy = ob.y + ob.h * 0.5;
      const dToSelf = Math.hypot(cx - sx, cy - sy);
      if (dToSelf > maxSearchDist + Math.max(ob.w, ob.h) * 0.5) continue;

      const awayX = cx - threatX;
      const awayY = cy - threatY;
      const awayLen = Math.hypot(awayX, awayY) || 1;
      const nx = awayX / awayLen;
      const ny = awayY / awayLen;
      const perpX = -ny;
      const perpY = nx;

      const pad = 25;
      const reachX = ob.w * 0.5 + pad;
      const reachY = ob.h * 0.5 + pad;
      const candidates: Vec2[] = [
        { x: cx + nx * reachX, y: cy + ny * reachY },
        { x: cx + nx * reachX + perpX * 26, y: cy + ny * reachY + perpY * 26 },
        { x: cx + nx * reachX - perpX * 26, y: cy + ny * reachY - perpY * 26 },
      ];

      for (let k = 0; k < candidates.length; k++) {
        const px = Math.max(30, Math.min(this.width - 30, candidates[k].x));
        const py = Math.max(30, Math.min(this.height - 30, candidates[k].y));

        const cell = this.worldToCell(px, py);
        if (this.isBlocked(cell.c, cell.r)) continue;

        const blocksLoS = segmentHitsRect(px, py, threatX, threatY, ob.x, ob.y, ob.w, ob.h);
        const distMove = Math.hypot(px - sx, py - sy);
        const distThreat = Math.hypot(px - threatX, py - threatY);
        const hazard = this.dangerCost[cell.r * this.cols + cell.c];
        const heat = this.influenceHeat[cell.r * this.cols + cell.c];
        const barrelPenalty = this.nearUnexplodedBarrel(px, py);
        const elevBonus = (preferElevation ? 1.8 : 0.7) * this.cellElevation[cell.r * this.cols + cell.c];

        const score =
          (blocksLoS ? 128 : -25) +
          (ob.kind === 'cover' || ob.kind === 'wall' ? 30 : 14) +
          elevBonus +
          Math.min(90, distThreat * 0.22) -
          distMove * 0.62 -
          hazard * 85 -
          heat * 18 -
          barrelPenalty;

        if (score > bestScore) {
          bestScore = score;
          best = { x: Math.round(px), y: Math.round(py) };
        }
      }
    }

    return best;
  }

  /**
   * Encuentra la posición elevada más táctica cercana (rampas o azoteas) con baja exposición de peligro.
   */
  public findBestHighGround(
    sx: number,
    sy: number,
    threatX: number,
    threatY: number,
    maxSearchDist = 360
  ): Vec2 | null {
    const zones = this.map.elevationZones;
    if (!zones || zones.length === 0) return null;
    let best: Vec2 | null = null;
    let bestScore = -INF;

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const zx = z.x + z.w * 0.5;
      const zy = z.y + z.h * 0.5;
      const dSelf = Math.hypot(zx - sx, zy - sy);
      if (dSelf > maxSearchDist) continue;

      const cell = this.worldToCell(zx, zy);
      const valid = this.findNearestWalkable(cell.c, cell.r);
      if (!valid) continue;
      const pt = this.cellToWorld(valid.c, valid.r);
      const idx = valid.r * this.cols + valid.c;
      const distThreat = Math.hypot(pt.x - threatX, pt.y - threatY);
      const score =
        z.elevation * 3.2 -
        dSelf * 0.35 +
        Math.min(90, distThreat * 0.16) -
        this.dangerCost[idx] * 55 -
        this.influenceHeat[idx] * 14;
      if (score > bestScore) {
        bestScore = score;
        best = { x: Math.round(pt.x), y: Math.round(pt.y) };
      }
    }
    return best;
  }

  /**
   * Calcula un punto de flanqueo lateral buscando rutas alternativas libres de peligros e influencia térmica.
   */
  public findFlankPoint(
    sx: number,
    sy: number,
    targetX: number,
    targetY: number,
    flankSide: number,
    desiredDist = 200
  ): Vec2 {
    const dx = targetX - sx;
    const dy = targetY - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const px = -uy * flankSide;
    const py = ux * flankSide;

    const lateralScales = [0.95, 0.7, 0.45, -0.85];
    let bestPt: Vec2 | null = null;
    let bestScore = -INF;

    for (let i = 0; i < lateralScales.length; i++) {
      const lat = Math.min(220, Math.max(95, dist * 0.36)) * lateralScales[i];
      const rawX = targetX - ux * (desiredDist * 0.55) + px * lat;
      const rawY = targetY - uy * (desiredDist * 0.55) + py * lat;
      const clampedX = Math.max(46, Math.min(this.width - 46, rawX));
      const clampedY = Math.max(46, Math.min(this.height - 46, rawY));
      const cell = this.worldToCell(clampedX, clampedY);
      const valid = this.findNearestWalkable(cell.c, cell.r);
      if (!valid) continue;
      const pt = this.cellToWorld(valid.c, valid.r);
      const nIdx = valid.r * this.cols + valid.c;
      const moveD = Math.hypot(pt.x - sx, pt.y - sy);
      const score =
        100 -
        moveD * 0.035 -
        this.dangerCost[nIdx] * 55 -
        this.influenceHeat[nIdx] * 22 +
        this.cellElevation[nIdx] * 0.55;
      if (score > bestScore) {
        bestScore = score;
        bestPt = pt;
      }
    }

    return bestPt ?? { x: Math.max(46, Math.min(this.width - 46, targetX)), y: Math.max(46, Math.min(this.height - 46, targetY)) };
  }
}

export function isObstacleCover(ob: ArenaObstacle): boolean {
  return (
    !ob.destroyed &&
    (ob.kind === 'cover' || ob.kind === 'wall' || ob.kind === 'pillar' || ob.kind === 'crate')
  );
}
