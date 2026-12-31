export interface HandbrakeStepInput {
  vForward: number;
  vRight: number;
  yaw: number;
  steerAngle: number;
  driftBlend: number;
  throttle: boolean;
  handbrake: boolean;
  statsAccel: number;
  statsBrakes: number;
  statsSteering: number;
  baseGrip: number;
  accelFactor: number;
  nitrousActive: boolean;
  dt: number;
}

export interface HandbrakeStepOutput {
  vForward: number;
  vRight: number;
  yaw: number;
  isCounterSteering: boolean;
}

/**
 * Pure rally-style handbrake & powerslide step.
 *
 * Coordinate frame convention (matching RacingEngine):
 * - Forward F = (sin(yaw), 0, cos(yaw))
 * - Right   R = (-cos(yaw), 0, sin(yaw))   [at yaw=0, F=+Z, Left=+X, Right=-X]
 * - steerAngle > 0 turns LEFT (+yaw), so car's rear naturally swings RIGHT (+vRight).
 * - Counter-steering a LEFT drift (+vRight) means steering RIGHT (steerAngle < 0),
 *   so true counter-steer is steerAngle * vRight < 0.
 */
export function stepHandbrakeAndDrift(input: HandbrakeStepInput): HandbrakeStepOutput {
  let { vForward, vRight, yaw } = input;
  const {
    steerAngle,
    driftBlend,
    throttle,
    handbrake,
    statsAccel,
    statsBrakes,
    statsSteering,
    baseGrip,
    accelFactor,
    dt,
  } = input;

  const absSteer = Math.abs(steerAngle);
  const isSteering = absSteer > 0.1;
  // Counter-steering: steering opposite to the rear slip direction (steerAngle * vRight < 0)
  const isCounterSteering =
    Math.abs(vRight) > 1.5 && isSteering && steerAngle * vRight < 0;
  // Power-sliding: holding noticeable lateral slip even after releasing Space
  const isPowerSliding = Math.abs(vRight) > 2.2 && Math.abs(vForward) > 6.5;

  // Longitudinal response during handbrake
  if (handbrake) {
    if (isSteering && Math.abs(vForward) > 5.0) {
      // Controlled rally slide: throttle keeps speed briskly flowing around hairpins
      const slideDecel = throttle ? statsBrakes * 0.14 : statsBrakes * 0.46;
      const slideDrive = throttle ? statsAccel * accelFactor * 0.34 : 0;
      if (vForward > 0) {
        vForward = Math.max(5.5, vForward + (slideDrive - slideDecel) * dt);
      } else {
        vForward = Math.min(-4.0, vForward + slideDecel * dt);
      }
    } else if (isPowerSliding) {
      // Brief neutral-wheel handbrake transition keeps slide alive without stalling
      const dragDecel = throttle ? statsBrakes * 0.18 : statsBrakes * 0.5;
      vForward = vForward > 0 ? Math.max(4.5, vForward - dragDecel * dt) : Math.min(-4.5, vForward + dragDecel * dt);
    } else {
      // Straight-line emergency handbrake lockup stops firmly
      const lockDecel = statsBrakes * 1.15;
      if (vForward > 0.25) {
        vForward = Math.max(0, vForward - lockDecel * dt);
      } else if (vForward < -0.25) {
        vForward = Math.min(0, vForward + lockDecel * dt);
      } else {
        vForward = 0;
        vRight *= 0.5;
      }
    }
  }

  // Smooth yaw response: sharp turn-in when initiating drift, balanced angle when counter-steering
  const speedFactor = Math.max(0, Math.min(1, Math.abs(vForward) / 6.5));
  const reverseSign = vForward >= -0.2 ? 1 : -1;
  const activeSlideBlend = Math.max(driftBlend, isPowerSliding ? Math.min(0.65, Math.abs(vRight) / 14) : 0);
  const driftTurnBoost = 1 + activeSlideBlend * (isCounterSteering ? 0.18 : 0.72);
  const highSpeedClamp = 1 - Math.max(0, Math.min(0.2, Math.abs(vForward) / 118));
  const turnRate = statsSteering * driftTurnBoost * speedFactor * highSpeedClamp;
  yaw += steerAngle * turnRate * reverseSign * dt;

  // Tail-out swing (+Math.sign(steerAngle) matches natural outward rear slip!)
  if (driftBlend > 0.06 && isSteering && vForward > 5.5) {
    if (isCounterSteering) {
      // Counter-steering smoothly pulls excess lateral slip back in line
      vRight *= Math.exp(-3.6 * dt);
    } else {
      const kickStrength = (handbrake ? 0.88 : 0.52) * (throttle ? 1.0 : 0.82);
      vRight += Math.sign(steerAngle) * vForward * kickStrength * driftBlend * dt;
    }
  } else if (isPowerSliding && isSteering && isCounterSteering) {
    // Releasing Space and counter-steering snaps smoothly into a clean straight exit
    vRight *= Math.exp(-4.2 * dt);
  }

  // Lateral grip: loose & playful during drift, progressive bite on counter-steer/exit
  const slideGripMult = isCounterSteering ? 0.42 : handbrake ? 0.16 : 0.24;
  const lateralGrip = baseGrip * (1 - activeSlideBlend) + baseGrip * slideGripMult * activeSlideBlend;
  vRight *= Math.exp(-lateralGrip * dt);

  // Clamp maximum slip ratio so drifts look dramatic and controllable without spinning out
  const maxLateral = Math.max(3.8, Math.abs(vForward) * (0.38 + activeSlideBlend * 0.42));
  vRight = Math.max(-maxLateral, Math.min(maxLateral, vRight));

  return { vForward, vRight, yaw, isCounterSteering };
}

export interface LongitudinalStepInput {
  vForward: number;
  throttle: boolean;
  braking: boolean;
  handbrake: boolean;
  transmission: 'auto' | 'manual';
  activeGear: number;
  statsAccel: number;
  statsBrakes: number;
  accelFactor: number;
  effMaxSpeed: number;
  maxSpeedMs: number;
  nitrousActive: boolean;
  hasDriftBoost: boolean;
  dt: number;
}

/**
 * Clean longitudinal speed step:
 * - Holding S / Brake overrides auto-throttle so braking and reversing always feel immediate.
 * - Brings the car smoothly through 0 km/h and accelerates into reverse in BOTH auto and manual modes.
 */
export function stepLongitudinalSpeed(input: LongitudinalStepInput): number {
  let { vForward } = input;
  const {
    throttle,
    braking,
    handbrake,
    transmission,
    activeGear,
    statsAccel,
    statsBrakes,
    accelFactor,
    effMaxSpeed,
    maxSpeedMs,
    nitrousActive,
    hasDriftBoost,
    dt,
  } = input;

  const reverseMaxSpeed = maxSpeedMs * 0.38;

  if (braking && !handbrake) {
    if (vForward > 1.2) {
      vForward = Math.max(0, vForward - statsBrakes * 1.05 * dt);
    } else {
      // Smooth snappy reverse in both auto and manual modes when holding S / Brake
      vForward = Math.max(-reverseMaxSpeed, vForward - statsAccel * 0.92 * dt);
    }
    return vForward;
  }

  if (throttle && !handbrake) {
    if (transmission === 'manual' && activeGear === -1) {
      if (vForward > -reverseMaxSpeed) {
        vForward = Math.max(-reverseMaxSpeed, vForward - statsAccel * Math.max(0.85, accelFactor) * dt);
      }
    } else if (vForward < 0) {
      // Pressing W while reversing quickly brakes back into forward drive
      vForward = Math.min(0, vForward + statsBrakes * 1.1 * dt);
    } else if (vForward < effMaxSpeed * (hasDriftBoost ? 1.12 : 1.0)) {
      const boostAccel = nitrousActive ? 1.78 : hasDriftBoost ? 1.38 : 1.0;
      vForward += statsAccel * accelFactor * boostAccel * dt;
    }
  }

  return vForward;
}

