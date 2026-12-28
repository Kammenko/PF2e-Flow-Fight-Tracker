# PF2e Battle Connector Contract (`pf2e-battle-connector/v1`)

A **decoupled, event/command-based, 2-way sync contract** between **PF2e Flow Fight Tracker** (Owlbear Rodeo 2.0 extension) and external battle/encounter trackers—aligned with **Party Hub** (`Django 5.2 + SQLite + HTMX`, PR #1 / `docs/owlbear-integration.md`) while keeping standalone/non-Hub mode completely independent.

- **Zero tight coupling:** Neither app hosts the other or knows the other's internals.
- **Strict command allowlist (10 live + `REPORT_ACTION` ready for Hub Step 6–7):** Only explicitly listed commands are accepted; any unknown `type` MUST be rejected (`400 UNSUPPORTED_COMMAND`).
- **Per-user server authority (NO GM-only relay):** Both GM and players authenticate with their own personal **Bearer token** (`Authorization: Bearer <token>`). Nobody re-broadcasts Hub fight snapshots over `OBR.broadcast`—clients only emit an empty `CONNECTOR_NUDGE` signal so peers refetch directly from Hub.
- **Sent means shown:** Both GM and players receive the player-filtered view (`encounters/player.py`) with two GM-only exceptions: exact HP for all PCs, and `hiddenTurn: boolean` when a hidden creature is acting.
- **Two pluggable transports, one JSON contract:**
  - **`http` transport** (works immediately with WSGI servers like Party Hub) + empty `OBR.broadcast` `CONNECTOR_NUDGE` for fast peer refetch.
  - **`ws` transport** (`wss://...`) sending/receiving the exact same JSON command & state envelopes for WebSocket-native servers.

---

## 1. Authentication, Provisioning & Security Rules

1. **Bearer Token Only (No Session Cookies):** All connector calls send `Authorization: Bearer <token>`. Connector endpoints MUST ignore browser session cookies (`@login_not_required`, `@csrf_exempt` in Django) and return JSON `401 UNAUTHORIZED` (never a `302` login redirect) when the token is missing, invalid, revoked, or expired.
2. **Per-User Token Lifecycle:**
   - Every user (GM and each player) gets their own device token (`role: "gm" | "player"`), stored hashed at rest (SHA-256), revocable on the Profile page, and expiring after 90 days of inactivity.
   - Owlbear's client-side `GM` role is never trusted by the server; authorization uses only the Bearer token's owner.
3. **Strict Command Allowlist:** Unknown `command.type` values MUST return `400` (`{ "ok": false, "code": "UNSUPPORTED_COMMAND" }`).
4. **Role & Ownership Enforcement:**
   - GM-only commands sent by a `player` token return `403 FORBIDDEN`.
   - Player-only commands (`SET_TEMP_HP`, `SUBMIT_INITIATIVE`, `END_TURN`) or mutations on PCs sent by a `gm` token return `403 FORBIDDEN`.
   - Mutations on hidden combatants return uniform `404 NOT_FOUND` (same as nonexistent combatants).
   - Unshown fights (`shown = false`) return uniform `404 NOT_FOUND` for **both** GM and players. **Show to players** is the only switch in Hub (`open_in_owlbear` was removed).
5. **CORS (HTTP Transport):**
   - Handle `OPTIONS` preflight **without** requiring auth.
   - Match `Origin` against an explicit server allowlist.
   - Never set `Access-Control-Allow-Credentials: true` (auth is Bearer-only).
6. **Transactional Idempotency:** Every mutating command includes a unique `requestId` (UUID) persisted atomically with the mutation and `version` bump so retries never double-apply HP or turn changes.

---

## 2. Transport Binding

### A. HTTP Transport (`https://<host><basePath>`) — Party Hub (WSGI)

| Method & Path | Purpose |
| --- | --- |
| `GET /me` | Returns authenticated identity & connector capabilities (`schema`, `serverName`, `role`, `displayName`, `ownedCharacterIds`, `capabilities`). |
| `GET /fights` | Lists shown fights visible to this token (all shown fights for GM; shown fights containing their PC for players). |
| `GET /fights/{id}?v={version}` | Returns caller-filtered `ConnectorFightState` JSON, **`204 No Content`** if `version` is unchanged, or uniform **`404 NOT_FOUND`** if unshown/inaccessible. Polled every ~3s and refetched immediately on empty `CONNECTOR_NUDGE`. |
| `GET /combatants/{id}/statblock` | Optional legacy endpoint for non-Hub trackers. **Skipped** whenever `capabilities.supportsStatblocks === false` (Party Hub does not expose statblocks). |
| `POST /commands` | Executes one allowlisted `ConnectorCommandEnvelope`. Most mutations return `{ ok: true, version, state }` on `200`; **`END_BATTLE` returns `200 { ok: true, version }` with no `state`**; `409 STALE_TURN` returns `{ ok: false, code: "STALE_TURN", error, state }`. |

### B. WebSocket Transport (`wss://<host><wsPath>`) — Future / WS-Native Trackers

- Authenticates on connect via first message `{ "type": "AUTH", "token": "<bearer>" }`.
- Uses the exact same allowlisted `ConnectorCommandEnvelope` and `ConnectorFightState` JSON shapes.

---

## 3. Canonical Data Shapes

### `GET /me` Response
```json
{
  "schema": "pf2e-battle-connector/v1",
  "serverName": "Party Hub",
  "role": "player",
  "displayName": "Valeros",
  "ownedCharacterIds": ["7"],
  "capabilities": {
    "serverTicksFrightened": true,
    "supportsTempHp": true,
    "supportsHazards": true,
    "supportsConditionDurations": false,
    "supportsCombatLog": false,
    "supportsStatblocks": false
  }
}
```
> **Important:**
> - When `capabilities.serverTicksFrightened === true`, PF2e Flow disables client-side `frightened` auto-decrement on End Turn for **both GM and connected players** so `frightened` is never decremented twice.
> - When `capabilities.supportsStatblocks === false`, PF2e Flow never requests `/combatants/{id}/statblock`.

### `ConnectorFightState` (`GET /fights/{id}`)

No encounter `name`, no `shown` flag, no hidden combatants, and no `hidden` / `revealName` / `revealAc` flags on combatants ("sent means shown").

**GM view** (same as player view + exact HP for all PCs + `hiddenTurn: boolean`):
```json
{
  "schema": "pf2e-battle-connector/v1",
  "fightId": "12",
  "phase": "combat",
  "round": 2,
  "version": 18,
  "currentCombatantId": null,
  "hiddenTurn": true,
  "combatants": [
    {
      "id": "41",
      "kind": "pc",
      "name": "Valeros",
      "characterId": "7",
      "isOwnedByMe": false,
      "initiative": 21,
      "hp": 54,
      "hpMax": 68,
      "tempHp": 5,
      "hpPercent": 79,
      "hpWords": "Hurt",
      "hpView": "full",
      "ac": 22,
      "conditions": { "shield raised": null, "frightened": 1 },
      "isDefeated": false,
      "tokenImageUrl": null
    },
    {
      "id": "44",
      "kind": "creature",
      "name": "Creature 1",
      "hpSteps": 2,
      "hpView": "steps",
      "conditions": { "prone": null },
      "isDefeated": false
    }
  ]
}
```

**Player view** (receives `canEndTurn: boolean`, never `hiddenTurn`):
```json
{
  "schema": "pf2e-battle-connector/v1",
  "fightId": "12",
  "phase": "combat",
  "round": 2,
  "version": 18,
  "currentCombatantId": "41",
  "canEndTurn": false,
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
      "isDefeated": false
    },
    {
      "id": "44",
      "kind": "creature",
      "name": "Creature 1",
      "hpSteps": 2,
      "hpView": "steps",
      "conditions": { "prone": null },
      "isDefeated": false
    }
  ]
}
```

### HP Views (`hpView`)

| `hpView` | Server sends | Extension renders |
| --- | --- | --- |
| `"none"` | No HP fields at all | Nothing |
| `"bar"` | `hpPercent` | Continuous bar without numbers |
| `"steps"` | `hpSteps: 0 \| 1 \| 2 \| 3 \| 4` (omits `hp`, `hpMax`, `tempHp`, `hpPercent`, `hpWords`) | 4-segment stepped bar (`0/4` empty through `4/4` full), no numbers or percentages |
| `"words"` | `hpWords` (`"Unhurt" \| "Hurt" \| "Bloodied" \| "Near death" \| "Down"`) | The word |
| `"full"` | `hp`, `hpMax`, `tempHp?`, `hpPercent`, `hpWords` | `HP 42/58` (+ temp HP if > 0) |

PF2e Flow renders only what was received—never inventing fallback defaults for omitted AC, HP, or initiative.

### Hidden Creature Turn Cover

- **Players** receive `canEndTurn: boolean` (and never `hiddenTurn`). While a hidden creature acts, Hub keeps `currentCombatantId` on the previous shown combatant (or `null` / `round: 0` / `phase: "initiative"` if a hidden creature acts first in Round 1) and sets `canEndTurn: false`. Players' End Turn button is gated on `canEndTurn === true`.
- **GM** receives `hiddenTurn: true` and `currentCombatantId: null` (with real `round` and `phase: "combat"`) when a hidden creature acts. The extension displays **"Hidden creature's turn"** with no shown row highlighted, and sends `{ type: "ADVANCE_TURN", fightId, delta, expectedCurrentId: null, expectedVersion: state.version }`.

### Phase Lifecycle Truth Table (`shown` × `round`)

| Server State | GM Sees | Player Sees |
| --- | --- | --- |
| `shown = false` | `404 NOT_FOUND` (no active fight / free roam) | `404 NOT_FOUND` (no active fight / free roam) |
| `shown = true, round === 0` | `phase: "initiative"` | `phase: "initiative"` |
| `shown = true, round >= 1` | `phase: "combat"` | `phase: "combat"` |

- **`END_BATTLE`** ends combat (`round = 0, current = null, shown = false`) and returns `200 { ok: true, version }` with **no `state`**. Clients immediately clear `fightState` to `null` and refresh `/fights`.

### Conditions Dict
Lowercase keys mapping to integer value or `null` (`{ "frightened": 2, "prone": null }`). Invalid names are rejected with `400 INVALID_CONDITION`.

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
| `BEGIN_COMBAT` | **GM only** | `{ fightId }` | Starts a shown fight (`round: 0 -> 1`). Refused with `409 ALREADY_STARTED` if `round > 0`. |
| `ADVANCE_TURN` | **GM only** | `{ fightId, delta: 1 \| -1, expectedCurrentId?: string \| null, expectedRound?: number, expectedVersion?: number }` | Steps forward/backward. On hidden turns, sends `expectedCurrentId: null` + `expectedVersion`. On shown turns, sends `expectedCurrentId`, `expectedRound`, and `expectedVersion`. |
| `END_BATTLE` | **GM only** | `{ fightId }` | Ends combat and unshows the fight. Returns `200 { ok: true, version }` with **no `state`**. |
| `APPLY_HP_DELTA` | GM (shown creatures/hazards only), Player (own PC only) | `{ fightId, combatantId, delta: number, damageType?: string, iwrNote?: string }` | Applies relative HP change (absorbs `tempHp` first). GM gets `403` on PCs and `404` on hidden creatures. |
| `SET_CONDITION` | GM (shown creatures/hazards only), Player (own PC only) | `{ fightId, combatantId, name: string, value?: number \| null, rounds?: number \| null }` | Adds/updates a condition (lowercase key). |
| `REMOVE_CONDITION` | GM (shown creatures/hazards only), Player (own PC only) | `{ fightId, combatantId, name: string }` | Removes a condition. |
| `SUBMIT_INITIATIVE` | **Player only** (own PC, `round === 0`) | `{ fightId, combatantId, value: number }` | Sets own PC's initiative before combat begins. |
| `SET_TEMP_HP` | **Player only** (own PC only) | `{ fightId, combatantId, tempHp: number }` | Sets temporary HP directly (`tempHp >= 0`). |
| `END_TURN` | **Player only** (own PC, `canEndTurn === true`) | `{ fightId, expectedCurrentId: string, expectedRound: number }` | Ends own PC's turn if concurrency guards match; otherwise `409 STALE_TURN` with fresh `state`. |
| `REPORT_ACTION` *(Hub Step 6–7)* | **Player** (own PC) / **GM** | `{ fightId, actorId, name, damage: [{ amount, type }], targets: string[], save?: { type: "reflex" \| "fortitude" \| "will", dc: number, basic: boolean }, attack?: { die: number, total: number } }` | Reports a Strike or Area action to Hub so the GM reconciles saves/IWR/damage on Hub and Hub bumps `version` for everyone. Client handles `400 UNSUPPORTED_COMMAND` gracefully until enabled on Hub. |

`ROLL_INITIATIVE`, `TOGGLE_VISIBILITY`, and `LOG_COMBAT_EVENT` are **removed** on Hub and excluded from the allowlist.

---

## 5. How Both Apps Stay Synced in Real Time

1. **Per-user direct connections:** Both GM and players connect to Party Hub with their own Bearer tokens and poll `GET /fights/{id}?v={version}` every ~3s (`204 No Content` when idle).
2. **Empty `CONNECTOR_NUDGE` only:** After any mutating `POST /commands` succeeds, the client broadcasts an empty `{}` `CONNECTOR_NUDGE` message over `OBR.broadcast` (`destination: "REMOTE"`) with zero fight data so peer tabs refetch directly from Hub. `broadcastBattleSync` is **never** called for `connector:*` fights.
3. **Version monotonicity guard:** Clients ignore incoming fight state snapshots with a lower `version` than the currently loaded `fightState.version` for the same `fightId`.
4. **Token Linking (local):** Linked OBR tokens store only local references and never copy hidden names or stats onto map metadata. When a previously shown creature disappears from Hub's `combatants[]` list, the GM's extension hides its linked OBR token automatically.
