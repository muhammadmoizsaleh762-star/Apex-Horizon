import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Cloud, CloudRain, Flame, LogIn, Play, Shield, Snowflake, Sun, User, Users, Wind } from 'lucide-react';
import {
  CARS,
  createDefaultCustomization,
  createDefaultUpgrades,
  getLevelFromXp,
  getUpgradeCost,
  LAP_OPTIONS,
  MAPS,
  TIME_OPTIONS,
  WEATHER_OPTIONS,
  type CameraMode,
  type CarCustomization,
  type ChatMessage,
  type LobbyState,
  type LobbySummary,
  type MapId,
  type PlayerProfile,
  type TimeOfDayId,
  type UpgradeKey,
  type WeatherId,
} from './shared/gameData';
import { auth, testConnection } from './lib/firebase';
import {
  fetchOrCreateUserProfile,
  loadGuestProfile,
  persistCloudProfile,
  recordRaceOutcomeAndLeaderboard,
  saveGuestProfile,
} from './lib/profileService';
import { getApiBaseUrl, RacingSocketClient } from './lib/socketClient';
import { OfflineRaceController } from './lib/offlineRace';
import { detectMobileOrTablet } from './game/deviceDetect';
import {
  cgGameplayStart,
  cgGameplayStop,
  cgHappyTime,
  cgLoadingStart,
  cgLoadingStop,
  initCrazyGames,
  isCrazyGamesMode,
} from './lib/crazygames';
import { computeRpDelta, deriveRpFromCareerStats, getTierFromRp } from './shared/ranking';
import { RacingEngine, type HudTelemetrySnapshot } from './game/racingEngine';
import { SoundEngine } from './game/soundEngine';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GaragePanel } from './components/GaragePanel';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { LoadingScreen } from './components/LoadingScreen';
import { LobbyView } from './components/LobbyView';
import { RaceHud } from './components/RaceHud';
import { ResultsOverlay } from './components/ResultsOverlay';
import { SettingsPanel } from './components/SettingsPanel';

type NavTab = 'play' | 'garage' | 'lobbies' | 'leaderboard' | 'settings';

interface RaceResultPayload {
  placement: number;
  finishTimeMs: number;
  bestLapMs: number;
  driftScore: number;
  rewardCredits: number;
  rewardXp: number;
  mapId: MapId;
  weather: WeatherId;
  laps: number;
  rpDelta?: number;
  victoryPhotoUrl?: string | null;
}

const WEATHER_ICON: Record<WeatherId, typeof Sun> = {
  sunny: Sun,
  rain: CloudRain,
  autumn: Wind,
  snow: Snowflake,
  dynamic: Cloud,
};

function RacingApp() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const socketRef = useRef<RacingSocketClient | null>(null);
  const offlineRaceRef = useRef<OfflineRaceController | null>(null);
  const profileSaveTimer = useRef<number | null>(null);
  const profileRef = useRef<PlayerProfile>(loadGuestProfile());

  const [profile, setProfile] = useState<PlayerProfile>(() => loadGuestProfile());
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');

  const [tab, setTab] = useState<NavTab>('play');
  const [previewCarId, setPreviewCarId] = useState<string>(profile.activeCarId);
  const [previewMap, setPreviewMap] = useState<MapId>('alpine');
  const [previewWeather, setPreviewWeather] = useState<WeatherId>('sunny');
  const [previewTime, setPreviewTime] = useState<TimeOfDayId>('sunset');
  const [quickLaps, setQuickLaps] = useState<number>(2);

  // Multiplayer state
  const [connected, setConnected] = useState(false);
  const [playersOnline, setPlayersOnline] = useState(0);
  const [selfSocketId, setSelfSocketId] = useState('');
  const [lobbies, setLobbies] = useState<LobbySummary[]>([]);
  const [activeLobby, setActiveLobby] = useState<LobbyState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [hud, setHud] = useState<HudTelemetrySnapshot | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [raceResult, setRaceResult] = useState<RaceResultPayload | null>(null);
  const [cameraFlash, setCameraFlash] = useState(false);
  const [cgDisableChat, setCgDisableChat] = useState(false);
  const [quickRacePending, setQuickRacePending] = useState(false);
  const [loadProgress, setLoadProgress] = useState(8);
  const [loadStage, setLoadStage] = useState('Starting Apex Horizon...');
  const [engineReady, setEngineReady] = useState(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [loaderFading, setLoaderFading] = useState(false);
  const [loaderVisible, setLoaderVisible] = useState(true);
  const loadStartMsRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const photoRevealTimer = useRef<number | null>(null);
  const cgMode = isCrazyGamesMode();

  const activeLobbyRef = useRef<LobbyState | null>(null);
  const cgPlayingRef = useRef(false);
  activeLobbyRef.current = activeLobby;
  profileRef.current = profile;

  const isRacingScreen =
    activeLobby !== null && (activeLobby.status === 'countdown' || activeLobby.status === 'racing' || raceResult !== null);

  const schedulePersistProfile = useCallback((next: PlayerProfile) => {
    saveGuestProfile(next);
    if (!next.isGuest) {
      if (profileSaveTimer.current) window.clearTimeout(profileSaveTimer.current);
      profileSaveTimer.current = window.setTimeout(() => {
        persistCloudProfile(next).catch((err) => console.error('Cloud save error:', err));
      }, 600);
    }
  }, []);

  const handleTouchChange = useCallback(
    (partial: Partial<{ throttle: boolean; brake: boolean; left: boolean; right: boolean; drift: boolean; nitrous: boolean }>) => {
      engineRef.current?.setTouchInput(partial);
    },
    [],
  );

  const tryLockLandscape = useCallback(() => {
    try {
      if (!detectMobileOrTablet()) return;
      const orient = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
      orient?.lock?.('landscape')?.catch?.(() => {});
    } catch {
      // iOS Safari / desktop browsers ignore orientation lock safely
    }
  }, []);

  const updateProfile = useCallback(
    (updater: (prev: PlayerProfile) => PlayerProfile) => {
      setProfile((prev) => {
        const next = updater(prev);
        profileRef.current = next;
        schedulePersistProfile(next);
        soundRef.current?.setVolume(next.volume, next.muted);
        if (activeLobbyRef.current) {
          socketRef.current?.updatePlayer({
            name: next.racerName,
            carId: next.activeCarId,
            customization: next.customizations[next.activeCarId] ?? createDefaultCustomization(next.activeCarId),
            upgrades: next.upgrades[next.activeCarId] ?? createDefaultUpgrades(),
          });
        }
        return next;
      });
    },
    [schedulePersistProfile],
  );

  // Firebase Auth, CrazyGames SDK & connection probe
  useEffect(() => {
    cgLoadingStart();
    void initCrazyGames().then((settings) => {
      if (settings.disableChat) setCgDisableChat(true);
      if (settings.muteAudio) {
        setProfile((prev) => {
          const next = { ...prev, muted: true };
          profileRef.current = next;
          soundRef.current?.setVolume(next.volume, true);
          return next;
        });
      }
      setSdkReady(true);
    });
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const cloudProfile = await fetchOrCreateUserProfile(
            user.uid,
            user.displayName || user.email?.split('@')[0] || 'Racer',
          );
          setProfile(cloudProfile);
          profileRef.current = cloudProfile;
          setPreviewCarId(cloudProfile.activeCarId);
          setAuthError(null);
        } catch (err) {
          console.error('Failed to load cloud profile:', err);
          setAuthError('Could not load saved profile.');
        }
      } else {
        const guest = loadGuestProfile();
        setProfile(guest);
        profileRef.current = guest;
      }
      setAuthReady(true);
    });
    return () => {
      unsub();
      if (photoRevealTimer.current !== null) {
        window.clearTimeout(photoRevealTimer.current);
        photoRevealTimer.current = null;
      }
    };
  }, []);

  // Initialize SoundEngine & RacingEngine once (deferred one paint frame so LoadingScreen paints immediately)
  useEffect(() => {
    const sound = new SoundEngine();
    sound.setVolume(profileRef.current.volume, profileRef.current.muted);
    soundRef.current = sound;

    if (!canvasMountRef.current) return;
    const mountEl = canvasMountRef.current;
    let cancelled = false;
    let engine: RacingEngine | null = null;
    let bootTimer: number | null = null;

    const rafId = window.requestAnimationFrame(() => {
      bootTimer = window.setTimeout(() => {
        if (cancelled) return;
        const p = profileRef.current;
        engine = new RacingEngine(
          mountEl,
          {
            mode: 'showroom',
            mapId: previewMap,
            weather: previewWeather,
            timeOfDay: previewTime,
            laps: quickLaps,
            selfId: 'self',
            carId: p.activeCarId,
            customization: p.customizations[p.activeCarId] ?? createDefaultCustomization(p.activeCarId),
            upgrades: p.upgrades[p.activeCarId] ?? createDefaultUpgrades(),
            controls: p.controls,
            transmission: p.transmission,
            steeringSensitivity: p.steeringSensitivity,
            cameraMode: p.cameraMode,
            countdownActive: false,
            raceActive: false,
            players: [],
          },
          sound,
          {
            onHudUpdate: (snap) => setHud(snap),
            onTelemetryEmit: (data) => {
              if (offlineRaceRef.current?.isActive()) {
                offlineRaceRef.current.submitTelemetry(data);
              } else {
                socketRef.current?.sendTelemetry(data);
              }
            },
            onCameraCycle: (nextCam) => {
              updateProfile((prev) => ({ ...prev, cameraMode: nextCam }));
            },
            onTransmissionChange: (nextMode) => {
              updateProfile((prev) => ({ ...prev, transmission: nextMode }));
            },
            onOpenChat: () => setChatOpen(true),
            onLoadProgress: (pct, label) => {
              if (cancelled) return;
              setLoadProgress(pct);
              setLoadStage(label);
              if (pct >= 100) {
                setEngineReady(true);
              }
            },
          },
        );
        engineRef.current = engine;
      }, 0);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (bootTimer !== null) window.clearTimeout(bootTimer);
      engine?.dispose();
      engineRef.current = null;
      sound.dispose();
      soundRef.current = null;
    };
    // Mount once for stable WebGL lifecycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dismiss loading screen smoothly once both WebGL engine and SDK are ready
  useEffect(() => {
    if (!engineReady || !sdkReady || !loaderVisible) return;
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : 0) - loadStartMsRef.current;
    const holdMs = Math.max(0, 620 - elapsed);
    let fadeDoneTimer: number | null = null;
    const startFadeTimer = window.setTimeout(() => {
      setLoaderFading(true);
      cgLoadingStop();
      fadeDoneTimer = window.setTimeout(() => {
        setLoaderVisible(false);
      }, 520);
    }, holdMs);
    return () => {
      window.clearTimeout(startFadeTimer);
      if (fadeDoneTimer !== null) window.clearTimeout(fadeDoneTimer);
    };
  }, [engineReady, sdkReady, loaderVisible]);

  const presentRaceResult = useCallback((payload: RaceResultPayload) => {
    const rpDelta = computeRpDelta({
      placement: payload.placement,
      totalPlayers: activeLobbyRef.current?.players.length ?? 4,
      driftScore: payload.driftScore,
      currentRp: deriveRpFromCareerStats(profileRef.current),
    });
    if (cgPlayingRef.current) {
      cgPlayingRef.current = false;
      cgGameplayStop();
    }

    if (payload.placement === 1) {
      cgHappyTime();
      // Grab the exact finish-line frame of the player's car in 1st position
      const victoryPhotoUrl =
        engineRef.current?.getLastFinishPhoto() ?? engineRef.current?.captureFinishPhoto() ?? null;
      soundRef.current?.playCameraShutter();
      setCameraFlash(true);
      if (photoRevealTimer.current !== null) window.clearTimeout(photoRevealTimer.current);
      photoRevealTimer.current = window.setTimeout(() => {
        setCameraFlash(false);
        setRaceResult({ ...payload, rpDelta, victoryPhotoUrl });
        photoRevealTimer.current = null;
      }, 460);
    } else {
      setRaceResult({ ...payload, rpDelta, victoryPhotoUrl: null });
    }

    setProfile((prev) => {
      const updated: PlayerProfile = {
        ...prev,
        credits: prev.credits + payload.rewardCredits,
        xp: prev.xp + payload.rewardXp,
        wins: prev.wins + (payload.placement === 1 ? 1 : 0),
        racesPlayed: prev.racesPlayed + 1,
        totalDriftScore: prev.totalDriftScore + payload.driftScore,
      };
      profileRef.current = updated;
      saveGuestProfile(updated);
      if (!updated.isGuest) {
        persistCloudProfile(updated).catch(console.error);
        recordRaceOutcomeAndLeaderboard({
          profile: updated,
          mapId: payload.mapId,
          weather: payload.weather,
          laps: payload.laps,
          placement: payload.placement,
          rewardCredits: payload.rewardCredits,
          driftScore: payload.driftScore,
          finishTimeMs: payload.finishTimeMs,
          bestLapMs: payload.bestLapMs,
        }).catch(console.error);
      }
      return updated;
    });
  }, []);

  // Initialize WebSocket client once + REST lobby bootstrap
  useEffect(() => {
    const apiBase = getApiBaseUrl();
    fetch(`${apiBase}/api/lobbies`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.lobbies && Array.isArray(data.lobbies)) {
          setLobbies((prev) => (prev.length === 0 ? data.lobbies : prev));
        }
        if (typeof data?.playersOnline === 'number') {
          setPlayersOnline(data.playersOnline);
        }
      })
      .catch(() => {
        // WebSocket or offline fallback handles race mode
      });

    const client = new RacingSocketClient({
      onConnect: (playerId, list, onlineCount) => {
        setConnected(true);
        setLobbyError(null);
        setSelfSocketId(playerId);
        setLobbies(list);
        setPlayersOnline(onlineCount);
      },
      onDisconnect: () => {
        setConnected(false);
      },
      onLobbiesList: (list, onlineCount) => {
        setLobbies(list);
        setPlayersOnline(onlineCount);
      },
      onOnlineCount: (onlineCount) => setPlayersOnline(onlineCount),
      onLobbyJoined: (lobby, selfId) => {
        setSelfSocketId(selfId);
        setActiveLobby(lobby);
        setChatMessages(lobby.chat || []);
        setLobbyError(null);
        setRaceResult(null);
        setPreviewMap(lobby.mapId);
        setPreviewWeather(lobby.weather);
        setPreviewTime(lobby.timeOfDay);
      },
      onLobbyState: (lobby) => {
        setActiveLobby(lobby);
        setChatMessages(lobby.chat || []);
        if (lobby.status === 'waiting') {
          setCountdown(null);
          setRaceResult(null);
        }
      },
      onLobbyLost: () => {
        setActiveLobby(null);
        setRaceResult(null);
        setCountdown(null);
        setChatOpen(false);
        setLobbyError('Lost connection to that race room — please rejoin a lobby.');
        setTab('lobbies');
      },
      onCountdown: (value) => {
        setCountdown(value);
        engineRef.current?.triggerCountdownLight(value);
        soundRef.current?.playCountdown(value);
        if (value === 0) {
          window.setTimeout(() => setCountdown(null), 900);
        }
      },
      onRaceTick: (_elapsedMs, racers) => {
        engineRef.current?.updateRemoteTelemetry(racers);
      },
      onRaceFinishedSelf: (payload) => {
        presentRaceResult(payload);
      },
      onChatMessage: (msg) => {
        setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-49), msg]));
      },
      onError: (msg) => {
        setLobbyError(msg);
      },
    });
    socketRef.current = client;
    return () => {
      offlineRaceRef.current?.stop();
      offlineRaceRef.current = null;
      client.close();
      socketRef.current = null;
    };
  }, []);

  // Auto-start Quick Race once the solo/private lobby joins
  useEffect(() => {
    if (quickRacePending && activeLobby && activeLobby.hostId === selfSocketId && activeLobby.status === 'waiting') {
      setQuickRacePending(false);
      socketRef.current?.startRace();
    }
  }, [quickRacePending, activeLobby, selfSocketId]);

  // Notify CrazyGames SDK when active racing starts/stops
  useEffect(() => {
    const activeRaceNow = Boolean(activeLobby && activeLobby.status === 'racing' && !raceResult);
    if (activeRaceNow && !cgPlayingRef.current) {
      cgPlayingRef.current = true;
      cgGameplayStart();
    } else if (!activeRaceNow && cgPlayingRef.current) {
      cgPlayingRef.current = false;
      cgGameplayStop();
    }
  }, [activeLobby, raceResult]);

  // Synchronize React state to RacingEngine
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const carId = tab === 'garage' && !isRacingScreen ? previewCarId : profile.activeCarId;
    const customization = profile.customizations[carId] ?? createDefaultCustomization(carId);
    const upgrades = profile.upgrades[carId] ?? createDefaultUpgrades();

    engine.updateConfig({
      mode: isRacingScreen ? 'race' : 'showroom',
      mapId: isRacingScreen && activeLobby ? activeLobby.mapId : previewMap,
      weather: isRacingScreen && activeLobby ? activeLobby.weather : previewWeather,
      timeOfDay: isRacingScreen && activeLobby ? activeLobby.timeOfDay : previewTime,
      laps: isRacingScreen && activeLobby ? activeLobby.laps : quickLaps,
      selfId: selfSocketId || 'self',
      carId,
      customization,
      upgrades,
      controls: profile.controls,
      transmission: profile.transmission,
      steeringSensitivity: profile.steeringSensitivity,
      cameraMode: profile.cameraMode,
      countdownActive: Boolean(activeLobby && activeLobby.status === 'countdown'),
      raceActive: Boolean(activeLobby && activeLobby.status === 'racing' && !raceResult),
      players: activeLobby?.players ?? [],
    });
    engine.setChatOpen(chatOpen);
  }, [
    isRacingScreen,
    activeLobby,
    previewMap,
    previewWeather,
    previewTime,
    previewCarId,
    quickLaps,
    tab,
    profile,
    selfSocketId,
    chatOpen,
    raceResult,
  ]);

  const openAuthModal = (mode: 'signin' | 'signup' = 'signin') => {
    setAuthError(null);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const startOfflineQuickRace = (overrides?: {
    mapId?: MapId;
    weather?: WeatherId;
    timeOfDay?: TimeOfDayId;
    laps?: number;
  }) => {
    const offline = new OfflineRaceController({
      onLobbyState: (lobby) => {
        setSelfSocketId('local_self');
        setActiveLobby(lobby);
        setChatMessages(lobby.chat || []);
        setLobbyError(null);
      },
      onCountdown: (value) => {
        setCountdown(value);
        engineRef.current?.triggerCountdownLight(value);
        soundRef.current?.playCountdown(value);
        if (value === 0) window.setTimeout(() => setCountdown(null), 900);
      },
      onRaceTick: (_elapsedMs, racers) => {
        engineRef.current?.updateRemoteTelemetry(racers);
      },
      onRaceFinishedSelf: (payload) => {
        presentRaceResult(payload);
      },
    });
    offlineRaceRef.current = offline;
    offline.start({
      playerName: profile.racerName,
      carId: profile.activeCarId,
      customization: profile.customizations[profile.activeCarId] ?? createDefaultCustomization(profile.activeCarId),
      upgrades: profile.upgrades[profile.activeCarId] ?? createDefaultUpgrades(),
      mapId: overrides?.mapId ?? previewMap,
      weather: overrides?.weather ?? previewWeather,
      timeOfDay: overrides?.timeOfDay ?? previewTime,
      laps: overrides?.laps ?? quickLaps,
      playerRp: deriveRpFromCareerStats(profile),
    });
  };

  const handleQuickRace = (overrides?: {
    mapId?: MapId;
    weather?: WeatherId;
    timeOfDay?: TimeOfDayId;
    laps?: number;
  }) => {
    soundRef.current?.unlock();
    tryLockLandscape();
    if (!connected || !socketRef.current) {
      startOfflineQuickRace(overrides);
      return;
    }
    offlineRaceRef.current?.stop();
    setQuickRacePending(true);
    socketRef.current.createLobby({
      name: `${profile.racerName}'s Race`,
      isPrivate: true,
      mapId: overrides?.mapId ?? previewMap,
      weather: overrides?.weather ?? previewWeather,
      timeOfDay: overrides?.timeOfDay ?? previewTime,
      laps: overrides?.laps ?? quickLaps,
      maxPlayers: 6,
      playerName: profile.racerName,
      carId: profile.activeCarId,
      customization: profile.customizations[profile.activeCarId] ?? createDefaultCustomization(profile.activeCarId),
      upgrades: profile.upgrades[profile.activeCarId] ?? createDefaultUpgrades(),
      rp: deriveRpFromCareerStats(profile),
    });
  };

  const handleBuyCar = (carId: string) => {
    const car = CARS.find((c) => c.id === carId);
    if (!car || profile.ownedCars.includes(carId) || profile.credits < car.price) return;
    soundRef.current?.playPurchase();
    updateProfile((prev) => ({
      ...prev,
      credits: prev.credits - car.price,
      ownedCars: [...prev.ownedCars, carId],
      activeCarId: carId,
    }));
  };

  const handleEquipCar = (carId: string) => {
    if (!profile.ownedCars.includes(carId)) return;
    soundRef.current?.playPurchase();
    updateProfile((prev) => ({ ...prev, activeCarId: carId }));
  };

  const handleUpgradeStat = (carId: string, stat: UpgradeKey) => {
    if (!profile.ownedCars.includes(carId)) return;
    const cur = profile.upgrades[carId] ?? createDefaultUpgrades();
    const cost = getUpgradeCost(cur[stat]);
    if (cost === null || profile.credits < cost) return;
    soundRef.current?.playPurchase();
    updateProfile((prev) => ({
      ...prev,
      credits: prev.credits - cost,
      upgrades: {
        ...prev.upgrades,
        [carId]: {
          ...(prev.upgrades[carId] ?? createDefaultUpgrades()),
          [stat]: cur[stat] + 1,
        },
      },
    }));
  };

  const handleCustomize = (carId: string, patch: Partial<CarCustomization>) => {
    updateProfile((prev) => ({
      ...prev,
      customizations: {
        ...prev.customizations,
        [carId]: {
          ...(prev.customizations[carId] ?? createDefaultCustomization(carId)),
          ...patch,
        },
      },
    }));
  };

  const handleLeaveRace = () => {
    if (offlineRaceRef.current?.isActive()) {
      offlineRaceRef.current.stop();
      setActiveLobby(null);
      setRaceResult(null);
      setCountdown(null);
      setChatOpen(false);
      setTab('play');
      return;
    }
    socketRef.current?.leaveLobby();
    setActiveLobby(null);
    setRaceResult(null);
    setCountdown(null);
    setChatOpen(false);
    setTab('lobbies');
  };

  const handleReturnFromResults = () => {
    if (offlineRaceRef.current?.isActive()) {
      offlineRaceRef.current.stop();
      setActiveLobby(null);
      setRaceResult(null);
      setCountdown(null);
      setTab('play');
      return;
    }
    if (activeLobby && activeLobby.hostId === selfSocketId) {
      setRaceResult(null);
      socketRef.current?.returnToLobby();
      setTab('lobbies');
    } else {
      handleLeaveRace();
    }
  };

  const handleRematch = () => {
    soundRef.current?.unlock();
    tryLockLandscape();
    const rematchCfg = raceResult
      ? {
          mapId: raceResult.mapId,
          weather: raceResult.weather,
          timeOfDay: activeLobby?.timeOfDay ?? previewTime,
          laps: raceResult.laps,
        }
      : {
          mapId: previewMap,
          weather: previewWeather,
          timeOfDay: previewTime,
          laps: quickLaps,
        };
    setRaceResult(null);
    setCountdown(null);
    setChatOpen(false);
    setCameraFlash(false);

    if (offlineRaceRef.current?.isActive()) {
      startOfflineQuickRace(rematchCfg);
      return;
    }
    if (activeLobby && activeLobby.hostId === selfSocketId && connected && socketRef.current) {
      setQuickRacePending(true);
      socketRef.current.returnToLobby();
      return;
    }
    socketRef.current?.leaveLobby();
    setActiveLobby(null);
    handleQuickRace(rematchCfg);
  };

  const handleMainMenuFromResults = () => {
    handleLeaveRace();
    setTab('play');
  };

  const handleOpenControlsFromResults = () => {
    handleLeaveRace();
    setTab('settings');
  };

  const levelInfo = getLevelFromXp(profile.xp);
  const playerRp = deriveRpFromCareerStats(profile);
  const playerRank = getTierFromRp(playerRp);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#080B10]">
      {/* Dedicated Isolated Full-Viewport 3D WebGL Canvas */}
      <div
        ref={canvasMountRef}
        className={`fixed inset-0 z-0 ${!isRacingScreen ? 'cursor-grab active:cursor-grabbing' : ''}`}
      />

      {/* Finish-line Camera Shutter Flash (only on 1st place live photo capture) */}
      {cameraFlash && (
        <div className="fixed inset-0 z-50 bg-white pointer-events-none animate-camera-flash" />
      )}

      {/* Boot Loading Screen (fades out cleanly once WebGL engine & SDK are ready) */}
      {loaderVisible && (
        <LoadingScreen progress={loadProgress} stage={loadStage} fading={loaderFading} />
      )}

      {/* Subtle Bottom-Left Gradient Scrim on Home screen for crisp copy legibility */}
      {!isRacingScreen && tab === 'play' && (
        <div
          className="fixed inset-0 z-[5] pointer-events-none"
          style={{
            background:
              'linear-gradient(95deg, rgba(8,11,16,0.82) 0%, rgba(8,11,16,0.36) 44%, rgba(8,11,16,0.08) 100%)',
          }}
        />
      )}

      {/* Top Navigation Bar (hidden during active race) */}
      {!isRacingScreen && (
        <header className="fixed top-0 inset-x-0 z-30 h-16 px-5 flex items-center justify-between gap-6 border-b border-white/10 bg-[#080B10]/90">
          {/* Zone 1: Brand Wordmark */}
          <button
            onClick={() => setTab('play')}
            className="font-display text-xl font-bold tracking-wider text-white whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2"
          >
            <span className="inline-block w-2.5 h-5 bg-amber-500 -skew-x-12" />
            Apex Horizon
          </button>

          {/* Zone 2: Clean Single-Line Nav Tabs */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {([
              ['play', 'Play'],
              ['garage', 'Garage'],
              ['lobbies', 'Lobbies'],
              ['leaderboard', 'Leaderboard'],
              ['settings', 'Controls'],
            ] as [NavTab, string][]).map(([id, label]) => (
              <button
                key={id}
                onClick={() => {
                  setTab(id);
                  if (id === 'garage') setPreviewCarId(profile.activeCarId);
                }}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  tab === id
                    ? 'border-amber-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Credits & Auth Action */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-3 text-xs">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-semibold ${playerRank.tier.bgClass} ${playerRank.tier.borderClass} ${playerRank.tier.textClass}`}
                title={`${playerRank.tier.label} Tier · ${playerRank.rp} RP`}
              >
                <Shield className="w-3 h-3" />
                {playerRank.tier.label}
                <span className="font-mono-num opacity-85">{playerRank.rp}</span>
              </span>
              <span className="text-slate-400">Lv {levelInfo.level}</span>
              <span className="text-slate-600">·</span>
              <span className="font-mono-num font-semibold text-amber-400">
                {profile.credits.toLocaleString()} CR
              </span>
            </div>
            {!cgMode && (
              authReady && !profile.isGuest ? (
                <button
                  onClick={() => openAuthModal('signin')}
                  title={`Account: ${profile.racerName}`}
                  className="px-3 py-1.5 rounded bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <User className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">{profile.racerName}</span>
                </button>
              ) : (
                <button
                  onClick={() => openAuthModal('signin')}
                  className="px-3.5 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign In
                </button>
              )
            )}
          </div>
        </header>
      )}

      {/* Mobile Bottom Nav (non-racing) */}
      {!isRacingScreen && (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 px-2 flex items-center justify-around bg-[#080B10]/95 border-t border-white/10">
          {([
            ['play', 'Play'],
            ['garage', 'Garage'],
            ['lobbies', 'Lobbies'],
            ['leaderboard', 'Ranks'],
            ['settings', 'Controls'],
          ] as [NavTab, string][]).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-2 py-1 text-xs font-medium ${tab === id ? 'text-amber-400' : 'text-slate-400'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* HOME / PLAY Screen */}
      {!isRacingScreen && tab === 'play' && (
        <div className="fixed inset-x-0 top-16 bottom-14 md:bottom-0 z-20 flex flex-col justify-end xl:justify-between p-4 sm:p-8 xl:p-10 pointer-events-none">
          <div className="max-w-lg space-y-2.5 xl:space-y-4 xl:my-auto pointer-events-auto max-h-[55vh] xl:max-h-full overflow-y-auto custom-scroll pr-1">
            <div className="text-xs text-amber-400 font-medium">
              {profile.wins} Wins · {profile.totalDriftScore.toLocaleString()} Drift Pts
            </div>
            <h1 className="font-display text-4xl sm:text-5xl xl:text-6xl font-bold text-white leading-[0.98] tracking-tight text-balance">
              Built for the Apex.
            </h1>
            <p className="hidden xl:block text-base text-slate-200 leading-relaxed max-w-md">
              Race live online across four climates and day/night circuits. Upgrade your garage, chain high-angle drifts to recharge nitrous, and climb the global standings.
            </p>

            {authError && (
              <div className="text-xs text-red-300">{authError}</div>
            )}

            {/* Quick Setup Strip */}
            <div className="hud-panel-soft rounded-md p-3.5 space-y-3 max-w-md">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Circuit</span>
                  <select
                    value={previewMap}
                    onChange={(e) => setPreviewMap(e.target.value as MapId)}
                    className="w-full bg-[#0F151F] border border-white/15 rounded px-2.5 py-1.5 text-white text-xs outline-none focus:border-amber-400"
                  >
                    {MAPS.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Laps</span>
                  <select
                    value={quickLaps}
                    onChange={(e) => setQuickLaps(Number(e.target.value))}
                    className="w-full bg-[#0F151F] border border-white/15 rounded px-2.5 py-1.5 text-white text-xs outline-none focus:border-amber-400"
                  >
                    {LAP_OPTIONS.map((l) => (
                      <option key={l} value={l}>{l} {l === 1 ? 'Lap' : 'Laps'}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs text-slate-400 block">Weather</span>
                <div className="flex gap-1.5 flex-wrap">
                  {WEATHER_OPTIONS.map((w) => {
                    const Icon = WEATHER_ICON[w.id];
                    return (
                      <button
                        key={w.id}
                        onClick={() => setPreviewWeather(w.id)}
                        className={`px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 border cursor-pointer ${
                          previewWeather === w.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-semibold'
                            : 'bg-black/30 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {w.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs text-slate-400 block">Time of Day</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {TIME_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setPreviewTime(t.id)}
                      className={`py-1.5 rounded text-xs border cursor-pointer ${
                        previewTime === t.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-semibold'
                          : 'bg-black/30 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={() => handleQuickRace()}
                className="px-7 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-lg font-bold tracking-wide rounded flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
                Quick Race
              </button>
              <button
                onClick={() => setTab('lobbies')}
                className="px-5 py-3 hud-panel hover:border-amber-400/60 text-white font-semibold text-sm rounded flex items-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-cyan-400" />
                Multiplayer Lobbies
              </button>
              <button
                onClick={() => {
                  setPreviewCarId(profile.activeCarId);
                  setTab('garage');
                }}
                className="px-5 py-3 hud-panel hover:border-amber-400/60 text-white font-semibold text-sm rounded flex items-center gap-2 cursor-pointer"
              >
                <Flame className="w-4 h-4 text-amber-400" />
                Garage
              </button>
            </div>
          </div>

          <div className="hidden sm:flex items-center justify-between text-xs text-slate-300/90">
            <span>WASD / Arrows Drive · Space Handbrake · Shift Nitro · Q/E Gears · C Camera</span>
            <span className="flex items-center gap-3">
              <span className="text-amber-300/85">Drag to orbit · Scroll to zoom</span>
              <span className="text-slate-600">·</span>
              <span>{connected ? `${playersOnline} online` : cgMode ? 'Offline ready' : 'Connecting...'}</span>
            </span>
          </div>
        </div>
      )}

      {/* GARAGE */}
      {!isRacingScreen && tab === 'garage' && (
        <GaragePanel
          profile={profile}
          previewCarId={previewCarId}
          onPreviewCar={setPreviewCarId}
          onBuyCar={handleBuyCar}
          onEquipCar={handleEquipCar}
          onUpgradeStat={handleUpgradeStat}
          onCustomize={handleCustomize}
        />
      )}

      {/* LOBBIES & PARTY */}
      {!isRacingScreen && tab === 'lobbies' && (
        <LobbyView
          connected={connected}
          playersOnline={playersOnline}
          lobbies={lobbies}
          activeLobby={activeLobby}
          selfId={selfSocketId}
          playerRp={playerRp}
          onJoinLobby={(lobbyId) =>
            socketRef.current?.joinLobby({
              lobbyId,
              playerName: profile.racerName,
              carId: profile.activeCarId,
              customization: profile.customizations[profile.activeCarId] ?? createDefaultCustomization(profile.activeCarId),
              upgrades: profile.upgrades[profile.activeCarId] ?? createDefaultUpgrades(),
              rp: playerRp,
            })
          }
          onJoinParty={(partyCode) =>
            socketRef.current?.joinParty({
              partyCode,
              playerName: profile.racerName,
              carId: profile.activeCarId,
              customization: profile.customizations[profile.activeCarId] ?? createDefaultCustomization(profile.activeCarId),
              upgrades: profile.upgrades[profile.activeCarId] ?? createDefaultUpgrades(),
              rp: playerRp,
            })
          }
          onCreateLobby={(opts) =>
            socketRef.current?.createLobby({
              ...opts,
              playerName: profile.racerName,
              carId: profile.activeCarId,
              customization: profile.customizations[profile.activeCarId] ?? createDefaultCustomization(profile.activeCarId),
              upgrades: profile.upgrades[profile.activeCarId] ?? createDefaultUpgrades(),
              rp: playerRp,
            })
          }
          onLeaveLobby={() => {
            socketRef.current?.leaveLobby();
            setActiveLobby(null);
          }}
          onUpdateSettings={(opts) => socketRef.current?.updateLobbySettings(opts)}
          onToggleReady={(ready) => socketRef.current?.updatePlayer({ ready })}
          onStartRace={() => {
            soundRef.current?.unlock();
            tryLockLandscape();
            socketRef.current?.startRace();
          }}
          onSendChat={(text) => socketRef.current?.sendChat(text)}
          onPreviewWorld={(m, w, t) => {
            setPreviewMap(m);
            setPreviewWeather(w);
            setPreviewTime(t);
          }}
          errorMsg={lobbyError}
          chat={chatMessages}
        />
      )}

      {/* LEADERBOARD */}
      {!isRacingScreen && tab === 'leaderboard' && <LeaderboardPanel />}

      {/* CONTROLS & SETTINGS */}
      {!isRacingScreen && tab === 'settings' && (
        <SettingsPanel
          profile={profile}
          onUpdateProfile={(patch) => updateProfile((prev) => ({ ...prev, ...patch }))}
        />
      )}

      {/* ACTIVE RACE HUD */}
      {isRacingScreen && !raceResult && (
        <RaceHud
          hud={hud}
          countdown={countdown}
          chat={cgDisableChat ? [] : chatMessages}
          chatOpen={cgDisableChat ? false : chatOpen}
          onToggleChat={(open) => {
            if (!cgDisableChat) setChatOpen(open);
          }}
          onSendChat={(text) => {
            if (!cgDisableChat) socketRef.current?.sendChat(text);
          }}
          cameraMode={profile.cameraMode}
          onCycleCamera={() => {
            const order: CameraMode[] = ['chase', 'far', 'bumper', 'hood'];
            const next = order[(order.indexOf(profile.cameraMode) + 1) % order.length];
            updateProfile((prev) => ({ ...prev, cameraMode: next }));
          }}
          onRespawn={() => engineRef.current?.respawnToTrack()}
          onLeave={handleLeaveRace}
          muted={profile.muted}
          onToggleMute={() => updateProfile((prev) => ({ ...prev, muted: !prev.muted }))}
          controls={profile.controls}
          transmission={profile.transmission}
          onToggleTransmission={() =>
            updateProfile((prev) => ({
              ...prev,
              transmission: prev.transmission === 'manual' ? 'auto' : 'manual',
            }))
          }
          onShiftGear={(delta) => engineRef.current?.shiftGear(delta)}
          onTouchChange={handleTouchChange}
        />
      )}

      {/* RACE RESULTS OVERLAY */}
      {raceResult && activeLobby && (
        <ResultsOverlay
          placement={raceResult.placement}
          finishTimeMs={raceResult.finishTimeMs}
          bestLapMs={raceResult.bestLapMs}
          driftScore={raceResult.driftScore}
          rewardCredits={raceResult.rewardCredits}
          rewardXp={raceResult.rewardXp}
          standings={activeLobby.players}
          mapId={raceResult.mapId}
          laps={raceResult.laps}
          selfId={selfSocketId}
          isHost={activeLobby.hostId === selfSocketId}
          isOffline={Boolean(offlineRaceRef.current?.isActive())}
          isGuest={cgMode ? false : profile.isGuest}
          rpDelta={raceResult.rpDelta}
          currentRp={playerRp}
          victoryPhotoUrl={raceResult.victoryPhotoUrl}
          onOpenAuth={cgMode ? undefined : () => openAuthModal('signup')}
          onRematch={handleRematch}
          onMainMenu={handleMainMenuFromResults}
          onOpenControls={handleOpenControlsFromResults}
          onReturnLobby={handleReturnFromResults}
          onOpenGarage={() => {
            handleLeaveRace();
            setPreviewCarId(profile.activeCarId);
            setTab('garage');
          }}
        />
      )}

      {/* ACCOUNT / LOGIN / SIGN-UP MODAL */}
      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        profile={profile}
        onClose={() => setAuthModalOpen(false)}
        onProfileLoaded={(cloudProfile) => {
          setProfile(cloudProfile);
          profileRef.current = cloudProfile;
          setPreviewCarId(cloudProfile.activeCarId);
          setAuthError(null);
        }}
        onUpdateRacerName={(name) => updateProfile((prev) => ({ ...prev, racerName: name }))}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RacingApp />
    </ErrorBoundary>
  );
}
