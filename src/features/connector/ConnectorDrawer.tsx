import { useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  MapPin,
  Plug,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
  Unplug,
  X,
} from "lucide-react";
import type {
  ActiveBattleState,
  MonsterTemplate,
  TokenRef,
} from "../../core/types";
import type { UseBattleConnectorReturn } from "./useBattleConnector";
import type { ConnectorConfig, ConnectorTransportMode } from "./types";

interface ConnectorDrawerProps {
  connector: UseBattleConnectorReturn;
  isGm: boolean;
  activeBattle: ActiveBattleState | null;
  sceneTokens: TokenRef[];
  monsterTemplates: MonsterTemplate[];
  onClose: () => void;
}

export function ConnectorDrawer({
  connector,
  isGm,
  activeBattle,
  sceneTokens,
  monsterTemplates,
  onClose,
}: ConnectorDrawerProps) {
  const [transport, setTransport] = useState<ConnectorTransportMode>(
    connector.config.transport
  );
  const [baseUrl, setBaseUrl] = useState<string>(connector.config.baseUrl);
  const [wsUrl, setWsUrl] = useState<string>(connector.config.wsUrl);
  const [token, setToken] = useState<string>(connector.config.token);
  const [showToken, setShowToken] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const buildDraftConfig = (): ConnectorConfig => ({
    ...connector.config,
    transport,
    baseUrl: baseUrl.trim(),
    wsUrl: wsUrl.trim(),
    token: token.trim(),
  });

  const handleConnect = async () => {
    setBusy(true);
    setFeedback(null);
    const ok = await connector.connect(buildDraftConfig());
    setBusy(false);
    if (ok) {
      setFeedback({
        ok: true,
        message: "Connected! Live 2-way battle sync is active.",
      });
    } else {
      // Let the fresh connector.error render cleanly rather than freezing stale state.
      setFeedback(null);
    }
  };

  const handleTestPing = async () => {
    setBusy(true);
    setFeedback(null);
    const res = await connector.testPing(buildDraftConfig());
    setBusy(false);
    if (res.ok) {
      setFeedback({
        ok: true,
        message: `PING OK (${res.role?.toUpperCase() ?? "AUTH"})${
          res.serverTime ? ` · ${res.serverTime}` : ""
        }`,
      });
    } else {
      setFeedback({
        ok: false,
        message: `PING failed (${res.code ?? "ERROR"}): ${
          res.error ?? "Check endpoint and token."
        }`,
      });
    }
  };

  const handleCapturePlacements = async () => {
    if (!activeBattle) return;
    setBusy(true);
    const count = await connector.capturePlacements(activeBattle, sceneTokens);
    setBusy(false);
    setFeedback({
      ok: count > 0,
      message:
        count > 0
          ? `Saved OBR map positions for ${count} linked token${
              count === 1 ? "" : "s"
            }.`
          : "No linked tokens found on this map yet. Link tokens in the Battle tab first.",
    });
  };

  const handleSpawnSaved = async () => {
    if (!activeBattle) return;
    setBusy(true);
    const { spawnedCount, movedCount } = await connector.spawnSavedTokens(
      activeBattle,
      monsterTemplates
    );
    setBusy(false);
    setFeedback({
      ok: spawnedCount + movedCount > 0,
      message:
        spawnedCount + movedCount > 0
          ? `Map synced: spawned ${spawnedCount}, positioned ${movedCount} saved token(s).`
          : "No saved placements found for this fight yet.",
    });
  };

  const syncedTimeLabel = connector.lastSyncedAt
    ? new Date(connector.lastSyncedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="External Battle Connector"
    >
      <div className="modal-card" style={{ maxWidth: 440 }}>
        <div className="card-header">
          <h3 className="card-title">
            <Plug size={14} /> Battle Connector (2-Way Sync)
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close Battle Connector"
          >
            <X size={14} />
          </button>
        </div>

        <div className="row-sub" style={{ marginBottom: 10 }}>
          <strong>Per-User Hub Connection:</strong> Both the GM and each player
          connect with their own personal Bearer token from{" "}
          <strong>Party Hub</strong> (or any{" "}
          <code>pf2e-battle-connector/v1</code> tracker). No fight data is
          relayed through other users.
        </div>

        {/* Connection Banner */}
        {connector.isConnected && connector.me && (
          <div
            className="alert alert-success"
            style={{
              marginBottom: 10,
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <CheckCircle2 size={13} />
                <strong>{connector.me.serverName}</strong> ·{" "}
                {connector.me.displayName} ({connector.me.role.toUpperCase()})
              </span>
              {syncedTimeLabel && (
                <span className="pill-badge">{syncedTimeLabel}</span>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              <span className="pill-badge">
                Transport: {connector.config.transport.toUpperCase()}
              </span>
              {connector.me.capabilities.serverTicksFrightened && (
                <span className="pill-badge">Server ticks Frightened</span>
              )}
              {connector.me.capabilities.supportsTempHp && (
                <span className="pill-badge">Temp HP</span>
              )}
              {connector.me.capabilities.supportsHazards && (
                <span className="pill-badge">Hazards</span>
              )}
            </div>
          </div>
        )}

        <div className="stack-xs">
          {/* Transport Selector */}
          <div>
            <div className="field-label">Transport Protocol</div>
            <div className="btn-row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`btn btn-xs ${
                  transport === "http" ? "btn-primary" : "btn-secondary"
                }`}
                onClick={() => setTransport("http")}
              >
                HTTP (Party Hub / WSGI)
              </button>
              <button
                type="button"
                className={`btn btn-xs ${
                  transport === "ws" ? "btn-primary" : "btn-secondary"
                }`}
                onClick={() => setTransport("ws")}
              >
                <Radio size={11} /> WebSocket (wss://)
              </button>
            </div>
          </div>

          {/* Endpoint URL(s) */}
          {transport === "http" ? (
            <div>
              <label className="field-label" htmlFor="connector-base-url">
                Connector API Base URL
              </label>
              <input
                id="connector-base-url"
                className="input input-xs"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://hub.nissatech.com/owlbear/api/v1"
              />
            </div>
          ) : (
            <div className="stack-xs">
              <div>
                <label className="field-label" htmlFor="connector-ws-url">
                  WebSocket URL (wss://)
                </label>
                <input
                  id="connector-ws-url"
                  className="input input-xs"
                  value={wsUrl}
                  onChange={(e) => setWsUrl(e.target.value)}
                  placeholder="wss://tracker.example.com/owlbear/ws"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="connector-ws-http-url">
                  Optional HTTP Base URL (for /me &amp; statblocks)
                </label>
                <input
                  id="connector-ws-http-url"
                  className="input input-xs"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://tracker.example.com/owlbear/api/v1"
                />
              </div>
            </div>
          )}

          {/* Personal Bearer Token */}
          <div>
            <label className="field-label" htmlFor="connector-token">
              Personal Bearer Token (from Hub Profile -&gt; Owlbear Connector)
            </label>
            <div className="inline-add-row">
              <input
                id="connector-token"
                type={showToken ? "text" : "password"}
                className="input input-xs"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste your Bearer token..."
                autoComplete="off"
              />
              <button
                type="button"
                className="btn-icon btn-icon-xs"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? "Hide token" : "Show token"}
                title={showToken ? "Hide token" : "Show token"}
              >
                {showToken ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="btn-row" style={{ flexWrap: "wrap", gap: 6, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={busy || !token.trim()}
              onClick={() => void handleConnect()}
            >
              <Plug size={11} />{" "}
              {busy
                ? "Connecting..."
                : connector.isConnected
                ? "Reconnect"
                : "Connect"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={busy || !token.trim()}
              onClick={() => void handleTestPing()}
            >
              <Send size={11} /> Test PING
            </button>
            {connector.isConnected && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={busy}
                  onClick={() => void connector.refreshNow()}
                >
                  <RefreshCw size={11} /> Refresh
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    connector.disconnect();
                    setToken("");
                    setFeedback({ ok: true, message: "Disconnected and cleared saved token." });
                  }}
                >
                  <Unplug size={11} /> Disconnect
                </button>
              </>
            )}
          </div>

          {/* Open Fights Selector */}
          {connector.isConnected && (
            <div
              style={{
                borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
                marginTop: 4,
              }}
            >
              <div className="field-label">Shown Fights</div>
              {connector.fights.length === 0 ? (
                <div className="row-sub">
                  No fights are currently shown to players. Toggle{" "}
                  <strong>Show to players</strong> on an encounter in Hub and it
                  will appear here automatically.
                </div>
              ) : (
                <select
                  className="select"
                  value={connector.selectedFightId}
                  onChange={(e) => connector.selectFight(e.target.value)}
                >
                  {connector.fights.map((f) => (
                    <option key={f.fightId} value={f.fightId}>
                      {f.name ? f.name : `Fight #${f.fightId}`} ·{" "}
                      {f.phase === "combat"
                        ? `Round ${f.round}`
                        : f.phase === "initiative"
                        ? "Initiative"
                        : "Free Roam"}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* GM Map Token Placement Bridge */}
          {connector.isConnected &&
            isGm &&
            connector.me?.role === "gm" &&
            activeBattle && (
            <div
              style={{
                borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
                marginTop: 4,
              }}
            >
              <div className="field-label">Owlbear Map Token Bridge (GM)</div>
              <div className="row-sub" style={{ marginBottom: 6 }}>
                Save monster token positions from this map locally so you can
                spawn or re-place them on cue when directing this fight from Hub.
              </div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={busy}
                  onClick={() => void handleCapturePlacements()}
                >
                  <MapPin size={11} /> Save Map Positions
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={busy}
                  onClick={() => void handleSpawnSaved()}
                >
                  <Sparkles size={11} /> Spawn Saved Tokens
                </button>
              </div>
            </div>
          )}

          {(feedback || connector.error) && (
            <div
              className={`alert ${
                feedback
                  ? feedback.ok
                    ? "alert-success"
                    : "alert-error"
                  : "alert-error"
              }`}
              style={{ marginTop: 4 }}
            >
              {feedback ? feedback.message : connector.error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
