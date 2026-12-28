import { useEffect, useRef, useState } from 'react';
import { Camera, LogOut, MessageSquare, RotateCcw, Send, Volume2, VolumeX, Flame } from 'lucide-react';
import {
  formatKeyCode,
  formatRaceTime,
  type CameraMode,
  type ChatMessage,
  type ControlBindings,
} from '../shared/gameData';
import type { HudTelemetrySnapshot } from '../game/racingEngine';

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
  onTouchChange: (partial: Partial<{ throttle: boolean; brake: boolean; left: boolean; right: boolean; drift: boolean; nitrous: boolean }>) => void;
}

const QUICK_CHATS = ['GG!', 'Nice drift!', 'Good luck!', 'Rematch?'];

function Minimap({
  points,
  racers,
}: {
  points: { x: number; z: number }[];
  racers: { id: string; x: number; z: number; isSelf: boolean; color: string }[];
}) {
  if (points.length < 3) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const pad = 28;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);
  const size = 128;
  const scale = (size - pad) / Math.max(w, h);
  const ox = (size - w * scale) / 2 - minX * scale;
  const oz = (size - h * scale) / 2 - minZ * scale;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * scale + ox).toFixed(1)},${(p.z * scale + oz).toFixed(1)}`)
    .join(' ') + ' Z';

  return (
    <div className="hud-panel-soft rounded-md p-1.5">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <path d={pathD} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={6} strokeLinejoin="round" />
        <path d={pathD} fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth={2} strokeLinejoin="round" />
        {racers.map((r) => (
          <circle
            key={r.id}
            cx={r.x * scale + ox}
            cy={r.z * scale + oz}
            r={r.isSelf ? 4.8 : 3.4}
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
  const [draft, setDraft] = useState('');
  const [visibleEvent, setVisibleEvent] = useState<{ id: number; text: string; color: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastEventId = useRef(0);

  useEffect(() => {
    if (chatOpen) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [chatOpen]);

  useEffect(() => {
    if (hud?.driftEvent && hud.driftEvent.id !== lastEventId.current) {
      lastEventId.current = hud.driftEvent.id;
      setVisibleEvent(hud.driftEvent);
      const t = window.setTimeout(() => setVisibleEvent(null), 1600);
      return () => window.clearTimeout(t);
    }
  }, [hud?.driftEvent]);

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

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4">
      {/* Full-Screen Radial Nitro Boost Edge Glow / Speed Tunnel (no backdrop-filter) */}
      <div
        className="fixed inset-0 -z-10 pointer-events-none transition-opacity duration-150"
        style={{
          opacity: nitroOn ? 1 : 0,
          background:
            'radial-gradient(ellipse at center, rgba(14,165,233,0) 48%, rgba(14,165,233,0.22) 82%, rgba(56,189,248,0.42) 100%)',
          boxShadow: 'inset 0 0 90px rgba(56,189,248,0.48)',
        }}
      />

      {/* Top Row: Race Position / Lap + Minimap / Controls */}
      <div className="flex items-start justify-between gap-4">
        <div className="hud-panel rounded-md px-4 py-2.5 flex items-center gap-6">
          <div>
            <div className="text-[11px] text-slate-400">Position</div>
            <div className="font-display text-2xl font-bold leading-none text-amber-400 tabular-nums">
              P{hud?.position ?? 1}
              <span className="text-sm text-slate-400 font-normal">/{hud?.totalRacers ?? 1}</span>
            </div>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div>
            <div className="text-[11px] text-slate-400">Lap</div>
            <div className="font-display text-2xl font-bold leading-none text-white tabular-nums">
              {hud?.lap ?? 1}
              <span className="text-sm text-slate-400 font-normal">/{hud?.totalLaps ?? 2}</span>
            </div>
          </div>
          <div className="h-7 w-px bg-white/10 hidden sm:block" />
          <div className="hidden sm:block">
            <div className="text-[11px] text-slate-400">Time</div>
            <div className="font-mono-num text-lg font-semibold leading-none text-white">
              {formatRaceTime(hud?.elapsedMs ?? 0)}
            </div>
          </div>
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
        </div>

        <div className="flex items-start gap-2.5 pointer-events-auto">
          <div className="hidden sm:block">
            <Minimap points={hud?.minimapPoints ?? []} racers={hud?.minimapRacers ?? []} />
          </div>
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
        </div>
      </div>

      {/* Center Overlays: Countdown / Wrong Way / Nitro / Live Drift */}
      <div className="flex flex-col items-center justify-center gap-3 my-auto">
        {countdown !== null && (
          <div
            key={countdown}
            className={`animate-countdown font-display text-7xl sm:text-8xl font-bold tracking-wider drop-shadow-[0_6px_24px_rgba(0,0,0,0.75)] ${
              countdown === 0 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {countdown === 0 ? 'GO!' : countdown}
          </div>
        )}

        {hud?.wrongWay && (
          <div className="hud-panel border-red-500/70 px-5 py-2 rounded font-display text-xl font-bold text-red-400 tracking-wide">
            WRONG WAY — Turn Around
          </div>
        )}

        {hud && hud.liveDriftPoints > 25 && (
          <div className="text-center">
            <div className="font-display text-3xl font-bold text-amber-400 drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)] tabular-nums">
              +{hud.liveDriftPoints.toLocaleString()}
              <span className="ml-2 text-xl text-cyan-300">×{hud.driftCombo}</span>
            </div>
            <div className="text-xs text-slate-100 tracking-wider font-semibold">
              {hud.handbraking ? 'HANDBRAKE DRIFT' : 'DRIFT BONUS'}
            </div>
          </div>
        )}

        {visibleEvent && (
          <div
            className="font-display text-xl font-bold tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]"
            style={{ color: visibleEvent.color }}
          >
            {visibleEvent.text}
          </div>
        )}
      </div>

      {/* Bottom Row: Chat + Mobile Controls + Speedometer/Nitrous */}
      <div className="flex items-end justify-between gap-4">
        {/* In-game Text Chat */}
        <div className="pointer-events-auto w-64 sm:w-80 flex flex-col gap-1.5">
          <div className="space-y-1 max-h-28 overflow-y-auto custom-scroll pr-1">
            {chat.slice(-4).map((m) => (
              <div
                key={m.id}
                className="hud-panel-soft rounded px-2.5 py-1 text-xs leading-snug break-words"
              >
                <span className={m.system ? 'text-amber-400 font-medium' : 'text-cyan-300 font-semibold'}>
                  {m.senderName}:{' '}
                </span>
                <span className="text-slate-100">{m.text}</span>
              </div>
            ))}
          </div>

          {chatOpen ? (
            <div className="hud-panel rounded p-2 space-y-1.5">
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
                  className="flex-1 bg-black/40 border border-white/15 rounded px-2 py-1 text-xs text-white outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => onToggleChat(true)}
                className="hud-panel hover:border-amber-400/50 rounded px-2.5 py-1.5 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                <span>Chat ({formatKeyCode(controls.chat)})</span>
              </button>
              <span
                className={`hidden md:inline text-[11px] transition-colors ${
                  hud?.handbraking ? 'text-amber-300 font-semibold' : 'text-slate-300'
                }`}
              >
                Space Handbrake · {formatKeyCode(controls.nitrous)} Nitro
              </span>
            </div>
          )}
        </div>

        {/* Mobile / Touch Controls */}
        <div className="pointer-events-auto flex md:hidden items-center gap-1.5 flex-wrap justify-end">
          {transmission === 'manual' && (
            <>
              <button
                onPointerDown={() => onShiftGear(-1)}
                className="hud-panel px-2.5 h-11 rounded text-xs font-bold text-amber-300"
              >
                G-
              </button>
              <button
                onPointerDown={() => onShiftGear(1)}
                className="hud-panel px-2.5 h-11 rounded text-xs font-bold text-amber-300"
              >
                G+
              </button>
            </>
          )}
          <button
            onPointerDown={() => onTouchChange({ left: true })}
            onPointerUp={() => onTouchChange({ left: false })}
            onPointerLeave={() => onTouchChange({ left: false })}
            className="hud-panel w-11 h-11 rounded text-lg font-bold text-white"
          >
            ←
          </button>
          <button
            onPointerDown={() => onTouchChange({ right: true })}
            onPointerUp={() => onTouchChange({ right: false })}
            onPointerLeave={() => onTouchChange({ right: false })}
            className="hud-panel w-11 h-11 rounded text-lg font-bold text-white"
          >
            →
          </button>
          <button
            onPointerDown={() => onTouchChange({ brake: true })}
            onPointerUp={() => onTouchChange({ brake: false })}
            onPointerLeave={() => onTouchChange({ brake: false })}
            className="hud-panel px-2.5 h-11 rounded text-xs font-semibold text-red-300"
          >
            BRK
          </button>
          <button
            onPointerDown={() => onTouchChange({ drift: true })}
            onPointerUp={() => onTouchChange({ drift: false })}
            onPointerLeave={() => onTouchChange({ drift: false })}
            className="hud-panel px-2.5 h-11 rounded text-xs font-semibold text-amber-300"
          >
            HBR
          </button>
          <button
            onPointerDown={() => onTouchChange({ nitrous: true })}
            onPointerUp={() => onTouchChange({ nitrous: false })}
            onPointerLeave={() => onTouchChange({ nitrous: false })}
            className="hud-panel px-2.5 h-11 rounded text-xs font-semibold text-cyan-300"
          >
            NOS
          </button>
          <button
            onPointerDown={() => onTouchChange({ throttle: true })}
            onPointerUp={() => onTouchChange({ throttle: false })}
            onPointerLeave={() => onTouchChange({ throttle: false })}
            className="bg-amber-500 text-slate-950 px-3.5 h-11 rounded text-xs font-bold"
          >
            GAS
          </button>
        </div>

        {/* Speedometer, Manual/Auto Gearbox & Nitrous Gauge */}
        <div
          className={`pointer-events-auto hud-panel rounded-md px-4 py-3 w-56 sm:w-64 space-y-2 transition-colors ${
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
                <div className={`font-display text-2xl font-bold leading-none tabular-nums ${hud?.redline ? 'text-red-400' : 'text-amber-400'}`}>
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
              <span className="font-mono-num text-cyan-300">{hud?.nitrousPct ?? 100}%</span>
            </div>
            <div className="h-2 w-full bg-white/10 rounded-sm overflow-hidden">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${hud?.nitrousPct ?? 100}%`,
                  backgroundColor: nitroOn ? '#7DD3FC' : '#06B6D4',
                  boxShadow: nitroOn ? '0 0 12px rgba(56,189,248,0.9)' : 'none',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
