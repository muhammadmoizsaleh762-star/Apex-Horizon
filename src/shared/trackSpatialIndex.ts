/**
 * Flat Compressed-Sparse-Row (CSR) Uniform Spatial Hash Grid for O(1) nearest-track-sample lookup.
 *
 * Uses typed arrays (Int32Array / Float32Array) for cache locality and zero GC allocation
 * in hot physics, AI, and procedural terrain-generation loops.
 */
export interface SpatialPoint {
  x: number;
  z: number;
}

export interface TrackSpatialIndex {
  readonly cellSize: number;
  readonly minX: number;
  readonly minZ: number;
  readonly gridW: number;
  readonly gridH: number;
  readonly cellOffsets: Int32Array; // length = gridW * gridH + 1 (CSR prefix sums)
  readonly cellSamples: Int32Array; // flattened sample indices grouped by cell
  readonly sampleXs: Float32Array; // SoA layout for cache-friendly inner loop
  readonly sampleZs: Float32Array;
  readonly sampleCount: number;
}

export function buildTrackSpatialIndex(samples: readonly SpatialPoint[], cellSize = 24): TrackSpatialIndex {
  const n = samples.length;
  const sampleXs = new Float32Array(n);
  const sampleZs = new Float32Array(n);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const x = samples[i].x;
    const z = samples[i].z;
    sampleXs[i] = x;
    sampleZs[i] = z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  // Pad grid slightly so points just outside the loop still map directly inside
  minX -= cellSize;
  minZ -= cellSize;
  maxX += cellSize;
  maxZ += cellSize;

  const gridW = Math.max(1, Math.ceil((maxX - minX) / cellSize));
  const gridH = Math.max(1, Math.ceil((maxZ - minZ) / cellSize));
  const numCells = gridW * gridH;

  // Pass 1: count samples per cell (counting sort histogram)
  const counts = new Int32Array(numCells);
  for (let i = 0; i < n; i++) {
    const cx = Math.max(0, Math.min(gridW - 1, Math.floor((sampleXs[i] - minX) / cellSize)));
    const cz = Math.max(0, Math.min(gridH - 1, Math.floor((sampleZs[i] - minZ) / cellSize)));
    counts[cz * gridW + cx]++;
  }

  // Pass 2: exclusive prefix sum into CSR offsets
  const cellOffsets = new Int32Array(numCells + 1);
  for (let c = 0; c < numCells; c++) {
    cellOffsets[c + 1] = cellOffsets[c] + counts[c];
  }

  // Pass 3: scatter sample indices into contiguous bucket array
  const cursor = new Int32Array(cellOffsets.subarray(0, numCells));
  const cellSamples = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const cx = Math.max(0, Math.min(gridW - 1, Math.floor((sampleXs[i] - minX) / cellSize)));
    const cz = Math.max(0, Math.min(gridH - 1, Math.floor((sampleZs[i] - minZ) / cellSize)));
    const cellId = cz * gridW + cx;
    cellSamples[cursor[cellId]++] = i;
  }

  return {
    cellSize,
    minX,
    minZ,
    gridW,
    gridH,
    cellOffsets,
    cellSamples,
    sampleXs,
    sampleZs,
    sampleCount: n,
  };
}

/**
 * Queries the CSR spatial grid with an expanding Chebyshev ring.
 * Early-terminates as soon as the ring's guaranteed minimum distance exceeds bestDistSq,
 * guaranteeing exact equivalence with a brute-force linear scan in O(1) average time.
 */
export function queryNearestSample(index: TrackSpatialIndex, x: number, z: number): { idx: number; distSq: number } {
  const { cellSize, minX, minZ, gridW, gridH, cellOffsets, cellSamples, sampleXs, sampleZs } = index;
  const fx = (x - minX) / cellSize;
  const fz = (z - minZ) / cellSize;
  const cx = Math.max(0, Math.min(gridW - 1, Math.floor(fx)));
  const cz = Math.max(0, Math.min(gridH - 1, Math.floor(fz)));

  let bestIdx = 0;
  let bestDistSq = Infinity;
  const maxRing = Math.max(gridW, gridH);

  for (let r = 0; r <= maxRing; r++) {
    const x0 = Math.max(0, cx - r);
    const x1 = Math.min(gridW - 1, cx + r);
    const z0 = Math.max(0, cz - r);
    const z1 = Math.min(gridH - 1, cz + r);

    for (let gz = z0; gz <= z1; gz++) {
      const rowOffset = gz * gridW;
      const isBorderZ = gz === z0 || gz === z1;
      for (let gx = x0; gx <= x1; gx++) {
        if (r > 0 && !isBorderZ && gx > x0 && gx < x1) {
          gx = x1 - 1;
          continue;
        }
        const cellId = rowOffset + gx;
        const start = cellOffsets[cellId];
        const end = cellOffsets[cellId + 1];
        for (let k = start; k < end; k++) {
          const si = cellSamples[k];
          const dx = x - sampleXs[si];
          const dz = z - sampleZs[si];
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = si;
          }
        }
      }
    }

    // Exact pruning bound: minimum possible distance from (x,z) to any cell strictly outside ring r
    if (bestDistSq < Infinity) {
      const distLeft = x - (minX + Math.max(0, cx - r) * cellSize);
      const distRight = minX + Math.min(gridW, cx + r + 1) * cellSize - x;
      const distTop = z - (minZ + Math.max(0, cz - r) * cellSize);
      const distBottom = minZ + Math.min(gridH, cz + r + 1) * cellSize - z;
      const minOutsideDist = Math.min(
        cx - r > 0 ? Math.max(0, distLeft) : Infinity,
        cx + r + 1 < gridW ? Math.max(0, distRight) : Infinity,
        cz - r > 0 ? Math.max(0, distTop) : Infinity,
        cz + r + 1 < gridH ? Math.max(0, distBottom) : Infinity,
      );
      if (minOutsideDist * minOutsideDist > bestDistSq) {
        break;
      }
    }
  }

  return { idx: bestIdx, distSq: bestDistSq };
}

/**
 * O(K) zero-allocation race rank counter: counts how many opponents have strictly higher progress.
 */
export function computeRacePosition(selfProgress: number, opponentProgresses: Iterable<number>): number {
  let rank = 1;
  for (const p of opponentProgresses) {
    if (p > selfProgress) rank++;
  }
  return rank;
}
