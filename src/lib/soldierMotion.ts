import * as THREE from 'three';
import { SoldierSnapshot } from '../../shared/types.ts';
import { SoldierRig3D } from './threeModels.ts';

interface JointOsc {
  val: number;
  vel: number;
  rest: number;
  min: number;
  max: number;
  stiff: number;
  damp: number;
}

export interface ObstacleBox3D {
  id: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

const _colResult = {
  wx: 0,
  wz: 0,
  wvx: 0,
  wvz: 0,
  impact: 0,
};

function resolveWorldCircleObstacles(
  wx: number,
  wy: number,
  wz: number,
  vx: number,
  vz: number,
  radius: number,
  restitution: number,
  friction: number,
  halfW: number,
  halfH: number,
  obstacles: ObstacleBox3D[],
  destroyedIds: Set<number>
): number {
  let px = wx;
  let pz = wz;
  let nvx = vx;
  let nvz = vz;
  let maxImpact = 0;

  // Perimeter Jersey barriers
  if (px - radius < -halfW) {
    px = -halfW + radius;
    if (nvx < 0) {
      maxImpact = Math.max(maxImpact, -nvx);
      nvx = -nvx * restitution;
      nvz *= friction;
    }
  } else if (px + radius > halfW) {
    px = halfW - radius;
    if (nvx > 0) {
      maxImpact = Math.max(maxImpact, nvx);
      nvx = -nvx * restitution;
      nvz *= friction;
    }
  }
  if (pz - radius < -halfH) {
    pz = -halfH + radius;
    if (nvz < 0) {
      maxImpact = Math.max(maxImpact, -nvz);
      nvz = -nvz * restitution;
      nvx *= friction;
    }
  } else if (pz + radius > halfH) {
    pz = halfH - radius;
    if (nvz > 0) {
      maxImpact = Math.max(maxImpact, nvz);
      nvz = -nvz * restitution;
      nvx *= friction;
    }
  }

  // Active (non-destroyed) obstacle AABBs
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (destroyedIds.has(ob.id)) continue;
    if (wy - radius > ob.height) continue;

    const closestX = px < ob.minX ? ob.minX : px > ob.maxX ? ob.maxX : px;
    const closestZ = pz < ob.minZ ? ob.minZ : pz > ob.maxZ ? ob.maxZ : pz;
    const dx = px - closestX;
    const dz = pz - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq >= radius * radius) continue;

    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const pen = radius - dist;
      px += nx * pen;
      pz += nz * pen;
      const vn = nvx * nx + nvz * nz;
      if (vn < 0) {
        maxImpact = Math.max(maxImpact, -vn);
        const tx = -nz;
        const tz = nx;
        const vt = nvx * tx + nvz * tz;
        const rn = -vn * restitution;
        const rt = vt * friction;
        nvx = nx * rn + tx * rt;
        nvz = nz * rn + tz * rt;
      }
    } else {
      const penL = px - ob.minX;
      const penR = ob.maxX - px;
      const penT = pz - ob.minZ;
      const penB = ob.maxZ - pz;
      const minPen = Math.min(penL, penR, penT, penB);
      if (minPen === penL) {
        px = ob.minX - radius;
        if (nvx > 0) {
          maxImpact = Math.max(maxImpact, nvx);
          nvx = -nvx * restitution;
          nvz *= friction;
        }
      } else if (minPen === penR) {
        px = ob.maxX + radius;
        if (nvx < 0) {
          maxImpact = Math.max(maxImpact, -nvx);
          nvx = -nvx * restitution;
          nvz *= friction;
        }
      } else if (minPen === penT) {
        pz = ob.minZ - radius;
        if (nvz > 0) {
          maxImpact = Math.max(maxImpact, nvz);
          nvz = -nvz * restitution;
          nvx *= friction;
        }
      } else {
        pz = ob.maxZ + radius;
        if (nvz < 0) {
          maxImpact = Math.max(maxImpact, -nvz);
          nvz = -nvz * restitution;
          nvx *= friction;
        }
      }
    }
  }

  _colResult.wx = px;
  _colResult.wz = pz;
  _colResult.wvx = nvx;
  _colResult.wvz = nvz;
  _colResult.impact = maxImpact;
  return maxImpact;
}

export interface SoldierRagdollState {
  active: boolean;
  weaponDetached: boolean;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wrx: number;
  wry: number;
  wrz: number;
  targetRx: number;
  targetRz: number;
  // Detached rifle rigid body in world space (or root-local)
  wx: number;
  wy: number;
  wz: number;
  wvx: number;
  wvy: number;
  wvz: number;
  wrx2: number;
  wry2: number;
  wrz2: number;
  wwx: number;
  wwy: number;
  wwz: number;
  // Articulated limb oscillators
  joints: Record<string, JointOsc>;
  jointList: JointOsc[];
  settledTime: number;
  bounces: number;
}

export interface SoldierMotionState {
  x: number;
  z: number;
  angle: number;
  prevAngle: number;
  turnVel: number;
  accelFwd: number;
  walkPhase: number;
  recoil: number;
  crouch: number;
  coverLean: number;
  throwAnim: number;
  throwCycle: number;
  speed: number;
  fwdSpeed: number;
  strafeSpeed: number;
  wasJumping: boolean;
  landDip: number;
  landVel: number;
  prevHp: number;
  hitFlinch: number;
  hitDir: number;
  reloadPhase: number;
  meleePhase: number;
  alive: boolean;
  lastAliveTint: boolean | null;
  ragdoll: SoldierRagdollState | null;
}

function makeJoint(
  val: number,
  vel: number,
  rest: number,
  min: number,
  max: number,
  stiff = 12,
  damp = 4.6
): JointOsc {
  return { val, vel, rest, min, max, stiff, damp };
}

function stepJoint(j: JointOsc, dt: number): number {
  const acc = (j.rest - j.val) * j.stiff - j.vel * j.damp;
  j.vel += acc * dt;
  j.val += j.vel * dt;
  if (j.val < j.min) {
    j.val = j.min;
    if (j.vel < 0) j.vel *= -0.28;
  } else if (j.val > j.max) {
    j.val = j.max;
    if (j.vel > 0) j.vel *= -0.28;
  }
  return j.val;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function createSoldierMotionState(
  x: number,
  z: number,
  angle: number,
  crouching: boolean,
  hp: number,
  alive: boolean
): SoldierMotionState {
  return {
    x,
    z,
    angle,
    prevAngle: angle,
    turnVel: 0,
    accelFwd: 0,
    walkPhase: Math.random() * Math.PI * 2,
    recoil: 0,
    crouch: crouching ? 1 : 0,
    coverLean: 0,
    throwAnim: 0,
    throwCycle: 0,
    speed: 0,
    fwdSpeed: 0,
    strafeSpeed: 0,
    wasJumping: false,
    landDip: 0,
    landVel: 0,
    prevHp: hp,
    hitFlinch: 0,
    hitDir: 1,
    reloadPhase: 0,
    meleePhase: 0,
    alive,
    lastAliveTint: null,
    ragdoll: null,
  };
}

export function spawnRagdoll(
  rig: SoldierRig3D,
  st: SoldierMotionState,
  impulseX: number,
  impulseZ: number,
  blastStrength: number
): SoldierRagdollState {
  // Choose realistic fall posture biased by horizontal impact direction
  const cosA = Math.cos(st.angle);
  const sinA = Math.sin(st.angle);
  const localFwdHit = impulseX * cosA + impulseZ * sinA;
  const localSideHit = -impulseX * sinA + impulseZ * cosA;

  let targetRx = 0;
  let targetRz = Math.PI * 0.5; // default slump backwards onto back
  if (Math.abs(localSideHit) > Math.abs(localFwdHit) * 1.15) {
    targetRz = randRange(-0.18, 0.18);
    targetRx = localSideHit > 0 ? Math.PI * 0.48 : -Math.PI * 0.48;
  } else if (localFwdHit > 0.25) {
    // Hit from behind -> collapse face down (+X nose forward to ground)
    targetRz = -Math.PI * 0.48;
    targetRx = randRange(-0.22, 0.22);
  } else {
    // Hit from front -> thrown onto back
    targetRz = Math.PI * 0.48;
    targetRx = randRange(-0.22, 0.22);
  }

  // Convert world impulse into root-local velocity (rig.root.rotation.y = -st.angle)
  const localVx = impulseX * cosA + impulseZ * sinA;
  const localVz = -impulseX * sinA + impulseZ * cosA;
  const mag = Math.max(1.2, blastStrength);

  // Detach rifle so it clatters & bounces onto concrete independently
  rig.root.attach(rig.weaponPivot);

  const fallSign = targetRz !== 0 ? Math.sign(targetRz) : Math.sign(targetRx || 1);

  const joints: Record<string, JointOsc> = {
    torsoZ: makeJoint(rig.torsoPivot.rotation.z, -fallSign * randRange(2.5, 5.5), randRange(-0.18, 0.16), -0.85, 0.75, 9, 3.6),
    torsoX: makeJoint(rig.torsoPivot.rotation.x, randRange(-4, 4), randRange(-0.22, 0.22), -0.65, 0.65, 8, 3.5),
    torsoY: makeJoint(rig.torsoPivot.rotation.y, randRange(-5, 5), randRange(-0.35, 0.35), -0.75, 0.75, 7, 3.6),
    headZ: makeJoint(rig.headGroup.rotation.z, randRange(-7, 7), randRange(-0.32, 0.28), -0.75, 0.75, 11, 3.4),
    headY: makeJoint(rig.headGroup.rotation.y, randRange(-8, 8), randRange(-0.7, 0.7), -1.05, 1.05, 8, 3.4),
    legLZ: makeJoint(rig.legL.rotation.z, randRange(-4, 6), randRange(-0.15, 0.55), -0.65, 1.15, 9, 3.5),
    legLX: makeJoint(rig.legL.rotation.x, randRange(-3, 2), randRange(-0.42, -0.05), -0.7, 0.25, 8, 3.8),
    legRZ: makeJoint(rig.legR.rotation.z, randRange(-5, 5), randRange(-0.28, 0.42), -0.7, 1.05, 9, 3.5),
    legRX: makeJoint(rig.legR.rotation.x, randRange(-2, 3), randRange(0.06, 0.46), -0.25, 0.72, 8, 3.8),
    kneeL: makeJoint(rig.kneeL.rotation.z, randRange(-8, 0), randRange(-0.88, -0.14), -1.65, 0.0, 8, 3.2),
    kneeR: makeJoint(rig.kneeR.rotation.z, randRange(-8, 0), randRange(-0.72, -0.08), -1.55, 0.0, 8, 3.2),
    footL: makeJoint(rig.footL.rotation.z, randRange(-4, 4), randRange(-0.45, 0.2), -0.65, 0.45, 10, 3.5),
    footR: makeJoint(rig.footR.rotation.z, randRange(-4, 4), randRange(-0.45, 0.2), -0.65, 0.45, 10, 3.5),
    // Flung limp arms (splayed away from torso)
    armLX: makeJoint(rig.armLPivot.rotation.x, randRange(-9, -3), randRange(-1.35, -0.45), -1.85, 0.8, 9, 3.2),
    armLZ: makeJoint(rig.armLPivot.rotation.z, randRange(-6, 7), randRange(-0.65, 0.9), -1.35, 1.45, 8, 3.4),
    elbowL: makeJoint(rig.elbowLPivot.rotation.z, randRange(-6, 6), randRange(-0.55, 0.55), -1.25, 1.15, 8, 3.5),
    armRX: makeJoint(rig.armRPivot.rotation.x, randRange(3, 9), randRange(0.45, 1.3), -0.8, 1.85, 9, 3.2),
    armRZ: makeJoint(rig.armRPivot.rotation.z, randRange(-7, 6), randRange(-0.85, 0.75), -1.45, 1.35, 8, 3.4),
    elbowR: makeJoint(rig.elbowRPivot.rotation.z, randRange(-6, 6), randRange(-0.6, 0.55), -1.25, 1.15, 8, 3.5),
  };

  return {
    active: true,
    weaponDetached: true,
    px: 0,
    py: rig.bodyGroup.position.y,
    pz: 0,
    vx: localVx * randRange(0.75, 1.15),
    vy: Math.min(7.5, Math.max(1.1, mag * randRange(1.25, 2.3))),
    vz: localVz * randRange(0.75, 1.15),
    rx: rig.bodyGroup.rotation.x,
    ry: rig.bodyGroup.rotation.y,
    rz: rig.bodyGroup.rotation.z,
    wrx: (targetRx - rig.bodyGroup.rotation.x) * randRange(2.4, 3.8) + randRange(-2.5, 2.5),
    wry: randRange(-1.8, 1.8),
    wrz: (targetRz - rig.bodyGroup.rotation.z) * randRange(2.4, 3.8) + randRange(-2.2, 2.2),
    targetRx,
    targetRz,
    // Weapon detached state in root-local coordinates
    wx: rig.weaponPivot.position.x,
    wy: Math.max(0.2, rig.weaponPivot.position.y),
    wz: rig.weaponPivot.position.z,
    wvx: localVx * randRange(0.55, 1.2) + randRange(-1.2, 1.6),
    wvy: Math.min(6.5, randRange(1.8, 3.2) + mag * 0.65),
    wvz: localVz * randRange(0.55, 1.2) + randRange(0.6, 2.2),
    wrx2: rig.weaponPivot.rotation.x,
    wry2: rig.weaponPivot.rotation.y,
    wrz2: rig.weaponPivot.rotation.z,
    wwx: randRange(-8, 8),
    wwy: randRange(-7, 7),
    wwz: randRange(-9, 9),
    joints,
    jointList: Object.values(joints),
    settledTime: 0,
    bounces: 0,
  };
}

export function applyBlastToRagdoll(
  st: SoldierMotionState,
  blastX: number,
  blastZ: number,
  radius: number,
  force: number
): void {
  const rd = st.ragdoll;
  if (!rd || !rd.active) return;
  const cosA = Math.cos(st.angle);
  const sinA = Math.sin(st.angle);
  const worldPx = st.x + rd.px * cosA - rd.pz * sinA;
  const worldPz = st.z + rd.px * sinA + rd.pz * cosA;
  const dx = worldPx - blastX;
  const dz = worldPz - blastZ;
  const dist = Math.hypot(dx, dz);
  if (dist > radius * 1.45 || dist < 0.001) return;
  const falloff = 1 - Math.min(1, dist / (radius * 1.45));
  const nx = dx / dist;
  const nz = dz / dist;
  const lvx = nx * cosA + nz * sinA;
  const lvz = -nx * sinA + nz * cosA;
  const push = force * falloff;
  rd.vx += lvx * push;
  rd.vz += lvz * push;
  rd.vy += Math.max(2.0, push * 0.9);
  rd.wrx += randRange(-7, 7) * falloff;
  rd.wrz += randRange(-8, 8) * falloff;
  rd.wvy += Math.max(1.8, push * 0.85);
  rd.wvx += lvx * push * 0.8;
  rd.wvz += lvz * push * 0.8;
  rd.wwx += randRange(-10, 10) * falloff;
  rd.wwz += randRange(-10, 10) * falloff;
  rd.settledTime = 0;
  const list = rd.jointList;
  for (let i = 0; i < list.length; i++) {
    list[i].vel += randRange(-9, 9) * falloff;
  }
}

export function resetRagdoll(rig: SoldierRig3D, st: SoldierMotionState): void {
  const rd = st.ragdoll;
  if (rd && rd.weaponDetached) {
    rig.torsoPivot.attach(rig.weaponPivot);
    rig.weaponPivot.position.set(0.07, 0.41, 0.145);
    rig.weaponPivot.rotation.set(0, 0, 0);
  }
  st.ragdoll = null;
  rig.bodyGroup.position.set(0, 0, 0);
  rig.bodyGroup.rotation.set(0, 0, 0);
  rig.pelvis.position.set(0, 0.9, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  rig.torsoPivot.rotation.set(0, 0, 0);
  rig.headGroup.rotation.set(0, 0, 0);
  rig.legL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
  rig.kneeL.rotation.set(0, 0, 0);
  rig.kneeR.rotation.set(0, 0, 0);
  rig.footL.rotation.set(0, 0, 0);
  rig.footR.rotation.set(0, 0, 0);
  rig.armLPivot.rotation.set(0, 0, 0);
  rig.elbowLPivot.rotation.set(0, 0, 0);
  rig.armRPivot.rotation.set(0, 0, 0);
  rig.elbowRPivot.rotation.set(0, 0, 0);
}

export function stepRagdollRig(
  rig: SoldierRig3D,
  st: SoldierMotionState,
  dt: number,
  obstacles?: ObstacleBox3D[],
  destroyedIds?: Set<number>,
  halfW = 36,
  halfH = 22.5
): void {
  const rd = st.ragdoll;
  if (!rd) return;

  const GRAVITY = -18.5;
  const FLOOR_Y = 0.16;

  // Body rigid motion with gravity, bounce restitution & concrete friction
  rd.vy += GRAVITY * dt;
  rd.px += rd.vx * dt;
  rd.py += rd.vy * dt;
  rd.pz += rd.vz * dt;

  // Soft keep ragdoll near arena death spot so corpses never clip far into void
  const maxDrift = 5.4;
  const drift = Math.hypot(rd.px, rd.pz);
  if (drift > maxDrift) {
    rd.px *= maxDrift / drift;
    rd.pz *= maxDrift / drift;
    rd.vx *= -0.25;
    rd.vz *= -0.25;
  }

  const cosA = Math.cos(st.angle);
  const sinA = Math.sin(st.angle);

  // World-space obstacle & perimeter barrier collision for fallen operator body
  if (obstacles && destroyedIds) {
    const worldBx = st.x + rd.px * cosA - rd.pz * sinA;
    const worldBz = st.z + rd.px * sinA + rd.pz * cosA;
    const worldVx = rd.vx * cosA - rd.vz * sinA;
    const worldVz = rd.vx * sinA + rd.vz * cosA;
    const wallImpact = resolveWorldCircleObstacles(
      worldBx,
      rd.py,
      worldBz,
      worldVx,
      worldVz,
      0.38,
      0.26,
      0.62,
      halfW,
      halfH,
      obstacles,
      destroyedIds
    );
    const relX = _colResult.wx - st.x;
    const relZ = _colResult.wz - st.z;
    rd.px = relX * cosA + relZ * sinA;
    rd.pz = -relX * sinA + relZ * cosA;
    rd.vx = _colResult.wvx * cosA + _colResult.wvz * sinA;
    rd.vz = -_colResult.wvx * sinA + _colResult.wvz * cosA;

    if (wallImpact > 0.85) {
      const slap = Math.min(5.2, wallImpact * 1.15);
      rd.wrx += randRange(-slap, slap) * 0.45;
      rd.wrz += randRange(-slap, slap) * 0.45;
      rd.joints.headZ.vel += randRange(-slap, slap);
      rd.joints.torsoZ.vel += randRange(-slap, slap) * 0.7;
      rd.joints.armLX.vel += randRange(-slap, slap);
      rd.joints.armRX.vel += randRange(-slap, slap);
      rd.bounces += 1;
    }
  }

  // Torque towards resting supine/prone/side posture
  const orientK = rd.py <= FLOOR_Y + 0.08 ? 18 : 6.5;
  const orientD = rd.py <= FLOOR_Y + 0.08 ? 5.8 : 2.6;
  rd.wrx += ((rd.targetRx - rd.rx) * orientK - rd.wrx * orientD) * dt;
  rd.wrz += ((rd.targetRz - rd.rz) * orientK - rd.wrz * orientD) * dt;
  rd.wry *= Math.exp(-3.2 * dt);

  rd.rx += rd.wrx * dt;
  rd.ry += rd.wry * dt;
  rd.rz += rd.wrz * dt;

  if (rd.py <= FLOOR_Y) {
    rd.py = FLOOR_Y;
    if (rd.vy < -1.1) {
      rd.vy *= -0.26;
      rd.bounces += 1;
      // Floor slap excites limp joints slightly on impact
      const slap = Math.min(4.5, Math.abs(rd.vy) * 1.4);
      rd.joints.headZ.vel += randRange(-slap, slap);
      rd.joints.armLX.vel += randRange(-slap, 0);
      rd.joints.armRX.vel += randRange(0, slap);
      rd.joints.kneeL.vel += randRange(-slap, 0);
      rd.joints.kneeR.vel += randRange(-slap, 0);
    } else {
      rd.vy = 0;
    }
    const fric = Math.exp(-7.5 * dt);
    rd.vx *= fric;
    rd.vz *= fric;
  } else {
    const airDrag = Math.exp(-0.65 * dt);
    rd.vx *= airDrag;
    rd.vz *= airDrag;
  }

  // Detached rifle rigid body physics (bounces off concrete walls, cover & floor)
  rd.wvy += GRAVITY * dt;
  rd.wx += rd.wvx * dt;
  rd.wy += rd.wvy * dt;
  rd.wz += rd.wvz * dt;
  rd.wrx2 += rd.wwx * dt;
  rd.wry2 += rd.wwy * dt;
  rd.wrz2 += rd.wwz * dt;

  if (obstacles && destroyedIds) {
    const worldRx = st.x + rd.wx * cosA - rd.wz * sinA;
    const worldRz = st.z + rd.wx * sinA + rd.wz * cosA;
    const worldRvx = rd.wvx * cosA - rd.wvz * sinA;
    const worldRvz = rd.wvx * sinA + rd.wvz * cosA;
    const rifleHit = resolveWorldCircleObstacles(
      worldRx,
      rd.wy,
      worldRz,
      worldRvx,
      worldRvz,
      0.22,
      0.38,
      0.68,
      halfW,
      halfH,
      obstacles,
      destroyedIds
    );
    const relRx = _colResult.wx - st.x;
    const relRz = _colResult.wz - st.z;
    rd.wx = relRx * cosA + relRz * sinA;
    rd.wz = -relRx * sinA + relRz * cosA;
    rd.wvx = _colResult.wvx * cosA + _colResult.wvz * sinA;
    rd.wvz = -_colResult.wvx * sinA + _colResult.wvz * cosA;
    if (rifleHit > 0.65) {
      rd.wwy += randRange(-5.5, 5.5);
      rd.wwz += randRange(-4.5, 4.5);
    }
  }

  if (rd.wy <= 0.045) {
    rd.wy = 0.045;
    if (rd.wvy < -0.9) {
      rd.wvy *= -0.36;
      rd.wwx *= 0.6;
      rd.wwy *= 0.6;
      rd.wwz *= 0.6;
    } else {
      rd.wvy = 0;
    }
    const wFric = Math.exp(-6.8 * dt);
    rd.wvx *= wFric;
    rd.wvz *= wFric;
    // Settle rifle flat on its side
    rd.wrx2 = THREE.MathUtils.damp(rd.wrx2, Math.PI * 0.5, 9, dt);
    rd.wrz2 = THREE.MathUtils.damp(rd.wrz2, 0, 9, dt);
    rd.wwx *= Math.exp(-10 * dt);
    rd.wwy *= Math.exp(-8 * dt);
    rd.wwz *= Math.exp(-10 * dt);
  }

  // Apply body transform
  rig.bodyGroup.position.set(rd.px, rd.py, rd.pz);
  rig.bodyGroup.rotation.set(rd.rx, rd.ry, rd.rz);
  rig.pelvis.position.set(0, 0.9, 0);
  rig.pelvis.rotation.set(0, 0, 0);

  // Step & apply articulated limb ragdoll springs
  const j = rd.joints;
  rig.torsoPivot.rotation.set(stepJoint(j.torsoX, dt), stepJoint(j.torsoY, dt), stepJoint(j.torsoZ, dt));
  rig.headGroup.rotation.set(0, stepJoint(j.headY, dt), stepJoint(j.headZ, dt));
  rig.legL.rotation.set(stepJoint(j.legLX, dt), 0, stepJoint(j.legLZ, dt));
  rig.legR.rotation.set(stepJoint(j.legRX, dt), 0, stepJoint(j.legRZ, dt));
  rig.kneeL.rotation.set(0, 0, stepJoint(j.kneeL, dt));
  rig.kneeR.rotation.set(0, 0, stepJoint(j.kneeR, dt));
  rig.footL.rotation.set(0, 0, stepJoint(j.footL, dt));
  rig.footR.rotation.set(0, 0, stepJoint(j.footR, dt));
  rig.armLPivot.rotation.set(stepJoint(j.armLX, dt), 0, stepJoint(j.armLZ, dt));
  rig.elbowLPivot.rotation.set(0, 0, stepJoint(j.elbowL, dt));
  rig.armRPivot.rotation.set(stepJoint(j.armRX, dt), 0, stepJoint(j.armRZ, dt));
  rig.elbowRPivot.rotation.set(0, 0, stepJoint(j.elbowR, dt));

  // Apply detached rifle transform
  rig.weaponPivot.position.set(rd.wx, rd.wy, rd.wz);
  rig.weaponPivot.rotation.set(rd.wrx2, rd.wry2, rd.wrz2);

  // Ground shadow follows fallen ragdoll torso center smoothly
  const shX = rd.px + (Math.abs(rd.targetRz) > 0.25 ? (rd.targetRz > 0 ? -0.85 : 0.85) : 0);
  const shZ = rd.pz + (Math.abs(rd.targetRx) > 0.25 ? (rd.targetRx > 0 ? 0.85 : -0.85) : 0);
  rig.shadowPlane.position.set(shX, 0.015, shZ);
  rig.shadowPlane.scale.set(1.55, 1.05, 1);
  (rig.shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.36;
  rd.settledTime += dt;
}

export function updateAliveSoldierPose(
  rig: SoldierRig3D,
  s: SoldierSnapshot,
  st: SoldierMotionState,
  now: number,
  dt: number,
  worldScale: number,
  groundZ = 0
): void {
  const zRel = Math.max(0, (s.z ?? groundZ) - groundZ);
  const jumpY = zRel * worldScale * 1.35;

  // Detect landing impact and trigger spring compression dip!
  const isAirborne = s.jumping || zRel > 2.5;
  if (st.wasJumping && !isAirborne) {
    st.landVel = -2.25;
  }
  st.wasJumping = isAirborne;
  // Second-order landing spring
  const landAcc = -st.landDip * 88 - st.landVel * 11.5;
  st.landVel += landAcc * dt;
  st.landDip += st.landVel * dt;
  if (Math.abs(st.landDip) < 0.001 && Math.abs(st.landVel) < 0.01) {
    st.landDip = 0;
    st.landVel = 0;
  }

  // Hit flinch whenever HP drops
  if (s.hp < st.prevHp - 0.5) {
    st.hitFlinch = Math.min(1, st.hitFlinch + Math.min(0.95, (st.prevHp - s.hp) * 0.036 + 0.34));
    st.hitDir = Math.random() > 0.5 ? 1 : -1;
  }
  st.prevHp = s.hp;
  st.hitFlinch = THREE.MathUtils.damp(st.hitFlinch, 0, 14, dt);

  const crouchTarget = s.crouching && zRel < 2.5 ? 1 : 0;
  st.crouch = THREE.MathUtils.damp(st.crouch, crouchTarget, 12, dt);
  const c = st.crouch;

  // Cover tuck & peek lean: tucks slightly lower when taking cover, leans out when aiming/firing
  const coverTarget = s.inCover ? (s.firing || s.aiming ? 0.42 : -0.55) : 0;
  st.coverLean = THREE.MathUtils.damp(st.coverLean, coverTarget, 11, dt);

  // Grenade overhead throw choreography: windup (0..0.14s) -> synced release -> follow-through -> cradle recovery
  const throwTarget = s.throwing ? 1 : 0;
  st.throwAnim = THREE.MathUtils.damp(st.throwAnim, throwTarget, s.throwing ? 20 : 10, dt);
  if (s.throwing) {
    st.throwCycle = Math.min(0.45, st.throwCycle + dt);
  } else if (st.throwAnim < 0.04) {
    st.throwCycle = 0;
  }
  const throwInRelease = s.throwing && st.throwCycle >= 0.135;
  const throwWindup = s.throwing && !throwInRelease
    ? Math.min(1, st.throwCycle / 0.135)
    : 0;
  const throwSnap = throwInRelease
    ? Math.max(0, 1 - (st.throwCycle - 0.135) / 0.28)
    : Math.max(0, st.throwAnim * 0.45);

  const spd = st.speed;
  const fwdDir = st.fwdSpeed >= -0.05 ? 1 : -1;
  const flinch = st.hitFlinch;

  // Role-specific tactical posture multipliers
  const isSniper = s.role === 'sniper';
  const isCqb = s.role === 'cqb';
  const isMedic = s.role === 'medic';
  const roleForwardLean = isCqb ? -0.08 : isSniper ? -0.025 : isMedic ? -0.035 : -0.05;
  const roleStanceWidth = isCqb ? 0.14 : isSniper ? 0.06 : 0.1;

  // Keep proportions authentic — anatomical kneel/crouch & spring landing dip
  rig.bodyGroup.rotation.set(0, 0, 0);
  rig.bodyGroup.position.set(0, jumpY, 0);
  rig.bodyGroup.scale.set(1, 1, 1);

  const bob = isAirborne ? 0 : Math.abs(Math.sin(st.walkPhase)) * 0.052 * spd * (1 - c * 0.55);
  rig.pelvis.position.y = THREE.MathUtils.lerp(0.9, 0.58, c) + bob + st.landDip * 0.46;
  // Counter-twist pelvis during running, strafing, and grenade windup/release
  const strafeTwist = THREE.MathUtils.clamp(-st.strafeSpeed * 0.36, -0.34, 0.34);
  const runTwist = Math.sin(st.walkPhase) * 0.15 * spd;
  const throwTwist = st.throwAnim * (throwInRelease || !s.throwing ? 0.34 * throwSnap : -0.44 * throwWindup);
  rig.pelvis.rotation.y = THREE.MathUtils.damp(
    rig.pelvis.rotation.y,
    strafeTwist + runTwist + throwTwist * 0.45,
    13,
    dt
  );
  rig.pelvis.rotation.x = THREE.MathUtils.damp(
    rig.pelvis.rotation.x,
    THREE.MathUtils.clamp(st.strafeSpeed * 0.09, -0.09, 0.09),
    12,
    dt
  );

  rig.shadowPlane.position.set(0, 0.015, 0);
  const shadowScale = Math.max(0.55, 1 - zRel * 0.015) * (1 - c * 0.08);
  rig.shadowPlane.scale.set(shadowScale, shadowScale, 1);
  (rig.shadowPlane.material as THREE.MeshBasicMaterial).opacity =
    0.58 * Math.max(0.4, 1 - zRel * 0.02);

  // Legs: velocity-matched stride + lateral strafe hip abduction + heel-strike / toe-off roll
  if (isAirborne) {
    rig.legL.rotation.set(-0.04, 0, 0.52);
    rig.legR.rotation.set(0.04, 0, -0.28);
    rig.kneeL.rotation.set(0, 0, -0.86);
    rig.kneeR.rotation.set(0, 0, -0.58);
    rig.footL.rotation.set(0, 0, -0.28);
    rig.footR.rotation.set(0, 0, -0.36);
  } else {
    const absFwd = Math.abs(st.fwdSpeed);
    const absStrafe = Math.abs(st.strafeSpeed);
    const strafeRatio = absStrafe / (absFwd + absStrafe + 0.05);
    const phase = st.walkPhase * fwdDir;
    const strideAmp = 0.56 * spd * (1 - c * 0.46) * (1 - strafeRatio * 0.48);
    const idleSplit = (1 - Math.min(1, spd * 3.5)) * roleStanceWidth;
    const stride = Math.sin(phase) * strideAmp;
    const latSwing = Math.sin(st.walkPhase) * THREE.MathUtils.clamp(st.strafeSpeed, -1, 1) * 0.34 * (1 - c * 0.5);
    const latGap = absStrafe * 0.085 * (1 - c * 0.4);
    const liftL = Math.max(0, Math.cos(phase)) * 0.68 * spd;
    const liftR = Math.max(0, -Math.cos(phase)) * 0.68 * spd;
    const landFlex = Math.max(0, -st.landDip) * 2.3;
    rig.legL.rotation.set(-latGap - latSwing, 0, stride + idleSplit + c * 0.65 + landFlex * 0.6);
    rig.legR.rotation.set(latGap + latSwing * 0.85, 0, -stride - idleSplit * 0.8 + c * 0.25 + landFlex * 0.6);
    rig.kneeL.rotation.set(0, 0, -liftL - idleSplit * 0.7 - c * 1.04 - landFlex);
    rig.kneeR.rotation.set(0, 0, -liftR - idleSplit * 0.5 - c * 0.9 - landFlex);
    const ankleL = Math.sin(phase + 0.5) * 0.28 * spd * (1 - c * 0.7) + c * 0.24;
    const ankleR = -Math.sin(phase + 0.5) * 0.28 * spd * (1 - c * 0.7) + c * 0.12;
    rig.footL.rotation.set(latGap * 0.65 + latSwing * 0.55, 0, ankleL);
    rig.footR.rotation.set(-latGap * 0.65 - latSwing * 0.5, 0, ankleR);
  }

  // Torso: acceleration lean, sprint lean, turn banking, cover peek, stun stagger, hit flinch, melee lunge
  const breath = Math.sin(now * 0.0024 + s.id * 1.7) * (isSniper && s.aiming ? 0.006 : 0.015);
  const stunWobble = s.stunned ? Math.sin(now * 0.014 + s.id) * 0.18 : 0;
  if (s.meleeing) {
    st.meleePhase = (st.meleePhase + dt * 11) % (Math.PI * 2);
  } else {
    st.meleePhase = THREE.MathUtils.damp(st.meleePhase, 0, 14, dt);
  }
  const meleeTwist = s.meleeing ? Math.sin(st.meleePhase) * 0.58 : 0;
  const meleePunch = s.meleeing ? Math.max(0, Math.sin(st.meleePhase)) : 0;
  const meleeLunge = -meleePunch * 0.18;
  const healLean = s.healing ? -0.15 : 0;
  const accelLean = THREE.MathUtils.clamp(-st.accelFwd * 0.14, -0.12, 0.12);
  const turnBank = THREE.MathUtils.clamp(-st.turnVel * 0.08, -0.18, 0.18);
  const runLean = roleForwardLean - spd * (fwdDir > 0 ? 0.12 : -0.05) - c * 0.15;
  const throwTorsoZ = st.throwAnim * (throwInRelease || !s.throwing ? -0.24 * throwSnap : 0.16 * throwWindup);

  rig.torsoPivot.rotation.z =
    runLean +
    accelLean +
    meleeLunge +
    throwTorsoZ +
    breath * 0.5 +
    flinch * 0.26 +
    healLean +
    stunWobble * 0.6;
  rig.torsoPivot.rotation.y =
    -rig.pelvis.rotation.y * 0.78 +
    meleeTwist +
    throwTwist * 0.58 +
    (s.aiming && isSniper ? -0.14 : 0);
  rig.torsoPivot.rotation.x =
    flinch * st.hitDir * 0.18 +
    stunWobble * 0.8 +
    turnBank +
    st.coverLean * 0.22 -
    THREE.MathUtils.clamp(st.strafeSpeed * 0.06, -0.06, 0.06);

  // Head: leads turn direction, tucks to optic on ADS, scans when idle/medic, whips on flinch, tracks grenade target
  const turnLead = THREE.MathUtils.clamp(st.turnVel * 0.12, -0.32, 0.32);
  const headScan =
    spd < 0.15 && !s.aiming && !s.firing && !s.throwing
      ? Math.sin(now * (isMedic ? 0.0022 : 0.0014) + s.id * 2.3) * (isMedic ? 0.22 : 0.14)
      : 0;
  const adsHeadTilt = s.aiming && !s.reloading ? (isSniper ? -0.11 : -0.05) : 0;
  rig.headGroup.rotation.z = -rig.torsoPivot.rotation.z * 0.82 + flinch * 0.18 + adsHeadTilt;
  rig.headGroup.rotation.y = headScan + turnLead - meleeTwist * 0.4 - throwTwist * 0.42 + stunWobble;
  rig.headGroup.rotation.x = adsHeadTilt * 0.8;

  // Weapon firing recoil + muzzle flash
  if (s.firing) {
    st.recoil = isSniper ? 0.13 : isCqb ? 0.075 : 0.095;
    rig.muzzleFlash.visible = true;
    rig.muzzleFlash.rotation.x += 1.25;
  } else {
    st.recoil = THREE.MathUtils.damp(st.recoil, 0, isSniper ? 14 : 21, dt);
    rig.muzzleFlash.visible = false;
  }

  // 3-step tactical reload choreography:
  // 0.00-0.32: drop support hand to chest mag pouch & tilt weapon
  // 0.32-0.68: insert fresh mag & rock upward
  // 0.68-1.00: slap bolt catch & return weapon to shoulder
  let reloadMagDip = 0;
  let reloadBoltSlap = 0;
  let reloadTwist = 0;
  if (s.reloading) {
    st.reloadPhase = (st.reloadPhase + dt * 1.15) % 1;
    const ph = st.reloadPhase;
    if (ph < 0.32) {
      const t = ph / 0.32;
      reloadMagDip = t;
      reloadTwist = t * 0.7;
    } else if (ph < 0.68) {
      const t = (ph - 0.32) / 0.36;
      reloadMagDip = 1 - Math.sin(t * Math.PI * 0.5) * 0.35;
      reloadTwist = 0.7 + Math.sin(t * Math.PI) * 0.3;
    } else {
      const t = (ph - 0.68) / 0.32;
      reloadMagDip = Math.max(0, (1 - t) * 0.65);
      reloadBoltSlap = Math.sin(t * Math.PI);
      reloadTwist = (1 - t) * 0.7;
    }
  } else {
    st.reloadPhase = 0;
  }

  const adsRaise = s.aiming && !s.reloading && !s.throwing ? 1 : 0;
  const readyDip = !s.aiming && !s.firing && !s.throwing && spd > 0.42 ? (isCqb ? -0.09 : -0.17) : 0;
  const stunDroop = s.stunned ? -0.34 : 0;
  const throwCradle = st.throwAnim;

  // Rifle shifts securely into left support hand cradle during grenade windup/throw, and thrusts on melee
  rig.weaponPivot.position.set(
    0.07 - st.recoil - reloadMagDip * 0.035 + adsRaise * 0.03 - throwCradle * 0.045 + meleePunch * 0.14,
    0.41 + breath * 0.35 - reloadMagDip * 0.055 + stunDroop * 0.12 + adsRaise * 0.035 - throwCradle * 0.04,
    0.145 - adsRaise * 0.035 - throwCradle * 0.115
  );
  rig.weaponPivot.rotation.set(
    reloadTwist * 0.54 + stunWobble * 0.3 + throwCradle * 0.62,
    s.meleeing ? Math.sin(st.meleePhase) * 0.85 : -reloadMagDip * 0.16 + adsRaise * 0.05 + throwCradle * 0.48,
    st.recoil * 0.85 + readyDip - reloadMagDip * 0.26 + stunDroop + reloadBoltSlap * 0.12 - throwCradle * 0.22 + meleePunch * 0.24
  );

  // Arms dynamically match ADS cheek-weld, recoil, 3-step reload, grenade throw windup->release, melee & healing!
  const lReloadPitch = reloadMagDip * 0.75 + reloadBoltSlap * 0.42;
  const lReloadRoll = -reloadMagDip * 0.64 - reloadBoltSlap * 0.22;
  const rArmRecoil = st.recoil * 0.92;
  const armSway = Math.sin(st.walkPhase) * 0.045 * spd;
  const throwRightPitch = throwCradle * (throwInRelease || !s.throwing ? 0.72 * throwSnap : -1.52 * throwWindup);
  const throwRightRoll = throwCradle * (throwInRelease || !s.throwing ? -0.78 * throwSnap : 1.18 * throwWindup);
  const throwRightElbow = throwCradle * (throwInRelease || !s.throwing ? 0.24 * throwSnap : 0.72 * throwWindup);
  const throwLeftPitch = throwCradle * -0.42;
  const throwLeftRoll = throwCradle * 0.28;

  rig.armLPivot.rotation.x = THREE.MathUtils.damp(
    rig.armLPivot.rotation.x,
    lReloadPitch + (s.healing ? -0.25 : 0) + (s.stunned ? -0.28 : 0) + adsRaise * 0.08 + throwLeftPitch,
    15,
    dt
  );
  rig.armLPivot.rotation.z = THREE.MathUtils.damp(
    rig.armLPivot.rotation.z,
    lReloadRoll + readyDip * 0.6 + armSway - rArmRecoil * 0.4 + adsRaise * 0.12 + throwLeftRoll + meleePunch * 0.42,
    15,
    dt
  );
  rig.elbowLPivot.rotation.z = THREE.MathUtils.damp(
    rig.elbowLPivot.rotation.z,
    -reloadMagDip * 0.72 + reloadBoltSlap * 0.32 + (s.healing ? 0.34 : 0) - throwCradle * 0.28 + meleePunch * 0.25,
    15,
    dt
  );

  rig.armRPivot.rotation.x = THREE.MathUtils.damp(
    rig.armRPivot.rotation.x,
    reloadMagDip * 0.2 + (s.stunned ? 0.24 : 0) + throwRightPitch,
    18,
    dt
  );
  rig.armRPivot.rotation.z = THREE.MathUtils.damp(
    rig.armRPivot.rotation.z,
    rArmRecoil + readyDip * 0.7 + stunDroop * 0.5 - armSway * 0.6 + throwRightRoll + meleePunch * 0.48,
    19,
    dt
  );
  rig.elbowRPivot.rotation.z = THREE.MathUtils.damp(
    rig.elbowRPivot.rotation.z,
    -reloadMagDip * 0.2 + rArmRecoil * 0.5 + throwRightElbow + meleePunch * 0.22,
    18,
    dt
  );
}
