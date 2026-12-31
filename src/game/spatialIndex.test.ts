import assert from 'node:assert/strict';
import test from 'node:test';
import type { MapId } from '../shared/gameData.ts';
import { getTrackDefinition } from '../shared/trackData.ts';
import { computeRacePosition, queryNearestSample } from '../shared/trackSpatialIndex.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('CSR spatial hash grid matches brute-force O(N) nearest-sample scan exactly across all maps', () => {
  const maps: MapId[] = ['jungle', 'city', 'desert', 'alpine'];
  const rand = mulberry32(20261229);

  for (const mapId of maps) {
    const track = getTrackDefinition(mapId);
    const samples = track.samples;
    const index = track.spatialIndex;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }

    for (let i = 0; i < 400; i++) {
      const x = minX - 180 + rand() * (maxX - minX + 360);
      const z = minZ - 180 + rand() * (maxZ - minZ + 360);

      let bruteIdx = 0;
      let bruteDistSq = Infinity;
      for (let j = 0; j < samples.length; j++) {
        const dx = x - samples[j].x;
        const dz = z - samples[j].z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bruteDistSq) {
          bruteDistSq = dSq;
          bruteIdx = j;
        }
      }

      const fast = queryNearestSample(index, x, z);
      assert.equal(
        fast.idx,
        bruteIdx,
        `Map ${mapId} query #${i} (${x.toFixed(2)}, ${z.toFixed(2)}): expected idx ${bruteIdx}, got ${fast.idx}`,
      );
      assert.ok(
        Math.abs(fast.distSq - bruteDistSq) < 1e-2,
        `Map ${mapId} query #${i}: expected distSq ${bruteDistSq}, got ${fast.distSq}`,
      );
    }
  }
});

test('computeRacePosition matches sorted rank across distinct values and ties', () => {
  assert.equal(computeRacePosition(2.5, [1.1, 2.0, 2.4]), 1);
  assert.equal(computeRacePosition(1.5, [1.1, 2.0, 2.4]), 3);
  assert.equal(computeRacePosition(0.5, [1.1, 2.0, 2.4]), 4);
  assert.equal(computeRacePosition(2.0, [2.0, 2.5, 1.0, 2.0]), 2);
  assert.equal(computeRacePosition(1.0, []), 1);
});

test('CSR spatial hash grid outperforms brute-force linear scan on 10,000 unhinted queries', () => {
  const track = getTrackDefinition('alpine');
  const samples = track.samples;
  const index = track.spatialIndex;
  const rand = mulberry32(98765);

  const qCount = 10_000;
  const qx = new Float32Array(qCount);
  const qz = new Float32Array(qCount);
  for (let i = 0; i < qCount; i++) {
    qx[i] = -320 + rand() * 640;
    qz[i] = -420 + rand() * 640;
  }

  let sinkBrute = 0;
  const t0 = performance.now();
  for (let i = 0; i < qCount; i++) {
    const x = qx[i];
    const z = qz[i];
    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let j = 0; j < samples.length; j++) {
      const dx = x - samples[j].x;
      const dz = z - samples[j].z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = j;
      }
    }
    sinkBrute += bestIdx;
  }
  const bruteMs = performance.now() - t0;

  let sinkFast = 0;
  const t1 = performance.now();
  for (let i = 0; i < qCount; i++) {
    sinkFast += queryNearestSample(index, qx[i], qz[i]).idx;
  }
  const fastMs = performance.now() - t1;

  assert.equal(sinkFast, sinkBrute, 'Fast grid and brute-force checksums must match identically');
  const speedup = bruteMs / Math.max(0.01, fastMs);
  console.log(
    `Spatial grid benchmark (10k queries, alpine ${samples.length} samples): brute=${bruteMs.toFixed(2)}ms vs grid=${fastMs.toFixed(2)}ms (${speedup.toFixed(2)}x faster)`,
  );
  assert.ok(fastMs < bruteMs, `Expected CSR grid (${fastMs.toFixed(2)}ms) to beat brute-force (${bruteMs.toFixed(2)}ms)`);
});
