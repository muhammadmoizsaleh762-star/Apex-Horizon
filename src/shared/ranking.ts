export type RankTierId = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'apex';

export interface RankTierSpec {
  id: RankTierId;
  label: string;
  minRp: number;
  maxRp: number | null;
  color: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
  /** Bot speed factor range as fraction of base race pace (fairer, slower than before). */
  botSpeedMin: number;
  botSpeedSpan: number;
  /** Multiplier when bot fires nitrous on straightaways. */
  botNitroMult: number;
  /** Extra braking factor in corners (higher = slower in corners). */
  botCornerBrake: number;
}

export const RANK_TIERS: RankTierSpec[] = [
  {
    id: 'bronze',
    label: 'Bronze',
    minRp: 0,
    maxRp: 299,
    color: '#cd7f32',
    textClass: 'text-orange-300',
    bgClass: 'bg-orange-500/15',
    borderClass: 'border-orange-400/45',
    botSpeedMin: 0.64,
    botSpeedSpan: 0.1,
    botNitroMult: 1.04,
    botCornerBrake: 0.42,
  },
  {
    id: 'silver',
    label: 'Silver',
    minRp: 300,
    maxRp: 699,
    color: '#cbd5e1',
    textClass: 'text-slate-200',
    bgClass: 'bg-slate-400/15',
    borderClass: 'border-slate-300/45',
    botSpeedMin: 0.69,
    botSpeedSpan: 0.1,
    botNitroMult: 1.06,
    botCornerBrake: 0.37,
  },
  {
    id: 'gold',
    label: 'Gold',
    minRp: 700,
    maxRp: 1199,
    color: '#fbbf24',
    textClass: 'text-amber-300',
    bgClass: 'bg-amber-500/15',
    borderClass: 'border-amber-400/50',
    botSpeedMin: 0.74,
    botSpeedSpan: 0.1,
    botNitroMult: 1.07,
    botCornerBrake: 0.33,
  },
  {
    id: 'platinum',
    label: 'Platinum',
    minRp: 1200,
    maxRp: 1799,
    color: '#22d3ee',
    textClass: 'text-cyan-300',
    bgClass: 'bg-cyan-500/15',
    borderClass: 'border-cyan-400/50',
    botSpeedMin: 0.78,
    botSpeedSpan: 0.1,
    botNitroMult: 1.08,
    botCornerBrake: 0.3,
  },
  {
    id: 'diamond',
    label: 'Diamond',
    minRp: 1800,
    maxRp: 2499,
    color: '#a78bfa',
    textClass: 'text-violet-300',
    bgClass: 'bg-violet-500/15',
    borderClass: 'border-violet-400/50',
    botSpeedMin: 0.82,
    botSpeedSpan: 0.09,
    botNitroMult: 1.09,
    botCornerBrake: 0.27,
  },
  {
    id: 'apex',
    label: 'Apex',
    minRp: 2500,
    maxRp: null,
    color: '#f43f5e',
    textClass: 'text-rose-300',
    bgClass: 'bg-rose-500/20',
    borderClass: 'border-rose-400/55',
    botSpeedMin: 0.85,
    botSpeedSpan: 0.09,
    botNitroMult: 1.1,
    botCornerBrake: 0.24,
  },
];

export interface RankInfo {
  tier: RankTierSpec;
  tierIndex: number;
  rp: number;
  nextTier: RankTierSpec | null;
  progress: number; // 0..1 toward next tier
}

export function getTierFromRp(rawRp: number): RankInfo {
  const rp = Math.max(0, Math.round(Number.isFinite(rawRp) ? rawRp : 0));
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (rp >= RANK_TIERS[i].minRp) idx = i;
  }
  const tier = RANK_TIERS[idx];
  const nextTier = RANK_TIERS[idx + 1] ?? null;
  const progress = nextTier
    ? Math.max(0, Math.min(1, (rp - tier.minRp) / Math.max(1, nextTier.minRp - tier.minRp)))
    : 1;
  return { tier, tierIndex: idx, rp, nextTier, progress };
}

export function deriveRpFromCareerStats(stats: {
  wins: number;
  racesPlayed: number;
  totalDriftScore: number;
}): number {
  const wins = Math.max(0, stats.wins || 0);
  const races = Math.max(0, stats.racesPlayed || 0);
  const drift = Math.max(0, stats.totalDriftScore || 0);
  const podiumOrFinish = Math.max(0, races - wins);
  return Math.max(0, Math.round(wins * 65 + podiumOrFinish * 18 + Math.min(drift * 0.012, 1600)));
}

export function computeRpDelta(params: {
  placement: number;
  totalPlayers: number;
  driftScore: number;
  currentRp: number;
}): number {
  const total = Math.max(2, params.totalPlayers);
  const pos = Math.max(1, Math.min(total, params.placement));
  const baseTable = [48, 30, 18, 4, -8, -16];
  let base = baseTable[Math.min(pos - 1, baseTable.length - 1)];

  // Slight protection in Bronze so new racers progress smoothly
  const tierIdx = getTierFromRp(params.currentRp).tierIndex;
  if (tierIdx === 0 && base < 0) base = 0;
  if (tierIdx >= 4 && base > 0) base = Math.round(base * 0.88);

  const driftBonus = Math.min(14, Math.floor(Math.max(0, params.driftScore) / 450));
  return base + driftBonus;
}

export function isTierCompatible(playerRp: number, lobbyAvgRp: number, maxTierGap = 1): boolean {
  const a = getTierFromRp(playerRp).tierIndex;
  const b = getTierFromRp(lobbyAvgRp).tierIndex;
  return Math.abs(a - b) <= maxTierGap;
}

export function getBotSpeedFactorForTier(tier: RankTierSpec, botIndex: number): number {
  const frac = ((botIndex % 4) + 0.5) / 4;
  return Number((tier.botSpeedMin + frac * tier.botSpeedSpan).toFixed(3));
}
