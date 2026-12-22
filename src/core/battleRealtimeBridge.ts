import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import type {
  ActiveAoeConfig,
  ActiveBattleState,
  CharacterSheet,
  CombatEvent,
  MonsterTemplate,
  PlannedEncounter,
  SaveRequestPayload,
  SaveTargetOutcome,
  TokenRef,
} from "./types";
import type { TurnEconomyState } from "../features/combat/turnEconomy";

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

// Scoped Realtime payloads (kept small for Supabase Free-tier 250 KB cap)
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
  | { type: "APPLY_DAMAGE_TO_TARGET"; tokenId?: string; targetName?: string; damage?: number; conditions?: string[] };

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

  channel
    .on("broadcast", { event: "CONSOLE_HELLO" }, () => {
      params.onConsoleHello();
    })
    .on("broadcast", { event: "CONSOLE_COMMAND" }, ({ payload }) => {
      if (payload && typeof payload === "object" && "type" in payload) {
        params.onCommand(payload as ConsoleCommand);
      }
    })
    .subscribe();

  const send = (event: string, payload: unknown) => {
    void channel.send({ type: "broadcast", event, payload });
  };

  return {
    pushBattle: (p) => send("BATTLE_STATE", p),
    pushLibrary: (p) => send("LIBRARY_STATE", p),
    pushTokens: (p) => send("TOKENS_STATE", p),
    pushSaves: (p) => send("SAVES_STATE", p),
    pushEvents: (p) => send("ACTIVE_EVENTS", p),
    close: () => {
      void client.removeChannel(channel);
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

  const sendHello = () => {
    void channel.send({
      type: "broadcast",
      event: "CONSOLE_HELLO",
      payload: { at: Date.now() },
    });
  };

  channel
    .on("broadcast", { event: "BATTLE_STATE" }, ({ payload }) => {
      params.onConnectedChange(true);
      params.onBattleState(payload as BridgeBattlePayload);
    })
    .on("broadcast", { event: "LIBRARY_STATE" }, ({ payload }) => {
      params.onConnectedChange(true);
      params.onLibraryState(payload as BridgeLibraryPayload);
    })
    .on("broadcast", { event: "TOKENS_STATE" }, ({ payload }) => {
      params.onConnectedChange(true);
      params.onTokensState(payload as BridgeTokensPayload);
    })
    .on("broadcast", { event: "SAVES_STATE" }, ({ payload }) => {
      params.onConnectedChange(true);
      params.onSavesState(payload as BridgeSavesPayload);
    })
    .on("broadcast", { event: "ACTIVE_EVENTS" }, ({ payload }) => {
      params.onConnectedChange(true);
      params.onEventsState(payload as BridgeEventsPayload);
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
      void client.removeChannel(channel);
    },
  };
}
