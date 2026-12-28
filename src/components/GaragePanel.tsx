import { useState } from 'react';
import { Check, Lock, Palette, Wrench, Car as CarIcon } from 'lucide-react';
import {
  CALIPER_OPTIONS,
  CARS,
  computeEffectiveStats,
  createDefaultCustomization,
  createDefaultUpgrades,
  getUpgradeCost,
  HOOD_OPTIONS,
  PAINT_SWATCHES,
  RIM_OPTIONS,
  SPOILER_OPTIONS,
  UNDERGLOW_OPTIONS,
  UPGRADE_LABELS,
  type CarCustomization,
  type PlayerProfile,
  type UpgradeKey,
} from '../shared/gameData';

interface GaragePanelProps {
  profile: PlayerProfile;
  previewCarId: string;
  onPreviewCar: (carId: string) => void;
  onBuyCar: (carId: string) => void;
  onEquipCar: (carId: string) => void;
  onUpgradeStat: (carId: string, stat: UpgradeKey) => void;
  onCustomize: (carId: string, patch: Partial<CarCustomization>) => void;
}

function StatBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = Math.min(100, Math.max(12, Math.round((value / max) * 100)));
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono-num text-white">{value}</span>
      </div>
      <div className="h-1.5 w-full bg-white/10 rounded-sm overflow-hidden">
        <div className="h-full transition-all duration-200" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

export function GaragePanel({
  profile,
  previewCarId,
  onPreviewCar,
  onBuyCar,
  onEquipCar,
  onUpgradeStat,
  onCustomize,
}: GaragePanelProps) {
  const [subTab, setSubTab] = useState<'cars' | 'upgrades' | 'customize'>('cars');
  const car = CARS.find((c) => c.id === previewCarId) ?? CARS[0];
  const isOwned = profile.ownedCars.includes(car.id);
  const isEquipped = profile.activeCarId === car.id;
  const upgrades = profile.upgrades[car.id] ?? createDefaultUpgrades();
  const custom = profile.customizations[car.id] ?? createDefaultCustomization(car.id);
  const stats = computeEffectiveStats(car.id, upgrades);

  return (
    <div className="fixed right-4 top-20 bottom-4 w-[min(390px,calc(100vw-2rem))] z-20 flex flex-col gap-3 pointer-events-auto">
      <div className="hud-panel rounded-lg flex flex-col h-full overflow-hidden">
        {/* Selected Car Header */}
        <div className="p-4 border-b border-white/10 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs text-amber-400 font-medium">{car.classLabel}</div>
              <h2 className="font-display text-2xl font-bold text-white leading-tight">{car.name}</h2>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Balance</div>
              <div className="font-mono-num text-sm font-semibold text-amber-400">
                {profile.credits.toLocaleString()} CR
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{car.tagline}</p>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1">
            <StatBar label="Top Speed" value={stats.topSpeed} max={360} color="#F59E0B" />
            <StatBar label="Steering" value={Math.round(stats.steering * 32)} max={120} color="#06B6D4" />
            <StatBar label="Braking" value={Math.round(stats.brakes * 1.9)} max={120} color="#EF4444" />
            <StatBar label="Nitrous" value={Math.round(stats.nitrous * 65)} max={125} color="#10B981" />
          </div>

          <div className="pt-2">
            {isOwned ? (
              <button
                disabled={isEquipped}
                onClick={() => onEquipCar(car.id)}
                className={`w-full py-2.5 px-4 rounded font-semibold text-sm flex items-center justify-center gap-2 transition-colors ${
                  isEquipped
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 cursor-default'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                }`}
              >
                {isEquipped ? (
                  <>
                    <Check className="w-4 h-4" /> Equipped
                  </>
                ) : (
                  'Select Vehicle'
                )}
              </button>
            ) : (
              <button
                disabled={profile.credits < car.price}
                onClick={() => onBuyCar(car.id)}
                className={`w-full py-2.5 px-4 rounded font-semibold text-sm flex items-center justify-center gap-2 transition-colors ${
                  profile.credits >= car.price
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                    : 'bg-white/10 text-slate-400 cursor-not-allowed'
                }`}
              >
                <Lock className="w-4 h-4" />
                Buy for {car.price.toLocaleString()} CR
              </button>
            )}
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex border-b border-white/10 bg-black/25">
          {[
            { id: 'cars', label: 'Vehicles', icon: CarIcon },
            { id: 'upgrades', label: 'Upgrades', icon: Wrench },
            { id: 'customize', label: 'Parts', icon: Palette },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id as 'cars' | 'upgrades' | 'customize')}
                className={`flex-1 py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  active ? 'border-amber-400 text-amber-400' : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-4 space-y-3">
          {subTab === 'cars' && (
            <div className="space-y-2">
              {CARS.map((c) => {
                const owned = profile.ownedCars.includes(c.id);
                const selected = c.id === car.id;
                const equipped = c.id === profile.activeCarId;
                return (
                  <button
                    key={c.id}
                    onClick={() => onPreviewCar(c.id)}
                    className={`w-full text-left p-3 rounded border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-amber-500/12 border-amber-400/70'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-display font-bold text-base text-white truncate">{c.name}</div>
                      <div className="text-xs text-slate-400">
                        {c.classLabel} · {c.baseStats.topSpeed} km/h
                      </div>
                    </div>
                    <div className="text-right shrink-0 text-xs font-mono-num">
                      {equipped ? (
                        <span className="text-emerald-400 font-semibold">Active</span>
                      ) : owned ? (
                        <span className="text-slate-300">Owned</span>
                      ) : (
                        <span className="text-amber-400 font-semibold">{c.price.toLocaleString()} CR</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {subTab === 'upgrades' && (
            <div className="space-y-3">
              {!isOwned && (
                <div className="p-3 rounded bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  Purchase this vehicle first to unlock performance upgrades.
                </div>
              )}
              {(['engine', 'steering', 'brakes', 'nitrous'] as UpgradeKey[]).map((key) => {
                const lvl = upgrades[key] ?? 1;
                const cost = getUpgradeCost(lvl);
                const meta = UPGRADE_LABELS[key];
                const canBuy = isOwned && cost !== null && profile.credits >= cost;
                return (
                  <div key={key} className="p-3 rounded bg-white/[0.03] border border-white/10 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-white">{meta.label}</div>
                        <div className="text-xs text-slate-400">{meta.desc}</div>
                      </div>
                      <span className="font-mono-num text-xs text-amber-400 font-semibold">Lv {lvl}/5</span>
                    </div>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((step) => (
                        <div
                          key={step}
                          className={`h-1.5 flex-1 rounded-sm ${step <= lvl ? 'bg-amber-400' : 'bg-white/10'}`}
                        />
                      ))}
                    </div>
                    <button
                      disabled={!canBuy}
                      onClick={() => onUpgradeStat(car.id, key)}
                      className={`w-full py-1.5 rounded text-xs font-semibold transition-colors ${
                        cost === null
                          ? 'bg-emerald-500/15 text-emerald-300 cursor-default'
                          : canBuy
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                            : 'bg-white/10 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {cost === null ? 'Maxed Out' : `Upgrade · ${cost.toLocaleString()} CR`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {subTab === 'customize' && (
            <div className="space-y-4">
              {!isOwned && (
                <div className="p-3 rounded bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-200">
                  Previewing custom parts live. Buy the car to save them.
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-300">Paint Finish</div>
                <div className="grid grid-cols-4 gap-2">
                  {PAINT_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      onClick={() => onCustomize(car.id, { paintColor: sw.id })}
                      title={sw.name}
                      className={`h-8 rounded border-2 transition-transform cursor-pointer ${
                        custom.paintColor === sw.id ? 'border-white scale-105' : 'border-white/15'
                      }`}
                      style={{ backgroundColor: sw.id }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-300">Rear Spoiler</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {SPOILER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => onCustomize(car.id, { spoiler: opt.id })}
                      className={`py-2 px-2 rounded text-xs font-medium border cursor-pointer ${
                        custom.spoiler === opt.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-300">Wheel Rims</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {RIM_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => onCustomize(car.id, { rims: opt.id })}
                      className={`py-2 px-2 rounded text-xs font-medium border cursor-pointer ${
                        custom.rims === opt.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-300">Hood Style</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {HOOD_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => onCustomize(car.id, { hood: opt.id })}
                      className={`py-2 px-2 rounded text-xs font-medium border cursor-pointer ${
                        custom.hood === opt.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-300">Underglow</div>
                <div className="flex gap-2">
                  {UNDERGLOW_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => onCustomize(car.id, { underglow: opt.id })}
                      title={opt.label}
                      className={`flex-1 py-1.5 rounded text-[11px] border cursor-pointer ${
                        custom.underglow === opt.id
                          ? 'border-white text-white font-semibold'
                          : 'border-white/15 text-slate-300'
                      }`}
                      style={{ backgroundColor: opt.id === 'none' ? 'rgba(255,255,255,0.06)' : `${opt.hex}33` }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-300">Brake Calipers</div>
                <div className="flex gap-2">
                  {CALIPER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => onCustomize(car.id, { caliper: opt.id })}
                      className={`flex-1 py-1.5 rounded text-[11px] border cursor-pointer ${
                        custom.caliper === opt.id
                          ? 'border-white text-white font-semibold'
                          : 'border-white/15 text-slate-300'
                      }`}
                      style={{ backgroundColor: `${opt.hex}33` }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
