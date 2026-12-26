import * as THREE from 'three';

/**
 * Generador procedural de texturas PBR (Albedo, Bump/Relieve y Rugosidad)
 * con estética militar-industrial realista. 100% en memoria (cero 404).
 */

function seeded(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function finalizeColorTex(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function finalizeDataTex(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
  dispose: () => void;
}

export function createConcreteWallPBR(maxAniso: number, seed = 101): PBRMapSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = bmp.width = size;
  col.height = bmp.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rand = seeded(seed);

  cCtx.fillStyle = '#5a6066';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Grano y suciedad de hormigón encofrado
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1 + rand() * 3;
    const dark = rand() > 0.45;
    cCtx.fillStyle = dark ? `rgba(24,28,32,${0.05 + rand() * 0.14})` : `rgba(180,188,195,${0.03 + rand() * 0.08})`;
    cCtx.fillRect(x, y, w, w);
    bCtx.fillStyle = dark ? 'rgba(60,60,60,0.22)' : 'rgba(210,210,210,0.18)';
    bCtx.fillRect(x, y, w, w);
  }

  // Juntas de panel y manchas verticales de lluvia
  for (let x = 0; x < size; x += 64) {
    cCtx.fillStyle = 'rgba(18,22,26,0.45)';
    cCtx.fillRect(x, 0, 2, size);
    bCtx.fillStyle = '#303030';
    bCtx.fillRect(x, 0, 3, size);
  }
  cCtx.fillStyle = 'rgba(18,22,26,0.38)';
  cCtx.fillRect(0, 128, size, 2);
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 128, size, 3);

  // Escurrimiento sutil en parte superior e inferior
  const grimeTop = cCtx.createLinearGradient(0, 0, 0, 48);
  grimeTop.addColorStop(0, 'rgba(22,25,28,0.42)');
  grimeTop.addColorStop(1, 'rgba(22,25,28,0)');
  cCtx.fillStyle = grimeTop;
  cCtx.fillRect(0, 0, size, 48);

  const grimeBot = cCtx.createLinearGradient(0, size - 56, 0, size);
  grimeBot.addColorStop(0, 'rgba(30,26,20,0)');
  grimeBot.addColorStop(1, 'rgba(24,22,18,0.52)');
  cCtx.fillStyle = grimeBot;
  cCtx.fillRect(0, size - 56, size, 56);

  // Agujeros de tirante de encofrado
  for (const py of [36, 96, 160, 220]) {
    for (const px of [18, 46, 82, 110, 146, 174, 210, 238]) {
      cCtx.fillStyle = 'rgba(16,18,20,0.65)';
      cCtx.beginPath();
      cCtx.arc(px, py, 2.2, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = '#181818';
      bCtx.beginPath();
      bCtx.arc(px, py, 2.4, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  // Franja táctica de advertencia en la base
  cCtx.save();
  cCtx.beginPath();
  cCtx.rect(0, size - 24, size, 16);
  cCtx.clip();
  cCtx.fillStyle = '#c28b24';
  cCtx.fillRect(0, size - 24, size, 16);
  cCtx.fillStyle = 'rgba(28,28,28,0.82)';
  for (let x = -24; x < size + 24; x += 26) {
    cCtx.beginPath();
    cCtx.moveTo(x, size - 24);
    cCtx.lineTo(x + 12, size - 24);
    cCtx.lineTo(x + 2, size - 8);
    cCtx.lineTo(x - 10, size - 8);
    cCtx.closePath();
    cCtx.fill();
  }
  cCtx.restore();

  const map = finalizeColorTex(col, 1, 1, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 1, 1, maxAniso);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

export function createSandbagPBR(maxAniso: number, seed = 202): PBRMapSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = bmp.width = size;
  col.height = bmp.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rand = seeded(seed);

  cCtx.fillStyle = '#736a58';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#505050';
  bCtx.fillRect(0, 0, size, size);

  const rows = 5;
  const bagH = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : 32;
    for (let x = -64; x < size + 64; x += 64) {
      const bx = x + offset;
      const by = r * bagH;
      const tint = Math.floor((rand() - 0.5) * 18);
      const grad = cCtx.createLinearGradient(bx, by, bx, by + bagH);
      grad.addColorStop(0, `rgb(${98 + tint},${90 + tint},${74 + tint})`);
      grad.addColorStop(0.45, `rgb(${132 + tint},${121 + tint},${98 + tint})`);
      grad.addColorStop(1, `rgb(${74 + tint},${68 + tint},${55 + tint})`);
      cCtx.fillStyle = grad;
      cCtx.beginPath();
      cCtx.roundRect(bx + 2, by + 2, 60, bagH - 4, 12);
      cCtx.fill();

      cCtx.strokeStyle = 'rgba(28,24,18,0.65)';
      cCtx.lineWidth = 2;
      cCtx.stroke();

      const bGrad = bCtx.createRadialGradient(bx + 32, by + bagH * 0.5, 4, bx + 32, by + bagH * 0.5, 34);
      bGrad.addColorStop(0, '#ffffff');
      bGrad.addColorStop(0.75, '#999999');
      bGrad.addColorStop(1, '#1a1a1a');
      bCtx.fillStyle = bGrad;
      bCtx.beginPath();
      bCtx.roundRect(bx + 2, by + 2, 60, bagH - 4, 12);
      bCtx.fill();
    }
  }

  // Trama de arpillera sutil
  cCtx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let i = 0; i < 1800; i++) {
    cCtx.fillRect(rand() * size, rand() * size, 2, 1);
  }

  const map = finalizeColorTex(col, 1, 1, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 1, 1, maxAniso);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

export function createArmorSteelPBR(maxAniso: number, seed = 303): PBRMapSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = bmp.width = size;
  col.height = bmp.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rand = seeded(seed);

  cCtx.fillStyle = '#363d45';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Acero cepillado horizontal
  for (let i = 0; i < 650; i++) {
    const y = rand() * size;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(200,210,220,0.05)' : 'rgba(10,14,18,0.12)';
    cCtx.fillRect(0, y, size, 1 + rand() * 1.2);
  }

  // Placas atornilladas con bisel
  for (const py of [0, 128]) {
    for (const px of [0, 128]) {
      cCtx.strokeStyle = 'rgba(15,18,22,0.8)';
      cCtx.lineWidth = 3;
      cCtx.strokeRect(px + 3, py + 3, 122, 122);
      bCtx.strokeStyle = '#252525';
      bCtx.lineWidth = 3;
      bCtx.strokeRect(px + 3, py + 3, 122, 122);

      for (const [rx, ry] of [
        [px + 12, py + 12],
        [px + 116, py + 12],
        [px + 12, py + 116],
        [px + 116, py + 116],
      ]) {
        cCtx.fillStyle = '#5a6470';
        cCtx.beginPath();
        cCtx.arc(rx, ry, 3.2, 0, Math.PI * 2);
        cCtx.fill();
        bCtx.fillStyle = '#e5e5e5';
        bCtx.beginPath();
        bCtx.arc(rx, ry, 3.4, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  // Rasguños y desgaste metálico en aristas
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    cCtx.fillStyle = 'rgba(170,180,192,0.12)';
    cCtx.fillRect(x, y, 4 + rand() * 14, 1);
  }

  const map = finalizeColorTex(col, 1, 1, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 1, 1, maxAniso);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

export function createMilitaryCratePBR(maxAniso: number, seed = 404): PBRMapSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = bmp.width = size;
  col.height = bmp.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rand = seeded(seed);

  cCtx.fillStyle = '#595c46';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#7c7c7c';
  bCtx.fillRect(0, 0, size, size);

  // Listones de madera pintada oliva
  for (let y = 0; y < size; y += 32) {
    const tint = Math.floor((rand() - 0.5) * 14);
    cCtx.fillStyle = `rgb(${89 + tint},${92 + tint},${70 + tint})`;
    cCtx.fillRect(0, y, size, 30);
    cCtx.fillStyle = 'rgba(20,22,16,0.65)';
    cCtx.fillRect(0, y + 30, size, 2);
    bCtx.fillStyle = '#2a2a2a';
    bCtx.fillRect(0, y + 29, size, 3);
  }

  // Marco y refuerzo diagonal
  cCtx.strokeStyle = '#3d4132';
  cCtx.lineWidth = 24;
  cCtx.strokeRect(12, 12, size - 24, size - 24);
  bCtx.strokeStyle = '#dadada';
  bCtx.lineWidth = 24;
  bCtx.strokeRect(12, 12, size - 24, size - 24);

  cCtx.strokeStyle = 'rgba(210,180,100,0.45)';
  cCtx.lineWidth = 10;
  cCtx.beginPath();
  cCtx.moveTo(46, 200);
  cCtx.lineTo(210, 200);
  cCtx.stroke();

  // Escuadras metálicas en las esquinas
  cCtx.fillStyle = '#2b3036';
  for (const [cx, cy] of [
    [0, 0],
    [size - 32, 0],
    [0, size - 32],
    [size - 32, size - 32],
  ]) {
    cCtx.fillRect(cx, cy, 32, 32);
    bCtx.fillStyle = '#f0f0f0';
    bCtx.fillRect(cx, cy, 32, 32);
  }

  const map = finalizeColorTex(col, 1, 1, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 1, 1, maxAniso);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

export function createIndustrialFloorPBR(isWet: boolean, maxAniso: number): PBRMapSet {
  const size = 512;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  const rgh = document.createElement('canvas');
  col.width = bmp.width = rgh.width = size;
  col.height = bmp.height = rgh.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rCtx = rgh.getContext('2d')!;
  const rand = seeded(isWet ? 909 : 505);

  cCtx.fillStyle = isWet ? '#232a32' : '#3a3f44';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = isWet ? '#606060' : '#d6d6d6';
  rCtx.fillRect(0, 0, size, size);

  // Grano mineral y manchas de aceite/humedad
  for (let i = 0; i < 6000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 3.5;
    const bright = rand() > 0.5;
    cCtx.fillStyle = bright
      ? isWet
        ? 'rgba(130,150,170,0.045)'
        : 'rgba(190,196,202,0.055)'
      : 'rgba(14,16,18,0.14)';
    cCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = bright ? 'rgba(180,180,180,0.2)' : 'rgba(65,65,65,0.2)';
    bCtx.fillRect(x, y, s, s);
  }

  // Charcos sutiles (rugosidad baja) en clima lluvioso
  for (let i = 0; i < (isWet ? 10 : 4); i++) {
    const px = rand() * size;
    const py = rand() * size;
    const pr = 28 + rand() * 68;
    const pGrad = rCtx.createRadialGradient(px, py, 4, px, py, pr);
    pGrad.addColorStop(0, isWet ? '#181818' : '#9a9a9a');
    pGrad.addColorStop(1, isWet ? '#606060' : '#d6d6d6');
    rCtx.fillStyle = pGrad;
    rCtx.beginPath();
    rCtx.arc(px, py, pr, 0, Math.PI * 2);
    rCtx.fill();

    const cPuddle = cCtx.createRadialGradient(px, py, 4, px, py, pr);
    cPuddle.addColorStop(0, isWet ? 'rgba(12,18,24,0.42)' : 'rgba(28,30,32,0.18)');
    cPuddle.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = cPuddle;
    cCtx.beginPath();
    cCtx.arc(px, py, pr, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Juntas de losa industrial (2x2 por textura)
  for (const pos of [0, 256]) {
    cCtx.fillStyle = 'rgba(14,16,18,0.68)';
    cCtx.fillRect(pos, 0, 4, size);
    cCtx.fillRect(0, pos, size, 4);
    bCtx.fillStyle = '#202020';
    bCtx.fillRect(pos, 0, 5, size);
    bCtx.fillRect(0, pos, size, 5);
  }

  // Anclajes de esquina discretos
  cCtx.fillStyle = 'rgba(150,158,165,0.28)';
  for (const sx of [0, 256]) {
    for (const sy of [0, 256]) {
      cCtx.fillRect(sx + 12, sy + 12, 6, 6);
      cCtx.fillRect(sx + 238, sy + 12, 6, 6);
      cCtx.fillRect(sx + 12, sy + 238, 6, 6);
      cCtx.fillRect(sx + 238, sy + 238, 6, 6);
    }
  }

  const map = finalizeColorTex(col, 8, 5, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 8, 5, maxAniso);
  const roughnessMap = finalizeDataTex(rgh, 8, 5, maxAniso);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createGravelGroundTexture(isWet: boolean, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seeded(isWet ? 331 : 229);
  ctx.fillStyle = isWet ? '#1f2521' : '#373c32';
  ctx.fillRect(0, 0, size, size);

  // Soft soil/moss patches for organic variation
  for (let i = 0; i < 42; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const pr = 22 + rand() * 58;
    const grad = ctx.createRadialGradient(px, py, 2, px, py, pr);
    grad.addColorStop(0, isWet ? 'rgba(20,28,22,0.28)' : 'rgba(68,72,54,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine mineral gravel grain (1-2px crisp specks)
  for (let i = 0; i < 16000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = rand();
    ctx.fillStyle =
      r > 0.68
        ? isWet
          ? 'rgba(84,96,84,0.24)'
          : 'rgba(116,120,98,0.24)'
        : r > 0.34
        ? 'rgba(42,40,34,0.26)'
        : 'rgba(18,20,16,0.28)';
    const sz = r > 0.9 ? 2 : 1.3;
    ctx.fillRect(x, y, sz, sz);
  }
  return finalizeColorTex(c, 36, 36, maxAniso);
}

export function createHazardBarrierTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5c6268';
  ctx.fillRect(0, 0, 256, 64);

  // Juntas verticales de barrera Jersey
  ctx.fillStyle = 'rgba(20,22,26,0.55)';
  ctx.fillRect(126, 0, 4, 64);

  // Franja de peligro ámbar/negro en borde superior
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 4, 256, 14);
  ctx.clip();
  ctx.fillStyle = '#ca8a24';
  ctx.fillRect(0, 4, 256, 14);
  ctx.fillStyle = '#1b1d20';
  for (let x = -24; x < 280; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 4);
    ctx.lineTo(x + 14, 4);
    ctx.lineTo(x + 4, 18);
    ctx.lineTo(x - 10, 18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  return finalizeColorTex(c, 1, 1, maxAniso);
}

export function createSkyDomeTexture(isWet: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  if (isWet) {
    grad.addColorStop(0, '#070b12');
    grad.addColorStop(0.45, '#111b2a');
    grad.addColorStop(0.75, '#1c2838');
    grad.addColorStop(1, '#0e141c');
  } else {
    grad.addColorStop(0, '#2a394a');
    grad.addColorStop(0.38, '#4e5d6c');
    grad.addColorStop(0.62, '#7d7a6e');
    grad.addColorStop(0.74, '#4c4943');
    grad.addColorStop(1, '#202428');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoldierIntentSpriteTexture(text: string, borderColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 36;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(10, 14, 20, 0.88)';
  ctx.beginPath();
  ctx.roundRect(6, 3, 148, 30, 6);
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = '700 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(text, 80, 19);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface SoldierPBRBundle {
  bduMaps: THREE.CanvasTexture[];
  bduBump: THREE.CanvasTexture;
  corduraMap: THREE.CanvasTexture;
  corduraBump: THREE.CanvasTexture;
  gunMetalMap: THREE.CanvasTexture;
  gunMetalBump: THREE.CanvasTexture;
  polymerBump: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  dispose: () => void;
}

function createCamoBDUTexture(
  palette: [string, string, string, string, string],
  seed: number,
  maxAniso: number
): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seeded(seed);

  // Base cloth color
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, size, size);

  // Layered organic Multicam-style irregular blotches
  for (let layer = 1; layer < palette.length; layer++) {
    ctx.fillStyle = palette[layer];
    const count = layer === 1 ? 26 : layer === 2 ? 30 : 22;
    for (let i = 0; i < count; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rx = (layer === 4 ? 7 : 14) + rand() * (layer === 1 ? 28 : 18);
      const ry = (layer === 4 ? 4 : 8) + rand() * 14;
      const rot = rand() * Math.PI;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (cx + ox + rx < 0 || cx + ox - rx > size || cy + oy + ry < 0 || cy + oy - ry > size) continue;
          ctx.save();
          ctx.translate(cx + ox, cy + oy);
          ctx.rotate(rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  // Fine ripstop crosshatch weave
  ctx.fillStyle = 'rgba(0,0,0,0.065)';
  for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
  for (let x = 0; x < size; x += 4) ctx.fillRect(x, 0, 1, size);

  // Subtle fabric micro-grain
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(rand() * size, rand() * size, 2, 1);
  }

  return finalizeColorTex(c, 2, 2, maxAniso);
}

export function createSoldierPBRBundle(maxAniso: number): SoldierPBRBundle {
  // 6 distinct authentic special-forces camo palettes (never neon plastic)
  // Squad 0 (Alpha): Urban Woodland-Slate Multicam
  const bduAlpha = createCamoBDUTexture(
    ['#3c433c', '#2c3330', '#50564b', '#1f2426', '#696c5d'],
    1101,
    maxAniso
  );
  // Squad 1 (Bravo): Arid Multicam / Coyote Desert
  const bduBravo = createCamoBDUTexture(
    ['#6c624e', '#524938', '#85785c', '#3d3629', '#a09172'],
    2207,
    maxAniso
  );
  // Squad 2 (Charlie): Dark Ranger / Night Ops Multicam
  const bduCharlie = createCamoBDUTexture(
    ['#2f3331', '#1e2120', '#45433b', '#141718', '#5c5548'],
    3313,
    maxAniso
  );
  // Squad 3 (Delta): Jungle Moss / Emerald Tropic
  const bduDelta = createCamoBDUTexture(
    ['#304237', '#203028', '#445948', '#17231d', '#5c725e'],
    4421,
    maxAniso
  );
  // Squad 4 (Echo): Maritime Navy / Arctic Cobalt
  const bduEcho = createCamoBDUTexture(
    ['#2c3847', '#1d2633', '#3e4d60', '#141b26', '#56677d'],
    5531,
    maxAniso
  );
  // Squad 5 (Foxtrot): Alpine Rust / Ochre Spec-Ops
  const bduFoxtrot = createCamoBDUTexture(
    ['#544033', '#3b2c22', '#6e5240', '#271e18', '#856652'],
    6641,
    maxAniso
  );

  // Ripstop fabric bump map
  const bduBumpCanvas = document.createElement('canvas');
  bduBumpCanvas.width = bduBumpCanvas.height = 128;
  const bb = bduBumpCanvas.getContext('2d')!;
  bb.fillStyle = '#808080';
  bb.fillRect(0, 0, 128, 128);
  bb.fillStyle = '#606060';
  for (let i = 0; i < 128; i += 4) {
    bb.fillRect(0, i, 128, 1);
    bb.fillRect(i, 0, 1, 128);
  }
  const bduBump = finalizeDataTex(bduBumpCanvas, 3, 3, maxAniso);

  // Ballistic Cordura 1000D + MOLLE webbing channels
  const cSize = 256;
  const corduraCol = document.createElement('canvas');
  const corduraBmp = document.createElement('canvas');
  corduraCol.width = corduraBmp.width = cSize;
  corduraCol.height = corduraBmp.height = cSize;
  const cc = corduraCol.getContext('2d')!;
  const cb = corduraBmp.getContext('2d')!;
  const cRand = seeded(4409);

  cc.fillStyle = '#b8b4aa';
  cc.fillRect(0, 0, cSize, cSize);
  cb.fillStyle = '#787878';
  cb.fillRect(0, 0, cSize, cSize);

  // Woven nylon micro-texture
  for (let i = 0; i < 3500; i++) {
    const x = cRand() * cSize;
    const y = cRand() * cSize;
    cc.fillStyle = cRand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.09)';
    cc.fillRect(x, y, 2, 2);
  }
  // Horizontal MOLLE webbing straps + vertical bar-tack stitching
  for (let y = 18; y < cSize; y += 38) {
    cc.fillStyle = 'rgba(0,0,0,0.16)';
    cc.fillRect(0, y, cSize, 16);
    cc.fillStyle = 'rgba(255,255,255,0.06)';
    cc.fillRect(0, y + 1, cSize, 2);
    cc.fillStyle = 'rgba(0,0,0,0.32)';
    cc.fillRect(0, y + 15, cSize, 2);

    cb.fillStyle = '#cfcfcf';
    cb.fillRect(0, y, cSize, 15);
    cb.fillStyle = '#303030';
    cb.fillRect(0, y + 15, cSize, 3);

    for (let x = 22; x < cSize; x += 42) {
      cc.fillStyle = 'rgba(20,20,18,0.45)';
      cc.fillRect(x, y, 3, 16);
      cb.fillStyle = '#404040';
      cb.fillRect(x, y, 3, 16);
    }
  }
  const corduraMap = finalizeColorTex(corduraCol, 1, 1, maxAniso);
  const corduraBump = finalizeDataTex(corduraBmp, 1, 1, maxAniso);

  // Parkerized matte gunmetal steel with subtle brushed edge wear
  const gSize = 256;
  const gCol = document.createElement('canvas');
  const gBmp = document.createElement('canvas');
  gCol.width = gBmp.width = gSize;
  gCol.height = gBmp.height = gSize;
  const gc = gCol.getContext('2d')!;
  const gb = gBmp.getContext('2d')!;
  const gRand = seeded(5501);

  gc.fillStyle = '#252a30';
  gc.fillRect(0, 0, gSize, gSize);
  gb.fillStyle = '#808080';
  gb.fillRect(0, 0, gSize, gSize);

  for (let i = 0; i < 900; i++) {
    const y = gRand() * gSize;
    const bright = gRand() > 0.45;
    gc.fillStyle = bright ? 'rgba(140,152,166,0.065)' : 'rgba(8,10,12,0.12)';
    gc.fillRect(0, y, gSize, 1);
    gb.fillStyle = bright ? 'rgba(165,165,165,0.22)' : 'rgba(95,95,95,0.22)';
    gb.fillRect(0, y, gSize, 1);
  }
  for (let i = 0; i < 90; i++) {
    const sx = gRand() * gSize;
    const sy = gRand() * gSize;
    gc.fillStyle = 'rgba(185,196,208,0.14)';
    gc.fillRect(sx, sy, 3 + gRand() * 14, 1);
  }
  const gunMetalMap = finalizeColorTex(gCol, 1, 1, maxAniso);
  const gunMetalBump = finalizeDataTex(gBmp, 1, 1, maxAniso);

  // Fine stippled tactical polymer bump map
  const pBmp = document.createElement('canvas');
  pBmp.width = pBmp.height = 128;
  const pb = pBmp.getContext('2d')!;
  const pRand = seeded(6607);
  pb.fillStyle = '#808080';
  pb.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4200; i++) {
    pb.fillStyle = pRand() > 0.5 ? '#b4b4b4' : '#505050';
    pb.fillRect(pRand() * 128, pRand() * 128, 1.5, 1.5);
  }
  const polymerBump = finalizeDataTex(pBmp, 2, 2, maxAniso);

  // Combat boot leather & rubber grain bump map
  const lBmp = document.createElement('canvas');
  lBmp.width = lBmp.height = 128;
  const lb = lBmp.getContext('2d')!;
  const lRand = seeded(7711);
  lb.fillStyle = '#808080';
  lb.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2400; i++) {
    lb.fillStyle = lRand() > 0.5 ? 'rgba(220,220,220,0.22)' : 'rgba(40,40,40,0.28)';
    lb.fillRect(lRand() * 128, lRand() * 128, 2 + lRand() * 2, 1.5);
  }
  const leatherBump = finalizeDataTex(lBmp, 2, 2, maxAniso);

  return {
    bduMaps: [bduAlpha, bduBravo, bduCharlie, bduDelta, bduEcho, bduFoxtrot],
    bduBump,
    corduraMap,
    corduraBump,
    gunMetalMap,
    gunMetalBump,
    polymerBump,
    leatherBump,
    dispose: () => {
      bduAlpha.dispose();
      bduBravo.dispose();
      bduCharlie.dispose();
      bduDelta.dispose();
      bduEcho.dispose();
      bduFoxtrot.dispose();
      bduBump.dispose();
      corduraMap.dispose();
      corduraBump.dispose();
      gunMetalMap.dispose();
      gunMetalBump.dispose();
      polymerBump.dispose();
      leatherBump.dispose();
    },
  };
}

export function createStoneWallPBR(maxAniso: number, seed = 808): PBRMapSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = bmp.width = size;
  col.height = bmp.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rand = seeded(seed);

  cCtx.fillStyle = '#6f6351';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);

  const rowH = 32;
  for (let r = 0; r < size / rowH; r++) {
    const offset = r % 2 === 0 ? 0 : 32;
    for (let x = -64; x < size + 64; x += 64) {
      const bx = x + offset;
      const by = r * rowH;
      const shade = Math.floor((rand() - 0.5) * 26);
      cCtx.fillStyle = `rgb(${120 + shade},${106 + shade},${84 + shade})`;
      cCtx.fillRect(bx + 2, by + 2, 60, rowH - 4);

      bCtx.fillStyle = `rgb(${165 + shade},${165 + shade},${165 + shade})`;
      bCtx.fillRect(bx + 2, by + 2, 60, rowH - 4);

      // Mortar cracks & moss patches
      if (rand() > 0.72) {
        cCtx.fillStyle = 'rgba(64, 82, 48, 0.36)';
        cCtx.fillRect(bx + 6 + rand() * 20, by + 4, 18, 10);
      }
    }
  }

  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(235,220,195,0.06)' : 'rgba(25,20,14,0.16)';
    cCtx.fillRect(x, y, 2, 2);
  }

  const map = finalizeColorTex(col, 1, 1, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 1, 1, maxAniso);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

export function createCyberMetalPBR(maxAniso: number, seed = 909): PBRMapSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = bmp.width = size;
  col.height = bmp.height = size;
  const cCtx = col.getContext('2d')!;
  const bCtx = bmp.getContext('2d')!;
  const rand = seeded(seed);

  cCtx.fillStyle = '#1b2432';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#757575';
  bCtx.fillRect(0, 0, size, size);

  // Anodized geometric armor panels + subtle cyan energy conduit trim
  for (let py = 0; py < size; py += 64) {
    for (let px = 0; px < size; px += 64) {
      const tint = Math.floor((rand() - 0.5) * 12);
      cCtx.fillStyle = `rgb(${28 + tint},${38 + tint},${52 + tint})`;
      cCtx.fillRect(px + 3, py + 3, 58, 58);
      cCtx.strokeStyle = 'rgba(10, 14, 22, 0.85)';
      cCtx.lineWidth = 2;
      cCtx.strokeRect(px + 3, py + 3, 58, 58);

      bCtx.fillStyle = '#a8a8a8';
      bCtx.fillRect(px + 4, py + 4, 56, 56);
    }
  }

  cCtx.fillStyle = 'rgba(34, 211, 238, 0.45)';
  cCtx.fillRect(0, 126, size, 3);
  cCtx.fillRect(126, 0, 3, size);
  bCtx.fillStyle = '#d8d8d8';
  bCtx.fillRect(0, 126, size, 3);
  bCtx.fillRect(126, 0, 3, size);

  const map = finalizeColorTex(col, 1, 1, maxAniso);
  const bumpMap = finalizeDataTex(bmp, 1, 1, maxAniso);
  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}


