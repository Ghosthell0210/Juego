import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArenaMapData,
  ElevationZone,
  GraphicsQualitySetting,
  GraphicsQualityTier,
  ROLE_LABELS,
  SoldierRole,
  SquadMeta,
  WEAPON_CATALOG,
  WeaponClass,
  WeaponId,
} from '../../shared/types.ts';
import { createSoldierIntentSpriteTexture, SoldierPBRBundle } from './pbrTextures.ts';

export const WORLD_SCALE = 0.05; // 1600px -> 80m, 1000px -> 50m
export const CLIENT_RAMP_RUN_PX = 34;

export interface GraphicsProfile {
  tier: GraphicsQualityTier;
  dprCap: number;
  shadowMapSize: number;
  enableShadows: boolean;
  cornerLightCount: number;
  particleScale: number;
  rainCount: number;
  renderProps: boolean;
  useEnvMap: boolean;
  antialias: boolean;
}

export function detectAdaptiveQualityTier(isSoftwareGl: boolean): GraphicsQualityTier {
  if (isSoftwareGl) return 'low';
  if (typeof navigator === 'undefined') return 'high';
  const ua = navigator.userAgent || '';
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  if (isMobile) {
    if (cores <= 4 || (mem !== undefined && mem <= 3)) return 'low';
    return 'medium';
  }
  if (cores <= 2 || (mem !== undefined && mem <= 2)) return 'low';
  if (cores <= 4 || (mem !== undefined && mem <= 4)) return 'medium';
  return 'high';
}

export function resolveGraphicsQuality(
  setting: GraphicsQualitySetting = 'auto',
  isSoftwareGl = false
): GraphicsProfile {
  const tier: GraphicsQualityTier =
    setting === 'auto' ? detectAdaptiveQualityTier(isSoftwareGl) : isSoftwareGl ? 'low' : setting;
  if (tier === 'low') {
    return {
      tier: 'low',
      dprCap: 1.0,
      shadowMapSize: 512,
      enableShadows: false,
      cornerLightCount: 0,
      particleScale: 0.45,
      rainCount: 160,
      renderProps: false,
      useEnvMap: false,
      antialias: false,
    };
  }
  if (tier === 'medium') {
    return {
      tier: 'medium',
      dprCap: 1.35,
      shadowMapSize: 1024,
      enableShadows: true,
      cornerLightCount: 2,
      particleScale: 0.72,
      rainCount: 260,
      renderProps: true,
      useEnvMap: true,
      antialias: true,
    };
  }
  return {
    tier: 'high',
    dprCap: 2.0,
    shadowMapSize: 2048,
    enableShadows: true,
    cornerLightCount: 4,
    particleScale: 1.0,
    rainCount: 420,
    renderProps: true,
    useEnvMap: true,
    antialias: true,
  };
}

export function getClientElevationAtZones(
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
      factor = Math.min(factor, Math.max(0, Math.min(1, (x - z.x) / CLIENT_RAMP_RUN_PX)));
    }
    if (z.rampSides.includes('e')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (z.x + z.w - x) / CLIENT_RAMP_RUN_PX)));
    }
    if (z.rampSides.includes('n')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (y - z.y) / CLIENT_RAMP_RUN_PX)));
    }
    if (z.rampSides.includes('s')) {
      factor = Math.min(factor, Math.max(0, Math.min(1, (z.y + z.h - y) / CLIENT_RAMP_RUN_PX)));
    }
    const h = z.elevation * factor;
    if (h > maxZ) maxZ = h;
  }
  return maxZ;
}

export function getClientMapElevationAt(map: ArenaMapData, x: number, y: number): number {
  return getClientElevationAtZones(map.elevationZones, x, y);
}

export function to3DX(x: number, mapWidth: number): number {
  return (x - mapWidth * 0.5) * WORLD_SCALE;
}

export function to3DZ(y: number, mapHeight: number): number {
  return (y - mapHeight * 0.5) * WORLD_SCALE;
}

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function createStudioRenderer(
  container: HTMLElement,
  isSoftwareGl: boolean,
  quality?: GraphicsProfile
): { renderer: THREE.WebGLRenderer; envRT: THREE.WebGLRenderTarget | null; envTex: THREE.Texture | null } {
  const prof = quality ?? resolveGraphicsQuality('auto', isSoftwareGl);
  const renderer = new THREE.WebGLRenderer({
    antialias: prof.antialias && !isSoftwareGl,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: isSoftwareGl,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, prof.dprCap));
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.shadowMap.enabled = prof.enableShadows && !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  let envRT: THREE.WebGLRenderTarget | null = null;
  let envTex: THREE.Texture | null = null;
  if (prof.useEnvMap && !isSoftwareGl) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      envTex = envRT.texture;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      envRT = null;
      envTex = null;
    }
  }

  return { renderer, envRT, envTex };
}

export function afterSoftwareDraw(
  renderer: THREE.WebGLRenderer,
  cb: () => void,
  scheduleTimer: (fn: () => void, ms: number) => void
): void {
  try {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (!sync) {
          scheduleTimer(cb, 80);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          scheduleTimer(poll, 5);
        } else {
          gl.deleteSync(sync);
          scheduleTimer(cb, 80);
        }
      };
      scheduleTimer(poll, 5);
      return;
    }
  } catch {
    // fallback if WebGL2 sync not supported
  }
  scheduleTimer(cb, 80);
}

export function createRadialShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTacticalFloorTexture(isWet: boolean, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = isWet ? '#0D1522' : '#151D2B';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concrete grain
  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Expansion slab joints (256x256 quads)
  ctx.strokeStyle = isWet ? 'rgba(30, 58, 95, 0.45)' : 'rgba(71, 85, 105, 0.38)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 253, 253);
  ctx.strokeRect(257.5, 1.5, 253, 253);
  ctx.strokeRect(1.5, 257.5, 253, 253);
  ctx.strokeRect(257.5, 257.5, 253, 253);

  // Corner anchor rivets
  ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
  for (const sx of [0, 256]) {
    for (const sy of [0, 256]) {
      ctx.fillRect(sx + 10, sy + 10, 5, 5);
      ctx.fillRect(sx + 241, sy + 10, 5, 5);
      ctx.fillRect(sx + 10, sy + 241, 5, 5);
      ctx.fillRect(sx + 241, sy + 241, 5, 5);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

export interface SoldierSharedAssets {
  balaclavaMat: THREE.MeshStandardMaterial;
  gunMetalMat: THREE.MeshStandardMaterial;
  darkSteelMat: THREE.MeshStandardMaterial;
  boltSteelMat: THREE.MeshStandardMaterial;
  polymerMat: THREE.MeshStandardMaterial;
  fdeMat: THREE.MeshStandardMaterial;
  bootMats: THREE.MeshStandardMaterial[];
  lensMat: THREE.MeshPhysicalMaterial;
  lensSniperMat: THREE.MeshPhysicalMaterial;
  crossMat: THREE.MeshStandardMaterial;
  flashCoreMat: THREE.MeshBasicMaterial;
  flashOuterMat: THREE.MeshBasicMaterial;
  focusRingMat: THREE.MeshBasicMaterial;
  healRingMat: THREE.MeshBasicMaterial;
  reloadRingMat: THREE.MeshBasicMaterial;
  stunRingMat: THREE.MeshBasicMaterial;
  hpBgMat: THREE.MeshBasicMaterial;
  hitboxMat: THREE.MeshBasicMaterial;
  shadowGeo: THREE.BufferGeometry;
  focusRingGeo: THREE.BufferGeometry;
  healRingGeo: THREE.BufferGeometry;
  reloadRingGeo: THREE.BufferGeometry;
  stunRingGeo: THREE.BufferGeometry;
  hipGeo: THREE.BufferGeometry;
  beltGeo: THREE.BufferGeometry;
  thighGeo: THREE.BufferGeometry;
  shinGeo: THREE.BufferGeometry;
  kneePadGeo: THREE.BufferGeometry;
  bootShaftGeo: THREE.BufferGeometry;
  bootVampGeo: THREE.BufferGeometry;
  torsoGeo: THREE.BufferGeometry;
  plateGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  neckGeo: THREE.BufferGeometry;
  helmetGeo: THREE.BufferGeometry;
  deltGeo: THREE.BufferGeometry;
  elbowCapGeo: THREE.BufferGeometry;
  gloveGeo: THREE.BufferGeometry;
  flashJetGeo: THREE.BufferGeometry;
  flashCoreGeo: THREE.BufferGeometry;
  flashCrossGeo: THREE.BufferGeometry;
  hpBgGeo: THREE.BufferGeometry;
  hpFillGeo: THREE.BufferGeometry;
  hitboxGeo: THREE.BufferGeometry;
  heldGrenadeBodyMat: THREE.MeshStandardMaterial;
  heldGrenadeRingMat: THREE.MeshStandardMaterial;
  heldGrenadeGeo: THREE.BufferGeometry;
  heldGrenadeRingGeo: THREE.BufferGeometry;
  dispose: () => void;
}

export function createSoldierSharedAssets(pbr?: SoldierPBRBundle): SoldierSharedAssets {
  const balaclavaMat = new THREE.MeshStandardMaterial({
    color: 0x1c1f21,
    bumpMap: pbr?.bduBump ?? null,
    bumpScale: 0.01,
    roughness: 0.95,
    metalness: 0.02,
  });
  const bootMats = [0, 1, 2, 3, 4, 5].map(
    (teamIdx) =>
      new THREE.MeshStandardMaterial({
        color: teamIdx === 1 ? 0x4b4032 : teamIdx === 5 ? 0x3f2e24 : 0x1d1e1c,
        bumpMap: pbr?.leatherBump ?? null,
        bumpScale: 0.018,
        roughness: 0.78,
        metalness: 0.06,
      })
  );
  const gunMetalMat = new THREE.MeshStandardMaterial({
    color: pbr ? 0x3b424c : 0x262c34,
    map: pbr?.gunMetalMap ?? null,
    bumpMap: pbr?.gunMetalBump ?? null,
    bumpScale: 0.014,
    roughness: 0.38,
    metalness: 0.88,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x15191f,
    bumpMap: pbr?.gunMetalBump ?? null,
    bumpScale: 0.01,
    roughness: 0.3,
    metalness: 0.92,
  });
  const boltSteelMat = new THREE.MeshStandardMaterial({
    color: 0x7a8594,
    roughness: 0.24,
    metalness: 0.94,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x1f2226,
    bumpMap: pbr?.polymerBump ?? null,
    bumpScale: 0.014,
    roughness: 0.74,
    metalness: 0.08,
  });
  const fdeMat = new THREE.MeshStandardMaterial({
    color: 0x6e5f47,
    bumpMap: pbr?.polymerBump ?? null,
    bumpScale: 0.012,
    roughness: 0.68,
    metalness: 0.12,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x182128,
    roughness: 0.08,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 1.0,
  });
  const lensSniperMat = new THREE.MeshPhysicalMaterial({
    color: 0x1f3a4d,
    roughness: 0.08,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 1.0,
  });
  const crossMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.72, metalness: 0.04 });
  const flashCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfff7dc,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flashOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff8c24,
    transparent: true,
    opacity: 0.68,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const focusRingMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide });
  const healRingMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
  });
  const reloadRingMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  const stunRingMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9 });
  const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x06080d, side: THREE.DoubleSide });
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const heldGrenadeBodyMat = new THREE.MeshStandardMaterial({
    color: 0x3f5327,
    roughness: 0.6,
    metalness: 0.25,
  });
  const heldGrenadeRingMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.75,
    roughness: 0.4,
  });

  const shadowGeo = new THREE.PlaneGeometry(1.32, 1.32).rotateX(-Math.PI / 2);
  const focusRingGeo = new THREE.RingGeometry(0.76, 0.9, 32).rotateX(-Math.PI / 2);
  const healRingGeo = new THREE.RingGeometry(0.84, 1.0, 32).rotateX(-Math.PI / 2);
  const reloadRingGeo = new THREE.RingGeometry(0.55, 0.65, 24, 1, 0, Math.PI * 1.45).rotateX(-Math.PI / 2);
  const stunRingGeo = new THREE.TorusGeometry(0.58, 0.03, 8, 24).rotateX(Math.PI / 2);
  const hipGeo = new THREE.CapsuleGeometry(0.122, 0.14, 6, 12).rotateX(Math.PI / 2);
  const beltGeo = new THREE.CylinderGeometry(0.148, 0.156, 0.075, 16);
  const thighGeo = new THREE.CapsuleGeometry(0.082, 0.28, 6, 12);
  const shinGeo = new THREE.CapsuleGeometry(0.066, 0.26, 6, 12);
  const kneePadGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const bootShaftGeo = new THREE.CylinderGeometry(0.058, 0.062, 0.15, 10);
  const bootVampGeo = new THREE.SphereGeometry(0.066, 10, 8);
  const torsoProfile = [
    new THREE.Vector2(0.115, 0.0),
    new THREE.Vector2(0.132, 0.14),
    new THREE.Vector2(0.165, 0.34),
    new THREE.Vector2(0.178, 0.44),
    new THREE.Vector2(0.115, 0.51),
    new THREE.Vector2(0.065, 0.52),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 16);
  const plateGeo = makeBeveledExtrude(
    [
      [-0.145, 0.11],
      [0.145, 0.11],
      [0.145, 0.36],
      [0.095, 0.445],
      [-0.095, 0.445],
      [-0.145, 0.36],
    ],
    0.048,
    0.012
  );
  plateGeo.rotateY(Math.PI / 2);
  const headGeo = new THREE.SphereGeometry(0.118, 16, 14);
  const neckGeo = new THREE.CylinderGeometry(0.084, 0.096, 0.11, 12);
  const helmetProfile = [
    new THREE.Vector2(0.146, 0.0),
    new THREE.Vector2(0.148, 0.028),
    new THREE.Vector2(0.141, 0.075),
    new THREE.Vector2(0.122, 0.118),
    new THREE.Vector2(0.082, 0.148),
    new THREE.Vector2(0.032, 0.16),
    new THREE.Vector2(0.0, 0.162),
  ];
  const helmetGeo = new THREE.LatheGeometry(helmetProfile, 18);
  const deltGeo = new THREE.SphereGeometry(0.072, 10, 8);
  const elbowCapGeo = new THREE.SphereGeometry(0.048, 8, 8);
  const gloveGeo = new THREE.SphereGeometry(0.042, 10, 8);
  const flashJetGeo = new THREE.ConeGeometry(0.075, 0.42, 8).rotateZ(-Math.PI / 2);
  const flashCoreGeo = new THREE.ConeGeometry(0.04, 0.2, 8).rotateZ(-Math.PI / 2);
  const flashCrossGeo = new THREE.PlaneGeometry(0.28, 0.22);
  const hpBgGeo = new THREE.PlaneGeometry(0.62, 0.068);
  const hpFillGeo = new THREE.PlaneGeometry(0.58, 0.044);
  const hitboxGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.95, 10);
  const heldGrenadeGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const heldGrenadeRingGeo = new THREE.TorusGeometry(0.066, 0.011, 6, 12).rotateX(Math.PI / 2);

  const allMats: THREE.Material[] = [
    balaclavaMat,
    gunMetalMat,
    darkSteelMat,
    boltSteelMat,
    polymerMat,
    fdeMat,
    ...bootMats,
    lensMat,
    lensSniperMat,
    crossMat,
    flashCoreMat,
    flashOuterMat,
    focusRingMat,
    healRingMat,
    reloadRingMat,
    stunRingMat,
    hpBgMat,
    hitboxMat,
    heldGrenadeBodyMat,
    heldGrenadeRingMat,
  ];
  const allGeos: THREE.BufferGeometry[] = [
    shadowGeo,
    focusRingGeo,
    healRingGeo,
    reloadRingGeo,
    stunRingGeo,
    hipGeo,
    beltGeo,
    thighGeo,
    shinGeo,
    kneePadGeo,
    bootShaftGeo,
    bootVampGeo,
    torsoGeo,
    plateGeo,
    headGeo,
    neckGeo,
    helmetGeo,
    deltGeo,
    elbowCapGeo,
    gloveGeo,
    flashJetGeo,
    flashCoreGeo,
    flashCrossGeo,
    hpBgGeo,
    hpFillGeo,
    hitboxGeo,
    heldGrenadeGeo,
    heldGrenadeRingGeo,
  ];

  return {
    balaclavaMat,
    gunMetalMat,
    darkSteelMat,
    boltSteelMat,
    polymerMat,
    fdeMat,
    bootMats,
    lensMat,
    lensSniperMat,
    crossMat,
    flashCoreMat,
    flashOuterMat,
    focusRingMat,
    healRingMat,
    reloadRingMat,
    stunRingMat,
    hpBgMat,
    hitboxMat,
    shadowGeo,
    focusRingGeo,
    healRingGeo,
    reloadRingGeo,
    stunRingGeo,
    hipGeo,
    beltGeo,
    thighGeo,
    shinGeo,
    kneePadGeo,
    bootShaftGeo,
    bootVampGeo,
    torsoGeo,
    plateGeo,
    headGeo,
    neckGeo,
    helmetGeo,
    deltGeo,
    elbowCapGeo,
    gloveGeo,
    flashJetGeo,
    flashCoreGeo,
    flashCrossGeo,
    hpBgGeo,
    hpFillGeo,
    hitboxGeo,
    heldGrenadeBodyMat,
    heldGrenadeRingMat,
    heldGrenadeGeo,
    heldGrenadeRingGeo,
    dispose: () => {
      for (const m of allMats) m.dispose();
      for (const g of allGeos) g.dispose();
    },
  };
}


export interface SoldierRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  pelvis: THREE.Group;
  torsoPivot: THREE.Group;
  headGroup: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  footL: THREE.Group;
  footR: THREE.Group;
  armLPivot: THREE.Group;
  elbowLPivot: THREE.Group;
  armRPivot: THREE.Group;
  elbowRPivot: THREE.Group;
  weaponPivot: THREE.Group;
  weaponGroup: THREE.Group;
  weaponId?: WeaponId;
  syncWeapon: (weaponId?: WeaponId) => void;
  heldGrenade: THREE.Group;
  muzzleFlash: THREE.Object3D;
  shadowPlane: THREE.Mesh;
  focusRing: THREE.Mesh;
  healRing: THREE.Mesh;
  reloadRing: THREE.Mesh;
  stunRing: THREE.Mesh;
  hpFill: THREE.Mesh;
  hpBarGroup: THREE.Group;
  intentSprite: THREE.Sprite;
  lastIntentText: string;
  flashlightCone: THREE.Mesh | null;
  shieldGroup: THREE.Group;
  hitbox: THREE.Mesh;
  aliveMats: { mat: THREE.MeshStandardMaterial; baseColor: number }[];
}

function createSoldierTagTexture(label: string, colorHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 40;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(6, 8, 13, 0.85)';
  ctx.beginPath();
  ctx.roundRect(6, 4, 116, 32, 8);
  ctx.fill();
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(label, 64, 21);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBeveledExtrude(
  pts: [number, number][],
  depth: number,
  bevel = 0.004
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function roleFallbackWeaponClass(role: SoldierRole): WeaponClass {
  if (role === 'sniper') return 'sniper';
  if (role === 'cqb') return 'smg';
  if (role === 'medic') return 'carbine';
  return 'rifle';
}

function buildModernWeapon3D(
  role: SoldierRole,
  gunMetalMat: THREE.MeshStandardMaterial,
  darkSteelMat: THREE.MeshStandardMaterial,
  boltSteelMat: THREE.MeshStandardMaterial,
  polymerMat: THREE.MeshStandardMaterial,
  fdeMat: THREE.MeshStandardMaterial,
  lensMat: THREE.MeshPhysicalMaterial,
  squadTapeMat: THREE.MeshStandardMaterial,
  weaponId?: WeaponId
): { group: THREE.Group; muzzleX: number; muzzleY: number } {
  const g = new THREE.Group();
  const wSpec = weaponId ? WEAPON_CATALOG[weaponId] : undefined;
  const wClass: WeaponClass = wSpec?.weaponClass ?? roleFallbackWeaponClass(role);
  const isSniper = wClass === 'sniper';
  const isDmr = wClass === 'dmr';
  const isLmg = wClass === 'lmg';
  const isBattleRifle = wClass === 'battle_rifle';
  const isShotgun = wClass === 'shotgun';
  const isSmg = wClass === 'smg';
  const isPistol = wClass === 'pistol';
  const isLauncher = wClass === 'launcher';
  const isLongPrecision = isSniper || isDmr;

  const furnitureMat = isLongPrecision || isBattleRifle ? fdeMat : polymerMat;
  const handguardMat = wClass === 'carbine' || isDmr ? fdeMat : gunMetalMat;

  // Compact tactical sidearm silhouette (USP .45 / Glock 19 / Desert Eagle)
  if (isPistol) {
    const isDeagle = weaponId === 'deagle';
    const slideLen = isDeagle ? 0.27 : 0.21;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(slideLen * 0.92, 0.032, 0.034), polymerMat);
    frame.position.set(0.05, -0.004, 0);
    const slide = new THREE.Mesh(
      new THREE.BoxGeometry(slideLen, isDeagle ? 0.042 : 0.036, 0.036),
      isDeagle ? boltSteelMat : gunMetalMat
    );
    slide.position.set(0.052, 0.028, 0);
    slide.castShadow = true;
    const grip = new THREE.Mesh(
      makeBeveledExtrude(
        [
          [-0.045, -0.015],
          [0.0, -0.015],
          [-0.026, -0.12],
          [-0.068, -0.114],
        ],
        0.028,
        0.003
      ),
      polymerMat
    );
    const magBase = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.016, 0.03), squadTapeMat);
    magBase.position.set(-0.046, -0.122, 0);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 0.05, 10).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    barrel.position.set(0.052 + slideLen * 0.5 + 0.015, 0.026, 0);
    const sup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, isDeagle ? 0.04 : 0.11, 10).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    sup.position.set(0.052 + slideLen * 0.5 + (isDeagle ? 0.025 : 0.07), 0.026, 0);
    g.add(frame, slide, grip, magBase, barrel, sup);
    return {
      group: g,
      muzzleX: 0.052 + slideLen * 0.5 + (isDeagle ? 0.045 : 0.125),
      muzzleY: 0.026,
    };
  }

  // M32 40mm 6-Shot Revolving Grenade Launcher
  if (isLauncher) {
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.082, 0.062), gunMetalMat);
    rec.position.set(0.04, 0.005, 0);
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.078, 0.125, 12).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    drum.position.set(0.085, -0.008, 0);
    drum.castShadow = true;
    const drumBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.081, 0.081, 0.024, 12).rotateZ(Math.PI / 2),
      squadTapeMat
    );
    drumBand.position.set(0.085, -0.008, 0);
    const barrel40 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.034, 0.34, 12).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    barrel40.position.set(0.30, 0.022, 0);
    barrel40.castShadow = true;
    const handguardRail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, 0.048), polymerMat);
    handguardRail.position.set(0.28, -0.015, 0);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.11, 0.032), polymerMat);
    grip.position.set(-0.04, -0.068, 0);
    grip.rotation.z = 0.25;
    const vfg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.095, 8), polymerMat);
    vfg.position.set(0.26, -0.068, 0);
    const stockTube = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.036, 0.038), darkSteelMat);
    stockTube.position.set(-0.17, 0.012, 0);
    const buttpad = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.115, 0.044), polymerMat);
    buttpad.position.set(-0.28, -0.014, 0);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.044, 0.034), fdeMat);
    sight.position.set(0.05, 0.066, 0);
    g.add(rec, drum, drumBand, barrel40, handguardRail, grip, vfg, stockTube, buttpad, sight);
    return { group: g, muzzleX: 0.48, muzzleY: 0.022 };
  }

  // Receiver dimensions by real military platform
  const recLen = isSniper
    ? 0.37
    : isDmr || isLmg
    ? 0.32
    : isBattleRifle
    ? 0.30
    : isShotgun
    ? 0.28
    : isSmg
    ? 0.22
    : wClass === 'carbine'
    ? 0.25
    : 0.28;
  const recH = isLmg ? 0.088 : isLongPrecision || isBattleRifle ? 0.072 : 0.068;
  const recW = isLmg ? 0.064 : 0.044;
  const recGeo = makeBeveledExtrude(
    [
      [-0.08, -recH * 0.45],
      [recLen - 0.08, -recH * 0.45],
      [recLen - 0.08, recH * 0.55],
      [-0.055, recH * 0.55],
      [-0.08, recH * 0.25],
    ],
    recW,
    0.005
  );
  const receiver = new THREE.Mesh(recGeo, gunMetalMat);
  receiver.castShadow = true;
  g.add(receiver);

  // Machined ejection port + visible steel bolt carrier + charging handle + brass deflector
  const boltCarrier = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.022, 0.008), boltSteelMat);
  boltCarrier.position.set(0.068, 0.016, recW * 0.5 + 0.002);
  const deflector = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.016), darkSteelMat);
  deflector.position.set(0.015, 0.014, recW * 0.5 + 0.007);
  const chargingHandle = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.014, 0.036), darkSteelMat);
  chargingHandle.position.set(-0.076, 0.033, 0);
  g.add(boltCarrier, deflector, chargingHandle);

  // Ergonomic angled pistol grip + trigger guard + curved trigger
  const gripGeo = makeBeveledExtrude(
    [
      [-0.045, -0.025],
      [-0.002, -0.025],
      [-0.028, -0.125],
      [-0.072, -0.118],
    ],
    0.03,
    0.003
  );
  const grip = new THREE.Mesh(gripGeo, furnitureMat);
  grip.castShadow = true;
  g.add(grip);

  const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.009, 0.018), darkSteelMat);
  triggerGuard.position.set(0.025, -0.052, 0);
  const triggerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.022, 0.006), darkSteelMat);
  triggerBlade.position.set(0.022, -0.036, 0);
  triggerBlade.rotation.z = 0.22;
  g.add(triggerGuard, triggerBlade);

  // Magazine well + class-specific magazine silhouette
  if (!isShotgun) {
    const magWell = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.055, 0.038), gunMetalMat);
    magWell.position.set(0.088, -0.042, 0);
    g.add(magWell);
  }

  if (isLmg) {
    // 100/200-rd belt-fed LMG ammo box + brass cartridge link strip
    const boxMag = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.135, 0.095), fdeMat);
    boxMag.position.set(0.095, -0.105, 0);
    boxMag.castShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.024, 0.1), squadTapeMat);
    band.position.set(0.095, -0.145, 0);
    const carryHandle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.016), darkSteelMat);
    carryHandle.position.set(0.14, 0.082, 0.026);
    g.add(boxMag, band, carryHandle);
  } else if (isShotgun) {
    // Tubular underbarrel shell magazine + ribbed pump/forearm
    const tubeMag = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.34, 10).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    tubeMag.position.set(0.32, -0.016, 0);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.048), polymerMat);
    pump.position.set(0.28, -0.02, 0);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.042, 0.05), squadTapeMat);
    band.position.set(0.12, -0.018, 0);
    g.add(tubeMag, pump, band);
  } else if (isLongPrecision || isBattleRifle) {
    // 20-rd straight-curved 7.62/.338 precision steel mag
    const magGeo = makeBeveledExtrude(
      [
        [0.058, -0.055],
        [0.124, -0.055],
        [0.132, -0.178],
        [0.068, -0.178],
      ],
      0.03,
      0.003
    );
    const mag = new THREE.Mesh(magGeo, isBattleRifle ? fdeMat : darkSteelMat);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.02, 0.034), squadTapeMat);
    band.position.set(0.098, -0.145, 0);
    g.add(mag, band);
  } else {
    // Curved 30-rd PMAG / SMG stick mag
    const curveDrop = isSmg ? -0.195 : -0.188;
    const curveShift = isSmg ? 0.048 : 0.038;
    const magW = isSmg ? 0.04 : 0.058;
    const magGeo = makeBeveledExtrude(
      [
        [0.062, -0.055],
        [0.062 + magW, -0.055],
        [0.062 + magW + curveShift * 0.45, -0.12],
        [0.062 + magW + curveShift, curveDrop],
        [0.062 + curveShift, curveDrop - 0.006],
        [0.062 + curveShift * 0.45, -0.122],
      ],
      isSmg ? 0.024 : 0.028,
      0.003
    );
    const mag = new THREE.Mesh(magGeo, isSmg ? darkSteelMat : polymerMat);
    const band = new THREE.Mesh(new THREE.BoxGeometry(magW + 0.005, 0.02, 0.033), squadTapeMat);
    band.position.set(0.062 + magW * 0.5 + curveShift * 0.72, curveDrop + 0.032, 0);
    band.rotation.z = 0.25;
    g.add(mag, band);
  }

  // Handguard (free-float M-LOK / quad rail) + continuous top Picatinny rail
  const hgStart = recLen - 0.08;
  const hgLen = isSniper
    ? 0.37
    : isDmr || isLmg || isBattleRifle
    ? 0.31
    : isShotgun
    ? 0.22
    : isSmg
    ? 0.14
    : wClass === 'carbine'
    ? 0.19
    : 0.26;
  const hgGeo = makeBeveledExtrude(
    [
      [hgStart, -0.025],
      [hgStart + hgLen, -0.022],
      [hgStart + hgLen, 0.036],
      [hgStart, 0.036],
    ],
    isLmg ? 0.056 : 0.046,
    0.004
  );
  const handguard = new THREE.Mesh(hgGeo, handguardMat);
  handguard.castShadow = true;
  g.add(handguard);

  const slotCount = isLongPrecision || isLmg ? 5 : isSmg ? 2 : 4;
  for (let i = 0; i < slotCount; i++) {
    const sx = hgStart + 0.032 + i * ((hgLen - 0.04) / Math.max(1, slotCount));
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.012, 0.06), darkSteelMat);
    slot.position.set(sx, 0.006, 0);
    g.add(slot);
  }

  const railLen = recLen + hgLen - 0.04;
  const railStart = -0.05;
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.012, 0.024), darkSteelMat);
  topRail.position.set(railStart + railLen * 0.5, 0.043, 0);
  g.add(topRail);

  // Exposed barrel + gas block + muzzle device
  const barrelLen = isSniper
    ? 0.43
    : isDmr || isLmg
    ? 0.31
    : isBattleRifle
    ? 0.26
    : isShotgun
    ? 0.25
    : isSmg
    ? 0.08
    : wClass === 'carbine'
    ? 0.16
    : 0.22;
  const barrelStart = hgStart + hgLen;
  const barrelRad = isSniper || isLmg ? 0.0155 : isShotgun ? 0.0145 : 0.0115;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(barrelRad * 0.92, barrelRad, barrelLen, 12).rotateZ(Math.PI / 2),
    isSniper ? boltSteelMat : darkSteelMat
  );
  barrel.position.set(barrelStart + barrelLen * 0.5, 0.011, 0);
  barrel.castShadow = true;
  const gasBlock = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.032, 0.024), darkSteelMat);
  gasBlock.position.set(barrelStart + Math.min(0.04, barrelLen * 0.25), 0.016, 0);
  g.add(barrel, gasBlock);

  let muzzleEndX = barrelStart + barrelLen;

  if (isSniper || isBattleRifle || isLmg) {
    const brakeLen = isSniper ? 0.088 : 0.068;
    const brake = new THREE.Mesh(new THREE.BoxGeometry(brakeLen, 0.032, 0.042), darkSteelMat);
    brake.position.set(muzzleEndX + brakeLen * 0.5 - 0.012, 0.011, 0);
    brake.castShadow = true;
    const port1 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.046), gunMetalMat);
    port1.position.set(muzzleEndX + 0.016, 0.011, 0);
    g.add(brake, port1);
    muzzleEndX += brakeLen - 0.012;
  } else if (isSmg || weaponId === 'vss') {
    const supLen = isSmg ? 0.16 : 0.15;
    const supRad = 0.022;
    const supStart = barrelStart + barrelLen - 0.03;
    const suppressor = new THREE.Mesh(
      new THREE.CylinderGeometry(supRad, supRad, supLen, 12).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    suppressor.position.set(supStart + supLen * 0.5, 0.011, 0);
    suppressor.castShadow = true;
    g.add(suppressor);
    muzzleEndX = supStart + supLen;
  } else {
    const hiderLen = 0.06;
    const hider = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.015, hiderLen, 10).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    hider.position.set(muzzleEndX + hiderLen * 0.5 - 0.004, 0.011, 0);
    g.add(hider);
    muzzleEndX += hiderLen - 0.004;
  }

  // Stock by weapon class
  if (isLongPrecision || isLmg || isBattleRifle) {
    const stockGeo = makeBeveledExtrude(
      [
        [-0.31, -0.055],
        [-0.08, -0.018],
        [-0.08, 0.038],
        [-0.31, 0.032],
      ],
      0.036,
      0.004
    );
    const stock = new THREE.Mesh(stockGeo, furnitureMat);
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.034), polymerMat);
    cheek.position.set(-0.18, 0.044, 0);
    const buttpad = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.115, 0.04), polymerMat);
    buttpad.position.set(-0.316, -0.014, 0);
    g.add(stock, cheek, buttpad);
  } else if (isSmg) {
    for (const side of [-0.018, 0.018]) {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.006, 0.006, 0.21, 6).rotateZ(Math.PI / 2),
        darkSteelMat
      );
      rod.position.set(-0.17, 0.012, side);
      g.add(rod);
    }
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.105, 0.044), polymerMat);
    pad.position.set(-0.275, -0.012, 0);
    g.add(pad);
  } else {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.19, 8).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    tube.position.set(-0.17, 0.02, 0);
    const stockGeo = makeBeveledExtrude(
      [
        [-0.295, -0.075],
        [-0.14, 0.005],
        [-0.14, 0.038],
        [-0.295, 0.036],
      ],
      0.042,
      0.004
    );
    const stock = new THREE.Mesh(stockGeo, polymerMat);
    const buttpad = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.115, 0.044), darkSteelMat);
    buttpad.position.set(-0.3, -0.02, 0);
    g.add(tube, stock, buttpad);
  }

  // Optics & Tactical Attachments
  if (isLongPrecision) {
    const scopeProfile = [
      new THREE.Vector2(0.024, 0),
      new THREE.Vector2(0.024, 0.08),
      new THREE.Vector2(0.016, 0.1),
      new THREE.Vector2(0.016, 0.22),
      new THREE.Vector2(0.028, 0.27),
      new THREE.Vector2(0.028, 0.34),
      new THREE.Vector2(0.023, 0.34),
    ];
    const scopeGeo = new THREE.LatheGeometry(scopeProfile, 14);
    scopeGeo.rotateZ(-Math.PI / 2);
    const scope = new THREE.Mesh(scopeGeo, darkSteelMat);
    scope.position.set(-0.07, 0.088, 0);
    scope.castShadow = true;
    const objLens = new THREE.Mesh(new THREE.CircleGeometry(0.023, 12).rotateY(Math.PI / 2), lensMat);
    objLens.position.set(0.271, 0.088, 0);
    const turretTop = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.026, 10), gunMetalMat);
    turretTop.position.set(0.095, 0.112, 0);
    for (const side of [-0.024, 0.024]) {
      const bipodLeg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.007, 0.008, 0.18, 6).rotateZ(Math.PI / 2),
        darkSteelMat
      );
      bipodLeg.position.set(hgStart + hgLen - 0.1, -0.042, side);
      g.add(bipodLeg);
    }
    g.add(scope, objLens, turretTop);
  } else if (wClass === 'rifle' || wClass === 'carbine' || isBattleRifle || isLmg) {
    const holoHood = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, 0.042), isBattleRifle ? fdeMat : darkSteelMat);
    holoHood.position.set(0.075, 0.073, 0);
    const holoGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.03).rotateY(Math.PI / 2), lensMat);
    holoGlass.position.set(0.11, 0.075, 0);
    const magnifier = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.074, 10).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    magnifier.position.set(-0.005, 0.074, 0);
    const peqBox = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.024, 0.052), fdeMat);
    peqBox.position.set(hgStart + hgLen - 0.06, 0.058, 0);
    g.add(holoHood, holoGlass, magnifier, peqBox);
    if (isLmg) {
      for (const side of [-0.03, 0.03]) {
        const bipodLeg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.009, 0.19, 6).rotateZ(Math.PI / 2),
          darkSteelMat
        );
        bipodLeg.position.set(hgStart + hgLen - 0.09, -0.044, side);
        g.add(bipodLeg);
      }
    }
  } else {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.026, 0.024), darkSteelMat);
    riser.position.set(0.065, 0.059, 0);
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.058, 10).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    tube.position.set(0.065, 0.08, 0);
    const dotLens = new THREE.Mesh(new THREE.CircleGeometry(0.013, 10).rotateY(Math.PI / 2), lensMat);
    dotLens.position.set(0.095, 0.08, 0);
    g.add(riser, tube, dotLens);
  }

  return {
    group: g,
    muzzleX: muzzleEndX + 0.015,
    muzzleY: 0.011,
  };
}

/**
 * Builds a sculpted, articulated Special Forces operator facing +X, boots grounded at y = 0.
 * Real-world height ~1.82m with multicam BDU PBR, Cordura plate carrier, FAST helmet, NVGs,
 * ComTac headset, subtle squad ID patches/armbands/IR strobe, and modern suppressed weapon.
 */
export function createSoldier3D(
  id: number,
  team: number,
  role: SoldierRole,
  squad: SquadMeta,
  shadowTex: THREE.Texture,
  isWet: boolean,
  pbr?: SoldierPBRBundle,
  shared?: SoldierSharedAssets
): SoldierRig3D {
  const root = new THREE.Group();
  root.userData.entityId = id;

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const shadowGeo = shared?.shadowGeo ?? new THREE.PlaneGeometry(1.32, 1.32).rotateX(-Math.PI / 2);
  const shadowPlane = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    })
  );
  shadowPlane.position.y = 0.015;
  root.add(shadowPlane);

  const focusRing = new THREE.Mesh(
    shared?.focusRingGeo ?? new THREE.RingGeometry(0.76, 0.9, 32).rotateX(-Math.PI / 2),
    shared?.focusRingMat ?? new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })
  );
  focusRing.position.y = 0.025;
  focusRing.visible = false;
  root.add(focusRing);

  const healRing = new THREE.Mesh(
    shared?.healRingGeo ?? new THREE.RingGeometry(0.84, 1.0, 32).rotateX(-Math.PI / 2),
    shared?.healRingMat ??
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      })
  );
  healRing.position.y = 0.03;
  healRing.visible = false;
  root.add(healRing);

  const reloadRing = new THREE.Mesh(
    shared?.reloadRingGeo ??
      new THREE.RingGeometry(0.55, 0.65, 24, 1, 0, Math.PI * 1.45).rotateX(-Math.PI / 2),
    shared?.reloadRingMat ??
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      })
  );
  reloadRing.position.y = 1.98;
  reloadRing.visible = false;
  bodyGroup.add(reloadRing);

  const stunRing = new THREE.Mesh(
    shared?.stunRingGeo ?? new THREE.TorusGeometry(0.58, 0.03, 8, 24).rotateX(Math.PI / 2),
    shared?.stunRingMat ??
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.9,
      })
  );
  stunRing.position.y = 1.24;
  stunRing.visible = false;
  bodyGroup.add(stunRing);

  // Realistic tactical material palette (muted Earth/Ranger/Coyote/Slate/Navy/Rust tones)
  const squadColorHex = new THREE.Color(squad.color).getHex();
  const teamIdx = Math.max(0, Math.min(5, team));
  const carrierPalette = [0x3d463e, 0x736348, 0x2c3032, 0x2d4a3a, 0x2a3b52, 0x5c3e2e];
  const helmetPalette = [0x343c38, 0x625641, 0x232729, 0x243d30, 0x202e42, 0x4c3325];
  const carrierHex = carrierPalette[teamIdx] ?? 0x3d463e;
  const helmetHex = helmetPalette[teamIdx] ?? 0x343c38;

  // Per-soldier dynamic mats so dead operators dim independently without affecting living squadmates
  const aliveMats: { mat: THREE.MeshStandardMaterial; baseColor: number }[] = [];

  const bduMat = new THREE.MeshStandardMaterial({
    color: pbr ? 0xffffff : 0x3c433c,
    map: pbr?.bduMaps[teamIdx] ?? null,
    bumpMap: pbr?.bduBump ?? null,
    bumpScale: 0.015,
    roughness: 0.94,
    metalness: 0.02,
  });
  aliveMats.push({ mat: bduMat, baseColor: pbr ? 0xffffff : 0x3c433c });

  const corduraMat = new THREE.MeshStandardMaterial({
    color: carrierHex,
    map: pbr?.corduraMap ?? null,
    bumpMap: pbr?.corduraBump ?? null,
    bumpScale: 0.022,
    roughness: 0.88,
    metalness: 0.05,
  });
  aliveMats.push({ mat: corduraMat, baseColor: carrierHex });

  const helmetMat = new THREE.MeshStandardMaterial({
    color: helmetHex,
    bumpMap: pbr?.polymerBump ?? null,
    bumpScale: 0.008,
    roughness: 0.62,
    metalness: 0.12,
  });
  aliveMats.push({ mat: helmetMat, baseColor: helmetHex });

  const balaclavaMat =
    shared?.balaclavaMat ??
    new THREE.MeshStandardMaterial({
      color: 0x1c1f21,
      bumpMap: pbr?.bduBump ?? null,
      bumpScale: 0.01,
      roughness: 0.95,
      metalness: 0.02,
    });

  const bootMat =
    shared?.bootMats[teamIdx] ??
    new THREE.MeshStandardMaterial({
      color: teamIdx === 1 ? 0x4b4032 : 0x1d1e1c,
      bumpMap: pbr?.leatherBump ?? null,
      bumpScale: 0.018,
      roughness: 0.78,
      metalness: 0.06,
    });

  const gunMetalMat =
    shared?.gunMetalMat ??
    new THREE.MeshStandardMaterial({
      color: pbr ? 0x3b424c : 0x262c34,
      map: pbr?.gunMetalMap ?? null,
      bumpMap: pbr?.gunMetalBump ?? null,
      bumpScale: 0.014,
      roughness: 0.38,
      metalness: 0.88,
    });

  const darkSteelMat =
    shared?.darkSteelMat ??
    new THREE.MeshStandardMaterial({
      color: 0x15191f,
      bumpMap: pbr?.gunMetalBump ?? null,
      bumpScale: 0.01,
      roughness: 0.3,
      metalness: 0.92,
    });

  const boltSteelMat =
    shared?.boltSteelMat ??
    new THREE.MeshStandardMaterial({
      color: 0x7a8594,
      roughness: 0.24,
      metalness: 0.94,
    });

  const polymerMat =
    shared?.polymerMat ??
    new THREE.MeshStandardMaterial({
      color: 0x1f2226,
      bumpMap: pbr?.polymerBump ?? null,
      bumpScale: 0.014,
      roughness: 0.74,
      metalness: 0.08,
    });

  const fdeMat =
    shared?.fdeMat ??
    new THREE.MeshStandardMaterial({
      color: 0x6e5f47,
      bumpMap: pbr?.polymerBump ?? null,
      bumpScale: 0.012,
      roughness: 0.68,
      metalness: 0.12,
    });

  // Squad identification ONLY via armbands, velcro patches, helmet tape & IR strobe
  const squadPatchMat = new THREE.MeshStandardMaterial({
    color: squadColorHex,
    emissive: squadColorHex,
    emissiveIntensity: 0.16,
    roughness: 0.76,
    metalness: 0.08,
  });
  aliveMats.push({ mat: squadPatchMat, baseColor: squadColorHex });

  const irStrobeMat = new THREE.MeshStandardMaterial({
    color: squadColorHex,
    emissive: squadColorHex,
    emissiveIntensity: 0.95,
    roughness: 0.22,
    metalness: 0.1,
  });

  const lensMat =
    (role === 'sniper' ? shared?.lensSniperMat : shared?.lensMat) ??
    new THREE.MeshPhysicalMaterial({
      color: role === 'sniper' ? 0x1f3a4d : 0x182128,
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 1.0,
    });

  // ==================== PELVIS & BATTLE BELT (y = 0.90) ====================
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.9, 0);
  bodyGroup.add(pelvis);

  const hipGeo = shared?.hipGeo ?? new THREE.CapsuleGeometry(0.122, 0.14, 6, 12).rotateX(Math.PI / 2);
  const hips = new THREE.Mesh(hipGeo, bduMat);
  hips.scale.set(0.98, 1.08, 1.14);
  hips.position.set(0, 0.0, 0);
  hips.castShadow = true;
  pelvis.add(hips);

  // Tactical battle belt + Cobra buckle + dump/IFAK pouches
  const belt = new THREE.Mesh(
    shared?.beltGeo ?? new THREE.CylinderGeometry(0.148, 0.156, 0.075, 16),
    corduraMat
  );
  belt.scale.set(0.86, 1, 1.15);
  belt.position.set(0, 0.075, 0);
  pelvis.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.048, 0.062), darkSteelMat);
  buckle.position.set(0.132, 0.075, 0);
  pelvis.add(buckle);
  const dumpPouch = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.11), corduraMat);
  dumpPouch.position.set(-0.135, 0.02, -0.095);
  pelvis.add(dumpPouch);

  // ==================== ARTICULATED LEGS (HIP -> KNEE -> BOOT) ====================
  const makeLeg = (sideSign: number) => {
    const zOff = sideSign * 0.105;
    const legPivot = new THREE.Group();
    legPivot.position.set(0, -0.01, zOff);

    // Sculpted thigh (capsule)
    const thigh = new THREE.Mesh(
      shared?.thighGeo ?? new THREE.CapsuleGeometry(0.082, 0.28, 6, 12),
      bduMat
    );
    thigh.scale.set(1.04, 1, 0.96);
    thigh.position.set(0, -0.21, 0);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    legPivot.add(thigh);

    // Cargo pocket on outer thigh
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.13, 0.032), bduMat);
    pocket.position.set(0, -0.19, sideSign * 0.08);
    legPivot.add(pocket);

    // Drop-leg pistol holster on right thigh
    if (sideSign > 0) {
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.145, 0.048), polymerMat);
      holster.position.set(0.015, -0.2, 0.096);
      const pistolGrip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.075, 0.026), darkSteelMat);
      pistolGrip.position.set(-0.006, -0.125, 0.096);
      pistolGrip.rotation.z = 0.28;
      legPivot.add(holster, pistolGrip);
    }

    // Knee pivot
    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.43, 0);
    legPivot.add(kneePivot);

    // Hard Crye-style tactical knee pad
    const kneePad = new THREE.Mesh(
      shared?.kneePadGeo ?? new THREE.SphereGeometry(0.068, 10, 8),
      polymerMat
    );
    kneePad.scale.set(0.68, 1.05, 0.88);
    kneePad.position.set(0.055, 0.0, 0);
    kneePivot.add(kneePad);

    // Sculpted calf / bloused BDU shin
    const shin = new THREE.Mesh(
      shared?.shinGeo ?? new THREE.CapsuleGeometry(0.066, 0.26, 6, 12),
      bduMat
    );
    shin.position.set(0, -0.19, 0);
    shin.castShadow = true;
    shin.receiveShadow = true;
    kneePivot.add(shin);

    // Ankle / combat boot pivot grounded cleanly at y = 0.0
    const footPivot = new THREE.Group();
    footPivot.position.set(0, -0.35, 0);
    kneePivot.add(footPivot);

    const bootShaft = new THREE.Mesh(
      shared?.bootShaftGeo ?? new THREE.CylinderGeometry(0.058, 0.062, 0.15, 10),
      bootMat
    );
    bootShaft.position.set(0, 0.0, 0);
    const bootVamp = new THREE.Mesh(
      shared?.bootVampGeo ?? new THREE.SphereGeometry(0.066, 10, 8),
      bootMat
    );
    bootVamp.scale.set(1.68, 0.74, 0.92);
    bootVamp.position.set(0.065, -0.055, 0);
    bootVamp.castShadow = true;
    const bootSole = new THREE.Mesh(
      makeBeveledExtrude(
        [
          [-0.072, -0.02],
          [0.175, -0.02],
          [0.18, 0.018],
          [-0.072, 0.018],
        ],
        0.112,
        0.005
      ),
      polymerMat
    );
    bootSole.position.set(0, -0.085, 0);
    footPivot.add(bootShaft, bootVamp, bootSole);

    return { legPivot, kneePivot, footPivot };
  };
  const legLObj = makeLeg(-1);
  const legRObj = makeLeg(1);
  const legL = legLObj.legPivot;
  const legR = legRObj.legPivot;
  const kneeL = legLObj.kneePivot;
  const kneeR = legRObj.kneePivot;
  const footL = legLObj.footPivot;
  const footR = legRObj.footPivot;
  pelvis.add(legL, legR);

  // ==================== TORSO, PLATE CARRIER & BACKPACK ====================
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.09, 0); // world y = 0.99
  pelvis.add(torsoPivot);

  // Sculpted athletic upper torso (LatheGeometry profile)
  const torsoGeo =
    shared?.torsoGeo ??
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.115, 0.0),
        new THREE.Vector2(0.132, 0.14),
        new THREE.Vector2(0.165, 0.34),
        new THREE.Vector2(0.178, 0.44),
        new THREE.Vector2(0.115, 0.51),
        new THREE.Vector2(0.065, 0.52),
      ],
      16
    );
  const torsoScaleZ = role === 'cqb' ? 1.24 : role === 'sniper' ? 1.1 : 1.18;
  const torsoMesh = new THREE.Mesh(torsoGeo, bduMat);
  torsoMesh.scale.set(0.8, 1.0, torsoScaleZ);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoPivot.add(torsoMesh);

  // Subtle trapezius / combat-shirt collar filling shoulder-to-neck transition naturally
  const trapCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.165, 0.11, 14), bduMat);
  trapCollar.scale.set(0.8, 1, 1.2);
  trapCollar.position.set(0, 0.495, 0);
  torsoPivot.add(trapCollar);

  // Beveled SAPI ballistic plate carrier (front & rear contoured plates)
  const plateGeo =
    shared?.plateGeo ??
    (() => {
      const g = makeBeveledExtrude(
        [
          [-0.145, 0.11],
          [0.145, 0.11],
          [0.145, 0.36],
          [0.095, 0.445],
          [-0.095, 0.445],
          [-0.145, 0.36],
        ],
        0.048,
        0.012
      );
      g.rotateY(Math.PI / 2);
      return g;
    })();

  const frontPlate = new THREE.Mesh(plateGeo, corduraMat);
  frontPlate.position.set(0.125, 0.02, 0);
  frontPlate.castShadow = true;
  const backPlate = new THREE.Mesh(plateGeo, corduraMat);
  backPlate.position.set(-0.125, 0.02, 0);
  backPlate.castShadow = true;
  torsoPivot.add(frontPlate, backPlate);

  // Side cummerbund straps & shoulder harness straps
  for (const side of [-1, 1]) {
    const cummer = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.032), corduraMat);
    cummer.position.set(0, 0.21, side * 0.165);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.034, 0.068), corduraMat);
    strap.position.set(0, 0.472, side * 0.095);
    torsoPivot.add(cummer, strap);
  }

  // Front triple rifle magazine pouches + peeking mag tops + PTT radio
  for (const pz of [-0.082, 0, 0.082]) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.14, 0.064), corduraMat);
    pouch.position.set(0.165, 0.195, pz);
    const magTop = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.04, 0.034), polymerMat);
    magTop.position.set(0.166, 0.275, pz);
    torsoPivot.add(pouch, magTop);
  }
  const radioPouch = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.11, 0.048), polymerMat);
  radioPouch.position.set(0.15, 0.34, -0.105);
  torsoPivot.add(radioPouch);

  // Sleek velcro squad identification patch on front chest
  const chestPatch = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.036, 0.08), squadPatchMat);
  chestPatch.position.set(0.158, 0.365, 0.02);
  torsoPivot.add(chestPatch);

  // Role-specific backpacks & rear IR team strobe
  if (role === 'medic') {
    const medPack = new THREE.Mesh(
      makeBeveledExtrude(
        [
          [-0.065, -0.16],
          [0.065, -0.16],
          [0.058, 0.16],
          [-0.058, 0.16],
        ],
        0.24,
        0.022
      ),
      fdeMat
    );
    medPack.position.set(-0.205, 0.28, 0);
    medPack.castShadow = true;
    const crossMat =
      shared?.crossMat ??
      new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.72, metalness: 0.04 });
    const cH = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.035, 0.11), crossMat);
    cH.position.set(-0.292, 0.31, 0);
    const cV = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.11, 0.035), crossMat);
    cV.position.set(-0.292, 0.31, 0);
    const tq = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 8), darkSteelMat);
    tq.position.set(-0.21, 0.25, 0.145);
    torsoPivot.add(medPack, cH, cV, tq);
  } else if (role === 'sniper') {
    // Ghillie hood shoulder drape + compact rolled shooting mat
    const matRoll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.34, 12).rotateX(Math.PI / 2),
      bduMat
    );
    matRoll.position.set(-0.21, 0.16, 0);
    matRoll.castShadow = true;
    const ghillieBack = new THREE.Mesh(
      makeBeveledExtrude(
        [
          [-0.04, -0.22],
          [0.05, -0.22],
          [0.05, 0.16],
          [-0.03, 0.16],
        ],
        0.34,
        0.025
      ),
      bduMat
    );
    ghillieBack.position.set(-0.185, 0.32, 0);
    ghillieBack.rotation.z = 0.14;
    ghillieBack.castShadow = true;
    torsoPivot.add(matRoll, ghillieBack);
  } else if (role === 'cqb') {
    // Breacher pack with spare shell strip & steel pry tool
    const breacherPack = new THREE.Mesh(
      makeBeveledExtrude(
        [
          [-0.05, -0.14],
          [0.055, -0.14],
          [0.055, 0.14],
          [-0.045, 0.14],
        ],
        0.22,
        0.018
      ),
      corduraMat
    );
    breacherPack.position.set(-0.195, 0.29, 0);
    breacherPack.castShadow = true;
    const pryBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8), darkSteelMat);
    pryBar.position.set(-0.23, 0.36, -0.095);
    pryBar.rotation.z = 0.12;
    torsoPivot.add(breacherPack, pryBar);
  } else {
    // Assault flatpack + whip comms antenna
    const pack = new THREE.Mesh(
      makeBeveledExtrude(
        [
          [-0.05, -0.155],
          [0.055, -0.155],
          [0.048, 0.155],
          [-0.04, 0.155],
        ],
        0.23,
        0.02
      ),
      corduraMat
    );
    pack.position.set(-0.2, 0.29, 0);
    pack.castShadow = true;
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.44, 6), darkSteelMat);
    antenna.position.set(-0.21, 0.61, -0.09);
    antenna.rotation.z = 0.08;
    torsoPivot.add(pack, antenna);
  }

  // Rear velcro squad patch & compact IR strobe marker flush against pack
  const backPatchZ = role === 'medic' ? -0.292 : role === 'sniper' ? -0.252 : -0.27;
  const backPatch = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.036, 0.085), squadPatchMat);
  backPatch.position.set(backPatchZ, 0.39, 0);
  const strobe = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.018, 0.04), irStrobeMat);
  strobe.position.set(-0.205, 0.46, 0.08);
  torsoPivot.add(backPatch, strobe);

  // ==================== HEAD, BALACLAVA, FAST HELMET, COMTAC & NVG ====================
  const headGroup = new THREE.Group();
  headGroup.position.set(0.015, 0.555, 0); // world y = 1.545
  torsoPivot.add(headGroup);

  const neck = new THREE.Mesh(
    shared?.neckGeo ?? new THREE.CylinderGeometry(0.084, 0.096, 0.11, 12),
    balaclavaMat
  );
  neck.position.set(0, -0.015, 0);
  headGroup.add(neck);

  // Sculpted head in matte dark balaclava
  const head = new THREE.Mesh(
    shared?.headGeo ?? new THREE.SphereGeometry(0.118, 16, 14),
    balaclavaMat
  );
  head.scale.set(1.06, 1.14, 0.96);
  head.position.set(0.01, 0.095, 0);
  head.castShadow = true;
  headGroup.add(head);

  // Ballistic wrap-around tactical goggles with reflective lens (theta=0.5π faces +X)
  const goggleFrame = new THREE.Mesh(
    new THREE.CylinderGeometry(0.108, 0.108, 0.056, 14, 1, false, Math.PI * 0.2, Math.PI * 0.6),
    polymerMat
  );
  goggleFrame.position.set(0.026, 0.108, 0);
  const goggleLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.111, 0.111, 0.044, 14, 1, false, Math.PI * 0.24, Math.PI * 0.52),
    lensMat
  );
  goggleLens.position.set(0.028, 0.108, 0);
  headGroup.add(goggleFrame, goggleLens);

  // Ops-Core FAST High-Cut Ballistic Helmet (LatheGeometry curved shell)
  const helmetGeo =
    shared?.helmetGeo ??
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.146, 0.0),
        new THREE.Vector2(0.148, 0.028),
        new THREE.Vector2(0.141, 0.075),
        new THREE.Vector2(0.122, 0.118),
        new THREE.Vector2(0.082, 0.148),
        new THREE.Vector2(0.032, 0.16),
        new THREE.Vector2(0.0, 0.162),
      ],
      18
    );
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.scale.set(1.09, 1.0, 1.01);
  helmet.position.set(-0.005, 0.098, 0);
  helmet.castShadow = true;
  helmet.receiveShadow = true;
  headGroup.add(helmet);

  // Rear counterweight pouch & slim squad IFF strip
  const counterWeight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.056, 0.088), corduraMat);
  counterWeight.position.set(-0.155, 0.122, 0);
  const helmetBand = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.018, 0.082), squadPatchMat);
  helmetBand.position.set(-0.172, 0.142, 0);
  headGroup.add(counterWeight, helmetBand);

  // Peltor ComTac active hearing protection earcups + ARC side rails + boom mic
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.022, 0.018), darkSteelMat);
    rail.position.set(0.01, 0.135, side * 0.145);
    const earCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.045, 0.038, 12).rotateX(Math.PI / 2),
      fdeMat
    );
    earCup.position.set(0.0, 0.09, side * 0.134);
    headGroup.add(rail, earCup);
  }
  const boomMic = new THREE.Mesh(
    new THREE.CylinderGeometry(0.005, 0.005, 0.11, 6).rotateZ(Math.PI / 2),
    darkSteelMat
  );
  boomMic.position.set(0.075, 0.055, -0.095);
  boomMic.rotation.y = 0.55;
  headGroup.add(boomMic);

  // Front NVG shroud + Wilcox mount arm + flipped-up PVS-31 dual-tube NVGs
  const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.055, 0.062), darkSteelMat);
  shroud.position.set(0.152, 0.165, 0);
  const nvgArm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.022, 0.028), darkSteelMat);
  nvgArm.position.set(0.178, 0.212, 0);
  nvgArm.rotation.z = 0.45;
  headGroup.add(shroud, nvgArm);
  for (const nz of [-0.032, 0.032]) {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.02, 0.092, 10).rotateZ(Math.PI / 2),
      polymerMat
    );
    tube.position.set(0.19, 0.242, nz);
    tube.rotation.z = 0.36;
    const obj = new THREE.Mesh(new THREE.CircleGeometry(0.017, 10).rotateY(Math.PI / 2), lensMat);
    obj.position.set(0.236, 0.259, nz);
    obj.rotation.z = 0.36;
    headGroup.add(tube, obj);
  }

  // ==================== ARMS ALIGNED SHOULDER -> ELBOW -> RIFLE GRIPS ====================
  const _upAxis = new THREE.Vector3(0, 1, 0);
  const placeLimb = (
    parent: THREE.Object3D,
    a: THREE.Vector3,
    b: THREE.Vector3,
    radius: number,
    mat: THREE.Material,
    bandMat?: THREE.Material
  ) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(_upAxis, dir.clone().normalize());
    const limb = new THREE.Mesh(
      new THREE.CapsuleGeometry(radius, Math.max(0.02, len - radius * 1.15), 6, 10),
      mat
    );
    limb.position.copy(mid);
    limb.quaternion.copy(quat);
    limb.castShadow = true;
    parent.add(limb);

    if (bandMat) {
      const bandPos = new THREE.Vector3().lerpVectors(a, b, 0.42);
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.12, radius * 1.12, 0.046, 12),
        bandMat
      );
      band.position.copy(bandPos);
      band.quaternion.copy(quat);
      parent.add(band);
    }
  };

  // Rounded deltoid shoulder caps sealing arms cleanly into torso
  const deltGeo = shared?.deltGeo ?? new THREE.SphereGeometry(0.072, 10, 8);
  for (const side of [-1, 1]) {
    const delt = new THREE.Mesh(deltGeo, bduMat);
    delt.scale.set(1.05, 0.96, 0.95);
    delt.position.set(0.01, 0.42, side * 0.205);
    delt.castShadow = true;
    torsoPivot.add(delt);
  }

  // Left support arm as hierarchical shoulder -> elbow -> hand pivots (decoupled for reload & ragdoll)
  const lShoulder = new THREE.Vector3(0.01, 0.42, -0.205);
  const lElbow = new THREE.Vector3(0.24, 0.26, -0.14);
  const lHand = new THREE.Vector3(
    role === 'sniper' ? 0.56 : role === 'cqb' || role === 'medic' ? 0.5 : 0.58,
    0.365,
    0.135
  );
  const armLPivot = new THREE.Group();
  armLPivot.position.copy(lShoulder);
  torsoPivot.add(armLPivot);
  const lElbowRel = lElbow.clone().sub(lShoulder);
  const lHandRel = lHand.clone().sub(lElbow);
  placeLimb(armLPivot, new THREE.Vector3(), lElbowRel, 0.056, bduMat, squadPatchMat);

  const elbowCapGeo = shared?.elbowCapGeo ?? new THREE.SphereGeometry(0.048, 8, 8);
  const gloveGeo = shared?.gloveGeo ?? new THREE.SphereGeometry(0.042, 10, 8);

  const elbowLPivot = new THREE.Group();
  elbowLPivot.position.copy(lElbowRel);
  armLPivot.add(elbowLPivot);
  const lElbowCap = new THREE.Mesh(elbowCapGeo, polymerMat);
  elbowLPivot.add(lElbowCap);
  placeLimb(elbowLPivot, new THREE.Vector3(), lHandRel, 0.046, bduMat);
  const lGlove = new THREE.Mesh(gloveGeo, polymerMat);
  lGlove.scale.set(1.22, 0.88, 0.92);
  lGlove.position.copy(lHandRel);
  elbowLPivot.add(lGlove);

  // Right firing arm as hierarchical shoulder -> elbow -> hand pivots (independent of detached rifle!)
  const rShoulder = new THREE.Vector3(0.01, 0.42, 0.205);
  const rElbow = new THREE.Vector3(0.04, 0.25, 0.33);
  const rHand = new THREE.Vector3(0.285, 0.332, 0.145);
  const armRPivot = new THREE.Group();
  armRPivot.position.copy(rShoulder);
  torsoPivot.add(armRPivot);
  const rElbowRel = rElbow.clone().sub(rShoulder);
  const rHandRel = rHand.clone().sub(rElbow);
  placeLimb(armRPivot, new THREE.Vector3(), rElbowRel, 0.056, bduMat, squadPatchMat);

  const elbowRPivot = new THREE.Group();
  elbowRPivot.position.copy(rElbowRel);
  armRPivot.add(elbowRPivot);
  const rElbowCap = new THREE.Mesh(elbowCapGeo, polymerMat);
  elbowRPivot.add(rElbowCap);
  placeLimb(elbowRPivot, new THREE.Vector3(), rHandRel, 0.046, bduMat);
  const rGlove = new THREE.Mesh(gloveGeo, polymerMat);
  rGlove.position.copy(rHandRel);
  elbowRPivot.add(rGlove);

  // Hand-held grenade prop shown during overhead windup prior to release
  const heldGrenade = new THREE.Group();
  const hgBody = new THREE.Mesh(
    shared?.heldGrenadeGeo ?? new THREE.SphereGeometry(0.068, 10, 8),
    shared?.heldGrenadeBodyMat ??
      new THREE.MeshStandardMaterial({ color: 0x3f5327, roughness: 0.6, metalness: 0.25 })
  );
  hgBody.scale.set(1, 1.15, 1);
  const hgRing = new THREE.Mesh(
    shared?.heldGrenadeRingGeo ?? new THREE.TorusGeometry(0.066, 0.011, 6, 12).rotateX(Math.PI / 2),
    shared?.heldGrenadeRingMat ??
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0xef4444,
        emissiveIntensity: 0.75,
        roughness: 0.4,
      })
  );
  hgRing.position.y = 0.014;
  heldGrenade.add(hgBody, hgRing);
  heldGrenade.position.set(rHandRel.x + 0.032, rHandRel.y + 0.012, rHandRel.z);
  heldGrenade.visible = false;
  elbowRPivot.add(heldGrenade);

  // ==================== WEAPON PIVOT (DETACHABLE ON RAGDOLL DEATH) ====================
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.07, 0.41, 0.145);
  torsoPivot.add(weaponPivot);

  // Attach sculpted modern firearm by role
  const weaponBuilt = buildModernWeapon3D(
    role,
    gunMetalMat,
    darkSteelMat,
    boltSteelMat,
    polymerMat,
    fdeMat,
    lensMat,
    squadPatchMat
  );
  weaponBuilt.group.position.set(0.24, -0.012, 0);
  weaponPivot.add(weaponBuilt.group);

  const muzX = 0.24 + weaponBuilt.muzzleX;
  const muzY = -0.012 + weaponBuilt.muzzleY;

  // High-pressure gunpowder muzzle blast (additive star-burst + side brake vents, zero laser look)
  const muzzleFlash = new THREE.Group();
  muzzleFlash.position.set(muzX, muzY, 0);
  const flashCoreMat =
    shared?.flashCoreMat ??
    new THREE.MeshBasicMaterial({
      color: 0xfff7dc,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  const flashOuterMat =
    shared?.flashOuterMat ??
    new THREE.MeshBasicMaterial({
      color: 0xff8c24,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  const flashJet = new THREE.Mesh(
    shared?.flashJetGeo ?? new THREE.ConeGeometry(0.075, 0.42, 8).rotateZ(-Math.PI / 2),
    flashOuterMat
  );
  flashJet.position.x = role === 'cqb' || role === 'medic' ? 0.12 : 0.19;
  flashJet.scale.set(role === 'sniper' ? 1.35 : role === 'cqb' || role === 'medic' ? 0.55 : 0.92, 0.85, 0.85);
  const flashCore = new THREE.Mesh(
    shared?.flashCoreGeo ?? new THREE.ConeGeometry(0.04, 0.2, 8).rotateZ(-Math.PI / 2),
    flashCoreMat
  );
  flashCore.position.x = 0.085;
  flashCore.scale.set(role === 'cqb' || role === 'medic' ? 0.6 : 1.0, 0.85, 0.85);
  const flashCross = new THREE.Mesh(
    shared?.flashCrossGeo ?? new THREE.PlaneGeometry(0.28, 0.22),
    flashOuterMat
  );
  flashCross.position.x = 0.095;
  const flashCross2 = flashCross.clone();
  flashCross2.rotation.x = Math.PI * 0.5;
  muzzleFlash.add(flashJet, flashCore, flashCross, flashCross2);
  if (role === 'sniper' || role === 'assault') {
    const ventJet = new THREE.Mesh(
      shared?.flashCrossGeo ?? new THREE.PlaneGeometry(0.28, 0.22),
      flashOuterMat
    );
    ventJet.rotation.y = Math.PI * 0.5;
    ventJet.scale.set(role === 'sniper' ? 1.25 : 0.8, 0.55, 1);
    ventJet.position.x = 0.02;
    muzzleFlash.add(ventJet);
  }
  muzzleFlash.visible = false;
  weaponPivot.add(muzzleFlash);

  // Weapon-mounted flashlight cone (toggled dynamically in dark interiors & wet/night storm)
  const coneGeo = new THREE.ConeGeometry(1.25, 6.0, 14, 1, true);
  coneGeo.rotateZ(Math.PI / 2);
  coneGeo.translate(3.0, 0, 0);
  const flashlightCone = new THREE.Mesh(
    coneGeo,
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: isWet ? 0.085 : 0.058,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  flashlightCone.position.set(muzX - 0.1, muzY, -0.04);
  flashlightCone.visible = isWet;
  weaponPivot.add(flashlightCone);

  // CQB Ballistic Shield assembly (AR500 steel plate + armored viewport glass strip)
  const shieldGroup = new THREE.Group();
  const shieldPlateMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.62,
  });
  const shieldPlate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.18, 0.72), shieldPlateMat);
  shieldPlate.castShadow = true;
  shieldPlate.receiveShadow = true;
  const shieldVisor = new THREE.Mesh(
    new THREE.BoxGeometry(0.072, 0.16, 0.42),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      roughness: 0.14,
      metalness: 0.25,
      transparent: true,
      opacity: 0.68,
    })
  );
  shieldVisor.position.set(0.005, 0.34, 0);
  const shieldTrimTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 0.035, 0.64),
    new THREE.MeshStandardMaterial({
      color: squadColorHex,
      emissive: squadColorHex,
      emissiveIntensity: 0.22,
      roughness: 0.45,
      metalness: 0.2,
    })
  );
  shieldTrimTop.position.set(0.006, 0.54, 0);
  shieldGroup.add(shieldPlate, shieldVisor, shieldTrimTop);
  shieldGroup.position.set(0.56, 0.14, 0.12);
  shieldGroup.visible = role === 'cqb';
  torsoPivot.add(shieldGroup);

  // Floating HP bar + Unit Tag billboard above helmet (compact for close-up camera clarity)
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.18, 0);
  root.add(hpBarGroup);

  const roleCode = ROLE_LABELS[role].short;
  const label = `${squad.code}${(id % 5) + 1}·${roleCode}`;
  const tagTex = createSoldierTagTexture(label, squad.color);
  tagTex.userData.disposeWithHierarchy = true;
  const tagSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false })
  );
  tagSprite.position.y = 0.145;
  tagSprite.scale.set(0.68, 0.21, 1);
  hpBarGroup.add(tagSprite);

  const intentTex = createSoldierIntentSpriteTexture('Avance', squad.color);
  intentTex.userData.disposeWithHierarchy = true;
  const intentSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: intentTex, transparent: true, depthTest: false })
  );
  intentSprite.position.y = 0.36;
  intentSprite.scale.set(0.95, 0.21, 1);
  intentSprite.visible = false;
  hpBarGroup.add(intentSprite);

  const hpBg = new THREE.Mesh(
    shared?.hpBgGeo ?? new THREE.PlaneGeometry(0.62, 0.068),
    shared?.hpBgMat ?? new THREE.MeshBasicMaterial({ color: 0x06080d, side: THREE.DoubleSide })
  );
  const hpFillGeo = shared?.hpFillGeo ?? new THREE.PlaneGeometry(0.58, 0.044);
  const hpFill = new THREE.Mesh(
    hpFillGeo,
    new THREE.MeshBasicMaterial({ color: squadColorHex, side: THREE.DoubleSide })
  );
  hpFill.position.z = 0.008;
  hpBarGroup.add(hpBg, hpFill);

  // Fast raycasting proxy hitbox
  const hitbox = new THREE.Mesh(
    shared?.hitboxGeo ?? new THREE.CylinderGeometry(0.55, 0.55, 1.95, 10),
    shared?.hitboxMat ?? new THREE.MeshBasicMaterial({ visible: false })
  );
  hitbox.position.y = 0.975;
  hitbox.layers.set(1);
  hitbox.userData.entityId = id;
  root.add(hitbox);

  const rig: SoldierRig3D = {
    root,
    bodyGroup,
    pelvis,
    torsoPivot,
    headGroup,
    legL,
    legR,
    kneeL,
    kneeR,
    footL,
    footR,
    armLPivot,
    elbowLPivot,
    armRPivot,
    elbowRPivot,
    weaponPivot,
    weaponGroup: weaponBuilt.group,
    weaponId: undefined,
    syncWeapon: (nextWeaponId?: WeaponId) => {
      if (!nextWeaponId || rig.weaponId === nextWeaponId) return;
      rig.weaponId = nextWeaponId;
      weaponPivot.remove(rig.weaponGroup);
      rig.weaponGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).geometry?.dispose();
        }
      });
      const rebuilt = buildModernWeapon3D(
        role,
        gunMetalMat,
        darkSteelMat,
        boltSteelMat,
        polymerMat,
        fdeMat,
        lensMat,
        squadPatchMat,
        nextWeaponId
      );
      rebuilt.group.position.set(0.24, -0.012, 0);
      weaponPivot.add(rebuilt.group);
      rig.weaponGroup = rebuilt.group;
      const nx = 0.24 + rebuilt.muzzleX;
      const ny = -0.012 + rebuilt.muzzleY;
      muzzleFlash.position.set(nx, ny, 0);
      flashlightCone.position.set(nx - 0.1, ny, -0.04);
    },
    heldGrenade,
    muzzleFlash,
    shadowPlane,
    focusRing,
    healRing,
    reloadRing,
    stunRing,
    hpFill,
    hpBarGroup,
    intentSprite,
    lastIntentText: 'Avance',
    flashlightCone,
    shieldGroup,
    hitbox,
    aliveMats,
  };
  return rig;
}

export interface DroneRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hullMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  rotors: THREE.Mesh[];
  muzzleFlash: THREE.Mesh;
  stunRing: THREE.Mesh;
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
}

export function createDrone3D(shadowTex: THREE.Texture): DroneRig3D {
  const root = new THREE.Group();

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  shadowPlane.position.y = 0.02;
  root.add(shadowPlane);

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 2.75;
  root.add(bodyGroup);

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    roughness: 0.35,
    metalness: 0.65,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.5,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.2,
  });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.42), hullMat);
  chassis.castShadow = true;
  bodyGroup.add(chassis);

  const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), coreMat);
  sensor.position.set(0.24, -0.02, 0);
  bodyGroup.add(sensor);

  const rotors: THREE.Mesh[] = [];
  const rotorMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });

  for (const [ax, az] of [
    [0.36, -0.36],
    [0.36, 0.36],
    [-0.36, -0.36],
    [-0.36, 0.36],
  ]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.06), frameMat);
    arm.position.set(ax * 0.5, 0.02, az * 0.5);
    arm.rotation.y = Math.atan2(az, ax);
    bodyGroup.add(arm);

    const rotor = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.24, 12).rotateX(-Math.PI / 2), rotorMat);
    rotor.position.set(ax, 0.09, az);
    bodyGroup.add(rotor);
    rotors.push(rotor);
  }

  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.06, 0.26, 6).rotateZ(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  muzzleFlash.position.set(0.52, -0.04, 0);
  muzzleFlash.visible = false;
  bodyGroup.add(muzzleFlash);

  const stunRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.48, 0.03, 8, 20).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9 })
  );
  stunRing.visible = false;
  bodyGroup.add(stunRing);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 3.45, 0);
  root.add(hpBarGroup);
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.09),
    new THREE.MeshBasicMaterial({ color: 0x06080d, side: THREE.DoubleSide })
  );
  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.78, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })
  );
  hpFill.position.z = 0.01;
  hpBarGroup.add(hpBg, hpFill);

  return {
    root,
    bodyGroup,
    hullMat,
    coreMat,
    rotors,
    muzzleFlash,
    stunRing,
    hpBarGroup,
    hpFill,
  };
}

export function createStrikeJet3D(): { root: THREE.Group; teamMat: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x3b424c,
    roughness: 0.42,
    metalness: 0.72,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    roughness: 0.1,
    metalness: 0.4,
    clearcoat: 1.0,
  });
  const teamMat = new THREE.MeshStandardMaterial({
    color: 0x6b7280,
    roughness: 0.45,
    metalness: 0.6,
  });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.32, 3.1, 10).rotateZ(-Math.PI / 2), bodyMat);
  fuselage.castShadow = true;
  root.add(fuselage);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 0.28), canopyMat);
  canopy.position.set(0.42, 0.22, 0);
  root.add(canopy);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.45, 0);
  wingShape.lineTo(-0.85, -1.9);
  wingShape.lineTo(-1.18, -1.9);
  wingShape.lineTo(-0.55, 0);
  wingShape.lineTo(-1.18, 1.9);
  wingShape.lineTo(-0.85, 1.9);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.08,
    bevelEnabled: false,
  });
  wingGeo.rotateX(Math.PI / 2);
  const wings = new THREE.Mesh(wingGeo, teamMat);
  wings.position.y = 0.02;
  root.add(wings);

  // Twin canted vertical stabilizers + missile pylons
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.46, 0.055), teamMat);
    fin.position.set(-1.05, 0.28, side * 0.28);
    fin.rotation.x = side * 0.28;
    root.add(fin);

    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.65, 6).rotateZ(Math.PI / 2), bodyMat);
    pylon.position.set(-0.35, -0.09, side * 1.15);
    root.add(pylon);

    const burner = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.72, 8).rotateZ(Math.PI / 2), flameMat);
    burner.position.set(-1.75, 0, side * 0.14);
    root.add(burner);
  }

  return { root, teamMat };
}

export function disposeThreeHierarchy(obj: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  const disposeMat = (m: THREE.Material) => {
    if (disposedMats.has(m)) return;
    disposedMats.add(m);
    const std = m as THREE.MeshStandardMaterial;
    if (std.map?.userData?.disposeWithHierarchy) {
      std.map.dispose();
    }
    m.dispose();
  };

  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach(disposeMat);
    } else if (mat) {
      disposeMat(mat);
    }
  });
}

export interface DeployableRig3D {
  root: THREE.Group;
  turretGroup: THREE.Group;
  turretHead: THREE.Group;
  muzzleFlash: THREE.Mesh;
  supplyGroup: THREE.Group;
  jammerGroup: THREE.Group;
  trophyGroup: THREE.Group;
  claymoreGroup: THREE.Group;
  medicGroup: THREE.Group;
  pulseRing: THREE.Mesh;
  teamMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
}

export function createDeployable3D(): DeployableRig3D {
  const root = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.72 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.85 });
  const oliveCrateMat = new THREE.MeshStandardMaterial({ color: 0x3f5327, roughness: 0.65, metalness: 0.25 });
  const teamMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.4, metalness: 0.55 });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });

  // 1. Sentry Turret (Tripod + swiveling dual barrel head)
  const turretGroup = new THREE.Group();
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.16, 8), frameMat);
  baseDisc.position.y = 0.08;
  turretGroup.add(baseDisc);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.62, 8), steelMat);
  mast.position.y = 0.45;
  turretGroup.add(mast);

  const turretHead = new THREE.Group();
  turretHead.position.y = 0.82;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.26, 0.36), teamMat);
  housing.castShadow = true;
  turretHead.add(housing);
  const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.16), coreMat);
  sensor.position.set(0.24, 0.06, 0);
  turretHead.add(sensor);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.65, 8).rotateZ(Math.PI / 2), steelMat);
  barrel.position.set(0.42, -0.02, 0);
  turretHead.add(barrel);

  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.32, 6).rotateZ(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  muzzleFlash.position.set(0.84, -0.02, 0);
  muzzleFlash.visible = false;
  turretHead.add(muzzleFlash);
  turretGroup.add(turretHead);

  // 2. Tactical Supply Drop Crate
  const supplyGroup = new THREE.Group();
  const crateBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.56, 0.72), oliveCrateMat);
  crateBox.position.y = 0.28;
  crateBox.castShadow = true;
  const crateTrim = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.12, 0.75), teamMat);
  crateTrim.position.y = 0.34;
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 8), coreMat);
  beacon.position.set(0, 0.68, 0);
  supplyGroup.add(crateBox, crateTrim, beacon);

  // 3. EMP Jammer Pylon
  const jammerGroup = new THREE.Group();
  const jamBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.22, 8), frameMat);
  jamBase.position.y = 0.11;
  const jamMast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 1.05, 8), steelMat);
  jamMast.position.y = 0.72;
  const jamOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), coreMat);
  jamOrb.position.y = 1.32;
  const jamCollar = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 6, 16).rotateX(Math.PI / 2), teamMat);
  jamCollar.position.y = 0.96;
  jammerGroup.add(jamBase, jamMast, jamOrb, jamCollar);

  // 4. Trophy APS Anti-Grenade System
  const trophyGroup = new THREE.Group();
  const trBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.24, 8), frameMat);
  trBase.position.y = 0.12;
  const trDome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), teamMat);
  trDome.position.y = 0.38;
  const trCap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.14, 8), coreMat);
  trCap.position.y = 0.56;
  trophyGroup.add(trBase, trDome, trCap);

  // 5. Claymore Laser Trip Mine
  const claymoreGroup = new THREE.Group();
  const cmBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.58), oliveCrateMat);
  cmBody.position.set(0, 0.22, 0);
  const cmLaserMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cmLaser = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.8).rotateX(-Math.PI / 2), cmLaserMat);
  cmLaser.position.set(1.35, 0.1, 0);
  claymoreGroup.add(cmBody, cmLaser);

  // 6. Field Medic Station
  const medicGroup = new THREE.Group();
  const mdCrate = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.62), frameMat);
  mdCrate.position.y = 0.18;
  const mdCrossA = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.12), coreMat);
  mdCrossA.position.y = 0.4;
  const mdCrossB = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.42), coreMat);
  mdCrossB.position.y = 0.4;
  medicGroup.add(mdCrate, mdCrossA, mdCrossB);

  const pulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.88, 1.0, 28).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  pulseRing.position.y = 0.05;
  pulseRing.visible = false;

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 1.65, 0);
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.76, 0.08),
    new THREE.MeshBasicMaterial({ color: 0x06080d, side: THREE.DoubleSide })
  );
  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 0.05),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })
  );
  hpFill.position.z = 0.01;
  hpBarGroup.add(hpBg, hpFill);

  root.add(turretGroup, supplyGroup, jammerGroup, trophyGroup, claymoreGroup, medicGroup, pulseRing, hpBarGroup);

  return {
    root,
    turretGroup,
    turretHead,
    muzzleFlash,
    supplyGroup,
    jammerGroup,
    trophyGroup,
    claymoreGroup,
    medicGroup,
    pulseRing,
    teamMat,
    coreMat,
    hpBarGroup,
    hpFill,
  };
}

export interface GrenadeSharedTemplates {
  buildGrenadeSlot: () => {
    fragGroup: THREE.Group;
    empGroup: THREE.Group;
    smokeGroup: THREE.Group;
    flashGroup: THREE.Group;
  };
  dispose: () => void;
}

export function createGrenadeMeshes3D(): GrenadeSharedTemplates {
  const fragBodyGeo = new THREE.SphereGeometry(0.145, 12, 10);
  const fragBandGeo = new THREE.TorusGeometry(0.142, 0.02, 6, 16);
  fragBandGeo.rotateX(Math.PI / 2);
  const spoonGeo = new THREE.BoxGeometry(0.05, 0.16, 0.045);
  const collarGeo = new THREE.CylinderGeometry(0.05, 0.055, 0.075, 10);
  const empCanGeo = new THREE.CylinderGeometry(0.125, 0.125, 0.28, 12);
  const empRingGeo = new THREE.CylinderGeometry(0.132, 0.132, 0.09, 12);
  const empCapGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.05, 12);
  const smokeCanGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.34, 12);
  const smokeBandGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.07, 12);

  const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f5327, roughness: 0.65, metalness: 0.22 });
  const redBandMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.85,
    roughness: 0.4,
  });
  const spoonSteelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.82 });
  const empSlateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.72 });
  const empGlowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.45,
    roughness: 0.2,
  });
  const smokeBodyMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.6, metalness: 0.28 });
  const smokeStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe2e8f0,
    emissiveIntensity: 0.45,
    roughness: 0.5,
  });
  const flashBodyMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.75 });
  const flashGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xbae6fd,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });

  const buildGrenadeSlot = () => {
    // M67 Fragmentation Grenade
    const fragGroup = new THREE.Group();
    const fragBody = new THREE.Mesh(fragBodyGeo, oliveMat);
    fragBody.scale.set(1, 1.15, 1);
    const fragBand = new THREE.Mesh(fragBandGeo, redBandMat);
    fragBand.position.y = 0.03;
    const fragCollar = new THREE.Mesh(collarGeo, spoonSteelMat);
    fragCollar.position.y = 0.175;
    const fragSpoon = new THREE.Mesh(spoonGeo, spoonSteelMat);
    fragSpoon.position.set(0.11, 0.11, 0);
    fragSpoon.rotation.z = -0.25;
    fragGroup.add(fragBody, fragBand, fragCollar, fragSpoon);

    // Tactical EMP Pulse Device
    const empGroup = new THREE.Group();
    const empBody = new THREE.Mesh(empCanGeo, empSlateMat);
    const empCore = new THREE.Mesh(empRingGeo, empGlowMat);
    const empTop = new THREE.Mesh(empCapGeo, spoonSteelMat);
    empTop.position.y = 0.145;
    const empBot = new THREE.Mesh(empCapGeo, spoonSteelMat);
    empBot.position.y = -0.145;
    empGroup.add(empBody, empCore, empTop, empBot);

    // M18 Tactical Smoke Canister
    const smokeGroup = new THREE.Group();
    const smokeBody = new THREE.Mesh(smokeCanGeo, smokeBodyMat);
    const smokeBand = new THREE.Mesh(smokeBandGeo, smokeStripeMat);
    smokeBand.position.y = 0.04;
    const smokeCap = new THREE.Mesh(collarGeo, spoonSteelMat);
    smokeCap.position.y = 0.185;
    smokeGroup.add(smokeBody, smokeBand, smokeCap);

    // M84 Tactical Stun Flashbang
    const flashGroup = new THREE.Group();
    const flashBody = new THREE.Mesh(smokeCanGeo, flashBodyMat);
    const flashBand = new THREE.Mesh(empRingGeo, flashGlowMat);
    const flashCap = new THREE.Mesh(collarGeo, spoonSteelMat);
    flashCap.position.y = 0.185;
    flashGroup.add(flashBody, flashBand, flashCap);

    return { fragGroup, empGroup, smokeGroup, flashGroup };
  };

  const geos = [
    fragBodyGeo,
    fragBandGeo,
    spoonGeo,
    collarGeo,
    empCanGeo,
    empRingGeo,
    empCapGeo,
    smokeCanGeo,
    smokeBandGeo,
  ];
  const mats = [
    oliveMat,
    redBandMat,
    spoonSteelMat,
    empSlateMat,
    empGlowMat,
    smokeBodyMat,
    smokeStripeMat,
    flashBodyMat,
    flashGlowMat,
  ];

  return {
    buildGrenadeSlot,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
