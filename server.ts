import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import {
  CARS,
  computeEffectiveStats,
  createDefaultCustomization,
  createDefaultUpgrades,
  getRewardForPlacement,
  type CarCustomization,
  type CarUpgrades,
  type ChatMessage,
  type LobbyPlayerSummary,
  type LobbyState,
  type LobbyStatus,
  type LobbySummary,
  type MapId,
  type RacerTelemetry,
  type TimeOfDayId,
  type WeatherId,
} from './src/shared/gameData.ts';
import { getSpawnTransform, getTrackDefinition } from './src/shared/trackData.ts';
import { getBotSpeedFactorForTier, getTierFromRp } from './src/shared/ranking.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

interface ServerPlayer {
  id: string;
  name: string;
  carId: string;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  ready: boolean;
  isBot: boolean;
  socket?: WebSocket;
  telemetry: RacerTelemetry;
  finished: boolean;
  finishTimeMs?: number;
  bestLapMs?: number;
  lapStartMs: number;
  lastLap: number;
  placement?: number;
  rewardCredits?: number;
  rewardXp?: number;
  botLaneOffset: number;
  botSpeedFactor: number;
  botFraction: number;
  rp: number;
}

interface ServerLobby {
  id: string;
  name: string;
  partyCode: string;
  isPrivate: boolean;
  isPersistent: boolean;
  mapId: MapId;
  weather: WeatherId;
  timeOfDay: TimeOfDayId;
  laps: number;
  maxPlayers: number;
  status: LobbyStatus;
  hostId: string;
  fillBots: boolean;
  players: Map<string, ServerPlayer>;
  chat: ChatMessage[];
  countdownRemaining: number;
  countdownTimer?: NodeJS.Timeout;
  raceStartTime: number;
  raceElapsedMs: number;
  finishOrder: string[];
}

const BOT_NAMES = ['Vortex_AI', 'Kairo_GT', 'NovaDrift', 'Reyes_RS', 'Zeph_Apex'];
const BOT_COLORS = ['#0EA5E9', '#10B981', '#F59E0B', '#CBD5E1', '#EA580C'];

const lobbies = new Map<string, ServerLobby>();
const socketToMeta = new Map<WebSocket, { playerId: string; lobbyId: string | null }>();
const playerIdToSocket = new Map<string, WebSocket>();
const disconnectTimers = new Map<string, NodeJS.Timeout>();
const aliveSockets = new WeakSet<WebSocket>();

function sanitizeClientId(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  return /^[a-zA-Z0-9_-]{6,64}$/.test(cleaned) ? cleaned : null;
}

function getOnlineCount(): number {
  let count = 0;
  for (const ws of socketToMeta.keys()) {
    if (ws.readyState === WebSocket.OPEN) count += 1;
  }
  return count;
}

function genId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function genPartyCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function isValidMap(id: unknown): id is MapId {
  return id === 'jungle' || id === 'city' || id === 'desert' || id === 'alpine';
}

function isValidWeather(id: unknown): id is WeatherId {
  return id === 'sunny' || id === 'rain' || id === 'autumn' || id === 'snow' || id === 'dynamic';
}

function isValidTime(id: unknown): id is TimeOfDayId {
  return id === 'day' || id === 'sunset' || id === 'night' || id === 'cycle';
}

function createLobby(opts: {
  id?: string;
  name: string;
  isPrivate: boolean;
  isPersistent?: boolean;
  mapId: MapId;
  weather: WeatherId;
  timeOfDay: TimeOfDayId;
  laps: number;
  maxPlayers?: number;
  hostId?: string;
}): ServerLobby {
  let code = genPartyCode();
  while (Array.from(lobbies.values()).some((l) => l.partyCode === code)) {
    code = genPartyCode();
  }
  const lobby: ServerLobby = {
    id: opts.id ?? genId('lobby'),
    name: sanitizeText(opts.name, 32) || 'Apex Lobby',
    partyCode: code,
    isPrivate: opts.isPrivate,
    isPersistent: Boolean(opts.isPersistent),
    mapId: opts.mapId,
    weather: opts.weather,
    timeOfDay: opts.timeOfDay,
    laps: [1, 2, 3, 5].includes(opts.laps) ? opts.laps : 2,
    maxPlayers: Math.max(2, Math.min(6, opts.maxPlayers ?? 6)),
    status: 'waiting',
    hostId: opts.hostId ?? '',
    fillBots: true,
    players: new Map(),
    chat: [],
    countdownRemaining: 0,
    raceStartTime: 0,
    raceElapsedMs: 0,
    finishOrder: [],
  };
  lobbies.set(lobby.id, lobby);
  return lobby;
}

// Seed default public lobbies so players can jump straight into racing or join different maps/weathers
createLobby({
  id: 'public_jungle',
  name: 'Emerald Grand Prix',
  isPrivate: false,
  isPersistent: true,
  mapId: 'jungle',
  weather: 'sunny',
  timeOfDay: 'day',
  laps: 2,
  maxPlayers: 6,
});
createLobby({
  id: 'public_city',
  name: 'Neon Rain Sprint',
  isPrivate: false,
  isPersistent: true,
  mapId: 'city',
  weather: 'rain',
  timeOfDay: 'night',
  laps: 2,
  maxPlayers: 6,
});
createLobby({
  id: 'public_desert',
  name: 'Red Canyon Drift',
  isPrivate: false,
  isPersistent: true,
  mapId: 'desert',
  weather: 'autumn',
  timeOfDay: 'sunset',
  laps: 3,
  maxPlayers: 6,
});
createLobby({
  id: 'public_alpine',
  name: 'Alpine Snow Cup',
  isPrivate: false,
  isPersistent: true,
  mapId: 'alpine',
  weather: 'snow',
  timeOfDay: 'cycle',
  laps: 2,
  maxPlayers: 6,
});

function getLobbyAvgRp(lobby: ServerLobby): number {
  const humans = Array.from(lobby.players.values()).filter((p) => !p.isBot);
  if (humans.length === 0) return 0;
  return Math.round(humans.reduce((s, p) => s + (p.rp || 0), 0) / humans.length);
}

function summarizeLobby(lobby: ServerLobby): LobbySummary {
  const allPlayers = Array.from(lobby.players.values());
  const humanCount = allPlayers.filter((p) => !p.isBot).length;
  return {
    id: lobby.id,
    name: lobby.name,
    partyCode: lobby.partyCode,
    isPrivate: lobby.isPrivate,
    mapId: lobby.mapId,
    weather: lobby.weather,
    timeOfDay: lobby.timeOfDay,
    laps: lobby.laps,
    maxPlayers: lobby.maxPlayers,
    status: lobby.status,
    hostId: lobby.hostId,
    playerCount: allPlayers.length,
    humanCount,
    fillBots: lobby.fillBots,
    avgRp: getLobbyAvgRp(lobby),
  };
}

function serializeLobby(lobby: ServerLobby): LobbyState {
  const players: LobbyPlayerSummary[] = Array.from(lobby.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    carId: p.carId,
    customization: p.customization,
    upgrades: p.upgrades,
    ready: p.ready,
    isBot: p.isBot,
    rp: p.rp,
    placement: p.placement,
    finishTimeMs: p.finishTimeMs,
    bestLapMs: p.bestLapMs,
    driftScore: p.telemetry.driftScore,
    lap: p.telemetry.lap,
    rewardCredits: p.rewardCredits,
    rewardXp: p.rewardXp,
  }));

  return {
    ...summarizeLobby(lobby),
    players,
    countdownRemaining: lobby.countdownRemaining,
    raceElapsedMs: lobby.status === 'racing' ? Date.now() - lobby.raceStartTime : lobby.raceElapsedMs,
    chat: lobby.chat.slice(-40),
  };
}

function sendJson(ws: WebSocket | undefined, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Broken socket handled by close/heartbeat cleanup
  }
}

function broadcastToLobby(lobby: ServerLobby, payload: unknown): void {
  const encoded = JSON.stringify(payload);
  for (const p of lobby.players.values()) {
    if (!p.isBot && p.socket && p.socket.readyState === WebSocket.OPEN) {
      try {
        p.socket.send(encoded);
      } catch {
        // Broken socket handled by close/heartbeat cleanup
      }
    }
  }
}

function broadcastLobbyList(): void {
  const list = Array.from(lobbies.values())
    .filter((l) => !l.isPrivate)
    .map(summarizeLobby);
  const encoded = JSON.stringify({
    type: 'lobbies:list',
    lobbies: list,
    playersOnline: getOnlineCount(),
  });
  for (const ws of socketToMeta.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(encoded);
      } catch {
        // Broken socket handled by close/heartbeat cleanup
      }
    }
  }
}

function addSystemChat(lobby: ServerLobby, text: string): void {
  const msg: ChatMessage = {
    id: genId('msg'),
    senderId: 'system',
    senderName: 'Race Control',
    text,
    timestamp: Date.now(),
    system: true,
  };
  lobby.chat.push(msg);
  if (lobby.chat.length > 80) lobby.chat.shift();
  broadcastToLobby(lobby, { type: 'chat:message', message: msg });
}

function removeBots(lobby: ServerLobby): void {
  for (const [id, p] of Array.from(lobby.players.entries())) {
    if (p.isBot) lobby.players.delete(id);
  }
}

function ensureBotsForRace(lobby: ServerLobby): void {
  removeBots(lobby);
  if (!lobby.fillBots) return;
  const humans = Array.from(lobby.players.values()).filter((p) => !p.isBot).length;
  const targetTotal = Math.min(lobby.maxPlayers, Math.max(4, humans));
  const toAdd = Math.max(0, targetTotal - humans);
  const track = getTrackDefinition(lobby.mapId);

  for (let i = 0; i < toAdd; i++) {
    const botId = `bot_${lobby.id}_${i}`;
    const slotIdx = humans + i;
    const spawn = getSpawnTransform(track, slotIdx);
    const car = CARS[(i + 1) % CARS.length];
    const custom = createDefaultCustomization(car.id);
    custom.paintColor = BOT_COLORS[i % BOT_COLORS.length];
    const lobbyRank = getTierFromRp(getLobbyAvgRp(lobby));
    const botRp = Math.max(0, lobbyRank.tier.minRp + ((i * 55) % 180));
    const bot: ServerPlayer = {
      id: botId,
      name: BOT_NAMES[i % BOT_NAMES.length],
      carId: car.id,
      customization: custom,
      upgrades: createDefaultUpgrades(),
      ready: true,
      isBot: true,
      rp: botRp,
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
      finished: false,
      lapStartMs: 0,
      lastLap: 1,
      botLaneOffset: ((i % 3) - 1) * 3.1,
      botSpeedFactor: getBotSpeedFactorForTier(lobbyRank.tier, i),
      botFraction: -((4 + Math.floor(slotIdx / 2) * 4) / track.samples.length),
    };
    lobby.players.set(botId, bot);
  }
}

function resetPlayerForRace(player: ServerPlayer, lobby: ServerLobby, slotIdx: number): void {
  const track = getTrackDefinition(lobby.mapId);
  const spawn = getSpawnTransform(track, slotIdx);
  player.finished = false;
  player.finishTimeMs = undefined;
  player.bestLapMs = undefined;
  player.lapStartMs = 0;
  player.lastLap = 1;
  player.placement = undefined;
  player.rewardCredits = undefined;
  player.rewardXp = undefined;
  player.botFraction = -((4 + Math.floor(slotIdx / 2) * 4) / track.samples.length);
  player.telemetry = {
    id: player.id,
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
  };
}

function startCountdown(lobby: ServerLobby): void {
  if (lobby.status === 'countdown' || lobby.status === 'racing') return;
  ensureBotsForRace(lobby);
  lobby.finishOrder = [];
  let idx = 0;
  for (const p of lobby.players.values()) {
    resetPlayerForRace(p, lobby, idx++);
  }

  lobby.status = 'countdown';
  lobby.countdownRemaining = 3;
  broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
  broadcastToLobby(lobby, { type: 'race:countdown', value: 3 });
  broadcastLobbyList();

  if (lobby.countdownTimer) clearInterval(lobby.countdownTimer);
  lobby.countdownTimer = setInterval(() => {
    lobby.countdownRemaining -= 1;
    if (lobby.countdownRemaining > 0) {
      broadcastToLobby(lobby, { type: 'race:countdown', value: lobby.countdownRemaining });
      broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
    } else {
      if (lobby.countdownTimer) clearInterval(lobby.countdownTimer);
      lobby.countdownTimer = undefined;
      lobby.status = 'racing';
      lobby.raceStartTime = Date.now();
      lobby.raceElapsedMs = 0;
      for (const p of lobby.players.values()) {
        p.lapStartMs = lobby.raceStartTime;
      }
      broadcastToLobby(lobby, { type: 'race:countdown', value: 0 });
      broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
      addSystemChat(lobby, `Race started on ${lobby.mapId.toUpperCase()} (${lobby.laps} laps, ${lobby.weather}).`);
      broadcastLobbyList();
    }
  }, 1000);
}

function finalizePlayer(lobby: ServerLobby, player: ServerPlayer): void {
  if (player.finished) return;
  player.finished = true;
  player.telemetry.finished = true;
  const elapsed = Math.max(1000, Date.now() - lobby.raceStartTime);
  player.finishTimeMs = elapsed;
  if (!player.bestLapMs || elapsed / lobby.laps < player.bestLapMs) {
    player.bestLapMs = Math.round(elapsed / lobby.laps);
  }
  lobby.finishOrder.push(player.id);
  const placement = lobby.finishOrder.length;
  player.placement = placement;
  const reward = getRewardForPlacement(placement, lobby.laps, player.telemetry.driftScore, lobby.players.size);
  player.rewardCredits = reward.credits;
  player.rewardXp = reward.xp;

  if (!player.isBot) {
    sendJson(player.socket, {
      type: 'race:finished_self',
      placement,
      finishTimeMs: elapsed,
      bestLapMs: player.bestLapMs,
      driftScore: player.telemetry.driftScore,
      rewardCredits: reward.credits,
      rewardXp: reward.xp,
      mapId: lobby.mapId,
      weather: lobby.weather,
      laps: lobby.laps,
    });
  }

  addSystemChat(lobby, `${player.name} finished P${placement}.`);

  const allHumans = Array.from(lobby.players.values()).filter((p) => !p.isBot);
  const allHumansDone = allHumans.length > 0 && allHumans.every((p) => p.finished);
  if (allHumansDone) {
    // Assign remaining bots placements based on progress so scoreboard is complete
    const remainingBots = Array.from(lobby.players.values())
      .filter((p) => !p.finished)
      .sort((a, b) => b.telemetry.progress - a.telemetry.progress);
    for (const bot of remainingBots) {
      bot.finished = true;
      bot.telemetry.finished = true;
      bot.placement = ++lobby.finishOrder.length;
      const doneFrac = Math.max(0.05, Math.min(lobby.laps, bot.telemetry.progress));
      const remainingFrac = Math.max(0, lobby.laps - doneFrac);
      const paceMsPerLap = elapsed / Math.max(0.25, doneFrac);
      bot.finishTimeMs = Math.round(elapsed + remainingFrac * paceMsPerLap);
      bot.bestLapMs = bot.bestLapMs ?? Math.round(bot.finishTimeMs / lobby.laps);
      bot.telemetry.lap = lobby.laps;
    }
    lobby.status = 'finished';
    lobby.raceElapsedMs = elapsed;
    broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
    broadcastLobbyList();
  } else {
    broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
  }
}

function leaveCurrentLobby(ws: WebSocket): void {
  const meta = socketToMeta.get(ws);
  if (!meta || !meta.lobbyId) return;
  const lobby = lobbies.get(meta.lobbyId);
  meta.lobbyId = null;
  if (!lobby) return;

  const leaving = lobby.players.get(meta.playerId);
  lobby.players.delete(meta.playerId);
  if (leaving) {
    addSystemChat(lobby, `${leaving.name} left the lobby.`);
  }

  const remainingHumans = Array.from(lobby.players.values()).filter((p) => !p.isBot);
  if (remainingHumans.length === 0) {
    if (lobby.countdownTimer) {
      clearInterval(lobby.countdownTimer);
      lobby.countdownTimer = undefined;
    }
    removeBots(lobby);
    lobby.status = 'waiting';
    lobby.hostId = '';
    lobby.countdownRemaining = 0;
    lobby.finishOrder = [];
    if (!lobby.isPersistent) {
      lobbies.delete(lobby.id);
    }
  } else {
    if (lobby.hostId === meta.playerId) {
      lobby.hostId = remainingHumans[0].id;
    }
    if (lobby.status === 'racing' && remainingHumans.every((p) => p.finished)) {
      lobby.status = 'finished';
    }
    broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
  }
  broadcastLobbyList();
}

function joinLobbyInternal(
  ws: WebSocket,
  lobby: ServerLobby,
  playerData: {
    id: string;
    name: string;
    carId: string;
    customization?: CarCustomization;
    upgrades?: CarUpgrades;
    rp?: number;
  },
): void {
  leaveCurrentLobby(ws);
  const meta = socketToMeta.get(ws);
  if (!meta) return;

  if (lobby.players.size >= lobby.maxPlayers) {
    // Try evicting a bot if a human wants to join
    const bot = Array.from(lobby.players.values()).find((p) => p.isBot);
    if (bot && lobby.status === 'waiting') {
      lobby.players.delete(bot.id);
    } else {
      sendJson(ws, { type: 'error', message: 'Lobby is full.' });
      return;
    }
  }

  if (lobby.status === 'racing' && lobby.players.size >= lobby.maxPlayers) {
    sendJson(ws, { type: 'error', message: 'Race already in progress.' });
    return;
  }

  const safeCarId = CARS.some((c) => c.id === playerData.carId) ? playerData.carId : 'apex_gtr';
  const track = getTrackDefinition(lobby.mapId);
  const slotIdx = lobby.players.size;
  const spawn = getSpawnTransform(track, slotIdx);

  const player: ServerPlayer = {
    id: meta.playerId,
    name: sanitizeText(playerData.name, 20) || 'Racer',
    carId: safeCarId,
    customization: playerData.customization ?? createDefaultCustomization(safeCarId),
    upgrades: playerData.upgrades ?? createDefaultUpgrades(),
    ready: false,
    isBot: false,
    rp: Math.max(0, Math.min(20000, Math.round(Number(playerData.rp) || 0))),
    socket: ws,
    telemetry: {
      id: meta.playerId,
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
    finished: false,
    lapStartMs: lobby.raceStartTime || Date.now(),
    lastLap: 1,
    botLaneOffset: 0,
    botSpeedFactor: 1,
    botFraction: 0,
  };

  lobby.players.set(player.id, player);
  meta.lobbyId = lobby.id;

  const humans = Array.from(lobby.players.values()).filter((p) => !p.isBot);
  if (!lobby.hostId || !lobby.players.has(lobby.hostId) || lobby.players.get(lobby.hostId)?.isBot) {
    lobby.hostId = humans[0]?.id ?? player.id;
  }

  sendJson(ws, { type: 'lobby:joined', lobby: serializeLobby(lobby), selfId: player.id });
  addSystemChat(lobby, `${player.name} joined the lobby.`);
  broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
  broadcastLobbyList();
}

// High-frequency tick (20Hz) to advance bots and broadcast synchronized racer telemetry
let lastTickMs = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTickMs) / 1000);
  lastTickMs = now;

  for (const lobby of lobbies.values()) {
    const humanCount = Array.from(lobby.players.values()).filter((p) => !p.isBot).length;
    if (humanCount === 0) continue;

    if (lobby.status === 'racing') {
      const track = getTrackDefinition(lobby.mapId);
      const elapsedSec = (now - lobby.raceStartTime) / 1000;
      const humanTopSpeeds = Array.from(lobby.players.values())
        .filter((hp) => !hp.isBot)
        .map((hp) => computeEffectiveStats(hp.carId, hp.upgrades).topSpeed / 3.6);
      const avgHumanTopMs =
        humanTopSpeeds.length > 0
          ? humanTopSpeeds.reduce((sum, v) => sum + v, 0) / humanTopSpeeds.length
          : 56;
      const lobbyTier = getTierFromRp(getLobbyAvgRp(lobby)).tier;
      const baseBotPaceMs = avgHumanTopMs * 0.9;

      for (const p of lobby.players.values()) {
        if (!p.isBot || p.finished) continue;
        // Fair tier-calibrated spline-following AI racers with realistic corner braking & mild nitro
        const n = track.samples.length;
        const currIdx = Math.floor((((p.botFraction % 1) + 1) % 1) * n) % n;
        const currPt = track.samples[currIdx];
        const lookPt = track.samples[(currIdx + 8) % n];
        const curveAbs = Math.min(Math.abs(lookPt.curvature) * 18, 1);
        const weatherGrip = lobby.weather === 'snow' ? 0.88 : lobby.weather === 'rain' ? 0.93 : 1.0;
        const botNitroActive = curveAbs < 0.06 && Math.sin(elapsedSec * 0.65 + p.botSpeedFactor * 10) > 0.82;
        const nitroMult = botNitroActive ? lobbyTier.botNitroMult : 1.0;
        const targetSpeed = baseBotPaceMs * p.botSpeedFactor * weatherGrip * nitroMult * (1 - curveAbs * lobbyTier.botCornerBrake);
        const ramp = Math.min(1, elapsedSec / 2.2);
        const speed = targetSpeed * ramp;

        const prevTotalFrac = p.botFraction;
        p.botFraction += (speed * dt) / track.totalLength;
        const clampedFrac = Math.max(0, p.botFraction);
        const lapsCompleted = Math.floor(clampedFrac);
        const nextIdx = Math.floor((((p.botFraction % 1) + 1) % 1) * n) % n;
        const nextPt = track.samples[nextIdx];
        const wobble = Math.sin(elapsedSec * 0.7 + p.botLaneOffset) * 1.6;
        const lateral = Math.max(-track.width * 0.32, Math.min(track.width * 0.32, p.botLaneOffset + wobble));

        const nx = nextPt.x + nextPt.nx * lateral;
        const nz = nextPt.z + nextPt.nz * lateral;
        const ny = nextPt.y;
        const yaw = Math.atan2(nextPt.tx, nextPt.tz);
        const lap = Math.max(1, lapsCompleted + 1);

        if (lap > p.lastLap && lap <= lobby.laps) {
          const lapMs = now - p.lapStartMs;
          p.lapStartMs = now;
          if (lapMs > 4000 && (!p.bestLapMs || lapMs < p.bestLapMs)) {
            p.bestLapMs = lapMs;
          }
          p.lastLap = lap;
        }

        p.telemetry = {
          id: p.id,
          x: nx,
          y: ny,
          z: nz,
          yaw,
          vx: nextPt.tx * speed,
          vz: nextPt.tz * speed,
          speed,
          steer: Math.max(-0.5, Math.min(0.5, lookPt.curvature * 14)),
          drifting: curveAbs > 0.42 && speed > 22,
          nitrous: botNitroActive,
          braking: curveAbs > 0.55,
          lap: Math.min(lap, lobby.laps),
          progress: clampedFrac,
          driftScore: Math.round(p.telemetry.driftScore + (curveAbs > 0.42 ? speed * dt * 12 : 0)),
          finished: false,
        };

        if (prevTotalFrac < lobby.laps && p.botFraction >= lobby.laps) {
          const finalLapMs = now - p.lapStartMs;
          if (finalLapMs > 4000 && (!p.bestLapMs || finalLapMs < p.bestLapMs)) {
            p.bestLapMs = finalLapMs;
          }
          finalizePlayer(lobby, p);
        }
        // Suppress unused var warning
        void currPt;
      }

      const racers = Array.from(lobby.players.values()).map((p) => p.telemetry);
      broadcastToLobby(lobby, {
        type: 'race:tick',
        elapsedMs: now - lobby.raceStartTime,
        racers,
      });
    }
  }
}, 50);

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  const allowedOriginsEnv = (process.env.ALLOWED_ORIGINS || '').trim();
  const allowedOrigins = allowedOriginsEnv
    ? allowedOriginsEnv.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  app.use('/api', (req, res, next) => {
    const reqOrigin = req.headers.origin;
    if (allowedOrigins.length === 0) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (typeof reqOrigin === 'string' && allowedOrigins.includes(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      lobbies: lobbies.size,
      playersOnline: getOnlineCount(),
      transport: 'ws',
    });
  });

  app.get('/api/lobbies', (_req, res) => {
    const list = Array.from(lobbies.values())
      .filter((l) => !l.isPrivate)
      .map(summarizeLobby);
    res.json({ lobbies: list, playersOnline: getOnlineCount() });
  });

  if (isProd) {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

  wss.on('error', (err) => {
    console.error('WebSocket server error:', err.message);
  });

  // Server-side heartbeat keeps connections alive behind reverse proxies and prunes stale sockets
  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      if (!aliveSockets.has(ws)) {
        try {
          ws.terminate();
        } catch {
          // Ignore terminate failures
        }
        continue;
      }
      aliveSockets.delete(ws);
      try {
        ws.ping();
      } catch {
        // Ignore ping failures
      }
    }
  }, 20000);

  wss.on('connection', (ws, req) => {
    let requestedClientId: string | null = null;
    try {
      const parsed = new URL(req.url || '/ws', 'http://localhost');
      requestedClientId = sanitizeClientId(parsed.searchParams.get('clientId'));
    } catch {
      requestedClientId = null;
    }

    const playerId = requestedClientId ?? genId('p');
    const pendingTimer = disconnectTimers.get(playerId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      disconnectTimers.delete(playerId);
    }

    // Re-attach cleanly if previous socket for the same tab is still lingering
    let existingLobbyId: string | null = null;
    const prevSocket = playerIdToSocket.get(playerId);
    if (prevSocket && prevSocket !== ws) {
      const prevMeta = socketToMeta.get(prevSocket);
      if (prevMeta?.lobbyId) existingLobbyId = prevMeta.lobbyId;
      socketToMeta.delete(prevSocket);
      try {
        prevSocket.terminate();
      } catch {
        // Ignore
      }
    }

    // Also recover lobby membership during grace period
    if (!existingLobbyId) {
      for (const l of lobbies.values()) {
        if (l.players.has(playerId)) {
          existingLobbyId = l.id;
          break;
        }
      }
    }

    if (existingLobbyId) {
      const existingLobby = lobbies.get(existingLobbyId);
      const existingPlayer = existingLobby?.players.get(playerId);
      if (existingLobby && existingPlayer) {
        existingPlayer.socket = ws;
      } else {
        existingLobbyId = null;
      }
    }

    aliveSockets.add(ws);
    ws.on('pong', () => {
      aliveSockets.add(ws);
    });
    ws.on('error', () => {
      // Errors are cleaned up in close handler
    });

    socketToMeta.set(ws, { playerId, lobbyId: existingLobbyId });
    playerIdToSocket.set(playerId, ws);

    sendJson(ws, {
      type: 'connected',
      playerId,
      playersOnline: getOnlineCount(),
      lobbies: Array.from(lobbies.values()).filter((l) => !l.isPrivate).map(summarizeLobby),
    });

    if (existingLobbyId) {
      const existingLobby = lobbies.get(existingLobbyId);
      if (existingLobby) {
        sendJson(ws, { type: 'lobby:joined', lobby: serializeLobby(existingLobby), selfId: playerId });
      }
    }

    broadcastLobbyList();

    ws.on('message', (raw) => {
      aliveSockets.add(ws);
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const meta = socketToMeta.get(ws);
      if (!meta) return;

      switch (msg.type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', ts: Date.now(), playersOnline: getOnlineCount() });
          break;
        }

        case 'lobbies:request': {
          sendJson(ws, {
            type: 'lobbies:list',
            playersOnline: getOnlineCount(),
            lobbies: Array.from(lobbies.values()).filter((l) => !l.isPrivate).map(summarizeLobby),
          });
          break;
        }

        case 'lobby:rejoin': {
          const targetId = String(msg.lobbyId || '');
          const lobby = lobbies.get(targetId);
          if (!lobby || !lobby.players.has(meta.playerId)) {
            sendJson(ws, { type: 'lobby:lost' });
            return;
          }
          const p = lobby.players.get(meta.playerId)!;
          p.socket = ws;
          meta.lobbyId = lobby.id;
          sendJson(ws, { type: 'lobby:joined', lobby: serializeLobby(lobby), selfId: meta.playerId });
          break;
        }

        case 'lobby:create': {
          const mapId = isValidMap(msg.mapId) ? msg.mapId : 'jungle';
          const weather = isValidWeather(msg.weather) ? msg.weather : 'sunny';
          const timeOfDay = isValidTime(msg.timeOfDay) ? msg.timeOfDay : 'day';
          const laps = [1, 2, 3, 5].includes(Number(msg.laps)) ? Number(msg.laps) : 2;
          const isPrivate = Boolean(msg.isPrivate);
          const lobby = createLobby({
            name: sanitizeText(msg.name, 30) || (isPrivate ? 'Private Party' : 'Custom Circuit'),
            isPrivate,
            mapId,
            weather,
            timeOfDay,
            laps,
            maxPlayers: Number(msg.maxPlayers) || 6,
            hostId: meta.playerId,
          });
          joinLobbyInternal(ws, lobby, {
            id: meta.playerId,
            name: sanitizeText(msg.playerName, 20) || 'Racer',
            carId: String(msg.carId || 'apex_gtr'),
            customization: msg.customization,
            upgrades: msg.upgrades,
            rp: Number(msg.rp) || 0,
          });
          break;
        }

        case 'lobby:join': {
          const lobby = lobbies.get(String(msg.lobbyId));
          if (!lobby) {
            sendJson(ws, { type: 'error', message: 'Lobby not found.' });
            return;
          }
          joinLobbyInternal(ws, lobby, {
            id: meta.playerId,
            name: sanitizeText(msg.playerName, 20) || 'Racer',
            carId: String(msg.carId || 'apex_gtr'),
            customization: msg.customization,
            upgrades: msg.upgrades,
            rp: Number(msg.rp) || 0,
          });
          break;
        }

        case 'party:join': {
          const code = sanitizeText(msg.partyCode, 10).toUpperCase();
          const lobby = Array.from(lobbies.values()).find((l) => l.partyCode === code);
          if (!lobby) {
            sendJson(ws, { type: 'error', message: `No party found with code "${code}".` });
            return;
          }
          joinLobbyInternal(ws, lobby, {
            id: meta.playerId,
            name: sanitizeText(msg.playerName, 20) || 'Racer',
            carId: String(msg.carId || 'apex_gtr'),
            customization: msg.customization,
            upgrades: msg.upgrades,
            rp: Number(msg.rp) || 0,
          });
          break;
        }

        case 'lobby:leave': {
          leaveCurrentLobby(ws);
          break;
        }

        case 'lobby:update': {
          if (!meta.lobbyId) return;
          const lobby = lobbies.get(meta.lobbyId);
          if (!lobby || lobby.hostId !== meta.playerId || lobby.status === 'racing' || lobby.status === 'countdown') return;
          if (isValidMap(msg.mapId)) lobby.mapId = msg.mapId;
          if (isValidWeather(msg.weather)) lobby.weather = msg.weather;
          if (isValidTime(msg.timeOfDay)) lobby.timeOfDay = msg.timeOfDay;
          if ([1, 2, 3, 5].includes(Number(msg.laps))) lobby.laps = Number(msg.laps);
          if (typeof msg.fillBots === 'boolean') lobby.fillBots = msg.fillBots;
          broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
          broadcastLobbyList();
          break;
        }

        case 'player:update': {
          if (!meta.lobbyId) return;
          const lobby = lobbies.get(meta.lobbyId);
          const p = lobby?.players.get(meta.playerId);
          if (!lobby || !p) return;
          if (typeof msg.name === 'string') p.name = sanitizeText(msg.name, 20) || p.name;
          if (typeof msg.carId === 'string' && CARS.some((c) => c.id === msg.carId)) p.carId = msg.carId;
          if (msg.customization && typeof msg.customization === 'object') p.customization = msg.customization;
          if (msg.upgrades && typeof msg.upgrades === 'object') p.upgrades = msg.upgrades;
          if (typeof msg.ready === 'boolean') p.ready = msg.ready;
          broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
          break;
        }

        case 'race:start': {
          if (!meta.lobbyId) return;
          const lobby = lobbies.get(meta.lobbyId);
          if (!lobby) return;
          if (lobby.hostId !== meta.playerId) return;
          startCountdown(lobby);
          break;
        }

        case 'race:return_lobby': {
          if (!meta.lobbyId) return;
          const lobby = lobbies.get(meta.lobbyId);
          if (!lobby) return;
          if (lobby.hostId !== meta.playerId) return;
          if (lobby.countdownTimer) {
            clearInterval(lobby.countdownTimer);
            lobby.countdownTimer = undefined;
          }
          removeBots(lobby);
          lobby.status = 'waiting';
          lobby.finishOrder = [];
          lobby.countdownRemaining = 0;
          lobby.raceElapsedMs = 0;
          for (const p of lobby.players.values()) {
            p.finished = false;
            p.finishTimeMs = undefined;
            p.placement = undefined;
            p.ready = false;
          }
          broadcastToLobby(lobby, { type: 'lobby:state', lobby: serializeLobby(lobby) });
          broadcastLobbyList();
          break;
        }

        case 'race:telemetry': {
          if (!meta.lobbyId) return;
          const lobby = lobbies.get(meta.lobbyId);
          const p = lobby?.players.get(meta.playerId);
          if (!lobby || !p || lobby.status !== 'racing' || p.finished) return;

          const x = Number(msg.x) || 0;
          const y = Number(msg.y) || 0;
          const z = Number(msg.z) || 0;
          const yaw = Number(msg.yaw) || 0;
          const vx = Number(msg.vx) || 0;
          const vz = Number(msg.vz) || 0;
          const speed = Math.max(0, Math.min(120, Number(msg.speed) || 0));
          const lap = Math.max(1, Math.min(lobby.laps + 1, Number(msg.lap) || 1));
          const progress = Math.max(0, Math.min(lobby.laps + 0.5, Number(msg.progress) || 0));
          const driftScore = Math.max(0, Math.min(500000, Math.round(Number(msg.driftScore) || 0)));

          if (lap > p.lastLap) {
            const lapTime = Date.now() - p.lapStartMs;
            p.lapStartMs = Date.now();
            if (lapTime > 4000 && (!p.bestLapMs || lapTime < p.bestLapMs)) {
              p.bestLapMs = lapTime;
            }
            p.lastLap = lap;
          }

          p.telemetry = {
            id: p.id,
            x,
            y,
            z,
            yaw,
            vx,
            vz,
            speed,
            steer: Math.max(-1, Math.min(1, Number(msg.steer) || 0)),
            drifting: Boolean(msg.drifting),
            nitrous: Boolean(msg.nitrous),
            braking: Boolean(msg.braking),
            lap: Math.min(lap, lobby.laps),
            progress,
            driftScore,
            finished: false,
          };

          if (msg.finished && progress >= lobby.laps - 0.05) {
            finalizePlayer(lobby, p);
          }
          break;
        }

        case 'chat:send': {
          if (!meta.lobbyId) return;
          const lobby = lobbies.get(meta.lobbyId);
          const p = lobby?.players.get(meta.playerId);
          if (!lobby || !p) return;
          const text = sanitizeText(msg.text, 180);
          if (!text) return;
          const chatMsg: ChatMessage = {
            id: genId('msg'),
            senderId: p.id,
            senderName: p.name,
            text,
            timestamp: Date.now(),
          };
          lobby.chat.push(chatMsg);
          if (lobby.chat.length > 80) lobby.chat.shift();
          broadcastToLobby(lobby, { type: 'chat:message', message: chatMsg });
          break;
        }
      }
    });

    ws.on('close', () => {
      const meta = socketToMeta.get(ws);
      if (!meta) return;
      socketToMeta.delete(ws);
      if (playerIdToSocket.get(meta.playerId) === ws) {
        playerIdToSocket.delete(meta.playerId);
      }
      // Grace period lets transient proxy/network drops seamlessly re-attach without losing the race
      if (meta.lobbyId) {
        const lobbyId = meta.lobbyId;
        const pid = meta.playerId;
        const existingTimer = disconnectTimers.get(pid);
        if (existingTimer) clearTimeout(existingTimer);
        disconnectTimers.set(
          pid,
          setTimeout(() => {
            disconnectTimers.delete(pid);
            if (playerIdToSocket.has(pid)) return;
            const lobby = lobbies.get(lobbyId);
            if (!lobby || !lobby.players.has(pid)) return;
            const fakeWs = { __pid: pid } as unknown as WebSocket;
            socketToMeta.set(fakeWs, { playerId: pid, lobbyId });
            leaveCurrentLobby(fakeWs);
            socketToMeta.delete(fakeWs);
          }, 15000),
        );
      } else {
        broadcastLobbyList();
      }
    });
  });

  const shutdown = () => {
    clearInterval(heartbeatInterval);
    for (const t of disconnectTimers.values()) clearTimeout(t);
    disconnectTimers.clear();
    wss.close(() => {
      server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Apex Horizon server running on http://localhost:${PORT}`);
  });
}

startServer();
