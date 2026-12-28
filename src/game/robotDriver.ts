import type { TrackDefinition } from '../shared/trackData';
import { findClosestTrackPoint } from '../shared/trackData';

export interface RobotControlOutput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitrous: boolean;
  targetSteer: number;
}

/**
 * Autonomous robot test driver for QA captures & showcase autopilot.
 * Follows a smooth look-ahead target on the track spline, brakes or initiates
 * controlled powerslides into hairpins, and fires Nitro on long straights.
 */
export class RobotDriver {
  public enabled = false;
  public forcedNitro = false;
  public forcedDrift = false;
  public forcedSteer: number | null = null;
  private hintIdx = 0;

  public reset(): void {
    this.hintIdx = 0;
  }

  public computeInput(
    track: TrackDefinition,
    px: number,
    pz: number,
    yaw: number,
    speedKmh: number,
    nitrousPct: number,
  ): RobotControlOutput {
    if (!this.enabled) {
      return { throttle: false, brake: false, left: false, right: false, handbrake: false, nitrous: false, targetSteer: 0 };
    }

    const closest = findClosestTrackPoint(track, px, pz, this.hintIdx);
    this.hintIdx = closest.index;

    const n = track.samples.length;
    const lookAheadSteps = Math.max(6, Math.min(18, Math.round(speedKmh / 14)));
    const targetPt = track.samples[(closest.index + lookAheadSteps) % n];

    const dx = targetPt.x - px;
    const dz = targetPt.z - pz;
    const desiredYaw = Math.atan2(dx, dz);

    let err = desiredYaw - yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;

    const steer = this.forcedSteer !== null ? this.forcedSteer : Math.max(-1, Math.min(1, err * 2.2));
    const sharpCorner = Math.abs(targetPt.curvature) > 0.011 || Math.abs(err) > 0.42;
    const braking = sharpCorner && speedKmh > 145 && !this.forcedDrift;
    const handbrake = this.forcedDrift || (sharpCorner && speedKmh > 125 && Math.abs(err) > 0.36);
    const nitrous = this.forcedNitro || (!sharpCorner && nitrousPct > 45 && speedKmh > 100);

    return {
      throttle: !braking,
      brake: braking,
      left: steer > 0.08,
      right: steer < -0.08,
      handbrake,
      nitrous,
      targetSteer: steer,
    };
  }
}
