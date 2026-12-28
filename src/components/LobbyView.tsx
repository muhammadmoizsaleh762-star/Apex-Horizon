import { useState } from 'react';
import { Copy, Check, Flag, Lock, Plus, Send, Shield, Users, LogOut, Play } from 'lucide-react';
import {
  getCarById,
  getMapById,
  LAP_OPTIONS,
  MAPS,
  TIME_OPTIONS,
  WEATHER_OPTIONS,
  type ChatMessage,
  type LobbyState,
  type LobbySummary,
  type MapId,
  type TimeOfDayId,
  type WeatherId,
} from '../shared/gameData';
import { getTierFromRp, isTierCompatible } from '../shared/ranking';

interface LobbyViewProps {
  connected: boolean;
  playersOnline?: number;
  lobbies: LobbySummary[];
  activeLobby: LobbyState | null;
  selfId: string;
  playerRp: number;
  onJoinLobby: (lobbyId: string) => void;
  onJoinParty: (code: string) => void;
  onCreateLobby: (opts: {
    name: string;
    isPrivate: boolean;
    mapId: MapId;
    weather: WeatherId;
    timeOfDay: TimeOfDayId;
    laps: number;
    maxPlayers: number;
  }) => void;
  onLeaveLobby: () => void;
  onUpdateSettings: (opts: {
    mapId?: MapId;
    weather?: WeatherId;
    timeOfDay?: TimeOfDayId;
    laps?: number;
    fillBots?: boolean;
  }) => void;
  onToggleReady: (ready: boolean) => void;
  onStartRace: () => void;
  onSendChat: (text: string) => void;
  onPreviewWorld: (mapId: MapId, weather: WeatherId, timeOfDay: TimeOfDayId) => void;
  errorMsg: string | null;
  chat: ChatMessage[];
}

export function LobbyView({
  connected,
  playersOnline,
  lobbies,
  activeLobby,
  selfId,
  playerRp,
  onJoinLobby,
  onJoinParty,
  onCreateLobby,
  onLeaveLobby,
  onUpdateSettings,
  onToggleReady,
  onStartRace,
  onSendChat,
  onPreviewWorld,
  errorMsg,
  chat,
}: LobbyViewProps) {
  const [partyCodeInput, setPartyCodeInput] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [copied, setCopied] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [matchTierOnly, setMatchTierOnly] = useState(false);
  const playerRank = getTierFromRp(playerRp);

  // Create form state
  const [newName, setNewName] = useState('Horizon Circuit');
  const [newPrivate, setNewPrivate] = useState(false);
  const [newMap, setNewMap] = useState<MapId>('city');
  const [newWeather, setNewWeather] = useState<WeatherId>('rain');
  const [newTime, setNewTime] = useState<TimeOfDayId>('night');
  const [newLaps, setNewLaps] = useState(2);

  if (activeLobby) {
    const isHost = activeLobby.hostId === selfId;
    const selfPlayer = activeLobby.players.find((p) => p.id === selfId);
    const mapSpec = getMapById(activeLobby.mapId);

    const copyCode = () => {
      navigator.clipboard?.writeText(activeLobby.partyCode).catch(() => {});
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    };

    const submitChat = (e: React.FormEvent) => {
      e.preventDefault();
      if (chatDraft.trim()) {
        onSendChat(chatDraft.trim());
        setChatDraft('');
      }
    };

    return (
      <div className="fixed inset-x-4 top-20 bottom-4 z-20 flex flex-col lg:flex-row gap-4 max-w-6xl mx-auto pointer-events-auto">
        {/* Left: Lobby Controls & Roster */}
        <div className="hud-panel rounded-lg flex-1 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                {activeLobby.isPrivate ? 'Private Party' : 'Public Lobby'}
                <span aria-hidden="true">·</span>
                <span>{mapSpec.name}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{activeLobby.weather}</span>
                <span aria-hidden="true">·</span>
                <span>{activeLobby.laps} Laps</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-white leading-tight mt-0.5">
                {activeLobby.name}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={copyCode}
                className="px-3 py-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs flex items-center gap-2 cursor-pointer"
              >
                <span className="text-slate-400">Party Code</span>
                <span className="font-mono-num font-bold text-amber-400 tracking-wider">
                  {activeLobby.partyCode}
                </span>
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-300" />}
              </button>
              <button
                onClick={onLeaveLobby}
                className="px-3 py-1.5 rounded border border-red-500/35 hover:bg-red-500/15 text-xs text-red-300 flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave
              </button>
            </div>
          </div>

          {/* Host Race Settings */}
          <div className="p-4 border-b border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-black/20">
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Track</span>
              <select
                disabled={!isHost}
                value={activeLobby.mapId}
                onChange={(e) => {
                  const m = e.target.value as MapId;
                  onUpdateSettings({ mapId: m });
                  onPreviewWorld(m, activeLobby.weather, activeLobby.timeOfDay);
                }}
                className="w-full bg-[#101620] border border-white/15 rounded px-2 py-1.5 text-white text-xs outline-none focus:border-amber-400 disabled:opacity-60"
              >
                {MAPS.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Weather</span>
              <select
                disabled={!isHost}
                value={activeLobby.weather}
                onChange={(e) => {
                  const w = e.target.value as WeatherId;
                  onUpdateSettings({ weather: w });
                  onPreviewWorld(activeLobby.mapId, w, activeLobby.timeOfDay);
                }}
                className="w-full bg-[#101620] border border-white/15 rounded px-2 py-1.5 text-white text-xs outline-none focus:border-amber-400 disabled:opacity-60"
              >
                {WEATHER_OPTIONS.map((w) => (
                  <option key={w.id} value={w.id}>{w.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Time of Day</span>
              <select
                disabled={!isHost}
                value={activeLobby.timeOfDay}
                onChange={(e) => {
                  const t = e.target.value as TimeOfDayId;
                  onUpdateSettings({ timeOfDay: t });
                  onPreviewWorld(activeLobby.mapId, activeLobby.weather, t);
                }}
                className="w-full bg-[#101620] border border-white/15 rounded px-2 py-1.5 text-white text-xs outline-none focus:border-amber-400 disabled:opacity-60"
              >
                {TIME_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Laps</span>
              <select
                disabled={!isHost}
                value={activeLobby.laps}
                onChange={(e) => onUpdateSettings({ laps: Number(e.target.value) })}
                className="w-full bg-[#101620] border border-white/15 rounded px-2 py-1.5 text-white text-xs outline-none focus:border-amber-400 disabled:opacity-60"
              >
                {LAP_OPTIONS.map((l) => (
                  <option key={l} value={l}>{l} {l === 1 ? 'Lap' : 'Laps'}</option>
                ))}
              </select>
            </label>
          </div>

          {/* Roster */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-1">
              <span>Grid Roster ({activeLobby.players.length}/{activeLobby.maxPlayers})</span>
              {isHost && (
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={activeLobby.fillBots}
                    onChange={(e) => onUpdateSettings({ fillBots: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Fill empty slots with AI racers
                </label>
              )}
            </div>

            {activeLobby.players.map((p) => {
              const car = getCarById(p.carId);
              return (
                <div
                  key={p.id}
                  className="p-3 rounded bg-white/[0.03] border border-white/10 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-3 h-8 rounded-sm shrink-0"
                      style={{ backgroundColor: p.customization.paintColor || car.defaultColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate flex items-center gap-2 flex-wrap">
                        <span>{p.name}</span>
                        {(() => {
                          const tr = getTierFromRp(p.rp ?? 0).tier;
                          return (
                            <span className={`px-1.5 py-[1px] rounded text-[10px] font-semibold uppercase tracking-wider border ${tr.bgClass} ${tr.borderClass} ${tr.textClass}`}>
                              {tr.label}
                            </span>
                          );
                        })()}
                        {p.id === selfId && <span className="text-xs text-amber-400 font-normal">You</span>}
                        {p.id === activeLobby.hostId && <span className="text-xs text-cyan-400 font-normal">Host</span>}
                      </div>
                      <div className="text-xs text-slate-400">
                        {car.name} · {p.isBot ? 'Bot (Tier-Matched)' : 'Player'}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs font-medium shrink-0">
                    {p.ready || p.id === activeLobby.hostId ? (
                      <span className="text-emerald-400">Ready</span>
                    ) : (
                      <span className="text-slate-400">Waiting</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Action Footer */}
          <div className="p-4 border-t border-white/10 flex items-center justify-between gap-3 bg-black/25">
            {isHost ? (
              <button
                onClick={onStartRace}
                className="w-full py-3 px-6 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-lg font-bold tracking-wide rounded flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
                Start Race
              </button>
            ) : (
              <button
                onClick={() => onToggleReady(!selfPlayer?.ready)}
                className={`w-full py-3 px-6 font-display text-lg font-bold tracking-wide rounded transition-colors cursor-pointer ${
                  selfPlayer?.ready
                    ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                {selfPlayer?.ready ? 'Ready — Waiting for Host' : 'Set Ready'}
              </button>
            )}
          </div>
        </div>

        {/* Right: Live Lobby Text Chat */}
        <div className="hud-panel rounded-lg w-full lg:w-80 flex flex-col overflow-hidden max-h-64 lg:max-h-none">
          <div className="px-4 py-3 border-b border-white/10 text-sm font-semibold text-white">
            Lobby Chat
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-3 space-y-2">
            {chat.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-6">Say hello to the grid.</div>
            ) : (
              chat.map((m) => (
                <div key={m.id} className="text-xs leading-relaxed break-words">
                  <span className={m.system ? 'text-amber-400 font-medium' : 'text-cyan-300 font-semibold'}>
                    {m.senderName}:{' '}
                  </span>
                  <span className="text-slate-200">{m.text}</span>
                </div>
              ))
            )}
          </div>
          <form onSubmit={submitChat} className="p-3 border-t border-white/10 flex gap-2">
            <input
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              maxLength={180}
              placeholder="Write a message..."
              className="flex-1 bg-black/40 border border-white/15 rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed right-4 top-20 bottom-4 w-[min(460px,calc(100vw-2rem))] z-20 flex flex-col gap-3 pointer-events-auto">
      <div className="hud-panel rounded-lg flex flex-col h-full overflow-hidden">
        <div className="p-4 border-b border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-white leading-none">Online Lobbies</h2>
              <p className="text-xs text-slate-400 mt-1">
                {connected
                  ? `Connected · ${Math.max(1, playersOnline ?? 1)} online`
                  : 'Reconnecting to server...'}
              </p>
            </div>
            <button
              onClick={() => setShowCreate((v) => !v)}
              className="px-3 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCreate ? 'Browse' : 'Create'}
            </button>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded bg-red-500/15 border border-red-500/40 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Join Party by Code */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = partyCodeInput.trim().toUpperCase();
              if (clean.length >= 4) onJoinParty(clean);
            }}
            className="flex gap-2"
          >
            <input
              value={partyCodeInput}
              onChange={(e) => setPartyCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
              placeholder="Enter friend's party code (e.g. APX7K2)"
              className="flex-1 bg-black/40 border border-white/15 rounded px-3 py-2 text-xs text-white font-mono-num uppercase tracking-wider outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Join Party
            </button>
          </form>

          {/* Tier Matchmaking Bar */}
          {!showCreate && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2 text-xs">
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-semibold ${playerRank.tier.bgClass} ${playerRank.tier.borderClass} ${playerRank.tier.textClass}`}>
                  <Shield className="w-3 h-3" />
                  {playerRank.tier.label}
                </span>
                <span className="font-mono-num text-slate-400">{playerRank.rp} RP</span>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matchTierOnly}
                    onChange={(e) => setMatchTierOnly(e.target.checked)}
                    className="accent-amber-500"
                  />
                  My Tier Only
                </label>
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => {
                    const compatible = lobbies
                      .filter((l) => l.status === 'waiting' && l.playerCount < l.maxPlayers)
                      .sort((a, b) => Math.abs((a.avgRp ?? playerRp) - playerRp) - Math.abs((b.avgRp ?? playerRp) - playerRp));
                    if (compatible.length > 0) {
                      onJoinLobby(compatible[0].id);
                    } else {
                      onCreateLobby({
                        name: `${playerRank.tier.label} Ranked Cup`,
                        isPrivate: false,
                        mapId: 'alpine',
                        weather: 'sunny',
                        timeOfDay: 'sunset',
                        laps: 2,
                        maxPlayers: 6,
                      });
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 text-cyan-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  Find Match
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-4 space-y-2.5">
          {showCreate ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                onCreateLobby({
                  name: newName,
                  isPrivate: newPrivate,
                  mapId: newMap,
                  weather: newWeather,
                  timeOfDay: newTime,
                  laps: newLaps,
                  maxPlayers: 6,
                });
              }}
            >
              <label className="block space-y-1 text-xs">
                <span className="text-slate-300">Lobby Name</span>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={30}
                  className="w-full bg-black/40 border border-white/15 rounded px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Map</span>
                  <select
                    value={newMap}
                    onChange={(e) => {
                      const m = e.target.value as MapId;
                      setNewMap(m);
                      onPreviewWorld(m, newWeather, newTime);
                    }}
                    className="w-full bg-[#101620] border border-white/15 rounded px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400"
                  >
                    {MAPS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Weather</span>
                  <select
                    value={newWeather}
                    onChange={(e) => {
                      const w = e.target.value as WeatherId;
                      setNewWeather(w);
                      onPreviewWorld(newMap, w, newTime);
                    }}
                    className="w-full bg-[#101620] border border-white/15 rounded px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400"
                  >
                    {WEATHER_OPTIONS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Time of Day</span>
                  <select
                    value={newTime}
                    onChange={(e) => {
                      const t = e.target.value as TimeOfDayId;
                      setNewTime(t);
                      onPreviewWorld(newMap, newWeather, t);
                    }}
                    className="w-full bg-[#101620] border border-white/15 rounded px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400"
                  >
                    {TIME_OPTIONS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Laps</span>
                  <select
                    value={newLaps}
                    onChange={(e) => setNewLaps(Number(e.target.value))}
                    className="w-full bg-[#101620] border border-white/15 rounded px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400"
                  >
                    {LAP_OPTIONS.map((l) => <option key={l} value={l}>{l} {l === 1 ? 'Lap' : 'Laps'}</option>)}
                  </select>
                </label>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newPrivate}
                  onChange={(e) => setNewPrivate(e.target.checked)}
                  className="accent-amber-500"
                />
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                Private Party (invite friends via Party Code)
              </label>

              <button
                type="submit"
                disabled={!connected}
                className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-sm rounded cursor-pointer"
              >
                {newPrivate ? 'Create Private Party' : 'Create Public Lobby'}
              </button>
            </form>
          ) : (
            lobbies
              .filter((l) => !matchTierOnly || l.humanCount === 0 || isTierCompatible(playerRp, l.avgRp ?? playerRp, 1))
              .map((l) => {
                const mapSpec = getMapById(l.mapId);
                const lobbyTier = getTierFromRp(l.humanCount > 0 ? (l.avgRp ?? playerRp) : playerRp).tier;
                const matched = l.humanCount === 0 || isTierCompatible(playerRp, l.avgRp ?? playerRp, 1);
                return (
                  <div
                    key={l.id}
                    onMouseEnter={() => onPreviewWorld(l.mapId, l.weather, l.timeOfDay)}
                    className="p-3.5 rounded bg-white/[0.03] border border-white/10 hover:border-amber-400/55 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-display text-lg font-bold text-white leading-none truncate">
                          {l.name}
                        </span>
                        <span className={`px-1.5 py-[1px] rounded text-[10px] font-semibold uppercase tracking-wider border shrink-0 ${lobbyTier.bgClass} ${lobbyTier.borderClass} ${lobbyTier.textClass}`}>
                          {lobbyTier.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>{mapSpec.name}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{l.weather}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{l.timeOfDay}</span>
                        <span aria-hidden="true">·</span>
                        <span>{l.laps} laps</span>
                      </div>
                      <div className="text-xs text-slate-300 flex items-center gap-3">
                        <span className="flex items-center gap-1 font-mono-num">
                          <Users className="w-3.5 h-3.5 text-cyan-400" />
                          {l.humanCount}/{l.maxPlayers}
                        </span>
                        <span className="capitalize text-slate-400">{l.status}</span>
                        {matched && (
                          <span className="text-[10px] font-semibold text-emerald-300">Tier Match</span>
                        )}
                      </div>
                    </div>
                    <button
                      disabled={!connected}
                      onClick={() => onJoinLobby(l.id)}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Join
                    </button>
                  </div>
                );
              })
          )}
        </div>
      </div>
    </div>
  );
}
