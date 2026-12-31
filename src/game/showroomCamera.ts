export interface ShowroomOrbitState {
  yaw: number;
  pitch: number;
  dist: number;
}

export const SHOWROOM_LIMITS = {
  minPitch: 0.78,
  maxPitch: 5.2,
  minDist: 4.1,
  maxDist: 13.5,
  defaultYaw: 2.65,
  defaultPitch: 2.05,
  defaultDist: 6.9,
} as const;

export function clampShowroomPitch(pitch: number): number {
  return Math.max(SHOWROOM_LIMITS.minPitch, Math.min(SHOWROOM_LIMITS.maxPitch, pitch));
}

export function clampShowroomDist(dist: number): number {
  return Math.max(SHOWROOM_LIMITS.minDist, Math.min(SHOWROOM_LIMITS.maxDist, dist));
}

export function applyShowroomDrag(
  state: ShowroomOrbitState,
  deltaX: number,
  deltaY: number,
): ShowroomOrbitState {
  return {
    yaw: state.yaw - deltaX * 0.0085,
    pitch: clampShowroomPitch(state.pitch + deltaY * 0.012),
    dist: state.dist,
  };
}

export function applyShowroomZoom(state: ShowroomOrbitState, wheelDeltaY: number): ShowroomOrbitState {
  return {
    yaw: state.yaw,
    pitch: state.pitch,
    dist: clampShowroomDist(state.dist + wheelDeltaY * 0.0055),
  };
}
