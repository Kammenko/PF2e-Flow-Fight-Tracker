# PF2e Flow — GM Battle Console, Monster Library & Encounter Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the GM Monster Library (with shared Supabase `pf2e_monsters` Bestiary, Quick Statblock Builder, and Foundry/PF2e Monster Tool JSON importer), Pre-Planned Encounters with optional map spot capture & 1-click Start Fight, Live `Battle` Tab (GM + privacy-filtered Players) with NPC piloting in `Combat`, client-local `OBR.scene.local` map overlays, and a Full-Screen Connected GM Battle Console browser tab synced live via secret-scoped Supabase Realtime.

**Architecture:** Builds cleanly on top of Plan 1 (structured `ConditionEntry`, `PersistentDamageEntry`, flanking, HP math, and `PC_VITALS_PATCH`). Separates reusable `MonsterTemplate`s from per-battle `BattleCombatant` instances in IndexedDB `DB_VERSION = 5`, adapts active NPCs into `CombatActionPanel` via `monsterToCharacterSheet` + `monsterContext`, renders map overlays locally via `OBR.scene.local`, and bridges the OBR extension to `?view=battle&room=<roomId>#gm=<secret>` using scoped Supabase Realtime Broadcast channels (plus standalone between-session prep via Campaign Code).

**Tech Stack:** TypeScript 5.7, React 19, Vite 6, `@owlbear-rodeo/sdk` 3.1, `@supabase/supabase-js` 2.120, Supabase Postgres 17 + Realtime Broadcast, `lucide-react`, Node 25 built-in test runner (`node --test`).

**Spec:** [docs/superpowers/specs/2026-12-18-gm-battle-console-design.md](../../specs/2026-12-18-gm-battle-console-design.md) (Sections 5.1–8 — Phases 4–5)  
**Visual Reference:** Stitch Project `14657209784070006265` (`GM Battle Console` & `Encounter Planner & Monster Library` desktop mockups)

## Global Constraints

- **0 bytes in OBR room metadata:** Never call `OBR.room.setMetadata`. Persist in IndexedDB (`DB_VERSION = 5`, `localStorage` fallback) and sync via `OBR.broadcast` / Supabase Realtime Broadcast.
- **Zero player data leaks:** Strip hidden combatants, hidden initiative, and exact monster HP (when `playerMonsterHp !== "exact"`) on the GM side **before** broadcasting `BATTLE_SYNC`. Scope the GM Realtime channel topic itself by `sessionSecret` (`pf2e-battle:${roomId}:${sessionSecret}`).
- **Free-tier Realtime safety:** Broadcast chunked scoped events (`BATTLE_STATE`, `LIBRARY_STATE`, `TOKENS_STATE`, `SAVES_STATE`, `ACTIVE_EVENTS`) rather than monolithic all-sessions snapshots.
- **Zero shared undo-stack pollution:** All active turn rings, HP bars, and condition badges render in `OBR.scene.local` (`pf2e-battle-overlay` metadata tag); only actual spawned monster tokens use `OBR.scene.items.addItems`.
- **Verification commands:** `node --test tests/*.test.ts`, `npm.cmd run typecheck`, `npm.cmd run build` (`BypassSandbox: true`), and Supabase `get_advisors` (`security`).

## Review Focus

- **Player privacy filter verification:** `buildPlayerBattleSnapshot` must never include hidden combatants, must omit `currentHp`/`maxHp` under `"status_bar"` and `"hidden"` modes, and must return `{ visible: false }` when `showInitiativeToPlayers` is false.
- **Foundry / PF2e Monster Tool JSON resilience:** Importing malformed JSON or monsters missing spells/abilities/saves must produce safe defaults or a clear user error, never `NaN` HP/AC/attack bonuses.
- **Token spawning without image URL:** Spawning an unplaced monster with no `imageUrl` must generate a clean SVG data-URI monogram token sized to `CreatureSize` (`1x1` Small/Medium, `2x2` Large, `3x3` Huge) and link its newly created OBR item ID back to the `BattleCombatant`.
- **Realtime reconnect & secret isolation:** Refreshing OBR must reuse the persisted per-room `sessionSecret` so an already-open Browser Tab auto-reconnects on `CONSOLE_HELLO`, while rotating the key immediately disconnects old tabs.
- **Standalone vs Live Battle Console conflict safety:** Opening `?view=battle` with no `#gm=` / OBR bridge runs cleanly in standalone prep mode (saving/pulling via Supabase Campaign Code) without throwing OBR SDK errors.

---

## Phase 4 — GM Monster Library, Encounter Planner & Live `Battle` Tab

### Task 1: Supabase `public.pf2e_monsters` Bestiary Table, Starter Seed & Sync

**Files:**
- Supabase Migration: `create_pf2e_monsters_table` (on project `weqegfdhuyqfaxsotqfy`)
- Modify: `src/core/types.ts`
- Modify: `src/core/aonCatalogSync.ts`
- Create: `src/features/battle/monsterCatalog.ts`
- Test: `tests/battle-monster-parser.test.ts`

**Interfaces:**
- Consumes: `ConditionEntry`, `PersistentDamageEntry` from `src/core/types.ts`
- Produces:
  - Types in `src/core/types.ts`: `CreatureSize`, `MonsterAttackEntry`, `MonsterSpellEntry`, `MonsterAbilityEntry`, `TokenSnapshot`, `MonsterTemplate`, `PlannedMonsterSlot`, `PlannedEncounter`, `PlayerHpVisibility`, `BattleVisibilitySettings`, `BattleCombatant`, `ActiveBattleState`, `PlayerBattleSnapshot`
  - `BUILTIN_MONSTER_TEMPLATES: MonsterTemplate[]` (12 starter PF2e creatures Lv -1 to 6: Goblin Warrior, Goblin Pyro, Goblin Commando, Skeleton Guard, Zombie Shambler, Giant Rat, Kobold Scout, Bandit, Orc Brute, Dire Wolf, Ogre Warrior, Owlbear)
  - `parseImportedMonsterJson(rawText: string): MonsterTemplate` (supports PF2e Monster Tool JSON + Foundry VTT PF2e NPC JSON)
  - `syncMonstersFromSupabase()` integrated into `syncAonCatalogFromSupabase()` in `src/core/aonCatalogSync.ts`

- [ ] **Step 1: Apply Supabase migration `create_pf2e_monsters_table` (`RLS` enabled, `SELECT` granted to `anon, authenticated`, DML granted to `service_role`) and seed 12 starter PF2e creatures with official AoN URLs; verify with `get_advisors` (`security`)**
- [ ] **Step 2: Write failing tests in `tests/battle-monster-parser.test.ts`**
  Assert Foundry VTT PF2e NPC JSON and PF2e Monster Tool JSON both parse into valid `MonsterTemplate` objects (level, size, AC, HP, Fort/Ref/Will, perception, agile strike trait detection, spells, abilities) and invalid JSON throws a descriptive error.
- [ ] **Step 3: Run test to verify it fails**
  Run: `node --test tests/battle-monster-parser.test.ts`
  Expected: FAIL.
- [ ] **Step 4: Add battle domain types to `src/core/types.ts`, implement `monsterCatalog.ts`, and wire `pf2e_monsters` fetch in `src/core/aonCatalogSync.ts`**
- [ ] **Step 5: Run tests & typecheck**
  Run: `node --test tests/battle-monster-parser.test.ts` and `npm.cmd run typecheck`
  Expected: PASS.
- [ ] **Step 6: Commit**
  `git commit -m "feat(battle): add Supabase pf2e_monsters bestiary, battle domain types, and JSON importer"`

---

### Task 2: IndexedDB `DB_VERSION = 5`, Battle Engine Logic & Privacy-Filtered Broadcasts

**Files:**
- Modify: `src/core/constants.ts` (`DB_VERSION = 5`, `BROADCAST_CHANNELS.BATTLE_SYNC`, `BROADCAST_CHANNELS.BATTLE_SYNC_REQUEST`)
- Modify: `src/core/storage.ts` (`monster_templates`, `planned_encounters`, `active_battle` stores + backward-compatible `CampaignBackupDocument`)
- Modify: `src/features/obr/broadcast.ts` (`broadcastBattleSync`, `subscribeBattleSync`, `broadcastBattleSyncRequest`, `subscribeBattleSyncRequest`)
- Create: `src/features/battle/battleEngine.ts`
- Test: `tests/battle-engine.test.ts`

**Interfaces:**
- Consumes: Battle domain types from `src/core/types.ts`, `tickConditionsOnEndTurn`, `clearStartOfTurnConditions` from `conditions.ts`
- Produces in `src/features/battle/battleEngine.ts`:
  - `createBattleFromEncounter(params: { encounter: PlannedEncounter; templates: MonsterTemplate[]; pcs: CharacterSheet[]; fightSessionId: string }): ActiveBattleState`
  - `sortCombatantsByInitiative(combatants: BattleCombatant[]): BattleCombatant[]`
  - `rollNpcInitiatives(battle: ActiveBattleState, rng?: () => number): ActiveBattleState`
  - `advanceBattleTurn(battle: ActiveBattleState, delta: 1 | -1): { battle: ActiveBattleState; endedCombatant?: BattleCombatant; startedCombatant?: BattleCombatant; persistentDamageDue: PersistentDamageEntry[] }`
  - `monsterToCharacterSheet(template: MonsterTemplate, combatant: BattleCombatant): CharacterSheet`
  - `buildPlayerBattleSnapshot(battle: ActiveBattleState): PlayerBattleSnapshot`
  - `computeEncounterThreat(slots: PlannedMonsterSlot[], templates: MonsterTemplate[], partyLevel: number): { xp: number; label: "Trivial" | "Low" | "Moderate" | "Severe" | "Extreme" }`

- [ ] **Step 1: Write failing tests in `tests/battle-engine.test.ts`**
  Assert:
  - `createBattleFromEncounter` builds distinct `BattleCombatant` instances for 3× Goblin Warrior + party PCs.
  - `sortCombatantsByInitiative` orders descending, breaking ties by `initiativeBonus` then PC before NPC.
  - `advanceBattleTurn(battle, 1)` ticks `Frightened` & `roundsRemaining` on the ending combatant, clears `Shield Raised` on the starting combatant, increments `round` on wrap, and reports due `persistentDamage`.
  - `buildPlayerBattleSnapshot` returns `{ visible: false }` when `showInitiativeToPlayers` is false, strips `isHiddenFromPlayers === true` rows, omits exact HP under `"status_bar"` / `"hidden"`, and includes exact HP under `"exact"`.
  - `monsterToCharacterSheet` maps agile strikes, spells, AC, HP, and `linkedTokenId` accurately.
  - `computeEncounterThreat` calculates PF2e XP budget (`Moderate`, `Severe`, etc.).
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/battle-engine.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Upgrade `constants.ts`, `storage.ts` (`DB_VERSION = 5`), `broadcast.ts`, and implement `battleEngine.ts`**
- [ ] **Step 4: Run tests & typecheck**
  Run: `node --test tests/battle-engine.test.ts` and `npm.cmd run typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(battle): add IndexedDB v5 stores, battle turn engine, and privacy-filtered player sync"`

---

### Task 3: OBR Token Capture (Hidden + Visible), Pin Spot Mode & Auto-Spawn/Reveal

**Files:**
- Modify: `src/features/obr/tokens.ts` (add `getAllCharacterTokensForGm()` returning visible + hidden tokens with `visible` & `tokenSnapshot` metadata)
- Modify: `src/features/obr/useObrContext.ts` (expose `gmSceneTokens` for GM including hidden tokens)
- Create: `src/features/battle/tokenSpawner.ts`

**Interfaces:**
- Consumes: `OBR`, `buildImage`, `CreatureSize`, `TokenSnapshot`, `BattleCombatant`, `PlannedMonsterSlot`
- Produces in `src/features/battle/tokenSpawner.ts`:
  - `buildMonogramTokenDataUri(name: string, size: CreatureSize): string`
  - `spawnOrRevealEncounterTokens(battle: ActiveBattleState, opts: { spawnPlannedUnplaced: boolean; snapLinkedToPlanned?: boolean }): Promise<ActiveBattleState>`
  - `spawnSingleCombatantToken(combatant: BattleCombatant, template?: MonsterTemplate): Promise<string | null>`
  - `setTokenVisibility(tokenId: string, visible: boolean): Promise<void>`
  - `startPinSpotMode(onPicked: (pos: { x: number; y: number }, gridCell: { x: number; y: number }) => void): Promise<() => void>`

- [ ] **Step 1: Extend `tokens.ts` and `useObrContext.ts` so GM sees hidden `CHARACTER` tokens + `TokenSnapshot`**
- [ ] **Step 2: Implement `tokenSpawner.ts` (SVG monogram generator, `buildImage` spawner, reveal/hide sync, and temporary map Pin Spot picker)**
- [ ] **Step 3: Verify `npm.cmd run typecheck`**
  Expected: 0 TS errors.
- [ ] **Step 4: Commit**
  `git commit -m "feat(battle): add hidden token capture, map pin-spot mode, and 1-click token spawner"`

---

### Task 4: Monster Library UI, Encounter Planner UI, Live `Battle` Tab & NPC Piloting in `Combat`

**Files:**
- Create: `src/features/battle/MonsterLibraryPanel.tsx` (Searchable Bestiary + Quick Statblock Builder + JSON Importer)
- Create: `src/features/battle/EncounterPlannerPanel.tsx` (Saved Encounters, PF2e Threat badge, Monster Slots with Link/Pin/Unplaced + `Start Fight`)
- Create: `src/features/battle/BattleTrackerPanel.tsx` (GM Grimoire-style Initiative/HP/Conditions/Visibility tracker + Player privacy-scoped Initiative view)
- Modify: `src/features/combat/CombatActionPanel.tsx` (accept optional `monsterContext` for Defenses + clickable Special Abilities + `Apply to Target` 1-click outcome button)
- Modify: `src/features/gm/GmSaveQueue.tsx` (add 1-click **"Apply to Battle"** button on resolved AoE save outcomes)
- Modify: `src/App.tsx` (add `Battle` tab for GM & Players, wire battle state, NPC piloting, `BATTLE_SYNC`, and 1-click Apply handlers)
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `battleEngine.ts`, `monsterCatalog.ts`, `tokenSpawner.ts`, `HpMathBar.tsx`, `ConditionChips.tsx`
- Produces: Complete compact **`Battle`** tab inside the OBR popover (sub-modes for GM: `Live Battle` | `Planner` | `Library`; read-only visibility-controlled Initiative view for Players) + seamless GM NPC piloting in `Combat`.

- [ ] **Step 1: Build `MonsterLibraryPanel.tsx` and `EncounterPlannerPanel.tsx`**
- [ ] **Step 2: Build `BattleTrackerPanel.tsx` (GM live roster + inline HP/conditions/visibility/spawn + Player view)**
- [ ] **Step 3: Add `monsterContext` (Defenses & clickable Special Abilities) and 1-click `"Apply"` button to `CombatActionPanel.tsx` and `GmSaveQueue.tsx`**
- [ ] **Step 4: Wire the `Battle` tab, NPC piloting switcher, and `BATTLE_SYNC` into `src/App.tsx` and style in `src/styles.css`**
- [ ] **Step 5: Verify `node --test tests/*.test.ts`, `npm.cmd run typecheck`, and `npm.cmd run build`**
  Expected: All tests pass, 0 TS errors, clean dist bundle.
- [ ] **Step 6: Commit**
  `git commit -m "feat(battle): add Monster Library, Encounter Planner, live Battle tab, and GM NPC piloting"`

---

## Phase 5 — On-Map Local Overlays & Full-Screen Connected Browser Tab

### Task 5: Client-Local On-Map Overlays (`OBR.scene.local`)

**Files:**
- Create: `src/features/battle/battleOverlays.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `OBR`, `buildShape`, `buildText`, `ActiveBattleState`, `PlayerBattleSnapshot`, `TokenRef`
- Produces:
  - `syncBattleOverlays(params: { role: "GM" | "PLAYER"; gmBattle?: ActiveBattleState | null; playerSnapshot?: PlayerBattleSnapshot | null; tokens: TokenRef[] }): Promise<void>`
  - `clearBattleOverlays(): Promise<void>`
  - Single-flight serialized render queue tagged with `pf2e-battle-overlay` metadata (zero ghosts, zero shared undo stack pollution) drawing:
    - Amber active-turn ring around current combatant's token
    - Compact HP bar underneath token (exact for GM; bar/status or hidden for Players per `playerMonsterHp`)
    - Compact condition text pill (`Prone · Frightened 1`)

- [ ] **Step 1: Implement `src/features/battle/battleOverlays.ts` with single-flight queue and signature deduplication**
- [ ] **Step 2: Wire `syncBattleOverlays` into `src/App.tsx` on battle state, visibility, or scene token changes (with cleanup on unmount/battle end)**
- [ ] **Step 3: Verify `npm.cmd run typecheck` and `npm.cmd run build`**
  Expected: 0 errors.
- [ ] **Step 4: Commit**
  `git commit -m "feat(battle): add client-local OBR map overlays for active turn ring, HP bars, and conditions"`

---

### Task 6: Secret-Scoped Supabase Realtime Bridge & Full-Screen GM Battle Console (`?view=battle`)

**Files:**
- Create: `src/core/battleRealtimeBridge.ts`
- Create: `src/features/battle/BattleConsolePage.tsx` (3-column full-viewport desktop console matching Stitch mockups: Live Battle | Encounter Planner | Monster Library)
- Modify: `src/main.tsx` (route `?view=battle` to `BattleConsolePage`, default route to `App`)
- Modify: `src/App.tsx` (mount OBR Bridge host listener when GM, add **"Open Battle Console ↗"** launcher + **"Rotate Key"** option in `Battle` header, support remote `ARM_AOE_ON_MAP` command)
- Modify: `src/styles.css` (full-viewport responsive 3-column desktop / 2-column tablet Battle Console styles matching Stitch Design System `assets/e63b3f8833eb473787658bb8b0eedecc`)
- Modify: `README.md`
- Test: `tests/battle-realtime-bridge.test.ts`

**Interfaces:**
- Consumes: `supabase` client from `src/core/cloudSync.ts`, `ActiveBattleState`, `PlannedEncounter`, `MonsterTemplate`, `CombatActionPanel`, `GmSaveQueue`, `EncounterPlannerPanel`, `MonsterLibraryPanel`
- Produces:
  - `getOrCreateRoomGmSecret(roomId: string): string` / `rotateRoomGmSecret(roomId: string): string`
  - `buildBattleConsoleUrl(roomId: string, secret: string): string`
  - `parseBattleConsoleLocation(location: Location): { isBattleConsole: boolean; roomId?: string; secret?: string }`
  - `createObrBattleBridgeHost(params)` & `createBattleConsoleClient(params)` over channel `pf2e-battle:${roomId}:${secret}` with chunked events (`BATTLE_STATE`, `LIBRARY_STATE`, `TOKENS_STATE`, `SAVES_STATE`, `ACTIVE_EVENTS`) + typed `CONSOLE_COMMAND` dispatch
  - Standalone between-session prep mode in `BattleConsolePage.tsx` when no OBR bridge is connected (loads/saves `monsterTemplates` & `plannedEncounters` via Campaign Code Cloud Sync)

- [ ] **Step 1: Write failing tests in `tests/battle-realtime-bridge.test.ts`**
  Assert:
  - `buildBattleConsoleUrl` places `gm=<secret>` strictly in the URL `#hash` fragment (never query params).
  - `parseBattleConsoleLocation` extracts `roomId` and `secret`, and identifies standalone mode cleanly when `roomId`/`secret` are absent.
  - Channel topic includes `secret` (`pf2e-battle:${roomId}:${secret}`).
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/battle-realtime-bridge.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/core/battleRealtimeBridge.ts`**
- [ ] **Step 4: Build `src/features/battle/BattleConsolePage.tsx` (3-column Live Battle Console + Encounter Planner + Monster Library matching Stitch mockups) and wire `?view=battle` routing in `src/main.tsx`**
- [ ] **Step 5: Wire OBR Bridge host + **"Open Battle Console ↗"** launcher + remote `ARM_AOE_ON_MAP` handler in `src/App.tsx` and update `README.md`**
- [ ] **Step 6: Run full verification (`node --test tests/*.test.ts`, `npm.cmd run typecheck`, `npm.cmd run build`)**
  Expected: All unit tests pass, 0 TS errors, clean Vite production build.
- [ ] **Step 7: Commit & push**
  `git commit -m "feat(battle): add full-screen GM Battle Console browser tab with secret-scoped Supabase Realtime sync"`
