import {
  CARS,
  computeEffectiveStats,
  createDefaultCustomization,
  createDefaultUpgrades,
  getRewardForPlacement,
  type CarCustomization,
  type CarUpgrades,
  type LobbyPlayerSummary,
  type LobbyState,
  type MapId,
  type RacerTelemetry,
  type TimeOfDayId,
  type WeatherId,
} from '../shared/gameData';
import { getSpawnTransform, getTrackDefinition } from '../shared/trackData';
import { getBotSpeedFactorForTier, getTierFromRp } from '../shared/ranking';

const BOT_NAMES = ['Vortex_AI', 'Kairo_GT', 'NovaDrift'];
const BOT_COLORS = ['#0EA5E9', '#10B981', '#F59E0B'];

interface LocalBot {
  id: string;
  laneOffset: number;
  speedFactor: number;
  fraction: number;
  finished: boolean;
  finishTimeMs?: number;
  bestLapMs?: number;
  lapStartMs: number;
  lastLap: number;
  telemetry: RacerTelemetry;
}

export interface OfflineRaceCallbacks {
  onLobbyState: (lobby: LobbyState) => void;
  onCountdown: (value: number) => void;
  onRaceTick: (elapsedMs: number, racers: RacerTelemetry[]) => void;
  onRaceFinishedSelf: (payload: {
    placement: number;
    finishTimeMs: number;
    bestLapMs: number;
    driftScore: number;
    rewardCredits: number;
    rewardXp: number;
    mapId: MapId;
    weather: WeatherId;
    laps: number;
  }) => void;
}

/**
 * Local single-player fallback used ONLY when the live WebSocket multiplayer server
 * is unavailable (for example, when hosted as a static HTML5 build without a backend).
 */
export class OfflineRaceController {
  private cb: OfflineRaceCallbacks;
  private lobby: LobbyState | null = null;
  private bots: LocalBot[] = [];
  private selfId = 'local_self';
  private countdownTimer: number | null = null;
  private tickTimer: number | null = null;
  private lastTickMs = 0;
  private raceStartTime = 0;
  private finishOrder: string[] = [];
  private selfFinished = false;
  private selfLapStartMs = 0;
  private selfLastLap = 1;
  private selfBestLapMs: number | undefined;
  private activePlayerRp = 0;

  constructor(cb: OfflineRaceCallbacks) {
    this.cb = cb;
  }

  public isActive(): boolean {
    return this.lobby !== null;
  }

  public start(opts: {
    playerName: string;
    carId: string;
    customization: CarCustomization;
    upgrades: CarUpgrades;
    mapId: MapId;
    weather: WeatherId;
    timeOfDay: TimeOfDayId;
    laps: number;
    playerRp?: number;
  }): void {
    this.stop();
    this.activePlayerRp = Math.max(0, Math.round(opts.playerRp ?? 0));
    const rankInfo = getTierFromRp(this.activePlayerRp);
    const track = getTrackDefinition(opts.mapId);
    const selfSpawn = getSpawnTransform(track, 0);
    const players: LobbyPlayerSummary[] = [
      {
        id: this.selfId,
        name: opts.playerName || 'Racer',
        carId: opts.carId,
        customization: opts.customization,
        upgrades: opts.upgrades,
        ready: true,
        isBot: false,
        rp: this.activePlayerRp,
        driftScore: 0,
        lap: 1,
      },
    ];

    this.bots = BOT_NAMES.map((name, i) => {
      const botId = `offline_bot_${i}`;
      const car = CARS[(i + 1) % CARS.length];
      const custom = createDefaultCustomization(car.id);
      custom.paintColor = BOT_COLORS[i % BOT_COLORS.length];
      const slotIdx = i + 1;
      const spawn = getSpawnTransform(track, slotIdx);
      players.push({
        id: botId,
        name,
        carId: car.id,
        customization: custom,
        upgrades: createDefaultUpgrades(),
        ready: true,
        isBot: true,
        rp: Math.max(0, rankInfo.tier.minRp + ((i * 55) % 160)),
        driftScore: 0,
        lap: 1,
      });
      return {
        id: botId,
        laneOffset: ((i % 3) - 1) * 3.1,
        speedFactor: getBotSpeedFactorForTier(rankInfo.tier, i),
        fraction: -((4 + Math.floor(slotIdx / 2) * 4) / track.samples.length),
        finished: false,
        lapStartMs: 0,
        lastLap: 1,
        telemetry: {
          id: botId,
          x: spawn.x,
          y: spawn.y,
          z: spawn.z,
          yaw: spawn.yaw,
          vx: 0,
          vz: 0,
          speed: 0,
          steer: 0,
          drifting: false,
          nitrous: false,
          braking: false,
          lap: 1,
          progress: 0,
          driftScore: 0,
          finished: false,
        },
      };
    });

    this.finishOrder = [];
    this.selfFinished = false;
    this.selfBestLapMs = undefined;
    this.selfLastLap = 1;
    this.lobby = {
      id: 'offline_quick_race',
      name: `${opts.playerName || 'Racer'}'s Race`,
      partyCode: 'LOCAL',
      isPrivate: true,
      mapId: opts.mapId,
      weather: opts.weather,
      timeOfDay: opts.timeOfDay,
      laps: opts.laps,
      maxPlayers: 4,
      status: 'countdown',
      hostId: this.selfId,
      playerCount: players.length,
      humanCount: 1,
      fillBots: true,
      players,
      countdownRemaining: 3,
      raceElapsedMs: 0,
      chat: [
        {
          id: 'offline_notice',
          senderId: 'system',
          senderName: 'Race Control',
          text: 'Offline mode active — racing local AI opponents.',
          timestamp: Date.now(),
          system: true,
        },
      ],
    };

    void selfSpawn;
    this.cb.onLobbyState({ ...this.lobby, players: [...this.lobby.players] });
    this.cb.onCountdown(3);

    this.countdownTimer = window.setInterval(() => {
      if (!this.lobby) return;
      this.lobby.countdownRemaining -= 1;
      if (this.lobby.countdownRemaining > 0) {
        this.cb.onCountdown(this.lobby.countdownRemaining);
        this.cb.onLobbyState({ ...this.lobby, players: [...this.lobby.players] });
      } else {
        if (this.countdownTimer !== null) window.clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        this.lobby.status = 'racing';
        this.raceStartTime = Date.now();
        this.selfLapStartMs = this.raceStartTime;
        this.lastTickMs = this.raceStartTime;
        this.bots.forEach((b) => (b.lapStartMs = this.raceStartTime));
        this.cb.onCountdown(0);
        this.cb.onLobbyState({ ...this.lobby, players: [...this.lobby.players] });
        this.startLoop();
      }
    }, 1000);
  }

  private startLoop(): void {
    const rankTier = getTierFromRp(this.activePlayerRp).tier;
    const baseTopMs = this.lobby
      ? (computeEffectiveStats(this.lobby.players[0].carId, this.lobby.players[0].upgrades).topSpeed / 3.6) * 0.9
      : 54;

    this.tickTimer = window.setInterval(() => {
      if (!this.lobby || this.lobby.status !== 'racing') return;
      const now = Date.now();
      const dt = Math.min(0.1, (now - this.lastTickMs) / 1000);
      this.lastTickMs = now;
      const elapsedSec = (now - this.raceStartTime) / 1000;
      const track = getTrackDefinition(this.lobby.mapId);
      const weatherGrip = this.lobby.weather === 'snow' ? 0.88 : this.lobby.weather === 'rain' ? 0.93 : 1.0;

      for (const b of this.bots) {
        if (b.finished) continue;
        const n = track.samples.length;
        const currIdx = Math.floor((((b.fraction % 1) + 1) % 1) * n) % n;
        const lookPt = track.samples[(currIdx + 8) % n];
        const curveAbs = Math.min(Math.abs(lookPt.curvature) * 18, 1);
        const botNitro = curveAbs < 0.06 && Math.sin(elapsedSec * 0.65 + b.speedFactor * 10) > 0.82;
        const speed =
          baseTopMs *
          b.speedFactor *
          weatherGrip *
          (botNitro ? rankTier.botNitroMult : 1) *
          (1 - curveAbs * rankTier.botCornerBrake) *
          Math.min(1, elapsedSec / 2.2);

        const prevFrac = b.fraction;
        b.fraction += (speed * dt) / track.totalLength;
        const clamped = Math.max(0, b.fraction);
        const nextIdx = Math.floor((((b.fraction % 1) + 1) % 1) * n) % n;
        const nextPt = track.samples[nextIdx];
        const lateral = Math.max(-track.width * 0.32, Math.min(track.width * 0.32, b.laneOffset + Math.sin(elapsedSec * 0.7 + b.laneOffset) * 1.6));
        const lap = Math.max(1, Math.floor(clamped) + 1);

        if (lap > b.lastLap && lap <= this.lobby.laps) {
          const lapMs = now - b.lapStartMs;
          b.lapStartMs = now;
          if (lapMs > 4000 && (!b.bestLapMs || lapMs < b.bestLapMs)) b.bestLapMs = lapMs;
          b.lastLap = lap;
        }

        b.telemetry = {
          id: b.id,
          x: nextPt.x + nextPt.nx * lateral,
          y: nextPt.y,
          z: nextPt.z + nextPt.nz * lateral,
          yaw: Math.atan2(nextPt.tx, nextPt.tz),
          vx: nextPt.tx * speed,
          vz: nextPt.tz * speed,
          speed,
          steer: Math.max(-0.5, Math.min(0.5, lookPt.curvature * 14)),
          drifting: curveAbs > 0.42 && speed > 22,
          nitrous: botNitro,
          braking: curveAbs > 0.55,
          lap: Math.min(lap, this.lobby.laps),
          progress: clamped,
          driftScore: Math.round(b.telemetry.driftScore + (curveAbs > 0.42 ? speed * dt * 12 : 0)),
          finished: false,
        };

        if (prevFrac < this.lobby.laps && b.fraction >= this.lobby.laps) {
          b.finished = true;
          b.telemetry.finished = true;
          b.finishTimeMs = Math.max(1000, now - this.raceStartTime);
          this.finishOrder.push(b.id);
          const pEntry = this.lobby.players.find((p) => p.id === b.id);
          if (pEntry) {
            pEntry.placement = this.finishOrder.length;
            pEntry.finishTimeMs = b.finishTimeMs;
            pEntry.bestLapMs = b.bestLapMs ?? Math.round(b.finishTimeMs / this.lobby.laps);
            pEntry.driftScore = b.telemetry.driftScore;
            pEntry.lap = this.lobby.laps;
          }
        }
      }

      this.cb.onRaceTick(now - this.raceStartTime, this.bots.map((b) => b.telemetry));
    }, 50);
  }

  public submitTelemetry(data: RacerTelemetry & { finished: boolean }): void {
    if (!this.lobby || this.lobby.status !== 'racing' || this.selfFinished) return;
    const now = Date.now();
    if (data.lap > this.selfLastLap) {
      const lapMs = now - this.selfLapStartMs;
      this.selfLapStartMs = now;
      if (lapMs > 4000 && (!this.selfBestLapMs || lapMs < this.selfBestLapMs)) {
        this.selfBestLapMs = lapMs;
      }
      this.selfLastLap = data.lap;
    }

    const selfEntry = this.lobby.players.find((p) => p.id === this.selfId);
    if (selfEntry) {
      selfEntry.driftScore = data.driftScore;
      selfEntry.lap = data.lap;
    }

    if (data.finished && data.progress >= this.lobby.laps - 0.05) {
      this.selfFinished = true;
      const elapsed = Math.max(1000, now - this.raceStartTime);
      this.finishOrder.push(this.selfId);
      const placement = this.finishOrder.length;
      const bestLapMs = this.selfBestLapMs ?? Math.round(elapsed / this.lobby.laps);
      const reward = getRewardForPlacement(placement, this.lobby.laps, data.driftScore, this.lobby.players.length);

      if (selfEntry) {
        selfEntry.placement = placement;
        selfEntry.finishTimeMs = elapsed;
        selfEntry.bestLapMs = bestLapMs;
        selfEntry.rewardCredits = reward.credits;
        selfEntry.rewardXp = reward.xp;
      }

      // Rank remaining AI opponents cleanly for podium standings
      const remaining = this.bots
        .filter((b) => !b.finished)
        .sort((a, b) => b.telemetry.progress - a.telemetry.progress);
      for (const b of remaining) {
        b.finished = true;
        b.telemetry.finished = true;
        this.finishOrder.push(b.id);
        const doneFrac = Math.max(0.05, Math.min(this.lobby.laps, b.telemetry.progress));
        const remFrac = Math.max(0, this.lobby.laps - doneFrac);
        const estTime = Math.round(elapsed + remFrac * (elapsed / Math.max(0.25, doneFrac)));
        const pEntry = this.lobby.players.find((p) => p.id === b.id);
        if (pEntry) {
          pEntry.placement = this.finishOrder.length;
          pEntry.finishTimeMs = estTime;
          pEntry.bestLapMs = b.bestLapMs ?? Math.round(estTime / this.lobby.laps);
          pEntry.driftScore = b.telemetry.driftScore;
          pEntry.lap = this.lobby.laps;
        }
      }

      this.lobby.status = 'finished';
      if (this.tickTimer !== null) {
        window.clearInterval(this.tickTimer);
        this.tickTimer = null;
      }
      this.cb.onLobbyState({ ...this.lobby, players: [...this.lobby.players] });
      this.cb.onRaceFinishedSelf({
        placement,
        finishTimeMs: elapsed,
        bestLapMs,
        driftScore: data.driftScore,
        rewardCredits: reward.credits,
        rewardXp: reward.xp,
        mapId: this.lobby.mapId,
        weather: this.lobby.weather,
        laps: this.lobby.laps,
      });
    }
  }

  public stop(): void {
    if (this.countdownTimer !== null) window.clearInterval(this.countdownTimer);
    if (this.tickTimer !== null) window.clearInterval(this.tickTimer);
    this.countdownTimer = null;
    this.tickTimer = null;
    this.lobby = null;
    this.bots = [];
  }
}
