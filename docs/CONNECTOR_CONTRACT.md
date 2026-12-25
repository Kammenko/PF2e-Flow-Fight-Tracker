# PF2e Battle Connector Contract (`pf2e-battle-connector/v1`)

A **decoupled, event/command-based, 2-way sync contract** between **PF2e Flow Fight Tracker** (Owlbear Rodeo 2.0 extension) and any external battle/encounter tracker—validated end-to-end against **Party Hub** (`Django 5.2 + SQLite + HTMX`) while keeping both projects completely independent.

- **Zero tight coupling:** Neither app hosts the other or knows the other's internals.
- **Strict command allowlist:** Only explicitly listed commands are accepted; any unknown `type` MUST be rejected (`400 UNSUPPORTED_COMMAND`).
- **Per-user server authority:** Every request authenticates with a per-user **Bearer token** (`Authorization: Bearer <token>`). The server enforces visibility and permissions (`gm` vs `player`) on every read and write—hidden creatures, encounter titles, enemy initiatives, unrevealed names, and GM notes never leave the server for players.
- **Two pluggable transports, one JSON contract:**
  - **`http` transport** (works immediately with WSGI servers like Party Hub—no ASGI/Redis/WebSockets needed) + instant `OBR.broadcast` nudge across table tabs.
  - **`ws` transport** (`wss://...`) sending/receiving the exact same JSON command & state envelopes for WebSocket-native servers (or Hub if upgraded to ASGI later).

---

## 1. Authentication, Provisioning & Security Rules

1. **Bearer Token Only (No Session Cookies):** All connector calls send `Authorization: Bearer <token>`. Connector endpoints MUST ignore browser session cookies (`@login_not_required`, `@csrf_exempt` in Django) and return JSON `401 UNAUTHORIZED` (never a `302` login redirect) when the token is missing, invalid, revoked, or expired.
2. **Token Provisioning & Lifecycle:**
   - Tokens belong to a single user (`role: "gm" | "player"`), are stored hashed at rest (e.g. SHA-256), are revocable by the user, and expire after inactivity (e.g. 90 days).
   - Provisioned either via a user **Profile -> Generate Owlbear Token** button (shown once to paste into PF2e Flow's Connector Drawer) or an optional 1-click `POST /claim` device-code flow.
3. **Strict Command Allowlist:** Unknown `command.type` values MUST return `400` (`{ "ok": false, "code": "UNSUPPORTED_COMMAND" }`).
4. **Role & Ownership Enforcement:** GM-only commands sent by a `player` token MUST return `403` (`{ "ok": false, "code": "FORBIDDEN" }`). Players may only mutate their own PC (`SUBMIT_INITIATIVE` while `round === 0`, `APPLY_HP_DELTA`, `SET_TEMP_HP`, `SET_CONDITION`, `REMOVE_CONDITION`, and `END_TURN` only while it is their own turn).
5. **CORS (HTTP Transport):**
   - Handle `OPTIONS` preflight **without** requiring auth.
   - Match `Origin` against an explicit server allowlist (e.g. `PARTYHUB_CONNECTOR_ORIGINS`: `https://kammenko.github.io`, plus `http://localhost:5173` in dev).
   - Attach `Access-Control-Allow-Origin: <matched-origin>`, `Access-Control-Allow-Headers: Authorization, Content-Type`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, and `Vary: Origin` on **every** response (`200`, `204`, `4xx`, `5xx`).
   - **Never** set `Access-Control-Allow-Credentials: true` (auth is Bearer-only).
6. **Transactional Idempotency:** Every mutating command includes a unique `requestId` (UUID). The server persists processed `requestId`s in shared storage (e.g. a SQLite `ConnectorCommandReceipt` table inside the same `transaction.atomic()` as the mutation and `version` bump—not worker-local RAM) and returns the stored response without re-applying HP/turn changes on retries.

---

## 2. Transport Binding

### A. HTTP Transport (`https://<host><basePath>`) — Recommended for Hub (WSGI)

| Method & Path | Purpose |
| --- | --- |
| `GET /me` | Returns authenticated identity & connector capabilities (`schema`, `serverName`, `role`, `displayName`, `ownedCharacterIds`, `capabilities`). |
| `GET /fights` *(optional `?v={hash}`)* | Lists battles currently open for the connector (`open_in_owlbear = true`), filtered by role. Players only see fights where `shown = true` (and containing their PC if restricted). Returns `204 No Content` if `?v=` matches current list state. |
| `GET /fights/{id}?v={version}` | Returns full caller-filtered `ConnectorFightState` JSON, or **`204 No Content`** if `version` is unchanged. Polled every ~3s and refetched immediately on peer `OBR.broadcast` nudge. |
| `GET /combatants/{id}/statblock` | **GM only.** Returns normalized JSON creature/hazard statblock (AC, saves, strikes, spells, abilities, hardness, and structured IWR) for PF2e Flow's automatic IWR & NPC piloting. Returns `404` for PCs or combatants without an attached statblock. |
| `POST /commands` | Executes one allowlisted `ConnectorCommandEnvelope` and returns `{ ok, version, state, ignored? }` on `200`, or `{ ok: false, code, error, state? }` on error (`409 STALE_TURN` includes fresh caller-filtered `state` for 1-round-trip resync). |

### B. WebSocket Transport (`wss://<host><wsPath>`) — Future / WS-Native Trackers

- Authenticates on connect via first message `{ "type": "AUTH", "token": "<bearer>" }` (or subprotocol).
- **Client -> Server:** Sends the exact same `ConnectorCommandEnvelope` objects as `POST /commands` (strictly allowlisted; unknown types rejected with `{ "type": "ERROR", "code": "UNSUPPORTED_COMMAND" }`).
- **Server -> Client:** Pushes `{ "type": "STATE_SNAPSHOT", "state": <ConnectorFightState> }`, `{ "type": "COMMAND_ACK", "requestId": "...", "ok": true, "version": 42, "state": <ConnectorFightState> }`, and `{ "type": "ERROR", "requestId": "...", "code": "...", "error": "...", "state?": <ConnectorFightState> }`.

---

## 3. Canonical Data Shapes (Aligned with Hub's Battle Schema)

### `GET /me` Response
```json
{
  "schema": "pf2e-battle-connector/v1",
  "serverName": "Party Hub",
  "role": "gm",
  "displayName": "GM",
  "ownedCharacterIds": [],
  "capabilities": {
    "serverTicksFrightened": true,
    "supportsTempHp": true,
    "supportsHazards": true,
    "supportsConditionDurations": false,
    "supportsCombatLog": false
  }
}
```
> **Important:**
> - When `capabilities.serverTicksFrightened === true`, PF2e Flow disables client-side `frightened` auto-decrement on End Turn so `frightened` is never decremented twice.
> - When `capabilities.supportsConditionDurations === false`, PF2e Flow treats per-condition `rounds` as local-only (or hides server sync for durations).

### `ConnectorFightState` (`GET /fights/{id}`)
GM view example (players receive a server-filtered version—see Visibility Rules below):
```json
{
  "schema": "pf2e-battle-connector/v1",
  "fightId": "12",
  "name": "Crypt Ambush",
  "phase": "combat",
  "round": 2,
  "version": 18,
  "currentCombatantId": "44",
  "combatants": [
    {
      "id": "41",
      "kind": "pc",
      "name": "Valeros",
      "characterId": "7",
      "isOwnedByMe": true,
      "initiative": 21,
      "hp": 54,
      "hpMax": 68,
      "tempHp": 5,
      "hpPercent": 79,
      "hpWords": "Hurt",
      "hpView": "full",
      "ac": 22,
      "conditions": { "shield raised": null, "frightened": 1 },
      "hidden": false,
      "revealName": true,
      "revealAc": true,
      "isDefeated": false,
      "tokenImageUrl": null
    },
    {
      "id": "44",
      "kind": "creature",
      "name": "Creature 1",
      "hpPercent": 45,
      "hpWords": "Bloodied",
      "hpView": "words",
      "conditions": { "prone": null },
      "hidden": false,
      "revealName": false,
      "revealAc": false,
      "isDefeated": false
    }
  ]
}
```

### Phase Lifecycle Truth Table (`open_in_owlbear` × `shown` × `round`)

| Server State | GM Sees | Player Sees |
| --- | --- | --- |
| `open_in_owlbear = false` | Hidden (`404` on `/fights/{id}`, omitted from `/fights`) | Hidden (`404` / omitted) |
| `open_in_owlbear = true, shown = false` | `phase: "initiative"` (GM prep / staging) | `phase: "free_roam"` (omitted from `/fights`, or tombstone `{ phase: "free_roam", round: 0, combatants: [] }` on `/fights/{id}`) |
| `open_in_owlbear = true, shown = true, round === 0` | `phase: "initiative"` | `phase: "initiative"` (PCs & non-hidden combatants; players submit IRL initiative) |
| `open_in_owlbear = true, shown = true, round >= 1` | `phase: "combat"` | `phase: "combat"` (active turn order) |

- **`END_BATTLE`** transitions the fight to `round = 0, current = null` **and** sets `shown = false`, immediately returning connected players to `"free_roam"` while leaving the encounter intact for the GM.

### Player Privacy & Visibility Rules (Dedicated GM vs Player Serializers)
- **Dedicated GM path:** The server MUST NOT run the GM serializer through a player-masking helper; GM always receives full `name`, `initiative`, `hp`, `hpMax`, `tempHp`, `ac`, and `hidden` combatants.
- **Player omissions (never sent on the wire):**
  - **Omit `name` (encounter title)** on `ConnectorFightState` for players.
  - **Omit hidden combatants** (`hidden === true`) completely from `combatants[]`.
  - **Omit `initiative` on non-PC combatants** (`kind !== "pc"`) for players; preserve server-sorted order.
  - **Omit `hp`, `hpMax`, `tempHp`, `hpPercent`, `hpWords`, `ac`** whenever disallowed by the combatant's `hpView` (`"none" | "bar" | "words" | "full"`) or `revealAc`. PF2e Flow MUST render only what was received—never inventing fallback defaults like `20 HP` or `AC 15`.
- **Player-safe labels & HP words:**
  - When `revealName === false` for a player, `name` is the server's masked label (e.g. `"Creature 1"`, `"Hazard 1"`, or custom `player_name`)—never the real creature name.
  - Standard `hpWords` values: `"Unhurt" | "Hurt" | "Bloodied" | "Near death" | "Down"`.
- **Conditions dict:** Lowercase keys mapping to integer value or `null` (`{ "frightened": 2, "prone": null }`). Servers validate against their allowed PF2e condition list (including `"shield raised"`) and reject invalid names with `400 INVALID_CONDITION`.

### `GET /combatants/{id}/statblock` Response (GM Only)
Returns pure structured JSON (no raw HTML or framework tuples) so PF2e Flow can run automatic IWR damage calculations and NPC piloting directly:
```json
{
  "schema": "pf2e-battle-connector/v1",
  "combatantId": "44",
  "kind": "creature",
  "name": "Skeleton Guard",
  "level": -1,
  "traits": ["ne", "medium", "mindless", "skeleton", "undead"],
  "ac": 16,
  "hpMax": 4,
  "hardness": null,
  "perception": 2,
  "speed": "25 feet",
  "saves": { "fortitude": 2, "reflex": 8, "will": 2 },
  "iwr": {
    "immunities": ["death-effects", "disease", "mental", "paralyzed", "poison", "unconscious"],
    "weaknesses": [],
    "resistances": [
      { "type": "cold", "value": 5, "exceptions": [] },
      { "type": "electricity", "value": 5, "exceptions": [] },
      { "type": "fire", "value": 5, "exceptions": [] },
      { "type": "piercing", "value": 5, "exceptions": [] },
      { "type": "slashing", "value": 5, "exceptions": [] }
    ]
  },
  "strikes": [
    {
      "name": "Scimitar",
      "attackBonus": 6,
      "damageFormula": "1d6+2",
      "damageType": "slashing",
      "traits": ["forceful", "sweep"],
      "effectNote": null
    }
  ],
  "spells": [],
  "abilities": [
    {
      "name": "Negative Healing",
      "actions": null,
      "traits": [],
      "description": "Damaged by vitality, healed by void."
    }
  ]
}
```
> Returns `404 NOT_FOUND` if the combatant is a PC or has no attached creature/hazard statblock.

---

## 4. Strict Command Allowlist (`POST /commands` or WS Message)

Every command uses one envelope:
```json
{
  "schema": "pf2e-battle-connector/v1",
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "origin": "obr",
  "command": {
    "type": "<ALLOWED_TYPE>",
    ...
  }
}
```

| `command.type` | Allowed Roles | Payload Fields | Behavior |
| --- | --- | --- | --- |
| `PING` | GM, Player | `{}` | Health/auth check; returns `{ ok: true, role, serverTime }`. |
| `SUBMIT_INITIATIVE` | GM (any round), Player (own PC, `round === 0` only) | `{ fightId, combatantId, value: number }` | Sets combatant initiative; server dynamically re-sorts turn order and bumps `version`. |
| `ROLL_INITIATIVE` | **GM only** | `{ fightId, combatantId?: string }` | Rolls initiative on the server for one combatant or all unrolled combatants and bumps `version`. |
| `APPLY_HP_DELTA` | GM (any), Player (own PC only) | `{ fightId, combatantId, delta: number, damageType?: string, iwrNote?: string }` | Applies relative HP change (negative = damage, positive = heal). Absorbs `tempHp` first, clamps `0..hpMax` (`hpMax === 0` clamps to `0`). Servers with `supportsCombatLog: false` safely ignore `damageType`/`iwrNote`. |
| `SET_TEMP_HP` | GM (any), Player (own PC only) | `{ fightId, combatantId, tempHp: number }` | Sets temporary HP directly (`tempHp >= 0`), unambiguous from `APPLY_HP_DELTA`. |
| `SET_CONDITION` | GM (any), Player (own PC only) | `{ fightId, combatantId, name: string, value?: number \| null, rounds?: number \| null }` | Adds/updates a condition (lowercase normalized; valued conditions pass integer or stringified integer internally). |
| `REMOVE_CONDITION` | GM (any), Player (own PC only) | `{ fightId, combatantId, name: string }` | Removes a condition. |
| `END_TURN` | GM, Player (only when currently own turn) | `{ fightId, expectedCurrentId: string, expectedRound: number }` | Advances to next turn if guards match (server ticks `frightened` if `serverTicksFrightened: true`). Returns `409 STALE_TURN` with fresh `state` if already advanced. |
| `BEGIN_COMBAT` | **GM only** | `{ fightId }` | Sets `shown = true`, transitions `round: 0 -> 1`, sets `current` to first combatant. |
| `ADVANCE_TURN` | **GM only** | `{ fightId, delta: 1 \| -1, expectedCurrentId?: string, expectedRound?: number }` | Steps forward/backward in turn order (`delta: 1` ticks `frightened` if server-managed). |
| `TOGGLE_VISIBILITY` | **GM only** | `{ fightId, combatantId, hidden?: boolean, revealName?: boolean, revealAc?: boolean, hpView?: "none" \| "bar" \| "words" \| "full" }` | Updates per-combatant player visibility and bumps `version`. |
| `END_BATTLE` | **GM only** | `{ fightId }` | Ends combat (`round = 0, current = null`) and sets `shown = false` so players return to `"free_roam"`. |
| `LOG_COMBAT_EVENT` | GM, Player *(optional)* | `{ fightId, event: { actorName, actionName, targetName?, degree?, damage?, damageType?, conditions?, iwrNote?, notes? } }` | Stores combat log entry if `supportsCombatLog: true`; otherwise returns `200 { ok: true, ignored: true }`. |

**Security requirement:** Any `command.type` not in this table MUST be rejected with HTTP `400` / WS `ERROR` (`code: "UNSUPPORTED_COMMAND"`).
Every `200` mutating command response (except `PING` and ignored `LOG_COMBAT_EVENT`) returns `{ ok: true, version, state }` with the fresh caller-filtered `ConnectorFightState`, and `409 STALE_TURN` returns `{ ok: false, code: "STALE_TURN", error, state }`.

---

## 5. How Both Apps Stay Synced in Real Time

1. **Combat created on Hub:** GM builds an encounter using Hub's ~8,300 Foundry PF2e creatures + PCs and turns **"Open in Owlbear"** on.
2. **Fought from Hub OR Owlbear (2-way live sync):**
   - **Action taken in Owlbear** (player enters IRL Initiative, lands a Strike with auto-IWR damage delta, applies `Prone`, ends turn; or GM resolves an AoE save or reveals a monster) -> PF2e Flow sends an allowlisted command to `POST /commands` (or WS), then broadcasts an empty `OBR.broadcast` `"CONNECTOR_NUDGE"` so every other Owlbear tab refetches `GET /fights/{id}?v=` in **<100ms**.
   - **Action taken directly in Hub's web UI** (GM or player edits HP/conditions/turns on `hub.nissatech.com`) -> Hub increments `Encounter.version` -> Owlbear picks it up automatically on the next 3-second `?v=` poll (`204 No Content` when idle) and updates tracker rows + local map overlays (`OBR.scene.local`).
3. **Token Linking (OBR-Local, 0 bytes room metadata):** PF2e Flow links OBR tokens purely by `{ kind: "combatant", id: combatant.id }` in local IndexedDB state and never writes hidden creature names or stats onto map tokens or OBR room metadata.
