# PF2e Flow — Milestones 2, 3 & 4 (PF2e Reminders, Tactical QoL & Exploration Rest) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Milestones 2, 3, and 4 on top of `obr-pf2e-flow`: auto-ticking structured conditions, persistent damage, Hero Points / Dying / Wounded tracking, target Concealed/Hidden flat-check banners, automatic PF2e flanking detection, 10-action one-click Undo, fast HP math modifiers, and 1-tap 10-Minute Rest / GM Party Rest & Daily Prep controls.

**Architecture:** Build pure, deterministic PF2e domain helpers first (`conditions.ts`, `pf2eGrid.ts`, `undoStack.ts`, `hpMath.ts`, `restUtils.ts`) covered by Node native tests (`node --test`), then wire them cleanly into `CombatActionPanel`, `PathbuilderPanel`, `GmSaveQueue`, `GmPartyPanel`, and `App.tsx`. All state stays local in IndexedDB (`DB_VERSION = 5`) and `OBR.broadcast` with zero OBR room metadata.

**Tech Stack:** TypeScript 5.7, React 19, Vite 6, `@owlbear-rodeo/sdk` 3.1, `lucide-react`, Node 25 built-in test runner (`node --test`).

**Spec:** [docs/superpowers/specs/2026-12-18-gm-battle-console-design.md](../../specs/2026-12-18-gm-battle-console-design.md) (Sections 5.0, 5.0.5, 5.0.8, 6.7, and 8 — Phases 1–3)

## Global Constraints

- **0 bytes in OBR room metadata:** Never call `OBR.room.setMetadata`. Persist locally in IndexedDB (`DB_NAME = "pf2e-flow-fight-tracker"`, `localStorage` fallback) and sync live over `OBR.broadcast`.
- **Backward compatibility:** Existing saved `CharacterSheet.activeConditions` (plain `string[]`) and existing `CampaignBackupDocument` exports must load without migration errors.
- **Physical-dice IRL workflow:** Keep 4-degree-of-success resolution (`Crit Success / Success / Fail / Crit Fail`) intact; do not replace manual rolls with forced auto-rolls.
- **Verification commands:** `node --test tests/*.test.ts`, `npm.cmd run typecheck` (`tsc --noEmit`), and `npm.cmd run build` (`tsc -b && vite build`, `BypassSandbox: true` on Windows due to Node 25 realpath EPERM).

## Review Focus

- **Legacy string condition migration:** Saved sheets containing `["Frightened 2", "Prone", "Bless (5 rds)"]` must parse into structured `ConditionEntry[]` without duplicating or dropping values.
- **Dying / Wounded loop guard:** Healing from `0 HP` (`dying > 0`) to positive HP must increment `wounded` by 1 and clear `dying` to 0, while dropping back to `0 HP` must set `dying = Math.min(4, 1 + wounded)` (or `2 + wounded` on crit) without double-triggering on repeated renders.
- **Large/Huge flanking geometry:** A 2×2 target flanked by two 1×1 allies on opposite edges (e.g., `(0, 1)` and `(3, 2)` around target `[1..2, 1..2]`) must register as flanked, while two allies on adjacent perpendicular edges (`(0, 1)` and `(1, 0)`) must NOT register as flanked.
- **Undo keyboard guard:** Pressing `Ctrl+Z` / `Cmd+Z` while focused inside `<input>`, `<textarea>`, or `<select>` must never trigger combat undo.
- **Targeted PC vitals broadcast safety:** `PC_VITALS_PATCH` must merge only vitals (`currentHp`, `shield`, `activeConditions`, `persistentDamage`, `dying`, `wounded`, `heroPoints`) and never wipe out a player's stowed weapon toggles or expended spell slots.

---

## Phase 1 — Milestone 2: PF2e "Don't Forget" Reminders

### Task 1: Structured Conditions, Persistent Damage & Dying/Wounded Pure Logic

**Files:**
- Modify: `src/core/types.ts`
- Modify: `src/features/combat/conditions.ts`
- Modify: `src/features/storyboard/flowCompiler.ts`
- Test: `tests/milestone2-conditions.test.ts`

**Interfaces:**
- Consumes: `CharacterSheet`, `DegreeOfSuccess`, `FightSession` from `src/core/types.ts`
- Produces:
  - Types in `src/core/types.ts`: `ConditionEntry`, `PersistentDamageEntry`, `TargetConcealment`, `PcVitalsPatchPayload`; `CharacterSheet` fields `activeConditions?: Array<string | ConditionEntry>`, `persistentDamage?: PersistentDamageEntry[]`, `heroPoints?: number`, `dying?: number`, `wounded?: number`; `FightSession.targetConcealment?: Record<string, TargetConcealment>`
  - Functions in `src/features/combat/conditions.ts`:
    - `VALUED_CONDITIONS: readonly string[]` (`"Frightened"`, `"Sickened"`, `"Slowed"`, `"Stunned"`, `"Drained"`, `"Clumsy"`, `"Enfeebled"`)
    - `normalizeConditions(raw?: Array<string | ConditionEntry>): ConditionEntry[]`
    - `formatCondition(entry: ConditionEntry): string` (e.g., `"Frightened 2"`, `"Bless (10 rds)"`, `"Frightened 2 (3 rds)"`)
    - `upsertCondition(sheet: CharacterSheet, entry: ConditionEntry): CharacterSheet`
    - `stepConditionValue(sheet: CharacterSheet, name: string, delta: 1 | -1): CharacterSheet`
    - `removeCondition(sheet: CharacterSheet, name: string): CharacterSheet`
    - `tickConditionsOnEndTurn(sheet: CharacterSheet): { sheet: CharacterSheet; expired: string[]; decremented: string[] }` (decrements `Frightened` by 1 removing at 0; decrements any `roundsRemaining` by 1 removing at 0)
    - `clearStartOfTurnConditions(sheet: CharacterSheet): CharacterSheet` (clears `"Shield Raised"`)
    - `applyHpChangeWithDying(sheet: CharacterSheet, nextHp: number, opts?: { wasCrit?: boolean }): { sheet: CharacterSheet; triggeredDying: boolean; incrementedWounded: boolean }`
    - `resolveDyingRecovery(sheet: CharacterSheet, outcome: "crit_success" | "success" | "fail" | "crit_fail" | "stabilize_hero_point"): CharacterSheet`

- [ ] **Step 1: Write the failing test in `tests/milestone2-conditions.test.ts`**
  Assert:
  - `normalizeConditions(["Frightened 2", "Prone", "Bless (5 rds)"])` produces `[{ name: "Frightened", value: 2 }, { name: "Prone" }, { name: "Bless", roundsRemaining: 5 }]`.
  - `formatCondition({ name: "Frightened", value: 2 }) === "Frightened 2"` and `formatCondition({ name: "Bless", roundsRemaining: 10 }) === "Bless (10 rds)"`.
  - `tickConditionsOnEndTurn` decrements `Frightened 2` → `Frightened 1`, removes `Frightened 1`, decrements `Bless (1 rd)` → removed, keeps `Prone` untouched.
  - `clearStartOfTurnConditions` removes `Shield Raised` while preserving `Prone` and `Frightened 1`.
  - `applyHpChangeWithDying` dropping from `12` to `0` with `wounded: 1` sets `dying: 2` (`3` when `wasCrit: true`) and ensures `Unconscious` and `Prone`; healing from `0` (`dying: 2, wounded: 1`) to `8` sets `dying: 0`, `wounded: 2`, and removes `Unconscious`.
  - `resolveDyingRecovery` applies Crit Pass `-2`, Pass `-1`, Fail `+1`, Crit Fail `+2` (clamped `0..4`), increments `wounded` by 1 when `dying` reaches `0`, and `"stabilize_hero_point"` spends all remaining Hero Points (min 1 required) to set `dying: 0` without increasing `wounded`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/milestone2-conditions.test.ts`
  Expected: FAIL (missing exports).
- [ ] **Step 3: Implement types in `src/core/types.ts`, helpers in `src/features/combat/conditions.ts`, and verify `getEffectiveConditions` returns formatted strings for `flowCompiler.ts`**
  Keep `toggleSheetCondition` and `ensureSheetCondition` backward-compatible by delegating to `normalizeConditions` / `upsertCondition`.
- [ ] **Step 4: Run test & typecheck**
  Run: `node --test tests/milestone2-conditions.test.ts` and `npm.cmd run typecheck`
  Expected: PASS (all assertions green, 0 TS errors).
- [ ] **Step 5: Commit**
  `git commit -m "feat(combat): add structured auto-ticking conditions, persistent damage, and dying/wounded logic"`

---

### Task 2: Milestone 2 UI — Condition Steppers, Persistent Damage Banner, Hero Points / Dying / Wounded & Target Flat Checks

**Files:**
- Modify: `src/features/combat/ConditionChips.tsx`
- Modify: `src/features/combat/CombatActionPanel.tsx`
- Modify: `src/features/pathbuilder/PathbuilderPanel.tsx`
- Modify: `src/core/constants.ts`
- Modify: `src/features/obr/broadcast.ts`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: All Milestone 2 helpers from Task 1 (`normalizeConditions`, `formatCondition`, `stepConditionValue`, `upsertCondition`, `tickConditionsOnEndTurn`, `clearStartOfTurnConditions`, `applyHpChangeWithDying`, `resolveDyingRecovery`)
- Produces:
  - `BROADCAST_CHANNELS.PC_VITALS_PATCH` + `broadcastPcVitalsPatch` / `subscribePcVitalsPatch` in `src/features/obr/broadcast.ts`
  - `ConditionChips` UI supporting valued `+ / -` steppers, custom timed condition add (`+ Timed`: name + `roundsRemaining`), and compact **Persistent Damage** manager (`+ Persistent`: formula, type, flat check DC default `15`)
  - `CombatActionPanel` additions:
    - **Dying Recovery Check banner** when `(activeCharacter.dying ?? 0) > 0` (`Roll flat check DC {10 + dying}` + `Crit Pass (-2)`, `Pass (-1)`, `Fail (+1)`, `Crit Fail (+2)`, `Stabilize (Hero Point)` buttons)
    - **0 HP Dying prompt** with `+1 for Crit` toggle when HP reaches 0
    - **End Turn** integration: runs `tickConditionsOnEndTurn` + `clearStartOfTurnConditions`, and opens prominent **Persistent Damage End-of-Turn Reminder Banner** (`Roll {formula} {type} (apply HP), then roll DC {dc} flat check` + `Recovered (Clear)`, `Still Burning (Keep)`, `Assisted (DC 10)`)
    - **Target Concealment tagger** (`None` / `Concealed` / `Hidden`) stored on `activeFightSession.targetConcealment[tokenId]` + high-visibility amber Flat Check banner above Strike/Spell buttons (`DC 5` for Concealed, `DC 11` for Hidden)
  - `PathbuilderPanel` additions: clickable **Hero Points (0–3)** pips (default 1), **Dying (0–4)** & **Wounded (0–3)** steppers, and `applyHpChangeWithDying` on HP edits

- [ ] **Step 1: Add `PC_VITALS_PATCH` channel in `src/core/constants.ts` and `src/features/obr/broadcast.ts`, and wire targeted vitals merge in `src/App.tsx`**
  Only merge vitals fields (`currentHp`, `shield`, `activeConditions`, `persistentDamage`, `dying`, `wounded`, `heroPoints`) so stowed weapons and spell slots stay untouched.
- [ ] **Step 2: Upgrade `ConditionChips.tsx` with valued condition `+ / -` steppers, optional round-duration adder, and Persistent Damage manager**
- [ ] **Step 3: Wire Hero Points, Dying/Wounded counters, and 0-HP detection into `PathbuilderPanel.tsx` and `CombatActionPanel.tsx`**
- [ ] **Step 4: Wire End-Turn condition ticking, Persistent Damage reminder banner, and Target `Concealed`/`Hidden` flat-check banners into `CombatActionPanel.tsx` and `App.tsx`**
- [ ] **Step 5: Add focused styles in `src/styles.css` matching `#111114 / #1a1a20 / #f59e0b` dark palette**
- [ ] **Step 6: Verify `node --test tests/*.test.ts`, `npm.cmd run typecheck`, and `npm.cmd run build`**
  Expected: 0 errors, clean dist bundle.
- [ ] **Step 7: Commit**
  `git commit -m "feat(combat): implement Milestone 2 reminders (auto-ticking conditions, persistent damage, dying/hero points, flat checks)"`

---

## Phase 2 — Milestone 3: Map & Tactical QoL

### Task 3: Pure PF2e Flanking Geometry, Undo Stack & Fast HP Math Helpers

**Files:**
- Modify: `src/features/aoe/pf2eGrid.ts`
- Create: `src/features/combat/undoStack.ts`
- Create: `src/features/combat/hpMath.ts`
- Test: `tests/milestone3-tactical-qol.test.ts`

**Interfaces:**
- Consumes: `TokenFootprint`, `GridCoord`, `CombatEvent`, `SaveRequestPayload`, `SessionResources`, `TurnEconomyState`
- Produces:
  - `isFlanked(attacker: TokenFootprint, target: TokenFootprint, allies: TokenFootprint[]): { flanked: boolean; flankingAllyIndex?: number }` in `src/features/aoe/pf2eGrid.ts`
  - `UndoEntry` & `pushUndoEntry(stack: UndoEntry[], entry: UndoEntry, max?: number): UndoEntry[]` / `popUndoEntry(stack: UndoEntry[]): { entry: UndoEntry | null; nextStack: UndoEntry[] }` in `src/features/combat/undoStack.ts` (default `max = 10`)
  - `applyDamageModifier(base: number, mod: "half" | "double" | { offset: number }): number` in `src/features/combat/hpMath.ts` (`half` uses `Math.floor(base / 2)`, `double` uses `base * 2`, offset clamps minimum `0`)

- [ ] **Step 1: Write failing tests in `tests/milestone3-tactical-qol.test.ts`**
  Assert:
  - 1×1 target at `(2, 2)` with attacker `(1, 2)` and ally `(3, 2)` → `flanked: true` (horizontal opposite sides).
  - 1×1 target at `(2, 2)` with attacker `(1, 1)` and ally `(3, 3)` → `flanked: true` (opposite corners).
  - 1×1 target at `(2, 2)` with attacker `(1, 2)` and ally `(2, 1)` → `flanked: false` (adjacent perpendicular sides).
  - 1×1 target at `(2, 2)` with attacker `(0, 2)` (not adjacent) and ally `(3, 2)` → `flanked: false`.
  - 2×2 Large target occupying `[1..2, 1..2]` with attacker `(0, 1)` and ally `(3, 2)` → `flanked: true` (line crosses left edge `x=1` and right edge `x=3`); attacker `(0, 1)` and ally `(1, 0)` → `flanked: false`.
  - `pushUndoEntry` caps stack at 10 entries (dropping oldest); `popUndoEntry` returns latest entry and remainder.
  - `applyDamageModifier(15, "half") === 7`, `applyDamageModifier(15, "double") === 30`, `applyDamageModifier(12, { offset: -5 }) === 7`, `applyDamageModifier(3, { offset: -5 }) === 0`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/milestone3-tactical-qol.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `isFlanked` (segment-vs-AABB edge intersection on target `[minX..maxX+1, minY..maxY+1]`), `undoStack.ts`, and `hpMath.ts`**
  For `isFlanked`: verify both attacker and ally have Chebyshev distance 1 to target footprint (`max(dxToRect, dyToRect) === 1` without overlapping), then compute segment from attacker center `(minX+maxX+1)/2, (minY+maxY+1)/2` to ally center and verify it intersects opposite sides (left+right or top+bottom, including exact opposite corners).
- [ ] **Step 4: Run tests & typecheck**
  Run: `node --test tests/milestone3-tactical-qol.test.ts` and `npm.cmd run typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(combat): add PF2e flanking geometry, 10-action undo stack, and HP math helpers"`

---

### Task 4: Wire Flanking Banner, One-Click Undo (`Ctrl+Z`) & Fast HP Math UI

**Files:**
- Create: `src/features/combat/HpMathBar.tsx`
- Modify: `src/features/combat/CombatActionPanel.tsx`
- Modify: `src/features/pathbuilder/PathbuilderPanel.tsx`
- Modify: `src/features/gm/GmSaveQueue.tsx`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `isFlanked`, `getTokenFootprint` from `pf2eGrid.ts`; `UndoEntry`, `pushUndoEntry`, `popUndoEntry` from `undoStack.ts`; `applyDamageModifier` from `hpMath.ts`
- Produces:
  - `HpMathBar` component (`½`, `2×`, `-5`, `+5`, custom `-R` offset) transforming numeric damage/HP inputs cleanly
  - `App.tsx` 10-entry `undoStack` + `handleUndo` reverting last `CombatEvent`, restoring spent spell slot / focus point / turn economy pips / MAP, and restoring resolved `SaveRequestPayload` back to `pendingSaves` with confirmation toast + `Ctrl+Z` / `Cmd+Z` listener guarded against `INPUT`/`TEXTAREA`/`SELECT`
  - `CombatActionPanel.tsx` flanking detection using `allyTokenIds` (all linked PC/companion tokens except active character) displaying **`Off-Guard (Flanked -2 AC)`** badge above Strike buttons and auto-appending `Flanked` to logged strike `notes` / `conditions`

- [ ] **Step 1: Build reusable `HpMathBar.tsx` (`½`, `2×`, `-R` / `-5` / `+5`) and mount it in `PathbuilderPanel.tsx`, `CombatActionPanel.tsx`, and `GmSaveQueue.tsx`**
- [ ] **Step 2: Wire `allyTokenIds` & live `isFlanked` badge + auto-`Flanked` Flow tagging into `CombatActionPanel.tsx` and `App.tsx`**
- [ ] **Step 3: Wire 10-action `undoStack`, `↩ Undo` header buttons in `Combat` and `Saves`, confirmation toast, and input-guarded `Ctrl+Z` / `Cmd+Z` listener in `App.tsx`**
- [ ] **Step 4: Verify `node --test tests/*.test.ts`, `npm.cmd run typecheck`, and `npm.cmd run build`**
  Expected: 0 errors, clean dist bundle.
- [ ] **Step 5: Commit**
  `git commit -m "feat(combat): wire Milestone 3 flanking hints, one-click undo, and fast HP math modifiers"`

---

## Phase 3 — Milestone 4: Between-Fight / Exploration Mode QoL

### Task 5: Pure Rest & Daily Prep Helpers + Player 10-Min Rest Modal + GM Party Rest / Daily Prep Controls

**Files:**
- Create: `src/features/combat/restUtils.ts`
- Create: `src/features/combat/TenMinRestModal.tsx`
- Modify: `src/features/combat/CombatActionPanel.tsx`
- Modify: `src/features/pathbuilder/PathbuilderPanel.tsx`
- Modify: `src/features/gm/GmPartyPanel.tsx`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`
- Test: `tests/milestone4-rest.test.ts`

**Interfaces:**
- Consumes: `CharacterSheet`, `SessionResources`, `TurnEconomyState`, `normalizeConditions`
- Produces:
  - `COMBAT_ONLY_CONDITIONS` (`"Frightened"`, `"Off-Guard"`, `"Shield Raised"`, `"Grabbed"`, `"Prone"`, `"Restrained"`, `"Unconscious"`)
  - `applyTenMinuteRest(params: { sheet: CharacterSheet; resources: SessionResources; refocus: boolean; clearCombatState: boolean; healAmount?: number; clearWounded?: boolean; repairShieldAmount?: number }): { sheet: CharacterSheet; resources: SessionResources; summary: string }`
  - `applyDailyPrep(sheet: CharacterSheet, resources: SessionResources): { sheet: CharacterSheet; resources: SessionResources }` (restores `currentHp = maxHp`, clears `expendedSlots = {}`, `expendedFocusPoints = 0`, clears `wounded = 0`, `dying = 0`, `persistentDamage = []`, clears combat conditions, resets `heroPoints = 1`, repairs shield if requested/default preserved)

- [ ] **Step 1: Write failing tests in `tests/milestone4-rest.test.ts`**
  Assert:
  - `applyTenMinuteRest` with `refocus: true` decrements `expendedFocusPoints` by 1 (never below 0), clears `Frightened 2`, `Off-Guard`, `Shield Raised`, `Grabbed`, `Prone`, and `persistentDamage`, preserves non-combat conditions (`Drained 1`), heals HP capped at `maxHp`, clears `wounded` when reaching `maxHp` or when `clearWounded: true`, repairs `shield.currentHp` capped at `shield.maxHp`, and returns a human-readable summary string.
  - `applyDailyPrep` sets `currentHp = maxHp`, `expendedSlots = {}`, `expendedFocusPoints = 0`, `wounded = 0`, `dying = 0`, `heroPoints = 1`, and removes `persistentDamage` + combat-only conditions.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/milestone4-rest.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/features/combat/restUtils.ts` and `src/features/combat/TenMinRestModal.tsx`**
- [ ] **Step 4: Mount `☕ 10-Min Rest` button in `PathbuilderPanel.tsx` & `CombatActionPanel.tsx`, and GM `Party 10-Min Rest` + confirmed `Daily Prep (All)` buttons in `GmPartyPanel.tsx` and `App.tsx` (broadcasting updated sheets/vitals to players)**
- [ ] **Step 5: Run full verification (`node --test tests/*.test.ts`, `npm.cmd run typecheck`, `npm.cmd run build`)**
  Expected: All unit tests pass, 0 TS errors, clean Vite production build.
- [ ] **Step 6: Commit & push**
  `git commit -m "feat(exploration): implement Milestone 4 10-min rest checklist and GM party rest/daily prep"`
