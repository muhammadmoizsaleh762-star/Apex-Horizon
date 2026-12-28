export type MapId = 'jungle' | 'city' | 'desert' | 'alpine';
export type WeatherId = 'sunny' | 'rain' | 'autumn' | 'snow' | 'dynamic';
export type TimeOfDayId = 'day' | 'sunset' | 'night' | 'cycle';
export type CameraMode = 'chase' | 'far' | 'bumper' | 'hood';

export type SpoilerStyle = 'none' | 'lip' | 'gt_wing' | 'swan_neck';
export type RimStyle = 'spoke5' | 'mesh' | 'turbine' | 'forged';
export type HoodStyle = 'clean' | 'vented' | 'scoop';
export type UnderglowColor = 'none' | 'amber' | 'cyan' | 'crimson' | 'emerald';
export type CaliperColor = 'red' | 'gold' | 'cyan' | 'titanium';

export type UpgradeKey = 'engine' | 'steering' | 'brakes' | 'nitrous';

export interface CarBaseStats {
  topSpeed: number; // km/h display scale
  accel: number; // m/s^2 feel
  steering: number; // turn responsiveness
  brakes: number; // braking force
  nitrous: number; // boost power & duration factor
  grip: number; // lateral grip factor
}

export interface CarSpec {
  id: string;
  name: string;
  classLabel: string;
  price: number;
  tagline: string;
  defaultColor: string;
  dimensions: {
    width: number;
    length: number;
    bodyHeight: number;
    cabinLength: number;
    cabinHeight: number;
    wheelRadius: number;
    wheelWidth: number;
    noseSlope: number;
  };
  baseStats: CarBaseStats;
  silhouette: 'coupe' | 'track' | 'rally' | 'exotic' | 'hyper';
}

export interface CarUpgrades {
  engine: number; // 1..5
  steering: number; // 1..5
  brakes: number; // 1..5
  nitrous: number; // 1..5
}

export interface CarCustomization {
  paintColor: string;
  spoiler: SpoilerStyle;
  rims: RimStyle;
  hood: HoodStyle;
  underglow: UnderglowColor;
  caliper: CaliperColor;
}

export type TransmissionMode = 'auto' | 'manual';

export interface ControlBindings {
  accelerate: string;
  brake: string;
  left: string;
  right: string;
  drift: string;
  nitrous: string;
  shiftUp: string;
  shiftDown: string;
  camera: string;
  respawn: string;
  chat: string;
}

export interface PlayerProfile {
  uid: string;
  racerName: string;
  credits: number;
  xp: number;
  wins: number;
  racesPlayed: number;
  totalDriftScore: number;
  activeCarId: string;
  ownedCars: string[];
  upgrades: Record<string, CarUpgrades>;
  customizations: Record<string, CarCustomization>;
  controls: ControlBindings;
  transmission: TransmissionMode;
  steeringSensitivity: number;
  volume: number;
  muted: boolean;
  cameraMode: CameraMode;
  isGuest: boolean;
}

export const CARS: CarSpec[] = [
  {
    id: 'apex_gtr',
    name: 'Apex GT-R',
    classLabel: 'Sport Coupe',
    price: 0,
    tagline: 'Balanced grand tourer built for sharp apexes and steady drifts.',
    defaultColor: '#E11D48',
    silhouette: 'coupe',
    dimensions: {
      width: 2.02,
      length: 4.55,
      bodyHeight: 0.62,
      cabinLength: 2.05,
      cabinHeight: 0.56,
      wheelRadius: 0.37,
      wheelWidth: 0.28,
      noseSlope: 0.16,
    },
    baseStats: {
      topSpeed: 215,
      accel: 24.5,
      steering: 2.35,
      brakes: 34,
      nitrous: 1.0,
      grip: 6.2,
    },
  },
  {
    id: 'valkyrie_rs',
    name: 'Valkyrie RS',
    classLabel: 'Track Edition',
    price: 3500,
    tagline: 'Featherweight chassis with razor turn-in and high cornering grip.',
    defaultColor: '#0EA5E9',
    silhouette: 'track',
    dimensions: {
      width: 2.08,
      length: 4.62,
      bodyHeight: 0.56,
      cabinLength: 1.9,
      cabinHeight: 0.52,
      wheelRadius: 0.36,
      wheelWidth: 0.32,
      noseSlope: 0.2,
    },
    baseStats: {
      topSpeed: 232,
      accel: 26.8,
      steering: 2.68,
      brakes: 38,
      nitrous: 1.08,
      grip: 7.0,
    },
  },
  {
    id: 'dune_phantom',
    name: 'Dune Phantom',
    classLabel: 'Rally Raid',
    price: 6000,
    tagline: 'Wide-track interceptor engineered to dominate wet and sandy corners.',
    defaultColor: '#F59E0B',
    silhouette: 'rally',
    dimensions: {
      width: 2.18,
      length: 4.48,
      bodyHeight: 0.72,
      cabinLength: 2.15,
      cabinHeight: 0.6,
      wheelRadius: 0.43,
      wheelWidth: 0.35,
      noseSlope: 0.12,
    },
    baseStats: {
      topSpeed: 228,
      accel: 28.0,
      steering: 2.55,
      brakes: 43,
      nitrous: 1.12,
      grip: 7.5,
    },
  },
  {
    id: 'solaris_v10',
    name: 'Solaris V10',
    classLabel: 'Supercar',
    price: 12000,
    tagline: 'Mid-engine wedge with ferocious straight-line speed and twin boost.',
    defaultColor: '#10B981',
    silhouette: 'exotic',
    dimensions: {
      width: 2.14,
      length: 4.72,
      bodyHeight: 0.52,
      cabinLength: 1.85,
      cabinHeight: 0.48,
      wheelRadius: 0.37,
      wheelWidth: 0.33,
      noseSlope: 0.24,
    },
    baseStats: {
      topSpeed: 256,
      accel: 30.8,
      steering: 2.62,
      brakes: 41,
      nitrous: 1.24,
      grip: 6.9,
    },
  },
  {
    id: 'obsidian_hyperion',
    name: 'Obsidian Hyperion',
    classLabel: 'Hypercar',
    price: 22000,
    tagline: 'Carbon prototype pushing peak velocity, downforce, and nitrous output.',
    defaultColor: '#CBD5E1',
    silhouette: 'hyper',
    dimensions: {
      width: 2.2,
      length: 4.86,
      bodyHeight: 0.49,
      cabinLength: 1.78,
      cabinHeight: 0.46,
      wheelRadius: 0.38,
      wheelWidth: 0.35,
      noseSlope: 0.27,
    },
    baseStats: {
      topSpeed: 282,
      accel: 34.5,
      steering: 2.86,
      brakes: 47,
      nitrous: 1.38,
      grip: 7.7,
    },
  },
];

export const PAINT_SWATCHES = [
  { id: '#E11D48', name: 'Corsa Red' },
  { id: '#F59E0B', name: 'Solar Amber' },
  { id: '#0EA5E9', name: 'Cobalt Blue' },
  { id: '#10B981', name: 'Emerald Metallic' },
  { id: '#CBD5E1', name: 'Platinum Silver' },
  { id: '#1E293B', name: 'Obsidian Slate' },
  { id: '#F8FAFC', name: 'Pearl White' },
  { id: '#EA580C', name: 'Magma Orange' },
];

export const SPOILER_OPTIONS: { id: SpoilerStyle; label: string }[] = [
  { id: 'none', label: 'Clean Deck' },
  { id: 'lip', label: 'Ducktail Lip' },
  { id: 'gt_wing', label: 'GT Wing' },
  { id: 'swan_neck', label: 'Carbon Swan' },
];

export const RIM_OPTIONS: { id: RimStyle; label: string }[] = [
  { id: 'spoke5', label: '5-Spoke Alloy' },
  { id: 'mesh', label: 'Multi-Mesh' },
  { id: 'turbine', label: 'Aero Turbine' },
  { id: 'forged', label: 'Forged Gold' },
];

export const HOOD_OPTIONS: { id: HoodStyle; label: string }[] = [
  { id: 'clean', label: 'Smooth' },
  { id: 'vented', label: 'Twin Vent' },
  { id: 'scoop', label: 'Air Scoop' },
];

export const UNDERGLOW_OPTIONS: { id: UnderglowColor; label: string; hex: string }[] = [
  { id: 'none', label: 'Off', hex: '#334155' },
  { id: 'amber', label: 'Amber', hex: '#F59E0B' },
  { id: 'cyan', label: 'Cyan', hex: '#06B6D4' },
  { id: 'crimson', label: 'Crimson', hex: '#EF4444' },
  { id: 'emerald', label: 'Emerald', hex: '#10B981' },
];

export const CALIPER_OPTIONS: { id: CaliperColor; label: string; hex: string }[] = [
  { id: 'red', label: 'Red', hex: '#EF4444' },
  { id: 'gold', label: 'Gold', hex: '#EAB308' },
  { id: 'cyan', label: 'Cyan', hex: '#06B6D4' },
  { id: 'titanium', label: 'Titanium', hex: '#94A3B8' },
];

export const UPGRADE_LABELS: Record<UpgradeKey, { label: string; desc: string }> = {
  engine: { label: 'Engine', desc: 'Top speed and acceleration' },
  steering: { label: 'Steering', desc: 'Turn response and lateral grip' },
  brakes: { label: 'Brakes', desc: 'Stopping power and trail braking' },
  nitrous: { label: 'Nitrous', desc: 'Boost thrust and tank size' },
};

export const UPGRADE_COSTS = [0, 800, 1600, 3000, 5200]; // cost to reach level 2, 3, 4, 5

export interface MapSpec {
  id: MapId;
  name: string;
  region: string;
  difficulty: string;
  description: string;
  accent: string;
}

export const MAPS: MapSpec[] = [
  {
    id: 'jungle',
    name: 'Emerald Jungle',
    region: 'Rainforest Pass',
    difficulty: 'Technical',
    description: 'Flowing canopy hairpins through misty stone ruins and lush palms.',
    accent: '#10B981',
  },
  {
    id: 'city',
    name: 'Metro Skyline',
    region: 'Harbor Circuit',
    difficulty: 'Fast',
    description: 'Wide illuminated downtown avenues flanked by glass towers and gantries.',
    accent: '#06B6D4',
  },
  {
    id: 'desert',
    name: 'Red Canyon',
    region: 'Sandstone Basin',
    difficulty: 'Sweeping',
    description: 'High-speed mesas, desert arches, and long drifting hairpins.',
    accent: '#F59E0B',
  },
  {
    id: 'alpine',
    name: 'Alpine Coast',
    region: 'Nordic Ridge',
    difficulty: 'Balanced',
    description: 'Crisp pine switchbacks and lakeside overlooks with rolling elevation.',
    accent: '#60A5FA',
  },
];

export const WEATHER_OPTIONS: { id: WeatherId; label: string; desc: string }[] = [
  { id: 'sunny', label: 'Sunny', desc: 'Dry asphalt, crisp grip' },
  { id: 'rain', label: 'Rain', desc: 'Wet reflective road, easy drift' },
  { id: 'autumn', label: 'Autumn', desc: 'Golden foliage & falling leaves' },
  { id: 'snow', label: 'Snow', desc: 'Icy drift conditions & snowfall' },
  { id: 'dynamic', label: 'Dynamic', desc: 'Weather shifts during the race' },
];

export const TIME_OPTIONS: { id: TimeOfDayId; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
  { id: 'cycle', label: 'Cycle' },
];

export const LAP_OPTIONS = [1, 2, 3, 5];

export const DEFAULT_CONTROLS: ControlBindings = {
  accelerate: 'KeyW',
  brake: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  drift: 'Space',
  nitrous: 'ShiftLeft',
  shiftUp: 'KeyE',
  shiftDown: 'KeyQ',
  camera: 'KeyC',
  respawn: 'KeyR',
  chat: 'KeyT',
};

export const ARROW_CONTROLS: ControlBindings = {
  accelerate: 'ArrowUp',
  brake: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  drift: 'Space',
  nitrous: 'ShiftRight',
  shiftUp: 'KeyE',
  shiftDown: 'KeyQ',
  camera: 'KeyC',
  respawn: 'KeyR',
  chat: 'KeyT',
};

export function createDefaultUpgrades(): CarUpgrades {
  return { engine: 1, steering: 1, brakes: 1, nitrous: 1 };
}

export function createDefaultCustomization(carId: string): CarCustomization {
  const car = getCarById(carId);
  return {
    paintColor: car.defaultColor,
    spoiler: car.silhouette === 'hyper' ? 'swan_neck' : car.silhouette === 'track' ? 'gt_wing' : 'lip',
    rims: car.silhouette === 'hyper' ? 'turbine' : 'spoke5',
    hood: car.silhouette === 'rally' ? 'scoop' : 'vented',
    underglow: 'none',
    caliper: 'red',
  };
}

export function getCarById(id: string): CarSpec {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}

export function getMapById(id: MapId): MapSpec {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}

export function computeEffectiveStats(carId: string, upgrades?: CarUpgrades): CarBaseStats {
  const car = getCarById(carId);
  const up = upgrades ?? createDefaultUpgrades();
  const eng = (up.engine - 1) / 4;
  const str = (up.steering - 1) / 4;
  const brk = (up.brakes - 1) / 4;
  const nos = (up.nitrous - 1) / 4;

  return {
    topSpeed: Math.round(car.baseStats.topSpeed * (1 + eng * 0.24)),
    accel: car.baseStats.accel * (1 + eng * 0.28),
    steering: car.baseStats.steering * (1 + str * 0.24),
    brakes: car.baseStats.brakes * (1 + brk * 0.3),
    nitrous: car.baseStats.nitrous * (1 + nos * 0.35),
    grip: car.baseStats.grip * (1 + str * 0.22),
  };
}

export function createDefaultGuestProfile(racerName = 'Racer'): PlayerProfile {
  const upgrades: Record<string, CarUpgrades> = {};
  const customizations: Record<string, CarCustomization> = {};
  for (const car of CARS) {
    upgrades[car.id] = createDefaultUpgrades();
    customizations[car.id] = createDefaultCustomization(car.id);
  }
  return {
    uid: `guest_${Math.random().toString(36).slice(2, 10)}`,
    racerName,
    credits: 4500, // Generous starting CR so players can try upgrades or save for Valkyrie RS!
    xp: 0,
    wins: 0,
    racesPlayed: 0,
    totalDriftScore: 0,
    activeCarId: 'apex_gtr',
    ownedCars: ['apex_gtr'],
    upgrades,
    customizations,
    controls: { ...DEFAULT_CONTROLS },
    transmission: 'auto',
    steeringSensitivity: 1.0,
    volume: 0.65,
    muted: false,
    cameraMode: 'chase',
    isGuest: true,
  };
}

export function formatKeyCode(code: string): string {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Space: 'Space',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt',
    AltRight: 'R-Alt',
    Enter: 'Enter',
  };
  return map[code] ?? code;
}

export function formatRaceTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '00:00.00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function getLevelFromXp(xp: number): { level: number; progress: number; nextLevelXp: number } {
  const safeXp = Math.max(0, xp);
  const level = Math.floor(safeXp / 500) + 1;
  const remainder = safeXp % 500;
  return { level, progress: remainder / 500, nextLevelXp: 500 };
}

export function getUpgradeCost(currentLevel: number): number | null {
  if (currentLevel >= 5) return null;
  return UPGRADE_COSTS[currentLevel] ?? 5200;
}

export function getRewardForPlacement(placement: number, laps: number, driftScore: number, playerCount: number): { credits: number; xp: number } {
  const baseTable = [1800, 1250, 900, 650, 480, 360];
  const base = baseTable[Math.min(Math.max(placement - 1, 0), baseTable.length - 1)];
  const lapMult = 0.75 + laps * 0.28;
  const gridBonus = Math.min(playerCount, 6) * 60;
  const driftBonus = Math.min(Math.floor(driftScore * 0.12), 1400);
  const credits = Math.round(base * lapMult + gridBonus + driftBonus);
  const xp = Math.round((260 - Math.min(placement - 1, 5) * 32) * (0.8 + laps * 0.18) + Math.min(driftScore * 0.03, 180));
  return { credits, xp };
}

// ---------- Multiplayer Protocol Types ----------

export type LobbyStatus = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface LobbyPlayerSummary {
  id: string;
  name: string;
  carId: string;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  ready: boolean;
  isBot: boolean;
  rp?: number;
  placement?: number;
  finishTimeMs?: number;
  bestLapMs?: number;
  driftScore?: number;
  lap?: number;
  rewardCredits?: number;
  rewardXp?: number;
}

export interface LobbySummary {
  id: string;
  name: string;
  partyCode: string;
  isPrivate: boolean;
  mapId: MapId;
  weather: WeatherId;
  timeOfDay: TimeOfDayId;
  laps: number;
  maxPlayers: number;
  status: LobbyStatus;
  hostId: string;
  playerCount: number;
  humanCount: number;
  fillBots: boolean;
  avgRp?: number;
}

export interface LobbyState extends LobbySummary {
  players: LobbyPlayerSummary[];
  countdownRemaining: number;
  raceElapsedMs: number;
  chat: ChatMessage[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface RacerTelemetry {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  steer: number;
  drifting: boolean;
  nitrous: boolean;
  braking: boolean;
  lap: number;
  progress: number; // total laps + fraction
  driftScore: number;
  finished: boolean;
}

export interface LeaderboardEntry {
  id: string;
  userId: string;
  racerName: string;
  carId: string;
  mapId: MapId;
  bestLapMs: number;
  totalTimeMs: number;
  driftScore: number;
  wins: number;
  rating: number;
  updatedAt?: unknown;
}
