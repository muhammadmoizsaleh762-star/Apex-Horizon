import * as THREE from 'three';
import type { MapId } from '../shared/gameData';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltAoMap: THREE.CanvasTexture;
  asphaltBumpMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  stoneShoulderMap: THREE.CanvasTexture;
  stoneNormalMap: THREE.CanvasTexture;
  stoneAoMap: THREE.CanvasTexture;
  finishMap: THREE.CanvasTexture;
  buildingMap: THREE.CanvasTexture;
  buildingEmissiveMap: THREE.CanvasTexture;
  villaWallMap: THREE.CanvasTexture;
  villaEmissiveMap: THREE.CanvasTexture;
  carFlakeNormalMap: THREE.CanvasTexture;
  carbonNormalMap: THREE.CanvasTexture;
  carbonRoughnessMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  smokeMap: THREE.CanvasTexture;
  glowMap: THREE.CanvasTexture;
  skidMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface GroundTextureBundle {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Tileable periodic 2D hash & multi-octave procedural fBm value noise
function tileHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function tileValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = tileHash(ix, iy, freq, seed);
  const b = tileHash(ix + 1, iy, freq, seed);
  const c = tileHash(ix, iy + 1, freq, seed);
  const d = tileHash(ix + 1, iy + 1, freq, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function tileFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += tileValueNoise(u, v, freq, seed + o * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// Converts a scalar heightfield [0..1] into a tangent-space normal map canvas via Sobel derivatives
function buildNormalCanvasFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x: number, y: number) =>
    height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      d[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Converts a scalar heightfield [0..1] into a soft crevice ambient occlusion canvas
function buildAoCanvasFromHeight(height: Float32Array, size: number, contrast = 1.0): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x: number, y: number) =>
    height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = at(x, y);
      const avg = (at(x - 2, y) + at(x + 2, y) + at(x, y - 2) + at(x, y + 2) + at(x - 1, y - 1) + at(x + 1, y + 1)) / 6;
      const occ = Math.max(0.42, Math.min(1, 0.92 + (c - avg) * contrast * 1.45));
      const v = Math.round(occ * 255);
      const i = (y * size + x) * 4;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildGrayCanvas(data: Float32Array, size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < data.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(data[i] * 255)));
    const o = i * 4;
    d[o] = v;
    d[o + 1] = v;
    d[o + 2] = v;
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. High-detail Procedural fBm Asphalt Albedo, Normal, Roughness, AO & Bump Maps
  const asphaltSize = 512;
  const asphaltHeight = new Float32Array(asphaltSize * asphaltSize);
  const asphaltRoughData = new Float32Array(asphaltSize * asphaltSize);
  const [aCanvas, aCtx] = makeCanvas(asphaltSize, asphaltSize);
  const aImg = aCtx.createImageData(asphaltSize, asphaltSize);
  const aData = aImg.data;

  for (let y = 0; y < asphaltSize; y++) {
    const v = y / asphaltSize;
    for (let x = 0; x < asphaltSize; x++) {
      const u = x / asphaltSize;
      const macro = tileFbm(u, v, 4, 4, 11);
      const grain = tileFbm(u, v, 32, 3, 47);
      const micro = tileHash(x, y, asphaltSize, 91);
      const crownShade = 0.88 + Math.sin(u * Math.PI) * 0.16;

      // Tire wear ruts centered at u=0.28 and u=0.72
      const rutL = Math.exp(-Math.pow((u - 0.285) / 0.085, 2));
      const rutR = Math.exp(-Math.pow((u - 0.715) / 0.085, 2));
      const ruts = Math.max(rutL, rutR);

      // Subtle centerline tar seam
      const seam = Math.exp(-Math.pow((u - 0.5) / 0.005, 2));

      // Edge gravel dirt bleed
      const edgeDust = Math.max(0, 1 - u / 0.07) + Math.max(0, (u - 0.93) / 0.07);

      // Procedural damp puddle mask (smooth fBm patches)
      const puddleNoise = tileFbm(u, v, 3, 3, 137);
      const puddle = Math.max(0, Math.min(1, (puddleNoise - 0.62) / 0.14)) * (1 - edgeDust * 0.85);

      const h = Math.max(
        0,
        Math.min(1, 0.52 + (macro - 0.5) * 0.16 + (grain - 0.5) * 0.42 + (micro - 0.5) * 0.18 - seam * 0.28 - ruts * 0.08 - puddle * 0.15),
      );
      const idx = y * asphaltSize + x;
      asphaltHeight[idx] = h;

      // Roughness: matte aggregate ~0.88, polished tire tracks ~0.46, damp puddles ~0.12
      const baseR = 0.72 + (grain - 0.5) * 0.22 + (macro - 0.5) * 0.14;
      asphaltRoughData[idx] = Math.max(0.09, Math.min(0.98, baseR - ruts * 0.26 - puddle * 0.58));

      // Albedo RGB (silver-charcoal weathered mountain tarmac)
      let lum = (32 + macro * 18 + grain * 22 + micro * 10) * crownShade;
      lum *= 1 - ruts * 0.26;
      lum *= 1 - seam * 0.45;
      lum *= 1 - puddle * 0.28;
      let r = lum;
      let g = lum + 1;
      let b = lum + 4;
      if (edgeDust > 0.01) {
        const dMix = Math.min(0.55, edgeDust * 0.5);
        r = r * (1 - dMix) + 92 * dMix;
        g = g * (1 - dMix) + 84 * dMix;
        b = b * (1 - dMix) + 72 * dMix;
      }

      const o = idx * 4;
      aData[o] = Math.max(0, Math.min(255, Math.round(r)));
      aData[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aData[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aData[o + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  // Crisp slightly weathered white outer lines & broken amber alpine divider
  aCtx.fillStyle = 'rgba(234, 238, 242, 0.88)';
  aCtx.fillRect(26, 0, 9, 512);
  aCtx.fillRect(477, 0, 9, 512);
  aCtx.fillStyle = 'rgba(240, 200, 110, 0.82)';
  aCtx.fillRect(252, 22, 8, 152);
  aCtx.fillRect(252, 278, 8, 152);

  const asphaltMap = finalizeTexture(aCanvas, true, aniso, 1, 1);
  const asphaltNormalMap = finalizeTexture(buildNormalCanvasFromHeight(asphaltHeight, asphaltSize, 2.2), false, aniso, 1, 1);
  const asphaltRoughness = finalizeTexture(buildGrayCanvas(asphaltRoughData, asphaltSize), false, aniso, 1, 1);
  const asphaltAoMap = finalizeTexture(buildAoCanvasFromHeight(asphaltHeight, asphaltSize, 1.35), false, aniso, 1, 1);
  const asphaltBumpMap = finalizeTexture(buildGrayCanvas(asphaltHeight, asphaltSize), false, aniso, 1, 1);

  // 2. Red / White Apex Curb
  const [cCanvas, cCtx] = makeCanvas(256, 128);
  cCtx.fillStyle = '#c82828';
  cCtx.fillRect(0, 0, 256, 64);
  cCtx.fillStyle = '#e5e7eb';
  cCtx.fillRect(0, 64, 256, 64);
  for (let i = 0; i < 1800; i++) {
    cCtx.fillStyle = `rgba(15,15,20,${Math.random() * 0.16})`;
    cCtx.fillRect(Math.random() * 256, Math.random() * 128, 3, 2);
  }
  const curbMap = finalizeTexture(cCanvas, true, aniso, 1, 1);

  // 3. Weathered Stone Mountain Pass Shoulder + Normal & AO maps
  const stoneSize = 256;
  const stoneHeight = new Float32Array(stoneSize * stoneSize);
  const [ssCanvas, ssCtx] = makeCanvas(stoneSize, stoneSize);
  const ssImg = ssCtx.createImageData(stoneSize, stoneSize);
  for (let y = 0; y < stoneSize; y++) {
    const v = y / stoneSize;
    for (let x = 0; x < stoneSize; x++) {
      const u = x / stoneSize;
      const blockRow = Math.floor(v * 4);
      const mortarY = Math.abs((v * 4) % 1 - 0.5) > 0.45 ? 1 : 0;
      const mortarX = Math.abs(((u * 2 + (blockRow % 2) * 0.5) % 1) - 0.5) > 0.47 ? 1 : 0;
      const mortar = Math.max(mortarY, mortarX);
      const rockN = tileFbm(u, v, 8, 4, 211);
      const h = Math.max(0, Math.min(1, 0.58 + (rockN - 0.5) * 0.52 - mortar * 0.48));
      const idx = y * stoneSize + x;
      stoneHeight[idx] = h;
      const shade = 84 + h * 76 - mortar * 38;
      const o = idx * 4;
      ssImg.data[o] = Math.max(0, Math.min(255, Math.round(shade + 5)));
      ssImg.data[o + 1] = Math.max(0, Math.min(255, Math.round(shade + 2)));
      ssImg.data[o + 2] = Math.max(0, Math.min(255, Math.round(shade - 4)));
      ssImg.data[o + 3] = 255;
    }
  }
  ssCtx.putImageData(ssImg, 0, 0);
  ssCtx.fillStyle = '#99342c';
  ssCtx.fillRect(0, 0, 14, 96);
  ssCtx.fillStyle = '#dcd7ce';
  ssCtx.fillRect(0, 128, 14, 96);
  const stoneShoulderMap = finalizeTexture(ssCanvas, true, aniso, 1, 1);
  const stoneNormalMap = finalizeTexture(buildNormalCanvasFromHeight(stoneHeight, stoneSize, 2.8), false, aniso, 1, 1);
  const stoneAoMap = finalizeTexture(buildAoCanvasFromHeight(stoneHeight, stoneSize, 1.55), false, aniso, 1, 1);

  // 4. Car Metallic Clearcoat Micro-Flake Normal Map (gives authentic luxury paint sparkle!)
  const flakeSize = 128;
  const flakeHeight = new Float32Array(flakeSize * flakeSize);
  for (let y = 0; y < flakeSize; y++) {
    for (let x = 0; x < flakeSize; x++) {
      flakeHeight[y * flakeSize + x] = tileFbm(x / flakeSize, y / flakeSize, 24, 2, 303);
    }
  }
  const carFlakeNormalMap = finalizeTexture(buildNormalCanvasFromHeight(flakeHeight, flakeSize, 0.32), false, aniso, 6, 6);

  // 5. Woven Carbon Fiber Normal & Roughness Maps
  const cbSize = 128;
  const cbHeight = new Float32Array(cbSize * cbSize);
  const cbRough = new Float32Array(cbSize * cbSize);
  for (let y = 0; y < cbSize; y++) {
    for (let x = 0; x < cbSize; x++) {
      const gx = x % 8;
      const gy = y % 8;
      const diag = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2) === 0;
      const weave = diag ? Math.sin((gx / 8) * Math.PI) : Math.sin((gy / 8) * Math.PI);
      cbHeight[y * cbSize + x] = 0.25 + weave * 0.72;
      cbRough[y * cbSize + x] = diag ? 0.24 + (1 - weave) * 0.16 : 0.42 + (1 - weave) * 0.16;
    }
  }
  const carbonNormalMap = finalizeTexture(buildNormalCanvasFromHeight(cbHeight, cbSize, 1.85), false, aniso, 8, 8);
  const carbonRoughnessMap = finalizeTexture(buildGrayCanvas(cbRough, cbSize), false, aniso, 8, 8);

  // 6. Checkered Start / Finish Line
  const [fCanvas, fCtx] = makeCanvas(512, 128);
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      fCtx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f1f5f9' : '#0f172a';
      fCtx.fillRect(x, y, sq, sq);
    }
  }
  const finishMap = finalizeTexture(fCanvas, true, aniso, 1, 1);
  finishMap.wrapS = THREE.ClampToEdgeWrapping;
  finishMap.wrapT = THREE.ClampToEdgeWrapping;

  // 7. Skyscraper Lit Windows (Base + Emissive)
  const [bCanvas, bCtx] = makeCanvas(256, 512);
  const [beCanvas, beCtx] = makeCanvas(256, 512);
  bCtx.fillStyle = '#182230';
  bCtx.fillRect(0, 0, 256, 512);
  beCtx.fillStyle = '#000000';
  beCtx.fillRect(0, 0, 256, 512);

  for (let row = 0; row < 28; row++) {
    for (let col = 0; col < 10; col++) {
      const wx = 12 + col * 23;
      const wy = 14 + row * 17;
      const lit = Math.random();
      if (lit > 0.34) {
        const tint = lit > 0.84 ? '#ffb86c' : lit > 0.6 ? '#e0f2fe' : '#67e8f9';
        bCtx.fillStyle = '#3b4f68';
        bCtx.fillRect(wx, wy, 14, 9);
        beCtx.fillStyle = tint;
        beCtx.globalAlpha = 0.55 + Math.random() * 0.45;
        beCtx.fillRect(wx, wy, 14, 9);
        beCtx.globalAlpha = 1;
      } else {
        bCtx.fillStyle = '#0e1620';
        bCtx.fillRect(wx, wy, 14, 9);
      }
    }
  }
  const buildingMap = finalizeTexture(bCanvas, true, aniso, 1, 1);
  const buildingEmissiveMap = finalizeTexture(beCanvas, true, aniso, 1, 1);

  // 8. Italian / Alpine Lakeside Villa Stucco Facade + Warm Evening Windows
  const [vCanvas, vCtx] = makeCanvas(256, 256);
  const [veCanvas, veCtx] = makeCanvas(256, 256);
  vCtx.fillStyle = '#dfd0b8';
  vCtx.fillRect(0, 0, 256, 256);
  veCtx.fillStyle = '#000000';
  veCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const shade = 200 + Math.floor(Math.random() * 35);
    vCtx.fillStyle = `rgba(${shade},${shade - 16},${shade - 36},0.22)`;
    vCtx.fillRect(Math.random() * 256, Math.random() * 256, 5, 4);
  }
  vCtx.fillStyle = '#706a62';
  vCtx.fillRect(0, 212, 256, 44);
  vCtx.fillStyle = '#c4b195';
  vCtx.fillRect(0, 114, 256, 8);
  for (const wy of [40, 138]) {
    for (const wx of [34, 108, 182]) {
      vCtx.fillStyle = '#2d4537';
      vCtx.fillRect(wx - 11, wy, 10, 48);
      vCtx.fillRect(wx + 37, wy, 10, 48);
      vCtx.fillStyle = '#3b2e26';
      vCtx.fillRect(wx, wy, 36, 48);
      const isLit = Math.random() > 0.28;
      if (isLit) {
        vCtx.fillStyle = '#ffcf86';
        vCtx.fillRect(wx + 4, wy + 4, 28, 40);
        veCtx.fillStyle = Math.random() > 0.4 ? '#ffb35c' : '#ffcf82';
        veCtx.fillRect(wx + 4, wy + 4, 28, 40);
      } else {
        vCtx.fillStyle = '#212b38';
        vCtx.fillRect(wx + 4, wy + 4, 28, 40);
      }
      vCtx.fillStyle = '#3b2e26';
      vCtx.fillRect(wx + 17, wy + 4, 2, 40);
      vCtx.fillRect(wx + 4, wy + 22, 28, 2);
      veCtx.fillStyle = '#000000';
      veCtx.fillRect(wx + 17, wy + 4, 2, 40);
      veCtx.fillRect(wx + 4, wy + 22, 28, 2);
    }
  }
  const villaWallMap = finalizeTexture(vCanvas, true, aniso, 1, 1);
  const villaEmissiveMap = finalizeTexture(veCanvas, true, aniso, 1, 1);

  // 9. Soft Radial Contact Shadow under cars
  const [sCanvas, sCtx] = makeCanvas(128, 128);
  const sg = sCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
  sg.addColorStop(0, 'rgba(0,0,0,0.92)');
  sg.addColorStop(0.52, 'rgba(0,0,0,0.56)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sg;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(sCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  // 10. Soft Radial Smoke / Volumetric Mist sprite
  const [pCanvas, pCtx] = makeCanvas(64, 64);
  const pg = pCtx.createRadialGradient(32, 32, 3, 32, 32, 31);
  pg.addColorStop(0, 'rgba(255,255,255,0.95)');
  pg.addColorStop(0.45, 'rgba(240,244,248,0.48)');
  pg.addColorStop(1, 'rgba(240,244,248,0)');
  pCtx.fillStyle = pg;
  pCtx.fillRect(0, 0, 64, 64);
  const smokeMap = new THREE.CanvasTexture(pCanvas);
  smokeMap.colorSpace = THREE.SRGBColorSpace;

  // 11. Crisp Exponential Light Halo Glow sprite
  const [gCanvas, gCtx] = makeCanvas(128, 128);
  const gg = gCtx.createRadialGradient(64, 64, 1, 64, 64, 62);
  gg.addColorStop(0, 'rgba(255,255,255,1.0)');
  gg.addColorStop(0.14, 'rgba(255,248,232,0.72)');
  gg.addColorStop(0.42, 'rgba(255,220,175,0.2)');
  gg.addColorStop(1, 'rgba(255,200,140,0)');
  gCtx.fillStyle = gg;
  gCtx.fillRect(0, 0, 128, 128);
  const glowMap = new THREE.CanvasTexture(gCanvas);
  glowMap.colorSpace = THREE.SRGBColorSpace;

  // 12. Dark Rubber Skidmark texture
  const [skCanvas, skCtx] = makeCanvas(64, 64);
  const skg = skCtx.createLinearGradient(0, 0, 64, 0);
  skg.addColorStop(0, 'rgba(10,10,12,0)');
  skg.addColorStop(0.2, 'rgba(10,10,12,0.78)');
  skg.addColorStop(0.5, 'rgba(8,8,10,0.88)');
  skg.addColorStop(0.8, 'rgba(10,10,12,0.78)');
  skg.addColorStop(1, 'rgba(10,10,12,0)');
  skCtx.fillStyle = skg;
  skCtx.fillRect(0, 0, 64, 64);
  const skidMap = new THREE.CanvasTexture(skCanvas);
  skidMap.colorSpace = THREE.SRGBColorSpace;

  return {
    asphaltMap,
    asphaltNormalMap,
    asphaltRoughness,
    asphaltAoMap,
    asphaltBumpMap,
    curbMap,
    stoneShoulderMap,
    stoneNormalMap,
    stoneAoMap,
    finishMap,
    buildingMap,
    buildingEmissiveMap,
    villaWallMap,
    villaEmissiveMap,
    carFlakeNormalMap,
    carbonNormalMap,
    carbonRoughnessMap,
    contactShadowMap,
    smokeMap,
    glowMap,
    skidMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltNormalMap.dispose();
      asphaltRoughness.dispose();
      asphaltAoMap.dispose();
      asphaltBumpMap.dispose();
      curbMap.dispose();
      stoneShoulderMap.dispose();
      stoneNormalMap.dispose();
      stoneAoMap.dispose();
      finishMap.dispose();
      buildingMap.dispose();
      buildingEmissiveMap.dispose();
      villaWallMap.dispose();
      villaEmissiveMap.dispose();
      carFlakeNormalMap.dispose();
      carbonNormalMap.dispose();
      carbonRoughnessMap.dispose();
      contactShadowMap.dispose();
      smokeMap.dispose();
      glowMap.dispose();
      skidMap.dispose();
    },
  };
}

export function createGroundTextures(mapId: MapId, maxAnisotropy: number): GroundTextureBundle {
  const size = 256;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  const palettes: Record<MapId, { a: [number, number, number]; b: [number, number, number]; c: [number, number, number]; seed: number }> = {
    jungle: { a: [72, 98, 60], b: [108, 132, 82], c: [58, 72, 48], seed: 17 },
    city: { a: [78, 86, 98], b: [102, 110, 124], c: [64, 70, 82], seed: 41 },
    desert: { a: [176, 130, 92], b: [212, 168, 122], c: [142, 98, 66], seed: 67 },
    alpine: { a: [118, 128, 118], b: [164, 174, 162], c: [92, 102, 100], seed: 89 },
  };
  const pal = palettes[mapId];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileFbm(u, v, 4, 4, pal.seed);
      const n2 = tileFbm(u, v, 16, 3, pal.seed + 31);
      const h = Math.max(0, Math.min(1, n1 * 0.62 + n2 * 0.38));
      const idx = y * size + x;
      height[idx] = h;
      rough[idx] = mapId === 'city' ? 0.56 + (1 - n1) * 0.32 : 0.78 + n2 * 0.2;

      const t = Math.max(0, Math.min(1, h * 1.15 - 0.08));
      let r: number;
      let g: number;
      let b: number;
      if (t < 0.5) {
        const k = t * 2;
        r = pal.c[0] + (pal.a[0] - pal.c[0]) * k;
        g = pal.c[1] + (pal.a[1] - pal.c[1]) * k;
        b = pal.c[2] + (pal.a[2] - pal.c[2]) * k;
      } else {
        const k = (t - 0.5) * 2;
        r = pal.a[0] + (pal.b[0] - pal.a[0]) * k;
        g = pal.a[1] + (pal.b[1] - pal.a[1]) * k;
        b = pal.a[2] + (pal.b[2] - pal.a[2]) * k;
      }
      const o = idx * 4;
      img.data[o] = Math.round(r);
      img.data[o + 1] = Math.round(g);
      img.data[o + 2] = Math.round(b);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  if (mapId === 'city') {
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }

  const map = finalizeTexture(canvas, true, aniso, 32, 32);
  const normalMap = finalizeTexture(buildNormalCanvasFromHeight(height, size, 2.4), false, aniso, 32, 32);
  const roughnessMap = finalizeTexture(buildGrayCanvas(rough, size), false, aniso, 32, 32);
  const aoMap = finalizeTexture(buildAoCanvasFromHeight(height, size, 1.3), false, aniso, 32, 32);

  return {
    map,
    normalMap,
    roughnessMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      aoMap.dispose();
    },
  };
}

export interface BiomeTextureBundle {
  rockMap: THREE.CanvasTexture;
  rockNormalMap: THREE.CanvasTexture;
  mossMap: THREE.CanvasTexture;
  mossNormalMap: THREE.CanvasTexture;
  snowMap: THREE.CanvasTexture;
  snowNormalMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Distinct procedural PBR texture suite for tri-biome terrain splatting:
 * stratified alpine granite rock, lush mossy turf, and wind-sculpted snow.
 */
export function createBiomeTextures(maxAnisotropy: number): BiomeTextureBundle {
  const size = 256;
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Stratified Granite Rock
  const rockH = new Float32Array(size * size);
  const [rCanvas, rCtx] = makeCanvas(size, size);
  const rImg = rCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const strataWarp = tileFbm(u, v, 4, 3, 411) * 0.14;
      const strata = Math.sin((v + strataWarp) * Math.PI * 12) * 0.5 + 0.5;
      const cracks = Math.pow(1 - Math.abs(tileFbm(u, v, 8, 4, 439) * 2 - 1), 3.0);
      const grit = tileFbm(u, v, 24, 3, 467);
      const lichen = Math.max(0, tileFbm(u, v, 6, 3, 491) - 0.68) * 2.5;
      const h = Math.max(0, Math.min(1, strata * 0.34 + grit * 0.5 + (1 - cracks) * 0.16));
      const idx = y * size + x;
      rockH[idx] = h;

      const creviceShade = 1 - cracks * 0.42;
      let r = (92 + strata * 34 + grit * 42) * creviceShade;
      let g = (94 + strata * 32 + grit * 40) * creviceShade;
      let b = (100 + strata * 28 + grit * 38) * creviceShade;
      // Subtle olive-gold alpine lichen flecks
      if (lichen > 0.01) {
        const lMix = Math.min(0.38, lichen * 0.32);
        r = r * (1 - lMix) + 112 * lMix;
        g = g * (1 - lMix) + 124 * lMix;
        b = b * (1 - lMix) + 84 * lMix;
      }
      const o = idx * 4;
      rImg.data[o] = Math.max(0, Math.min(255, Math.round(r)));
      rImg.data[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      rImg.data[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
      rImg.data[o + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  const rockMap = finalizeTexture(rCanvas, true, aniso, 1, 1);
  const rockNormalMap = finalizeTexture(buildNormalCanvasFromHeight(rockH, size, 3.6), false, aniso, 1, 1);

  // 2. Velvety Alpine Moss & Meadow Turf
  const mossH = new Float32Array(size * size);
  const [mCanvas, mCtx] = makeCanvas(size, size);
  const mImg = mCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const clump = tileFbm(u, v, 8, 4, 521);
      const blade = tileFbm(u, v, 32, 2, 547);
      const dry = Math.max(0, tileFbm(u, v, 4, 3, 571) - 0.56) * 2.2;
      const h = Math.max(0, Math.min(1, clump * 0.58 + blade * 0.42));
      const idx = y * size + x;
      mossH[idx] = h;

      let r = 46 + clump * 38 + blade * 24;
      let g = 84 + clump * 52 + blade * 28;
      let b = 38 + clump * 24 + blade * 16;
      // Warm sunlit dry moss / humus variation
      if (dry > 0.01) {
        const dMix = Math.min(0.45, dry * 0.42);
        r = r * (1 - dMix) + 114 * dMix;
        g = g * (1 - dMix) + 108 * dMix;
        b = b * (1 - dMix) + 54 * dMix;
      }
      const o = idx * 4;
      mImg.data[o] = Math.max(0, Math.min(255, Math.round(r)));
      mImg.data[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      mImg.data[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
      mImg.data[o + 3] = 255;
    }
  }
  mCtx.putImageData(mImg, 0, 0);
  const mossMap = finalizeTexture(mCanvas, true, aniso, 1, 1);
  const mossNormalMap = finalizeTexture(buildNormalCanvasFromHeight(mossH, size, 2.5), false, aniso, 1, 1);

  // 3. Crisp Wind-Sculpted Snow (cool shadowed troughs + crystalline highlights)
  const snowH = new Float32Array(size * size);
  const [snCanvas, snCtx] = makeCanvas(size, size);
  const snImg = snCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const drift = tileFbm(u, v, 4, 3, 601);
      const ripple = Math.sin((u * 3 + drift * 0.7) * Math.PI * 2) * 0.5 + 0.5;
      const glint = tileHash(x, y, size, 619) > 0.965 ? 0.16 : 0;
      const h = Math.max(0, Math.min(1, drift * 0.62 + ripple * 0.3 + glint));
      const idx = y * size + x;
      snowH[idx] = h;

      const lum = 205 + h * 46;
      const o = idx * 4;
      snImg.data[o] = Math.max(0, Math.min(255, Math.round(lum - 8)));
      snImg.data[o + 1] = Math.max(0, Math.min(255, Math.round(lum - 1)));
      snImg.data[o + 2] = Math.max(0, Math.min(255, Math.round(Math.min(255, lum + 10))));
      snImg.data[o + 3] = 255;
    }
  }
  snCtx.putImageData(snImg, 0, 0);
  const snowMap = finalizeTexture(snCanvas, true, aniso, 1, 1);
  const snowNormalMap = finalizeTexture(buildNormalCanvasFromHeight(snowH, size, 1.85), false, aniso, 1, 1);

  return {
    rockMap,
    rockNormalMap,
    mossMap,
    mossNormalMap,
    snowMap,
    snowNormalMap,
    dispose: () => {
      rockMap.dispose();
      rockNormalMap.dispose();
      mossMap.dispose();
      mossNormalMap.dispose();
      snowMap.dispose();
      snowNormalMap.dispose();
    },
  };
}

/**
 * Alpha-cutout procedural conifer branch texture: woody central twig with
 * radiating sub-shoots and hundreds of crisp individual pine needles.
 */
export function createPineBranchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  let s = 1337;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  const drawNeedlesAlong = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    count: number,
    lenBase: number,
    width: number,
    brightBoost: number,
  ) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const baseAngle = Math.atan2(dy, dx);
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      for (const side of [-1, 1]) {
        const spread = 0.48 + rnd() * 0.56;
        const a = baseAngle + side * spread;
        const len = lenBase * (1 - t * 0.42) * (0.72 + rnd() * 0.52);
        const ex = px + Math.cos(a) * len;
        const ey = py + Math.sin(a) * len;
        const g = Math.round(72 + t * 54 + brightBoost * 28 + rnd() * 24);
        const r = Math.round(22 + t * 24 + brightBoost * 16 + rnd() * 14);
        const b = Math.round(28 + t * 14 + rnd() * 12);
        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  };

  // Central woody stem running from base (y=496) toward tip (y=28)
  ctx.strokeStyle = '#4e3928';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(256, 496);
  ctx.lineTo(256, 42);
  ctx.stroke();

  // Secondary radiating branch shoots (lush overlapping feathered pine boughs)
  const shootPairs = 12;
  for (let i = 0; i < shootPairs; i++) {
    const t = i / (shootPairs - 1);
    const sy = 468 - t * 408;
    const span = (1 - t * 0.68) * 218 + 30;
    for (const side of [-1, 1]) {
      const ang = -Math.PI * 0.5 + side * (0.9 - t * 0.24 + (rnd() - 0.5) * 0.14);
      const ex = 256 + Math.cos(ang) * span;
      const ey = sy + Math.sin(ang) * span * 0.72;
      ctx.strokeStyle = '#5a4330';
      ctx.lineWidth = Math.max(3.5, 8 - t * 4.0);
      ctx.beginPath();
      ctx.moveTo(256, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      drawNeedlesAlong(256, sy, ex, ey, Math.round(30 - t * 10), 50 - t * 14, 7.2, t * 0.48);
    }
  }

  // Dense core needles along central shoot for rich layered silhouette
  drawNeedlesAlong(256, 478, 256, 26, 72, 54, 7.4, 0.72);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

/** Alpha-cutout tropical fern / palm frond for Jungle track canopies */
export function createTropicalFrondTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#3f5a29';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(256, 496);
  ctx.lineTo(256, 26);
  ctx.stroke();

  const leaflets = 22;
  for (let i = 0; i < leaflets; i++) {
    const t = i / (leaflets - 1);
    const y = 468 - t * 420;
    const len = Math.sin(Math.pow(t, 0.72) * Math.PI) * 210 + 18;
    const width = 11 * (1 - t * 0.4);
    for (const side of [-1, 1]) {
      const tipX = 256 + side * len;
      const tipY = y - len * 0.28;
      const g = Math.round(92 + t * 52 + (i % 2) * 14);
      const r = Math.round(34 + t * 28);
      const b = Math.round(28 + t * 10);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.moveTo(256, y - width * 0.5);
      ctx.quadraticCurveTo(256 + side * len * 0.5, y - width * 1.15 - len * 0.14, tipX, tipY);
      ctx.quadraticCurveTo(256 + side * len * 0.5, y + width * 0.75 - len * 0.08, 256, y + width * 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

/** Seamless tileable multi-octave wave normal map for animated water surfaces */
export function createWaterNormalMap(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileFbm(u, v, 4, 3, 701);
      const n2 = tileFbm(u + 0.37, v + 0.61, 8, 3, 733);
      const swell =
        Math.sin((u * 2 + v * 1) * Math.PI * 2) * 0.12 +
        Math.cos((u * 3 - v * 2) * Math.PI * 2) * 0.09 +
        Math.sin((v * 5 + u * 2) * Math.PI * 2) * 0.05;
      h[y * size + x] = Math.max(0, Math.min(1, n1 * 0.45 + n2 * 0.35 + swell + 0.12));
    }
  }
  return finalizeTexture(buildNormalCanvasFromHeight(h, size, 4.2), false, Math.min(8, Math.max(1, maxAnisotropy)), 1, 1);
}

