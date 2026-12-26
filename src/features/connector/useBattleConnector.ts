import { useCallback, useEffect, useRef, useState } from "react";
import type { ActiveBattleState, MonsterTemplate, TokenRef } from "../../core/types";
import {
  broadcastConnectorNudge,
  subscribeConnectorNudge,
} from "../obr/broadcast";
import {
  connectorStatblockToMonsterTemplate,
  shouldAcceptFightState,
} from "./adapter";
import {
  createConnectorTransport,
  loadConnectorConfig,
  saveConnectorConfig,
  type ConnectorTransport,
} from "./client";
import {
  captureFightTokenPlacements,
  loadConnectorPlacements,
  spawnSavedPlacementsForFight,
  syncHubVisibilityToObrTokens,
  upsertConnectorPlacement,
} from "./placements";
import type {
  ConnectorCommand,
  ConnectorCommandResult,
  ConnectorConfig,
  ConnectorConnectionStatus,
  ConnectorFightState,
  ConnectorFightSummary,
  ConnectorMapPlacement,
  ConnectorMeResponse,
} from "./types";

export interface UseBattleConnectorReturn {
  config: ConnectorConfig;
  status: ConnectorConnectionStatus;
  isConnected: boolean;
  me: ConnectorMeResponse | null;
  fights: ConnectorFightSummary[];
  selectedFightId: string;
  fightState: ConnectorFightState | null;
  statblockTemplates: Record<string, MonsterTemplate>;
  placements: Record<string, ConnectorMapPlacement>;
  lastSyncedAt: number | null;
  error: string | null;
  connect: (nextConfig: ConnectorConfig) => Promise<boolean>;
  disconnect: () => void;
  refreshNow: () => Promise<void>;
  selectFight: (fightId: string) => void;
  testPing: (draftConfig?: ConnectorConfig) => Promise<ConnectorCommandResult>;
  sendCommand: (command: ConnectorCommand) => Promise<ConnectorCommandResult>;
  capturePlacements: (
    battle: ActiveBattleState,
    sceneTokens: TokenRef[]
  ) => Promise<number>;
  spawnSavedTokens: (
    battle: ActiveBattleState,
    templates: MonsterTemplate[]
  ) => Promise<{ spawnedCount: number; movedCount: number }>;
  rememberTokenLink: (
    fightId: string,
    combatantId: string,
    linkedTokenId: string
  ) => void;
}

export { shouldAcceptFightState };

export function useBattleConnector(params: {
  isObrReady: boolean;
}): UseBattleConnectorReturn {
  const { isObrReady } = params;

  const [config, setConfig] = useState<ConnectorConfig>(() =>
    loadConnectorConfig()
  );
  const [status, setStatus] = useState<ConnectorConnectionStatus>("disconnected");
  const [me, setMe] = useState<ConnectorMeResponse | null>(null);
  const [fights, setFights] = useState<ConnectorFightSummary[]>([]);
  const [selectedFightId, setSelectedFightId] = useState<string>(
    () => loadConnectorConfig().selectedFightId ?? ""
  );
  const [fightState, setFightState] = useState<ConnectorFightState | null>(null);
  const [statblockTemplates, setStatblockTemplates] = useState<
    Record<string, MonsterTemplate>
  >({});
  const [placements, setPlacements] = useState<
    Record<string, ConnectorMapPlacement>
  >(() => loadConnectorPlacements());
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const transportRef = useRef<ConnectorTransport | null>(null);
  const fightStateRef = useRef<ConnectorFightState | null>(null);
  const selectedFightIdRef = useRef<string>(selectedFightId);
  const meRef = useRef<ConnectorMeResponse | null>(null);
  const placementsRef = useRef<Record<string, ConnectorMapPlacement>>(placements);
  const fetchedStatblockIdsRef = useRef<Set<string>>(new Set());
  const pollingBusyRef = useRef<boolean>(false);

  fightStateRef.current = fightState;
  selectedFightIdRef.current = selectedFightId;
  meRef.current = me;
  placementsRef.current = placements;

  const fetchMissingStatblocks = useCallback(
    async (state: ConnectorFightState) => {
      const transport = transportRef.current;
      if (
        !transport ||
        meRef.current?.role !== "gm" ||
        meRef.current?.capabilities.supportsStatblocks === false
      ) {
        return;
      }

      const missing = state.combatants.filter(
        (c) =>
          c.kind !== "pc" && !fetchedStatblockIdsRef.current.has(c.id)
      );
      if (missing.length === 0) return;

      for (const c of missing) {
        fetchedStatblockIdsRef.current.add(c.id);
      }

      const results = await Promise.all(
        missing.map(async (c) => {
          try {
            const sb = await transport.getStatblock(c.id);
            return sb ? { id: c.id, tpl: connectorStatblockToMonsterTemplate(sb) } : null;
          } catch {
            // Allow retry next refresh on transient error
            fetchedStatblockIdsRef.current.delete(c.id);
            return null;
          }
        })
      );

      const loaded = results.filter(
        (r): r is { id: string; tpl: MonsterTemplate } => Boolean(r)
      );
      if (loaded.length > 0) {
        setStatblockTemplates((prev) => {
          const next = { ...prev };
          for (const item of loaded) {
            next[item.id] = item.tpl;
          }
          return next;
        });
      }
    },
    []
  );

  const applyIncomingFightState = useCallback(
    (nextState: ConnectorFightState | null) => {
      const prevState = fightStateRef.current;
      if (!shouldAcceptFightState(prevState, nextState)) {
        return;
      }
      fightStateRef.current = nextState;
      setFightState(nextState);
      setLastSyncedAt(Date.now());
      setError(null);

      if (nextState) {
        if (meRef.current?.role === "gm") {
          void fetchMissingStatblocks(nextState);
          void syncHubVisibilityToObrTokens(
            prevState,
            nextState,
            placementsRef.current
          );
        }
      }
    },
    [fetchMissingStatblocks]
  );

  const pollOnce = useCallback(
    async (opts?: { forceFull?: boolean; refreshFightList?: boolean }) => {
      const transport = transportRef.current;
      if (!transport || pollingBusyRef.current) return;
      pollingBusyRef.current = true;

      try {
        let targetFightId = selectedFightIdRef.current;

        if (opts?.refreshFightList || !targetFightId) {
          const list = await transport.listFights();
          setFights(list);

          if (list.length === 0) {
            setSelectedFightId("");
            applyIncomingFightState(null);
            return;
          }

          if (!targetFightId || !list.some((f) => f.fightId === targetFightId)) {
            targetFightId = list[0].fightId;
            setSelectedFightId(targetFightId);
          }
        }

        if (!targetFightId) return;

        const knownVersion =
          opts?.forceFull ||
          fightStateRef.current?.fightId !== targetFightId
            ? undefined
            : fightStateRef.current?.version;

        const res = await transport.getFightState(targetFightId, knownVersion);
        if (!res.unchanged) {
          applyIncomingFightState(res.state);
          if (res.state === null) {
            // Fight closed or hidden — re-check open fights list
            const list = await transport.listFights();
            setFights(list);
            if (list.length > 0) {
              setSelectedFightId(list[0].fightId);
            } else {
              setSelectedFightId("");
            }
          }
        } else {
          setLastSyncedAt(Date.now());
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Connector sync failed.";
        setError(msg);
      } finally {
        pollingBusyRef.current = false;
      }
    },
    [applyIncomingFightState]
  );

  const disconnect = useCallback(() => {
    transportRef.current?.disconnect?.();
    transportRef.current = null;
    fetchedStatblockIdsRef.current.clear();
    fightStateRef.current = null;
    selectedFightIdRef.current = "";
    meRef.current = null;
    setStatus("disconnected");
    setMe(null);
    setFights([]);
    setSelectedFightId("");
    setFightState(null);
    setStatblockTemplates({});
    setError(null);
    setConfig((prev) => {
      const next: ConnectorConfig = {
        ...prev,
        enabled: false,
        token: "",
        selectedFightId: "",
      };
      saveConnectorConfig(next);
      return next;
    });
  }, []);

  const connect = useCallback(
    async (nextConfig: ConnectorConfig): Promise<boolean> => {
      transportRef.current?.disconnect?.();
      transportRef.current = null;
      fetchedStatblockIdsRef.current.clear();

      const cleaned: ConnectorConfig = {
        ...nextConfig,
        enabled: true,
        baseUrl: nextConfig.baseUrl.trim().replace(/\/+$/, ""),
        wsUrl: nextConfig.wsUrl.trim(),
        token: nextConfig.token.trim(),
      };
      setConfig(cleaned);
      saveConnectorConfig(cleaned);
      setStatus("connecting");
      setError(null);

      try {
        const transport = createConnectorTransport(cleaned);
        if (transport.connect) {
          await transport.connect((snap) => {
            setSelectedFightId(snap.fightId);
            applyIncomingFightState(snap);
          });
        }
        const identity = await transport.getMe();
        transportRef.current = transport;
        meRef.current = identity;
        setMe(identity);
        setStatus("connected");

        const list = await transport.listFights();
        setFights(list);
        const chosen =
          cleaned.selectedFightId &&
          list.some((f) => f.fightId === cleaned.selectedFightId)
            ? cleaned.selectedFightId
            : list[0]?.fightId ?? "";
        setSelectedFightId(chosen);
        selectedFightIdRef.current = chosen;

        if (chosen) {
          const initial = await transport.getFightState(chosen);
          if (!initial.unchanged) {
            applyIncomingFightState(initial.state);
          }
        } else {
          applyIncomingFightState(null);
        }

        return true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Unable to connect to Battle Connector.";
        setStatus("error");
        setError(msg);
        return false;
      }
    },
    [applyIncomingFightState]
  );

  // Auto-reconnect on mount for BOTH GM and players if previously enabled with a saved token
  useEffect(() => {
    const initial = loadConnectorConfig();
    if (initial.enabled && initial.token && (initial.baseUrl || initial.wsUrl)) {
      void connect(initial);
    }
    return () => {
      transportRef.current?.disconnect?.();
      transportRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Periodic poll loop for HTTP transport (lightweight ?v= conditional requests)
  useEffect(() => {
    if (status !== "connected" || config.transport !== "http") return;

    let ticks = 0;
    const intervalMs = Math.max(1500, config.pollIntervalMs ?? 3000);
    const id = window.setInterval(() => {
      ticks += 1;
      // Re-check /fights every ~4 ticks (~12s) or whenever no fight is active
      const refreshList = ticks % 4 === 0 || !selectedFightIdRef.current;
      void pollOnce({ refreshFightList: refreshList });
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [status, config.transport, config.pollIntervalMs, pollOnce]);

  // Listen for empty peer OBR.broadcast CONNECTOR_NUDGE to refetch directly from Hub
  useEffect(() => {
    if (!isObrReady || status !== "connected") return;
    return subscribeConnectorNudge(() => {
      void pollOnce({
        refreshFightList: !selectedFightIdRef.current,
      });
    });
  }, [isObrReady, status, pollOnce]);

  const selectFight = useCallback(
    (fightId: string) => {
      setSelectedFightId(fightId);
      selectedFightIdRef.current = fightId;
      setConfig((prev) => {
        const next = { ...prev, selectedFightId: fightId };
        saveConnectorConfig(next);
        return next;
      });
      if (status === "connected") {
        void pollOnce({ forceFull: true });
      }
    },
    [status, pollOnce]
  );

  const refreshNow = useCallback(async () => {
    await pollOnce({ forceFull: true, refreshFightList: true });
  }, [pollOnce]);

  const testPing = useCallback(
    async (draftConfig?: ConnectorConfig): Promise<ConnectorCommandResult> => {
      const cfg = draftConfig ?? config;
      const transport = createConnectorTransport(cfg);
      try {
        if (transport.connect) {
          await transport.connect(() => {});
        }
        const res = await transport.sendCommand({ type: "PING" });
        transport.disconnect?.();
        return res;
      } catch (err) {
        transport.disconnect?.();
        return {
          ok: false,
          code: "PING_FAILED",
          error: err instanceof Error ? err.message : "Ping failed.",
        };
      }
    },
    [config]
  );

  const sendCommand = useCallback(
    async (command: ConnectorCommand): Promise<ConnectorCommandResult> => {
      const transport = transportRef.current;
      if (!transport || status !== "connected") {
        return {
          ok: false,
          code: "NOT_CONNECTED",
          error: "Battle Connector is not connected.",
        };
      }

      const res = await transport.sendCommand(command);

      // Apply fresh server state on both 200 mutations AND 409 STALE_TURN resync!
      if (res.state) {
        applyIncomingFightState(res.state);
      }

      // END_BATTLE returns 200 { ok: true, version } with no `state`: clear & refresh /fights immediately.
      if (res.ok && command.type === "END_BATTLE") {
        setSelectedFightId("");
        selectedFightIdRef.current = "";
        applyIncomingFightState(null);
        void pollOnce({ refreshFightList: true });
      }

      if (res.ok && command.type !== "PING" && !res.ignored) {
        void broadcastConnectorNudge();
      }

      return res;
    },
    [status, applyIncomingFightState, pollOnce]
  );

  const capturePlacements = useCallback(
    async (battle: ActiveBattleState, sceneTokens: TokenRef[]) => {
      const fightId = selectedFightIdRef.current;
      if (!fightId) return 0;
      const res = await captureFightTokenPlacements(
        fightId,
        battle,
        sceneTokens,
        placementsRef.current
      );
      setPlacements(res.placements);
      return res.capturedCount;
    },
    []
  );

  const spawnSavedTokens = useCallback(
    async (battle: ActiveBattleState, templates: MonsterTemplate[]) => {
      const fightId = selectedFightIdRef.current;
      if (!fightId) return { spawnedCount: 0, movedCount: 0 };
      const res = await spawnSavedPlacementsForFight(
        fightId,
        battle,
        templates,
        placementsRef.current
      );
      setPlacements(res.placements);
      return { spawnedCount: res.spawnedCount, movedCount: res.movedCount };
    },
    []
  );

  const rememberTokenLink = useCallback(
    (fightId: string, combatantId: string, linkedTokenId: string) => {
      const next = upsertConnectorPlacement(placementsRef.current, {
        fightId,
        combatantId,
        linkedTokenId,
      });
      setPlacements(next);
    },
    []
  );

  return {
    config,
    status,
    isConnected: status === "connected",
    me,
    fights,
    selectedFightId,
    fightState,
    statblockTemplates,
    placements,
    lastSyncedAt,
    error,
    connect,
    disconnect,
    refreshNow,
    selectFight,
    testPing,
    sendCommand,
    capturePlacements,
    spawnSavedTokens,
    rememberTokenLink,
  };
}
