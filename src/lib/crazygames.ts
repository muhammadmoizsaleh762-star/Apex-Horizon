interface CrazyGamesSdk {
  init: () => Promise<void>;
  game: {
    gameplayStart: () => void;
    gameplayStop: () => void;
    happytime: () => void;
    loadingStart?: () => void;
    loadingStop?: () => void;
    settings?: {
      disableChat?: boolean;
      muteAudio?: boolean;
    };
  };
}

declare global {
  interface Window {
    CrazyGames?: {
      SDK?: CrazyGamesSdk;
    };
  }
}

let initialized = false;
let sdkRef: CrazyGamesSdk | null = null;

export function isCrazyGamesMode(): boolean {
  return import.meta.env.MODE === 'crazygames' || Boolean(typeof window !== 'undefined' && window.CrazyGames?.SDK);
}

export async function initCrazyGames(): Promise<{ disableChat: boolean; muteAudio: boolean }> {
  const defaults = { disableChat: false, muteAudio: false };
  if (typeof window === 'undefined') return defaults;
  if (initialized) {
    return {
      disableChat: Boolean(sdkRef?.game?.settings?.disableChat),
      muteAudio: Boolean(sdkRef?.game?.settings?.muteAudio),
    };
  }
  initialized = true;
  const sdk = window.CrazyGames?.SDK;
  if (!sdk) return defaults;
  try {
    await sdk.init();
    sdkRef = sdk;
    return {
      disableChat: Boolean(sdk.game?.settings?.disableChat),
      muteAudio: Boolean(sdk.game?.settings?.muteAudio),
    };
  } catch {
    sdkRef = null;
    return defaults;
  }
}

export function cgLoadingStart(): void {
  try {
    sdkRef?.game?.loadingStart?.();
  } catch {
    // non-blocking outside CrazyGames
  }
}

export function cgLoadingStop(): void {
  try {
    sdkRef?.game?.loadingStop?.();
  } catch {
    // non-blocking outside CrazyGames
  }
}

export function cgGameplayStart(): void {
  try {
    sdkRef?.game?.gameplayStart();
  } catch {
    // non-blocking outside CrazyGames
  }
}

export function cgGameplayStop(): void {
  try {
    sdkRef?.game?.gameplayStop();
  } catch {
    // non-blocking outside CrazyGames
  }
}

export function cgHappyTime(): void {
  try {
    sdkRef?.game?.happytime();
  } catch {
    // non-blocking outside CrazyGames
  }
}
