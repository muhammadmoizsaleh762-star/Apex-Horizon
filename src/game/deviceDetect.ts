export interface DeviceEnvInput {
  coarsePointer: boolean;
  canHover: boolean;
  maxTouchPoints: number;
  userAgent: string;
  platform: string;
}

/**
 * Pure predicate returning true ONLY for phones and tablets.
 * Returns false for desktops, laptops, split-screen desktop windows,
 * and touchscreen laptops whose primary pointing device is a mouse/trackpad.
 */
export function isMobileOrTabletInput(env: DeviceEnvInput): boolean {
  const ua = env.userAgent || '';
  const isMobileOrTabletUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Silk|Kindle|Tablet/i.test(ua);
  const isIpadDesktopUa = env.platform === 'MacIntel' && env.maxTouchPoints > 1;
  if (isMobileOrTabletUa || isIpadDesktopUa) return true;

  // Touch-primary device without hover capability (e.g., phone/tablet or DevTools touch emulation)
  return env.coarsePointer && !env.canHover;
}

/**
 * Reads the current browser environment and detects whether it is a phone or tablet.
 */
export function detectMobileOrTablet(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const canHover = window.matchMedia?.('(hover: hover)').matches ?? true;
  return isMobileOrTabletInput({
    coarsePointer,
    canHover,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    userAgent: navigator.userAgent ?? '',
    platform: navigator.platform ?? '',
  });
}

/**
 * Computes whether automatic acceleration should engage for the active input mode.
 * PC / laptop always requires manual W / ArrowUp input.
 */
export function resolveTouchThrottle(isMobileHud: boolean, autoGas: boolean, manualThrottle: boolean, braking: boolean): boolean {
  if (!isMobileHud) return false;
  return autoGas ? !braking : manualThrottle;
}
