# PF2e Flow — Milestones 2–4 & GM Battle Console Design

**Date:** 2026-12-18  
**Project:** `obr-pf2e-flow` (Owlbear Rodeo 2.0 Extension + Companion Browser Tab)  
**Status:** Approved (2026-12-18)

---

## 1. Intent & Why

Today, `obr-pf2e-flow` gives players a full PF2e combat loop (3-action pips, live Agile/Flurry MAP, Pathbuilder sheets, Shield Block, AoE 5-10-5 targeting, reactions, and Flow storyboard logging), while the GM only has party management, a save queue, and storyboard export. In the `Combat` tab, the GM has no actor switcher and no monster sheets—defaulting to the first player's PC—so the GM cannot actually play NPC turns in the turn-based system.

Meanwhile, running encounters in Owlbear Rodeo with tools like **GM's Grimoire** forces the GM to set up HP, AC, initiative, and status chips live on tokens right as a fight begins.

This design solves both problems together:
1. Let the GM **prep reusable monster statblocks and named fights in advance**—optionally recording where monsters belong on the map, or skipping map placement entirely.
2. Let the GM **start a planned fight in 1 click** with every monster's HP, AC, saves, strikes, spells, and conditions pre-loaded—even if tokens aren't placed on the map yet.
3. Let the GM **run turn-based combat and pilot NPCs** using the exact same PF2e combat engine (3-action pips, MAP, spells, AoE, conditions, Flow beats), with **GM-controlled player visibility** and **on-map local overlays**.
4. Give the GM a **full-screen companion browser tab** connected live to the Owlbear Rodeo session (ideal for a second monitor, split screen, or tablet), alongside a compact `Battle` tab inside the OBR popover for Players and single-screen GMs.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Reusable Monster Library:** Create/edit PF2e monster statblocks via a fast in-app form, paste PF2e Monster Tool / Foundry VTT JSON, or pull from a shared Supabase `public.pf2e_monsters` bestiary (editable in Supabase without redeploying, matching `pf2e_spells` and `pf2e_combat_actions`).
- **Pre-Planned Encounters:** Build named encounters (`3× Goblin Warrior`, `1× Goblin Pyro`, etc.) in advance, optionally capturing existing map tokens (including hidden tokens), saving planned `(x, y)` coordinates + token image, or leaving tokens unplaced.
- **1-Click "Start Fight":** Launch a planned encounter immediately into live turn-based play:
  - Reveals hidden pre-linked tokens (when desired).
  - Optionally spawns unplaced monsters that have saved map spots (or spawns on demand during the fight).
  - Works seamlessly **even if zero monster tokens are on the map yet**—every monster is still fully playable in the tracker.
  - Automatically creates/links a named `FightSession` so every NPC and PC action feeds into the Flow storyboard.
- **GM Piloting of NPCs:** Advancing turns or clicking **Act / Play Turn** on any monster loads it into the existing `CombatActionPanel` (3-action pips, MAP, Strikes, Spells, AoE templates, Tactical Actions, Reactions, Conditions, and Flow logging) with zero duplicate combat logic.
- **GM-Controlled Visibility & On-Map Overlays:**
  - GM can live-toggle: **Show Initiative to Players** (on/off), **Monster HP visibility** (`Hidden` / `Health Bar & Bloodied` / `Exact`), **On-Map Overlays** (on/off), and **per-monster Hidden/Revealed** (for ambushers/stealth).
  - On-map token overlays (active-turn highlight ring, HP bar/status, condition chips) render in `OBR.scene.local` on each client from privacy-filtered broadcast payloads.
- **Dedicated `Battle` Tab + Full-Screen Connected Browser Tab:**
  - Compact `Battle` tab inside the 420×640 OBR popover for GM and Players (respecting GM hide toggles).
  - 1-click **"Open Battle Console ↗"** button launches a full-width browser tab synced live two-way with the OBR extension via **Supabase Realtime Broadcast**.

### Non-Goals
- **Automated digital dice rolling for players:** The extension stays physical-dice-first IRL (`Crit Success / Success / Fail / Crit Fail`). (Monsters may offer an optional 1-click quick initiative roll for GM speed, alongside manual IRL initiative entry.)
- **Full Foundry VTT / Pathbuilder character sheet parity for monsters:** Monsters need practical PF2e combat statblocks (Level, AC, HP, Saves, Perception/Init, Speed, Strikes with traits, Spells/DC/Attack, Special Abilities/Notes, Size, Token Image)—not full ancestry/skill feat trees.
- **Uploading/hosting custom binary token images in Supabase Storage:** Token images use either existing OBR token image URLs captured from the map, user-pasted HTTPS image URLs, or a crisp generated SVG token badge when spawning without an image URL.

### Anti-Goals (What Would Make This a Failure)
- **Writing anything to `OBR.room.setMetadata`:** Must strictly remain **0 bytes** in OBR room metadata.
- **Leaking hidden GM data to players:** Hidden monsters, exact monster HP (when set to Hidden or Bar-only), and initiative (when hidden) must be stripped **before** broadcasting to players—never merely hidden with CSS on the player client.
- **Polluting OBR's shared undo stack with overlays:** All turn rings, HP bars, and condition chips must live in `OBR.scene.local` with dedicated metadata tags, never as shared scene items (only actual spawned monster tokens use `OBR.scene.items.addItems`).
- **Blocking map interaction:** Running a fight must never require a modal that prevents dragging tokens or aiming AoE templates on the OBR map.

---

## 3. Constraints

- **Hosting:** Static SPA hosted on GitHub Pages (`/PF2e-Flow-Fight-Tracker/`), built with Vite + React 19 + TypeScript (`tsc -b && vite build`).
- **Persistence:** Local-first IndexedDB (`pf2e-flow-fight-tracker`, bumped from `DB_VERSION = 4` to `DB_VERSION = 5`) with `localStorage` fallback. All new campaign entities (`monsterTemplates`, `plannedEncounters`, `activeBattle`) must be included in 1-click Campaign Backup/Restore and Supabase Cloud Sync (`save_campaign` / `get_campaign`) while staying backward-compatible with existing backups that lack those fields.
- **Browser Isolation:** Chrome partitions `IndexedDB` and `BroadcastChannel` between third-party iframes (`owlbear.rodeo`) and top-level tabs (`kammenko.github.io`). Therefore, live OBR ↔ Full Browser Tab sync **must** use **Supabase Realtime Broadcast** (already installed via `@supabase/supabase-js` and configured via `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`).
- **Graceful Degradation:** If Supabase env vars are missing (local offline dev), the compact `Battle` tab, Monster Library, Encounter Planner, local map overlays, and OBR sync must all still work 100% locally; only the remote Bestiary sync and cross-tab Realtime bridge gracefully report unavailable.

---

## 4. Approaches Considered

### Approach A: Dedicated `Battle` Tab + Reusable Monster Library + Local Map Overlays
- Adds a `Battle` tab inside the 420×640 OBR popover for both GM and Players, separates reusable `MonsterTemplate`s from per-battle `BattleCombatant` instances, and renders privacy-filtered map overlays via `OBR.scene.local`.
- *Trade-off:* Keeps map interaction unblocked, zero extra windows, but 420px width requires switching between `Battle` (initiative/roster) and `Combat` (NPC attacks/spells).

### Approach B: `Battle` Tab + Pop-Out OBR Modal / Floating Popover
- Same core as Approach A, plus an in-OBR wide modal/popover.
- *Trade-off:* OBR modals block map interaction (token drags/AoE), and floating OBR popovers still compete for screen space on a single canvas monitor.

### Approach C: Lightweight Tracker Only (No Map Placement / Spawning / Overlays)
- Manual statblocks and turn list only, linking only to manually placed tokens.
- *Trade-off:* Misses the core user goal of prepping fights & monster placements in advance and launching in 1 click without live GM's Grimoire setup.

### Chosen Approach: **Approach A + Full-Screen Connected Browser Tab via Supabase Realtime**
- **Why chosen:** Combines the best of both worlds—Players and single-screen GMs get the compact **`Battle`** tab directly inside OBR, while GMs who want full visibility ("so it's seen better") get a 1-click **"Open Battle Console ↗"** full-screen browser tab (second monitor / split screen / tablet) that stays live-synced two-way with the OBR session via **Supabase Realtime Broadcast**. Reuses 100% of `CombatActionPanel`, AoE targeting, and Flow storyboard export.

---

## 5. Data Model & Persistence

### 5.0 Milestone 2 ("Don't Forget" Reminders) Shared Condition & Vitals Models

Building Milestone 2 first ensures both `CharacterSheet` (PCs/companions) and `BattleCombatant` (NPCs/monsters) share one structured condition and persistent-damage model from Day 1:

```ts
export interface ConditionEntry {
  name: string;              // e.g. "Frightened", "Bless", "Prone", "Shield Raised"
  value?: number;            // e.g. 1..4 for Frightened, Sickened, Slowed, Stunned, Drained, Clumsy, Enfeebled
  roundsRemaining?: number;  // e.g. 10 for Bless (10 rds), Haste (10 rds)
}

export interface PersistentDamageEntry {
  id: string;
  formula: string;           // e.g. "1d6"
  damageType: string;        // e.g. "Fire", "Bleed", "Acid"
  flatCheckDc: number;       // default 15 (10 when Assisted)
}

export type TargetConcealment = "concealed" | "hidden";
```

- **Backward Compatibility:** `CharacterSheet.activeConditions` accepts `(string | ConditionEntry)[]` on load and normalizes strings like `"Frightened 2"` → `{ name: "Frightened", value: 2 }` cleanly. `flowCompiler.ts` formats entries as `"Frightened 2"` or `"Bless (8 rds)"`.
- **Character Vitals Additions (`CharacterSheet`):**
  - `persistentDamage?: PersistentDamageEntry[]`
  - `heroPoints?: number` (0–3, default `1`)
  - `dying?: number` (0–4, default `0`)
  - `wounded?: number` (0–3, default `0`)
- **Per-Fight Target Concealment (`FightSession`):**
  - `targetConcealment?: Record<string, TargetConcealment>` (keyed by `tokenId`, stored locally per fight session).
- **Turn-Transition Rules (wired into both Player `End Turn` and GM `Next Turn`):**
  - On **End Turn**: decrement `Frightened` value by 1 (remove at 0); decrement `roundsRemaining` by 1 (remove at 0); if `persistentDamage.length > 0`, show prominent persistent damage & flat check banner (`Recovered (Clear)` / `Still Burning (Keep)` / `Assisted (DC 10)`).
  - On **Start of Next Turn** (immediately following End Turn reset): automatically clear `Shield Raised`.
- **Dying / Wounded Rules:**
  - When `currentHp` drops to `0`: set/prompt `Dying = Math.min(4, 1 + Wounded)` (with a `+1 for Crit` toggle) and automatically add `Unconscious` and `Prone`.
  - While `Dying > 0`: show top-of-Combat Recovery Check banner (`Roll flat check DC {10 + Dying}`) with 1-tap `Crit Pass (-2)`, `Pass (-1)`, `Fail (+1)`, `Crit Fail (+2)`, and `Stabilize (Hero Point)` buttons.
  - When `Dying` returns to `0` (via healing or recovery): automatically increment `Wounded` by `1` (capped at 3).
- **Target Flat Check Banner:**
  - Whenever a selected target token/combatant is tagged `Concealed` or `Hidden`, display an amber banner directly above Strike/Spell buttons:
    - `Concealed`: *"Flat Check Required: Roll **DC 5** before rolling to hit."*
    - `Hidden`: *"Flat Check Required: Roll **DC 11** before rolling to hit."*

### 5.0.5 Milestone 3 (Map & Tactical QoL) Shared Helpers & Architecture

1. **Automatic Flanking Detection (`src/features/aoe/pf2eGrid.ts`, `tokens.ts`, `CombatActionPanel.tsx`):**
   - Pure helper `isFlanked(attackerFootprint, targetFootprint, allyFootprints)` implementing exact PF2e flanking geometry:
     - Both attacker and at least one ally must be adjacent (within 5 ft / 1 square) to the target's grid footprint (`{ x, y, width, height }`).
     - The line segment between the centers of the attacker's space and the ally's space must pass through **opposite sides** (left↔right or top↔bottom) or **opposite corners** of the target's footprint rectangle—supporting both 1×1 Medium and 2×2+ Large/Huge tokens.
   - Ally tokens are resolved automatically from linked party/companion tokens for PCs (and from allied `side === "npc"` battle tokens once Phase 3 lands).
   - Displays a high-visibility **`Off-Guard (Flanked -2 AC)`** badge directly above the Strike buttons in `CombatActionPanel.tsx` and auto-tags `Flanked` in the logged `CombatEvent` notes/context for Flow.

2. **One-Click Undo (`src/App.tsx`, `CombatActionPanel.tsx`, `GmSaveQueue.tsx`):**
   - Lightweight in-memory undo stack (last 10 actions) storing reversible snapshots for logged combat events and resolved GM saves:
     - Removes the last `CombatEvent` from the active `FightSession`.
     - Restores any spell slot, focus point, action pip, or reaction pip spent by that action (plus MAP counter).
     - If the undone event was a GM-resolved AoE save, restores the `SaveRequestPayload` back into `pendingSaves`.
   - Compact **`↩ Undo`** button in the `Combat` and `Saves` headers plus `Ctrl+Z` / `Cmd+Z` shortcut (disabled while focus is inside `<input>`, `<textarea>`, or `<select>`), showing a confirmation toast (e.g., *"Undid Fireball — restored Rank 3 slot"*).

3. **Fast HP Math Modifiers (`PathbuilderPanel.tsx`, `CombatActionPanel.tsx`, `GmSaveQueue.tsx`, and Battle Roster):**
   - Shared compact quick-math pill bar next to HP/damage inputs:
     - **`½`** (floors half damage for resistances / successful basic saves)
     - **`2×`** (doubles damage for crits / weaknesses)
     - **`-R` / offset** (inline `-5` / `+5` or custom resistance/weakness adjustment)
   - Transforms the entered damage value immediately (or applies half/double directly) so players and GM never need mental math mid-turn.

### 5.0.8 Milestone 4 (Between-Fight / Exploration Mode QoL)

1. **Player 1-Tap "☕ 10-Min Rest" Modal / Bar (`PathbuilderPanel.tsx`, `CombatActionPanel.tsx`, `src/features/combat/restUtils.ts`):**
   - Compact **`☕ 10-Min Rest`** button on both the player's `Sheet` and `Combat` headers.
   - Opens a lightweight 10-minute exploration checklist with smart defaults pre-checked:
     - **Refocus:** Restore `+1 Focus Point` (capped at `focusPointsMax`, auto-checked whenever `expendedFocusPoints > 0`).
     - **Clear Combat State:** Clear combat-only conditions (`Frightened`, `Off-Guard`, `Shield Raised`, `Grabbed`, `Prone`, plus `Persistent Damage`), reset Action Pips (`◆ ◆ ◆`), Reaction (`↺`), and turn MAP (`0`).
     - **Treat Wounds (Optional):** Quick HP heal input with PF2e Medicine presets (`+2d8` / manual IRL rolled amount) that automatically clears **`Wounded`** if the character reaches full HP (or via an explicit `Clear Wounded` checkbox).
     - **Repair Shield (Optional):** Quick Shield HP restore input (auto-shown when `shield.currentHp < shield.maxHp`) to repair shield damage between fights.
   - Clicking **Apply 10-Min Rest** persists updates to IndexedDB, broadcasts targeted vitals/resource sync via `OBR.broadcast`, and displays a brief confirmation summary (e.g., *"Rested 10 min: +1 Focus, cleared Frightened, +14 HP"*).

2. **GM "Party 10-Min Rest" & "Daily Prep (All)" Controls (`GmPartyPanel.tsx`):**
   - **Party 10-Min Rest:** Clears combat-only conditions and persistent damage, resets action economy, and optionally restores `+1 Focus Point` across all party PCs and companions in one click (broadcasting updates to connected players via `OBR.broadcast`).
   - **Daily Prep (All)** (with inline confirmation): Restores full HP, all spell slots, all Focus Points, clears `Wounded` / `Dying` / combat conditions / persistent damage, and resets Hero Points to `1` for the entire party at the start of a new in-game day, pushing the reset cleanly to connected players.

### 5.1 New Domain Types (`src/core/types.ts`)

```ts
export type CreatureSize = "tiny" | "small" | "medium" | "large" | "huge" | "gargantuan";

export interface MonsterAttackEntry {
  id: string;
  name: string;
  attackBonus: number;
  damageFormula: string;     // e.g. "1d6+2"
  damageType: string;        // e.g. "S", "P", "B", "Fire"
  isRanged: boolean;
  isAgile?: boolean;
  traits: string[];          // e.g. ["agile", "finesse", "reach 10 ft"]
  effectNote?: string;       // e.g. "plus Grab" or "plus 1d4 persistent fire"
}

export interface MonsterSpellEntry {
  name: string;
  rank: number;
  usesPerDay?: number;       // undefined = at-will / cantrip
  notes?: string;
}

export interface MonsterAbilityEntry {
  name: string;
  actions?: string;          // "1" | "2" | "3" | "R" | "F" | "Passive"
  description: string;
}

export interface TokenSnapshot {
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  gridDpi?: number;
  scaleX?: number;
  scaleY?: number;
  gridSize: { width: number; height: number };
}

export interface MonsterTemplate {
  id: string;
  slug: string;
  name: string;
  level: number;             // supports -1 through 25+
  size: CreatureSize;
  traits: string[];          // e.g. ["Goblin", "Humanoid"]
  ac: number;
  maxHp: number;
  fortitude: number;
  reflex: number;
  will: number;
  perception: number;        // default initiative modifier
  speed: string;             // e.g. "25 ft"
  immunities?: string[];
  resistances?: string[];
  weaknesses?: string[];
  attacks: MonsterAttackEntry[];
  spellDc?: number;
  spellAttack?: number;
  spells?: MonsterSpellEntry[];
  abilities?: MonsterAbilityEntry[];
  visualNotes?: string;      // feeds Flow storyboard VisualProfile
  defaultToken?: TokenSnapshot;
  aonUrl?: string;
  source: "custom" | "supabase" | "imported";
  updatedAt: number;
}

export interface PlannedMonsterSlot {
  id: string;
  templateId: string;
  displayName: string;       // e.g. "Goblin Warrior #1"
  countIndex?: number;
  linkedTokenId?: string;    // existing OBR token ID (visible or hidden)
  plannedPosition?: { x: number; y: number };
  plannedGridCell?: { x: number; y: number };
  tokenSnapshot?: TokenSnapshot;
  startHidden?: boolean;     // starts hidden in player turn list & token visibility
  initiativeOverride?: number;
  notes?: string;
}

export interface PlannedEncounter {
  id: string;
  name: string;              // e.g. "Crypt Ambush"
  setting?: string;          // optional scene setting for Flow storyboard
  includePartyPcs: boolean;  // default true
  slots: PlannedMonsterSlot[];
  createdAt: number;
  updatedAt: number;
}

export type PlayerHpVisibility = "hidden" | "status_bar" | "exact";

export interface BattleVisibilitySettings {
  showInitiativeToPlayers: boolean;    // default true
  playerMonsterHp: PlayerHpVisibility; // default "status_bar"
  showMapOverlaysToPlayers: boolean;   // default true
  showGmMapOverlays: boolean;          // default true
}

export interface BattleCombatant {
  id: string;                          // unique per-battle instance ID
  side: "pc" | "npc";
  name: string;
  characterKey?: string;               // links to CharacterSheet for PCs/companions
  monsterTemplateId?: string;          // links to MonsterTemplate for NPCs
  linkedTokenId?: string;
  plannedPosition?: { x: number; y: number };
  tokenSnapshot?: TokenSnapshot;
  initiative: number | null;
  initiativeBonus: number;
  ac: number;
  maxHp: number;
  currentHp: number;
  fortitude?: number;
  reflex?: number;
  will?: number;
  activeConditions: ConditionEntry[];
  persistentDamage?: PersistentDamageEntry[];
  isHiddenFromPlayers: boolean;
  isDefeated: boolean;
  /** Live spell/ability uses expended during this battle (NPCs) */
  expendedAbilityUses?: Record<string, number>;
}

export interface ActiveBattleState {
  id: string;
  encounterId?: string;
  fightSessionId: string;              // paired FightSession for Flow logs
  name: string;
  status: "prep" | "active" | "ended";
  round: number;
  activeTurnIndex: number;             // index into sorted combatants
  combatants: BattleCombatant[];
  visibility: BattleVisibilitySettings;
  updatedAt: number;
}
```

### 5.2 IndexedDB Upgrade (`DB_VERSION = 5`) & Backups
Add three object stores to `src/core/storage.ts` (preserving all 8 existing v4 stores):
- `monster_templates` (`keyPath: "id"`)
- `planned_encounters` (`keyPath: "id"`)
- `active_battle` (`keyPath: "id"`, single active record `"current"`)

Extend `CampaignBackupDocument` (`src/core/types.ts`) with optional fields:
- `monsterTemplates?: MonsterTemplate[]`
- `plannedEncounters?: PlannedEncounter[]`
- `activeBattle?: ActiveBattleState | null`

Existing backups without these fields restore cleanly with empty defaults.

### 5.3 Shared Supabase Bestiary Table (`public.pf2e_monsters`)
Following the exact pattern of `public.pf2e_spells` and `public.pf2e_combat_actions`:
- Columns: `slug` (PK), `name`, `level`, `size`, `traits` (`text[]`), `ac`, `max_hp`, `fortitude`, `reflex`, `will`, `perception`, `speed`, `immunities` (`text[]`), `resistances` (`text[]`), `weaknesses` (`text[]`), `attacks` (`jsonb`), `spell_dc`, `spell_attack`, `spells` (`jsonb`), `abilities` (`jsonb`), `visual_notes`, `aon_url`, `updated_at`.
- RLS enabled: `SELECT` policy for `anon, authenticated`; full DML granted to `service_role`.
- Synced non-blocking on app startup alongside `pf2e_spells` and `pf2e_combat_actions` via `aonCatalogSync.ts`, with a built-in offline starter fallback (e.g., Goblin Warrior, Goblin Pyro, Skeleton Guard, Zombie Shambler, Orc Brute, Bandit, Dire Wolf, Ogre Warrior, Giant Rat, Kobold Scout, Owlbear, Troll).

---

## 6. Core User Workflows & Behavior

### 6.1 Monster Library (Create, Import, Browse)
Accessible in `Battle → Library` (inside OBR) and in the `Prep` mode of the Full-Screen Battle Console:
1. **Supabase Bestiary + Built-in Catalog:** Search/filter by name or level; 1-click **"Add to Encounter"** or **"Duplicate & Customize"**.
2. **Quick Statblock Builder:** Compact form for Name, Level, Size, AC, HP, Fort/Ref/Will, Perception, Speed, multi-row Strikes (Name, Attack Bonus, Damage formula/type, Agile/Ranged toggles, Traits), optional Spell DC/Attack + Spell list, Special Abilities, Visual Notes (for Flow), and optional Token Image URL.
3. **JSON Importer:** Accepts **PF2e Monster Tool JSON** and **Foundry VTT PF2e NPC JSON** exports (normalizing HP, AC, saves, perception, strikes, traits, spells, and descriptions into `MonsterTemplate`).

### 6.2 Encounter Planner (Pre-Plan Fights & Optional Map Placement)
Accessible in `Battle → Planner` (or Full-Screen `Prep` tab):
- Create named encounters (`"Crypt Ambush"`, `"Boss: Necromancer"`) with optional `setting` text for Flow export.
- Add monsters from the library with quantity (`+1`, `+3` auto-numbers `"Goblin Warrior #1"`, `"#2"`, `"#3"`).
- Toggle **"Auto-include Party PCs"** (default on).
- **Three flexible placement modes per monster slot** (can be mixed in the same encounter!):
  1. **Capture Existing Map Token:** Pick any `CHARACTER` token currently on the OBR map (updating `tokens.ts` to include **hidden** `CHARACTER` tokens for the GM!). Saves both `linkedTokenId`, `plannedPosition`, and `tokenSnapshot` (image URL, dimensions, grid DPI, scale).
  2. **Pin Planned Spot on Map (Optional):** Click **"Pin Spot"** in OBR → arms a simple click-on-map placement mode that records `(x, y)` + `gridCell` without placing a visible token yet.
  3. **Unplaced (Theater-of-Mind / Place Later):** Leave unplaced; the monster still launches into the battle immediately and gets a 1-click **"Spawn / Link Token"** button whenever the GM wants it on the map.

### 6.3 1-Click "Start Fight"
When the GM clicks **"Start Fight"** on any planned encounter:
1. **Creates/activates a linked `FightSession`** named after the encounter (preserving previous fight logs cleanly).
2. **Populates `ActiveBattleState`** with all planned monsters + party PCs (pulling PCs' live HP, AC, conditions, and linked tokens from `characters`).
3. **Handles Map Tokens automatically (when inside OBR or via OBR Bridge):**
   - For slots with `linkedTokenId` that exist on the scene: reveals them (`visible: true`) unless `startHidden` is checked, and moves them to `plannedPosition` only if the GM selects **"Snap to Planned Spots"** (default: leave already-placed tokens where they currently sit, only revealing hidden ones).
   - For slots without a live token on the scene that have a `plannedPosition`: spawns them onto the `CHARACTER` layer via `OBR.scene.items.addItems([buildImage(...)])` using `tokenSnapshot` (or a clean generated SVG monogram token sized to `gridSize`), stores the new `linkedTokenId` on the combatant, and keeps `visible: !startHidden`.
   - For unplaced slots: starts them immediately in the battle roster with a **"Link / Spawn"** pill—zero blockers!
4. **Initiative Setup:**
   - Supports **manual IRL initiative numbers** (click any combatant's initiative box to type their rolled result) AND a 1-click **"Roll NPC Init"** button (`1d20 + perception` for all NPCs lacking an initiative value, keeping PCs open for physical dice rolls).
   - Sorts descending by initiative (tie-breaker: higher initiative bonus, then PCs before NPCs, per PF2e rules).

### 6.4 Live Turn-Based Play & GM Piloting NPCs
- **`Next Turn` / `Prev Turn`:** Advances `activeTurnIndex` (incrementing `round` on wrap-around), resets the newly active combatant's 3-action pips (`◆ ◆ ◆`), Reaction (`↺`), and `attacksThisTurn = 0`.
- **Automatic NPC Piloting (`monsterToCharacterSheet` adapter + `monsterContext`):**
  - When an NPC is active (or whenever the GM clicks **Act** on any NPC row), a pure adapter builds a transient `CharacterSheet` from `MonsterTemplate` + `BattleCombatant` (mapping `attacks` → `weapons` with `isAgile`, `spells` → `spellCasters`, `currentHp`/`maxHp`/`ac`/`activeConditions`/`linkedTokenId`).
  - `CombatActionPanel` receives this adapted sheet plus an optional `monsterContext?: { template: MonsterTemplate; combatant: BattleCombatant; onSpendAbilityUse: (key: string) => void }` prop *(engineering call from builder review)*:
    - All existing combat features (3-action pips, Agile MAP, Strikes, Spells, AoE 5-10-5 targeting + `CAST_FLASH`, Tactical Actions, Reactions, Condition Chips, `Bloodied` auto-derivation, and Flow storyboard logging) work with zero duplication.
    - When `monsterContext` is present, `CombatActionPanel` also renders a compact **Monster Defenses & Special Abilities** strip showing `Immunities / Resistances / Weaknesses` badges and clickable Special Ability & limited-use Spell pills (with action diamonds and remaining daily uses) that spend action pips, decrement `expendedAbilityUses`, and log the beat to Flow.
  - Damage/HP/condition changes made in `Combat` sync back to the `BattleCombatant` row.
- **Quick Grimoire-Style Inline Controls on Each Row:**
  - Instant HP adjusters (`-1`, `-5`, `-10`, custom `Dmg / Heal` input), condition chip popover, `Hide / Reveal` eye toggle (also toggles linked OBR token visibility when desired), `Link / Spawn Token` button, and `Act` button.

### 6.5 GM-Controlled Visibility & On-Map Local Overlays
- **Privacy-Filtered Broadcast (`OBR.broadcast` channel `BATTLE_SYNC`):**
  - Whenever `ActiveBattleState` changes, the GM computes a `PlayerBattleSnapshot`:
    - If `showInitiativeToPlayers === false`: sends `{ visible: false }` (players see a clean *"Battle in progress (Initiative hidden by GM)"* banner and zero combatant list).
    - Otherwise, filters out every combatant with `isHiddenFromPlayers === true`.
    - For remaining NPCs, maps HP according to `playerMonsterHp`:
      - `"hidden"`: omits HP numbers and percentage.
      - `"status_bar"`: sends only `{ hpPercent, statusLabel }` (`Healthy`, `Wounded`, `Bloodied`, `Critical`, `Defeated`)—never exact `currentHp` / `maxHp`.
      - `"exact"`: sends `currentHp` and `maxHp`.
    - Always includes `activeTurnCombatantId`, `round`, `name`, `activeConditions`, and `linkedTokenId`.
- **On-Map Local Overlays (`src/features/battle/battleOverlays.ts`):**
  - Runs on each client using `OBR.scene.local` with metadata tag `pf2e-battle-overlay` (serialized single-flight queue, identical to `aoeTool.ts` so there are never ghost artifacts).
  - Draws attached to each visible combatant's `linkedTokenId` (when enabled for that role):
    - **Active Turn Ring:** Glowing amber ring around the currently acting token.
    - **Compact HP Bar** underneath the token (GM sees exact bar + label; Players see bar only when `showMapOverlaysToPlayers` is on and `playerMonsterHp !== "hidden"`).
    - **Condition Badge Strip** (compact text pill for active conditions, e.g., `Prone · Frightened 1`).

### 6.6 Full-Screen Connected Browser Tab ("GM Battle Console")
- **How it launches:**
  - Inside OBR (GM role), the `Battle` tab header shows an **"Open Battle Console ↗"** button.
  - Clicking it generates (and persists in OBR iframe `localStorage` per `roomId`, with a **"Rotate Key"** reset option *(engineering call from builder review)*) a random 16-byte hex GM key (`sessionSecret`), connects the OBR extension to the secret-scoped Supabase Realtime channel `pf2e-battle:${roomId}:${sessionSecret}`, and opens:
    ```text
    https://kammenko.github.io/PF2e-Flow-Fight-Tracker/?view=battle&room=<roomId>#gm=<sessionSecret>
    ```
  - Scoping the **channel topic itself** by `sessionSecret` *(engineering call from builder review)* guarantees players in the room cannot subscribe to or sniff the GM channel even though they know `roomId` and `VITE_SUPABASE_PUBLISHABLE_KEY`, and persisting `sessionSecret` per room lets an already-open Browser Tab auto-reconnect seamlessly if the GM refreshes OBR.
- **Two-Way Realtime Protocol (`src/core/battleRealtimeBridge.ts`):**
  - **OBR Extension = Authoritative Live Bridge:** Holds live OBR SDK access (`sceneTokens`, token spawning/revealing, `OBR.scene.local` overlays, `OBR.broadcast` to players, `OBR.tool` AoE mode, and IndexedDB persistence).
  - **Scoped Payloads (250 KB Free-Tier Safe)** *(engineering call from builder review)*: Instead of broadcasting one monolithic snapshot with all archived fight histories, the bridge emits small, scoped events: `BATTLE_STATE` (active battle + turn economy), `LIBRARY_STATE` (monster templates & planned encounters, sent on handshake and on edit), `TOKENS_STATE` (compact `TokenRef[]`), `SAVES_STATE` (`pendingSaves`), and `ACTIVE_EVENTS` (only the current fight session's events).
  - **Full-Screen Browser Tab = Remote Console UI:**
    - On load, joins `pf2e-battle:${roomId}:${sessionSecret}` and sends `CONSOLE_HELLO`.
    - OBR Bridge replies immediately with the scoped initial state messages.
    - Any action in the Browser Tab (Start Fight, Next Turn, HP/Condition update, Spawn/Reveal token, Roll/Log NPC attack or Special Ability, Resolve Pending Save, Toggle Visibility, Create/Edit Monster or Encounter, **Arm AoE on Map**) sends a typed `CONSOLE_COMMAND` → OBR Bridge executes it against OBR + IndexedDB + `OBR.broadcast` and pushes back only the changed scoped state (~50–150ms latency).
    - Any event inside OBR (token moved, player submits `SAVE_REQUESTED`, player logs attack, token context menu clicked) pushes the corresponding scoped update to the Browser Tab.
    - Displays a clear live badge: **`● Connected to OBR`** (green) or **`○ Waiting for OBR extension tab…`** (amber, with a retry handshake button).
- **Full-Screen Layout (`src/features/battle/BattleConsolePage.tsx`):**
  - Uses the full viewport width (`max-width: 1440px`, 3-column responsive grid on desktop, 2-column on tablet):
    - **Top Bar:** Encounter Name, Round counter, `Prev / Next Turn`, Visibility toggles (`👁 Init`, `HP: Hidden/Bar/Exact`, `Map Chips`), Mode switcher (`Live Battle` | `Encounter Planner` | `Monster Library`), and OBR connection pill.
    - **Left Column (~32%):** Grimoire-style Initiative & Encounter Roster (active turn spotlight, inline HP `-5/-1/+1/input`, AC, Saves, Condition chips, Hide/Reveal, Spawn/Link token, Act).
    - **Center Column (~40%):** Active Combatant `CombatActionPanel` (3-action pips, Reaction, MAP, Strikes, Spells with remote `Aim AoE on Map`, Tactical Actions, Shield Block, physical-dice outcome buttons).
    - **Right Column (~28%):** Live GM Pending Saves Queue (`GmSaveQueue`) stacked above the active Fight Session live combat beat feed.

### 6.7 Confirmed Product Decisions
1. **Standalone Between-Session Prep + Live OBR Sync:** The Full-Screen Browser Tab (`?view=battle`) supports standalone prep when Owlbear Rodeo is closed by loading/saving `monsterTemplates` and `plannedEncounters` via the GM's Supabase Cloud Sync Campaign Code, and tethers live via Supabase Realtime when opened from an active OBR session. *(During live OBR sessions, keeping the OBR extension opened/minimized runs the live bridge & map overlays.)*
2. **Bidirectional Targeted PC Vitals Sync:** A dedicated `PC_VITALS_PATCH` `OBR.broadcast` event syncs Player ↔ GM updates for `currentHp`, `shield.currentHp`, `activeConditions`, `persistentDamage`, `dying`, `wounded`, and `heroPoints` without overwriting stowed weapons or spell slots.
3. **1-Click "Apply" Button for Combat Outcomes:** Logged attacks and resolved AoE saves present a 1-click **"Apply"** button to deduct HP / attach conditions to the target `BattleCombatant`, preventing silent double-application with resistances, weaknesses, or Shield Block.

---

## 7. What's Left to the Builder

- Exact starter seed list of 12–15 classic PF2e monsters for `public.pf2e_monsters` and built-in offline fallback (covering Levels -1 to 7 across common encounter archetypes: Goblin, Skeleton, Zombie, Orc, Bandit, Wolf, Ogre, Spellcaster, etc.).
- Exact SVG monogram fallback token generator (clean circular dark-gold/crimson token with creature initials + size ring) when spawning an unplaced monster with no image URL.
- Exact micro-styling, breakpoints, and keyboard shortcuts (e.g., `Space` or shortcut for Next Turn only when not typing in an input) matching `src/styles.css` dark tokens (`#111114`, `#1a1a20`, `#f59e0b`).
- Debouncing/throttling cadence for `STATE_SNAPSHOT` broadcasts over Supabase Realtime so rapid HP clicks never saturate channel rate limits.

---

## 8. Phased Delivery Plan

- **Phase 1 — Milestone 2: PF2e "Don't Forget" Reminders (Foundation):**
  - Structured auto-ticking conditions (`ConditionEntry` with value steppers & round durations, backward-compatible with saved strings) wired to `End Turn` (decrement `Frightened` & `roundsRemaining`) and start-of-turn (`Shield Raised` clear) + clean `flowCompiler.ts` formatting.
  - Persistent Damage manager & end-of-turn recovery banner (`Recovered` / `Still Burning` / `Assisted DC 10`).
  - Hero Points (`0–3`), `Dying (0–4)` / `Wounded (0–3)` counters, auto-Dying at `0 HP` (`1 + Wounded` + Crit toggle + `Unconscious`/`Prone`), Recovery Check banner (`DC 10 + Dying`), and auto-`Wounded +1` on recovery.
  - Per-fight target `Concealed` (`DC 5`) / `Hidden` (`DC 11`) tagging & amber Flat Check banners above Strike/Spell buttons.
- **Phase 2 — Milestone 3: Map & Tactical QoL:**
  - Pure PF2e `isFlanked(attackerFootprint, targetFootprint, allyFootprints)` geometry (1×1 Medium & 2×2+ Large/Huge) + automatic party/companion ally detection + **`Off-Guard (Flanked -2 AC)`** Strike banner & Flow event tagging.
  - In-memory 10-action **One-Click Undo** stack (`↩ Undo` in `Combat` & `Saves` + `Ctrl+Z`/`Cmd+Z`) reverting combat events, restoring spell slots / focus points / action pips / MAP, and restoring resolved GM saves back to `pendingSaves` with confirmation toasts.
  - Reusable **Fast HP Math Modifiers** (`½`, `2×`, `-R` / `-5` / `+5` offset) across `PathbuilderPanel`, `CombatActionPanel`, and `GmSaveQueue` (and reused in Phase 3's Battle roster).
- **Phase 3 — Milestone 4: Between-Fight / Exploration Mode QoL:**
  - Shared pure rest helpers (`restUtils.ts`) + Player **`☕ 10-Min Rest`** checklist modal/bar (`Sheet` & `Combat`: Refocus `+1 Focus`, clear combat-only conditions & persistent damage & turn economy, optional Treat Wounds HP + `Clear Wounded`, optional Repair Shield) with IndexedDB persistence, `OBR.broadcast` sync, and toast summary.
  - GM **Party 10-Min Rest** and confirmed **Daily Prep (All)** controls in `GmPartyPanel.tsx` (full HP, all spell slots, all Focus Points, clear `Wounded`/`Dying`, reset Hero Points to `1`, broadcast to connected players).
- **Phase 4 — Monster Library, Encounter Planner & Live `Battle` Tab (Core GM Engine):**
  - Supabase migration & seed for `public.pf2e_monsters` + sync in `aonCatalogSync.ts`.
  - IndexedDB `DB_VERSION = 5`, Monster Library (Quick Form + Foundry/PF2e Monster Tool JSON parser), and Encounter Planner (Capture Existing Hidden/Visible Token, Pin Spot, or Unplaced + PF2e Threat XP badge).
  - 1-click **Start Fight** (reveal/spawn/unplaced support), live **Battle** tab for GM & Players, GM visibility toggles, privacy-filtered `BATTLE_SYNC` + `PC_VITALS_PATCH` broadcasts, 1-click "Apply" outcome buttons, and `monsterToCharacterSheet` + `monsterContext` adapter so GM pilots NPCs seamlessly in `Combat` (including auto-ticking conditions, persistent damage, and flanking on `Next Turn`).
- **Phase 5 — On-Map Local Overlays & Full-Screen Connected Browser Tab:**
  - `OBR.scene.local` token overlays (`battleOverlays.ts`: active turn ring, HP bar/status, condition chips) respecting visibility toggles.
  - Secret-scoped Supabase Realtime two-way bridge (`battleRealtimeBridge.ts`) with chunked payloads (<250 KB) + standalone between-session prep support via Campaign Code.
  - Full-Screen **GM Battle Console** (`?view=battle&room=...#gm=...`) matching the Stitch mockups + **"Open Battle Console ↗"** launcher.
