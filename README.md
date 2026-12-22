# PF2e Flow Fight Tracker

A local-first **Owlbear Rodeo 2.0** extension for **Pathfinder 2e** built with Vite, React, TypeScript, and `@owlbear-rodeo/sdk`.

Designed for tables that roll **physical dice IRL** while tracking combat, spell resources, grid-accurate PF2e AoEs, GM saving throws, named fight sessions, and cinematic storyboard exports—without ever touching Owlbear Rodeo's 16 kB room metadata limit.

**Hosted Extension URL (GitHub Pages):**
```text
https://kammenko.github.io/PF2e-Flow-Fight-Tracker/manifest.json
```

---

## Architecture Principles

- **Zero OBR Room Metadata:** Character sheets, visual profiles, custom spell metadata, monster templates, planned encounters, active battles, GM player assignments, pending saves, and named fight sessions live locally in **IndexedDB** (`pf2e-flow-fight-tracker`, `DB_VERSION = 5`, with automatic `localStorage` fallback).
- **Real-Time Broadcast Sync:** All Player ↔ GM handoffs (`SAVE_REQUESTED`, `SAVE_RESOLVED`, `COMBAT_EVENT`, `CAST_FLASH`, `PLAYER_SHEET_ASSIGNED`, `SHEET_SYNC_REQUEST`, `PC_VITALS_PATCH`, `BATTLE_SYNC`, `BATTLE_SYNC_REQUEST`) travel over `OBR.broadcast`.
- **GM-Managed Roster, Scoped Player View:** The GM connects players to their sheets, companions, and map tokens centrally; players only see their own assigned character(s) and pets/companions—plus privacy-filtered initiative/status when shared by the GM.
- **Optional Cloud Backing (Supabase):** Supports optional GM campaign Cloud Sync (`save_campaign` / `get_campaign` RPCs), shared AoN PF2e Spell, Combat Action & Bestiary catalog sync (`pf2e_spells`, `pf2e_combat_actions`, `pf2e_monsters`), live secret-scoped Supabase Realtime Broadcast for the **Full-Screen GM Battle Console** & **2-Way Campaign Hub Sync** (`hub-sync` Edge Function), and anonymous in-app feedback submission (`submit-feedback` Edge Function → GitHub Issues) with zero secrets exposed in the browser.

---

## Current Feature State

### 1. Role-Aware Navigation
- **GM Tabs:** `Battle` · `Combat` · `Party` · `Saves` · `Flow` (plus **Console ↗** launcher for the full-screen connected browser tab)
- **Player Tabs:** `Battle` (privacy-filtered live turn order) · `Combat` · `Sheet` (strictly scoped to the player's own assigned character(s) and companions)
- **Header:** Always-accessible **Feedback** button for both GM and Players (plus a **Role: PLAYER / GM** toggle when previewing outside OBR).

### 1.5 GM Battle Console, Monster Library & Encounter Planner (`Battle` Tab & Full-Screen `?view=battle`)
- **Reusable Monster Library (`MonsterLibraryPanel.tsx`):** Searchable PF2e Bestiary backed by Supabase `public.pf2e_monsters` (12 seeded starter creatures + built-in offline fallback), Quick Statblock Builder, and **Foundry VTT / PF2e Monster Tool JSON** importer.
- **Pre-Planned Fights & Encounter Import/Export (`EncounterPlannerPanel.tsx`):** Build named encounters with PF2e Threat XP badges (`Trivial` → `Extreme`), capture existing hidden/visible map tokens, pin planned `(x, y)` spots on the map, or leave monsters unplaced. Import/export portable `pf2e-flow-encounter/v1` JSON (with bundled custom monsters) or paste plain-text lists (`3x Goblin Warrior, 1x Goblin Pyro`).
- **Real-Time 2-Way Campaign Hub Sync (`HubSyncDrawer.tsx`, `hub-sync` Edge Function & [`docs/HUB_INTEGRATION.md`](docs/HUB_INTEGRATION.md)):** Connect an external Django/React Campaign Hub via `POST /functions/v1/hub-sync` + Supabase Realtime to push encounters, HP, conditions, turns, and hidden states straight into Owlbear Rodeo tokens, map overlays, and players—while receiving live OBR combat events and PC vitals back.
- **1-Click "Start Fight":** Reveals hidden pre-linked tokens, optionally auto-spawns unplaced monsters with planned spots (or generates crisp SVG monogram tokens when no image URL is set), creates a linked `FightSession`, and launches immediately—even with zero tokens placed on the map yet.
- **GM Piloting NPCs & Visibility Controls:** Play any NPC's turn directly in `Combat` (full 3-action pips, Agile MAP, Strikes, Spells, AoE aiming, Monster Defenses & clickable Special Abilities, and 1-click **Apply to Target**). Live GM toggles control Player Initiative visibility, Player Monster HP mode (`Hidden` / `Status Bar` / `Exact`), per-monster Hide/Reveal, and client-local `OBR.scene.local` map overlays (active-turn ring, HP bar, condition pills).
- **Full-Screen Connected Browser Tab (`?view=battle`):** 3-column desktop GM Battle Console synced live two-way with Owlbear Rodeo over a secret-scoped Supabase Realtime channel (`pf2e-battle:<room>:<secret>`), plus standalone between-session prep via Campaign Code Cloud Sync.

### 2. GM Party Roster & Player Sync (`Party` Tab)
- **Centralized Sheet Import:** Import Pathbuilder 2e sheets via **URL / Build ID**, **JSON File**, **Paste JSON**, or built-in **Sample** character.
- **Dynamic URL Refresh:** Linked JSON URLs persist per character (`sourceUrl`). Click **Refresh** (per sheet) or **Refresh All** (entire party) after level-ups—`VisualProfile`, linked tokens, active conditions, and session resources stay intact, and `currentHp` scales automatically with `maxHp` increases.
- **Live OBR Players + Pre-Session Prep:** Lists connected room players via `OBR.party`, and lets the GM pre-add players by OBR display name before they join.
- **Multi-Sheet & Pet/Companion Support:**
  - Assign multiple sheets to a single player (main PC + Animal/Construct Companion, Familiar, Eidolon, or Pet/Summon), each with its own attacks, spells, HP, AC, Visual Profile, and linked map token.
  - Automatically extracts embedded Pathbuilder `build.pets[]` and `build.familiars[]` on import.
  - Includes a **Quick Pet / Companion Creator** right inside the **Party** tab for custom companions or summons.
- **Zero-Setup Player Auto-Sync:** Assigning, refreshing, or linking tokens pushes updates live to the target player. When a player opens the extension later, it automatically requests and receives only their own assigned sheets.

### 3. Pathbuilder 2e Parser, Focus Spells & Player Sheet (`Sheet` Tab)
- Parses `build.name`, `level`, `ancestry`, `class`, `acTotal.acTotal`, computed `maxHp`, `weapons[]`, `spellCasters[]` (`perDay`, `prepared`, `spells`), `focusPoints`, and **`build.focus`** (`focusSpells` & `focusCantrips` per tradition/ability with Rank `ceil(level/2)` and calculated Spell Attack / DC).
- **Stowed vs Ready Weapons:** Cross-checks `build.equipmentContainers`, `build.equipment`, and weapon-level flags on import/resync to mark container-stowed weapons automatically (keeping weapons ready if at least one copy is carried). Players can also toggle **Ready** / **Stowed** per weapon directly in the app.
- **1-Tap PC ↔ Companion Switcher:** Players controlling 2+ sheets get a quick switcher pill bar across both `Combat` and `Sheet` tabs.
- **Live Session Resource Tracking:** Track HP, expended spell slots per rank, and Focus Points with **Spend**, **Refocus**, and **Daily Prep** reset.
- **Persistent `VisualProfile` Sidecar:** Store `appearance`, `gear`, and `spellVfxStyle` per character/companion; survives all re-imports and URL refreshes.

### 4. Local & Supabase AoN PF2e Spell & Action Catalog
- Built-in catalog of **35+ PF2e spells & focus spells** (`Fireball`, `Breathe Fire`, `Cone of Cold`, `Lightning Bolt`, `Qi Blast`, `Ki Strike`, `Qi Rush`, `Untwisting Iron Buffer`, `Heal`, `Harm`, `Bless`, `Bane`, `Fear`, `Electric Arc`, `Howling Blizzard`, `Inner Radiance Torrent`, and more) plus **18 MAP-aware PF2e combat feat actions** (`Exacting Strike`, `Double Slice`, `Flurry of Blows`, `Vicious Swing`, `Twin Takedown`, `Hunted Shot`, `Snagging Strike`, `Certain Strike`, `Intimidating Strike`, `Slam Down`, `Sudden Charge`, etc.) with:
  - Default AoE shape & size, save type, basic save flag, heightened dice scaling, concise rules summary, and direct **Archives of Nethys (`AoN ↗`)** lookup link.
  - **Variable-Action Variant Pills:** e.g., **Qi Blast** (`1A · 15-ft Cone`, `2A · 30-ft Cone`, `3A · 60-ft Cone`) and **Heal / Harm** (`1A Touch`, `2A 30ft`, `3A 30-ft Emanation`).
- **Live Supabase AoN Catalog Sync (`src/core/aonCatalogSync.ts`):** On app load, fetches `public.pf2e_spells` and `public.pf2e_combat_actions` from Supabase so adding new AoN spells or feat attacks in the database updates every connected table without redeploying (with full built-in offline fallback).
- **Custom IndexedDB Spell Store (`spell_metadata`):** Any unmapped or modified spell can be saved locally with **Save to Spell DB** so its specs auto-populate in future sessions (taking highest priority over remote and built-in entries).

### 5. Physical-Dice Combat Loop, Reactions, Tactical Actions & Auto-Movement (`Combat` Tab & OBR Context Menu)
- Registers a `CHARACTER`-layer token context menu item: **"Log Attack / Spell on Target"**—clicking a token opens the popover with that target pre-selected.
- **3-Action Pip Bar (`◆ ◆ ◆`), Reaction (`↺`) & End Turn:** Clickable action/reaction pips at the top of `Combat` auto-spend on Strikes/Tactical Actions (1 pip), Spells (default 2, or 1/2/3 from variable-action variants like `Qi Blast 1A/2A/3A` or `Heal 1A/2A/3A`), and Reactions (`↺`); **End Turn** resets all pips, `↺`, and the turn's MAP counter.
- **Live MAP (Multiple Attack Penalty) & Auto-Detected Feat Attacks:** Auto-detects `isAgile` on weapons and parses Pathbuilder `build.feats[]` / `build.specials[]` to detect Ranger **Flurry** Edge (`-3/-6` or `-2/-4`, and `-2/-4` / `-1/-2` at level 17+) plus character-owned MAP-modifying feat attacks (`Exacting Strike` which skips MAP on miss, `Flurry of Blows`, `Double Slice`, `Vicious Swing` +2 MAP, `Twin Takedown`, `Hunted Shot`, etc.). Displays clickable `1st / 2nd / 3rd` MAP pills for 1-tap manual override, and advances MAP automatically on Weapon Strikes, Spell Attacks, and Attack-trait Tactical Actions while skipping Reactions.
- **Shield HP & Shield Block Calculator:** Auto-populates shields from Pathbuilder (`Steel Shield`, `Wooden Shield`, `Buckler`, `Sturdy Shield`, etc.) with manual editing on `Sheet`, shows a compact **Shield Status Strip** (`HP / Hardness / BT / BROKEN`) in `Combat`, and calculates/applies `Shield Block` (`prevented`, `overflow` deducted from both Character HP and Shield HP, spends `↺`, and logs a Flow reaction beat).
- **Ready Weapon Dropdown + Inline Draw/Stow:** Attack dropdown lists only non-stowed weapons; a compact **Draw / Stow** strip right above it lets players draw or stow weapons mid-combat in 1 tap.
- **Automatic Movement & Staging Capture (`movementTracker.ts`):** Watches visible `CHARACTER` image token drags (`!item.attachedTo`, debounced 600ms), measures exact PF2e 5-10-5 distance, detects 5-ft melee adjacency (e.g. `"Moved 25 ft into melee with Undead"`), shows a dismissible pill with standalone **Stride** logging, and automatically attaches `movementContext` to the next Strike/Spell/Tactical Action.
- **Reactions & Off-Turn Interrupts:** Compact **⚡ Reaction** toggle with quick presets (`Reactive Strike`, `Shield Block`, `Nimble Dodge`, `Custom`) that links `triggeredByEventId` to the latest logged combat beat.
- **Iconic PF2e Tactical & Skill Actions:** Compact action bar (`Trip`, `Grapple`, `Shove`, `Demoralize`, `Tumble Through`, `Raise a Shield`, `Battle Medicine`) using the physical-dice 4-degree buttons and auto-populating conditions (`Prone`, `Grabbed`/`Restrained`, `Frightened 1`/`2`, `Shield Raised`).
- **Visual Condition Chips, Persistent Damage, Hero Points, Dying/Wounded & Flat Checks:** Structured auto-ticking conditions (`Frightened 1–4`, `Sickened`, `Slowed`, `Stunned`, `Drained`, `Clumsy`, `Enfeebled`, timed buffs like `Bless (10 rds)`) with `+ / -` steppers; End Turn auto-decrements `Frightened` & round timers, clears `Shield Raised`, and fires the Persistent Damage recovery banner (`Recovered` / `Still Burning` / `Assisted DC 10`). Tracks Hero Points (`0–3`), `Dying (0–4)` / `Wounded (0–3)` with automatic `DC 10 + Dying` Recovery Check banners and `Stabilize (Hero Pt)`, plus per-fight target `Concealed (DC 5)` / `Hidden (DC 11)` Flat Check banners.
- **Automatic Flanking, One-Click Undo & Fast HP Math:** Pure PF2e flanking geometry (`isFlanked` for 1×1 Medium and 2×2+ Large/Huge tokens) displays **`Off-Guard (Flanked −2 AC)`** above Strike buttons and tags Flow events; 10-action **`↩ Undo`** (`Ctrl+Z` / `Cmd+Z`) reverts combat logs, restores action pips/resources, and returns resolved GM saves to the queue; **`½` / `2×` / `−5` / `+5` / `−R`** pills handle instant resistance/crit HP math.
- **1-Tap 10-Min Rest & GM Party Rest / Daily Prep:** Players get a **`☕ 10-Min Rest`** checklist (`Refocus`, clear combat conditions & persistent damage, `Treat Wounds`, `Repair Shield`); GMs get **Party 10-Min Rest** and confirmed **Daily Prep (All)** controls in `Party`.
- Roll physical dice IRL and tap **`Crit Success`**, **`Success`**, **`Fail`**, or **`Crit Fail`** with optional rolled damage, damage type, and tactical notes.

### 6. Exact PF2e 5-10-5 Grid AoE Targeting & Room-Wide Cast Flash (`Combat` → `AoE Template`)
- Implements exact PF2e 5-10-5 alternating diagonal grid distance (`(max + floor(min / 2)) * 5`):
  - **Burst:** Snaps to grid intersections (`Math.round`), expanding in 5-10-5 squares (e.g., 5-ft = 4 sq, 10-ft = 12 sq, 20-ft = 44 sq).
  - **Cone:** Originates strictly outward from the caster token's square(s) in 8 compass directions (first orthogonal square shares an edge; diagonal starts at the touching corner; never overlaps caster space).
  - **Emanation:** Radiates outward from all sides of the caster token's footprint (1×1 Medium or 2×2+ Large/Huge) with an **Include Caster** toggle.
  - **Line:** 5-ft wide supercover grid trace radiating strictly outward from the caster token's space.
- **Live 60fps OBR Local Preview (`OBR.scene.local`):**
  - Single-flight serialized render queue + grid-snap deduplication + metadata-tagged cleanup prevents ghost remnants while moving the cursor.
  - Dynamically updates on the map whenever you change spell, shape, size, action variant, caster token, or `Include Caster`—no need to re-activate the tool.
  - Highlights overlapping `CHARACTER` tokens with red target rings, broadcasts **`CAST_FLASH`** so every connected client renders a damage-typed temporary blast flash (`pf2e-aoe-flash`, 1800ms) in `OBR.scene.local` without polluting OBR's shared undo stack, and broadcasts `SAVE_REQUESTED` to the GM on click.

### 7. GM Pending Saves Queue (`Saves` Tab)
- Displays incoming `SAVE_REQUESTED` cards with spell details, save DC, rolled damage, and spatial summary.
- Per-target **`Crit Pass` / `Pass` / `Fail` / `Crit Fail`** buttons auto-calculate basic save damage (`0×`, `½×`, `1×`, `2×`) with optional damage override and condition input (e.g., `Frightened 2`, `Prone`).

### 8. Named Fight Sessions, Campaign Backup, Cloud Sync & Flow Export (`Combat`, `Party`, `Flow`)
- **Named Fight Sessions (`FightSession`):** Combat logs are grouped into named fight sessions (e.g., `"Session 12 - Crypt Ambush"`) stored in IndexedDB (`DB_VERSION = 5`), while Party Roster, Visual Profiles, Player Assignments, Monster Library, Planned Encounters, and Custom Spell DB stay permanent at the campaign level.
- **New Fight & Session Archive:** Click **New Fight** from the `Combat` or `Flow` tab to archive the current fight and start a fresh log without touching characters or spell slots. Switch between any archived fight in `Flow` to preview or export its Flow storyboard JSON (`schema: "pf2e-flow-storyboard/v1"`) with a **Highlights Only** filter and **Copy JSON** button.
- **1-Click Campaign Backup / Restore (`Party` Tab):** Export a single `.json` backup containing roster, visual profiles, player assignments, custom spell DB, and all fight sessions—or restore one in a single click.
- **Optional Supabase Cloud Sync (`src/core/cloudSync.ts`):** When `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are configured, the GM `Party` tab unlocks **Push to Cloud**, **Pull from Cloud** (keyed by `OBR.room.id` or custom Campaign Code), and a 2-second debounced **Auto-Sync** toggle with a `Synced HH:MM` indicator. Gracefully hidden if env vars are omitted.

### 9. Anonymous In-App Suggestions & Bug Reports (`Feedback` Modal)
- Accessible from the header by both GM and Players.
- Posts directly to the deployed Supabase Edge Function (`submit-feedback`) with **Submit anonymously** enabled by default (no GitHub account required), origin validation, honeypot spam filtering, and rate limiting.
- Archives every submission in `public.feedback_submissions` and automatically opens a labeled (`bug` / `enhancement`) GitHub Issue once `GITHUB_TOKEN` is configured in Supabase Edge Function Secrets, plus offers a fallback **GitHub UI** link.

---

## Project Structure

```text
.github/workflows/
  deploy.yml                             # SHA-256 compatible GitHub Pages build & deploy workflow
public/
  icon.svg                               # Extension & tool icon
  manifest.json                          # OBR v1 manifest (rewritten to subpath on production build)
supabase/functions/submit-feedback/
  index.ts                               # Deno Edge Function: saves feedback & creates GitHub Issues
src/
  App.tsx                                # Role-aware shell, IndexedDB hydration, OBR broadcast & Cloud Sync
  main.tsx                               # React entry point
  styles.css                             # Dark theme tailored for 420x640 OBR popover
  vite-env.d.ts                          # Vite client & VITE_SUPABASE_* env typings
  core/
    aonCatalogSync.ts                    # Supabase AoN spell/action catalog sync + offline PF2e feat action fallback
    cloudSync.ts                         # Optional Supabase client & save_campaign/get_campaign RPC wrappers
    constants.ts                         # Extension ID, broadcast channels, DB version, URLs & degree metadata
    storage.ts                           # IndexedDB (v5) + localStorage fallback & campaign backup/restore
    types.ts                             # Shared domain types (Sheets, FightSessions, Events, Backups)
  features/
    aoe/
      pf2eGrid.ts                        # Pure PF2e 5-10-5 grid math (Burst, Cone, Emanation, Line)
      aoeTool.ts                         # OBR custom tool/mode, serialized local preview & CAST_FLASH renderer
    combat/
      CombatActionPanel.tsx              # Physical-dice Strike/Spell/Tactical/Reaction logger, Draw/Stow & AoE UI
      ConditionChips.tsx                 # Toggleable condition chips + auto-derived Bloodied badge
      FightSessionBar.tsx                # Active fight selector & inline New Fight creator
      conditions.ts                      # PF2e conditions, Reaction presets & Tactical action rules
      turnEconomy.ts                     # Pure 3-action pips, Agile/Standard MAP & Shield Block math
    feedback/
      FeedbackDrawer.tsx                 # Anonymous Supabase feedback modal + pre-filled GitHub Issue fallback
    gm/
      GmPartyPanel.tsx                   # GM roster, URL refresh, player↔sheet/pet linking, Backup & Cloud Sync
      GmSaveQueue.tsx                    # GM incoming SAVE_REQUESTED queue & IRL save resolution
    obr/
      broadcast.ts                       # Typed OBR.broadcast helpers + standalone event bus
      contextMenu.ts                     # "Log Attack / Spell on Target" CHARACTER context menu
      movementTracker.ts                 # Debounced CHARACTER token drag & 5-10-5 staging capture
      tokens.ts                          # CHARACTER token reader with multi-square footprint detection
      useObrContext.ts                   # OBR lifecycle, role, roomId, scene tokens & live party hook
    pathbuilder/
      parser.ts                          # Pathbuilder 2e JSON parser, build.focus, stowed gear & companions
      PathbuilderPanel.tsx               # Player-scoped sheet, Ready/Stowed toggles, slot/focus tracker & visuals
      spellDict.ts                       # Built-in 35+ PF2e Spell DB + IndexedDB custom spell cache
      urlFetcher.ts                      # URL normalizer & no-store fetcher with dev proxy fallback
    storyboard/
      flowCompiler.ts                    # Flow-ready JSON storyboard compiler (sessions, reactions, movement, conditions)
      StoryboardPanel.tsx                # Active/archived fight selector, Highlights Only toggle & Copy JSON
```

---

## Deployment & Configuration

### GitHub Pages & Cloud Sync Secrets
1. In GitHub: **Settings → Pages → Build and deployment → Source** → **GitHub Actions**.
2. To enable **Cloud Sync** on the hosted build, add these **Repository Secrets** under **Settings → Secrets and variables → Actions** and re-run **Deploy to GitHub Pages**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
3. In Supabase (**Edge Functions → Secrets**), add `GITHUB_TOKEN` (fine-grained PAT with `Issues: Read & Write` on this repo) so anonymous feedback submissions also auto-create GitHub Issues.

### Supabase Backend Objects
- `public.pf2e_spells` (RLS enabled, public read for `anon`/`authenticated`; synced on startup for AoN spells, AoE shapes, variants & links)
- `public.pf2e_combat_actions` (RLS enabled, public read for `anon`/`authenticated`; synced on startup for AoN feat/combat actions & MAP rules)
- `public.pf2e_monsters` (RLS enabled, public read for `anon`/`authenticated`; synced on startup for PF2e Bestiary monsters, strikes, spells & abilities)
- `public.feedback_submissions` (RLS enabled, `anon`/`authenticated` revoked; written only by `submit-feedback` Edge Function via `service_role`)
- `private.campaigns` (RLS enabled, private schema) + `public.save_campaign(p_code, p_payload)` and `public.get_campaign(p_code)` RPCs

### Local Development
```bash
npm install
npm run dev       # Vite dev server at http://localhost:5173 (CORS enabled + /api/sheet-proxy)
npm run typecheck # tsc --noEmit
npm run build     # tsc -b && vite build (emits GitHub Pages subpath manifest in dist/)
```

### Load in Owlbear Rodeo 2.0
- **Hosted (GitHub Pages):** `https://kammenko.github.io/PF2e-Flow-Fight-Tracker/manifest.json`
- **Local Dev:** `http://localhost:5173/manifest.json`
- **Standalone Preview:** Open `http://localhost:5173/` directly in a browser and use the **Role: PLAYER / GM** toggle in the header.

---

## Notes on Pathbuilder 2e URL Imports
- Direct URL refresh works out of the box for CORS-friendly or raw HTTPS JSON hosts (e.g., raw GitHub Gists).
- `pathbuilder2e.com/json.php?id=...` currently gates automated/proxy requests behind a Cloudflare browser challenge; when importing directly from Pathbuilder, open the `json.php` URL in your browser and copy-paste or save the JSON file into the **Party** tab.
