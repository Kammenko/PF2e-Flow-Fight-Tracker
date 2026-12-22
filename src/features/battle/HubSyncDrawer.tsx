import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  Radio,
  Send,
  X,
} from "lucide-react";
import { HUB_SYNC_ENDPOINT_URL } from "../../core/constants";
import { buildBattleRealtimeTopic } from "../../core/battleRealtimeBridge";

interface HubSyncDrawerProps {
  roomId: string;
  secret: string;
  onRotateSecret?: () => void;
  onClose: () => void;
}

function readSupabaseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    return (
      env?.VITE_SUPABASE_URL?.trim() ||
      "https://weqegfdhuyqfaxsotqfy.supabase.co"
    );
  } catch {
    return "https://weqegfdhuyqfaxsotqfy.supabase.co";
  }
}

function readSupabasePublishableKey(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    return env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || "<VITE_SUPABASE_PUBLISHABLE_KEY>";
  } catch {
    return "<VITE_SUPABASE_PUBLISHABLE_KEY>";
  }
}

export function HubSyncDrawer({
  roomId,
  secret,
  onRotateSecret,
  onClose,
}: HubSyncDrawerProps) {
  const [revealSecret, setRevealSecret] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pingBusy, setPingBusy] = useState(false);
  const [pingResult, setPingResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const topic = buildBattleRealtimeTopic(roomId, secret);
  const maskedSecret =
    secret.length > 8
      ? `${secret.slice(0, 4)}••••••••••••${secret.slice(-4)}`
      : "••••••••";

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      setPingResult({
        ok: false,
        message: "Clipboard access blocked. Copy the value manually.",
      });
    }
  };

  const handleTestPing = async () => {
    setPingBusy(true);
    setPingResult(null);
    try {
      const res = await fetch(HUB_SYNC_ENDPOINT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          secret,
          command: {
            type: "HUB_PING",
            source: "Hub Sync Self-Test",
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        relayed?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setPingResult({
        ok: true,
        message: `Ping relayed (${res.status})! Watch for the toast in your Owlbear Rodeo tab.`,
      });
    } catch (err) {
      setPingResult({
        ok: false,
        message:
          err instanceof Error
            ? `Ping failed: ${err.message}`
            : "Ping failed.",
      });
    } finally {
      setPingBusy(false);
    }
  };

  const buildPairingJson = () =>
    JSON.stringify(
      {
        schema: "pf2e-flow-hub/v1",
        endpoint: HUB_SYNC_ENDPOINT_URL,
        roomId,
        secret,
        realtimeTopic: topic,
        supabaseUrl: readSupabaseUrl(),
        supabasePublishableKey: readSupabasePublishableKey(),
      },
      null,
      2
    );

  const buildDjangoSnippet = () =>
    `# Django backend helper (pip install requests)
import requests

PF2E_FLOW_ENDPOINT = "${HUB_SYNC_ENDPOINT_URL}"
PF2E_FLOW_ROOM_ID = "${roomId}"
PF2E_FLOW_SECRET = "${secret}"

def push_to_obr(command: dict) -> dict:
    resp = requests.post(
        PF2E_FLOW_ENDPOINT,
        json={
            "roomId": PF2E_FLOW_ROOM_ID,
            "secret": PF2E_FLOW_SECRET,
            "command": command,
        },
        timeout=5,
    )
    resp.raise_for_status()
    return resp.json()

# Example 1: Sync full battle state from your Hub tracker
push_to_obr({
    "type": "HUB_SYNC_BATTLE_STATE",
    "payload": {
        "name": "Crypt Ambush",
        "round": 1,
        "activeTurnExternalId": "goblin-1",
        "combatants": [
            {
                "externalId": "goblin-1",
                "side": "npc",
                "name": "Goblin Warrior #1",
                "initiative": 19,
                "ac": 16,
                "maxHp": 6,
                "currentHp": 6,
                "conditions": ["Off-Guard"],
                "isHidden": False,
            }
        ],
    },
})

# Example 2: Patch a single combatant's HP/conditions
push_to_obr({
    "type": "HUB_UPDATE_COMBATANT",
    "patch": {
        "externalId": "goblin-1",
        "currentHp": 2,
        "conditions": ["Prone", "Frightened 1"],
    },
})`;

  const buildReactSnippet = () =>
    `// React Hub 2-way integration (push via fetch + subscribe via @supabase/supabase-js)
import { createClient } from "@supabase/supabase-js";

const HUB_ENDPOINT = "${HUB_SYNC_ENDPOINT_URL}";
const ROOM_ID = "${roomId}";
const SECRET = "${secret}";

export async function sendObrCommand(command) {
  const res = await fetch(HUB_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId: ROOM_ID, secret: SECRET, command }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

// Subscribe to live OBR updates (PC HP changes, token links, player combat logs)
export function subscribeObrUpdates({ onBattleState, onCombatEvents }) {
  const supabase = createClient(
    "${readSupabaseUrl()}",
    "${readSupabasePublishableKey()}",
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const channel = supabase.channel("pf2e-battle:" + ROOM_ID + ":" + SECRET);
  channel
    .on("broadcast", { event: "BATTLE_STATE" }, ({ payload }) => onBattleState?.(payload))
    .on("broadcast", { event: "ACTIVE_EVENTS" }, ({ payload }) => onCombatEvents?.(payload))
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        channel.send({ type: "broadcast", event: "CONSOLE_HELLO", payload: { at: Date.now() } });
      }
    });
  return () => supabase.removeChannel(channel);
}`;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Campaign Hub Sync">
      <div className="modal-card" style={{ maxWidth: 420 }}>
        <div className="card-header">
          <h3 className="card-title">
            <Plug size={14} /> Campaign Hub Live Sync
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close Hub Sync"
          >
            <X size={14} />
          </button>
        </div>

        <div className="row-sub" style={{ marginBottom: 8 }}>
          Connect your external Django + React Campaign Hub to control this
          Owlbear Rodeo room in real time (HP, turns, visibility, map overlays,
          and encounter imports). See <code>docs/HUB_INTEGRATION.md</code> for
          the full contract.
        </div>

        <div className="stack-xs">
          <div>
            <div className="field-label">HTTP Webhook Endpoint (POST)</div>
            <div className="inline-add-row">
              <input
                className="input input-xs"
                readOnly
                value={HUB_SYNC_ENDPOINT_URL}
              />
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => void copyText("endpoint", HUB_SYNC_ENDPOINT_URL)}
              >
                {copiedKey === "endpoint" ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>
          </div>

          <div className="two-col">
            <div>
              <div className="field-label">OBR Room ID</div>
              <div className="inline-add-row">
                <input className="input input-xs" readOnly value={roomId} />
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void copyText("room", roomId)}
                >
                  {copiedKey === "room" ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </div>
            </div>

            <div>
              <div className="field-label">GM Pairing Secret</div>
              <div className="inline-add-row">
                <input
                  className="input input-xs"
                  readOnly
                  value={revealSecret ? secret : maskedSecret}
                />
                <button
                  type="button"
                  className="btn-icon btn-icon-xs"
                  onClick={() => setRevealSecret((v) => !v)}
                  title={revealSecret ? "Hide secret" : "Reveal secret"}
                >
                  {revealSecret ? <EyeOff size={11} /> : <Eye size={11} />}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void copyText("secret", secret)}
                >
                  {copiedKey === "secret" ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="field-label">
              <Radio size={10} /> Realtime Channel Topic (2-Way Subscribe)
            </div>
            <div className="inline-add-row">
              <input
                className="input input-xs"
                readOnly
                value={revealSecret ? topic : `pf2e-battle:${roomId}:${maskedSecret}`}
              />
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => void copyText("topic", topic)}
              >
                {copiedKey === "topic" ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>
          </div>

          <div className="btn-row" style={{ flexWrap: "wrap", gap: 6, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={pingBusy}
              onClick={() => void handleTestPing()}
            >
              <Send size={11} /> {pingBusy ? "Pinging..." : "Test Live Ping"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => void copyText("pairing", buildPairingJson())}
            >
              {copiedKey === "pairing" ? <Check size={11} /> : <Copy size={11} />}{" "}
              Copy Pairing JSON
            </button>
            {onRotateSecret && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={onRotateSecret}
                title="Invalidate current key and generate a new secret"
              >
                <KeyRound size={11} /> Rotate Key
              </button>
            )}
          </div>

          <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => void copyText("django", buildDjangoSnippet())}
            >
              {copiedKey === "django" ? <Check size={11} /> : <Copy size={11} />}{" "}
              Copy Django Snippet
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => void copyText("react", buildReactSnippet())}
            >
              {copiedKey === "react" ? <Check size={11} /> : <Copy size={11} />}{" "}
              Copy React Snippet
            </button>
          </div>

          {pingResult && (
            <div
              className={`alert ${pingResult.ok ? "alert-success" : "alert-error"}`}
              style={{ marginTop: 4 }}
            >
              {pingResult.message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
