import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import {
  formatRaceTime,
  getCarById,
  MAPS,
  type LeaderboardEntry,
  type MapId,
} from '../shared/gameData';
import { fetchLeaderboard } from '../lib/profileService';

export function LeaderboardPanel() {
  const [filter, setFilter] = useState<MapId | 'all'>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchLeaderboard(filter)
      .then((rows) => {
        if (active) setEntries(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load leaderboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter]);

  return (
    <div className="fixed right-4 top-20 bottom-4 w-[min(560px,calc(100vw-2rem))] z-20 flex flex-col pointer-events-auto">
      <div className="hud-panel rounded-lg flex flex-col h-full overflow-hidden">
        <div className="p-4 border-b border-white/10 space-y-3">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-2xl font-bold text-white leading-none">Global Leaderboard</h2>
              <p className="text-xs text-slate-400 mt-1">Sign in or create an account to save your verified records.</p>
            </div>
          </div>

          <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                filter === 'all' ? 'bg-amber-500 text-slate-950' : 'bg-white/[0.06] text-slate-300 hover:bg-white/10'
              }`}
            >
              All Tracks
            </button>
            {MAPS.map((m) => (
              <button
                key={m.id}
                onClick={() => setFilter(m.id)}
                className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                  filter === m.id ? 'bg-amber-500 text-slate-950' : 'bg-white/[0.06] text-slate-300 hover:bg-white/10'
                }`}
              >
                {m.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-4">
          {loading ? (
            <div className="text-center text-xs text-slate-400 py-10">Loading standings...</div>
          ) : error ? (
            <div className="p-3 rounded bg-red-500/15 border border-red-500/35 text-xs text-red-200 break-words">
              Could not load standings right now.
            </div>
          ) : entries.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <div className="font-display text-lg text-slate-200">No records yet</div>
              <p className="text-xs text-slate-400 max-w-xs mx-auto">
                Finish a race while signed in to claim the top spot on this track.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="text-slate-400 border-b border-white/10">
                  <th className="py-2 pr-2 font-medium">#</th>
                  <th className="py-2 pr-2 font-medium">Racer</th>
                  <th className="py-2 pr-2 font-medium">Car</th>
                  <th className="py-2 pr-2 font-medium text-right">Best Lap</th>
                  <th className="py-2 pr-2 font-medium text-right">Drift</th>
                  <th className="py-2 font-medium text-right">Rating</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row, idx) => (
                  <tr key={row.id} className="border-b border-white/[0.06] text-slate-200">
                    <td className={`py-2.5 pr-2 font-mono-num font-bold ${idx === 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                      {idx + 1}
                    </td>
                    <td className="py-2.5 pr-2 font-semibold text-white truncate max-w-[130px]">{row.racerName}</td>
                    <td className="py-2.5 pr-2 text-slate-400 truncate max-w-[110px]">{getCarById(row.carId).name}</td>
                    <td className="py-2.5 pr-2 text-right font-mono-num">{formatRaceTime(row.bestLapMs)}</td>
                    <td className="py-2.5 pr-2 text-right font-mono-num text-amber-300">
                      {row.driftScore.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right font-mono-num font-semibold text-cyan-300">
                      {row.rating.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
