import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gauge,
  LogOut,
  MessageSquare,
  RotateCcw,
  Send,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatKeyCode,
  formatRaceTime,
  type CameraMode,
  type ChatMessage,
  type ControlBindings,
} from '../shared/gameData';
import type { HudTelemetrySnapshot } from '../game/racingEngine';
import { detectMobileOrTablet, resolveTouchThrottle } from '../game/deviceDetect';

type TouchAction = 'throttle' | 'brake' | 'left' | 'right' | 'drift' | 'nitrous';

interface RaceHudProps {
  hud: HudTelemetrySnapshot | null;
  countdown: number | null;
  chat: ChatMessage[];
  chatOpen: boolean;
  onToggleChat: (open: boolean) => void;
  onSendChat: (text: string) => void;
  cameraMode: CameraMode;
  onCycleCamera: () => void;
  onRespawn: () => void;
  onLeave: () => void;
  muted: boolean;
  onToggleMute: () => void;
  controls: ControlBindings;
  transmission: 'auto' | 'manual';
  onToggleTransmission: () => void;
  onShiftGear: (delta: 1 | -1) => void;
  onTouchChange: (partial: Partial<Record<TouchAction, boolean>>) => void;
}

const QUICK_CHATS = ['GG!', 'Nice drift!', 'Good luck!', 'Rematch?'];

function useMobileLayout() {
  const [state, setState] = useState(() => {
    if (typeof window === 'undefined') {
      return { isMobileHud: false, isPortrait: false };
    }
    const isMobileHud = detectMobileOrTablet();
    return {
      isMobileHud,
      isPortrait: isMobileHud && window.innerHeight > window.innerWidth,
    };
  });

  useEffect(() => {
    const update = () => {
      const isMobileHud = detectMobileOrTablet();
      setState({
        isMobileHud,
        isPortrait: isMobileHud && window.innerHeight > window.innerWidth,
      });
    };
    const coarseMq = window.matchMedia?.('(pointer: coarse)');
    const hoverMq = window.matchMedia?.('(hover: hover)');
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    coarseMq?.addEventListener?.('change', update);
    hoverMq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      coarseMq?.removeEventListener?.('change', update);
      hoverMq?.removeEventListener?.('change', update);
    };
  }, []);

  return state;
}

function Minimap({
  points,
  racers,
  size = 128,
}: {
  points: { x: number; z: number }[];
  racers: { id: string; x: number; z: number; isSelf: boolean; color: string }[];
  size?: number;
}) {
  if (points.length < 3) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const pad = Math.round(size * 0.22);
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);
  const scale = (size - pad) / Math.max(w, h);
  const ox = (size - w * scale) / 2 - minX * scale;
  const oz = (size - h * scale) / 2 - minZ * scale;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * scale + ox).toFixed(1)},${(p.z * scale + oz).toFixed(1)}`)
    .join(' ') + ' Z';

  return (
    <div className="hud-panel-soft rounded-md p-1.5">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <path d={pathD} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={size < 100 ? 5 : 6} strokeLinejoin="round" />
        <path d={pathD} fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth={2} strokeLinejoin="round" />
        {racers.map((r) => (
          <circle
            key={r.id}
            cx={r.x * scale + ox}
            cy={r.z * scale + oz}
            r={r.isSelf ? 4.4 : 3.1}
            fill={r.isSelf ? '#F59E0B' : r.color}
            stroke={r.isSelf ? '#090D13' : 'rgba(0,0,0,0.6)'}
            strokeWidth={1.5}
          />
        ))}
      </svg>
    </div>
  );
}

export function RaceHud({
  hud,
  countdown,
  chat,
  chatOpen,
  onToggleChat,
  onSendChat,
  cameraMode,
  onCycleCamera,
  onRespawn,
  onLeave,
  muted,
  onToggleMute,
  controls,
  transmission,
  onToggleTransmission,
  onShiftGear,
  onTouchChange,
}: RaceHudProps) {
  const { isMobileHud, isPortrait } = useMobileLayout();
  const [dismissRotatePrompt, setDismissRotatePrompt] = useState(false);
  const [autoGas, setAutoGas] = useState(true);
  const [draft, setDraft] = useState('');
  const [visibleEvent, setVisibleEvent] = useState<{ id: number; text: string; color: string } | null>(null);
  const [seenChatCount, setSeenChatCount] = useState(chat.length);
  const [activeKeys, setActiveKeys] = useState<Record<TouchAction, boolean>>({
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitrous: false,
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const lastEventId = useRef(0);
  const pointerActionsRef = useRef<Map<number, TouchAction>>(new Map());

  const hasUnreadChat = !chatOpen && chat.length > seenChatCount;

  useEffect(() => {
    if (chatOpen) {
      setSeenChatCount(chat.length);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [chatOpen, chat.length]);

  useEffect(() => {
    if (hud?.driftEvent && hud.driftEvent.id !== lastEventId.current) {
      lastEventId.current = hud.driftEvent.id;
      setVisibleEvent(hud.driftEvent);
      const t = window.setTimeout(() => setVisibleEvent(null), 1600);
      return () => window.clearTimeout(t);
    }
  }, [hud?.driftEvent]);

  // Sync Asphalt-style auto-accelerate ONLY on mobile/tablet touch devices;
  // on PC/laptop explicitly clear all touch inputs so W / Up Arrow controls gas manually.
  useEffect(() => {
    if (!isMobileHud) {
      onTouchChange({
        throttle: false,
        brake: false,
        left: false,
        right: false,
        drift: false,
        nitrous: false,
      });
      return;
    }
    onTouchChange({
      throttle: resolveTouchThrottle(isMobileHud, autoGas, activeKeys.throttle, activeKeys.brake),
    });
  }, [isMobileHud, autoGas, activeKeys.brake, activeKeys.throttle, onTouchChange]);

  // Always clear stuck touch inputs on unmount
  useEffect(() => {
    const pointers = pointerActionsRef.current;
    return () => {
      pointers.clear();
      onTouchChange({
        throttle: false,
        brake: false,
        left: false,
        right: false,
        drift: false,
        nitrous: false,
      });
    };
  }, [onTouchChange]);

  const recomputeTouchActions = useCallback(() => {
    const next: Record<TouchAction, boolean> = {
      throttle: false,
      brake: false,
      left: false,
      right: false,
      drift: false,
      nitrous: false,
    };
    pointerActionsRef.current.forEach((act) => {
      next[act] = true;
    });
    setActiveKeys(next);
    onTouchChange({
      left: next.left,
      right: next.right,
      brake: next.brake,
      drift: next.drift,
      nitrous: next.nitrous,
      throttle: resolveTouchThrottle(isMobileHud, autoGas, next.throttle, next.brake),
    });
  }, [isMobileHud, autoGas, onTouchChange]);

  const bindTouchButton = (action: TouchAction) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      pointerActionsRef.current.set(e.pointerId, action);
      recomputeTouchActions();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      pointerActionsRef.current.delete(e.pointerId);
      recomputeTouchActions();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      pointerActionsRef.current.delete(e.pointerId);
      recomputeTouchActions();
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (pointerActionsRef.current.has(e.pointerId)) {
        pointerActionsRef.current.delete(e.pointerId);
        recomputeTouchActions();
      }
    },
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => e.preventDefault(),
  });

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (cleaned) {
      onSendChat(cleaned);
      setDraft('');
    }
    onToggleChat(false);
  };

  const weatherLabel = hud?.activeWeather ? hud.activeWeather.charAt(0).toUpperCase() + hud.activeWeather.slice(1) : 'Sunny';
  const nitroOn = Boolean(hud?.nitrousActive);
  const nitroPct = Math.round(hud?.nitrousPct ?? 100);
  const isReversing = hud?.gearLabel === 'R';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-4 safe-area-pad select-none">
      {/* Portrait Phone Rotate-to-Landscape Prompt */}
      {isPortrait && !dismissRotatePrompt && (
        <div className="pointer-events-auto fixed inset-0 z-50 bg-[#080B10]/96 flex flex-col items-center justify-center p-6 text-center gap-5">
          <div className="relative flex items-center justify-center w-20 h-20 rounded-2xl bg-amber-500/15 border border-amber-400/40">
            <Smartphone className="w-10 h-10 text-amber-400 animate-phone-rotate" />
          </div>
          <div className="space-y-2 max-w-xs">
            <h2 className="font-display text-2xl font-bold tracking-wide text-white uppercase">
              Rotate to Landscape
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Turn your phone sideways for full-width racing and Asphalt-style thumb controls.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDismissRotatePrompt(true);
              try {
                const orient = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
                orient?.lock?.('landscape')?.catch?.(() => {});
              } catch {
                // browser does not allow orientation lock
              }
            }}
            className="px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Continue anyway
          </button>
        </div>
      )}

      {/* Full-Screen Radial Nitro Boost Edge Glow */}
      <div
        className="fixed inset-0 -z-10 pointer-events-none transition-opacity duration-150"
        style={{
          opacity: nitroOn ? 1 : 0,
          background:
            'radial-gradient(ellipse at center, rgba(14,165,233,0) 48%, rgba(14,165,233,0.22) 82%, rgba(56,189,248,0.42) 100%)',
          boxShadow: 'inset 0 0 90px rgba(56,189,248,0.48)',
        }}
      />

      {/* TOP BAR */}
      <div className="flex items-start justify-between gap-2 sm:gap-4">
        {/* Race Position / Lap / Time Pill */}
        <div
          className={`hud-panel rounded-md flex items-center ${
            isMobileHud ? 'px-2.5 py-1.5 gap-3' : 'px-4 py-2.5 gap-6'
          }`}
        >
          <div>
            <div className={`${isMobileHud ? 'text-[9px]' : 'text-[11px]'} text-slate-400 leading-none`}>Pos</div>
            <div className={`font-display ${isMobileHud ? 'text-lg' : 'text-2xl'} font-bold leading-none text-amber-400 tabular-nums mt-0.5`}>
              P{hud?.position ?? 1}
              <span className={`${isMobileHud ? 'text-[11px]' : 'text-sm'} text-slate-400 font-normal`}>/{hud?.totalRacers ?? 1}</span>
            </div>
          </div>
          <div className={`${isMobileHud ? 'h-5' : 'h-7'} w-px bg-white/10`} />
          <div>
            <div className={`${isMobileHud ? 'text-[9px]' : 'text-[11px]'} text-slate-400 leading-none`}>Lap</div>
            <div className={`font-display ${isMobileHud ? 'text-lg' : 'text-2xl'} font-bold leading-none text-white tabular-nums mt-0.5`}>
              {hud?.lap ?? 1}
              <span className={`${isMobileHud ? 'text-[11px]' : 'text-sm'} text-slate-400 font-normal`}>/{hud?.totalLaps ?? 2}</span>
            </div>
          </div>
          <div className={`${isMobileHud ? 'h-5' : 'h-7'} w-px bg-white/10`} />
          <div>
            <div className={`${isMobileHud ? 'text-[9px]' : 'text-[11px]'} text-slate-400 leading-none`}>Time</div>
            <div className={`font-mono-num ${isMobileHud ? 'text-xs' : 'text-lg'} font-semibold leading-none text-white mt-0.5`}>
              {formatRaceTime(hud?.elapsedMs ?? 0)}
            </div>
          </div>
          {!isMobileHud && (
            <>
              <div className="h-7 w-px bg-white/10 hidden md:block" />
              <div className="hidden md:block">
                <div className="text-[11px] text-slate-400">Drift</div>
                <div className="font-mono-num text-lg font-semibold leading-none text-amber-300">
                  {(hud?.totalDriftScore ?? 0).toLocaleString()}
                </div>
              </div>
              <div className="hidden lg:block text-xs text-slate-400 pl-1">
                {weatherLabel}
              </div>
            </>
          )}
        </div>

        {/* Top-Right Minimap + Compact Controls */}
        <div className="flex items-start gap-2 pointer-events-auto">
          {!isMobileHud && (
            <div className="hidden sm:block">
              <Minimap points={hud?.minimapPoints ?? []} racers={hud?.minimapRacers ?? []} />
            </div>
          )}

          {isMobileHud ? (
            <div className="flex items-center gap-1.5">
              {/* Mobile Minimap (compact corner radar) */}
              <div className="hidden sm:block">
                <Minimap points={hud?.minimapPoints ?? []} racers={hud?.minimapRacers ?? []} size={74} />
              </div>

              <div className="flex flex-nowrap justify-end items-center gap-1">
                {/* Hidden Chat Toggle Button with unread dot */}
                <button
                  type="button"
                  onClick={() => onToggleChat(!chatOpen)}
                  title="Toggle Chat"
                  className={`relative hud-panel rounded-md px-2 py-1.5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                    chatOpen ? 'border-cyan-400/70 text-cyan-200' : 'text-slate-200'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                  {hasUnreadChat && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-[#080B10]" />
                  )}
                </button>

                {/* Auto-Gas Toggle (Asphalt Legends default ON) */}
                <button
                  type="button"
                  onClick={() => setAutoGas((v) => !v)}
                  title="Toggle Auto-Accelerate"
                  className={`hud-panel rounded-md px-2 py-1.5 text-[10px] font-bold tracking-wide flex items-center gap-1 cursor-pointer ${
                    autoGas ? 'border-emerald-400/60 text-emerald-300' : 'border-white/15 text-slate-300'
                  }`}
                >
                  <Gauge className="w-3 h-3" />
                  {autoGas ? 'AUTO' : 'GAS'}
                </button>

                <button
                  type="button"
                  onClick={onCycleCamera}
                  title="Camera"
                  className="hud-panel rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-amber-400" />
                </button>
                <button
                  type="button"
                  onClick={onRespawn}
                  title="Reset car"
                  className="hud-panel rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  title="Sound"
                  className="hud-panel rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-slate-300" />}
                </button>
                <button
                  type="button"
                  onClick={onLeave}
                  title="Exit"
                  className="hud-panel rounded-md px-2 py-1.5 text-red-300 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <button
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCycleCamera();
                }}
                title={`Camera (${formatKeyCode(controls.camera)})`}
                className="hud-panel hover:border-amber-400/50 rounded px-2.5 py-2 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-amber-400" />
                <span className="capitalize">{cameraMode === 'hood' ? 'Cockpit' : cameraMode}</span>
              </button>
              <button
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRespawn();
                }}
                title={`Respawn (${formatKeyCode(controls.respawn)})`}
                className="hud-panel hover:border-amber-400/50 rounded px-2.5 py-2 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
                <span>Reset</span>
              </button>
              <button
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                title="Toggle Sound"
                className="hud-panel hover:border-amber-400/50 rounded px-2.5 py-2 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-slate-300" />}
                <span>{muted ? 'Muted' : 'Sound'}</span>
              </button>
              <button
                onClick={(e) => {
                  e.currentTarget.blur();
                  onLeave();
                }}
                className="hud-panel hover:border-red-400/60 rounded px-2.5 py-2 text-xs text-red-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Exit</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* CENTER OVERLAYS: Countdown / Wrong Way / Live Drift */}
      <div className="flex flex-col items-center justify-center gap-2 my-auto pointer-events-none">
        {countdown !== null && (
          <div
            key={countdown}
            className={`animate-countdown font-display ${isMobileHud ? 'text-6xl' : 'text-7xl sm:text-8xl'} font-bold tracking-wider drop-shadow-[0_6px_24px_rgba(0,0,0,0.75)] ${
              countdown === 0 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {countdown === 0 ? 'GO!' : countdown}
          </div>
        )}

        {hud?.wrongWay && (
          <div className="hud-panel border-red-500/70 px-4 py-1.5 rounded font-display text-lg sm:text-xl font-bold text-red-400 tracking-wide">
            WRONG WAY — Hold S / BRK to Reverse
          </div>
        )}

        {hud && hud.liveDriftPoints > 25 && (
          <div className="text-center">
            <div className={`font-display ${isMobileHud ? 'text-2xl' : 'text-3xl'} font-bold text-amber-400 drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)] tabular-nums`}>
              +{hud.liveDriftPoints.toLocaleString()}
              <span className={`ml-2 ${isMobileHud ? 'text-base' : 'text-xl'} text-cyan-300`}>×{hud.driftCombo}</span>
            </div>
            <div className="text-[11px] text-slate-100 tracking-wider font-semibold">
              {hud.handbraking ? 'HANDBRAKE DRIFT' : 'DRIFT BONUS'}
            </div>
          </div>
        )}

        {visibleEvent && (
          <div
            className={`font-display ${isMobileHud ? 'text-base' : 'text-xl'} font-bold tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]`}
            style={{ color: visibleEvent.color }}
          >
            {visibleEvent.text}
          </div>
        )}
      </div>

      {/* HIDDEN-BY-DEFAULT CHAT POPUP (only rendered when clicked open!) */}
      {chatOpen && (
        <div
          className={`pointer-events-auto fixed z-40 hud-panel rounded-lg p-2.5 space-y-2 shadow-2xl border-cyan-400/35 ${
            isMobileHud
              ? 'top-14 right-3 w-[min(290px,82vw)]'
              : 'bottom-16 left-4 w-80'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/10">
            <span className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" />
              Race Chat
            </span>
            <button
              type="button"
              onClick={() => onToggleChat(false)}
              title="Hide chat"
              className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1 max-h-28 overflow-y-auto custom-scroll pr-1">
            {chat.length === 0 ? (
              <div className="text-[11px] text-slate-500 py-2 text-center">No messages yet.</div>
            ) : (
              chat.slice(-8).map((m) => (
                <div
                  key={m.id}
                  className="rounded bg-white/[0.05] px-2 py-1 text-xs leading-snug break-words"
                >
                  <span className={m.system ? 'text-amber-400 font-medium' : 'text-cyan-300 font-semibold'}>
                    {m.senderName}:{' '}
                  </span>
                  <span className="text-slate-100">{m.text}</span>
                </div>
              ))
            )}
          </div>

          <div className="flex gap-1 flex-wrap">
            {QUICK_CHATS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  onSendChat(q);
                  onToggleChat(false);
                }}
                className="px-2 py-0.5 text-[11px] bg-white/10 hover:bg-amber-500/30 text-slate-200 rounded cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          <form onSubmit={submitChat} className="flex gap-1.5">
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={180}
              placeholder="Type message..."
              onKeyDown={(e) => {
                if (e.key === 'Escape') onToggleChat(false);
              }}
              className="flex-1 bg-black/50 border border-white/15 rounded px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* BOTTOM ROW: ASPHALT LEGENDS MOBILE CONTROLS vs CLEAN DESKTOP HUD */}
      {isMobileHud ? (
        <div className="flex items-end justify-between gap-2 w-full">
          {/* LEFT THUMB CLUSTER: DRIFT + BRK/R stacked over big ◀ Steer */}
          <div className="pointer-events-auto flex flex-col gap-2 touch-none">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Drift"
                {...bindTouchButton('drift')}
                className={`touch-none h-11 px-4 rounded-lg border font-display text-xs font-bold tracking-wider uppercase transition-transform ${
                  activeKeys.drift
                    ? 'scale-95 bg-amber-500 text-slate-950 border-amber-200 shadow-[0_0_18px_rgba(245,158,11,0.75)]'
                    : 'bg-[#0b1018]/75 text-amber-300 border-amber-400/50'
                }`}
              >
                Drift
              </button>
              <button
                type="button"
                aria-label="Brake and Reverse"
                {...bindTouchButton('brake')}
                className={`touch-none h-11 px-3.5 rounded-lg border font-display text-xs font-bold tracking-wider uppercase transition-transform ${
                  activeKeys.brake
                    ? 'scale-95 bg-rose-500 text-white border-rose-200 shadow-[0_0_18px_rgba(244,63,94,0.75)]'
                    : 'bg-[#0b1018]/75 text-rose-300 border-rose-400/45'
                }`}
              >
                {isReversing ? 'REV' : 'BRK / R'}
              </button>
            </div>
            <button
              type="button"
              aria-label="Steer Left"
              {...bindTouchButton('left')}
              className={`touch-none w-[166px] sm:w-[190px] h-[68px] sm:h-[78px] rounded-xl border flex items-center justify-center transition-transform ${
                activeKeys.left
                  ? 'scale-[0.97] bg-white/30 border-white/70 text-white'
                  : 'bg-[#0b1018]/60 border-white/25 text-white/90'
              }`}
            >
              <ChevronLeft className="w-10 h-10" strokeWidth={2.6} />
            </button>
          </div>

          {/* CENTER-BOTTOM COMPACT TELEMETRY PILL */}
          <div
            className={`hud-panel rounded-lg px-3 py-1.5 flex flex-col gap-1 min-w-[120px] sm:min-w-[152px] ${
              nitroOn ? 'border-cyan-400/80 shadow-[0_0_16px_rgba(56,189,248,0.4)]' : ''
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <span className={`font-display text-2xl font-bold leading-none tabular-nums ${nitroOn ? 'text-cyan-300' : 'text-white'}`}>
                  {hud?.speedKmh ?? 0}
                </span>
                <span className="text-[9px] text-slate-400 font-semibold">KM/H</span>
              </div>
              <span className={`font-display text-lg font-bold leading-none tabular-nums ${isReversing ? 'text-rose-400' : hud?.redline ? 'text-red-400' : 'text-amber-400'}`}>
                {hud?.gearLabel ?? '1'}
              </span>
            </div>
            <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${nitroPct}%`,
                  backgroundColor: nitroOn ? '#7DD3FC' : '#06B6D4',
                }}
              />
            </div>
          </div>

          {/* RIGHT THUMB CLUSTER: Iconic Asphalt NITRO (+ optional GAS when Auto off) over big ▶ Steer */}
          <div className="pointer-events-auto flex flex-col items-end gap-2 touch-none">
            <div className="flex items-center gap-1.5">
              {!autoGas && (
                <button
                  type="button"
                  aria-label="Accelerate"
                  {...bindTouchButton('throttle')}
                  className={`touch-none h-11 px-4 rounded-lg border font-display text-xs font-bold tracking-wider uppercase transition-transform ${
                    activeKeys.throttle
                      ? 'scale-95 bg-emerald-400 text-slate-950 border-emerald-100'
                      : 'bg-[#0b1018]/75 text-emerald-300 border-emerald-400/50'
                  }`}
                >
                  Gas
                </button>
              )}
              <button
                type="button"
                aria-label="Nitro Boost"
                {...bindTouchButton('nitrous')}
                className={`touch-none relative overflow-hidden h-11 min-w-[116px] sm:min-w-[132px] px-3 rounded-lg border font-display text-xs font-bold tracking-wider uppercase flex items-center justify-center gap-1.5 transition-transform ${
                  activeKeys.nitrous || nitroOn
                    ? 'scale-95 bg-cyan-400 text-slate-950 border-cyan-100 shadow-[0_0_22px_rgba(56,189,248,0.85)]'
                    : 'bg-[#0b1018]/78 text-cyan-200 border-cyan-400/55'
                }`}
              >
                <span
                  className="absolute inset-y-0 left-0 bg-cyan-400/25 pointer-events-none"
                  style={{ width: `${nitroPct}%` }}
                />
                <Flame className={`w-4 h-4 relative z-10 ${nitroOn ? 'animate-pulse' : ''}`} />
                <span className="relative z-10">Nitro {nitroPct}%</span>
              </button>
            </div>
            <button
              type="button"
              aria-label="Steer Right"
              {...bindTouchButton('right')}
              className={`touch-none w-[166px] sm:w-[190px] h-[68px] sm:h-[78px] rounded-xl border flex items-center justify-center transition-transform ${
                activeKeys.right
                  ? 'scale-[0.97] bg-white/30 border-white/70 text-white'
                  : 'bg-[#0b1018]/60 border-white/25 text-white/90'
              }`}
            >
              <ChevronRight className="w-10 h-10" strokeWidth={2.6} />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-end justify-between gap-4">
          {/* Desktop Bottom-Left: Hidden-by-default Chat Button */}
          <div className="pointer-events-auto flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onToggleChat(!chatOpen)}
              className={`relative hud-panel hover:border-amber-400/50 rounded px-3 py-2 text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                chatOpen ? 'border-cyan-400/70 text-cyan-200' : 'text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
              <span>{chatOpen ? 'Hide Chat' : `Chat (${formatKeyCode(controls.chat)})`}</span>
              {hasUnreadChat && (
                <span className="ml-0.5 w-2 h-2 rounded-full bg-amber-400" />
              )}
            </button>
            <span
              className={`text-[11px] transition-colors ${
                hud?.handbraking ? 'text-amber-300 font-semibold' : 'text-slate-300'
              }`}
            >
              {formatKeyCode(controls.accelerate)}/↑ Drive · {formatKeyCode(controls.brake)}/↓ Reverse · Space Handbrake · {formatKeyCode(controls.nitrous)} Nitro
            </span>
          </div>

          {/* Desktop Speedometer, Manual/Auto Gearbox & Nitrous Gauge */}
          <div
            className={`pointer-events-auto hud-panel rounded-md px-4 py-3 w-64 space-y-2 transition-colors ${
              nitroOn ? 'border-cyan-400/80 shadow-[0_0_24px_rgba(56,189,248,0.38)]' : ''
            }`}
          >
            <div className="flex items-end justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className={`font-display text-4xl font-bold leading-none tabular-nums ${nitroOn ? 'text-cyan-300' : 'text-white'}`}>
                  {hud?.speedKmh ?? 0}
                </span>
                <span className="text-[11px] text-slate-400">KM/H</span>
              </div>
              <div className="text-right flex flex-col items-end gap-0.5">
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleTransmission();
                  }}
                  title="Toggle Automatic / Manual Gears"
                  className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/10 hover:bg-amber-500/30 text-slate-200 cursor-pointer"
                >
                  {transmission === 'manual' ? `MAN · ${formatKeyCode(controls.shiftDown)}/${formatKeyCode(controls.shiftUp)}` : 'AUTO'}
                </button>
                <div className="flex items-center gap-1">
                  {transmission === 'manual' && (
                    <button
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onShiftGear(-1);
                      }}
                      title={`Shift Down (${formatKeyCode(controls.shiftDown)})`}
                      className="w-5 h-5 rounded bg-white/10 hover:bg-amber-500/30 text-xs font-bold text-slate-200 leading-none cursor-pointer"
                    >
                      −
                    </button>
                  )}
                  <div className={`font-display text-2xl font-bold leading-none tabular-nums ${isReversing ? 'text-rose-400' : hud?.redline ? 'text-red-400' : 'text-amber-400'}`}>
                    {hud?.gearLabel ?? '1'}
                    {hud?.redline && <span className="text-[10px] ml-1 text-red-400 font-semibold">SHIFT</span>}
                  </div>
                  {transmission === 'manual' && (
                    <button
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onShiftGear(1);
                      }}
                      title={`Shift Up (${formatKeyCode(controls.shiftUp)})`}
                      className="w-5 h-5 rounded bg-white/10 hover:bg-amber-500/30 text-xs font-bold text-slate-200 leading-none cursor-pointer"
                    >
                      +
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* RPM Tachometer Strip */}
            <div className="h-1.5 w-full bg-white/10 rounded-sm overflow-hidden">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${Math.round((hud?.rpmNorm ?? 0.2) * 100)}%`,
                  backgroundColor: (hud?.rpmNorm ?? 0) > 0.86 ? '#EF4444' : nitroOn ? '#38BDF8' : '#F59E0B',
                }}
              />
            </div>

            {/* Nitrous Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={`flex items-center gap-1 font-medium ${nitroOn ? 'text-cyan-300' : 'text-slate-300'}`}>
                  <Flame className={`w-3 h-3 ${nitroOn ? 'text-cyan-300 animate-pulse' : 'text-cyan-400'}`} />
                  Nitrous {hud?.handbraking ? '· HBR' : ''}
                </span>
                <span className="font-mono-num text-cyan-300">{nitroPct}%</span>
              </div>
              <div className="h-2 w-full bg-white/10 rounded-sm overflow-hidden">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${nitroPct}%`,
                    backgroundColor: nitroOn ? '#7DD3FC' : '#06B6D4',
                    boxShadow: nitroOn ? '0 0 12px rgba(56,189,248,0.9)' : 'none',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
