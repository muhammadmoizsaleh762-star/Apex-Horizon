import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeRpDelta,
  deriveRpFromCareerStats,
  getBotSpeedFactorForTier,
  getTierFromRp,
  isTierCompatible,
  RANK_TIERS,
} from '../shared/ranking.ts';
import { stepHandbrakeAndDrift, stepLongitudinalSpeed } from './physicsMath.ts';

describe('ranking tiers & matchmaking math', () => {
  it('maps RP boundaries to the right tier', () => {
    assert.equal(getTierFromRp(0).tier.id, 'bronze');
    assert.equal(getTierFromRp(299).tier.id, 'bronze');
    assert.equal(getTierFromRp(300).tier.id, 'silver');
    assert.equal(getTierFromRp(700).tier.id, 'gold');
    assert.equal(getTierFromRp(1200).tier.id, 'platinum');
    assert.equal(getTierFromRp(1800).tier.id, 'diamond');
    assert.equal(getTierFromRp(2500).tier.id, 'apex');
    assert.equal(getTierFromRp(4000).progress, 1);
  });

  it('derives positive monotonic RP from career stats', () => {
    const rookie = deriveRpFromCareerStats({ wins: 0, racesPlayed: 0, totalDriftScore: 0 });
    const grinder = deriveRpFromCareerStats({ wins: 3, racesPlayed: 10, totalDriftScore: 5000 });
    assert.equal(rookie, 0);
    assert.ok(grinder > 300);
  });

  it('protects Bronze players from negative RP and caps drift bonus', () => {
    const bronzeLast = computeRpDelta({ placement: 6, totalPlayers: 6, driftScore: 0, currentRp: 50 });
    assert.equal(bronzeLast, 0);

    const goldWin = computeRpDelta({ placement: 1, totalPlayers: 6, driftScore: 0, currentRp: 800 });
    const goldLast = computeRpDelta({ placement: 6, totalPlayers: 6, driftScore: 0, currentRp: 800 });
    assert.ok(goldWin > 0);
    assert.ok(goldLast < 0);
    assert.ok(goldWin > Math.abs(goldLast));

    const cappedDrift = computeRpDelta({ placement: 1, totalPlayers: 6, driftScore: 99999, currentRp: 800 });
    assert.equal(cappedDrift - goldWin, 14);

    const apexWin = computeRpDelta({ placement: 1, totalPlayers: 6, driftScore: 0, currentRp: 2700 });
    assert.ok(apexWin < goldWin);
  });

  it('matches players within ±1 tier gap', () => {
    assert.equal(isTierCompatible(100, 400, 1), true); // Bronze vs Silver
    assert.equal(isTierCompatible(100, 900, 1), false); // Bronze vs Gold
  });

  it('scales AI bot speeds fairly so Bronze bots are genuinely beatable', () => {
    const bronze = RANK_TIERS[0];
    const apex = RANK_TIERS[RANK_TIERS.length - 1];
    for (let i = 0; i < 4; i++) {
      const bSpeed = getBotSpeedFactorForTier(bronze, i);
      const aSpeed = getBotSpeedFactorForTier(apex, i);
      assert.ok(bSpeed < 0.76, `expected Bronze bot speed < 0.76, got ${bSpeed}`);
      assert.ok(bSpeed < aSpeed, `expected Bronze bot ${bSpeed} < Apex bot ${aSpeed}`);
    }
  });
});

describe('rally handbrake & powerslide physics', () => {
  it('slows decisively on straight-line emergency handbrake lockup', () => {
    let vForward = 32;
    let vRight = 0;
    let yaw = 0;
    for (let i = 0; i < 20; i++) {
      const out = stepHandbrakeAndDrift({
        vForward,
        vRight,
        yaw,
        steerAngle: 0,
        driftBlend: 1,
        throttle: false,
        handbrake: true,
        statsAccel: 18,
        statsBrakes: 26,
        statsSteering: 2.2,
        baseGrip: 6.5,
        accelFactor: 1,
        nitrousActive: false,
        dt: 1 / 60,
      });
      vForward = out.vForward;
      vRight = out.vRight;
      yaw = out.yaw;
    }
    assert.ok(vForward < 25, `expected firm deceleration from 32, got ${vForward}`);
    assert.equal(Math.abs(vRight), 0);
  });

  it('kicks the rear outward and carries momentum when drifting with throttle + left steer', () => {
    let vForward = 28;
    let vRight = 0;
    let yaw = 0;
    for (let i = 0; i < 18; i++) {
      const out = stepHandbrakeAndDrift({
        vForward,
        vRight,
        yaw,
        steerAngle: 0.75, // left turn (+yaw)
        driftBlend: 1,
        throttle: true,
        handbrake: true,
        statsAccel: 22,
        statsBrakes: 26,
        statsSteering: 2.3,
        baseGrip: 6.5,
        accelFactor: 1,
        nitrousActive: false,
        dt: 1 / 60,
      });
      vForward = out.vForward;
      vRight = out.vRight;
      yaw = out.yaw;
    }
    assert.ok(vForward > 23, `expected slide momentum > 23 m/s, got ${vForward}`);
    assert.ok(vRight > 1.5, `expected outward right tail kick (+vRight) on left turn, got ${vRight}`);
    assert.ok(yaw > 0.25, `expected crisp rotation into left turn, got ${yaw}`);
  });

  it('detects true opposite-lock counter-steering and does not kill normal left-turn drifts', () => {
    // Normal left drift: left steer (+0.6) while tail slides right (+6.5) -> NOT counter-steering
    const intoTurn = stepHandbrakeAndDrift({
      vForward: 26,
      vRight: 6.5,
      yaw: 0.4,
      steerAngle: 0.6,
      driftBlend: 1,
      throttle: true,
      handbrake: true,
      statsAccel: 22,
      statsBrakes: 26,
      statsSteering: 2.3,
      baseGrip: 6.5,
      accelFactor: 1,
      nitrousActive: false,
      dt: 1 / 60,
    });
    assert.equal(intoTurn.isCounterSteering, false);

    // True counter-steer: steering RIGHT (-0.6) while tail slides RIGHT (+6.5)
    const counter = stepHandbrakeAndDrift({
      vForward: 26,
      vRight: 6.5,
      yaw: 0.4,
      steerAngle: -0.6,
      driftBlend: 1,
      throttle: true,
      handbrake: true,
      statsAccel: 22,
      statsBrakes: 26,
      statsSteering: 2.3,
      baseGrip: 6.5,
      accelFactor: 1,
      nitrousActive: false,
      dt: 1 / 60,
    });
    assert.equal(counter.isCounterSteering, true);
    assert.ok(Math.abs(counter.vRight) < 6.5, 'expected lateral slip to unwind when counter-steering');
  });
});

describe('S-key / brake reverse behavior', () => {
  it('brakes to zero and reverses smoothly in both auto and manual modes even when auto-gas is on', () => {
    for (const mode of ['auto', 'manual'] as const) {
      let v = 10;
      for (let i = 0; i < 60; i++) {
        v = stepLongitudinalSpeed({
          vForward: v,
          throttle: true, // simulates auto-gas staying active on mobile
          braking: true, // user holds S / BRK
          handbrake: false,
          transmission: mode,
          activeGear: 2,
          statsAccel: 22,
          statsBrakes: 26,
          accelFactor: 1,
          effMaxSpeed: 65,
          maxSpeedMs: 65,
          nitrousActive: false,
          hasDriftBoost: false,
          dt: 1 / 60,
        });
      }
      assert.ok(v < -8, `expected ${mode} mode to reverse cleanly below -8 m/s, got ${v}`);
    }
  });

  it('reverses briskly from standstill when holding S', () => {
    let v = 0;
    for (let i = 0; i < 30; i++) {
      v = stepLongitudinalSpeed({
        vForward: v,
        throttle: false,
        braking: true,
        handbrake: false,
        transmission: 'auto',
        activeGear: 1,
        statsAccel: 22,
        statsBrakes: 26,
        accelFactor: 1,
        effMaxSpeed: 65,
        maxSpeedMs: 65,
        nitrousActive: false,
        hasDriftBoost: false,
        dt: 1 / 60,
      });
    }
    assert.ok(v < -9, `expected brisk standstill reverse < -9 m/s, got ${v}`);
  });
});
