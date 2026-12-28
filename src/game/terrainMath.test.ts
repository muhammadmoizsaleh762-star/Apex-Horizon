import assert from 'node:assert/strict';
import test from 'node:test';
import { getTrackDefinition } from '../shared/trackData';
import {
  getWaterLevel,
  ridgedMultifractal2D,
  sampleLakeMask,
  sampleTerrainHeight,
  sampleTerrainNormal,
  sampleTerrainPoint,
} from './terrainMath';

test('ridgedMultifractal2D produces deterministic bounded variation', () => {
  const a = ridgedMultifractal2D(0.5, 0.5, 5, 43);
  const b = ridgedMultifractal2D(0.5, 0.5, 5, 43);
  const c = ridgedMultifractal2D(1.7, -0.9, 5, 43);
  assert.equal(a, b);
  assert.ok(a >= 0 && a <= 1);
  assert.ok(c >= 0 && c <= 1);
  assert.notEqual(a, c);
});

test('alpine roadbed remains flat below track surface for clean driving', () => {
  const track = getTrackDefinition('alpine');
  for (let i = 0; i < track.samples.length; i += 20) {
    const p = track.samples[i];
    const sample = sampleTerrainPoint('alpine', track, p.x, p.z, i);
    assert.ok(sample.distFromEdge <= 0, `expected road point ${i} inside roadbed`);
    assert.ok(
      sample.height < p.y - 0.5,
      `terrain at track point ${i} (${sample.height}) must sit below road (${p.y})`,
    );
  }
});

test('alpine distant perimeter forms real displaced mountains (>55m peaks)', () => {
  const track = getTrackDefinition('alpine');
  let maxPeak = -Infinity;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
    for (const r of [320, 420, 480]) {
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r - 105;
      const h = sampleTerrainHeight('alpine', track, x, z);
      if (h > maxPeak) maxPeak = h;
    }
  }
  assert.ok(maxPeak > 55, `expected displaced alpine peaks > 55m, got ${maxPeak.toFixed(1)}m`);
});

test('alpine lake basin dips below water level inside scenic interior vista', () => {
  const track = getTrackDefinition('alpine');
  const waterY = getWaterLevel('alpine');
  const mask = sampleLakeMask('alpine', 42, -82);
  assert.ok(mask > 0.85, `expected strong lake mask at basin center, got ${mask}`);
  const bedY = sampleTerrainHeight('alpine', track, 42, -82);
  assert.ok(bedY < waterY - 1.0, `expected lake bed (${bedY.toFixed(2)}) below water (${waterY})`);
});

test('alpine cliff spur rises sharply on right flank of start straight', () => {
  const track = getTrackDefinition('alpine');
  const cliffY = sampleTerrainHeight('alpine', track, 66, 62);
  assert.ok(cliffY > 24, `expected steep roadside cliff > 24m, got ${cliffY.toFixed(1)}m`);
  const n = sampleTerrainNormal('alpine', track, 66, 42);
  assert.ok(n.ny > 0 && n.ny <= 1);
  assert.ok(Math.abs(Math.hypot(n.nx, n.ny, n.nz) - 1) < 1e-4);
});
