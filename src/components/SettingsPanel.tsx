import { useEffect, useState } from 'react';
import { Keyboard, Volume2, VolumeX } from 'lucide-react';
import {
  ARROW_CONTROLS,
  DEFAULT_CONTROLS,
  formatKeyCode,
  type CameraMode,
  type ControlBindings,
  type PlayerProfile,
} from '../shared/gameData';

interface SettingsPanelProps {
  profile: PlayerProfile;
  onUpdateProfile: (patch: Partial<PlayerProfile>) => void;
}

const BIND_LABELS: { key: keyof ControlBindings; label: string }[] = [
  { key: 'accelerate', label: 'Accelerate' },
  { key: 'brake', label: 'Brake / Reverse' },
  { key: 'left', label: 'Steer Left' },
  { key: 'right', label: 'Steer Right' },
  { key: 'drift', label: 'Handbrake / Drift' },
  { key: 'nitrous', label: 'Nitrous Boost' },
  { key: 'shiftUp', label: 'Shift Up (Manual)' },
  { key: 'shiftDown', label: 'Shift Down (Manual)' },
  { key: 'camera', label: 'Switch Camera' },
  { key: 'respawn', label: 'Reset to Track' },
  { key: 'chat', label: 'In-Race Chat' },
];

export function SettingsPanel({ profile, onUpdateProfile }: SettingsPanelProps) {
  const [rebinding, setRebinding] = useState<keyof ControlBindings | null>(null);
  const [nameDraft, setNameDraft] = useState(profile.racerName);

  useEffect(() => {
    setNameDraft(profile.racerName);
  }, [profile.racerName]);

  useEffect(() => {
    if (!rebinding) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.code === 'Escape') {
        setRebinding(null);
        return;
      }
      onUpdateProfile({
        controls: {
          ...profile.controls,
          [rebinding]: e.code,
        },
      });
      setRebinding(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [rebinding, profile.controls, onUpdateProfile]);

  return (
    <div className="fixed right-4 top-20 bottom-4 w-[min(420px,calc(100vw-2rem))] z-20 flex flex-col pointer-events-auto">
      <div className="hud-panel rounded-lg flex flex-col h-full overflow-hidden">
        <div className="p-4 border-b border-white/10">
          <h2 className="font-display text-2xl font-bold text-white leading-none">Settings & Controls</h2>
          <p className="text-xs text-slate-400 mt-1">Customize driver profile, camera view, audio, and key bindings.</p>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-4 space-y-5">
          {/* Transmission Mode */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300">Transmission (Gearbox)</div>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                ['auto', 'Automatic'],
                ['manual', 'Manual (6-Speed)'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => onUpdateProfile({ transmission: mode })}
                  className={`py-2 rounded text-xs font-medium border cursor-pointer ${
                    profile.transmission === mode
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-semibold'
                      : 'bg-white/[0.03] border-white/10 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Racer Name */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Racer Display Name</label>
            <div className="flex gap-2">
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={20}
                className="flex-1 bg-black/40 border border-white/15 rounded px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
              />
              <button
                onClick={() => onUpdateProfile({ racerName: nameDraft.trim() || 'Racer' })}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded text-xs font-semibold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>

          {/* Camera Preset */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300">Default Camera View</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['chase', 'far', 'bumper', 'hood'] as CameraMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => onUpdateProfile({ cameraMode: mode })}
                  className={`py-2 rounded text-xs capitalize border cursor-pointer ${
                    profile.cameraMode === mode
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-semibold'
                      : 'bg-white/[0.03] border-white/10 text-slate-300'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Audio */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium flex items-center gap-1.5">
                {profile.muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-amber-400" />}
                Master Volume
              </span>
              <button
                onClick={() => onUpdateProfile({ muted: !profile.muted })}
                className="text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                {profile.muted ? 'Unmute' : 'Mute'}
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={profile.volume}
              onChange={(e) => onUpdateProfile({ volume: Number(e.target.value), muted: false })}
              className="race-slider w-full"
            />
          </div>

          {/* Steering Sensitivity */}
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 font-medium">Steering Sensitivity</span>
              <span className="font-mono-num text-amber-400">{profile.steeringSensitivity.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.8}
              step={0.05}
              value={profile.steeringSensitivity}
              onChange={(e) => onUpdateProfile({ steeringSensitivity: Number(e.target.value) })}
              className="race-slider w-full"
            />
          </div>

          {/* Key Rebinding */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Keyboard className="w-3.5 h-3.5 text-amber-400" />
                Key Bindings
              </span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => onUpdateProfile({ controls: { ...DEFAULT_CONTROLS } })}
                  className="px-2 py-1 text-[11px] bg-white/[0.06] hover:bg-white/15 rounded text-slate-200 cursor-pointer"
                >
                  WASD
                </button>
                <button
                  onClick={() => onUpdateProfile({ controls: { ...ARROW_CONTROLS } })}
                  className="px-2 py-1 text-[11px] bg-white/[0.06] hover:bg-white/15 rounded text-slate-200 cursor-pointer"
                >
                  Arrows
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {BIND_LABELS.map((item) => {
                const isListening = rebinding === item.key;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between px-3 py-2 rounded bg-white/[0.03] border border-white/10"
                  >
                    <span className="text-xs text-slate-200">{item.label}</span>
                    <button
                      onClick={() => setRebinding(isListening ? null : item.key)}
                      className={`px-3 py-1 rounded text-xs font-mono-num min-w-[78px] cursor-pointer ${
                        isListening
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'bg-black/50 border border-white/15 text-amber-300 hover:border-amber-400'
                      }`}
                    >
                      {isListening ? 'Press Key' : formatKeyCode(profile.controls[item.key])}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
