# PF2e Flow Fight Tracker

A local-first **Owlbear Rodeo 2.0** extension for **Pathfinder 2e** built with Vite, React, TypeScript, and `@owlbear-rodeo/sdk`.

Designed for tables that roll **physical dice IRL** while effortlessly tracking 3-action turns, MAP, PF2e grid-accurate AoEs, monster battles, saving throws, named fight sessions, and cinematic Flow storyboards—without ever touching Owlbear Rodeo's 16 kB room metadata limit.

**Install in Owlbear Rodeo 2.0 (Extensions → Add Custom Extension):**
```text
https://kammenko.github.io/PF2e-Flow-Fight-Tracker/manifest.json
```

> **In-App Help (`?`):** Click the **`?`** button in the top-right header (in Owlbear Rodeo or the Full-Screen GM Battle Console) at any time for a searchable, role-filtered version of this guide.

---

## Table of Contents

1. [2-Minute Quick Start](#2-minute-quick-start)
2. [Player Guide: Running Your Turn](#player-guide-running-your-turn)
3. [PF2e 5-10-5 Grid AoE Targeting & Spell DB](#pf2e-5-10-5-grid-aoe-targeting--spell-db)
4. [GM Guide: Battle Tracker, Encounter Planner & Full-Screen Console](#gm-guide-battle-tracker-encounter-planner--full-screen-console)
5. [GM Guide: Party Roster, Companions & Pending Saves](#gm-guide-party-roster-companions--pending-saves)
6. [Flow Storyboards, Cloud Sync & Campaign Hub API](#flow-storyboards-cloud-sync--campaign-hub-api)
7. [Keyboard Shortcuts & Troubleshooting](#keyboard-shortcuts--troubleshooting)
8. [Architecture, Project Structure & Deployment](#architecture-project-structure--deployment)

---

## 2-Minute Quick Start

1. **GM imports the party (`Party` tab):**
   - Click **URL**, **File**, **Paste**, or **Pet** to load Pathbuilder 2e character sheets and companions. Embedded Pathbuilder pets & familiars are extracted automatically.
2. **GM connects players to their sheets & tokens (`Party → Player Connections`):**
   - Select each player (online OBR players appear automatically, or pre-add them by OBR display name), attach their PC and any companions, link their `CHARACTER`-layer map token, and click **Push**.
   - Players only ever see their own assigned character(s) and companions.
3. **GM launches a battle (`Battle` tab):**
   - Pick a pre-planned encounter in **Battle → Planner** (or click **Import** and paste a quick list like `3x Goblin Warrior, 1x Goblin Pyro`), then click **Start Fight**.
   - Unplaced monsters launch immediately—you can spawn or link their tokens whenever they enter the scene.
4. **Players & GM roll physical dice IRL (`Combat` tab):**
   - Right-click any `CHARACTER` token on the map → **Log Attack / Spell on Target**, roll your real dice, enter optional damage, and tap **Crit Success**, **Success**, **Fail**, or **Crit Fail**.

---

## Player Guide: Running Your Turn

The **Combat** tab is organized so your core turn fits above the fold without scrolling:

### 1. Turn Economy Bar (`◆ ◆ ◆ ↺`, Hero Points, Undo & End Turn)
- **Action Pips (`◆ ◆ ◆`) & Reaction (`↺`):** Logging a Strike or Tactical Action automatically spends `1 ◆`; Spells spend `2 ◆` (or `1 / 2 / 3 ◆` for variable-action variants like *Qi Blast* or *Heal*); Reactions spend `↺`. Click any pip to toggle it manually (e.g., for Stride or Interact).
- **End Turn:** Resets all 3 action pips, `↺`, and your turn's MAP counter, automatically ticks down **Frightened** and timed buffs, clears **Shield Raised**, and displays a **Persistent Damage** reminder banner if you're burning/bleeding.
- **Undo (`Ctrl+Z` / `Cmd+Z`):** Reverts up to 10 recent combat logs and restores spent pips, spell slots, or focus points.

### 2. Strikes, Live MAP & Auto-Detected Feats
- **Weapon Dropdown & Draw/Stow:** Only ready (non-stowed) weapons appear in the dropdown. Click **Draw / Stow** right above the picker to toggle weapons mid-fight.
- **Automatic MAP Math:** Shows your live `1st / 2nd / 3rd` attack bonuses (`-5 / -10` standard, `-4 / -8` Agile, `-3 / -6` or `-2 / -4` Ranger Flurry Edge, and `-2 / -4` / `-1 / -2` at Lv 17+). Tap any tier to override manually.
- **Character Feat Attacks:** Automatically detects Pathbuilder feats like *Exacting Strike* (miss doesn't increment MAP), *Flurry of Blows*, *Double Slice*, *Vicious Swing* (+2 MAP), *Twin Takedown*, and *Hunted Shot* inside the **Tactical Actions & Character Feats** disclosure below the dice buttons.
- **Quick Damage Math (`½ · 2×`) & Notes (`+ Note`):** Click `½ · 2×` beside Damage for instant halving (basic saves/resistances), doubling (crits/weaknesses), or resistance subtraction (`−R`).

### 3. Automatic Flanking, Movement & Target Visibility
- **Auto-Flanking (`Off-Guard −2 AC`):** When your linked token and a linked ally flank your selected target on the map (supports 1×1 Medium and 2×2+ Large/Huge tokens), a blue **Off-Guard (Flanked −2 AC)** banner appears automatically above the Strike buttons.
- **Target Visibility (`Concealed DC 5` / `Hidden DC 11`):** Click **Visibility** beside the Target dropdown to flag a target as Concealed or Hidden; an amber Flat Check reminder banner appears whenever that target is selected.
- **Automatic Movement Staging:** Dragging your linked token on the OBR map captures exact PF2e 5-10-5 distance and melee adjacency (e.g., *"Moved 25 ft into melee with Undead"*), offering a standalone **Stride** button and auto-attaching staging context to your next logged action.

### 4. Tactical Actions, Reactions & Shield Block
- **Tactical Actions (`Trip`, `Grapple`, `Shove`, `Demoralize`, `Tumble Through`, `Raise a Shield`, `Battle Medicine`):** Expand **Tactical Actions** below the outcome buttons; tapping a degree auto-applies PF2e conditions (`Prone`, `Grabbed`/`Restrained`, `Frightened 1`/`2`, `Shield Raised`).
- **Reactions (`⚡ Reaction`):** Toggle **Reaction** in the action header for *Reactive Strike*, *Shield Block*, *Nimble Dodge*, or *Custom*—spends `↺`, skips MAP, and links to the triggering combat beat.
- **Shield Block Calculator:** Configure your shield once on the **Sheet** tab (or auto-import from Pathbuilder). Click **`↺ Shield Block`** in Combat, type incoming damage, and **Apply Block** deducts Hardness and applies overflow to both Character HP and Shield HP.

### 5. Conditions, Dying/Wounded & 10-Min Rest
- **Compact Conditions Bar:** In Combat, only your **active** conditions (plus auto-derived **Bloodied** at ≤ 50% HP) appear inline. Click **`+ Conditions`** to toggle common conditions, step valued conditions (`Frightened`, `Sickened`, `Slowed`, `Stunned`, `Drained`, `Clumsy`, `Enfeebled`), add timed buffs (`Bless 10 rds`, `Haste 10 rds`), or add **Persistent Damage** (`1d6 Fire · DC 15`).
- **Dying & Wounded:** Reaching 0 HP prompts `Dying = 1 + Wounded` (`+1 Crit` toggle) and adds `Unconscious` / `Prone`. While `Dying > 0`, a **Recovery Check** banner (`DC 10 + Dying`) offers 1-tap `Crit Pass (-2)`, `Pass (-1)`, `Fail (+1)`, `Crit Fail (+2)`, and `★ Stabilize (Hero Pt)`.
- **10-Minute Rest (`☕ Rest`):** Refocus `+1 Focus Point`, clear combat conditions & persistent damage, apply Treat Wounds healing (clearing Wounded at full HP), and repair shield HP in one click.

---

## PF2e 5-10-5 Grid AoE Targeting & Spell DB

Switch the Combat mode pill to **AoE** (or click any spell chip on your **Sheet** tab):

- **Exact PF2e 5-10-5 Geometry (`(max + floor(min / 2)) * 5`):**
  - **Burst:** Snaps to grid intersections (`Math.round`), expanding in 5-10-5 squares.
  - **Cone:** Originates strictly outward from the caster token's square(s) in 8 compass directions—never overlaps the caster.
  - **Emanation:** Radiates outward from all sides of the caster token's footprint (1×1 or 2×2+) with an **Include Caster** toggle.
  - **Line:** 5-ft wide supercover grid trace radiating strictly outward from the caster token.
- **Live 60fps Local Preview (`OBR.scene.local`):** Click **Activate Map AoE Tool** once, then aim on the map. Changing spell, shape, size, or variable-action variant pills (e.g., *Qi Blast* `1A / 2A / 3A`, *Heal* `1A / 2A / 3A`) updates the map preview dynamically with zero ghost remnants.
- **Room-Wide Cast Flash & Save Handoff:** Clicking on the map highlights overlapping `CHARACTER` tokens, broadcasts a 1.8s damage-typed blast flash locally to all connected clients, and sends a `SAVE_REQUESTED` card straight to the GM's **Saves** tab.
- **Built-In + Live Supabase + Custom Spell DB:** 35+ PF2e spells & focus spells auto-populate specs and **Archives of Nethys (`AoN ↗`)** links. For unmapped/homebrew spells, configure specs and click **Save to Spell DB** to persist locally.

---

## GM Guide: Battle Tracker, Encounter Planner & Full-Screen Console

Open the **Battle** tab as the GM for a complete PF2e Grimoire-style encounter system:

- **Monster Library (`Battle → Monsters`):** Search the shared Supabase PF2e Bestiary (12+ seeded starter creatures + offline fallback), build custom monsters in seconds, or paste **Foundry VTT / PF2e Monster Tool JSON**.
- **Encounter Planner (`Battle → Planner`):**
  - Build named fights ahead of time with automatic PF2e **Threat XP** badges (`Trivial` → `Extreme`).
  - Capture existing hidden or visible map tokens, click **Pin Spot** to store `(x, y)` map coordinates for auto-spawning, or leave monsters unplaced.
  - **Import / Export:** Click **Import** to load portable `pf2e-flow-encounter/v1` `.json` files OR paste plain-text lists (`Crypt Ambush` / `3x Goblin Warrior, 1x Goblin Pyro` — unknown creatures automatically create editable placeholder statblocks). Click **Export** to save any encounter with bundled custom monsters.
- **Automatic Combat Resolution (PF2e IWR + Auto-Conditions):** With **Auto-Apply: On** (default in **Battle → Controls & Visibility**), incoming Player and GM strikes, spells, tactical actions, and monster on-hit effects (`plus Grab`, `plus Knockdown`, `persistent bleed`) automatically calculate monster **Immunities (`0 dmg`) → highest Weakness (`+W`) → highest Resistance (`−R`, respecting `(except silver/force/ghost touch)`)**, apply HP changes, attach spell/save conditions & persistent damage, update PC Dying/Wounded and map overlays, and support full **`Ctrl+Z` Undo**—so the GM can focus on the story instead of combat math.
- **1-Click Start Fight & Live Controls (`Battle → Live`):**
  - Reveals hidden pre-linked tokens, optionally spawns pinned/unplaced monsters (generating crisp SVG monogram tokens when no image URL is set), creates a linked `FightSession`, and starts Round 1 immediately.
  - Click **Act** on any NPC row to pilot it in the **Combat** tab with full Strikes, Agile MAP, Monster Defenses, clickable Special Abilities, and a 1-click **Apply to Target** outcome button.
  - Expand **Controls & Visibility** to toggle Player Initiative (`Shown` / `Hidden`), Monster HP mode (`Hidden` / `Status Bar` / `Exact`), on-map `OBR.scene.local` HP & condition overlays, **Roll NPC Init**, **Sort**, drop-in reinforcements, or **End Battle**.
  - Click the **Eye** icon on any monster row to hide/reveal both its tracker entry and its Owlbear Rodeo token.
- **Full-Screen Connected Browser Tab (`Console ↗` / `?view=battle`):**
  - Opens a wide 3-column desktop GM Battle Console synced live two-way with Owlbear Rodeo over a secret-scoped Supabase Realtime channel (`pf2e-battle:<room>:<secret>`). Great for a second monitor, and also works standalone between sessions via Campaign Code Cloud Sync.

---

## GM Guide: Party Roster, Companions & Pending Saves

- **Centralized Party Roster (`Party` tab):** Import PCs via URL, JSON file, or Paste, and create custom Pets/Companions/Familiars/Eidolons. Expand **Sheet Library** to edit sheet types or refresh URL-linked sheets after level-ups (`VisualProfile`, linked tokens, and resources persist automatically).
- **Party Rest & Daily Prep:** Expand **Party Rest & Daily Prep** in `Party` to apply a 10-minute rest across the entire party or run **Daily Prep (All)** (full HP, all spell slots & focus points, clears Wounded/Dying, resets Hero Points to `1`).
- **Pending Saves Queue (`Saves` tab):** Incoming player AoE casts appear with Save DC, rolled damage, and GM-only IWR hints. Tapping **`Crit Pass`**, **`Pass`**, **`Fail`**, or **`Crit Fail`** per target automatically calculates basic save scaling + PF2e Immunity/Weakness/Resistance adjustments and pre-fills spell conditions & persistent damage (*Fear* → `Frightened 1/2/3 + Fleeing`, *Slow* → `Slowed 1/2`, *Grease* → `Prone`, *Tempest Surge* → `Clumsy 2 + persistent electricity`, *Divine Wrath* → `Sickened 1/2`, etc.). Clicking **Resolve & Auto-Apply All to Battle** updates every caught combatant in one click.

---

## Flow Storyboards, Cloud Sync & Campaign Hub API

- **Named Fight Sessions & Flow Export (`Flow` tab):** Every combat beat—including movement staging, reactions, conditions, and character `VisualProfile`s—is grouped into named `FightSession` logs. Switch between archived fights, toggle **Highlights Only**, and click **Copy JSON** (`schema: "pf2e-flow-storyboard/v1"`).
- **1-Click Campaign Backup & Supabase Cloud Sync (`Party → Backup & Cloud Sync`):** Export/import a single campaign `.json` file containing your roster, visual profiles, player assignments, monster library, planned encounters, custom spell DB, and all fight sessions—or enter a **Campaign Code** for manual Push/Pull and 2-second debounced **Auto-Sync**.
- **Real-Time 2-Way Campaign Hub Sync (`Battle → Hub` & [`docs/HUB_INTEGRATION.md`](docs/HUB_INTEGRATION.md)):** Connect an external Django + React Campaign Hub via `POST /functions/v1/hub-sync` + Supabase Realtime to push encounters, HP, turns, conditions, and hidden visibility directly into Owlbear Rodeo while subscribing to live OBR combat logs and PC vitals. Includes copy-paste **Pairing JSON**, **Django**, and **React** snippets plus a **Test Live Ping** button.
- **Anonymous In-App Feedback (`Feedback` button):** Available to both GM and Players in the header; posts to the `submit-feedback` Supabase Edge Function (archiving in `public.feedback_submissions` and opening a labeled GitHub Issue without requiring a GitHub account).

---

## Keyboard Shortcuts & Troubleshooting

| Shortcut | Action |
| --- | --- |
| `Ctrl+Z` / `Cmd+Z` | Undo last logged combat beat or resolved GM save (outside text inputs) |
| `Esc` | Close active modal (Help, Hub Sync, Feedback, 10-Min Rest) |

### Common Questions
- **Pathbuilder 2e URL imports:** Direct URL refresh works for CORS-friendly raw HTTPS JSON hosts (e.g., raw GitHub Gists). Because `pathbuilder2e.com/json.php?id=...` currently sits behind a Cloudflare browser challenge, open the `json.php` URL in your browser and copy-paste or save the JSON into **Party**.
- **Player doesn't see their sheet:** GM should open **Party → Player Connections**, attach the character to the player's OBR display name, and click **Push** (or the player can click **Sync Sheet from GM** on their **Sheet** tab).
- **Token missing from Target / Caster dropdown:** Make sure the token is on Owlbear Rodeo's **`CHARACTER`** layer and visible to players.
- **Full-Screen Console says "Waiting for OBR…":** Keep your Owlbear Rodeo GM tab open (it hosts the Realtime bridge) and click the status pill to re-sync.

---

## Architecture, Project Structure & Deployment

### Core Principles
- **Zero OBR Room Metadata:** All campaign and session state lives in IndexedDB (`pf2e-flow-fight-tracker`, `DB_VERSION = 5`, with `localStorage` fallback).
- **Real-Time Sync:** Player ↔ GM handoffs travel over `OBR.broadcast`; GM Battle Console & Campaign Hub sync travel over secret-scoped Supabase Realtime Broadcast (`pf2e-battle:<room>:<secret>`).
- **Supabase Backend Objects:**
  - `public.pf2e_spells`, `public.pf2e_combat_actions`, `public.pf2e_monsters` (RLS enabled, public read; synced on startup with offline fallbacks)
  - `public.feedback_submissions` (RLS enabled; written via `submit-feedback` Edge Function)
  - `private.campaigns` + `public.save_campaign(p_code, p_payload)` / `public.get_campaign(p_code)` RPCs
  - Edge Functions: `submit-feedback` & `hub-sync`

### Project Structure

```text
.github/workflows/deploy.yml             # GitHub Pages build & deploy workflow
docs/HUB_INTEGRATION.md                  # pf2e-flow-hub/v1 Django + React real-time integration spec
public/
  icon.svg                               # Transparent-background Hub compass mask for OBR toolbar/tools
  logo.svg                               # Full-color Hub compass emblem for OBR card, header & favicon
  manifest.json                          # OBR v1 manifest (subpath-rewritten on production build)
supabase/functions/
  submit-feedback/index.ts               # Anonymous feedback → Supabase + GitHub Issues
  hub-sync/index.ts                      # Authenticated HTTP → Supabase Realtime relay for external Hubs
src/
  App.tsx                                # Role-aware shell, IndexedDB hydration, OBR broadcast & Cloud Sync
  styles.css                             # Obsidian & amber PF2e theme, <details> disclosures & <dialog> modals
  core/
    aonCatalogSync.ts                    # Supabase AoN spell, combat action & bestiary sync
    battleRealtimeBridge.ts              # Secret-scoped 2-way Supabase Realtime bridge (chunked)
    cloudSync.ts                         # Optional Supabase campaign Cloud Sync RPC wrappers
    constants.ts                         # Extension ID, channels, endpoints, DB version & degree metadata
    storage.ts                           # IndexedDB (v5) + localStorage fallback & campaign backup/restore
    types.ts                             # Shared domain types
  features/
    aoe/                                 # PF2e 5-10-5 grid math & live OBR local preview + CAST_FLASH
    battle/                              # Battle Tracker, Encounter Planner, Import/Export, HubSyncDrawer & ?view=battle Console
    combat/                              # Streamlined CombatActionPanel, compact ConditionChips, MAP, Shield Block, Undo & Rest
    feedback/                            # Anonymous Feedback modal
    gm/                                  # GM Party Roster, Player Connections & Pending Saves Queue
    help/                                # Searchable in-app HelpModal (<dialog>) & structured user guide
    obr/                                 # Broadcast helpers, context menu, movement tracker & token reader
    pathbuilder/                         # Pathbuilder 2e parser, focus spells, stowed gear & Spell DB
    storyboard/                          # Flow JSON compiler & StoryboardPanel
```

### Local Development & GitHub Pages Secrets

```cmd
npm install
npm run dev       &:: Vite dev server at http://localhost:5173 (CORS enabled + /api/sheet-proxy)
npm run typecheck &:: tsc --noEmit
npm run build     &:: tsc -b && vite build (emits GitHub Pages subpath manifest in dist/)
```

1. In GitHub: **Settings → Pages → Build and deployment → Source** → **GitHub Actions**.
2. Add Repository Secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to enable Cloud Sync, Live Bestiary/AoN Catalog Sync, and Full-Screen Console / Hub Sync on GitHub Pages.
3. In Supabase (**Edge Functions → Secrets**), add `GITHUB_TOKEN` (fine-grained PAT with `Issues: Read & Write`) so anonymous feedback submissions automatically open GitHub Issues.
