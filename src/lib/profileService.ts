import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CARS,
  createDefaultCustomization,
  createDefaultGuestProfile,
  createDefaultUpgrades,
  type LeaderboardEntry,
  type MapId,
  type PlayerProfile,
  type WeatherId,
} from '../shared/gameData';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const GUEST_STORAGE_KEY = 'apex_horizon_profile_v1';

export function loadGuestProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
      const base = createDefaultGuestProfile(parsed.racerName || 'Racer');
      return {
        ...base,
        ...parsed,
        upgrades: { ...base.upgrades, ...(parsed.upgrades || {}) },
        customizations: { ...base.customizations, ...(parsed.customizations || {}) },
        controls: { ...base.controls, ...(parsed.controls || {}) },
        isGuest: true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultGuestProfile('Racer');
}

export function saveGuestProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify({ ...profile, isGuest: true }));
  } catch {
    // ignore quota errors
  }
}

export function sanitizeRacerName(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9 _\-]/g, '').trim().slice(0, 20);
  return cleaned || 'Racer';
}

export async function fetchOrCreateUserProfile(uid: string, fallbackName: string): Promise<PlayerProfile> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<PlayerProfile>;
      const base = createDefaultGuestProfile(fallbackName);
      return {
        ...base,
        ...data,
        uid,
        racerName: sanitizeRacerName(data.racerName || fallbackName),
        upgrades: { ...base.upgrades, ...(data.upgrades || {}) },
        customizations: { ...base.customizations, ...(data.customizations || {}) },
        controls: { ...base.controls, ...(data.controls || {}) },
        isGuest: false,
      };
    }

    // Create fresh profile (merge any local guest progress nicely on first login)
    const guest = loadGuestProfile();
    const fresh: PlayerProfile = {
      ...guest,
      uid,
      racerName: sanitizeRacerName(fallbackName || guest.racerName),
      isGuest: false,
    };
    await setDoc(ref, {
      uid: fresh.uid,
      racerName: fresh.racerName,
      credits: fresh.credits,
      xp: fresh.xp,
      wins: fresh.wins,
      racesPlayed: fresh.racesPlayed,
      totalDriftScore: fresh.totalDriftScore,
      activeCarId: fresh.activeCarId,
      ownedCars: fresh.ownedCars.slice(0, 10),
      upgrades: fresh.upgrades,
      customizations: fresh.customizations,
      controls: fresh.controls,
      transmission: fresh.transmission,
      steeringSensitivity: fresh.steeringSensitivity,
      volume: fresh.volume,
      muted: fresh.muted,
      cameraMode: fresh.cameraMode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fresh;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function persistCloudProfile(profile: PlayerProfile): Promise<void> {
  const user = auth.currentUser;
  if (!user || profile.isGuest || user.uid !== profile.uid) {
    saveGuestProfile(profile);
    return;
  }
  const path = `users/${user.uid}`;
  try {
    const upgradesSafe: Record<string, unknown> = {};
    const customSafe: Record<string, unknown> = {};
    for (const c of CARS) {
      upgradesSafe[c.id] = profile.upgrades[c.id] ?? createDefaultUpgrades();
      customSafe[c.id] = profile.customizations[c.id] ?? createDefaultCustomization(c.id);
    }
    await updateDoc(doc(db, 'users', user.uid), {
      racerName: sanitizeRacerName(profile.racerName),
      credits: Math.max(0, Math.min(100000000, Math.round(profile.credits))),
      xp: Math.max(0, Math.min(100000000, Math.round(profile.xp))),
      wins: Math.max(0, Math.round(profile.wins)),
      racesPlayed: Math.max(0, Math.round(profile.racesPlayed)),
      totalDriftScore: Math.max(0, Math.round(profile.totalDriftScore)),
      activeCarId: profile.activeCarId,
      ownedCars: profile.ownedCars.slice(0, 10),
      upgrades: upgradesSafe,
      customizations: customSafe,
      controls: profile.controls,
      transmission: profile.transmission === 'manual' ? 'manual' : 'auto',
      steeringSensitivity: Math.max(0.3, Math.min(2.5, profile.steeringSensitivity)),
      volume: Math.max(0, Math.min(1, profile.volume)),
      muted: Boolean(profile.muted),
      cameraMode: profile.cameraMode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordRaceOutcomeAndLeaderboard(params: {
  profile: PlayerProfile;
  mapId: MapId;
  weather: WeatherId;
  laps: number;
  placement: number;
  rewardCredits: number;
  driftScore: number;
  finishTimeMs: number;
  bestLapMs: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || params.profile.isGuest) return;

  // 1. Save race history document
  const raceId = `${user.uid}_${Date.now()}`;
  const historyPath = `raceHistory/${raceId}`;
  try {
    await setDoc(doc(db, 'raceHistory', raceId), {
      userId: user.uid,
      mapId: params.mapId,
      weather: params.weather,
      laps: Math.max(1, Math.min(5, params.laps)),
      placement: Math.max(1, Math.min(12, params.placement)),
      rewardCredits: Math.max(0, Math.min(50000, Math.round(params.rewardCredits))),
      driftScore: Math.max(0, Math.round(params.driftScore)),
      raceTimeMs: Math.max(1000, Math.round(params.finishTimeMs)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, historyPath);
  }

  // 2. Upsert public leaderboard entry per user+map (no PII!)
  const entryId = `${user.uid}_${params.mapId}`;
  const lbPath = `leaderboard/${entryId}`;
  try {
    const lbRef = doc(db, 'leaderboard', entryId);
    const existing = await getDoc(lbRef);
    const newBestLap = Math.max(1000, Math.round(params.bestLapMs));
    const newTotal = Math.max(1000, Math.round(params.finishTimeMs));
    const newRating = Math.round(
      params.profile.wins * 300 +
      params.profile.totalDriftScore * 0.05 +
      Math.max(0, 180000 - newBestLap) * 0.012,
    );

    if (existing.exists()) {
      const prev = existing.data();
      await updateDoc(lbRef, {
        racerName: sanitizeRacerName(params.profile.racerName),
        carId: params.profile.activeCarId,
        bestLapMs: Math.min(prev.bestLapMs || newBestLap, newBestLap),
        totalTimeMs: Math.min(prev.totalTimeMs || newTotal, newTotal),
        driftScore: Math.max(prev.driftScore || 0, Math.round(params.driftScore)),
        wins: Math.max(prev.wins || 0, params.profile.wins),
        rating: Math.max(prev.rating || 0, newRating),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(lbRef, {
        userId: user.uid,
        racerName: sanitizeRacerName(params.profile.racerName),
        carId: params.profile.activeCarId,
        mapId: params.mapId,
        bestLapMs: newBestLap,
        totalTimeMs: newTotal,
        driftScore: Math.max(0, Math.round(params.driftScore)),
        wins: params.profile.wins,
        rating: Math.max(10, newRating),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, lbPath);
  }
}

export async function fetchLeaderboard(mapFilter: MapId | 'all'): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const col = collection(db, path);
    const q =
      mapFilter === 'all'
        ? query(col, where('rating', '>=', 0), orderBy('rating', 'desc'), limit(25))
        : query(col, where('mapId', '==', mapFilter), where('rating', '>=', 0), orderBy('rating', 'desc'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaderboardEntry, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface RaceHistoryItem {
  id: string;
  userId: string;
  mapId: MapId;
  weather: WeatherId;
  laps: number;
  placement: number;
  rewardCredits: number;
  driftScore: number;
  raceTimeMs: number;
  createdAt?: { seconds: number; nanoseconds: number } | null;
}

export async function fetchRaceHistory(uid: string): Promise<RaceHistoryItem[]> {
  const path = 'raceHistory';
  try {
    const col = collection(db, path);
    const q = query(
      col,
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RaceHistoryItem, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before finishing.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console yet. Enable it under Authentication → Sign-in method, or use Continue with Google.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

