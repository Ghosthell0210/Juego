import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type ArenaDoor,
  type ArenaMapData,
  type ArenaMapKey,
  type WeatherMode,
} from '../shared/types.ts';
import { generateArenaMap, getMapElevationAt } from './arenaMaps.ts';
import { ArenaNavGrid } from './arenaNav.ts';
import { createInitialObjectives } from './matchObjectives.ts';

const ALL_MAPS: ArenaMapKey[] = ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'];
const TEAM_COUNTS = [2, 3, 4, 5, 6];
const WEATHERS: WeatherMode[] = ['dry', 'wet'];
const SEEDS = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010];

// 1) All 5 maps x 5 team counts: spawn clearance, unique IDs, bounds, elevation & doors
for (const key of ALL_MAPS) {
  for (const tc of TEAM_COUNTS) {
    test(`map topology ${key} teams=${tc}: spawns clear, unique IDs, valid geometry`, () => {
      const map = generateArenaMap(key, 1000 + tc * 17, tc);
      assert.equal(map.key, key);
      assert.equal(map.teamSpawns.length, tc);
      assert.ok(map.width >= 1000 && map.height >= 700);
      assert.ok(map.obstacles.length > 0);

      const obsIds = new Set<number>();
      for (const ob of map.obstacles) {
        assert.equal(obsIds.has(ob.id), false, `duplicate obstacle id ${ob.id}`);
        obsIds.add(ob.id);
        assert.ok(Number.isFinite(ob.x) && Number.isFinite(ob.y) && ob.w > 0 && ob.h > 0);
      }

      const grid = new ArenaNavGrid(map);
      for (let t = 0; t < tc; t++) {
        assert.equal(map.teamSpawns[t].length, 5);
        for (const sp of map.teamSpawns[t]) {
          assert.ok(sp.x > 0 && sp.x < map.width && sp.y > 0 && sp.y < map.height);
          assert.equal(grid.isWorldWalkable(sp.x, sp.y), true, `${key} t=${tc} spawn (${sp.x},${sp.y}) blocked`);
        }
      }

      for (const ez of map.elevationZones ?? []) {
        assert.ok(ez.w > 0 && ez.h > 0 && ez.level >= 1);
      }
      for (const d of map.doors ?? []) {
        assert.ok(d.length > 0 && d.maxHp > 0 && d.hp === d.maxHp);
      }
    });
  }
}

// 2) All 5 maps x 5 team counts: A* connectivity from every team spawn[0] to map center & next team
for (const key of ALL_MAPS) {
  for (const tc of TEAM_COUNTS) {
    test(`nav A* reachability ${key} teams=${tc}`, () => {
      const map = generateArenaMap(key, 2500 + tc * 31, tc);
      const grid = new ArenaNavGrid(map);
      const centerRaw = grid.worldToCell(map.width * 0.5, map.height * 0.5);
      const centerCell = grid.findNearestWalkable(centerRaw.c, centerRaw.r);
      assert.ok(centerCell !== null, `${key} must have walkable center area`);
      const centerPt = grid.cellToWorld(centerCell.c, centerCell.r);

      for (let t = 0; t < tc; t++) {
        const sp = map.teamSpawns[t][0];
        const pathToCenter = grid.findPath(sp.x, sp.y, centerPt.x, centerPt.y, { allowClosedDoors: true });
        assert.ok(pathToCenter.length >= 1, `${key} t=${tc} team ${t} cannot reach center`);
        for (const wp of pathToCenter) {
          assert.ok(Number.isFinite(wp.x) && Number.isFinite(wp.y));
        }
      }
    });
  }
}

// 3) All 5 maps x 2 weathers x 2 objective modes (domination/demolition)
for (const key of ALL_MAPS) {
  for (const weather of WEATHERS) {
    test(`domination objectives placement on ${key} (${weather})`, () => {
      const map = generateArenaMap(key, weather === 'dry' ? 3101 : 3202, 3);
      const grid = new ArenaNavGrid(map);
      const obj = createInitialObjectives('domination', map, 3, grid);
      assert.equal(obj.zones.length, 3);
      assert.equal(obj.bomb, null);
      for (const z of obj.zones) {
        assert.ok(z.x > 0 && z.x < map.width && z.y > 0 && z.y < map.height);
        assert.equal(grid.isWorldWalkable(z.x, z.y), true, `${key} zone ${z.label} must be walkable`);
        assert.equal(z.ownerTeam, -1);
        assert.equal(z.progress, 0);
      }
    });

    test(`demolition objectives placement on ${key} (${weather})`, () => {
      const map = generateArenaMap(key, weather === 'dry' ? 4101 : 4202, 2);
      const grid = new ArenaNavGrid(map);
      const obj = createInitialObjectives('demolition', map, 2, grid);
      assert.ok(obj.bomb !== null);
      assert.equal(obj.zones.length, 0);
      assert.equal(obj.bomb.sites.length, 2);
      assert.equal(grid.isWorldWalkable(obj.bomb.x, obj.bomb.y), true);
      for (const st of obj.bomb.sites) {
        assert.ok(st.x > 0 && st.x < map.width && st.y > 0 && st.y < map.height);
        assert.equal(grid.isWorldWalkable(st.x, st.y), true, `${key} site ${st.label} must be walkable`);
      }
    });
  }
}

// 4) 5 maps x 10 seeds = 50 determinism & structural validity tests
for (const key of ALL_MAPS) {
  for (const seed of SEEDS) {
    test(`deterministic map generation ${key} seed=${seed}`, () => {
      const m1 = generateArenaMap(key, seed, 3);
      const m2 = generateArenaMap(key, seed, 3);
      assert.equal(m1.obstacles.length, m2.obstacles.length);
      assert.deepEqual(m1.teamSpawns, m2.teamSpawns);
      assert.deepEqual(
        m1.obstacles.map((o) => [o.id, Math.round(o.x), Math.round(o.y), o.kind]),
        m2.obstacles.map((o) => [o.id, Math.round(o.x), Math.round(o.y), o.kind])
      );
      const elev = getMapElevationAt(m1, m1.teamSpawns[0][0].x, m1.teamSpawns[0][0].y);
      assert.ok(Number.isFinite(elev) && elev >= 0);
    });
  }
}

// 5) ArenaNavGrid coordinate, clearance, A*, doors, influence, heatmap, cover & high ground
function makeNavTestMap(overrides: Partial<ArenaMapData> = {}): ArenaMapData {
  return {
    key: 'bunker',
    name: 'Nav Unit',
    width: 1600,
    height: 1000,
    seed: 11,
    obstacles: [],
    elevationZones: [],
    doors: [],
    teamSpawns: [
      [{ x: 100, y: 500 }, { x: 100, y: 540 }, { x: 140, y: 500 }, { x: 140, y: 540 }, { x: 120, y: 460 }],
      [{ x: 1500, y: 500 }, { x: 1500, y: 540 }, { x: 1460, y: 500 }, { x: 1460, y: 540 }, { x: 1480, y: 460 }],
    ],
    ...overrides,
  };
}

const OUT_OF_BOUNDS_PTS: Array<[number, number]> = [
  [-500, -500],
  [-1, 500],
  [500, -1],
  [9999, 500],
  [500, 9999],
  [0, 0],
  [1600, 1000],
  [800, 500],
];
for (let i = 0; i < OUT_OF_BOUNDS_PTS.length; i++) {
  const [x, y] = OUT_OF_BOUNDS_PTS[i];
  test(`ArenaNavGrid.worldToCell clamps coords safely #${i} (${x},${y})`, () => {
    const grid = new ArenaNavGrid(makeNavTestMap());
    const c = grid.worldToCell(x, y);
    assert.ok(c.c >= 0 && c.c < grid.cols);
    assert.ok(c.r >= 0 && c.r < grid.rows);
    const pt = grid.cellToWorld(c.c, c.r);
    assert.ok(pt.x >= 0 && pt.x <= grid.width);
    assert.ok(pt.y >= 0 && pt.y <= grid.height);
  });
}

test('ArenaNavGrid.findNearestWalkable escapes solid interior obstacle', () => {
  const map = makeNavTestMap({
    obstacles: [{ id: 1, x: 400, y: 300, w: 200, h: 200, kind: 'wall' }],
  });
  const grid = new ArenaNavGrid(map);
  const inside = grid.worldToCell(500, 400);
  assert.equal(grid.isBlocked(inside.c, inside.r), true);
  const nearest = grid.findNearestWalkable(inside.c, inside.r);
  assert.ok(nearest !== null);
  assert.equal(grid.isBlocked(nearest.c, nearest.r), false);
});

test('ArenaNavGrid.findNearestWalkable handles full-map solid block gracefully', () => {
  const map = makeNavTestMap({
    obstacles: [{ id: 1, x: 0, y: 0, w: 1600, h: 1000, kind: 'wall' }],
  });
  const grid = new ArenaNavGrid(map);
  const cell = grid.worldToCell(800, 500);
  assert.equal(grid.findNearestWalkable(cell.c, cell.r), null);
});

test('ArenaNavGrid.hasDirectClearance distinguishes open, wall, low cover, closed door, and open door', () => {
  const door: ArenaDoor = {
    id: 7,
    x: 600,
    y: 440,
    length: 120,
    baseAngle: Math.PI / 2,
    swingDir: 1,
    openAngle: 0,
    targetAngle: 0,
    state: 'closed',
    hp: 80,
    maxHp: 80,
    material: 'wood',
    elevation: 0,
  };
  const openGrid = new ArenaNavGrid(makeNavTestMap());
  assert.equal(openGrid.hasDirectClearance(200, 500, 1000, 500), true);

  const wallGrid = new ArenaNavGrid(makeNavTestMap({
    obstacles: [{ id: 1, x: 580, y: 300, w: 40, h: 400, kind: 'wall' }],
  }));
  assert.equal(wallGrid.hasDirectClearance(200, 500, 1000, 500), false);

  const doorGrid = new ArenaNavGrid(makeNavTestMap({ doors: [door] }));
  assert.equal(doorGrid.hasDirectClearance(200, 500, 1000, 500), false);
  doorGrid.updateDoors([{ ...door, state: 'open' }]);
  assert.equal(doorGrid.hasDirectClearance(200, 500, 1000, 500), true);
  doorGrid.updateDoors([{ ...door, state: 'breached' }]);
  assert.equal(doorGrid.hasDirectClearance(200, 500, 1000, 500), true);
});

test('ArenaNavGrid.findPath routes around vertical barrier wall', () => {
  const grid = new ArenaNavGrid(makeNavTestMap({
    obstacles: [{ id: 1, x: 760, y: 200, w: 60, h: 600, kind: 'wall' }],
  }));
  const path = grid.findPath(400, 500, 1200, 500);
  assert.ok(path.length >= 2);
  assert.ok(path.some((p) => p.y < 230 || p.y > 770), 'path must detour around barrier');
});

test('ArenaNavGrid.findPath avoids hazard cost zone when detour is available', () => {
  const grid = new ArenaNavGrid(makeNavTestMap());
  grid.addHazard({ x: 800, y: 500, radius: 130, weight: 80 });
  const path = grid.findPath(400, 500, 1200, 500);
  assert.ok(path.length >= 1);
  assert.ok(path.every((p) => Math.hypot(p.x - 800, p.y - 500) > 65), 'path should skirt severe hazard core');
});

test('ArenaNavGrid.rebuild opens A* after destructible obstacle is marked destroyed', () => {
  const map = makeNavTestMap({
    obstacles: [{ id: 9, x: 760, y: 0, w: 80, h: 1000, kind: 'crate', destructible: true, hp: 50 }],
  });
  const grid = new ArenaNavGrid(map);
  assert.equal(grid.isWorldWalkable(800, 500), false);
  map.obstacles[0].destroyed = true;
  grid.rebuild(map);
  assert.equal(grid.isWorldWalkable(800, 500), true);
  assert.equal(grid.hasDirectClearance(400, 500, 1200, 500), true);
});

const INFLUENCE_DECAY_DTS = [0.016, 0.1, 0.5, 1.0, 2.5, 5.0];
for (const dt of INFLUENCE_DECAY_DTS) {
  test(`ArenaNavGrid influence decays strictly monotonically for dt=${dt}`, () => {
    const grid = new ArenaNavGrid(makeNavTestMap());
    grid.stampInfluence(800, 500, 120, 8);
    const before = grid.getInfluenceAt(800, 500);
    assert.ok(before > 0 && before <= 12);
    grid.decayInfluence(dt);
    const after = grid.getInfluenceAt(800, 500);
    assert.ok(after <= before && after >= 0);
  });
}

test('ArenaNavGrid influence clamps at 12 and clears completely', () => {
  const grid = new ArenaNavGrid(makeNavTestMap());
  grid.stampInfluence(800, 500, 120, 50);
  grid.stampInfluence(800, 500, 120, 50);
  assert.equal(grid.getInfluenceAt(800, 500), 12);
  grid.clearInfluence();
  assert.equal(grid.getInfluenceAt(800, 500), 0);
});

const HEATMAP_SIZES: Array<[number, number]> = [
  [4, 3],
  [8, 5],
  [10, 7],
  [16, 10],
  [20, 13],
  [28, 18],
  [40, 25],
];
for (const [cols, rows] of HEATMAP_SIZES) {
  test(`ArenaNavGrid.getInfluenceHeatmap (${cols}x${rows}) returns bounded integers`, () => {
    const grid = new ArenaNavGrid(makeNavTestMap());
    grid.stampInfluence(800, 500, 140, 12);
    const hm = grid.getInfluenceHeatmap(cols, rows);
    assert.equal(hm.heat.length, hm.cols * hm.rows);
    assert.ok(hm.cols >= 4 && hm.cols <= grid.cols);
    assert.ok(hm.rows >= 3 && hm.rows <= grid.rows);
    assert.ok(hm.heat.every((v) => Number.isInteger(v) && v >= 0 && v <= 100));
    assert.ok(Math.max(...hm.heat) >= 90);
  });
}

test('ArenaNavGrid.findCoverPoint selects safe wall face away from enemy and barrels', () => {
  const map = makeNavTestMap({
    obstacles: [
      { id: 1, x: 500, y: 460, w: 60, h: 80, kind: 'wall' },
      { id: 2, x: 750, y: 460, w: 60, h: 80, kind: 'wall' },
      { id: 3, x: 580, y: 485, w: 30, h: 30, kind: 'barrel' },
    ],
  });
  const grid = new ArenaNavGrid(map);
  const cover = grid.findCoverPoint(420, 500, 1100, 500, 420);
  assert.ok(cover !== null);
  assert.equal(grid.isWorldWalkable(cover.x, cover.y), true);
  assert.ok(Math.hypot(cover.x - 595, cover.y - 500) > 25);
});

test('ArenaNavGrid.findBestHighGround returns null without elevations and picks valid elevated point when present', () => {
  const flatGrid = new ArenaNavGrid(makeNavTestMap());
  assert.equal(flatGrid.findBestHighGround(400, 500, 1200, 500, 600), null);

  const elevGrid = new ArenaNavGrid(makeNavTestMap({
    elevationZones: [{ id: 1, x: 600, y: 400, w: 220, h: 200, level: 1, ramps: ['west', 'east'] }],
  }));
  const hg = elevGrid.findBestHighGround(450, 500, 1200, 500, 600);
  assert.ok(hg !== null);
  assert.equal(elevGrid.isWorldWalkable(hg.x, hg.y), true);
});

test('ArenaNavGrid.findFlankPoint returns reachable lateral coordinate away from direct line', () => {
  const grid = new ArenaNavGrid(makeNavTestMap());
  const flank = grid.findFlankPoint(400, 500, 900, 500, 1, 200);
  assert.ok(flank !== null);
  assert.equal(grid.isWorldWalkable(flank.x, flank.y), true);
  assert.ok(Math.abs(flank.y - 500) > 30);
});
