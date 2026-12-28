import type {
  CarCustomization,
  CarUpgrades,
  ChatMessage,
  LobbyState,
  LobbySummary,
  MapId,
  RacerTelemetry,
  TimeOfDayId,
  WeatherId,
} from '../shared/gameData';

export interface SocketCallbacks {
  onConnect: (playerId: string, lobbies: LobbySummary[], playersOnline: number) => void;
  onDisconnect: () => void;
  onLobbiesList: (lobbies: LobbySummary[], playersOnline: number) => void;
  onLobbyJoined: (lobby: LobbyState, selfId: string) => void;
  onLobbyState: (lobby: LobbyState) => void;
  onLobbyLost: () => void;
  onOnlineCount?: (playersOnline: number) => void;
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
  onChatMessage: (message: ChatMessage) => void;
  onError: (message: string) => void;
}

export function getApiBaseUrl(): string {
  const apiOverride = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (apiOverride) return apiOverride.replace(/\/$/, '');
  const wsOverride = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (wsOverride) {
    return wsOverride
      .replace(/^wss:/i, 'https:')
      .replace(/^ws:/i, 'http:')
      .replace(/\/ws\/?(\?.*)?$/i, '')
      .replace(/\/$/, '');
  }
  return '';
}

function getOrCreateTabClientId(): string {
  const key = 'apex_horizon_client_id';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) return existing;
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `p_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`
        : `p_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36).slice(-4)}`;
    window.sessionStorage.setItem(key, rand);
    return rand;
  } catch {
    return `p_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36).slice(-4)}`;
  }
}

export class RacingSocketClient {
  private ws: WebSocket | null = null;
  private cb: SocketCallbacks;
  private closedByUser = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempt = 0;
  private clientId: string;
  private activeLobbyId: string | null = null;
  private pendingQueue: string[] = [];

  constructor(cb: SocketCallbacks) {
    this.cb = cb;
    this.clientId = getOrCreateTabClientId();
    this.connect();
  }

  private buildWsUrl(): string {
    const override = import.meta.env.VITE_WS_URL as string | undefined;
    const base = override
      ? override.replace(/\/$/, '')
      : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}clientId=${encodeURIComponent(this.clientId)}`;
  }

  public connect(): void {
    if (this.closedByUser) return;
    if (import.meta.env.MODE === 'crazygames' && !import.meta.env.VITE_WS_URL) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const ws = new WebSocket(this.buildWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 18000);

      // Flush any commands queued while the handshake was completing
      if (this.pendingQueue.length > 0) {
        const queued = this.pendingQueue.splice(0);
        for (const raw of queued) {
          if (ws.readyState === WebSocket.OPEN) ws.send(raw);
        }
      }
    };

    ws.onmessage = (event) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case 'connected':
          this.cb.onConnect(msg.playerId, msg.lobbies || [], Number(msg.playersOnline) || 1);
          if (this.activeLobbyId) {
            this.send({ type: 'lobby:rejoin', lobbyId: this.activeLobbyId }, false);
          }
          break;
        case 'pong':
          if (typeof msg.playersOnline === 'number') {
            this.cb.onOnlineCount?.(msg.playersOnline);
          }
          break;
        case 'lobbies:list':
          this.cb.onLobbiesList(msg.lobbies || [], Number(msg.playersOnline) || 1);
          break;
        case 'lobby:joined':
          this.activeLobbyId = msg.lobby?.id ?? null;
          this.cb.onLobbyJoined(msg.lobby, msg.selfId);
          break;
        case 'lobby:state':
          this.activeLobbyId = msg.lobby?.id ?? this.activeLobbyId;
          this.cb.onLobbyState(msg.lobby);
          break;
        case 'lobby:lost':
          this.activeLobbyId = null;
          this.cb.onLobbyLost();
          break;
        case 'race:countdown':
          this.cb.onCountdown(Number(msg.value) || 0);
          break;
        case 'race:tick':
          this.cb.onRaceTick(Number(msg.elapsedMs) || 0, msg.racers || []);
          break;
        case 'race:finished_self':
          this.cb.onRaceFinishedSelf(msg as any);
          break;
        case 'chat:message':
          this.cb.onChatMessage(msg.message);
          break;
        case 'error':
          this.cb.onError(String(msg.message || 'Connection error'));
          break;
      }
    };

    ws.onclose = () => {
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.ws === ws) this.ws = null;
      this.cb.onDisconnect();
      if (!this.closedByUser) {
        const delay = Math.min(4000, 800 * Math.pow(1.45, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
      }
    };

    ws.onerror = () => {
      // Close handler schedules reconnection cleanly
    };
  }

  private send(payload: unknown, queueIfConnecting = true): void {
    const encoded = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(encoded);
      return;
    }
    if (queueIfConnecting && this.pendingQueue.length < 16) {
      this.pendingQueue.push(encoded);
      this.connect();
    }
  }

  public requestLobbies(): void {
    this.send({ type: 'lobbies:request' });
  }

  public createLobby(opts: {
    name: string;
    isPrivate: boolean;
    mapId: MapId;
    weather: WeatherId;
    timeOfDay: TimeOfDayId;
    laps: number;
    maxPlayers: number;
    playerName: string;
    carId: string;
    customization: CarCustomization;
    upgrades: CarUpgrades;
    rp?: number;
  }): void {
    this.send({ type: 'lobby:create', ...opts });
  }

  public joinLobby(opts: {
    lobbyId: string;
    playerName: string;
    carId: string;
    customization: CarCustomization;
    upgrades: CarUpgrades;
    rp?: number;
  }): void {
    this.send({ type: 'lobby:join', ...opts });
  }

  public joinParty(opts: {
    partyCode: string;
    playerName: string;
    carId: string;
    customization: CarCustomization;
    upgrades: CarUpgrades;
    rp?: number;
  }): void {
    this.send({ type: 'party:join', ...opts });
  }

  public leaveLobby(): void {
    this.activeLobbyId = null;
    this.send({ type: 'lobby:leave' }, false);
  }

  public updateLobbySettings(opts: {
    mapId?: MapId;
    weather?: WeatherId;
    timeOfDay?: TimeOfDayId;
    laps?: number;
    fillBots?: boolean;
  }): void {
    this.send({ type: 'lobby:update', ...opts });
  }

  public updatePlayer(opts: {
    name?: string;
    carId?: string;
    customization?: CarCustomization;
    upgrades?: CarUpgrades;
    ready?: boolean;
  }): void {
    this.send({ type: 'player:update', ...opts });
  }

  public startRace(): void {
    this.send({ type: 'race:start' });
  }

  public returnToLobby(): void {
    this.send({ type: 'race:return_lobby' });
  }

  public sendTelemetry(data: RacerTelemetry & { finished: boolean }): void {
    this.send({ type: 'race:telemetry', ...data }, false);
  }

  public sendChat(text: string): void {
    this.send({ type: 'chat:send', text });
  }

  public close(): void {
    this.closedByUser = true;
    this.activeLobbyId = null;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.ws?.close();
    this.ws = null;
  }
}
