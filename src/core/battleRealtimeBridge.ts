import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import type {
  ActiveAoeConfig,
  ActiveBattleState,
  CharacterSheet,
  CombatEvent,
  HubSyncBattlePayload,
  HubUpdateCombatantPayload,
  MonsterTemplate,
  PlannedEncounter,
  SaveRequestPayload,
  SaveTargetOutcome,
  TokenRef,
} from "./types";
import type { TurnEconomyState } from "../features/combat/turnEconomy";
import {
  chunkPayloadForRealtime,
  reassembleRealtimeChunks,
  sanitizeTokensForRealtime,
  type RealtimeChunkEnvelope,
} from "./reviewFixHelpers.ts";

const GM_SECRET_LS_PREFIX = "pf2e_flow_gm_console_secret_";

function readEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    return (env?.[key] ?? "").trim();
  } catch {
    return "";
  }
}

export function isBattleRealtimeConfigured(): boolean {
  return Boolean(
    readEnv("VITE_SUPABASE_URL") && readEnv("VITE_SUPABASE_PUBLISHABLE_KEY")
  );
}

function generateRandomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < bytes; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getOrCreateRoomGmSecret(roomId: string): string {
  const key = `${GM_SECRET_LS_PREFIX}${roomId}`;
  try {
    const existing = localStorage.getItem(key);
    if (existing && existing.length >= 16) return existing;
    const fresh = generateRandomHex(16);
    localStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return generateRandomHex(16);
  }
}

export function rotateRoomGmSecret(roomId: string): string {
  const key = `${GM_SECRET_LS_PREFIX}${roomId}`;
  const fresh = generateRandomHex(16);
  try {
    localStorage.setItem(key, fresh);
  } catch {
    // Ignore storage quota issues
  }
  return fresh;
}

export function buildBattleRealtimeTopic(roomId: string, secret: string): string {
  return `pf2e-battle:${roomId}:${secret}`;
}

export function buildBattleConsoleUrl(
  baseOriginPath: string,
  roomId: string,
  secret: string
): string {
  const url = new URL(baseOriginPath);
  url.searchParams.set("view", "battle");
  url.searchParams.set("room", roomId);
  url.hash = `gm=${encodeURIComponent(secret)}`;
  return url.toString();
}

export function parseBattleConsoleLocation(loc: {
  search: string;
  hash: string;
}): {
  isBattleConsole: boolean;
  roomId?: string;
  secret?: string;
} {
  const params = new URLSearchParams(loc.search);
  const isBattleConsole = params.get("view") === "battle";
  if (!isBattleConsole) return { isBattleConsole: false };

  const roomId = params.get("room")?.trim() || undefined;
  const hashClean = loc.hash.startsWith("#") ? loc.hash.slice(1) : loc.hash;
  const hashParams = new URLSearchParams(hashClean);
  const secret = hashParams.get("gm")?.trim() || undefined;

  return { isBattleConsole: true, roomId, secret };
}

export interface BridgeBattlePayload {
  activeBattle: ActiveBattleState | null;
  turnEconomyByChar: Record<string, TurnEconomyState>;
  activeNpcCombatantId: string | null;
  selectedTargetId: string | null;
}

export interface BridgeLibraryPayload {
  monsterTemplates: MonsterTemplate[];
  plannedEncounters: PlannedEncounter[];
  characters: CharacterSheet[];
}

export interface BridgeTokensPayload {
  gmSceneTokens: TokenRef[];
  sceneTokens: TokenRef[];
}

export interface BridgeSavesPayload {
  pendingSaves: SaveRequestPayload[];
}

export interface BridgeEventsPayload {
  activeSessionId: string;
  activeSessionName: string;
  events: CombatEvent[];
}

export type ConsoleCommand =
  | { type: "START_ENCOUNTER"; encounter: PlannedEncounter; spawnPlannedUnplaced: boolean }
  | { type: "BEGIN_COMBAT" }
  | { type: "UPDATE_BATTLE"; battle: ActiveBattleState }
  | { type: "END_BATTLE" }
  | { type: "ADVANCE_TURN"; delta: 1 | -1 }
  | { type: "ROLL_NPC_INIT" }
  | { type: "SORT_INIT" }
  | { type: "SELECT_NPC_ACTOR"; combatantId: string | null }
  | { type: "SPAWN_COMBATANT_TOKEN"; combatantId: string }
  | { type: "TOGGLE_COMBATANT_HIDDEN"; combatantId: string }
  | { type: "ADD_MONSTER_TO_BATTLE"; template: MonsterTemplate }
  | { type: "SAVE_TEMPLATE"; template: MonsterTemplate }
  | { type: "DELETE_TEMPLATE"; id: string }
  | { type: "SAVE_ENCOUNTER"; encounter: PlannedEncounter }
  | { type: "DELETE_ENCOUNTER"; id: string }
  | { type: "LOG_COMBAT_EVENT"; event: CombatEvent }
  | { type: "UPDATE_TURN_ECONOMY"; charKey: string; economy: TurnEconomyState }
  | { type: "RESOLVE_SAVE"; request: SaveRequestPayload; outcomes: SaveTargetOutcome[] }
  | { type: "DISMISS_SAVE"; requestId: string }
  | { type: "ARM_AOE_ON_MAP"; config: ActiveAoeConfig }
  | { type: "APPLY_DAMAGE_TO_TARGET"; tokenId?: string; targetName?: string; damage?: number; conditions?: string[] }
  | { type: "HUB_PING"; source?: string }
  | {
      type: "HUB_IMPORT_ENCOUNTER";
      rawText?: string;
      payload?: unknown;
      autoStart?: boolean;
      spawnPlannedUnplaced?: boolean;
    }
  | { type: "HUB_SYNC_BATTLE_STATE"; payload: HubSyncBattlePayload }
  | { type: "HUB_UPDATE_COMBATANT"; patch: HubUpdateCombatantPayload }
  | {
      type: "HUB_SET_TURN";
      externalId?: string;
      combatantId?: string;
      name?: string;
      round?: number;
    };

export interface BridgeHostHandle {
  pushBattle: (payload: BridgeBattlePayload) => void;
  pushLibrary: (payload: BridgeLibraryPayload) => void;
  pushTokens: (payload: BridgeTokensPayload) => void;
  pushSaves: (payload: BridgeSavesPayload) => void;
  pushEvents: (payload: BridgeEventsPayload) => void;
  close: () => void;
}

export function createObrBattleBridgeHost(params: {
  roomId: string;
  secret: string;
  onConsoleHello: () => void;
  onCommand: (cmd: ConsoleCommand) => void;
}): BridgeHostHandle | null {
  const url = readEnv("VITE_SUPABASE_URL");
  const key = readEnv("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!url || !key) return null;

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const topic = buildBattleRealtimeTopic(params.roomId, params.secret);
  const channel: RealtimeChannel = client.channel(topic, {
    config: { broadcast: { self: false } },
  });

  let isSubscribed = false;
  let closed = false;
  const queuedByEvent = new Map<string, unknown>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const sendRaw = (event: string, payload: unknown) => {
    if (closed) return;
    if (!isSubscribed) {
      queuedByEvent.set(event, payload);
      return;
    }
    const batchId = `${event}-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const chunks = chunkPayloadForRealtime(batchId, payload, 140_000);
    for (const chunk of chunks) {
      void channel.send({ type: "broadcast", event, payload: chunk });
    }
  };

  const sendDebounced = (event: string, payload: unknown, delayMs: number) => {
    const existing = timers.get(event);
    if (existing) clearTimeout(existing);
    timers.set(
      event,
      setTimeout(() => {
        timers.delete(event);
        sendRaw(event, payload);
      }, delayMs)
    );
  };

  const heartbeatTimer = setInterval(() => {
    if (isSubscribed && !closed) {
      void channel.send({
        type: "broadcast",
        event: "HOST_HEARTBEAT",
        payload: { at: Date.now() },
      });
    }
  }, 8000);

  channel
    .on("broadcast", { event: "CONSOLE_HELLO" }, () => {
      params.onConsoleHello();
    })
    .on("broadcast", { event: "CONSOLE_COMMAND" }, ({ payload }) => {
      if (payload && typeof payload === "object" && "type" in payload) {
        params.onCommand(payload as ConsoleCommand);
      }
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED" && !closed) {
        isSubscribed = true;
        for (const [ev, data] of queuedByEvent.entries()) {
          sendRaw(ev, data);
        }
        queuedByEvent.clear();
        void channel.send({
          type: "broadcast",
          event: "HOST_HEARTBEAT",
          payload: { at: Date.now() },
        });
      }
    });

  return {
    pushBattle: (p) => sendDebounced("BATTLE_STATE", p, 100),
    pushLibrary: (p) => sendDebounced("LIBRARY_STATE", p, 150),
    // Deduplicate tokens: send sanitized gmSceneTokens once; console derives visible tokens
    pushTokens: (p) =>
      sendDebounced(
        "TOKENS_STATE",
        { gmSceneTokens: sanitizeTokensForRealtime(p.gmSceneTokens) },
        250
      ),
    pushSaves: (p) => sendRaw("SAVES_STATE", p),
    pushEvents: (p) => sendDebounced("ACTIVE_EVENTS", p, 120),
    close: () => {
      closed = true;
      clearInterval(heartbeatTimer);
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      if (isSubscribed) {
        void channel.send({
          type: "broadcast",
          event: "HOST_DISCONNECTED",
          payload: { at: Date.now() },
        });
      }
      void client.removeChannel(channel);
      void client.realtime.disconnect();
    },
  };
}

export interface BattleConsoleClientHandle {
  sendHello: () => void;
  sendCommand: (cmd: ConsoleCommand) => void;
  close: () => void;
}

export function createBattleConsoleClient(params: {
  roomId: string;
  secret: string;
  onConnectedChange: (connected: boolean) => void;
  onBattleState: (p: BridgeBattlePayload) => void;
  onLibraryState: (p: BridgeLibraryPayload) => void;
  onTokensState: (p: BridgeTokensPayload) => void;
  onSavesState: (p: BridgeSavesPayload) => void;
  onEventsState: (p: BridgeEventsPayload) => void;
}): BattleConsoleClientHandle | null {
  const url = readEnv("VITE_SUPABASE_URL");
  const key = readEnv("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!url || !key) return null;

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const topic = buildBattleRealtimeTopic(params.roomId, params.secret);
  const channel: RealtimeChannel = client.channel(topic, {
    config: { broadcast: { self: false } },
  });

  const chunkBuffers = new Map<string, string[]>();
  let lastSeenHostAt = 0;

  const markAlive = () => {
    lastSeenHostAt = Date.now();
    params.onConnectedChange(true);
  };

  const staleCheckTimer = setInterval(() => {
    if (lastSeenHostAt > 0 && Date.now() - lastSeenHostAt > 20_000) {
      params.onConnectedChange(false);
    }
  }, 5000);

  const decode = <T,>(payload: unknown): T | null => {
    if (
      payload &&
      typeof payload === "object" &&
      "batchId" in payload &&
      "total" in payload &&
      "data" in payload
    ) {
      return reassembleRealtimeChunks<T>(
        chunkBuffers,
        payload as RealtimeChunkEnvelope
      );
    }
    return payload as T;
  };

  const sendHello = () => {
    void channel.send({
      type: "broadcast",
      event: "CONSOLE_HELLO",
      payload: { at: Date.now() },
    });
  };

  channel
    .on("broadcast", { event: "HOST_HEARTBEAT" }, () => {
      markAlive();
    })
    .on("broadcast", { event: "HOST_DISCONNECTED" }, () => {
      lastSeenHostAt = 0;
      params.onConnectedChange(false);
    })
    .on("broadcast", { event: "BATTLE_STATE" }, ({ payload }) => {
      const parsed = decode<BridgeBattlePayload>(payload);
      if (!parsed) return;
      markAlive();
      params.onBattleState(parsed);
    })
    .on("broadcast", { event: "LIBRARY_STATE" }, ({ payload }) => {
      const parsed = decode<BridgeLibraryPayload>(payload);
      if (!parsed) return;
      markAlive();
      params.onLibraryState(parsed);
    })
    .on("broadcast", { event: "TOKENS_STATE" }, ({ payload }) => {
      const parsed = decode<{ gmSceneTokens: TokenRef[]; sceneTokens?: TokenRef[] }>(
        payload
      );
      if (!parsed) return;
      markAlive();
      const gmTokens = parsed.gmSceneTokens ?? [];
      params.onTokensState({
        gmSceneTokens: gmTokens,
        sceneTokens:
          parsed.sceneTokens ?? gmTokens.filter((t) => t.visible !== false),
      });
    })
    .on("broadcast", { event: "SAVES_STATE" }, ({ payload }) => {
      const parsed = decode<BridgeSavesPayload>(payload);
      if (!parsed) return;
      markAlive();
      params.onSavesState(parsed);
    })
    .on("broadcast", { event: "ACTIVE_EVENTS" }, ({ payload }) => {
      const parsed = decode<BridgeEventsPayload>(payload);
      if (!parsed) return;
      markAlive();
      params.onEventsState(parsed);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        sendHello();
      }
    });

  return {
    sendHello,
    sendCommand: (cmd) => {
      void channel.send({
        type: "broadcast",
        event: "CONSOLE_COMMAND",
        payload: cmd,
      });
    },
    close: () => {
      clearInterval(staleCheckTimer);
      void client.removeChannel(channel);
      void client.realtime.disconnect();
    },
  };
}
