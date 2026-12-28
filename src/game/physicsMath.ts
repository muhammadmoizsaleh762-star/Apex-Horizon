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
