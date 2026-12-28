import type { MapId } from '../shared/gameData';
import { findClosestTrackPoint, type TrackDefinition } from '../shared/trackData';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Smooth fractional Brownian motion [0..1] */
export function fbm2D(x: number, z: number, octaves = 4, seed = 17): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq, seed + i * 31.7) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/**
 * Ridged multifractal displacement [0..1] creating sharp alpine peaks,
 * serrated arêtes, and eroded gullies rather than smooth sinusoidal hills.
 */
export function ridgedMultifractal2D(x: number, z: number, octaves = 5, seed = 43): number {
  let sum = 0;
  let weight = 1;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq, seed + i * 57.3);
    // Invert abs noise to form razor-sharp mountain ridges
    let ridge = 1 - Math.abs(n * 2 - 1);
    ridge = ridge * ridge;
    ridge *= weight;
    weight = clamp(ridge * 1.9, 0.15, 1.0);
    sum += ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return clamp(sum / (norm || 1), 0, 1);
}

/** Water surface elevation for maps with planar reflection lakes */
export function getWaterLevel(mapId: MapId): number {
  return mapId === 'alpine' ? -1.85 : -1.75;
}

/**
 * Returns [0..1] mask indicating how deep into the scenic lake basin (x, z) sits.
 * Alpine lake fills the open interior vista of the pass right beside the start straight.
 */
export function sampleLakeMask(mapId: MapId, x: number, z: number): number {
  if (mapId !== 'alpine') return 0;
  // Primary mirror lake centered inside the left-hand curve of the Alpine Coast pass
  const dx = (x - 42) / 96;
  const dz = (z + 82) / 62;
  const d1 = Math.hypot(dx, dz);
  const shoreNoise = (fbm2D(x * 0.018, z * 0.018, 3, 91) - 0.5) * 0.24;
  const basin = 1 - smoothstep(0.56, 1.02, d1 + shoreNoise);

  // Secondary vista bay stretching forward-east toward the distant peaks
  const dx2 = (x - 135) / 88;
  const dz2 = (z + 108) / 56;
  const d2 = Math.hypot(dx2, dz2);
  const bay = 1 - smoothstep(0.42, 0.96, d2 + shoreNoise * 0.8);

  return Math.max(basin, bay * 0.92);
}

export interface TerrainSample {
  height: number;
  lakeMask: number;
  distFromEdge: number;
  trackY: number;
}

/**
 * Single source of truth for world height displacement across terrain vertices,
 * cliff formations, trees, grass tufts, wildflowers, boulders, and lakeside villas.
 */
export function sampleTerrainPoint(
  mapId: MapId,
  track: TrackDefinition,
  vx: number,
  vz: number,
  hintIdx = -1,
): TerrainSample {
  const halfW = track.width * 0.5;
  const closest = findClosestTrackPoint(track, vx, vz, hintIdx);
  const distFromEdge = closest.absDistance - (halfW + 4.8);
  const trackY = closest.point.y;
  const lakeMask = sampleLakeMask(mapId, vx, vz);

  if (distFromEdge <= 0) {
    return {
      height: trackY - 0.92,
      lakeMask: 0,
      distFromEdge,
      trackY,
    };
  }

  // Domain-warped coordinates give natural tectonic ridges & winding gullies
  const warpX = (fbm2D(vx * 0.0045, vz * 0.0045, 3, 13) - 0.5) * 65;
  const warpZ = (fbm2D(vx * 0.0045 + 11.4, vz * 0.0045 - 7.1, 3, 29) - 0.5) * 65;
  const wx = vx + warpX;
  const wz = vz + warpZ;

  const ridgeMacro = ridgedMultifractal2D(wx * 0.0042, wz * 0.0042, 5, 43);
  const ridgeDetail = ridgedMultifractal2D(wx * 0.011, wz * 0.011, 3, 79);
  const macroLow = fbm2D(vx * 0.008, vz * 0.008, 3, 101);
  const micro = fbm2D(vx * 0.032, vz * 0.032, 2, 137) - 0.5;

  const blend = smoothstep(0, 22, distFromEdge);
  const centerDist = Math.hypot(vx - 10, vz + 105);
  const rimStart = mapId === 'alpine' ? 195 : 225;
  const rimDist = Math.max(0, centerDist - rimStart);
  const angle = Math.atan2(vz + 105, vx - 10);

  // Sculpted angular mountain chain surrounding the pass
  const chainEnvelope =
    0.58 +
    0.42 * Math.pow(Math.abs(Math.sin(angle * 3.0 + 0.55)), 1.35) +
    0.26 * Math.abs(Math.cos(angle * 6.0 - 0.9));

  let elev = 0;

  if (mapId === 'alpine') {
    // Keep the mirror lake bed cleanly submerged with gentle sloping pebble banks
    const waterBedY = -6.4 + ridgeDetail * 0.9;
    const meadow = (macroLow * 5.2 + ridgeDetail * 3.0 + micro * 1.4);

    // Towering dramatic displaced mountain peaks rising behind the lake & circuit
    const rawPeak = Math.pow(ridgeMacro, 1.55) * 118 * chainEnvelope;
    const peakMask = smoothstep(35, 210, rimDist);
    // Wide scenic vista saddle looking down the start straight (+X) so the sunset sky & jagged horizon gleam!
    const forwardVista = Math.exp(-Math.pow((angle - 0.16) / 0.56, 2));
    const sunGap = 1 - Math.exp(-Math.pow((angle + 0.92) / 0.42, 2)) * 0.48;
    const vistaCarve = 1 - forwardVista * 0.42;
    const mountainRange =
      rawPeak * peakMask * sunGap * vistaCarve + smoothstep(35, 260, rimDist) * 18 * ridgeDetail * vistaCarve;

    // Dramatic sunlit roadside granite cliff rising cleanly on the RIGHT flank (doesn't hide the forward sky)
    const rightCliffDist = Math.hypot((vx - 62) / 48, (vz - 56) / 28);
    const cliffBody = 1 - smoothstep(0.28, 1.0, rightCliffDist);
    const cliffShape = Math.pow(cliffBody, 0.72) * (28 + ridgeDetail * 22 + micro * 4);

    // Steep jagged shadow-casting crag buttress framing the northern curve far side
    const cragDist = Math.hypot((vx + 108) / 54, (vz + 108) / 46);
    const cragBody = 1 - smoothstep(0.26, 1.0, cragDist);
    const crag = Math.pow(cragBody, 0.75) * (34 + ridgeDetail * 22);

    // Stepped rock strata ledges on steeper flanks
    const combinedRaw = meadow + mountainRange + cliffShape + crag;
    const strata = Math.sin(combinedRaw * 0.28 + ridgeDetail * 2.2) * 0.95 * smoothstep(14, 48, combinedRaw);

    const landH = combinedRaw + strata;
    elev = landH * (1 - lakeMask) + waterBedY * lakeMask;

    // Keep track edges smooth right up to the guardrail before cliffs & lake banks fall/rise
    if (lakeMask > 0.02) {
      const bankTransition = smoothstep(0, 14, distFromEdge);
      const safeH = trackY - 0.35 + (elev - (trackY - 0.35)) * bankTransition;
      return { height: safeH, lakeMask, distFromEdge, trackY };
    }
    const baseY = trackY - 0.42;
    return { height: baseY + blend * (elev - Math.max(0, baseY * 0.35)), lakeMask, distFromEdge, trackY };
  }

  if (mapId === 'city') {
    elev = Math.min(24, macroLow * 3.2 + rimDist * 0.08 * (0.4 + ridgeMacro));
  } else if (mapId === 'desert') {
    const canyonWalls = Math.pow(ridgeMacro, 1.25) * 98 * smoothstep(0, 185, rimDist);
    // Terraced sandstone mesa shelves
    const raw = macroLow * 10 + ridgeDetail * 14 + canyonWalls;
    const stepped = Math.floor(raw / 9.5) * 9.5 + smoothstep(0, 1, (raw % 9.5) / 4.0) * 9.5;
    elev = raw * 0.55 + stepped * 0.45;
  } else {
    // Jungle: lush jagged karst spires & volcanic rim ridges
    const karst = Math.pow(ridgeMacro, 1.6) * 112 * smoothstep(0, 195, rimDist) * chainEnvelope;
    elev = macroLow * 11 + ridgeDetail * 10 + micro * 2.5 + karst;
  }

  return {
    height: trackY - 0.45 + blend * elev,
    lakeMask: 0,
    distFromEdge,
    trackY,
  };
}

export function sampleTerrainHeight(
  mapId: MapId,
  track: TrackDefinition,
  vx: number,
  vz: number,
  hintIdx = -1,
): number {
  return sampleTerrainPoint(mapId, track, vx, vz, hintIdx).height;
}

/** Central-difference surface normal for accurate slope & prop alignment */
export function sampleTerrainNormal(
  mapId: MapId,
  track: TrackDefinition,
  vx: number,
  vz: number,
  eps = 2.0,
): { nx: number; ny: number; nz: number } {
  const hL = sampleTerrainHeight(mapId, track, vx - eps, vz);
  const hR = sampleTerrainHeight(mapId, track, vx + eps, vz);
  const hD = sampleTerrainHeight(mapId, track, vx, vz - eps);
  const hU = sampleTerrainHeight(mapId, track, vx, vz + eps);
  const dx = hL - hR;
  const dy = 2 * eps;
  const dz = hD - hU;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { nx: dx / len, ny: dy / len, nz: dz / len };
}
