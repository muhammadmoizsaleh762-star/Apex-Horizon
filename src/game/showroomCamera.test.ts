import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyShowroomDrag,
  applyShowroomZoom,
  clampShowroomDist,
  clampShowroomPitch,
  SHOWROOM_LIMITS,
} from './showroomCamera.ts';

test('showroom camera orbit drag updates yaw smoothly and clamps pitch bounds', () => {
  const start = {
    yaw: SHOWROOM_LIMITS.defaultYaw,
    pitch: SHOWROOM_LIMITS.defaultPitch,
    dist: SHOWROOM_LIMITS.defaultDist,
  };

  const orbited = applyShowroomDrag(start, 120, -40);
  assert.ok(orbited.yaw < start.yaw, 'Dragging right orbits smoothly around the car');
  assert.ok(orbited.pitch < start.pitch, 'Dragging up lowers camera pitch toward hero angle');

  const tooLow = applyShowroomDrag(start, 0, -5000);
  assert.equal(tooLow.pitch, SHOWROOM_LIMITS.minPitch);

  const tooHigh = applyShowroomDrag(start, 0, 5000);
  assert.equal(tooHigh.pitch, SHOWROOM_LIMITS.maxPitch);
});

test('showroom camera zoom stays strictly within safe min/max distances', () => {
  const start = {
    yaw: SHOWROOM_LIMITS.defaultYaw,
    pitch: SHOWROOM_LIMITS.defaultPitch,
    dist: SHOWROOM_LIMITS.defaultDist,
  };

  assert.equal(applyShowroomZoom(start, -99999).dist, SHOWROOM_LIMITS.minDist);
  assert.equal(applyShowroomZoom(start, 99999).dist, SHOWROOM_LIMITS.maxDist);
  assert.equal(clampShowroomPitch(0), SHOWROOM_LIMITS.minPitch);
  assert.equal(clampShowroomDist(999), SHOWROOM_LIMITS.maxDist);
});
