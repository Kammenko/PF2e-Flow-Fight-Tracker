# Campaign Hub Real-Time Integration (`pf2e-flow-hub/v1`)

This document specifies how an external **Django backend + React frontend** Campaign Hub (or any 3rd-party encounter/combat tracker) integrates in **real time (2-way)** with **PF2e Flow Fight Tracker** inside Owlbear Rodeo 2.0—without touching OBR room metadata or requiring the Hub to speak the OBR SDK.

---

## Architecture Overview

```text
Django Backend / React Hub
   │
   ├── 1. Push Commands (HTTP POST) ──▶ Supabase Edge Function: /functions/v1/hub-sync
   │                                       │ (validates roomId + GM secret, relays)
   │                                       ▼
   └── 2. Subscribe Live (WebSocket) ◀── Supabase Realtime Channel
                                         pf2e-battle:<roomId>:<secret>
                                           │
                                           ▼
                                   OBR Extension (GM Tab)
                                     ├── Updates OBR Tokens (visibility / links)
                                     ├── Draws Local Map Overlays (turn ring, HP bar, conditions)
                                     ├── Syncs PC Vitals & Privacy-Filtered Initiative to Players
                                     └── Broadcasts Live State & Combat Beats back to Hub
```

### Key Guarantees
- **Zero OBR Room Metadata:** Everything syncs via secret-scoped Supabase Realtime Broadcast (`pf2e-battle:<roomId>:<secret>`) and `OBR.broadcast`.
- **No OBR Auth Needed on Your Hub:** Your Hub only needs the GM's **Room ID** and **Pairing Secret** (copied from the **`Battle → Hub`** drawer inside OBR).
- **Non-Destructive Sync:** When your Hub pushes HP, turns, conditions, or hidden status, the OBR extension **preserves** existing OBR token links (`linkedTokenId`), pinned map coordinates (`plannedPosition`), token artwork snapshots, and player visibility settings.
- **Rotatable Credentials:** Clicking **Rotate Key** in OBR immediately invalidates the old secret and generates a fresh 32-char hex key.

---

## 1. Pairing Your Campaign Hub

1. Open your Owlbear Rodeo room as the **GM**.
2. Open **PF2e Flow Fight Tracker → `Battle` tab → `Hub`** button (or **`Hub Sync`** in the full-screen Battle Console).
3. Copy:
   - **Endpoint URL:** `https://weqegfdhuyqfaxsotqfy.supabase.co/functions/v1/hub-sync`
   - **Room ID:** e.g. `obr-room-abc123`
   - **GM Secret:** 32-character hex secret (can also be sent in header `X-Hub-Secret`)
   - **Realtime Topic:** `pf2e-battle:<roomId>:<secret>`
4. Click **Test Live Ping** in the drawer to verify end-to-end delivery.

---

## 2. Pushing Commands from Django or React (`POST /functions/v1/hub-sync`)

All commands use the same JSON envelope:

```http
POST https://weqegfdhuyqfaxsotqfy.supabase.co/functions/v1/hub-sync
Content-Type: application/json

{
  "roomId": "<OBR_ROOM_ID>",
  "secret": "<GM_PAIRING_SECRET>",
  "command": {
    "type": "<COMMAND_TYPE>",
    ...
  }
}
```

- **Success Response:** `202 Accepted` with `{ "ok": true, "relayed": "<COMMAND_TYPE>", "roomId": "...", "timestamp": 1734500000000 }`.
- **Payload Limit:** 220 KB per HTTP request.
- **CORS:** Enabled (`Access-Control-Allow-Origin: *`), so both Django server-side `requests.post` and React browser `fetch()` work out of the box.

### Supported Commands

#### A. `HUB_PING`
Verify connectivity and trigger OBR to immediately push its latest live state snapshots back over Realtime.
```json
{
  "type": "HUB_PING",
  "source": "My Campaign Hub"
}
```

#### B. `HUB_IMPORT_ENCOUNTER`
Import a planned encounter into the GM's **Encounter Planner** (and optionally launch it immediately). Accepts either `payload` (structured `pf2e-flow-encounter/v1` JSON or generic enemy array) or `rawText` (plain text like `"Crypt Ambush\n3x Goblin Warrior, 1x Goblin Pyro"`).

```json
{
  "type": "HUB_IMPORT_ENCOUNTER",
  "autoStart": false,
  "spawnPlannedUnplaced": true,
  "payload": {
    "schema": "pf2e-flow-encounter/v1",
    "name": "Crypt Ambush",
    "setting": "Torchlit crypt corridor",
    "includePartyPcs": true,
    "monsters": [
      {
        "id": "hub-boss-1",
        "name": "Crypt Necromancer",
        "level": 4,
        "ac": 20,
        "maxHp": 58,
        "fortitude": 9,
        "reflex": 10,
        "will": 13,
        "perception": 11,
        "attacks": [
          {
            "id": "staff",
            "name": "Blight Staff",
            "attackBonus": 12,
            "damageFormula": "1d8+4",
            "damageType": "B",
            "isRanged": false,
            "isAgile": false,
            "traits": ["magical"]
          }
        ]
      }
    ],
    "slots": [
      { "externalId": "hub-npc-1", "name": "Crypt Necromancer", "count": 1, "startHidden": true },
      { "externalId": "hub-npc-2", "name": "Skeleton Guard", "count": 3 }
    ]
  }
}
```

#### C. `HUB_SYNC_BATTLE_STATE`
Push the full authoritative combatant list, round, and active turn from your Hub tracker into OBR. Match existing OBR combatants by `externalId` (recommended), `id`, `linkedTokenId`, or case-insensitive `name`.

```json
{
  "type": "HUB_SYNC_BATTLE_STATE",
  "payload": {
    "name": "Crypt Ambush",
    "round": 2,
    "activeTurnExternalId": "hub-npc-1",
    "combatants": [
      {
        "externalId": "hub-pc-1",
        "side": "pc",
        "name": "Valeros",
        "initiative": 21,
        "ac": 22,
        "maxHp": 68,
        "currentHp": 54,
        "conditions": ["Shield Raised"]
      },
      {
        "externalId": "hub-npc-1",
        "side": "npc",
        "name": "Crypt Necromancer",
        "initiative": 18,
        "ac": 20,
        "maxHp": 58,
        "currentHp": 42,
        "conditions": ["Frightened 1", "Prone"],
        "isHidden": false
      }
    ]
  }
}
```

#### D. `HUB_UPDATE_COMBATANT`
Low-latency patch for a single combatant (HP, AC, initiative, conditions, hidden/defeated state). Automatically updates the OBR token's map visibility when `isHidden` changes, refreshes map HP/condition overlays, and syncs PC HP back to the player's sheet.

```json
{
  "type": "HUB_UPDATE_COMBATANT",
  "patch": {
    "externalId": "hub-npc-1",
    "currentHp": 18,
    "conditions": ["Frightened 2", "Off-Guard"],
    "isHidden": false
  }
}
```

#### E. `HUB_SET_TURN`
Jump directly to a specific combatant's turn (and optionally set the round). Resets that combatant's 3-action economy and switches the GM's active NPC actor if it's an NPC turn.

```json
{
  "type": "HUB_SET_TURN",
  "externalId": "hub-npc-1",
  "round": 3
}
```

#### F. `ADVANCE_TURN` & `END_BATTLE`
```json
{ "type": "ADVANCE_TURN", "delta": 1 }
```
```json
{ "type": "END_BATTLE" }
```

#### G. `LOG_COMBAT_EVENT`
Append a combat beat straight into the active Fight Session & Flow Storyboard.

---

## 3. Receiving Live Updates from OBR (2-Way Realtime Subscription)

Your React Hub (or Python Realtime client) can subscribe directly to Supabase Realtime topic `pf2e-battle:<roomId>:<secret>` using the project URL and publishable key from the Hub Sync drawer.

### Outbound Events Emitted by OBR
| Event | Payload Summary |
| --- | --- |
| `BATTLE_STATE` | `{ activeBattle, turnEconomyByChar, activeNpcCombatantId, selectedTargetId }` |
| `ACTIVE_EVENTS` | `{ activeSessionId, activeSessionName, events }` (all player & GM combat beats) |
| `TOKENS_STATE` | `{ gmSceneTokens }` (sanitized OBR map tokens & positions) |
| `SAVES_STATE` | `{ pendingSaves }` (AoE saving throw requests from players) |
| `LIBRARY_STATE` | `{ monsterTemplates, plannedEncounters, characters }` |
| `HOST_HEARTBEAT` | `{ at: <epochMs> }` every 8 seconds while the GM's OBR tab is open |

> **Note on Large Payloads:** OBR chunks messages larger than 140 KB into `{ batchId, index, total, data }` envelopes (small messages arrive as a single chunk with `total: 1`). Reassemble chunks by `batchId` and `JSON.parse(parts.join(""))` as shown below.

---

## 4. Copy-Paste Starter Snippets

### Django Backend (`services/obr_sync.py`)

```python
import os
import requests

HUB_SYNC_URL = os.environ.get(
    "PF2E_FLOW_HUB_URL",
    "https://weqegfdhuyqfaxsotqfy.supabase.co/functions/v1/hub-sync",
)

def send_obr_command(room_id: str, secret: str, command: dict) -> dict:
    response = requests.post(
        HUB_SYNC_URL,
        json={
            "roomId": room_id,
            "secret": secret,
            "command": command,
        },
        timeout=5,
    )
    response.raise_for_status()
    return response.json()

def sync_combatant_hp(room_id: str, secret: str, external_id: str, hp: int, conditions: list[str]):
    return send_obr_command(
        room_id,
        secret,
        {
            "type": "HUB_UPDATE_COMBATANT",
            "patch": {
                "externalId": external_id,
                "currentHp": hp,
                "conditions": conditions,
            },
        },
    )
```

### React Frontend Hook (`hooks/useObrBattleBridge.ts`)

```ts
import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

function decodeChunked<T>(
  buffers: Map<string, string[]>,
  payload: unknown
): T | null {
  if (
    payload &&
    typeof payload === "object" &&
    "batchId" in payload &&
    "total" in payload &&
    "data" in payload
  ) {
    const env = payload as {
      batchId: string;
      index: number;
      total: number;
      data: string;
    };
    const arr = buffers.get(env.batchId) ?? new Array<string>(env.total);
    arr[env.index] = env.data;
    buffers.set(env.batchId, arr);
    if (arr.filter((s) => typeof s === "string").length < env.total) return null;
    buffers.delete(env.batchId);
    return JSON.parse(arr.join("")) as T;
  }
  return payload as T;
}

export function useObrBattleBridge(config: {
  supabaseUrl: string;
  supabaseKey: string;
  roomId: string;
  secret: string;
}) {
  const [battle, setBattle] = useState<unknown>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!config.roomId || !config.secret) return;
    const supabase = createClient(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const buffers = new Map<string, string[]>();
    const channel = supabase.channel(
      `pf2e-battle:${config.roomId}:${config.secret}`
    );

    channel
      .on("broadcast", { event: "HOST_HEARTBEAT" }, () => setConnected(true))
      .on("broadcast", { event: "HOST_DISCONNECTED" }, () => setConnected(false))
      .on("broadcast", { event: "BATTLE_STATE" }, ({ payload }) => {
        const parsed = decodeChunked<{ activeBattle: unknown }>(buffers, payload);
        if (parsed) {
          setConnected(true);
          setBattle(parsed.activeBattle);
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void channel.send({
            type: "broadcast",
            event: "CONSOLE_HELLO",
            payload: { at: Date.now() },
          });
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [config.supabaseUrl, config.supabaseKey, config.roomId, config.secret]);

  return { battle, connected };
}
```

---

## 5. Portable Encounter File Format (`pf2e-flow-encounter/v1`)

Both **Encounter Planner → Import / Export** and `HUB_IMPORT_ENCOUNTER` use the same portable JSON schema:

```json
{
  "schema": "pf2e-flow-encounter/v1",
  "exportedAt": "2026-12-22T18:00:00.000Z",
  "name": "Crypt Ambush",
  "setting": "Flooded stone vault",
  "includePartyPcs": true,
  "monsters": [],
  "slots": [
    {
      "id": "slot-1",
      "externalId": "hub-npc-1",
      "templateId": "aon-goblin-warrior",
      "displayName": "Goblin Warrior #1",
      "countIndex": 1,
      "startHidden": false
    }
  ]
}
```

You can also paste or upload plain-text lists directly in the **Encounter Planner → Import** panel:
```text
Crypt Ambush
3x Goblin Warrior
1x Goblin Pyro, 2x Shadow Imp
```
Unknown creatures automatically generate editable placeholder statblocks in your Monster Library.
