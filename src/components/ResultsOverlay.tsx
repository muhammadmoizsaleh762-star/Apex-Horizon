import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Camera,
  Clock,
  Crown,
  Download,
  Flame,
  Home,
  LogIn,
  Medal,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trophy,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import firstPlaceVictoryPhoto from '../assets/images/first_place_victory_1798479898849.jpg';
import {
  formatRaceTime,
  getCarById,
  getMapById,
  type LeaderboardEntry,
  type LobbyPlayerSummary,
  type MapId,
} from '../shared/gameData';
import { getTierFromRp } from '../shared/ranking';
import { fetchLeaderboard } from '../lib/profileService';

interface ResultsOverlayProps {
  placement: number;
  finishTimeMs: number;
  bestLapMs: number;
  driftScore: number;
  rewardCredits: number;
  rewardXp: number;
  mapId: MapId;
  laps: number;
  standings: LobbyPlayerSummary[];
  selfId: string;
  isHost: boolean;
  isOffline?: boolean;
  isGuest?: boolean;
  rpDelta?: number;
  currentRp?: number;
  victoryPhotoUrl?: string | null;
  onOpenAuth?: () => void;
  onRematch: () => void;
  onMainMenu: () => void;
  onOpenControls: () => void;
  onReturnLobby: () => void;
  onOpenGarage: () => void;
}

function getOrdinal(n: number): string {
  if (n === 1) return '1ST';
  if (n === 2) return '2ND';
  if (n === 3) return '3RD';
  return `${n}TH`;
}

function getPlacementTheme(pos: number) {
  if (pos === 1) {
    return {
      headline: 'VICTORY',
      sub: 'CHAMPION OF THE CIRCUIT',
      eyebrow: 'GOLD TROPHY',
      rankGradient: 'linear-gradient(180deg, #fff7d6 0%, #fbbf24 48%, #b45309 100%)',
      accentText: 'text-amber-300',
      accentBorder: 'border-amber-400/60',
      frameShadow: '0 28px 90px rgba(0,0,0,0.88), 0 0 60px rgba(245,158,11,0.2)',
      topBar: 'linear-gradient(90deg, #b45309 0%, #fde68a 35%, #f59e0b 65%, #ffffff 85%, #d97706 100%)',
      bannerBg:
        'radial-gradient(ellipse 80% 95% at 80% 10%, rgba(251,191,36,0.38) 0%, rgba(180,83,9,0.22) 38%, rgba(9,13,19,0.96) 78%)',
      sunburstColor: 'rgba(251,191,36,0.18)',
      crestOuter: 'linear-gradient(135deg, #fff7d6 0%, #f59e0b 50%, #92400e 100%)',
      crestInner: 'linear-gradient(180deg, #451a03 0%, #1c0f02 100%)',
      crestIcon: 'text-amber-300',
      chipBg: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
      rayTint: 'rgba(251,191,36,0.2)',
      Icon: Crown,
    };
  }
  if (pos === 2) {
    return {
      headline: 'PODIUM FINISH',
      sub: 'SILVER MEDALIST',
      eyebrow: 'RUNNER UP',
      rankGradient: 'linear-gradient(180deg, #ffffff 0%, #e2e8f0 50%, #64748b 100%)',
      accentText: 'text-slate-200',
      accentBorder: 'border-slate-300/50',
      frameShadow: '0 28px 90px rgba(0,0,0,0.88), 0 0 50px rgba(148,163,184,0.18)',
      topBar: 'linear-gradient(90deg, #475569 0%, #f8fafc 40%, #94a3b8 70%, #e2e8f0 100%)',
      bannerBg:
        'radial-gradient(ellipse 80% 95% at 80% 10%, rgba(226,232,240,0.3) 0%, rgba(71,85,105,0.22) 38%, rgba(9,13,19,0.96) 78%)',
      sunburstColor: 'rgba(226,232,240,0.14)',
      crestOuter: 'linear-gradient(135deg, #ffffff 0%, #cbd5e1 50%, #475569 100%)',
      crestInner: 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)',
      crestIcon: 'text-slate-100',
      chipBg: 'bg-slate-400/20 border-slate-300/45 text-slate-100',
      rayTint: 'rgba(203,213,225,0.16)',
      Icon: Medal,
    };
  }
  if (pos === 3) {
    return {
      headline: 'PODIUM FINISH',
      sub: 'BRONZE MEDALIST',
      eyebrow: 'TOP THREE',
      rankGradient: 'linear-gradient(180deg, #ffedd5 0%, #fb923c 50%, #9a3412 100%)',
      accentText: 'text-orange-300',
      accentBorder: 'border-orange-400/50',
      frameShadow: '0 28px 90px rgba(0,0,0,0.88), 0 0 50px rgba(234,88,12,0.18)',
      topBar: 'linear-gradient(90deg, #9a3412 0%, #fdba74 42%, #ea580c 72%, #ffedd5 100%)',
      bannerBg:
        'radial-gradient(ellipse 80% 95% at 80% 10%, rgba(251,146,60,0.32) 0%, rgba(154,52,18,0.22) 38%, rgba(9,13,19,0.96) 78%)',
      sunburstColor: 'rgba(251,146,60,0.15)',
      crestOuter: 'linear-gradient(135deg, #ffedd5 0%, #f97316 50%, #7c2d12 100%)',
      crestInner: 'linear-gradient(180deg, #431407 0%, #1c0a04 100%)',
      crestIcon: 'text-orange-300',
      chipBg: 'bg-orange-500/20 border-orange-400/45 text-orange-200',
      rayTint: 'rgba(251,146,60,0.16)',
      Icon: Medal,
    };
  }
  return {
    headline: 'RACE COMPLETE',
    sub: 'CHECKERED FLAG',
    eyebrow: 'CLASSIFIED',
    rankGradient: 'linear-gradient(180deg, #ecfeff 0%, #22d3ee 50%, #0e7490 100%)',
    accentText: 'text-cyan-300',
    accentBorder: 'border-cyan-400/40',
    frameShadow: '0 28px 90px rgba(0,0,0,0.88), 0 0 46px rgba(6,182,212,0.14)',
    topBar: 'linear-gradient(90deg, #0e7490 0%, #67e8f9 45%, #06b6d4 75%, #cffafe 100%)',
    bannerBg:
      'radial-gradient(ellipse 80% 95% at 80% 10%, rgba(34,211,238,0.24) 0%, rgba(14,116,144,0.18) 38%, rgba(9,13,19,0.96) 78%)',
    sunburstColor: 'rgba(34,211,238,0.12)',
    crestOuter: 'linear-gradient(135deg, #cffafe 0%, #06b6d4 50%, #164e63 100%)',
    crestInner: 'linear-gradient(180deg, #083344 0%, #041923 100%)',
    crestIcon: 'text-cyan-300',
    chipBg: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200',
    rayTint: 'rgba(34,211,238,0.12)',
    Icon: Award,
  };
}

export function ResultsOverlay({
  placement,
  finishTimeMs,
  bestLapMs,
  driftScore,
  rewardCredits,
  rewardXp,
  mapId,
  laps,
  standings,
  selfId,
  isHost,
  isOffline = false,
  isGuest = true,
  rpDelta,
  currentRp = 0,
  victoryPhotoUrl = null,
  onOpenAuth,
  onRematch,
  onMainMenu,
  onOpenControls,
  onReturnLobby,
  onOpenGarage,
}: ResultsOverlayProps) {
  const rankInfo = getTierFromRp(currentRp);
  const [view, setView] = useState<'race' | 'global'>('race');
  const [globalRows, setGlobalRows] = useState<LeaderboardEntry[]>([]);
  const [loadingGlobal, setLoadingGlobal] = useState(false);

  const sorted = useMemo(
    () => [...standings].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99)),
    [standings],
  );
  const mapSpec = getMapById(mapId);
  const theme = getPlacementTheme(placement);
  const HeroIcon = theme.Icon;

  const confettiPieces = useMemo(() => {
    if (placement > 3) return [];
    const colors =
      placement === 1
        ? ['#fbbf24', '#fde68a', '#f59e0b', '#38bdf8', '#ffffff', '#fb7185']
        : placement === 2
          ? ['#f8fafc', '#cbd5e1', '#94a3b8', '#38bdf8']
          : ['#fb923c', '#fdba74', '#f59e0b', '#e2e8f0'];
    return Array.from({ length: 34 }, (_, i) => ({
      id: i,
      left: `${2 + ((i * 2.95) % 95)}%`,
      delay: `${(i % 9) * 0.24}s`,
      duration: `${2.8 + (i % 5) * 0.48}s`,
      color: colors[i % colors.length],
      width: 6 + (i % 4) * 2.5,
      height: i % 3 === 0 ? 12 : 5 + (i % 3) * 2,
    }));
  }, [placement]);

  useEffect(() => {
    let active = true;
    setLoadingGlobal(true);
    fetchLeaderboard(mapId)
      .then((rows) => {
        if (active) setGlobalRows(rows);
      })
      .catch(() => {
        if (active) setGlobalRows([]);
      })
      .finally(() => {
        if (active) setLoadingGlobal(false);
      });
    return () => {
      active = false;
    };
  }, [mapId]);

  const p1 = sorted[0];
  const p2 = sorted[1];
  const p3 = sorted[2];
  const podiumOrder = [
    {
      data: p2,
      rank: 2,
      heightClass: placement === 1 ? 'h-12 sm:h-14' : 'h-16 sm:h-[72px]',
      barStyle: 'linear-gradient(180deg, rgba(226,232,240,0.28) 0%, rgba(71,85,105,0.22) 100%)',
      lipColor: '#e2e8f0',
      borderClass: 'border-slate-300/45',
      labelColor: 'text-slate-100',
      spotlight: 'linear-gradient(180deg, rgba(226,232,240,0.16) 0%, transparent 100%)',
      delay: '0.16s',
    },
    {
      data: p1,
      rank: 1,
      heightClass: placement === 1 ? 'h-[68px] sm:h-[78px]' : 'h-24 sm:h-[104px]',
      barStyle: 'linear-gradient(180deg, rgba(251,191,36,0.36) 0%, rgba(146,64,14,0.28) 100%)',
      lipColor: '#fde68a',
      borderClass: 'border-amber-400/70',
      labelColor: 'text-amber-300',
      spotlight: 'linear-gradient(180deg, rgba(251,191,36,0.28) 0%, transparent 100%)',
      delay: '0.06s',
    },
    {
      data: p3,
      rank: 3,
      heightClass: placement === 1 ? 'h-10 sm:h-12' : 'h-12 sm:h-[58px]',
      barStyle: 'linear-gradient(180deg, rgba(251,146,60,0.3) 0%, rgba(124,45,18,0.24) 100%)',
      lipColor: '#fdba74',
      borderClass: 'border-orange-400/50',
      labelColor: 'text-orange-200',
      spotlight: 'linear-gradient(180deg, rgba(251,146,60,0.16) 0%, transparent 100%)',
      delay: '0.24s',
    },
  ];

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-4 bg-black/75 overflow-hidden">
      {/* Celebratory Podium Confetti Burst */}
      {confettiPieces.length > 0 && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          {confettiPieces.map((c) => (
            <span
              key={c.id}
              className="animate-confetti absolute -top-5 rounded-[1px]"
              style={{
                left: c.left,
                width: `${c.width}px`,
                height: `${c.height}px`,
                backgroundColor: c.color,
                animationDelay: c.delay,
                animationDuration: c.duration,
                boxShadow: `0 0 8px ${c.color}66`,
              }}
            />
          ))}
        </div>
      )}

      <div
        className={`hud-panel ${theme.accentBorder} rounded-2xl max-w-[740px] w-full max-h-[93vh] flex flex-col overflow-hidden relative`}
        style={{ boxShadow: theme.frameShadow }}
      >
        {/* Top Metallic Racing Accent Strip */}
        <div className="h-1.5 w-full shrink-0" style={{ background: theme.topBar }} />

        {/* Scrollable Body (Hero + Photo + Podium + Telemetry + Standings) so footer actions are NEVER clipped */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll flex flex-col">
        {/* AESTHETIC CHAMPIONSHIP WINNING HERO BANNER */}
        <div
          className={`px-4 sm:px-7 ${placement === 1 ? 'pt-3 pb-2.5' : 'pt-4 pb-3.5'} border-b border-white/10 shrink-0 relative overflow-hidden`}
          style={{ background: theme.bannerBg }}
        >
          {/* Checkered flag diagonal watermark */}
          <div
            className="checkered-flag-pattern absolute inset-y-0 right-0 w-3/5 pointer-events-none opacity-45"
            style={{
              maskImage: 'linear-gradient(110deg, transparent 8%, rgba(0,0,0,0.85) 100%)',
              WebkitMaskImage: 'linear-gradient(110deg, transparent 8%, rgba(0,0,0,0.85) 100%)',
            }}
          />

          {/* Subtle rotating sunburst rays behind the trophy crest */}
          <div
            className="animate-sunburst absolute -right-24 -top-28 w-80 h-80 pointer-events-none rounded-full"
            style={{
              background: `repeating-conic-gradient(from 0deg, ${theme.sunburstColor} 0deg 14deg, transparent 14deg 30deg)`,
              maskImage: 'radial-gradient(circle, rgba(0,0,0,0.95) 0%, transparent 70%)',
              WebkitMaskImage: 'radial-gradient(circle, rgba(0,0,0,0.95) 0%, transparent 70%)',
            }}
          />

          {/* Sweeping metallic light gleam */}
          <div
            className="animate-banner-sheen absolute inset-y-0 left-0 w-1/3 pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.13) 50%, transparent 100%)',
            }}
          />

          {/* Banner Title & Trophy Crest */}
          <div className="relative z-10 flex items-center justify-between gap-4 animate-crest-pop">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-sm border text-[10px] font-bold uppercase tracking-[0.18em] ${theme.chipBg}`}
                >
                  <Sparkles className="w-3 h-3" />
                  {theme.eyebrow}
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-300 truncate">
                  {mapSpec.name} · {laps} {laps === 1 ? 'Lap' : 'Laps'}
                </span>
              </div>

              <div className="flex items-baseline gap-3 sm:gap-4 flex-wrap">
                <span
                  className="font-display text-6xl sm:text-7xl font-bold italic leading-[0.88] tracking-tight pr-1 drop-shadow-[0_6px_18px_rgba(0,0,0,0.75)]"
                  style={{
                    backgroundImage: theme.rankGradient,
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                  }}
                >
                  {getOrdinal(placement)}
                </span>
                <div className="leading-none">
                  <div className="font-display text-2xl sm:text-4xl font-bold italic text-white tracking-[0.06em] drop-shadow-[0_4px_12px_rgba(0,0,0,0.7)]">
                    {theme.headline}
                  </div>
                  <div className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.26em] mt-1 ${theme.accentText}`}>
                    {theme.sub}
                  </div>
                </div>
              </div>
            </div>

            {/* Beveled Hexagonal Championship Crest Medallion */}
            <div className="relative shrink-0">
              <div
                className="hex-crest w-20 h-[86px] sm:w-[88px] sm:h-[96px] flex items-center justify-center shadow-2xl"
                style={{ background: theme.crestOuter }}
              >
                <div
                  className="hex-crest w-[70px] h-[76px] sm:w-[76px] sm:h-[84px] flex flex-col items-center justify-center"
                  style={{ background: theme.crestInner }}
                >
                  <HeroIcon className={`w-8 h-8 sm:w-9 sm:h-9 ${theme.crestIcon}`} />
                  <span className={`font-mono-num text-[10px] font-bold tracking-widest mt-0.5 ${theme.crestIcon}`}>
                    #{placement}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* EXCLUSIVE 1ST PLACE LIVE CAPTURED FINISH-LINE PHOTO */}
          {placement === 1 && (
            <div className="relative z-10 mt-3 -rotate-[0.45deg] rounded-lg p-1 bg-gradient-to-br from-amber-100/90 via-amber-300/70 to-amber-700/80 shadow-[0_14px_34px_rgba(0,0,0,0.72),0_0_24px_rgba(251,191,36,0.22)]">
              <div className="relative overflow-hidden rounded-[5px] h-32 sm:h-40 bg-black">
                <img
                  src={victoryPhotoUrl || firstPlaceVictoryPhoto}
                  alt="1st place live finish-line snapshot"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center"
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, transparent 45%, rgba(0,0,0,0.72) 100%)',
                  }}
                />
                <div className="absolute left-2.5 bottom-2 flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/75 border border-amber-300/45 text-[10px] font-mono-num font-bold uppercase tracking-wider text-amber-200">
                  <Camera className="w-3 h-3 text-amber-300" />
                  {victoryPhotoUrl ? 'Live Finish Photo · P1' : 'Finish Photo · P1'}
                </div>
                <div className="absolute right-2.5 bottom-2 flex items-center gap-2">
                  <span className="text-[10px] font-mono-num font-semibold text-white/90 drop-shadow hidden sm:inline">
                    {mapSpec.name} · {formatRaceTime(finishTimeMs)}
                  </span>
                  {victoryPhotoUrl && (
                    <a
                      href={victoryPhotoUrl}
                      download={`apex-horizon-p1-${mapId}.jpg`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold cursor-pointer transition-colors"
                      title="Save Finish Photo"
                    >
                      <Download className="w-3 h-3" />
                      Save
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Dramatic Checkered Accent Divider */}
          <div className={`relative z-10 ${placement === 1 ? 'mt-3 mb-1' : 'mt-4 mb-2'} h-[1px] w-full bg-gradient-to-r from-white/30 via-white/10 to-transparent`} />

          {/* Visual 3D-Feel Stepped Podium Stage */}
          <div className={`relative z-10 grid grid-cols-3 gap-2.5 sm:gap-3.5 items-end ${placement === 1 ? 'pt-2' : 'pt-3'}`}>
            {podiumOrder.map((slot) => {
              const isSelf = slot.data?.id === selfId;
              return (
                <div
                  key={slot.rank}
                  className="flex flex-col items-center text-center min-w-0 relative"
                >
                  {/* Overhead spotlight beam */}
                  <div
                    className="absolute inset-x-1 -top-4 bottom-0 pointer-events-none"
                    style={{
                      background: slot.spotlight,
                      clipPath: 'polygon(28% 0%, 72% 0%, 100% 100%, 0% 100%)',
                    }}
                  />

                  {slot.data ? (
                    <div className="relative z-10 mb-2 w-full px-1 space-y-0.5">
                      <div className="flex items-center justify-center gap-1">
                        {slot.rank === 1 && <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                        <span className={`text-xs font-bold truncate ${isSelf ? 'text-amber-300' : 'text-white'}`}>
                          {slot.data.name}
                        </span>
                      </div>
                      {isSelf && (
                        <div className="inline-block px-1.5 py-[1px] rounded bg-amber-500/25 border border-amber-400/50 text-[9px] font-bold uppercase tracking-wider text-amber-200">
                          You
                        </div>
                      )}
                      <div className="text-[10px] text-slate-300/90 font-mono-num truncate">
                        {slot.data.finishTimeMs
                          ? formatRaceTime(slot.data.finishTimeMs)
                          : getCarById(slot.data.carId).name}
                      </div>
                    </div>
                  ) : (
                    <div className="mb-2 text-[10px] text-slate-500">—</div>
                  )}

                  <div
                    className={`animate-podium-rise relative w-full ${slot.heightClass} ${slot.borderClass} border border-b-0 rounded-t-md flex flex-col items-center justify-center overflow-hidden shadow-inner`}
                    style={{ background: slot.barStyle, animationDelay: slot.delay }}
                  >
                    {/* Glowing metallic top rim */}
                    <div
                      className="absolute top-0 inset-x-0 h-[3px]"
                      style={{
                        backgroundColor: slot.lipColor,
                        boxShadow: `0 0 12px ${slot.lipColor}`,
                      }}
                    />
                    <span className={`font-display italic text-2xl sm:text-3xl font-bold leading-none ${slot.labelColor}`}>
                      {getOrdinal(slot.rank)}
                    </span>
                    <span className="text-[9px] uppercase tracking-[0.2em] text-white/60 mt-1">
                      {slot.rank === 1 ? 'Champion' : slot.rank === 2 ? 'Silver' : 'Bronze'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Carbon-Brushed Performance & Reward Telemetry Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 px-4 sm:px-5 py-3.5 border-b border-white/10 bg-[#06090e] shrink-0">
          <div className="rounded-lg bg-white/[0.035] border border-white/[0.09] px-3 py-2.5 relative overflow-hidden">
            <div className="h-[2px] inset-x-0 top-0 absolute bg-cyan-400/70" />
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Clock className="w-3 h-3 text-cyan-400" />
              Your Time
            </div>
            <div className="font-mono-num text-sm sm:text-base font-bold text-white mt-1">
              {formatRaceTime(finishTimeMs)}
            </div>
          </div>

          <div className="rounded-lg bg-white/[0.035] border border-white/[0.09] px-3 py-2.5 relative overflow-hidden">
            <div className="h-[2px] inset-x-0 top-0 absolute bg-slate-300/70" />
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Timer className="w-3 h-3 text-slate-200" />
              Best Lap
            </div>
            <div className="font-mono-num text-sm sm:text-base font-bold text-white mt-1">
              {formatRaceTime(bestLapMs)}
            </div>
          </div>

          <div className="rounded-lg bg-white/[0.035] border border-white/[0.09] px-3 py-2.5 relative overflow-hidden">
            <div className="h-[2px] inset-x-0 top-0 absolute bg-amber-400/80" />
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Flame className="w-3 h-3 text-amber-400" />
              Drift Score
            </div>
            <div className="font-mono-num text-sm sm:text-base font-bold text-amber-300 mt-1">
              {driftScore.toLocaleString()}
            </div>
          </div>

          <div className="rounded-lg bg-emerald-500/[0.08] border border-emerald-400/30 px-3 py-2.5 relative overflow-hidden">
            <div className="h-[2px] inset-x-0 top-0 absolute bg-emerald-400" />
            <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90">
              <span className="flex items-center gap-1">
                <Zap className="w-3 h-3 text-emerald-400" />
                Rewards
              </span>
              {typeof rpDelta === 'number' && (
                <span className={`font-mono-num font-bold ${rpDelta >= 0 ? 'text-cyan-300' : 'text-rose-300'}`}>
                  {rpDelta >= 0 ? `+${rpDelta}` : rpDelta} RP
                </span>
              )}
            </div>
            <div className="font-mono-num text-sm sm:text-base font-bold text-emerald-300 mt-1 leading-tight">
              +{rewardCredits.toLocaleString()} CR
              <span className="block text-[10px] font-semibold text-emerald-200/80">
                +{rewardXp} XP · {rankInfo.tier.label}
              </span>
            </div>
          </div>
        </div>

        {/* Leaderboard View Toggle */}
        <div className="flex border-b border-white/10 bg-black/30 shrink-0">
          <button
            onClick={() => setView('race')}
            className={`flex-1 py-2.5 text-xs font-semibold border-b-2 cursor-pointer transition-colors ${
              view === 'race' ? 'border-amber-400 text-amber-300' : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            Race Standings ({sorted.length})
          </button>
          <button
            onClick={() => setView('global')}
            className={`flex-1 py-2.5 text-xs font-semibold border-b-2 cursor-pointer transition-colors flex items-center justify-center gap-1.5 ${
              view === 'global' ? 'border-amber-400 text-amber-300' : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            {mapSpec.name} Global Rankings
          </button>
        </div>

        {/* Leaderboard Body */}
        <div className="p-4 sm:p-5">
          {view === 'race' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-slate-400 border-b border-white/10">
                  <th className="pb-2 pr-2 font-medium">Pos</th>
                  <th className="pb-2 pr-2 font-medium">Racer</th>
                  <th className="pb-2 pr-2 font-medium hidden sm:table-cell">Car</th>
                  <th className="pb-2 pr-2 font-medium text-right">Laps</th>
                  <th className="pb-2 pr-2 font-medium text-right hidden sm:table-cell">Best Lap</th>
                  <th className="pb-2 pr-2 font-medium text-right">Drift</th>
                  <th className="pb-2 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, idx) => {
                  const rank = p.placement ?? idx + 1;
                  const isSelf = p.id === selfId;
                  return (
                    <tr
                      key={p.id}
                      className={`border-b border-white/[0.06] ${
                        isSelf ? 'bg-amber-500/15 text-white' : 'text-slate-300'
                      }`}
                    >
                      <td
                        className={`py-2.5 pr-2 font-mono-num font-bold ${
                          rank === 1
                            ? 'text-amber-400'
                            : rank === 2
                              ? 'text-slate-200'
                              : rank === 3
                                ? 'text-orange-300'
                                : 'text-slate-400'
                        }`}
                      >
                        P{rank}
                      </td>
                      <td className="py-2.5 pr-2 font-semibold truncate max-w-[140px]">
                        {p.name}
                        <span className="text-[11px] font-normal text-slate-400 ml-1.5">
                          {p.isBot ? 'Bot' : isSelf ? 'You' : 'Player'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-2 text-slate-400 hidden sm:table-cell truncate max-w-[110px]">
                        {getCarById(p.carId).name}
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono-num">
                        {p.placement ? `${laps}/${laps}` : `${p.lap ?? 1}/${laps}`}
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono-num hidden sm:table-cell">
                        {p.bestLapMs ? formatRaceTime(p.bestLapMs) : '--:--.--'}
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono-num text-amber-300">
                        {(p.driftScore ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right font-mono-num font-semibold">
                        {p.finishTimeMs ? formatRaceTime(p.finishTimeMs) : 'Finishing...'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : loadingGlobal ? (
            <div className="text-center py-8 text-xs text-slate-400">Loading global track standings...</div>
          ) : globalRows.length === 0 ? (
            <div className="text-center py-7 space-y-2.5">
              <div className="font-display text-base text-slate-200">No global times recorded yet</div>
              <p className="text-xs text-slate-400 max-w-xs mx-auto">
                Create an account or sign in to save your race history and claim the top global spot.
              </p>
              {isGuest && onOpenAuth && (
                <button
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign In / Create Account
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-slate-400 border-b border-white/10">
                  <th className="pb-2 pr-2 font-medium">#</th>
                  <th className="pb-2 pr-2 font-medium">Racer</th>
                  <th className="pb-2 pr-2 font-medium">Car</th>
                  <th className="pb-2 pr-2 font-medium text-right">Best Lap</th>
                  <th className="pb-2 pr-2 font-medium text-right">Drift</th>
                  <th className="pb-2 font-medium text-right">Rating</th>
                </tr>
              </thead>
              <tbody>
                {globalRows.map((row, idx) => (
                  <tr key={row.id} className="border-b border-white/[0.06] text-slate-200">
                    <td className={`py-2.5 pr-2 font-mono-num font-bold ${idx === 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                      {idx + 1}
                    </td>
                    <td className="py-2.5 pr-2 font-semibold text-white truncate max-w-[130px]">{row.racerName}</td>
                    <td className="py-2.5 pr-2 text-slate-400 truncate max-w-[110px]">{getCarById(row.carId).name}</td>
                    <td className="py-2.5 pr-2 text-right font-mono-num">{formatRaceTime(row.bestLapMs)}</td>
                    <td className="py-2.5 pr-2 text-right font-mono-num text-amber-300">{row.driftScore.toLocaleString()}</td>
                    <td className="py-2.5 text-right font-mono-num font-semibold text-cyan-300">{row.rating.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        </div>

        {/* Pinned Footer Actions — Always Visible on Every Screen Size */}
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 border-t border-white/15 flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 bg-[#080c12]/95">
          <button
            type="button"
            onClick={onRematch}
            className="flex-1 min-w-[96px] py-2 sm:py-2.5 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold tracking-wide text-xs sm:text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors shadow-[0_0_20px_rgba(245,158,11,0.28)]"
          >
            <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            Rematch
          </button>
          <button
            type="button"
            onClick={onMainMenu}
            className="flex-1 min-w-[96px] py-2 sm:py-2.5 px-2.5 bg-white/10 hover:bg-white/20 border border-white/10 text-white font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Home className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-amber-300" />
            Main Menu
          </button>
          <button
            type="button"
            onClick={onOpenControls}
            className="py-2 sm:py-2.5 px-2.5 sm:px-3 bg-white/10 hover:bg-white/20 border border-white/10 text-white font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-cyan-300" />
            Controls
          </button>
          <button
            type="button"
            onClick={onOpenGarage}
            className="py-2 sm:py-2.5 px-2.5 sm:px-3 bg-white/10 hover:bg-white/20 border border-white/10 text-white font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Wrench className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-slate-200" />
            Garage
          </button>
          {!isOffline && (
            <button
              type="button"
              onClick={onReturnLobby}
              className="py-2 sm:py-2.5 px-2.5 sm:px-3 bg-white/[0.06] hover:bg-white/15 border border-white/10 text-slate-200 font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-slate-300" />
              {isHost ? 'Lobby' : 'Lobbies'}
            </button>
          )}
          {isGuest && onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="py-2 sm:py-2.5 px-2.5 sm:px-3 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 text-cyan-200 font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              title="Save Progress"
            >
              <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              Save
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
