import type { MapId } from './gameData.ts';
import { buildTrackSpatialIndex, queryNearestSample, type TrackSpatialIndex } from './trackSpatialIndex.ts';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number;
  tz: number; // unit tangent z
  nx: number; // right-hand horizontal normal x
  nz: number; // right-hand horizontal normal z
  s: number; // cumulative arc length
  curvature: number; // signed curvature for banking/chevrons
}

export interface TrackDefinition {
  id: MapId;
  width: number;
  samples: TrackPoint[];
  totalLength: number;
  controlPoints: Vec3Like[];
  spatialIndex: TrackSpatialIndex;
}

const RAW_CONTROL_POINTS: Record<MapId, { width: number; points: Vec3Like[] }> = {
  jungle: {
    width: 19,
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 85, y: 0.5, z: 0 },
      { x: 155, y: 2.8, z: -28 },
      { x: 185, y: 4.5, z: -96 },
      { x: 148, y: 3.0, z: -158 },
      { x: 82, y: 1.2, z: -140 },
      { x: 42, y: 2.4, z: -195 },
      { x: -24, y: 4.2, z: -222 },
      { x: -102, y: 2.6, z: -198 },
      { x: -155, y: 0.8, z: -140 },
      { x: -162, y: 0.0, z: -64 },
      { x: -110, y: 0.0, z: -12 },
    ],
  },
  city: {
    width: 22,
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 120, y: 0, z: 0 },
      { x: 205, y: 0.2, z: -16 },
      { x: 222, y: 0.6, z: -85 },
      { x: 192, y: 1.4, z: -155 },
      { x: 112, y: 1.0, z: -168 },
      { x: 78, y: 0.4, z: -108 },
      { x: 12, y: 0.0, z: -108 },
      { x: -32, y: 0.6, z: -178 },
      { x: -118, y: 0.8, z: -182 },
      { x: -172, y: 0.2, z: -115 },
      { x: -142, y: 0.0, z: -28 },
      { x: -82, y: 0.0, z: -2 },
    ],
  },
  desert: {
    width: 22,
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 115, y: 0.4, z: 0 },
      { x: 208, y: 2.4, z: -34 },
      { x: 235, y: 4.8, z: -118 },
      { x: 175, y: 6.2, z: -195 },
      { x: 86, y: 3.4, z: -222 },
      { x: 8, y: 1.8, z: -178 },
      { x: -64, y: 4.0, z: -226 },
      { x: -148, y: 5.5, z: -206 },
      { x: -204, y: 3.0, z: -134 },
      { x: -186, y: 0.8, z: -50 },
      { x: -108, y: 0.0, z: -6 },
    ],
  },
  alpine: {
    width: 19,
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 96, y: 1.4, z: -2 },
      { x: 174, y: 5.6, z: -38 },
      { x: 195, y: 8.2, z: -112 },
      { x: 142, y: 6.4, z: -178 },
      { x: 74, y: 3.5, z: -156 },
      { x: 24, y: 5.2, z: -214 },
      { x: -58, y: 7.4, z: -234 },
      { x: -138, y: 4.2, z: -192 },
      { x: -176, y: 1.4, z: -120 },
      { x: -142, y: 0.4, z: -48 },
      { x: -82, y: 0.0, z: -4 },
    ],
  },
};

function catmullRom(p0: Vec3Like, p1: Vec3Like, p2: Vec3Like, p3: Vec3Like, t: number): Vec3Like {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return {
    x: f(p0.x, p1.x, p2.x, p3.x),
    y: f(p0.y, p1.y, p2.y, p3.y),
    z: f(p0.z, p1.z, p2.z, p3.z),
  };
}

const trackCache = new Map<MapId, TrackDefinition>();

export function getTrackDefinition(mapId: MapId): TrackDefinition {
  const cached = trackCache.get(mapId);
  if (cached) return cached;

  const raw = RAW_CONTROL_POINTS[mapId] ?? RAW_CONTROL_POINTS.jungle;
  const pts = raw.points;
  const n = pts.length;
  const subdivisions = 26;
  const rawSamples: Vec3Like[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < subdivisions; j++) {
      rawSamples.push(catmullRom(p0, p1, p2, p3, j / subdivisions));
    }
  }

  const m = rawSamples.length;
  const samples: TrackPoint[] = [];
  let s = 0;

  for (let i = 0; i < m; i++) {
    const prev = rawSamples[(i - 1 + m) % m];
    const curr = rawSamples[i];
    const next = rawSamples[(i + 1) % m];

    if (i > 0) {
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const dz = curr.z - prev.z;
      s += Math.hypot(dx, dy, dz);
    }

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    // Horizontal right-hand normal (crossing tangent with +Y up: T x Y = (-tz, 0, tx))
    const hLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / hLen;
    const nz = tx / hLen;

    // Approximate signed horizontal curvature
    const v1x = curr.x - prev.x;
    const v1z = curr.z - prev.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const cross = v1x * v2z - v1z * v2x;
    const l1 = Math.hypot(v1x, v1z) || 1;
    const l2 = Math.hypot(v2x, v2z) || 1;
    const curvature = cross / (l1 * l2 * l1);

    samples.push({ x: curr.x, y: curr.y, z: curr.z, tx, ty, tz, nx, nz, s, curvature });
  }

  const last = rawSamples[m - 1];
  const first = rawSamples[0];
  const totalLength = s + Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);

  const def: TrackDefinition = {
    id: mapId,
    width: raw.width,
    samples,
    totalLength,
    controlPoints: pts,
    spatialIndex: buildTrackSpatialIndex(samples, 24),
  };
  trackCache.set(mapId, def);
  return def;
}

export interface ClosestTrackInfo {
  index: number;
  point: TrackPoint;
  distance: number; // horizontal signed lateral offset (positive = right side)
  absDistance: number;
  fraction: number; // 0..1 around loop
}

export function findClosestTrackPoint(track: TrackDefinition, x: number, z: number, hintIndex?: number): ClosestTrackInfo {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    // Tight O(1) temporal coherence window around previous frame's sample
    const windowSize = 16;
    for (let offset = -windowSize; offset <= windowSize; offset++) {
      const idx = (hintIndex + offset + n) % n;
      const p = samples[idx];
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
    // If far from hint, use exact O(1) CSR spatial hash grid instead of O(N) scan
    if (bestDistSq > 900) {
      const exact = queryNearestSample(track.spatialIndex, x, z);
      bestIdx = exact.idx;
      bestDistSq = exact.distSq;
    }
  } else {
    const exact = queryNearestSample(track.spatialIndex, x, z);
    bestIdx = exact.idx;
    bestDistSq = exact.distSq;
  }

  const point = samples[bestIdx];
  const relX = x - point.x;
  const relZ = z - point.z;
  const signedLateral = relX * point.nx + relZ * point.nz;
  const absDistance = Math.sqrt(bestDistSq);

  return {
    index: bestIdx,
    point,
    distance: signedLateral,
    absDistance,
    fraction: point.s / track.totalLength,
  };
}

export function getSpawnTransform(track: TrackDefinition, slotIndex: number): { x: number; y: number; z: number; yaw: number } {
  const n = track.samples.length;
  const row = Math.floor(slotIndex / 2);
  const side = slotIndex % 2 === 0 ? -1 : 1;
  const idx = (n - 4 - row * 4 + n) % n;
  const p = track.samples[idx];
  const lateralOffset = side * Math.min(3.3, track.width * 0.19);
  const x = p.x + p.nx * lateralOffset;
  const z = p.z + p.nz * lateralOffset;
  const yaw = Math.atan2(p.tx, p.tz);
  return { x, y: p.y, z, yaw };
}

export function sampleTrackAtFraction(track: TrackDefinition, fraction: number): TrackPoint {
  const f = ((fraction % 1) + 1) % 1;
  const n = track.samples.length;
  const idx = Math.floor(f * n) % n;
  return track.samples[idx];
}
