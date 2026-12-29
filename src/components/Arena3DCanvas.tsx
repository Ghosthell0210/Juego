import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Clapperboard, Compass, Eye, FlipHorizontal2, RotateCcw, Video } from 'lucide-react';
import {
  AI_STATE_LABELS,
  AirstrikeSnapshot,
  ArenaEventSnapshot,
  ArenaMapData,
  DeployableSnapshot,
  DoorSnapshot,
  DroneSnapshot,
  FireZoneSnapshot,
  GraphicsQualitySetting,
  GraphicsQualityTier,
  ProjectileSnapshot,
  RoomPhase,
  SmokeCloudSnapshot,
  SoldierSnapshot,
  SQUAD_ROLE_PATTERN,
  SquadMeta,
  WeatherMode,
} from '../../shared/types.ts';
import {
  afterSoftwareDraw,
  CLIENT_RAMP_RUN_PX,
  createDeployable3D,
  createDrone3D,
  createGrenadeMeshes3D,
  createRadialShadowTexture,
  createSoldier3D,
  createSoldierSharedAssets,
  createStrikeJet3D,
  createStudioRenderer,
  DeployableRig3D,
  detectSoftwareWebGL,
  disposeThreeHierarchy,
  DroneRig3D,
  getClientMapElevationAt,
  resolveGraphicsQuality,
  SoldierRig3D,
  to3DX,
  to3DZ,
  WORLD_SCALE,
} from '../lib/threeModels.ts';
import {
  createArmorSteelPBR,
  createConcreteWallPBR,
  createCyberMetalPBR,
  createGravelGroundTexture,
  createHazardBarrierTexture,
  createIndustrialFloorPBR,
  createMilitaryCratePBR,
  createSandbagPBR,
  createSkyDomeTexture,
  createSoldierIntentSpriteTexture,
  createSoldierPBRBundle,
  createStoneWallPBR,
} from '../lib/pbrTextures.ts';
import {
  applyBlastToRagdoll,
  createSoldierMotionState,
  ObstacleBox3D,
  resetRagdoll,
  SoldierMotionState,
  spawnRagdoll,
  stepRagdollRig,
  updateAliveSoldierPose,
} from '../lib/soldierMotion.ts';
import { soundManager } from '../lib/soundManager.ts';

interface Arena3DCanvasProps {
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
  objectivesRef?: React.MutableRefObject<import('../../shared/types.ts').MatchObjectiveState | null>;
  phase: RoomPhase;
  qualitySetting?: GraphicsQualitySetting;
  onResolvedQuality?: (tier: GraphicsQualityTier) => void;
}

type ArenaCameraView3D = 'orbit' | 'follow' | 'helmet' | 'action' | 'tactical';
const CAMERA_MODE_ORDER: ArenaCameraView3D[] = ['orbit', 'follow', 'helmet', 'action', 'tactical'];

interface PulseEffect3D {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  maxScale: number;
}

const WALL_RAY_ANGLES = [-1.0472, -0.349066, 0.349066, 1.0472];
const MAX_RAY_RANGE = 220;
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _pivotPos = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();

/** Zero-GC ray-slab fraction along segment (ox,oy,oz)->(ex,ey,ez) against expanded AABBs. */
function computeSpringArmClearance(
  ox: number,
  oy: number,
  oz: number,
  ex: number,
  ey: number,
  ez: number,
  obstacles: ObstacleBox3D[],
  destroyedIds: Set<number>,
  halfW: number,
  halfH: number,
  margin = 0.38
): number {
  const dx = ex - ox;
  const dy = ey - oy;
  const dz = ez - oz;
  let bestT = 1.0;

  // Perimeter wall clamp
  const boundX = Math.max(2, halfW - 0.55);
  const boundZ = Math.max(2, halfH - 0.55);
  if (ex > boundX && dx > 1e-4) bestT = Math.min(bestT, (boundX - ox) / dx);
  if (ex < -boundX && dx < -1e-4) bestT = Math.min(bestT, (-boundX - ox) / dx);
  if (ez > boundZ && dz > 1e-4) bestT = Math.min(bestT, (boundZ - oz) / dz);
  if (ez < -boundZ && dz < -1e-4) bestT = Math.min(bestT, (-boundZ - oz) / dz);

  // Active obstacles (expanded by camera lens margin)
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (destroyedIds.has(ob.id)) continue;
    const minX = ob.minX - margin;
    const maxX = ob.maxX + margin;
    const minZ = ob.minZ - margin;
    const maxZ = ob.maxZ + margin;
    const maxY = ob.height + margin;

    let tMin = 0;
    let tMax = bestT;

    if (Math.abs(dx) < 1e-6) {
      if (ox < minX || ox > maxX) continue;
    } else {
      let t1 = (minX - ox) / dx;
      let t2 = (maxX - ox) / dx;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (Math.abs(dy) < 1e-6) {
      if (oy < -0.1 || oy > maxY) continue;
    } else {
      let t1 = (-0.1 - oy) / dy;
      let t2 = (maxY - oy) / dy;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (Math.abs(dz) < 1e-6) {
      if (oz < minZ || oz > maxZ) continue;
    } else {
      let t1 = (minZ - oz) / dz;
      let t2 = (maxZ - oz) / dz;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (tMin > 0.02 && tMin < bestT) {
      bestT = tMin;
    }
  }

  return Math.max(0.24, Math.min(1.0, bestT));
}

export const Arena3DCanvas: React.FC<Arena3DCanvasProps> = ({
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
  objectivesRef,
  phase,
  qualitySetting = 'auto',
  onResolvedQuality,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [camMode, setCamMode] = useState<ArenaCameraView3D>('orbit');
  const [shoulderSide, setShoulderSide] = useState<1 | -1>(1);
  const [contextLost, setContextLost] = useState(false);

  const camModeRef = useRef<ArenaCameraView3D>('orbit');
  const shoulderSideRef = useRef<1 | -1>(1);
  const focusedIdRef = useRef<number>(focusedSoldierId);
  const showSensorsRef = useRef<boolean>(showSensors);
  const showAiDebugRef = useRef<boolean>(showAiDebug);
  const phaseRef = useRef<RoomPhase>(phase);
  const onSelectSoldierRef = useRef(onSelectSoldier);
  const onResolvedQualityRef = useRef(onResolvedQuality);
  const resetCamTriggerRef = useRef(0);

  useEffect(() => {
    camModeRef.current = camMode;
  }, [camMode]);

  useEffect(() => {
    shoulderSideRef.current = shoulderSide;
  }, [shoulderSide]);

  useEffect(() => {
    focusedIdRef.current = focusedSoldierId;
  }, [focusedSoldierId]);

  useEffect(() => {
    showSensorsRef.current = showSensors;
  }, [showSensors]);

  useEffect(() => {
    showAiDebugRef.current = showAiDebug;
  }, [showAiDebug]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    onSelectSoldierRef.current = onSelectSoldier;
  }, [onSelectSoldier]);

  useEffect(() => {
    onResolvedQualityRef.current = onResolvedQuality;
  }, [onResolvedQuality]);

  // Keyboard shortcuts: C = cycle camera mode, Q = swap shoulder in follow mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'c' || e.key === 'C') {
        setCamMode((prev) => {
          const idx = CAMERA_MODE_ORDER.indexOf(prev);
          return CAMERA_MODE_ORDER[(idx + 1) % CAMERA_MODE_ORDER.length];
        });
      } else if (e.key === 'q' || e.key === 'Q') {
        setShoulderSide((prev) => (prev === 1 ? -1 : 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const arenaMapRef = useRef(arenaMap);
  arenaMapRef.current = arenaMap;
  const squadsMetaRef = useRef(squadsMeta);
  squadsMetaRef.current = squadsMeta;

  const sceneVersionKey = useMemo(() => {
    const obsKey = arenaMap.obstacles.map((o) => `${o.id},${o.x},${o.y},${o.w},${o.h}`).join(';');
    const elevKey = (arenaMap.elevationZones ?? [])
      .map((z) => `${z.id},${z.x},${z.y},${z.w},${z.h},${z.elevation}`)
      .join(';');
    const sqKey = squadsMeta.map((s) => `${s.index}:${s.color}`).join(',');
    return `${arenaMap.key}|${arenaMap.seed}|${arenaMap.width}x${arenaMap.height}|${weather}|${qualitySetting}|${obsKey}|${elevKey}|${sqKey}`;
  }, [arenaMap, weather, squadsMeta, qualitySetting]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const arenaMap = arenaMapRef.current;
    const squadsMeta = squadsMetaRef.current;

    const isSoftwareGl = detectSoftwareWebGL();
    const quality = resolveGraphicsQuality(qualitySetting, isSoftwareGl);
    onResolvedQualityRef.current?.(quality.tier);

    const { renderer, envRT, envTex } = createStudioRenderer(container, isSoftwareGl, quality);
    const maxAniso = Math.min(quality.tier === 'low' ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
    const isWet = weather === 'wet';

    // Map-specific atmospheric mood & surface palettes
    const mapAtmosphere =
      arenaMap.key === 'ruins'
        ? {
            sky: isWet ? 0x161b22 : 0x5c4c3b,
            fog: isWet ? 0x191f28 : 0x6b5a47,
            hemiTop: isWet ? 0x8ea4b8 : 0xe8d4b4,
            hemiBot: isWet ? 0x25211c : 0x47392a,
            keyColor: isWet ? 0xc2d2e0 : 0xffd296,
            floorTint: isWet ? 0xa3b1be : 0xcbbba4,
            outerTint: 0x6e604e,
            centerColor: 0xd6b87c,
          }
        : arenaMap.key === 'nexus'
          ? {
              sky: isWet ? 0x09131d : 0x182534,
              fog: isWet ? 0x0b1622 : 0x1a2838,
              hemiTop: 0x7dd3fc,
              hemiBot: 0x0f172a,
              keyColor: isWet ? 0xbae6fd : 0xdbeafe,
              floorTint: isWet ? 0x8ca2ba : 0xa3b8cc,
              outerTint: 0x1d2939,
              centerColor: 0x22d3ee,
            }
          : arenaMap.key === 'compound'
            ? {
                sky: isWet ? 0x101822 : 0x3f474e,
                fog: isWet ? 0x141d29 : 0x4b5358,
                hemiTop: isWet ? 0x94b2cc : 0xd2d7db,
                hemiBot: 0x2d3236,
                keyColor: isWet ? 0xcad8e6 : 0xffe4bd,
                floorTint: isWet ? 0xaab7c4 : 0xd8dce0,
                outerTint: 0x3e4449,
                centerColor: 0xeab308,
              }
            : arenaMap.key === 'bunker'
              ? {
                  sky: isWet ? 0x0e141c : 0x2b323a,
                  fog: isWet ? 0x101822 : 0x323942,
                  hemiTop: isWet ? 0x88a4bd : 0xb5c0ca,
                  hemiBot: 0x24282b,
                  keyColor: isWet ? 0xc2d4e4 : 0xffdeb0,
                  floorTint: isWet ? 0x98a8b8 : 0xc0c6cc,
                  outerTint: 0x353b40,
                  centerColor: 0xf59e0b,
                }
              : {
                  sky: isWet ? 0x101822 : 0x3b444e,
                  fog: isWet ? 0x141d29 : 0x4b5156,
                  hemiTop: isWet ? 0x94b2cc : 0xc7ccd0,
                  hemiBot: isWet ? 0x1b2024 : 0x38362e,
                  keyColor: isWet ? 0xcad8e6 : 0xffdfb0,
                  floorTint: 0xffffff,
                  outerTint: 0xffffff,
                  centerColor: 0xd6b87c,
                };

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(mapAtmosphere.sky);
    scene.fog = new THREE.FogExp2(mapAtmosphere.fog, isWet ? 0.0085 : 0.0044);
    if (envTex) scene.environment = envTex;

    const skyTex = createSkyDomeTexture(isWet);
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(180, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    scene.add(skyDome);

    const camera = new THREE.PerspectiveCamera(
      50,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.2,
      320
    );
    camera.position.set(0, 44, 48);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 2.8;
    controls.maxDistance = 105;
    controls.target.set(0, 0.9, 0);

    // Military-industrial / themed lighting tuned per map + adaptive quality
    const hemi = new THREE.HemisphereLight(mapAtmosphere.hemiTop, mapAtmosphere.hemiBot, isWet ? 0.82 : 1.08);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(mapAtmosphere.keyColor, isWet ? 1.55 : 2.15);
    keyLight.position.set(34, 52, 24);
    if (quality.enableShadows && !isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      keyLight.shadow.camera.left = -48;
      keyLight.shadow.camera.right = 48;
      keyLight.shadow.camera.top = 34;
      keyLight.shadow.camera.bottom = -34;
      keyLight.shadow.camera.near = 8;
      keyLight.shadow.camera.far = 135;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(isWet ? 0x6c8ca8 : 0x9eb2c4, 0.65);
    rimLight.position.set(-36, 22, -28);
    scene.add(rimLight);

    // Procedural PBR Texture Sets
    const floorPBR = createIndustrialFloorPBR(isWet, maxAniso);
    const concretePBR = createConcreteWallPBR(maxAniso, arenaMap.seed + 11);
    const stonePBR = createStoneWallPBR(maxAniso, arenaMap.seed + 17);
    const sandbagPBR = createSandbagPBR(maxAniso, arenaMap.seed + 23);
    const armorPBR = createArmorSteelPBR(maxAniso, arenaMap.seed + 37);
    const cyberPBR = createCyberMetalPBR(maxAniso, arenaMap.seed + 41);
    const cratePBR = createMilitaryCratePBR(maxAniso, arenaMap.seed + 53);
    const gravelTex = createGravelGroundTexture(isWet, maxAniso);
    const hazardTex = createHazardBarrierTexture(maxAniso);
    hazardTex.repeat.set(8, 1);

    // Extended outer terrain
    const outerTerrain = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: mapAtmosphere.outerTint,
        map: gravelTex,
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    outerTerrain.position.y = -0.03;
    outerTerrain.receiveShadow = true;
    scene.add(outerTerrain);

    const arenaW = arenaMap.width * WORLD_SCALE;
    const arenaH = arenaMap.height * WORLD_SCALE;
    const arenaFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(arenaW, arenaH).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: mapAtmosphere.floorTint,
        map: floorPBR.map,
        bumpMap: floorPBR.bumpMap,
        bumpScale: 0.04,
        roughnessMap: floorPBR.roughnessMap,
        roughness: isWet ? 0.65 : 0.92,
        metalness: isWet ? 0.14 : 0.05,
      })
    );
    arenaFloor.receiveShadow = true;
    scene.add(arenaFloor);

    // Subtle painted tactical helipad / central stencil ring
    const centerRing = new THREE.Mesh(
      new THREE.RingGeometry(5.9, 6.25, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: mapAtmosphere.centerColor,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
      })
    );
    centerRing.position.y = 0.015;
    scene.add(centerRing);

    // Perimeter Jersey barriers with hazard chevron stripes
    const perimMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      bumpMap: concretePBR.bumpMap,
      bumpScale: 0.04,
      roughness: 0.85,
      metalness: 0.08,
    });
    const steelCapMat = new THREE.MeshStandardMaterial({
      color: 0x3b4148,
      roughness: 0.5,
      metalness: 0.62,
    });
    const wallSpecs: [number, number, number, number][] = [
      [0, -arenaH * 0.5 - 0.35, arenaW + 1.4, 0.7],
      [0, arenaH * 0.5 + 0.35, arenaW + 1.4, 0.7],
      [-arenaW * 0.5 - 0.35, 0, 0.7, arenaH + 1.4],
      [arenaW * 0.5 + 0.35, 0, 0.7, arenaH + 1.4],
    ];
    for (const [wx, wz, ww, wd] of wallSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 1.55, wd), perimMat);
      m.position.set(wx, 0.775, wz);
      m.castShadow = true;
      m.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.14, wd * 0.86), steelCapMat);
      cap.position.set(wx, 1.62, wz);
      scene.add(m, cap);
    }

    // Surrounding military-industrial compound props (floodlight towers, hangars, fuel silos)
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff1d0,
      emissive: 0xffd28a,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x2f353b, roughness: 0.58, metalness: 0.65 });
    const cornerOffsets: [number, number][] = [
      [-arenaW * 0.5 - 3.6, -arenaH * 0.5 - 3.6],
      [arenaW * 0.5 + 3.6, -arenaH * 0.5 - 3.6],
      [-arenaW * 0.5 - 3.6, arenaH * 0.5 + 3.6],
      [arenaW * 0.5 + 3.6, arenaH * 0.5 + 3.6],
    ];
    for (let ci = 0; ci < cornerOffsets.length; ci++) {
      const [tx, tz] = cornerOffsets[ci];
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.45, 11.5, 0.45), towerMat);
      mast.position.set(tx, 5.75, tz);
      mast.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 0.9), towerMat);
      head.position.set(tx, 11.5, tz);
      head.lookAt(0, 0, 0);
      const bulb = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.42), lampMat);
      bulb.position.set(0, 0, 0.47);
      head.add(bulb);
      scene.add(mast, head);
      if (ci < quality.cornerLightCount) {
        const pl = new THREE.PointLight(
          arenaMap.key === 'nexus' ? 0x7dd3fc : isWet ? 0xffe4bd : 0xffd79e,
          isWet ? 18 : 12,
          34,
          1.8
        );
        pl.position.set(tx * 0.88, 10.6, tz * 0.88);
        scene.add(pl);
      }
    }

    const siloMat = new THREE.MeshStandardMaterial({
      color: 0x454b52,
      roughness: 0.62,
      metalness: 0.45,
    });
    const hangarMat = new THREE.MeshStandardMaterial({
      color: 0x383e42,
      roughness: 0.78,
      metalness: 0.25,
    });
    const bgStructures: [number, number, number, number, number, 'box' | 'cyl'][] = [
      [-arenaW * 0.5 - 16, -arenaH * 0.28, 12, 8.5, 22, 'box'],
      [arenaW * 0.5 + 16, -arenaH * 0.2, 14, 7.2, 18, 'box'],
      [-arenaW * 0.34, -arenaH * 0.5 - 14, 3.6, 11, 3.6, 'cyl'],
      [-arenaW * 0.2, -arenaH * 0.5 - 14, 3.6, 9.5, 3.6, 'cyl'],
      [arenaW * 0.32, -arenaH * 0.5 - 15, 22, 6.8, 11, 'box'],
      [arenaW * 0.5 + 14, arenaH * 0.35, 3.2, 9.2, 3.2, 'cyl'],
    ];
    for (const [bx, bz, bw, bh, bd, shape] of bgStructures) {
      const m = new THREE.Mesh(
        shape === 'cyl'
          ? new THREE.CylinderGeometry(bw, bw, bh, 16)
          : new THREE.BoxGeometry(bw, bh, bd),
        shape === 'cyl' ? siloMat : hangarMat
      );
      m.position.set(bx, bh * 0.5, bz);
      m.receiveShadow = true;
      scene.add(m);
    }

    // 3D Obstacles with PBR materials (concrete, stone, metal, cyber, sandbag)
    const concreteMat = new THREE.MeshStandardMaterial({
      map: concretePBR.map,
      bumpMap: concretePBR.bumpMap,
      bumpScale: 0.06,
      roughness: 0.88,
      metalness: 0.06,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      map: stonePBR.map,
      bumpMap: stonePBR.bumpMap,
      bumpScale: 0.09,
      roughness: 0.92,
      metalness: 0.04,
    });
    const cyberMat = new THREE.MeshStandardMaterial({
      map: cyberPBR.map,
      bumpMap: cyberPBR.bumpMap,
      bumpScale: 0.05,
      emissive: 0x064e63,
      emissiveIntensity: 0.42,
      roughness: 0.34,
      metalness: 0.78,
    });
    const concreteCapMat = new THREE.MeshStandardMaterial({ color: 0x484e54, roughness: 0.82, metalness: 0.14 });
    const sandbagMat = new THREE.MeshStandardMaterial({
      map: sandbagPBR.map,
      bumpMap: sandbagPBR.bumpMap,
      bumpScale: 0.11,
      roughness: 0.96,
      metalness: 0.02,
    });
    const coverStripMat = new THREE.MeshStandardMaterial({
      color: arenaMap.key === 'nexus' ? 0x22d3ee : 0xc28b24,
      emissive: arenaMap.key === 'nexus' ? 0x0891b2 : 0x000000,
      emissiveIntensity: arenaMap.key === 'nexus' ? 0.55 : 0,
      roughness: 0.65,
      metalness: 0.18,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      map: armorPBR.map,
      bumpMap: armorPBR.bumpMap,
      bumpScale: 0.08,
      roughness: 0.48,
      metalness: 0.68,
    });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x9b221e, roughness: 0.42, metalness: 0.55 });
    const barrelBandMat = new THREE.MeshStandardMaterial({ color: 0xd9a124, roughness: 0.48, metalness: 0.25 });
    const crateMat = new THREE.MeshStandardMaterial({
      map: cratePBR.map,
      bumpMap: cratePBR.bumpMap,
      bumpScale: 0.07,
      roughness: 0.84,
      metalness: 0.1,
    });
    const crateTrimMat = new THREE.MeshStandardMaterial({ color: 0x3b4032, roughness: 0.72, metalness: 0.28 });

    // Raised Elevation Zones (bunker roofs, catwalks, ruin ledges, dais) + Sloped Ramp Wedges
    const platformMat =
      arenaMap.key === 'ruins'
        ? stoneMat
        : arenaMap.key === 'nexus'
          ? cyberMat
          : arenaMap.key === 'compound'
            ? pillarMat
            : concreteMat;
    const rampDeckMat = new THREE.MeshStandardMaterial({
      color: arenaMap.key === 'nexus' ? 0x164e63 : 0x3b424c,
      roughness: 0.72,
      metalness: 0.35,
    });
    const buildRampWedge = (
      cx: number,
      cz: number,
      widthX: number,
      depthZ: number,
      heightY: number,
      side: 'n' | 's' | 'e' | 'w'
    ) => {
      const len = side === 'n' || side === 's' ? depthZ : widthX;
      const span = side === 'n' || side === 's' ? widthX : depthZ;
      const shape = new THREE.Shape();
      shape.moveTo(-len * 0.5, 0);
      shape.lineTo(len * 0.5, 0);
      shape.lineTo(len * 0.5, heightY);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false });
      geo.translate(0, 0, -span * 0.5);
      const mesh = new THREE.Mesh(geo, rampDeckMat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      if (side === 'w') {
        // rises from -X (ground) to +X (platform)
      } else if (side === 'e') {
        mesh.rotation.y = Math.PI;
      } else if (side === 'n') {
        mesh.rotation.y = -Math.PI * 0.5;
      } else {
        mesh.rotation.y = Math.PI * 0.5;
      }
      mesh.position.set(cx, 0, cz);
      scene.add(mesh);
    };

    for (const ez of arenaMap.elevationZones ?? []) {
      const rampRun = CLIENT_RAMP_RUN_PX;
      const hasW = ez.rampSides.includes('w');
      const hasE = ez.rampSides.includes('e');
      const hasN = ez.rampSides.includes('n');
      const hasS = ez.rampSides.includes('s');
      const flatX = ez.x + (hasW ? rampRun : 0);
      const flatY = ez.y + (hasN ? rampRun : 0);
      const flatW = Math.max(24, ez.w - (hasW ? rampRun : 0) - (hasE ? rampRun : 0));
      const flatH = Math.max(24, ez.h - (hasN ? rampRun : 0) - (hasS ? rampRun : 0));
      const hY = ez.elevation * WORLD_SCALE;

      const deckW = flatW * WORLD_SCALE;
      const deckD = flatH * WORLD_SCALE;
      const deckX = to3DX(flatX + flatW * 0.5, arenaMap.width);
      const deckZ = to3DZ(flatY + flatH * 0.5, arenaMap.height);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, hY, deckD), platformMat);
      deck.position.set(deckX, hY * 0.5, deckZ);
      deck.receiveShadow = true;
      deck.castShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(deckW + 0.08, 0.08, deckD + 0.08), coverStripMat);
      trim.position.set(deckX, hY - 0.03, deckZ);
      scene.add(deck, trim);

      const rW = rampRun * WORLD_SCALE;
      if (hasW) {
        buildRampWedge(
          to3DX(ez.x + rampRun * 0.5, arenaMap.width),
          deckZ,
          rW,
          deckD,
          hY,
          'w'
        );
      }
      if (hasE) {
        buildRampWedge(
          to3DX(ez.x + ez.w - rampRun * 0.5, arenaMap.width),
          deckZ,
          rW,
          deckD,
          hY,
          'e'
        );
      }
      if (hasN) {
        buildRampWedge(
          deckX,
          to3DZ(ez.y + rampRun * 0.5, arenaMap.height),
          deckW,
          rW,
          hY,
          'n'
        );
      }
      if (hasS) {
        buildRampWedge(
          deckX,
          to3DZ(ez.y + ez.h - rampRun * 0.5, arenaMap.height),
          deckW,
          rW,
          hY,
          's'
        );
      }
    }

    // Tactical decorative props (skipped on low quality tier for mobile performance)
    if (quality.renderProps && arenaMap.props) {
      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x2f4f2f, roughness: 0.92, metalness: 0.02 });
      const glowCyanMat = new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x22d3ee,
        emissiveIntensity: 1.25,
        roughness: 0.25,
      });
      for (const pr of arenaMap.props) {
        const px = to3DX(pr.x + pr.w * 0.5, arenaMap.width);
        const pz = to3DZ(pr.y + pr.h * 0.5, arenaMap.height);
        const py = (pr.z ?? getClientMapElevationAt(arenaMap, pr.x + pr.w * 0.5, pr.y + pr.h * 0.5)) * WORLD_SCALE;
        const pw = pr.w * WORLD_SCALE;
        const pd = pr.h * WORLD_SCALE;
        if (pr.kind === 'antenna') {
          const base = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.7, 0.3, pd * 0.7), steelCapMat);
          base.position.set(px, py + 0.15, pz);
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 2.8, 8), concreteCapMat);
          mast.position.set(px, py + 1.55, pz);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), glowCyanMat);
          tip.position.set(px, py + 2.95, pz);
          scene.add(base, mast, tip);
        } else if (pr.kind === 'vent') {
          const vent = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.55, pd), steelCapMat);
          vent.position.set(px, py + 0.275, pz);
          vent.castShadow = true;
          scene.add(vent);
        } else if (pr.kind === 'rubble') {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(Math.max(pw, pd) * 0.38, 0), stoneMat);
          rock.position.set(px, py + 0.22, pz);
          rock.scale.set(1.2, 0.55, 1.0);
          rock.rotation.y = pr.id * 1.1;
          scene.add(rock);
        } else if (pr.kind === 'foliage') {
          const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(Math.max(pw, pd) * 0.42, 1), foliageMat);
          bush.position.set(px, py + 0.32, pz);
          bush.scale.set(1.1, 0.72, 1.1);
          scene.add(bush);
        } else if (pr.kind === 'conduit') {
          const pylon = new THREE.Mesh(new THREE.BoxGeometry(pw, 1.85, pd), cyberMat);
          pylon.position.set(px, py + 0.92, pz);
          const core = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.6, 1.4, pd * 0.6), glowCyanMat);
          core.position.set(px, py + 0.95, pz);
          scene.add(pylon, core);
        } else {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 8), steelCapMat);
          post.position.set(px, py + 1.1, pz);
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.18, 0.28), lampMat);
          head.position.set(px, py + 2.2, pz);
          scene.add(post, head);
        }
      }
    }

    const obstacleMeshes = new Map<number, THREE.Object3D[]>();
    const obstacleBoxes3D: ObstacleBox3D[] = [];
    const arenaHalfW = arenaW * 0.5;
    const arenaHalfH = arenaH * 0.5;

    for (const ob of arenaMap.obstacles) {
      const ow = ob.w * WORLD_SCALE;
      const od = ob.h * WORLD_SCALE;
      const ox = to3DX(ob.x + ob.w * 0.5, arenaMap.width);
      const oz = to3DZ(ob.y + ob.h * 0.5, arenaMap.height);
      const baseY = (ob.elevation ?? 0) * WORLD_SCALE;
      const parts: THREE.Object3D[] = [];
      let obHeight = 1.5;

      const wallMat =
        ob.material === 'stone'
          ? stoneMat
          : ob.material === 'cyber'
            ? cyberMat
            : ob.material === 'metal'
              ? pillarMat
              : concreteMat;
      const coverMat =
        ob.material === 'stone'
          ? stoneMat
          : ob.material === 'cyber'
            ? cyberMat
            : ob.material === 'concrete'
              ? concreteMat
              : sandbagMat;

      if (ob.kind === 'wall') {
        const h = 2.4;
        obHeight = baseY + h + 0.18;
        const base = new THREE.Mesh(new THREE.BoxGeometry(ow, h, od), wallMat);
        base.position.set(ox, baseY + h * 0.5, oz);
        base.castShadow = true;
        base.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.14, 0.18, od + 0.14), concreteCapMat);
        cap.position.set(ox, baseY + h + 0.09, oz);
        cap.castShadow = true;
        scene.add(base, cap);
        parts.push(base, cap);
      } else if (ob.kind === 'cover') {
        const h = 0.98;
        obHeight = baseY + h + 0.1;
        const base = new THREE.Mesh(new THREE.BoxGeometry(ow, h, od), coverMat);
        base.position.set(ox, baseY + h * 0.5, oz);
        base.castShadow = true;
        base.receiveShadow = true;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(ow * 0.92, 0.1, od * 0.92), coverStripMat);
        strip.position.set(ox, baseY + h + 0.05, oz);
        scene.add(base, strip);
        parts.push(base, strip);
      } else if (ob.kind === 'barrel') {
        const rad = Math.min(ow, od) * 0.5;
        const h = 1.25;
        obHeight = baseY + h;
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, h, 14), barrelMat);
        drum.position.set(ox, baseY + h * 0.5, oz);
        drum.castShadow = true;
        drum.receiveShadow = true;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.03, rad * 1.03, 0.22, 14), barrelBandMat);
        band.position.set(ox, baseY + h * 0.55, oz);
        scene.add(drum, band);
        parts.push(drum, band);
      } else if (ob.kind === 'crate') {
        const h = Math.max(1.05, Math.min(1.5, Math.min(ow, od) * 0.72));
        obHeight = baseY + h + 0.06;
        const box = new THREE.Mesh(new THREE.BoxGeometry(ow, h, od), crateMat);
        box.position.set(ox, baseY + h * 0.5, oz);
        box.castShadow = true;
        box.receiveShadow = true;
        const lid = new THREE.Mesh(new THREE.BoxGeometry(ow * 1.03, 0.12, od * 1.03), crateTrimMat);
        lid.position.set(ox, baseY + h - 0.04, oz);
        scene.add(box, lid);
        parts.push(box, lid);
      } else {
        const h = 2.9;
        obHeight = baseY + h + 0.24;
        const base = new THREE.Mesh(new THREE.BoxGeometry(ow, h, od), ob.material === 'cyber' ? cyberMat : pillarMat);
        base.position.set(ox, baseY + h * 0.5, oz);
        base.castShadow = true;
        base.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(ow * 0.78, 0.24, od * 0.78), steelCapMat);
        cap.position.set(ox, baseY + h + 0.12, oz);
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(ow * 0.4, 0.08, od * 0.4), coverStripMat);
        beacon.position.set(ox, baseY + h + 0.28, oz);
        scene.add(base, cap, beacon);
        parts.push(base, cap, beacon);
      }
      obstacleMeshes.set(ob.id, parts);
      obstacleBoxes3D.push({
        id: ob.id,
        minX: ox - ow * 0.5,
        maxX: ox + ow * 0.5,
        minZ: oz - od * 0.5,
        maxZ: oz + od * 0.5,
        height: obHeight,
      });
    }

    // Hinged CQB 3D doors
    const doorRigs = new Map<
      number,
      {
        pivot: THREE.Group;
        leaf: THREE.Mesh;
        splinter: THREE.Mesh;
        baseAngle: number;
        swingDir: 1 | -1;
        curOpenAngle: number;
      }
    >();
    const woodDoorMat = new THREE.MeshStandardMaterial({
      color: 0x92400e,
      roughness: 0.78,
      metalness: 0.08,
    });
    const steelDoorMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.44,
      metalness: 0.68,
    });
    const doorTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.55,
      metalness: 0.5,
    });
    for (const d of arenaMap.doors ?? []) {
      const len = d.length * WORLD_SCALE;
      const h = 2.45;
      const pivot = new THREE.Group();
      pivot.position.set(
        to3DX(d.x, arenaMap.width),
        d.elevation * WORLD_SCALE,
        to3DZ(d.y, arenaMap.height)
      );
      pivot.rotation.y = -d.baseAngle;

      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(len, h, 0.14),
        d.material === 'steel' ? steelDoorMat : woodDoorMat
      );
      leaf.position.set(len * 0.5, h * 0.5, 0);
      leaf.castShadow = true;
      leaf.receiveShadow = true;

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.24), doorTrimMat);
      handle.position.set(len * 0.85, 1.05, 0);
      leaf.add(handle);

      const splinter = new THREE.Mesh(
        new THREE.BoxGeometry(len * 0.28, h * 0.75, 0.12),
        d.material === 'steel' ? steelDoorMat : woodDoorMat
      );
      splinter.position.set(len * 0.14, h * 0.37, 0);
      splinter.rotation.z = 0.22;
      splinter.visible = false;

      pivot.add(leaf, splinter);
      scene.add(pivot);
      doorRigs.set(d.id, {
        pivot,
        leaf,
        splinter,
        baseAngle: d.baseAngle,
        swingDir: d.swingDir,
        curOpenAngle: d.openAngle,
      });
    }

    // Interior CQB roof slabs (auto-cutaway in overhead/orbit, solid in Helmet POV)
    const roofMaterials: THREE.MeshStandardMaterial[] = [];
    for (const rz of arenaMap.roofZones ?? []) {
      const rw = rz.w * WORLD_SCALE;
      const rd = rz.h * WORLD_SCALE;
      const rh = Math.max(3.6, rz.height * WORLD_SCALE);
      const rMat = new THREE.MeshStandardMaterial({
        color:
          rz.material === 'cyber'
            ? 0x0f172a
            : rz.material === 'metal'
              ? 0x1e293b
              : 0x262930,
        roughness: 0.86,
        metalness: rz.material === 'metal' || rz.material === 'cyber' ? 0.35 : 0.06,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
      });
      roofMaterials.push(rMat);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.22, rd), rMat);
      roof.position.set(
        to3DX(rz.x + rz.w * 0.5, arenaMap.width),
        rh,
        to3DZ(rz.y + rz.h * 0.5, arenaMap.height)
      );
      scene.add(roof);
    }

    // Sudden Death closing zone barrier cylinder + ground ring
    const zoneWallMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const zoneWall = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 5.5, 48, 1, true),
      zoneWallMat
    );
    zoneWall.position.y = 2.75;
    zoneWall.visible = false;
    scene.add(zoneWall);

    // Objective markers (Domination capture zones A/B/C & Demolition bomb sites/beacon)
    const zoneRings3D: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.88, 1.0, 36),
        new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.08;
      m.visible = false;
      scene.add(m);
      zoneRings3D.push(m);
    }
    const bombBeaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 });
    const bombBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.2, 16), bombBeaconMat);
    bombBeacon.position.y = 1.1;
    bombBeacon.visible = false;
    scene.add(bombBeacon);

    // Dynamic Sculpted Special Forces Soldier 3D Rigs (10..30 soldiers for 2..6 squads)
    const soldierCount = Math.max(
      10,
      Math.min(30, (arenaMap.teamCount ?? squadsMeta.length ?? 3) * 5)
    );
    const shadowTex = createRadialShadowTexture();
    const soldierPBR = createSoldierPBRBundle(maxAniso);
    const soldierShared = createSoldierSharedAssets(soldierPBR);
    const soldierRigs: SoldierRig3D[] = [];
    for (let id = 0; id < soldierCount; id++) {
      const team = Math.floor(id / 5);
      const role = SQUAD_ROLE_PATTERN[id % 5] ?? 'assault';
      const sq = squadsMeta[team] || squadsMeta[0];
      const rig = createSoldier3D(id, team, role, sq, shadowTex, isWet, soldierPBR, soldierShared);
      scene.add(rig.root);
      soldierRigs.push(rig);
    }

    // Sensor ray lines for focused soldier
    const sensorPositions = new Float32Array(4 * 2 * 3);
    const sensorGeo = new THREE.BufferGeometry();
    sensorGeo.setAttribute('position', new THREE.BufferAttribute(sensorPositions, 3));
    const sensorLine = new THREE.LineSegments(
      sensorGeo,
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.78 })
    );
    scene.add(sensorLine);

    // Optional A* path overlay (up to soldierCount * 6 segments * 2 verts * 3 floats)
    const MAX_PATH_SEGS = soldierCount * 6;
    const aiPathPositions = new Float32Array(MAX_PATH_SEGS * 2 * 3);
    const aiPathColors = new Float32Array(MAX_PATH_SEGS * 2 * 3);
    const aiPathGeo = new THREE.BufferGeometry();
    aiPathGeo.setAttribute('position', new THREE.BufferAttribute(aiPathPositions, 3));
    aiPathGeo.setAttribute('color', new THREE.BufferAttribute(aiPathColors, 3));
    aiPathGeo.setDrawRange(0, 0);
    const aiPathLines = new THREE.LineSegments(
      aiPathGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.86, depthTest: false })
    );
    aiPathLines.renderOrder = 10;
    aiPathLines.visible = false;
    scene.add(aiPathLines);
    const squadColors3D = squadsMeta.map((sq) => new THREE.Color(sq.color));

    // Realistic Ballistic Projectile Pool (FMJ Copper Bullet Core + Air-Wake + 3D Spinning Grenades w/ Ground Shadows)
    const projGroup = new THREE.Group();
    scene.add(projGroup);
    const bulletSlugGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.022, 0.015),
        new THREE.Vector2(0.024, 0.075),
        new THREE.Vector2(0.016, 0.125),
        new THREE.Vector2(0.0, 0.165),
      ],
      8
    );
    bulletSlugGeo.rotateZ(-Math.PI / 2);
    const tracerWakeGeo = new THREE.CylinderGeometry(0.004, 0.018, 1.0, 6);
    tracerWakeGeo.rotateZ(-Math.PI / 2);
    tracerWakeGeo.translate(-0.52, 0, 0);
    const grenadeShadowGeo = new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2);
    const grenadeTemplates = createGrenadeMeshes3D();

    const copperBulletMat = new THREE.MeshStandardMaterial({
      color: 0xe0913c,
      emissive: 0x6b3a0c,
      emissiveIntensity: 0.35,
      metalness: 0.88,
      roughness: 0.24,
    });
    const wakeBulletMat = new THREE.MeshBasicMaterial({
      color: 0xffd28a,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wakeSniperMat = new THREE.MeshBasicMaterial({
      color: 0xffe9b5,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const grenadeShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    const projPool: {
      root: THREE.Group;
      core: THREE.Mesh;
      wake: THREE.Mesh;
      grenadeWrap: THREE.Group;
      fragGroup: THREE.Group;
      empGroup: THREE.Group;
      smokeGroup: THREE.Group;
      flashGroup: THREE.Group;
      gShadow: THREE.Mesh;
      spinX: number;
      spinY: number;
      spinZ: number;
      trackedId: number;
      prevVz: number;
      prevVx: number;
      prevVy: number;
      spinDecay: number;
    }[] = [];
    for (let i = 0; i < 72; i++) {
      const root = new THREE.Group();
      const core = new THREE.Mesh(bulletSlugGeo, copperBulletMat);
      const wake = new THREE.Mesh(tracerWakeGeo, wakeBulletMat);
      const grenadeWrap = new THREE.Group();
      const gBuilt = grenadeTemplates.buildGrenadeSlot();
      grenadeWrap.add(gBuilt.fragGroup, gBuilt.empGroup, gBuilt.smokeGroup, gBuilt.flashGroup);
      grenadeWrap.visible = false;
      const gShadow = new THREE.Mesh(grenadeShadowGeo, grenadeShadowMat);
      gShadow.visible = false;
      root.add(core, wake, grenadeWrap);
      root.visible = false;
      projGroup.add(root, gShadow);
      projPool.push({
        root,
        core,
        wake,
        grenadeWrap,
        fragGroup: gBuilt.fragGroup,
        empGroup: gBuilt.empGroup,
        smokeGroup: gBuilt.smokeGroup,
        flashGroup: gBuilt.flashGroup,
        gShadow,
        spinX: 0,
        spinY: 0,
        spinZ: 0,
        trackedId: -1,
        prevVz: 0,
        prevVx: 0,
        prevVy: 0,
        spinDecay: 1,
      });
    }

    // Pooled gunpowder muzzle smoke puffs (non-laser firearm firing smoke)
    const gunSmokeGeo = new THREE.SphereGeometry(0.14, 8, 6);
    const gunSmokePool: {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      vx: number;
      vy: number;
      vz: number;
      life: number;
      maxLife: number;
    }[] = [];
    for (let i = 0; i < 68; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x9ca3af,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(gunSmokeGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      gunSmokePool.push({ mesh, mat, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.55 });
    }
    let gunSmokeCursor = 0;
    const lastSmokeAt = new Float64Array(soldierCount);

    // 3D Killstreak Drones Pool
    const dronePool: DroneRig3D[] = [];
    for (let i = 0; i < 12; i++) {
      const drig = createDrone3D(shadowTex);
      drig.root.visible = false;
      scene.add(drig.root);
      dronePool.push(drig);
    }

    // 3D Tactical Deployables Pool (Sentry Turret, Supply Drop, EMP Jammer)
    const deployablePool: DeployableRig3D[] = [];
    for (let i = 0; i < 12; i++) {
      const dprig = createDeployable3D();
      dprig.root.visible = false;
      scene.add(dprig.root);
      deployablePool.push(dprig);
    }

    // 3D Tactical Airstrikes Pool (warning corridor + overhead jet)
    const airstrikeLaneGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const airstrikePool: {
      lane: THREE.Mesh;
      laneMat: THREE.MeshBasicMaterial;
      jet: { root: THREE.Group; teamMat: THREE.MeshStandardMaterial };
    }[] = [];
    for (let i = 0; i < 4; i++) {
      const laneMat = new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const lane = new THREE.Mesh(airstrikeLaneGeo, laneMat);
      lane.position.y = 0.04;
      lane.visible = false;
      scene.add(lane);

      const jet = createStrikeJet3D();
      jet.root.visible = false;
      scene.add(jet.root);
      airstrikePool.push({ lane, laneMat, jet });
    }

    // 3D Napalm Fire Zones Pool (staggered Y to prevent Z-fighting)
    const fireZoneGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    const fireZonePool: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(fireZoneGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      fireZonePool.push({ mesh, mat });
    }

    // 3D Tactical Smoke Cloud Pool
    const smokeGroup = new THREE.Group();
    scene.add(smokeGroup);
    const smokeCloudGeo = new THREE.SphereGeometry(1, 18, 12);
    const smokePool: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(smokeCloudGeo, mat);
      mesh.visible = false;
      smokeGroup.add(mesh);
      smokePool.push({ mesh, mat });
    }

    // Visual Pulse Effects Pool + Grounded Scorch Decals + Debris Burst Pool
    const expGeo = new THREE.SphereGeometry(1, 16, 12);
    const ringPulseGeo = new THREE.RingGeometry(0.84, 1, 32).rotateX(-Math.PI / 2);
    const pulsePool: PulseEffect3D[] = [];
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfb923c,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringPulseGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      pulsePool.push({ mesh, mat, active: false, life: 0, maxLife: 0.42, maxScale: 1.5 });
    }
    let pulseCursor = 0;

    const scorchGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    const scorchMat = new THREE.MeshBasicMaterial({
      color: 0x101113,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const scorchPool: THREE.Mesh[] = [];
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(scorchGeo, scorchMat);
      m.position.y = 0.018;
      m.visible = false;
      scene.add(m);
      scorchPool.push(m);
    }
    let scorchCursor = 0;

    const debrisGeo = new THREE.BoxGeometry(0.18, 0.14, 0.18);
    const debrisMat = new THREE.MeshStandardMaterial({ color: 0x3f3c37, roughness: 0.88, metalness: 0.15 });
    const debrisPool: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number }[] = [];
    for (let i = 0; i < 72; i++) {
      const m = new THREE.Mesh(debrisGeo, debrisMat);
      m.visible = false;
      scene.add(m);
      debrisPool.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    let debrisCursor = 0;

    // Pooled ejected brass shell casings (realistic parabolic arc + concrete bounce)
    const casingGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.085, 6);
    casingGeo.rotateZ(Math.PI * 0.5);
    const casingMat = new THREE.MeshStandardMaterial({ color: 0xd9a841, roughness: 0.28, metalness: 0.88 });
    const casingPool: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; wx: number; wz: number; life: number }[] = [];
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(casingGeo, casingMat);
      m.visible = false;
      scene.add(m);
      casingPool.push({ mesh: m, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0, life: 0 });
    }
    let casingCursor = 0;
    const lastCasingAt = new Float64Array(soldierCount);

    // Pooled metallic/concrete impact sparks
    const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.14);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    const sparkPool: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number }[] = [];
    for (let i = 0; i < 72; i++) {
      const m = new THREE.Mesh(sparkGeo, sparkMat);
      m.visible = false;
      scene.add(m);
      sparkPool.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    let sparkCursor = 0;
    const emitSparks = (x: number, y: number, z: number, nx: number, nz: number, count: number) => {
      for (let k = 0; k < count; k++) {
        const sp = sparkPool[sparkCursor];
        sparkCursor = (sparkCursor + 1) % sparkPool.length;
        const spreadX = (Math.random() - 0.5) * 4.2;
        const spreadZ = (Math.random() - 0.5) * 4.2;
        sp.mesh.position.set(x, y, z);
        sp.mesh.visible = true;
        sp.vx = nx * (2.5 + Math.random() * 4.5) + spreadX;
        sp.vy = 1.8 + Math.random() * 3.8;
        sp.vz = nz * (2.5 + Math.random() * 4.5) + spreadZ;
        sp.life = 0.22 + Math.random() * 0.22;
      }
    };

    // Pooled dynamic explosion flash lights (medium/high tiers only)
    const expFlashLights: { light: THREE.PointLight; life: number; maxLife: number }[] = [];
    const expLightCount = quality.tier === 'low' ? 0 : 2;
    for (let i = 0; i < expLightCount; i++) {
      const pl = new THREE.PointLight(0xff9f43, 0, 24, 1.8);
      pl.visible = false;
      scene.add(pl);
      expFlashLights.push({ light: pl, life: 0, maxLife: 0.35 });
    }
    let expFlashCursor = 0;

    // Rain in storm weather (scaled by graphics quality tier)
    let rainPoints: THREE.Points | null = null;
    if (isWet) {
      const count = quality.rainCount;
      const rPos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        rPos[i * 3] = (Math.random() - 0.5) * 90;
        rPos[i * 3 + 1] = Math.random() * 24;
        rPos[i * 3 + 2] = (Math.random() - 0.5) * 60;
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      rainPoints = new THREE.Points(
        rGeo,
        new THREE.PointsMaterial({ color: 0x93c5fd, size: 0.16, transparent: true, opacity: 0.45 })
      );
      scene.add(rainPoints);
    }

    // Raycaster for clicking soldiers
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const hitboxes = soldierRigs.map((r) => r.hitbox);
    let pointerDownX = 0;
    let pointerDownY = 0;

    const onPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dragDist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects(hitboxes, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.entityId;
        if (typeof id === 'number') onSelectSoldierRef.current(id);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObs = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObs.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const soldierInterp = new Map<number, SoldierMotionState>();
    let lastBlastX = 0;
    let lastBlastZ = 0;
    let lastBlastRad = 0;
    let lastBlastTime = -999;
    let actionFocusX = 0;
    let actionFocusZ = 0;
    let actionFocusTime = -999;
    let camTrauma = 0;
    let armFraction = 1.0;
    let shoulderSmooth: number = shoulderSideRef.current;
    let lastProcessedSeq = 0;
    let lastDestroyedLen = -1;
    let lastDestroyedTail = -1;
    const destroyedLookup = new Set<number>();
    let lastResetSeen = resetCamTriggerRef.current;
    let prevCamMode: ArenaCameraView3D | null = null;
    let prevFollowTargetId = -1;
    let lastTime = performance.now();
    let frameId = 0;
    let disposed = false;

    const tick = () => {
      frameId = 0;
      if (disposed || document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (resetCamTriggerRef.current !== lastResetSeen) {
        lastResetSeen = resetCamTriggerRef.current;
        camera.position.set(0, 44, 48);
        controls.target.set(0, 0.8, 0);
        controls.update();
      }

      const soldiers = soldiersRef.current;
      for (let i = 0; i < soldierRigs.length; i++) {
        soldierRigs[i].root.visible = i < soldiers.length;
      }
      for (let i = 0; i < soldiers.length && i < soldierRigs.length; i++) {
        const s = soldiers[i];
        const rig = soldierRigs[i];
        if (s.weaponId && rig.weaponId !== s.weaponId) {
          rig.syncWeapon(s.weaponId);
        }
        const tx = to3DX(s.x, arenaMap.width);
        const tz = to3DZ(s.y, arenaMap.height);
        const terrainZ = getClientMapElevationAt(arenaMap, s.x, s.y);
        const terrainY = terrainZ * WORLD_SCALE;

        let st = soldierInterp.get(s.id);
        const respawned = st && !st.alive && s.alive;
        if (!st || Math.hypot(tx - st.x, tz - st.z) > 6) {
          if (st?.ragdoll) {
            resetRagdoll(rig, st);
          }
          st = createSoldierMotionState(tx, tz, s.angle, s.crouching, s.hp, s.alive);
          soldierInterp.set(s.id, st);
        } else if (phaseRef.current === 'LOBBY') {
          if (st.ragdoll) {
            resetRagdoll(rig, st);
          }
          st.x = THREE.MathUtils.damp(st.x, tx, 22, dt);
          st.z = THREE.MathUtils.damp(st.z, tz, 22, dt);
          let lobbyDiff = s.angle - st.angle;
          while (lobbyDiff > Math.PI) lobbyDiff -= Math.PI * 2;
          while (lobbyDiff < -Math.PI) lobbyDiff += Math.PI * 2;
          st.angle += lobbyDiff * (1 - Math.exp(-22 * dt));
          st.speed = THREE.MathUtils.damp(st.speed, 0, 14, dt);
          st.fwdSpeed = THREE.MathUtils.damp(st.fwdSpeed, 0, 14, dt);
          st.strafeSpeed = THREE.MathUtils.damp(st.strafeSpeed, 0, 14, dt);
          st.accelFwd = 0;
          st.turnVel = THREE.MathUtils.damp(st.turnVel, 0, 14, dt);
          st.prevHp = s.hp;
          st.hitFlinch = 0;
        } else {
          if (respawned) {
            resetRagdoll(rig, st);
            st.prevHp = s.hp;
            st.hitFlinch = 0;
          }
          const prevX = st.x;
          const prevZ = st.z;
          const prevFwd = st.fwdSpeed;
          st.x = THREE.MathUtils.damp(st.x, tx, 20, dt);
          st.z = THREE.MathUtils.damp(st.z, tz, 20, dt);
          const dx = st.x - prevX;
          const dz = st.z - prevZ;
          const moved = Math.hypot(dx, dz);
          const vxWorld = s.vx !== undefined ? s.vx * WORLD_SCALE : dx / Math.max(0.001, dt);
          const vzWorld = s.vy !== undefined ? s.vy * WORLD_SCALE : dz / Math.max(0.001, dt);
          const instSpeed = Math.min(1.15, Math.hypot(vxWorld, vzWorld) / 6.5);
          st.speed = THREE.MathUtils.damp(st.speed, s.alive ? instSpeed : 0, 12, dt);

          const cosA = Math.cos(st.angle);
          const sinA = Math.sin(st.angle);
          const rawFwd = (vxWorld * cosA + vzWorld * sinA) / 6.5;
          const rawStrafe = (-vxWorld * sinA + vzWorld * cosA) / 6.5;
          st.fwdSpeed = THREE.MathUtils.damp(st.fwdSpeed, s.alive ? THREE.MathUtils.clamp(rawFwd, -1.1, 1.1) : 0, 11, dt);
          st.strafeSpeed = THREE.MathUtils.damp(st.strafeSpeed, s.alive ? THREE.MathUtils.clamp(rawStrafe, -1, 1) : 0, 11, dt);
          const rawAccel = (st.fwdSpeed - prevFwd) / Math.max(0.005, dt);
          st.accelFwd = THREE.MathUtils.damp(st.accelFwd, THREE.MathUtils.clamp(rawAccel * 0.28, -1, 1), 10, dt);

          const stepDist = Math.max(moved, Math.hypot(vxWorld, vzWorld) * dt);
          if (s.alive && stepDist > 0.003) {
            st.walkPhase += stepDist * (s.crouching ? 5.2 : 4.2);
          }
          let diff = s.angle - st.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const prevAng = st.angle;
          st.angle += diff * (1 - Math.exp(-20 * dt));
          let dAng = st.angle - prevAng;
          while (dAng > Math.PI) dAng -= Math.PI * 2;
          while (dAng < -Math.PI) dAng += Math.PI * 2;
          st.turnVel = THREE.MathUtils.damp(st.turnVel, THREE.MathUtils.clamp(dAng / Math.max(0.005, dt) * 0.25, -1.5, 1.5), 14, dt);
        }

        rig.root.position.set(st.x, terrainY - (s.downed ? 0.34 : 0), st.z);
        rig.root.rotation.y = -st.angle;

        if (s.alive) {
          if (st.ragdoll) {
            resetRagdoll(rig, st);
          }
          st.alive = true;
          updateAliveSoldierPose(rig, s, st, now, dt, WORLD_SCALE, terrainZ);

          const zRel = Math.max(0, (s.z ?? terrainZ) - terrainZ);
          const jumpY = zRel * WORLD_SCALE * 1.35;
          const c = s.downed ? 1 : st.crouch;

          rig.reloadRing.visible = s.reloading && !s.downed;
          if (s.reloading && !s.downed) {
            rig.reloadRing.rotation.z = now * 0.008;
            rig.reloadRing.position.y = 1.98 - c * 0.36;
          }
          rig.stunRing.visible = Boolean((s.stunned || s.flashed) && !s.downed);
          if (rig.stunRing.visible) {
            rig.stunRing.scale.setScalar(0.92 + Math.sin(now * 0.02) * 0.14);
          }

          if (s.firing) {
            rig.muzzleFlash.rotation.x = Math.random() * Math.PI * 2;
            if (s.id >= 0 && s.id < lastSmokeAt.length && now - lastSmokeAt[s.id] > 85) {
              lastSmokeAt[s.id] = now;
              const cosF = Math.cos(st.angle);
              const sinF = Math.sin(st.angle);
              const muzReach = s.role === 'sniper' ? 1.18 : s.role === 'assault' ? 0.96 : 0.84;
              const smY = terrainY + jumpY + THREE.MathUtils.lerp(1.36, 1.0, c);
              const sm = gunSmokePool[gunSmokeCursor];
              gunSmokeCursor = (gunSmokeCursor + 1) % gunSmokePool.length;
              sm.mesh.position.set(
                st.x + cosF * muzReach,
                smY,
                st.z + sinF * muzReach
              );
              sm.mesh.scale.setScalar(s.role === 'sniper' ? 1.35 : 0.9);
              sm.mat.color.setHex(0x9ca3af);
              sm.mat.opacity = s.role === 'sniper' ? 0.36 : 0.26;
              sm.vx = cosF * (1.2 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.5;
              sm.vy = 0.75 + Math.random() * 0.65;
              sm.vz = sinF * (1.2 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.5;
              sm.maxLife = s.role === 'sniper' ? 0.7 : 0.5;
              sm.life = sm.maxLife;
              sm.mesh.visible = true;
            }
          }

          // Eject spinning brass shell casings when firing
          if (s.firing && s.id >= 0 && s.id < lastCasingAt.length && now - lastCasingAt[s.id] > 95) {
            lastCasingAt[s.id] = now;
            const cs = casingPool[casingCursor];
            casingCursor = (casingCursor + 1) % casingPool.length;
            const cosF = Math.cos(st.angle);
            const sinF = Math.sin(st.angle);
            const rightX = -sinF;
            const rightZ = cosF;
            const ejY = terrainY + jumpY + THREE.MathUtils.lerp(1.24, 0.92, c);
            cs.mesh.position.set(st.x + cosF * 0.35 + rightX * 0.18, ejY, st.z + sinF * 0.35 + rightZ * 0.18);
            cs.mesh.visible = true;
            const ejSpd = 2.0 + Math.random() * 1.4;
            cs.vx = rightX * ejSpd - cosF * (0.4 + Math.random() * 0.5);
            cs.vy = 1.9 + Math.random() * 1.1;
            cs.vz = rightZ * ejSpd - sinF * (0.4 + Math.random() * 0.5);
            cs.wx = (Math.random() - 0.5) * 18;
            cs.wz = (Math.random() - 0.5) * 18;
            cs.life = 1.4;
            if (camModeRef.current === 'follow' && s.id === focusedIdRef.current) {
              camTrauma = Math.min(1, camTrauma + (s.role === 'sniper' ? 0.22 : 0.07));
            }
          }

          rig.focusRing.visible = s.id === focusedIdRef.current;
          rig.healRing.visible = Boolean(s.healing || s.downed || (s.bleedRate ?? 0) > 0 || s.juggernaut);
          rig.shieldGroup.visible = Boolean(s.hasShield && (s.shieldHp ?? 0) > 0 && !s.downed);
          if (rig.flashlightCone) {
            rig.flashlightCone.visible = Boolean(!s.downed && (s.lightOn || isWet));
          }
          const isFocusedHelmet =
            camModeRef.current === 'helmet' && s.id === focusedIdRef.current && s.alive;
          rig.headGroup.visible = !isFocusedHelmet;
          const camDist = camera.position.distanceTo(rig.root.position);
          const hideNearFollow =
            (camModeRef.current === 'follow' || camModeRef.current === 'helmet') &&
            (s.id === focusedIdRef.current || camDist < 7.0);
          rig.hpBarGroup.visible = !hideNearFollow;
          if (!hideNearFollow) {
            rig.hpBarGroup.position.y = jumpY + THREE.MathUtils.lerp(2.18, 1.78, c);
            const tagScale = camModeRef.current === 'follow'
              ? Math.max(0.45, Math.min(1.15, camDist / 18))
              : Math.max(1.05, Math.min(2.05, camDist / 22));
            rig.hpBarGroup.scale.setScalar(tagScale);
            const hpPct = Math.max(0.02, Math.min(1, s.hp / Math.max(1, s.maxHp)));
            rig.hpFill.scale.x = hpPct;
            rig.hpFill.position.x = -(1 - hpPct) * 0.29;
          }

          if (s.downed) {
            if (st.lastAliveTint !== false) {
              st.lastAliveTint = false;
              for (const item of rig.aliveMats) {
                item.mat.color.setHex(0xb45309);
              }
            }
          } else if (st.lastAliveTint !== true) {
            st.lastAliveTint = true;
            for (const item of rig.aliveMats) {
              item.mat.color.setHex(item.baseColor);
            }
          }

          if (showAiDebugRef.current && s.aiState && !hideNearFollow) {
            const label = AI_STATE_LABELS[s.aiState] ?? s.aiState;
            const sqColor = (squadsMeta[s.team] || squadsMeta[0]).color;
            if (rig.lastIntentText !== label) {
              const oldMap = (rig.intentSprite.material as THREE.SpriteMaterial).map;
              const newMap = createSoldierIntentSpriteTexture(label, sqColor);
              newMap.userData.disposeWithHierarchy = true;
              (rig.intentSprite.material as THREE.SpriteMaterial).map = newMap;
              (rig.intentSprite.material as THREE.SpriteMaterial).needsUpdate = true;
              oldMap?.dispose();
              rig.lastIntentText = label;
            }
            rig.intentSprite.visible = true;
            rig.intentSprite.position.y = 0.36;
          } else {
            rig.intentSprite.visible = false;
          }
        } else {
          if (st.alive || !st.ragdoll) {
            // Compute real knockback vector from recent blast or nearest enemy projectile
            let impX = -Math.cos(st.angle) * 2.2;
            let impZ = -Math.sin(st.angle) * 2.2;
            let blastStr = 1.6;

            if (now - lastBlastTime < 350) {
              const bdx = st.x - lastBlastX;
              const bdz = st.z - lastBlastZ;
              const bDist = Math.hypot(bdx, bdz);
              if (bDist > 0.01 && bDist < Math.max(4.5, lastBlastRad * 1.4)) {
                const falloff = 1 - Math.min(1, bDist / Math.max(4.5, lastBlastRad * 1.4));
                blastStr = 2.6 + falloff * 5.2;
                impX = (bdx / bDist) * blastStr;
                impZ = (bdz / bDist) * blastStr;
              }
            } else {
              const projs = projectilesRef.current;
              let bestDist = 4.5;
              for (let p = 0; p < projs.length; p++) {
                const pr = projs[p];
                if (pr.team === s.team || pr.kind === 'grenade') continue;
                const pd = Math.hypot(to3DX(pr.x, arenaMap.width) - st.x, to3DZ(pr.y, arenaMap.height) - st.z);
                if (pd < bestDist) {
                  bestDist = pd;
                  const pv = Math.hypot(pr.vx, pr.vy) || 1;
                  blastStr = pr.kind === 'sniper' ? 3.8 : 2.1;
                  impX = (pr.vx / pv) * blastStr;
                  impZ = (pr.vy / pv) * blastStr;
                }
              }
            }
            st.ragdoll = spawnRagdoll(rig, st, impX, impZ, blastStr);
            st.alive = false;
          }

          stepRagdollRig(rig, st, dt, obstacleBoxes3D, destroyedLookup, arenaHalfW, arenaHalfH);

          rig.muzzleFlash.visible = false;
          rig.reloadRing.visible = false;
          rig.stunRing.visible = false;
          rig.focusRing.visible = false;
          rig.healRing.visible = false;
          rig.shieldGroup.visible = false;
          rig.headGroup.visible = true;
          if (rig.flashlightCone) rig.flashlightCone.visible = false;
          rig.hpBarGroup.visible = false;
          rig.intentSprite.visible = false;
          if (st.lastAliveTint !== false) {
            st.lastAliveTint = false;
            for (const item of rig.aliveMats) {
              item.mat.color.setHex(0x52525b);
            }
          }
        }
      }

      // Optional A* path polylines
      if (showAiDebugRef.current) {
        let vIdx = 0;
        const posArr = aiPathGeo.attributes.position.array as Float32Array;
        const colArr = aiPathGeo.attributes.color.array as Float32Array;
        for (let i = 0; i < soldiers.length && i < soldierRigs.length; i++) {
          const s = soldiers[i];
          if (!s.alive || !s.aiPath || s.aiPath.length === 0) continue;
          const st = soldierInterp.get(s.id);
          let prevX = st ? st.x : to3DX(s.x, arenaMap.width);
          let prevZ = st ? st.z : to3DZ(s.y, arenaMap.height);
          const sc = squadColors3D[s.team] || squadColors3D[0];
          const maxPts = Math.min(s.aiPath.length, 6);
          for (let p = 0; p < maxPts; p++) {
            if (vIdx + 2 >= MAX_PATH_SEGS * 2) break;
            const nx = to3DX(s.aiPath[p].x, arenaMap.width);
            const nz = to3DZ(s.aiPath[p].y, arenaMap.height);
            const b = vIdx * 3;
            posArr[b] = prevX;
            posArr[b + 1] = 0.24;
            posArr[b + 2] = prevZ;
            posArr[b + 3] = nx;
            posArr[b + 4] = 0.24;
            posArr[b + 5] = nz;
            colArr[b] = sc.r;
            colArr[b + 1] = sc.g;
            colArr[b + 2] = sc.b;
            colArr[b + 3] = Math.min(1, sc.r + 0.25);
            colArr[b + 4] = Math.min(1, sc.g + 0.25);
            colArr[b + 5] = Math.min(1, sc.b + 0.25);
            vIdx += 2;
            prevX = nx;
            prevZ = nz;
          }
        }
        aiPathGeo.setDrawRange(0, vIdx);
        (aiPathGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (aiPathGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
        aiPathLines.visible = vIdx > 0;
      } else {
        aiPathLines.visible = false;
      }

      // Sudden death zone cylinder
      const zr = zoneRadiusRef.current;
      if (zr < 950) {
        const r3d = Math.max(0.5, zr * WORLD_SCALE);
        zoneWall.visible = true;
        zoneWall.scale.set(r3d, 1, r3d);
      } else {
        zoneWall.visible = false;
      }

      // Sync 3D objective markers
      const obj3d = objectivesRef?.current;
      if (obj3d?.mode === 'domination') {
        bombBeacon.visible = false;
        for (let i = 0; i < zoneRings3D.length; i++) {
          const z = obj3d.zones[i];
          const ring = zoneRings3D[i];
          if (!z) {
            ring.visible = false;
            continue;
          }
          ring.visible = true;
          ring.position.set(to3DX(z.x, arenaMap.width), 0.12, to3DZ(z.y, arenaMap.height));
          const r = z.radius * WORLD_SCALE;
          ring.scale.set(r, r, 1);
          const ownerSq = z.ownerTeam >= 0 ? squadsMeta.find((s) => s.index === z.ownerTeam) : null;
          (ring.material as THREE.MeshBasicMaterial).color.set(z.contested ? '#F59E0B' : ownerSq?.color ?? '#94A3B8');
        }
      } else if (obj3d?.mode === 'demolition' && obj3d.bomb) {
        for (let i = 0; i < zoneRings3D.length; i++) {
          const st = obj3d.bomb.sites[i];
          const ring = zoneRings3D[i];
          if (!st) {
            ring.visible = false;
            continue;
          }
          ring.visible = true;
          ring.position.set(to3DX(st.x, arenaMap.width), 0.12, to3DZ(st.y, arenaMap.height));
          const r = st.radius * WORLD_SCALE;
          ring.scale.set(r, r, 1);
          (ring.material as THREE.MeshBasicMaterial).color.set(
            obj3d.bomb.phase === 'planted' && obj3d.bomb.siteLabel === st.label ? '#F43F5E' : '#F59E0B'
          );
        }
        bombBeacon.visible = obj3d.bomb.phase === 'idle' || obj3d.bomb.phase === 'planted' || obj3d.bomb.phase === 'carried';
        bombBeacon.position.set(to3DX(obj3d.bomb.x, arenaMap.width), 1.1, to3DZ(obj3d.bomb.y, arenaMap.height));
        bombBeaconMat.color.set(obj3d.bomb.phase === 'planted' ? '#F43F5E' : '#F59E0B');
      } else {
        for (let i = 0; i < zoneRings3D.length; i++) zoneRings3D[i].visible = false;
        bombBeacon.visible = false;
      }

      // Sync destructible obstacle visibility only when destroyed list changes
      const dList = destroyedObstaclesRef.current;
      const dLen = dList.length;
      const dTail = dLen > 0 ? dList[dLen - 1] : -1;
      if (dLen !== lastDestroyedLen || dTail !== lastDestroyedTail) {
        lastDestroyedLen = dLen;
        lastDestroyedTail = dTail;
        destroyedLookup.clear();
        for (let i = 0; i < dLen; i++) destroyedLookup.add(dList[i]);
        for (const [obId, parts] of obstacleMeshes.entries()) {
          const isVis = dLen === 0 || !destroyedLookup.has(obId);
          for (let k = 0; k < parts.length; k++) {
            if (parts[k].visible !== isVis) {
              parts[k].visible = isVis;
            }
          }
        }
      }

      // Realistic Ballistic Projectiles (FMJ Copper Bullets + Subtle Air-Wake + True-3D Spinning Grenades)
      const projs = projectilesRef.current;
      for (let i = 0; i < projPool.length; i++) {
        const slot = projPool[i];
        if (i >= projs.length) {
          slot.root.visible = false;
          slot.gShadow.visible = false;
          slot.trackedId = -1;
          continue;
        }
        const p = projs[i];
        slot.root.visible = true;
        const px = to3DX(p.x, arenaMap.width);
        const pz = to3DZ(p.y, arenaMap.height);
        const floorZ = getClientMapElevationAt(arenaMap, p.x, p.y);
        const floorY = floorZ * WORLD_SCALE;

        if (p.kind === 'grenade') {
          const gZ = p.z ?? floorZ + 12;
          const gy = Math.max(floorY + 0.14, gZ * WORLD_SCALE);
          slot.root.position.set(px, gy, pz);
          slot.core.visible = false;
          slot.wake.visible = false;
          slot.grenadeWrap.visible = true;
          const gType = p.grenadeType ?? 'frag';
          slot.fragGroup.visible = gType === 'frag';
          slot.empGroup.visible = gType === 'emp';
          slot.smokeGroup.visible = gType === 'smoke';
          slot.flashGroup.visible = gType === 'flashbang';
          slot.root.rotation.set(0, 0, 0);

          const curVz = p.vz ?? 0;
          if (slot.trackedId !== p.id) {
            slot.trackedId = p.id;
            slot.prevVz = curVz;
            slot.prevVx = p.vx;
            slot.prevVy = p.vy;
            slot.spinDecay = 1;
          } else {
            const groundBounce = slot.prevVz < -18 && curVz > 10;
            const wallBounce =
              slot.prevVx * p.vx + slot.prevVy * p.vy < -1800 &&
              Math.hypot(p.vx - slot.prevVx, p.vy - slot.prevVy) > 75;
            if (groundBounce || wallBounce) {
              slot.spinDecay = Math.max(0.28, slot.spinDecay * 0.72);
              emitSparks(px, gy, pz, 0, 0, Math.max(2, Math.round(3 * quality.particleScale)));
              const dust = gunSmokePool[gunSmokeCursor];
              gunSmokeCursor = (gunSmokeCursor + 1) % gunSmokePool.length;
              dust.mesh.position.set(px, gy + 0.08, pz);
              dust.mesh.scale.setScalar(1.05);
              dust.mat.color.setHex(0xcbd5e1);
              dust.mat.opacity = 0.28;
              dust.vx = (Math.random() - 0.5) * 0.7;
              dust.vy = 0.65;
              dust.vz = (Math.random() - 0.5) * 0.7;
              dust.maxLife = 0.36;
              dust.life = 0.36;
              dust.mesh.visible = true;
              const distCam = Math.hypot(camera.position.x - px, camera.position.z - pz);
              soundManager.playGrenadeBounce(Math.max(0.15, 0.55 * (1 - Math.min(1, distCam / 65))));
            }
            slot.prevVz = curVz;
            slot.prevVx = p.vx;
            slot.prevVy = p.vy;
          }

          const hSpd = Math.hypot(p.vx, p.vy) * WORLD_SCALE;
          const vSpd = Math.abs(curVz) * WORLD_SCALE;
          const spinRate = (0.5 + hSpd * 0.95 + vSpd * 0.45) * slot.spinDecay;
          slot.spinX += dt * spinRate;
          slot.spinY += dt * (spinRate * 0.7);
          slot.spinZ += dt * (spinRate * 0.45);
          slot.grenadeWrap.rotation.set(slot.spinX, slot.spinY, slot.spinZ);

          // Grounded shadow anchored directly on terrain / platform directly underneath grenade
          const heightAboveFloor = Math.max(0, gy - floorY);
          const shScale = Math.max(0.35, 1 - heightAboveFloor * 0.14);
          slot.gShadow.visible = true;
          slot.gShadow.position.set(px, floorY + 0.025, pz);
          slot.gShadow.scale.setScalar(shScale);
        } else {
          slot.trackedId = -1;
          slot.grenadeWrap.visible = false;
          slot.gShadow.visible = false;
          slot.core.visible = true;
          slot.wake.visible = true;
          const bulletY = floorY + (p.kind === 'drone' ? 1.85 : p.kind === 'rocket' ? Math.max(0.4, (p.z ?? floorZ + 12) * WORLD_SCALE) : 1.04);
          slot.root.position.set(px, bulletY, pz);
          const isSniper = p.kind === 'sniper';
          const isDrone = p.kind === 'drone';
          const isRocket = p.kind === 'rocket';
          slot.core.scale.setScalar(isRocket ? 2.25 : isSniper ? 1.45 : isDrone ? 0.95 : 1.1);
          const targetWakeMat = isSniper || isRocket ? wakeSniperMat : wakeBulletMat;
          if (slot.wake.material !== targetWakeMat) slot.wake.material = targetWakeMat;
          slot.wake.scale.set(
            isRocket ? 1.75 : isSniper ? 1.25 : isDrone ? 0.5 : 0.62,
            isRocket ? 1.55 : isSniper ? 1.15 : 0.8,
            isRocket ? 1.55 : isSniper ? 1.15 : 0.8
          );
          slot.root.rotation.set(0, -Math.atan2(p.vy, p.vx), 0);
        }
      }

      // Killstreak Drones 3D
      const drones = dronesRef.current;
      for (let i = 0; i < dronePool.length; i++) {
        const drig = dronePool[i];
        if (i >= drones.length) {
          drig.root.visible = false;
          continue;
        }
        const dr = drones[i];
        drig.root.visible = true;
        drig.root.position.set(to3DX(dr.x, arenaMap.width), 0, to3DZ(dr.y, arenaMap.height));
        drig.bodyGroup.rotation.y = -dr.angle;
        drig.bodyGroup.position.y = 2.6 + Math.sin(now * 0.008 + dr.id) * 0.16;

        const sq = squadsMeta[dr.team] || squadsMeta[0];
        drig.hullMat.color.set(dr.kind === 'kamikaze' ? '#ef4444' : sq.color);
        const drCore =
          dr.kind === 'kamikaze'
            ? 0xef4444
            : dr.kind === 'hunter'
            ? 0xf43f5e
            : dr.kind === 'swarm'
            ? 0x38bdf8
            : 0x22d3ee;
        drig.coreMat.color.setHex(drCore);
        drig.coreMat.emissive.setHex(drCore);

        for (let r = 0; r < drig.rotors.length; r++) {
          drig.rotors[r].rotation.y = now * 0.035 * (r % 2 === 0 ? 1 : -1);
        }
        drig.muzzleFlash.visible = dr.firing;
        drig.stunRing.visible = dr.stunned;

        const hpPct = Math.max(0.02, Math.min(1, dr.hp / Math.max(1, dr.maxHp)));
        drig.hpFill.scale.x = hpPct;
        drig.hpFill.position.x = -(1 - hpPct) * 0.39;
        drig.hpBarGroup.lookAt(camera.position);
      }

      // Tactical Deployables 3D (Sentry Turret, Supply Drop, EMP Jammer)
      const deployables = deployablesRef?.current ?? [];
      for (let i = 0; i < deployablePool.length; i++) {
        const dprig = deployablePool[i];
        if (i >= deployables.length) {
          dprig.root.visible = false;
          continue;
        }
        const dp = deployables[i];
        dprig.root.visible = true;
        const dx3 = to3DX(dp.x, arenaMap.width);
        const dz3 = to3DZ(dp.y, arenaMap.height);
        const dy3 = getClientMapElevationAt(arenaMap, dp.x, dp.y) * WORLD_SCALE;
        dprig.root.position.set(dx3, dy3, dz3);

        const sq = squadsMeta[dp.team] || squadsMeta[0];
        dprig.teamMat.color.set(sq.color);
        dprig.turretGroup.visible = dp.kind === 'sentry_turret';
        dprig.supplyGroup.visible = dp.kind === 'supply_drop';
        dprig.jammerGroup.visible = dp.kind === 'emp_jammer';
        dprig.trophyGroup.visible = dp.kind === 'trophy_system';
        dprig.claymoreGroup.visible = dp.kind === 'claymore_mine';
        dprig.medicGroup.visible = dp.kind === 'field_medic';
        dprig.pulseRing.visible =
          (dp.kind === 'emp_jammer' || dp.kind === 'trophy_system' || dp.kind === 'field_medic') &&
          dp.active;

        if (dp.kind === 'sentry_turret') {
          dprig.turretHead.rotation.y = -dp.angle;
          dprig.muzzleFlash.visible = dp.active;
          dprig.coreMat.color.setHex(dp.active ? 0xfbbf24 : 0x22d3ee);
          dprig.coreMat.emissive.setHex(dp.active ? 0xfbbf24 : 0x22d3ee);
        } else if (dp.kind === 'supply_drop') {
          const pulse = 0.8 + Math.sin(now * 0.008) * 0.4;
          dprig.coreMat.color.setHex(0x34d399);
          dprig.coreMat.emissive.setHex(0x34d399);
          dprig.coreMat.emissiveIntensity = pulse;
        } else if (dp.kind === 'emp_jammer') {
          dprig.coreMat.color.setHex(0xe879f9);
          dprig.coreMat.emissive.setHex(0xe879f9);
          const wave = ((now * 0.0012 + dp.id * 0.3) % 1) * (175 * WORLD_SCALE);
          dprig.pulseRing.scale.setScalar(Math.max(0.6, wave));
        } else if (dp.kind === 'trophy_system') {
          dprig.coreMat.color.setHex(0x22d3ee);
          dprig.coreMat.emissive.setHex(0x22d3ee);
          const wave = ((now * 0.0015 + dp.id * 0.25) % 1) * (165 * WORLD_SCALE);
          dprig.pulseRing.scale.setScalar(Math.max(0.6, wave));
        } else if (dp.kind === 'claymore_mine') {
          dprig.claymoreGroup.rotation.y = -dp.angle;
          dprig.coreMat.color.setHex(0xef4444);
          dprig.coreMat.emissive.setHex(0xef4444);
        } else if (dp.kind === 'field_medic') {
          dprig.coreMat.color.setHex(0x34d399);
          dprig.coreMat.emissive.setHex(0x34d399);
          const wave = ((now * 0.001 + dp.id * 0.2) % 1) * (105 * WORLD_SCALE);
          dprig.pulseRing.scale.setScalar(Math.max(0.6, wave));
        }

        const hpPct = Math.max(0.02, Math.min(1, dp.hp / Math.max(1, dp.maxHp)));
        dprig.hpFill.scale.x = hpPct;
        dprig.hpFill.position.x = -(1 - hpPct) * 0.35;
        dprig.hpBarGroup.lookAt(camera.position);
      }

      // Tactical Airstrikes 3D
      const airstrikes = airstrikesRef.current;
      for (let i = 0; i < airstrikePool.length; i++) {
        const slot = airstrikePool[i];
        if (i >= airstrikes.length) {
          slot.lane.visible = false;
          slot.jet.root.visible = false;
          continue;
        }
        const as = airstrikes[i];
        const sx = to3DX(as.startX, arenaMap.width);
        const sz = to3DZ(as.startY, arenaMap.height);
        const ex = to3DX(as.endX, arenaMap.width);
        const ez = to3DZ(as.endY, arenaMap.height);
        const midX = (sx + ex) * 0.5;
        const midZ = (sz + ez) * 0.5;
        const len3D = Math.max(4, Math.hypot(ex - sx, ez - sz)) + as.radius * WORLD_SCALE;
        const ang = Math.atan2(ez - sz, ex - sx);

        slot.lane.visible = true;
        slot.lane.position.set(midX, 0.04 + i * 0.005, midZ);
        slot.lane.rotation.y = -ang;
        slot.lane.scale.set(len3D, 1, as.radius * WORLD_SCALE * 1.45);
        slot.laneMat.color.setHex(
          as.kind === 'smoke' ? 0xcbd5e1 : as.kind === 'napalm' ? 0xf97316 : 0xf43f5e
        );
        slot.laneMat.opacity =
          as.phase === 'striking' ? 0.36 : 0.16 + Math.sin(now * 0.018) * 0.11;

        if (as.phase === 'striking') {
          const tFly = as.progress * 1.3 - 0.15;
          const jx = sx + (ex - sx) * tFly;
          const jz = sz + (ez - sz) * tFly;
          const sq = squadsMeta[as.team] || squadsMeta[0];
          slot.jet.root.visible = true;
          slot.jet.root.position.set(jx, 9.2, jz);
          slot.jet.root.rotation.y = -ang;
          slot.jet.teamMat.color.set(sq.color);
          slot.jet.teamMat.emissive.set(sq.color);
        } else {
          slot.jet.root.visible = false;
        }
      }

      // 3D Napalm Fire Zones
      const fireZones = fireZonesRef?.current ?? [];
      for (let i = 0; i < fireZonePool.length; i++) {
        const slot = fireZonePool[i];
        if (i >= fireZones.length) {
          slot.mesh.visible = false;
          continue;
        }
        const fz = fireZones[i];
        slot.mesh.visible = true;
        const r3d = Math.max(0.8, fz.radius * WORLD_SCALE);
        const flick = 0.88 + Math.sin(now * 0.018 + fz.id * 1.9) * 0.12;
        const fy = getClientMapElevationAt(arenaMap, fz.x, fz.y) * WORLD_SCALE + 0.08 + (i % 8) * 0.006;
        slot.mesh.position.set(to3DX(fz.x, arenaMap.width), fy, to3DZ(fz.y, arenaMap.height));
        slot.mesh.scale.setScalar(r3d * flick);
        slot.mat.color.setHex(flick > 0.94 ? 0xfbbf24 : 0xf97316);
        slot.mat.opacity = Math.min(0.62, Math.max(0.18, (fz.ttl / 2.2) * 0.56));
      }

      // 3D Tactical Smoke Clouds
      const smokeClouds = smokeCloudsRef.current;
      for (let i = 0; i < smokePool.length; i++) {
        const slot = smokePool[i];
        if (i >= smokeClouds.length) {
          slot.mesh.visible = false;
          continue;
        }
        const sm = smokeClouds[i];
        slot.mesh.visible = true;
        const r3d = Math.max(0.8, sm.radius * WORLD_SCALE);
        slot.mesh.position.set(to3DX(sm.x, arenaMap.width), r3d * 0.36, to3DZ(sm.y, arenaMap.height));
        slot.mesh.scale.set(r3d, r3d * 0.56, r3d);
        slot.mat.opacity = Math.min(0.45, Math.max(0.08, (sm.ttl / 2.2) * 0.42));
      }

      // Non-destructive event pulses from pre-allocated pool (explosions, EMP, smoke, heals, kills)
      const events = arenaEventsRef.current;
      if (events.length > 0) {
        const newestSeq = events[events.length - 1].seq;
        if (newestSeq < lastProcessedSeq) {
          lastProcessedSeq = 0;
        }
        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          if (ev.seq <= lastProcessedSeq) continue;
          lastProcessedSeq = ev.seq;

          const ex = to3DX(ev.x, arenaMap.width);
          const ez = to3DZ(ev.y, arenaMap.height);
          const evFloorY = getClientMapElevationAt(arenaMap, ev.x, ev.y) * WORLD_SCALE;
          if (ev.kind === 'hit' || ev.kind === 'ricochet' || ev.kind === 'penetration') {
            if (ev.kind === 'penetration') {
              const dust = gunSmokePool[gunSmokeCursor];
              gunSmokeCursor = (gunSmokeCursor + 1) % gunSmokePool.length;
              dust.mesh.position.set(ex, evFloorY + 0.9, ez);
              dust.mesh.scale.setScalar(1.25);
              dust.mat.color.setHex(0xcbd5e1);
              dust.mat.opacity = 0.38;
              dust.vx = (Math.random() - 0.5) * 1.1;
              dust.vy = 0.7;
              dust.vz = (Math.random() - 0.5) * 1.1;
              dust.maxLife = 0.4;
              dust.life = 0.4;
              dust.mesh.visible = true;
            }
            emitSparks(
              ex,
              evFloorY + 1.0,
              ez,
              (Math.random() - 0.5) * 2.2,
              (Math.random() - 0.5) * 2.2,
              ev.kind === 'ricochet' ? 6 : 3
            );
            continue;
          }
          if (ev.kind === 'destroy' || ev.kind === 'door_breach') {
            emitSparks(ex, evFloorY + 0.9, ez, 0, 0, Math.max(4, Math.round(10 * quality.particleScale)));
            const distC = Math.hypot(camera.position.x - ex, camera.position.z - ez);
            camTrauma = Math.min(1, camTrauma + Math.max(0.08, 0.32 * (1 - Math.min(1, distC / 55))));
            continue;
          }
          if (ev.kind === 'shield_block') {
            emitSparks(ex, evFloorY + 1.15, ez, (Math.random() - 0.5) * 3.0, (Math.random() - 0.5) * 3.0, 5);
            if (ev.targetId === focusedIdRef.current && (camModeRef.current === 'helmet' || camModeRef.current === 'follow')) {
              camTrauma = Math.min(1, camTrauma + 0.14);
            }
            continue;
          }

          if (
            ev.kind === 'explosion' ||
            ev.kind === 'flash' ||
            ev.kind === 'emp' ||
            ev.kind === 'smoke' ||
            ev.kind === 'heal' ||
            ev.kind === 'revive' ||
            ev.kind === 'bandage' ||
            ev.kind === 'downed' ||
            ev.kind === 'kill' ||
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
            const isExp = ev.kind === 'explosion' || ev.kind === 'claymore_trip';
            const isFlash = ev.kind === 'flash';
            const pulseColor = isExp
              ? 0xfb923c
              : isFlash
              ? 0xffffff
              : ev.kind === 'emp' || ev.kind === 'streak_jammer' || ev.kind === 'streak_trophy' || ev.kind === 'trophy_intercept'
              ? 0x22d3ee
              : ev.kind === 'smoke' || ev.kind === 'streak_smoke_mortar'
              ? 0xe2e8f0
              : ev.kind === 'heal' || ev.kind === 'revive' || ev.kind === 'bandage' || ev.kind === 'streak_supply' || ev.kind === 'streak_medic' || ev.kind === 'streak_reinforce'
              ? 0x34d399
              : ev.kind === 'downed' || ev.kind === 'streak_napalm' || ev.kind === 'streak_juggernaut'
              ? 0xf59e0b
              : ev.kind === 'streak_drone' || ev.kind === 'streak_sentry' || ev.kind === 'streak_swarm'
              ? 0x38bdf8
              : 0xf43f5e;
            const slot = pulsePool[pulseCursor];
            pulseCursor = (pulseCursor + 1) % pulsePool.length;
            const targetGeo = isExp ? expGeo : ringPulseGeo;
            if (slot.mesh.geometry !== targetGeo) slot.mesh.geometry = targetGeo;
            slot.mat.color.setHex(pulseColor);
            slot.mat.opacity = isFlash ? 0.96 : 0.85;
            slot.mesh.position.set(ex, evFloorY + (isExp ? 0.6 : 0.12), ez);
            slot.mesh.scale.setScalar(0.25);
            slot.mesh.visible = true;
            slot.active = true;
            slot.life = 0;
            slot.maxLife =
              isExp ||
              isFlash ||
              ev.kind === 'emp' ||
              ev.kind === 'smoke' ||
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
              ev.kind === 'streak_reinforce'
                ? 0.52
                : 0.42;
            slot.maxScale = Math.max(1.2, ev.radius * WORLD_SCALE);

            if (isFlash && expFlashLights.length > 0) {
              const fl = expFlashLights[expFlashCursor];
              expFlashCursor = (expFlashCursor + 1) % expFlashLights.length;
              fl.light.position.set(ex, evFloorY + 1.6, ez);
              fl.light.intensity = 34;
              fl.light.visible = true;
              fl.maxLife = 0.28;
              fl.life = 0.28;
            }

            // Secondary ground shockwave ring on explosions & EMP blasts
            if (isExp || ev.kind === 'emp') {
              const waveSlot = pulsePool[pulseCursor];
              pulseCursor = (pulseCursor + 1) % pulsePool.length;
              if (waveSlot.mesh.geometry !== ringPulseGeo) waveSlot.mesh.geometry = ringPulseGeo;
              waveSlot.mat.color.setHex(isExp ? 0xfef08a : 0x67e8f9);
              waveSlot.mat.opacity = 0.9;
              waveSlot.mesh.position.set(ex, evFloorY + 0.12, ez);
              waveSlot.mesh.scale.setScalar(0.35);
              waveSlot.mesh.visible = true;
              waveSlot.active = true;
              waveSlot.life = 0;
              waveSlot.maxLife = 0.58;
              waveSlot.maxScale = Math.max(2.0, ev.radius * WORLD_SCALE * 1.25);
            }

            if (ev.kind === 'kill' || ev.kind === 'streak_airstrike') {
              actionFocusX = ex;
              actionFocusZ = ez;
              actionFocusTime = now;
            }
            if (ev.kind === 'emp') {
              const distC = Math.hypot(camera.position.x - ex, camera.position.z - ez);
              camTrauma = Math.min(1, camTrauma + 0.24 * (1 - Math.min(1, distC / 60)));
              emitSparks(ex, evFloorY + 0.85, ez, 0, 0, Math.max(5, Math.round(10 * quality.particleScale)));
              if (expFlashLights.length > 0) {
                const fl = expFlashLights[expFlashCursor];
                expFlashCursor = (expFlashCursor + 1) % expFlashLights.length;
                fl.light.position.set(ex, evFloorY + 1.3, ez);
                fl.light.intensity = 18;
                fl.light.visible = true;
                fl.maxLife = 0.24;
                fl.life = 0.24;
              }
            }

            if (ev.kind === 'smoke') {
              const smokePuffs = Math.max(3, Math.round(5 * quality.particleScale));
              for (let k = 0; k < smokePuffs; k++) {
                const sm = gunSmokePool[gunSmokeCursor];
                gunSmokeCursor = (gunSmokeCursor + 1) % gunSmokePool.length;
                const a = (k / smokePuffs) * Math.PI * 2 + Math.random() * 0.5;
                sm.mesh.position.set(ex + Math.cos(a) * 0.55, evFloorY + 0.35, ez + Math.sin(a) * 0.55);
                sm.mesh.scale.setScalar(2.6 + Math.random() * 1.4);
                sm.mat.color.setHex(0xe2e8f0);
                sm.mat.opacity = 0.42;
                sm.vx = Math.cos(a) * (1.4 + Math.random() * 1.2);
                sm.vy = 0.95 + Math.random() * 0.8;
                sm.vz = Math.sin(a) * (1.4 + Math.random() * 1.2);
                sm.maxLife = 1.15;
                sm.life = 1.15;
                sm.mesh.visible = true;
              }
            }

            if (isExp) {
              const blastRad3D = Math.max(2.6, ev.radius * WORLD_SCALE);
              lastBlastX = ex;
              lastBlastZ = ez;
              lastBlastRad = blastRad3D;
              lastBlastTime = now;
              actionFocusX = ex;
              actionFocusZ = ez;
              actionFocusTime = now;
              const distToCam = Math.hypot(camera.position.x - ex, camera.position.z - ez);
              const shakeAmt =
                (ev.weapon === 'airstrike' ? 0.78 : ev.weapon === 'launcher' ? 0.56 : 0.58) *
                (1 - Math.min(1, distToCam / 72));
              camTrauma = Math.min(1, camTrauma + Math.max(0.14, shakeAmt));

              // 1) Blinding white-yellow plasma flash core (fast expansion & fade)
              const coreSlot = pulsePool[pulseCursor];
              pulseCursor = (pulseCursor + 1) % pulsePool.length;
              if (coreSlot.mesh.geometry !== expGeo) coreSlot.mesh.geometry = expGeo;
              coreSlot.mat.color.setHex(0xfffbeb);
              coreSlot.mat.blending = THREE.AdditiveBlending;
              coreSlot.mat.opacity = 0.98;
              coreSlot.mesh.position.set(ex, evFloorY + 0.55, ez);
              coreSlot.mesh.scale.setScalar(0.35);
              coreSlot.mesh.visible = true;
              coreSlot.active = true;
              coreSlot.life = 0;
              coreSlot.maxLife = 0.22;
              coreSlot.maxScale = blastRad3D * 0.72;

              // 2) Secondary outer orange ground blast wave ring
              const outerRing = pulsePool[pulseCursor];
              pulseCursor = (pulseCursor + 1) % pulsePool.length;
              if (outerRing.mesh.geometry !== ringPulseGeo) outerRing.mesh.geometry = ringPulseGeo;
              outerRing.mat.color.setHex(0xf97316);
              outerRing.mat.blending = THREE.AdditiveBlending;
              outerRing.mat.opacity = 0.85;
              outerRing.mesh.position.set(ex, evFloorY + 0.16, ez);
              outerRing.mesh.scale.setScalar(0.45);
              outerRing.mesh.visible = true;
              outerRing.active = true;
              outerRing.life = 0;
              outerRing.maxLife = 0.68;
              outerRing.maxScale = blastRad3D * 1.48;

              // 3) Elevated shockwave halo
              const upperRing = pulsePool[pulseCursor];
              pulseCursor = (pulseCursor + 1) % pulsePool.length;
              if (upperRing.mesh.geometry !== ringPulseGeo) upperRing.mesh.geometry = ringPulseGeo;
              upperRing.mat.color.setHex(0xfef08a);
              upperRing.mat.blending = THREE.AdditiveBlending;
              upperRing.mat.opacity = 0.72;
              upperRing.mesh.position.set(ex, evFloorY + 0.85, ez);
              upperRing.mesh.scale.setScalar(0.3);
              upperRing.mesh.visible = true;
              upperRing.active = true;
              upperRing.life = 0;
              upperRing.maxLife = 0.44;
              upperRing.maxScale = blastRad3D * 1.08;

              // 4) High-velocity glowing sparks + upward fiery ember burst
              emitSparks(ex, evFloorY + 0.65, ez, 0, 0, Math.max(8, Math.round(22 * quality.particleScale)));

              if (expFlashLights.length > 0) {
                const fl = expFlashLights[expFlashCursor];
                expFlashCursor = (expFlashCursor + 1) % expFlashLights.length;
                fl.light.position.set(ex, evFloorY + 1.8, ez);
                fl.light.intensity = 42;
                fl.light.visible = true;
                fl.maxLife = 0.4;
                fl.life = 0.4;
              }

              // 5) Dense layered blast smoke plumes (charcoal + warm amber base glow)
              const smokeCount = Math.max(5, Math.round(10 * quality.particleScale));
              for (let k = 0; k < smokeCount; k++) {
                const sm = gunSmokePool[gunSmokeCursor];
                gunSmokeCursor = (gunSmokeCursor + 1) % gunSmokePool.length;
                const a = (k / smokeCount) * Math.PI * 2 + Math.random() * 0.45;
                const rOff = 0.25 + Math.random() * 0.75;
                sm.mesh.position.set(ex + Math.cos(a) * rOff, evFloorY + 0.4 + Math.random() * 0.45, ez + Math.sin(a) * rOff);
                sm.mesh.scale.setScalar(2.6 + Math.random() * 1.9);
                sm.mat.color.setHex(k % 4 === 0 ? 0xf59e0b : k % 2 === 0 ? 0x334155 : 0x64748b);
                sm.mat.opacity = k % 4 === 0 ? 0.56 : 0.48;
                sm.vx = Math.cos(a) * (1.5 + Math.random() * 2.2);
                sm.vy = 1.8 + Math.random() * 2.1;
                sm.vz = Math.sin(a) * (1.5 + Math.random() * 2.2);
                sm.maxLife = 1.15 + Math.random() * 0.45;
                sm.life = sm.maxLife;
                sm.mesh.visible = true;
              }

              for (const stItem of soldierInterp.values()) {
                if (stItem.ragdoll) {
                  applyBlastToRagdoll(stItem, ex, ez, blastRad3D, 5.8);
                }
              }

              const sm = scorchPool[scorchCursor];
              scorchCursor = (scorchCursor + 1) % scorchPool.length;
              sm.position.set(ex, evFloorY + 0.018, ez);
              const sr = Math.max(0.95, ev.radius * WORLD_SCALE * 0.6);
              sm.scale.setScalar(sr);
              sm.visible = true;

              const debCount = Math.max(6, Math.round(14 * quality.particleScale));
              for (let d = 0; d < debCount; d++) {
                const db = debrisPool[debrisCursor];
                debrisCursor = (debrisCursor + 1) % debrisPool.length;
                const ang = Math.random() * Math.PI * 2;
                const spd = 3.0 + Math.random() * 7.8;
                db.mesh.position.set(ex, evFloorY + 0.35, ez);
                db.mesh.visible = true;
                db.vx = Math.cos(ang) * spd;
                db.vy = 4.8 + Math.random() * 6.4;
                db.vz = Math.sin(ang) * spd;
                db.life = 0.72 + Math.random() * 0.42;
              }
            }
          }
        }
      }

      for (let i = 0; i < debrisPool.length; i++) {
        const db = debrisPool[i];
        if (db.life <= 0) continue;
        db.life -= dt;
        if (db.life <= 0) {
          db.mesh.visible = false;
          continue;
        }
        db.vy -= 14.5 * dt;
        db.mesh.position.x += db.vx * dt;
        const ny = db.mesh.position.y + db.vy * dt;
        if (ny <= 0.07) {
          db.mesh.position.y = 0.07;
          db.vy = Math.abs(db.vy) > 0.8 ? -db.vy * 0.34 : 0;
          db.vx *= Math.exp(-5.5 * dt);
          db.vz *= Math.exp(-5.5 * dt);
        } else {
          db.mesh.position.y = ny;
        }
        db.mesh.position.z += db.vz * dt;
        db.mesh.rotation.x += dt * 7;
        db.mesh.rotation.y += dt * 5;
      }

      // Update bouncing brass shell casings
      for (let i = 0; i < casingPool.length; i++) {
        const cs = casingPool[i];
        if (cs.life <= 0) continue;
        cs.life -= dt;
        if (cs.life <= 0) {
          cs.mesh.visible = false;
          continue;
        }
        cs.vy -= 16.5 * dt;
        cs.mesh.position.x += cs.vx * dt;
        const ny = cs.mesh.position.y + cs.vy * dt;
        if (ny <= 0.018) {
          cs.mesh.position.y = 0.018;
          if (cs.vy < -0.5) {
            cs.vy *= -0.42;
            cs.wx *= 0.65;
            cs.wz *= 0.65;
          } else {
            cs.vy = 0;
          }
          const cf = Math.exp(-7.2 * dt);
          cs.vx *= cf;
          cs.vz *= cf;
          cs.wx *= cf;
          cs.wz *= cf;
        } else {
          cs.mesh.position.y = ny;
        }
        cs.mesh.position.z += cs.vz * dt;
        cs.mesh.rotation.x += cs.wx * dt;
        cs.mesh.rotation.z += cs.wz * dt;
      }

      // Update drifting gunpowder muzzle smoke puffs
      for (let i = 0; i < gunSmokePool.length; i++) {
        const sm = gunSmokePool[i];
        if (sm.life <= 0) continue;
        sm.life -= dt;
        if (sm.life <= 0) {
          sm.mesh.visible = false;
          continue;
        }
        const prog = 1 - sm.life / sm.maxLife;
        sm.mesh.position.x += sm.vx * dt;
        sm.mesh.position.y += sm.vy * dt;
        sm.mesh.position.z += sm.vz * dt;
        sm.vx *= Math.exp(-3.2 * dt);
        sm.vz *= Math.exp(-3.2 * dt);
        sm.mesh.scale.setScalar(0.85 + prog * 2.1);
        sm.mat.opacity = Math.max(0, (1 - prog) * 0.28);
      }

      // Update impact sparks
      for (let i = 0; i < sparkPool.length; i++) {
        const sp = sparkPool[i];
        if (sp.life <= 0) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.mesh.visible = false;
          continue;
        }
        sp.vy -= 13.5 * dt;
        sp.mesh.position.x += sp.vx * dt;
        const ny = sp.mesh.position.y + sp.vy * dt;
        sp.mesh.position.y = ny < 0.04 ? 0.04 : ny;
        if (ny < 0.04 && sp.vy < 0) sp.vy *= -0.35;
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.lookAt(
          sp.mesh.position.x + sp.vx,
          sp.mesh.position.y + sp.vy,
          sp.mesh.position.z + sp.vz
        );
      }

      for (let i = 0; i < expFlashLights.length; i++) {
        const fl = expFlashLights[i];
        if (fl.life <= 0) continue;
        fl.life -= dt;
        if (fl.life <= 0) {
          fl.light.visible = false;
          fl.light.intensity = 0;
        } else {
          fl.light.intensity = 42 * (fl.life / fl.maxLife);
        }
      }

      for (let i = 0; i < pulsePool.length; i++) {
        const p = pulsePool[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        const prog = p.life / p.maxLife;
        const sc = 0.25 + prog * p.maxScale;
        p.mesh.scale.setScalar(sc);
        p.mat.opacity = (1 - prog) * 0.82;
      }

      // Focused soldier sensor rays (allocation-free)
      let raySoldier: SoldierSnapshot | undefined;
      let bestAliveFit = -Infinity;
      for (let i = 0; i < soldiers.length; i++) {
        const cand = soldiers[i];
        if (!cand.alive) continue;
        if (cand.id === focusedIdRef.current) {
          raySoldier = cand;
          break;
        }
        if (cand.fitness > bestAliveFit) {
          bestAliveFit = cand.fitness;
          raySoldier = cand;
        }
      }
      if (showSensorsRef.current && raySoldier && raySoldier.alive) {
        sensorLine.visible = true;
        const st = soldierInterp.get(raySoldier.id);
        const ox = st ? st.x : to3DX(raySoldier.x, arenaMap.width);
        const oz = st ? st.z : to3DZ(raySoldier.y, arenaMap.height);
        const baseAng = st ? st.angle : raySoldier.angle;
        const attr = sensorGeo.attributes.position as THREE.BufferAttribute;
        for (let r = 0; r < 4; r++) {
          const dist3D = raySoldier.rays[r] * MAX_RAY_RANGE * WORLD_SCALE;
          const a = baseAng + WALL_RAY_ANGLES[r];
          attr.setXYZ(r * 2, ox, 0.85, oz);
          attr.setXYZ(r * 2 + 1, ox + Math.cos(a) * dist3D, 0.85, oz + Math.sin(a) * dist3D);
        }
        attr.needsUpdate = true;
      } else {
        sensorLine.visible = false;
      }

      // Rain
      if (rainPoints) {
        const attr = rainPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          let y = attr.getY(i) - 24 * dt;
          if (y < 0) y = 24;
          attr.setY(i, y);
        }
        attr.needsUpdate = true;
      }

      // Sync dynamic CQB doors and interior roof cutaway opacity
      const liveDoors = doorsRef?.current ?? [];
      for (let i = 0; i < liveDoors.length; i++) {
        const ds = liveDoors[i];
        const dr = doorRigs.get(ds.id);
        if (!dr) continue;
        dr.curOpenAngle = THREE.MathUtils.damp(dr.curOpenAngle, ds.openAngle, 12, dt);
        const breached = ds.state === 'breached';
        dr.leaf.visible = !breached;
        dr.splinter.visible = breached;
        dr.pivot.rotation.y = -(dr.baseAngle + dr.swingDir * dr.curOpenAngle * (Math.PI * 0.56));
      }
      const targetRoofOpacity = camModeRef.current === 'helmet' ? 0.92 : 0.06;
      for (let i = 0; i < roofMaterials.length; i++) {
        const rm = roofMaterials[i];
        rm.opacity = THREE.MathUtils.damp(rm.opacity, targetRoofOpacity, 8, dt);
        rm.visible = rm.opacity > 0.025;
      }

      // Tactical Multi-Mode Camera System + Spring-Arm Obstacle Avoidance + Trauma Shake
      camTrauma = Math.max(0, camTrauma - dt * 1.85);
      const mode = camModeRef.current;
      const modeChanged = mode !== prevCamMode;
      prevCamMode = mode;
      let targetFov = 50;

      if (mode === 'helmet') {
        const target = raySoldier || soldiers.find((sol) => sol.alive) || soldiers[0];
        if (target) {
          const st = soldierInterp.get(target.id);
          const cx = st ? st.x : to3DX(target.x, arenaMap.width);
          const cz = st ? st.z : to3DZ(target.y, arenaMap.height);
          const cyBase = getClientMapElevationAt(arenaMap, target.x, target.y) * WORLD_SCALE;
          const ang = st ? st.angle : target.angle;
          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const swayY = Math.sin(now * 0.008) * ((st ? st.speed : 0) * 0.028 + 0.012);
          const eyeY = cyBase + (target.crouching ? 1.18 : 1.56) + swayY;
          camera.position.set(cx + cosA * 0.16, eyeY, cz + sinA * 0.16);
          _targetGoal.set(cx + cosA * 12, eyeY - 0.1, cz + sinA * 12);
          controls.target.copy(_targetGoal);
          camera.lookAt(_targetGoal);
          targetFov = target.aiming ? 56 : 74;
          controls.enabled = false;
        }
      } else if (mode === 'follow') {
        const target = raySoldier || soldiers[0];
        if (target) {
          const st = soldierInterp.get(target.id);
          const cx = st ? st.x : to3DX(target.x, arenaMap.width);
          const cz = st ? st.z : to3DZ(target.y, arenaMap.height);
          const cyBase = getClientMapElevationAt(arenaMap, target.x, target.y) * WORLD_SCALE;
          const ang = st ? st.angle : target.angle;
          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const isAim = Boolean(target.aiming && target.alive && !target.reloading);

          // Smooth shoulder swap (Q key or dock button)
          shoulderSmooth = THREE.MathUtils.damp(shoulderSmooth, shoulderSideRef.current, 10, dt);
          const sideOff = (isAim ? 0.68 : 0.84) * shoulderSmooth;
          const armDist = isAim ? 3.55 : 4.55;
          const pivotY = cyBase + (target.crouching ? 1.18 : 1.5);

          // Subtle locomotion breathing sway
          const bobAmt = st ? st.speed * 0.045 : 0;
          const bobY = Math.sin(now * 0.009) * bobAmt;

          _pivotPos.set(cx - sinA * (sideOff * 0.42), pivotY, cz + cosA * (sideOff * 0.42));
          _camGoal.set(
            cx - cosA * armDist - sinA * sideOff,
            cyBase + (target.crouching ? 1.62 : 2.06) + bobY,
            cz - sinA * armDist + cosA * sideOff
          );

          // Asymmetric spring-arm collision pull-in (fast retract, smooth extend)
          const clearT = computeSpringArmClearance(
            _pivotPos.x,
            _pivotPos.y,
            _pivotPos.z,
            _camGoal.x,
            _camGoal.y,
            _camGoal.z,
            obstacleBoxes3D,
            destroyedLookup,
            arenaHalfW,
            arenaHalfH,
            0.4
          );
          const armRate = clearT < armFraction ? 22 : 4.8;
          armFraction = modeChanged ? clearT : THREE.MathUtils.damp(armFraction, clearT, armRate, dt);
          _camGoal.lerpVectors(_pivotPos, _camGoal, armFraction);
          if (_camGoal.y < 0.72) _camGoal.y = 0.72;

          _targetGoal.set(
            cx + cosA * (isAim ? 5.6 : 4.1) - sinA * (sideOff * 0.14),
            cyBase + (target.crouching ? 0.94 : 1.18),
            cz + sinA * (isAim ? 5.6 : 4.1) + cosA * (sideOff * 0.14)
          );

          const followTargetChanged = target.id !== prevFollowTargetId;
          prevFollowTargetId = target.id;
          if (modeChanged || followTargetChanged || camera.position.distanceTo(_camGoal) > 14) {
            camera.position.copy(_camGoal);
            controls.target.copy(_targetGoal);
          } else {
            const posRate = clearT < 0.95 ? 16 : 8.5;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, posRate, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, posRate, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, posRate, dt);

            controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetGoal.x, 10, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetGoal.y, 10, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetGoal.z, 10, dt);
          }

          targetFov = isAim ? (target.role === 'sniper' ? 32 : 39) : 50;
          controls.enabled = false;
          camera.lookAt(controls.target);
        }
      } else if (mode === 'action') {
        prevFollowTargetId = -1;
        // Smart broadcast director camera: tracks blasts, kills, or hottest active firefight
        let focusX = actionFocusX;
        let focusZ = actionFocusZ;
        let orbitDist = 11.5;
        let camHeight = 6.2;

        if (now - actionFocusTime > 2800) {
          let bestScore = -1;
          let sumFx = 0;
          let sumFz = 0;
          let aliveCount = 0;
          for (let i = 0; i < soldiers.length; i++) {
            const a = soldiers[i];
            if (!a.alive) continue;
            const stA = soldierInterp.get(a.id);
            const ax = stA ? stA.x : to3DX(a.x, arenaMap.width);
            const az = stA ? stA.z : to3DZ(a.y, arenaMap.height);
            sumFx += ax;
            sumFz += az;
            aliveCount++;
            let score = (a.firing ? 4.2 : 0) + (a.aiming ? 2.0 : 0) + (a.meleeing ? 4.5 : 0);
            for (let j = 0; j < soldiers.length; j++) {
              const b = soldiers[j];
              if (!b.alive || b.team === a.team) continue;
              const stB = soldierInterp.get(b.id);
              const bx = stB ? stB.x : to3DX(b.x, arenaMap.width);
              const bz = stB ? stB.z : to3DZ(b.y, arenaMap.height);
              const d = Math.hypot(bx - ax, bz - az);
              if (d < 16) score += (16 - d) * 0.35;
            }
            if (score > bestScore) {
              bestScore = score;
              focusX = ax;
              focusZ = az;
            }
          }
          if (bestScore < 0 && aliveCount > 0) {
            focusX = sumFx / aliveCount;
            focusZ = sumFz / aliveCount;
          }
          orbitDist = bestScore > 4 ? 10.2 : 13.5;
          camHeight = bestScore > 4 ? 5.6 : 7.8;
        } else {
          orbitDist = 11.2;
          camHeight = 6.4;
        }

        const sweepAng = now * 0.00024;
        _camGoal.set(
          focusX + Math.cos(sweepAng) * orbitDist,
          camHeight,
          focusZ + Math.sin(sweepAng) * orbitDist
        );
        // Clamp action camera inside compound bounds
        _camGoal.x = Math.max(-arenaHalfW + 1.5, Math.min(arenaHalfW - 1.5, _camGoal.x));
        _camGoal.z = Math.max(-arenaHalfH + 1.5, Math.min(arenaHalfH - 1.5, _camGoal.z));
        _targetGoal.set(focusX, 0.95, focusZ);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 3.2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 3.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 3.2, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetGoal.x, 4.2, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetGoal.y, 4.2, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetGoal.z, 4.2, dt);
        targetFov = 46;
        controls.enabled = false;
        camera.lookAt(controls.target);
      } else if (mode === 'tactical') {
        prevFollowTargetId = -1;
        // Elevated angled broadcast overview drifting gently toward squad center of mass
        let sumX = 0;
        let sumZ = 0;
        let n = 0;
        for (let i = 0; i < soldiers.length; i++) {
          const s = soldiers[i];
          if (!s.alive) continue;
          const st = soldierInterp.get(s.id);
          sumX += st ? st.x : to3DX(s.x, arenaMap.width);
          sumZ += st ? st.z : to3DZ(s.y, arenaMap.height);
          n++;
        }
        const comX = n > 0 ? THREE.MathUtils.clamp(sumX / n * 0.2, -5, 5) : 0;
        const comZ = n > 0 ? THREE.MathUtils.clamp(sumZ / n * 0.2, -4, 4) : 0;
        _camGoal.set(comX, 42, comZ + 28);
        _targetGoal.set(comX, 0.5, comZ - 1.0);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 3.0, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 3.0, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 3.0, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetGoal.x, 3.8, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetGoal.y, 3.8, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetGoal.z, 3.8, dt);
        targetFov = 52;
        controls.enabled = false;
        camera.lookAt(controls.target);
      } else {
        prevFollowTargetId = -1;
        armFraction = 1.0;
        if (modeChanged) {
          camera.position.set(0, 44, 48);
          controls.target.set(0, 0.8, 0);
        }
        controls.enabled = true;
        controls.update();
      }

      // Dynamic FOV kick on explosions + smooth ADS zoom transition
      const fovKick = camTrauma * camTrauma * (mode === 'follow' ? 4.2 : 1.6);
      const nextFov = THREE.MathUtils.damp(camera.fov, targetFov + fovKick, 8.5, dt);
      if (Math.abs(nextFov - camera.fov) > 0.04) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      // Physical trauma camera shake (non-destructive rotational offset after lookAt)
      if (camTrauma > 0.01) {
        const shake = camTrauma * camTrauma;
        const amp = mode === 'follow' ? 0.024 : 0.012;
        camera.rotation.x += Math.sin(now * 0.047) * amp * shake;
        camera.rotation.y += Math.cos(now * 0.053) * amp * shake;
        camera.rotation.z += Math.sin(now * 0.061) * amp * 0.65 * shake;
      }

      // Align visible HP bars strictly parallel to screen after camera moves
      for (let i = 0; i < soldierRigs.length; i++) {
        const rig = soldierRigs[i];
        if (rig.hpBarGroup.visible) {
          rig.hpBarGroup.quaternion.copy(rig.root.quaternion).invert().multiply(camera.quaternion);
        }
      }

      renderer.render(scene, camera);

      if (!document.hidden && !disposed) {
        if (isSoftwareGl) {
          afterSoftwareDraw(renderer, tick, (fn, ms) => {
            frameId = window.setTimeout(fn, ms);
          });
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }
    };

    const scheduleLoop = () => {
      if (disposed || document.hidden || frameId !== 0) return;
      lastTime = performance.now();
      if (isSoftwareGl) {
        frameId = window.setTimeout(tick, 16);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        frameId = 0;
      } else {
        scheduleLoop();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    scheduleLoop();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      frameId = 0;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      for (const p of pulsePool) {
        scene.remove(p.mesh);
        p.mat.dispose();
      }
      for (const sm of gunSmokePool) {
        scene.remove(sm.mesh);
        sm.mat.dispose();
      }
      disposeThreeHierarchy(scene);
      soldierShared.dispose();
      soldierPBR.dispose();
      grenadeTemplates.dispose();
      shadowTex.dispose();
      skyTex.dispose();
      floorPBR.dispose();
      concretePBR.dispose();
      stonePBR.dispose();
      cyberPBR.dispose();
      sandbagPBR.dispose();
      armorPBR.dispose();
      cratePBR.dispose();
      gravelTex.dispose();
      hazardTex.dispose();
      scorchGeo.dispose();
      scorchMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
      casingGeo.dispose();
      casingMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      gunSmokeGeo.dispose();
      aiPathGeo.dispose();
      expGeo.dispose();
      ringPulseGeo.dispose();
      airstrikeLaneGeo.dispose();
      fireZoneGeo.dispose();
      smokeCloudGeo.dispose();
      bulletSlugGeo.dispose();
      tracerWakeGeo.dispose();
      grenadeShadowGeo.dispose();
      copperBulletMat.dispose();
      wakeBulletMat.dispose();
      wakeSniperMat.dispose();
      grenadeShadowMat.dispose();
      envRT?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [sceneVersionKey, soldiersRef, projectilesRef, smokeCloudsRef, dronesRef, deployablesRef, doorsRef, airstrikesRef, fireZonesRef, destroyedObstaclesRef, arenaEventsRef, zoneRadiusRef]);

  return (
    <div className="relative flex-1 w-full min-h-[360px] bg-[#06080D] rounded-xl border border-[#243044] overflow-hidden select-none">
      {/* Contenedor aislado exclusivamente para WebGL */}
      <div
        ref={mountRef}
        aria-label={`Arena táctica 3D con ${squadsMeta.length} escuadrones de 5 soldados autónomos`}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Barra inferior compacta sin backdrop-filter sobre WebGL */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 px-2 py-1.5 bg-[#0B0F19]/95 border border-[#243044] rounded-lg shadow-lg max-w-[96%] overflow-x-auto">
        <button
          type="button"
          aria-pressed={camMode === 'orbit'}
          onClick={() => setCamMode('orbit')}
          className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            camMode === 'orbit'
              ? 'bg-cyan-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          Vista orbital
        </button>
        <button
          type="button"
          aria-pressed={camMode === 'follow'}
          onClick={() => setCamMode('follow')}
          className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            camMode === 'follow'
              ? 'bg-cyan-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Video className="w-3.5 h-3.5" aria-hidden="true" />
          Seguimiento
        </button>
        <button
          type="button"
          aria-pressed={camMode === 'helmet'}
          onClick={() => setCamMode('helmet')}
          className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            camMode === 'helmet'
              ? 'bg-cyan-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          Casco POV
        </button>
        <button
          type="button"
          aria-pressed={camMode === 'action'}
          onClick={() => setCamMode('action')}
          className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            camMode === 'action'
              ? 'bg-cyan-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
          Cámara acción
        </button>
        <button
          type="button"
          aria-pressed={camMode === 'tactical'}
          onClick={() => setCamMode('tactical')}
          className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            camMode === 'tactical'
              ? 'bg-cyan-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Compass className="w-3.5 h-3.5" aria-hidden="true" />
          Táctica aérea
        </button>
        {camMode === 'follow' && (
          <button
            type="button"
            onClick={() => setShoulderSide((prev) => (prev === 1 ? -1 : 1))}
            aria-label="Cambiar hombro de cámara (Q)"
            className="min-h-[34px] px-2 py-1 rounded-md text-xs font-semibold text-slate-200 hover:text-white border-l border-[#243044] pl-2.5 flex items-center gap-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
            {shoulderSide === 1 ? 'Der' : 'Izq'}
          </button>
        )}
        {camMode === 'orbit' && (
          <button
            type="button"
            onClick={() => {
              resetCamTriggerRef.current += 1;
            }}
            aria-label="Restablecer cámara orbital"
            className="min-h-[34px] px-2 py-1 rounded-md text-xs font-semibold text-slate-300 hover:text-white border-l border-[#243044] pl-2.5 flex items-center gap-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Centrar
          </button>
        )}
        <span className="hidden lg:inline text-[11px] text-slate-400 pl-2 border-l border-[#243044] whitespace-nowrap">
          C: cámara · Q: hombro
        </span>
      </div>

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#06080D]/90 text-sm text-slate-200 p-6 text-center">
          Contexto WebGL pausado por el navegador. Cambia a vista 2D o recarga para reanudar 3D.
        </div>
      )}
    </div>
  );
};
