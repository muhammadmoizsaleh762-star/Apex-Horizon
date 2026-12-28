interface CrazyGamesSdk {
  init: () => Promise<void>;
  game: {
    gameplayStart: () => void;
    gameplayStop: () => void;
    happytime: () => void;
    loadingStart?: () => void;
    loadingStop?: () => void;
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
  return import.meta.env.MODE === 'crazygames' || Boolean(window.CrazyGames?.SDK);
}

export async function initCrazyGames(): Promise<void> {
  if (initialized) return;
  initialized = true;
  if (typeof window === 'undefined') return;
  const sdk = window.CrazyGames?.SDK;
  if (!sdk) return;
  try {
    await sdk.init();
    sdkRef = sdk;
  } catch {
    sdkRef = null;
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
