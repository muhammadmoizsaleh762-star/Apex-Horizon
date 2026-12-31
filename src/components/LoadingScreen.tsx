import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  progress: number;
  stage: string;
  fading: boolean;
}

const TIPS = [
  'Hold Space while turning to kick out the rear and chain drifts for Nitrous.',
  'Hold S or ↓ to brake smoothly into reverse from any speed.',
  'Drag the home screen showroom to orbit your car and scroll to zoom.',
  'Switch to Manual gears (Q / E) for sharper corner exits.',
  'Winning 1st place snaps a live finish-line photo you can download.',
];

export function LoadingScreen({ progress, stage, fading }: LoadingScreenProps) {
  const [tipIndex, setTipIndex] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTipIndex((i) => (i + 1) % TIPS.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Apex Horizon"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#080B10] px-6 transition-opacity duration-500 ease-out ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle diagonal motorsport grid background */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.07]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(-45deg, rgba(255,255,255,0.4) 0px, rgba(255,255,255,0.4) 1px, transparent 1px, transparent 22px)',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(245,158,11,0.14) 0%, rgba(6,182,212,0.06) 32%, rgba(8,11,16,0.98) 72%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md flex flex-col items-center text-center space-y-6">
        {/* Brand Crest & Wordmark */}
        <div className="flex flex-col items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-block w-3.5 h-9 bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 -skew-x-12 shadow-[0_0_24px_rgba(245,158,11,0.55)]" />
            <h1 className="font-display text-4xl sm:text-5xl font-bold italic tracking-wider text-white">
              APEX HORIZON
            </h1>
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-300/85">
            Online 3D Drift &amp; Circuit Racing
          </p>
        </div>

        {/* Dynamic Loading Bar */}
        <div className="w-full space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium truncate pr-3">{stage}</span>
            <span className="font-mono-num font-bold text-amber-400 shrink-0">{clamped}%</span>
          </div>
          <div className="relative h-2 w-full rounded-sm bg-white/[0.08] overflow-hidden border border-white/10">
            <div
              className="h-full rounded-sm transition-[width] duration-300 ease-out relative overflow-hidden"
              style={{
                width: `${clamped}%`,
                background: 'linear-gradient(90deg, #f59e0b 0%, #fbbf24 58%, #38bdf8 100%)',
                boxShadow: '0 0 18px rgba(245,158,11,0.5)',
              }}
            >
              <div
                className="animate-load-shimmer absolute inset-y-0 w-24 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.55) 50%, transparent 100%)',
                }}
              />
            </div>
          </div>

          {/* Motorsport rev-light segments */}
          <div className="grid grid-cols-10 gap-1 pt-0.5">
            {Array.from({ length: 10 }, (_, idx) => {
              const lit = clamped >= (idx + 1) * 10;
              return (
                <div
                  key={idx}
                  className={`h-1 rounded-[1px] transition-colors duration-200 ${
                    lit
                      ? idx >= 8
                        ? 'bg-cyan-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]'
                        : 'bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.6)]'
                      : 'bg-white/[0.07]'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Driving Tip */}
        <div className="pt-2 border-t border-white/10 w-full">
          <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 mb-1">
            Tip
          </div>
          <p className="text-xs text-slate-300 leading-relaxed min-h-[2.4em]">
            {TIPS[tipIndex]}
          </p>
        </div>
      </div>
    </div>
  );
}
