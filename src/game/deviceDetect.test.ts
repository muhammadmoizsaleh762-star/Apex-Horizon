import assert from 'node:assert/strict';
import test from 'node:test';
import { isMobileOrTabletInput, resolveTouchThrottle } from './deviceDetect.ts';

test('deviceDetect hides touch controls on PCs, laptops, touchscreen laptops, and narrow desktop windows', () => {
  // Standard desktop PC
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: false,
      canHover: true,
      maxTouchPoints: 0,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0',
      platform: 'Win32',
    }),
    false,
  );

  // Touchscreen Windows laptop (maxTouchPoints > 0, mouse/trackpad primary)
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: false,
      canHover: true,
      maxTouchPoints: 10,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0',
      platform: 'Win32',
    }),
    false,
  );

  // MacBook / desktop Safari
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: false,
      canHover: true,
      maxTouchPoints: 0,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) Safari/605.1.15',
      platform: 'MacIntel',
    }),
    false,
  );

  // Linux desktop with virtual touch driver reported
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: false,
      canHover: true,
      maxTouchPoints: 2,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0',
      platform: 'Linux x86_64',
    }),
    false,
  );
});

test('deviceDetect enables touch controls on phones and tablets', () => {
  // iPhone
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: true,
      canHover: false,
      maxTouchPoints: 5,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)',
      platform: 'iPhone',
    }),
    true,
  );

  // Android phone
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: true,
      canHover: false,
      maxTouchPoints: 5,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile',
      platform: 'Linux armv8l',
    }),
    true,
  );

  // iPadOS reporting MacIntel desktop UA
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: true,
      canHover: false,
      maxTouchPoints: 5,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
      platform: 'MacIntel',
    }),
    true,
  );

  // Generic touch-primary tablet / Playwright touch emulation
  assert.equal(
    isMobileOrTabletInput({
      coarsePointer: true,
      canHover: false,
      maxTouchPoints: 5,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0',
      platform: 'Linux x86_64',
    }),
    true,
  );
});

test('resolveTouchThrottle never auto-accelerates on PC/laptop', () => {
  assert.equal(resolveTouchThrottle(false, true, false, false), false);
  assert.equal(resolveTouchThrottle(false, true, true, false), false);
  assert.equal(resolveTouchThrottle(false, false, true, false), false);

  // Mobile/tablet with auto-gas ON accelerates unless braking
  assert.equal(resolveTouchThrottle(true, true, false, false), true);
  assert.equal(resolveTouchThrottle(true, true, false, true), false);

  // Mobile/tablet with auto-gas OFF obeys manual gas button
  assert.equal(resolveTouchThrottle(true, false, false, false), false);
  assert.equal(resolveTouchThrottle(true, false, true, false), true);
});
