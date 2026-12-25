import {
  CONNECTOR_SCHEMA,
  isAllowedConnectorCommandType,
  type ConnectorCommand,
  type ConnectorCommandEnvelope,
  type ConnectorCommandResult,
  type ConnectorConfig,
  type ConnectorConnectionStatus,
  type ConnectorFightState,
  type ConnectorFightSummary,
  type ConnectorMeResponse,
  type ConnectorStatblock,
} from "./types.ts";

const CONFIG_LS_KEY = "pf2e_flow_battle_connector_config_v1";

export const DEFAULT_CONNECTOR_CONFIG: ConnectorConfig = {
  enabled: false,
  transport: "http",
  baseUrl: "https://hub.nissatech.com/owlbear/api/v1",
  wsUrl: "",
  token: "",
  selectedFightId: "",
  pollIntervalMs: 3000,
};

export function loadConnectorConfig(): ConnectorConfig {
  try {
    const raw = localStorage.getItem(CONFIG_LS_KEY);
    if (!raw) return { ...DEFAULT_CONNECTOR_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ConnectorConfig>;
    return {
      ...DEFAULT_CONNECTOR_CONFIG,
      ...parsed,
      transport: parsed.transport === "ws" ? "ws" : "http",
      baseUrl: String(parsed.baseUrl ?? DEFAULT_CONNECTOR_CONFIG.baseUrl).trim(),
      wsUrl: String(parsed.wsUrl ?? "").trim(),
      token: String(parsed.token ?? "").trim(),
      selectedFightId: parsed.selectedFightId ? String(parsed.selectedFightId) : "",
      pollIntervalMs:
        typeof parsed.pollIntervalMs === "number" && parsed.pollIntervalMs >= 1000
          ? parsed.pollIntervalMs
          : 3000,
    };
  } catch {
    return { ...DEFAULT_CONNECTOR_CONFIG };
  }
}

export function saveConnectorConfig(config: ConnectorConfig): void {
  try {
    localStorage.setItem(CONFIG_LS_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn("[PF2e Flow] Failed to save connector config:", err);
  }
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function buildCommandEnvelope(
  command: ConnectorCommand,
  requestId?: string
): ConnectorCommandEnvelope {
  if (!isAllowedConnectorCommandType(command.type)) {
    throw new Error(`UNSUPPORTED_COMMAND: ${String((command as { type?: unknown }).type)}`);
  }
  return {
    schema: CONNECTOR_SCHEMA,
    requestId:
      requestId ??
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
    origin: "obr",
    command,
  };
}

export interface ConnectorTransport {
  readonly mode: "http" | "ws";
  getMe(): Promise<ConnectorMeResponse>;
  listFights(): Promise<ConnectorFightSummary[]>;
  getFightState(
    fightId: string,
    knownVersion?: number
  ): Promise<{ unchanged: boolean; state: ConnectorFightState | null }>;
  getStatblock(combatantId: string): Promise<ConnectorStatblock | null>;
  sendCommand(
    command: ConnectorCommand,
    requestId?: string
  ): Promise<ConnectorCommandResult>;
  connect?(onSnapshot: (state: ConnectorFightState) => void): Promise<void>;
  disconnect?(): void;
}

export class ConnectorHttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ConnectorHttpError";
    this.status = status;
    this.code = code;
  }
}

/**
 * HTTP Transport for `pf2e-battle-connector/v1`.
 * Works with WSGI backends (like Party Hub Django + Gunicorn + SQLite).
 * Uses Bearer token ONLY (`credentials: "omit"` — never sends browser session cookies).
 */
export class HttpConnectorTransport implements ConnectorTransport {
  readonly mode = "http" as const;
  private baseUrl: string;
  private token: string;
  private fetchImpl: typeof fetch;

  constructor(
    baseUrl: string,
    token: string,
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)
  ) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.token = token.trim();
    this.fetchImpl = fetchImpl;
  }

  private headers(hasBody = false): Record<string, string> {
    const h: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
    };
    if (hasBody) {
      h["Content-Type"] = "application/json";
    }
    return h;
  }

  private async requestJson<T>(
    path: string,
    init?: { method?: string; body?: string }
  ): Promise<{ status: number; data: T | null }> {
    if (!this.baseUrl) {
      throw new ConnectorHttpError(0, "MISSING_URL", "Connector Base URL is required.");
    }
    if (!this.token) {
      throw new ConnectorHttpError(401, "MISSING_TOKEN", "Bearer token is required.");
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init?.method ?? "GET",
      headers: this.headers(Boolean(init?.body)),
      body: init?.body,
      credentials: "omit",
      cache: "no-store",
    });

    if (res.status === 204) {
      return { status: 204, data: null };
    }

    const parsed = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!res.ok) {
      // 409 STALE_TURN carries a fresh `state` payload; let sendCommand inspect it cleanly
      if (res.status === 409 && parsed) {
        return { status: 409, data: parsed as unknown as T };
      }
      const code =
        typeof parsed?.code === "string" ? parsed.code : `HTTP_${res.status}`;
      const errMsg =
        typeof parsed?.error === "string"
          ? parsed.error
          : `Request failed with HTTP ${res.status}`;
      throw new ConnectorHttpError(res.status, code, errMsg);
    }

    return { status: res.status, data: parsed as T };
  }

  async getMe(): Promise<ConnectorMeResponse> {
    const { data } = await this.requestJson<ConnectorMeResponse>("/me");
    if (!data || data.schema !== CONNECTOR_SCHEMA) {
      throw new ConnectorHttpError(
        502,
        "INVALID_SCHEMA",
        "Server did not return a valid pf2e-battle-connector/v1 /me response."
      );
    }
    return data;
  }

  async listFights(): Promise<ConnectorFightSummary[]> {
    const { status, data } = await this.requestJson<
      ConnectorFightSummary[] | { fights?: ConnectorFightSummary[] }
    >("/fights");
    if (status === 204 || !data) return [];
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.fights)) return data.fights;
    return [];
  }

  async getFightState(
    fightId: string,
    knownVersion?: number
  ): Promise<{ unchanged: boolean; state: ConnectorFightState | null }> {
    const q =
      typeof knownVersion === "number" && Number.isFinite(knownVersion)
        ? `?v=${encodeURIComponent(String(knownVersion))}`
        : "";
    try {
      const { status, data } = await this.requestJson<ConnectorFightState>(
        `/fights/${encodeURIComponent(fightId)}${q}`
      );
      if (status === 204) {
        return { unchanged: true, state: null };
      }
      return { unchanged: false, state: data };
    } catch (err) {
      if (err instanceof ConnectorHttpError && err.status === 404) {
        return { unchanged: false, state: null };
      }
      throw err;
    }
  }

  async getStatblock(combatantId: string): Promise<ConnectorStatblock | null> {
    try {
      const { data } = await this.requestJson<ConnectorStatblock>(
        `/combatants/${encodeURIComponent(combatantId)}/statblock`
      );
      return data;
    } catch (err) {
      if (
        err instanceof ConnectorHttpError &&
        (err.status === 404 || err.status === 403)
      ) {
        return null;
      }
      throw err;
    }
  }

  async sendCommand(
    command: ConnectorCommand,
    requestId?: string
  ): Promise<ConnectorCommandResult> {
    if (!isAllowedConnectorCommandType(command.type)) {
      return {
        ok: false,
        status: 400,
        code: "UNSUPPORTED_COMMAND",
        error: `Command "${String((command as { type?: unknown }).type)}" is not in the pf2e-battle-connector/v1 allowlist.`,
      };
    }

    const envelope = buildCommandEnvelope(command, requestId);
    try {
      const { status, data } = await this.requestJson<ConnectorCommandResult>(
        "/commands",
        {
          method: "POST",
          body: JSON.stringify(envelope),
        }
      );
      if (status === 409 && data) {
        return {
          ...data,
          ok: false,
          status: 409,
          code: data.code ?? "STALE_TURN",
        };
      }
      return {
        ...(data ?? { ok: true }),
        status,
      };
    } catch (err) {
      if (err instanceof ConnectorHttpError) {
        return {
          ok: false,
          status: err.status,
          code: err.code,
          error: err.message,
        };
      }
      return {
        ok: false,
        code: "NETWORK_ERROR",
        error: err instanceof Error ? err.message : "Network request failed.",
      };
    }
  }
}

interface PendingWsAck {
  resolve: (result: ConnectorCommandResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * WebSocket Transport for `pf2e-battle-connector/v1`.
 * Speaks the exact same allowlisted JSON command & state envelopes over `wss://...`.
 * Supports optional fallback HTTP baseUrl for `/me`, `/fights`, and `/statblock`.
 */
export class WsConnectorTransport implements ConnectorTransport {
  readonly mode = "ws" as const;
  private wsUrl: string;
  private token: string;
  private httpFallback: HttpConnectorTransport | null;
  private socket: WebSocket | null = null;
  private pendingAcks = new Map<string, PendingWsAck>();
  private snapshotCb: ((state: ConnectorFightState) => void) | null = null;
  private latestSnapshot: ConnectorFightState | null = null;
  private closedManually = false;

  constructor(wsUrl: string, token: string, httpBaseUrl?: string) {
    this.wsUrl = wsUrl.trim();
    this.token = token.trim();
    this.httpFallback = httpBaseUrl?.trim()
      ? new HttpConnectorTransport(httpBaseUrl, token)
      : null;
  }

  connect(onSnapshot: (state: ConnectorFightState) => void): Promise<void> {
    this.snapshotCb = onSnapshot;
    this.closedManually = false;
    return new Promise((resolve, reject) => {
      if (!this.wsUrl) {
        reject(new Error("WebSocket URL (wss://...) is required."));
        return;
      }
      if (typeof WebSocket === "undefined") {
        reject(new Error("WebSocket is not available in this environment."));
        return;
      }

      const ws = new WebSocket(this.wsUrl);
      this.socket = ws;

      const connectTimeout = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
          reject(new Error("WebSocket connection timed out."));
        }
      }, 8000);

      ws.onopen = () => {
        clearTimeout(connectTimeout);
        ws.send(JSON.stringify({ type: "AUTH", token: this.token }));
        resolve();
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
        reject(new Error("WebSocket connection error."));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (msg.type === "STATE_SNAPSHOT" && msg.state) {
            const snap = msg.state as ConnectorFightState;
            this.latestSnapshot = snap;
            this.snapshotCb?.(snap);
            return;
          }
          if (
            (msg.type === "COMMAND_ACK" || msg.type === "ERROR") &&
            typeof msg.requestId === "string"
          ) {
            const pending = this.pendingAcks.get(msg.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.pendingAcks.delete(msg.requestId);
              pending.resolve({
                ok: msg.type === "COMMAND_ACK" ? Boolean(msg.ok ?? true) : false,
                code: typeof msg.code === "string" ? msg.code : undefined,
                error: typeof msg.error === "string" ? msg.error : undefined,
                version: typeof msg.version === "number" ? msg.version : undefined,
                state: msg.state as ConnectorFightState | undefined,
              });
            }
            if (msg.state) {
              const snap = msg.state as ConnectorFightState;
              this.latestSnapshot = snap;
              this.snapshotCb?.(snap);
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        for (const [id, pending] of this.pendingAcks.entries()) {
          clearTimeout(pending.timer);
          pending.resolve({
            ok: false,
            code: "WS_CLOSED",
            error: "WebSocket closed before command acknowledgement.",
          });
          this.pendingAcks.delete(id);
        }
        if (!this.closedManually && this.socket === ws) {
          this.socket = null;
        }
      };
    });
  }

  disconnect(): void {
    this.closedManually = true;
    this.snapshotCb = null;
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore close error
      }
      this.socket = null;
    }
  }

  async getMe(): Promise<ConnectorMeResponse> {
    if (this.httpFallback) {
      return this.httpFallback.getMe();
    }
    const ping = await this.sendCommand({ type: "PING" });
    if (!ping.ok) {
      throw new Error(ping.error || "WebSocket PING failed.");
    }
    return {
      schema: CONNECTOR_SCHEMA,
      serverName: "WebSocket Battle Tracker",
      role: ping.role ?? "player",
      displayName: ping.role === "gm" ? "GM" : "Player",
      ownedCharacterIds: [],
      capabilities: {
        serverTicksFrightened: false,
        supportsTempHp: true,
        supportsHazards: true,
        supportsConditionDurations: false,
        supportsCombatLog: false,
      },
    };
  }

  async listFights(): Promise<ConnectorFightSummary[]> {
    if (this.httpFallback) {
      return this.httpFallback.listFights();
    }
    if (this.latestSnapshot) {
      return [
        {
          fightId: this.latestSnapshot.fightId,
          name: this.latestSnapshot.name,
          phase: this.latestSnapshot.phase,
          round: this.latestSnapshot.round,
          version: this.latestSnapshot.version,
          combatantCount: this.latestSnapshot.combatants.length,
        },
      ];
    }
    return [];
  }

  async getFightState(
    fightId: string
  ): Promise<{ unchanged: boolean; state: ConnectorFightState | null }> {
    if (this.latestSnapshot && this.latestSnapshot.fightId === fightId) {
      return { unchanged: false, state: this.latestSnapshot };
    }
    if (this.httpFallback) {
      return this.httpFallback.getFightState(fightId);
    }
    return { unchanged: false, state: null };
  }

  async getStatblock(combatantId: string): Promise<ConnectorStatblock | null> {
    if (this.httpFallback) {
      return this.httpFallback.getStatblock(combatantId);
    }
    return null;
  }

  async sendCommand(
    command: ConnectorCommand,
    requestId?: string
  ): Promise<ConnectorCommandResult> {
    if (!isAllowedConnectorCommandType(command.type)) {
      return {
        ok: false,
        status: 400,
        code: "UNSUPPORTED_COMMAND",
        error: `Command "${String((command as { type?: unknown }).type)}" is not in the pf2e-battle-connector/v1 allowlist.`,
      };
    }

    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return {
        ok: false,
        code: "WS_DISCONNECTED",
        error: "WebSocket is not connected.",
      };
    }

    const envelope = buildCommandEnvelope(command, requestId);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(envelope.requestId);
        resolve({
          ok: false,
          code: "TIMEOUT",
          error: "Timed out waiting for WebSocket COMMAND_ACK.",
        });
      }, 6000);

      this.pendingAcks.set(envelope.requestId, { resolve, timer });
      this.socket?.send(JSON.stringify(envelope));
    });
  }
}

export interface ConnectorSnapshotUpdate {
  status: ConnectorConnectionStatus;
  me: ConnectorMeResponse | null;
  fights: ConnectorFightSummary[];
  selectedFightId: string;
  fightState: ConnectorFightState | null;
  lastSyncedAt: number | null;
  error: string | null;
}

export function createConnectorTransport(
  config: ConnectorConfig
): ConnectorTransport {
  if (config.transport === "ws") {
    return new WsConnectorTransport(config.wsUrl, config.token, config.baseUrl);
  }
  return new HttpConnectorTransport(config.baseUrl, config.token);
}
