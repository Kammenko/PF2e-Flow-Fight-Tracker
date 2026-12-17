# PF2e Flow Fight Tracker

A local-first **Owlbear Rodeo 2.0** extension for **Pathfinder 2e** built with Vite, React, TypeScript, and `@owlbear-rodeo/sdk`.

Designed for tables that roll **physical dice IRL** while tracking combat, spell resources, grid-accurate PF2e AoEs, GM saving throws, and cinematic storyboard exports—without ever touching Owlbear Rodeo's 16 kB room metadata limit.

---

## Architecture Principles

- **Zero OBR Room Metadata:** Character sheets, visual profiles, custom spell metadata, GM player assignments, pending saves, and combat logs live locally in **IndexedDB** (`pf2e-flow-fight-tracker`, with automatic `localStorage` fallback).
- **Real-Time Broadcast Sync:** All Player ↔ GM handoffs (`SAVE_REQUESTED`, `SAVE_RESOLVED`, `COMBAT_EVENT`, `PLAYER_SHEET_ASSIGNED`, `SHEET_SYNC_REQUEST`) travel over `OBR.broadcast`.
- **GM-Managed Roster, Scoped Player View:** The GM connects players to their sheets, companions, and map tokens centrally; players only see their own assigned character(s) and pets/companions.

---

## Features Included So Far

### 1. Role-Aware Navigation
- **GM Tabs:** `Combat` · `Party` · `Saves` · `Flow`
- **Player Tabs:** `Combat` · `Sheet` (strictly scoped to the player's own assigned character(s) and companions)

### 2. GM Party Roster & Player Sync (`Party` Tab)
- **Centralized Sheet Import:** Import Pathbuilder 2e sheets via **URL / Build ID**, **JSON File**, **Paste JSON**, or built-in **Sample** character.
- **Dynamic URL Refresh:** Linked JSON URLs persist per character (`sourceUrl`). Click **Refresh** (per sheet) or **Refresh All** (entire party) after level-ups—`VisualProfile`, linked tokens, and session resources stay intact, and `currentHp` scales automatically with `maxHp` increases.
- **Live OBR Players + Pre-Session Prep:** Lists connected room players via `OBR.party`, and lets the GM pre-add players by OBR display name before they join.
- **Multi-Sheet & Pet/Companion Support:**
  - Assign multiple sheets to a single player (main PC + Animal/Construct Companion, Familiar, Eidolon, or Pet/Summon), each with its own attacks, spells, HP, AC, Visual Profile, and linked map token.
  - Automatically extracts embedded Pathbuilder `build.pets[]` and `build.familiars[]` on import.
  - Includes a **Quick Pet / Companion Creator** right inside the **Party** tab for custom companions or summons.
- **Zero-Setup Player Auto-Sync:** Assigning, refreshing, or linking tokens pushes updates live to the target player. When a player opens the extension later, it automatically requests and receives only their own assigned sheets.

### 3. Pathbuilder 2e Parser, Focus Spells & Player Sheet (`Sheet` Tab)
- Parses `build.name`, `level`, `ancestry`, `class`, `acTotal.acTotal`, computed `maxHp`, `weapons[]`, `spellCasters[]` (`perDay`, `prepared`, `spells`), `focusPoints`, and **`build.focus`** (`focusSpells` & `focusCantrips` per tradition/ability with Rank `ceil(level/2)` and calculated Spell Attack / DC).
- **1-Tap PC ↔ Companion Switcher:** Players controlling 2+ sheets get a quick switcher pill bar across both `Combat` and `Sheet` tabs.
- **Live Session Resource Tracking:** Track HP, expended spell slots per rank, and Focus Points with **Spend**, **Refocus**, and **Daily Prep** reset.
- **Persistent `VisualProfile` Sidecar:** Store `appearance`, `gear`, and `spellVfxStyle` per character/companion; survives all re-imports and URL refreshes.

### 4. Local PF2e Spell Metadata DB
- Built-in catalog of **35+ PF2e spells & focus spells** (`Fireball`, `Breathe Fire`, `Cone of Cold`, `Lightning Bolt`, `Qi Blast`, `Ki Strike`, `Qi Rush`, `Untwisting Iron Buffer`, `Heal`, `Harm`, `Bless`, `Bane`, `Fear`, `Electric Arc`, `Howling Blizzard`, `Inner Radiance Torrent`, and more) with:
  - Default AoE shape & size, save type, basic save flag, heightened dice scaling, concise rules summary, and direct **Archives of Nethys (`AoN ↗`)** lookup link.
  - **Variable-Action Variant Pills:** e.g., **Qi Blast** (`1A · 15-ft Cone`, `2A · 30-ft Cone`, `3A · 60-ft Cone`) and **Heal / Harm** (`1A Touch`, `2A 30ft`, `3A 30-ft Emanation`).
- **Custom IndexedDB Spell Store (`spell_metadata`):** Any unmapped or modified spell can be saved locally with **Save to Spell DB** so its specs auto-populate in future sessions.

### 5. Physical-Dice Combat Loop, Reactions, Tactical Actions & Auto-Movement (`Combat` Tab & OBR Context Menu)
- Registers a `CHARACTER`-layer token context menu item: **"Log Attack / Spell on Target"**—clicking a token opens the popover with that target pre-selected.
- **Automatic Movement & Staging Capture (`movementTracker.ts`):** Watches `CHARACTER` image token drags (debounced ~600ms), measures exact PF2e 5-10-5 distance, detects 5-ft melee adjacency (e.g. `"Moved 25 ft into melee with Undead"`), shows a dismissible pill with standalone **Stride** logging, and automatically attaches movement context to the next Strike/Spell/Tactical Action.
- **Reactions & Off-Turn Interrupts:** Compact **⚡ Reaction** toggle with quick presets (`Reactive Strike`, `Shield Block`, `Nimble Dodge`, `Custom`) that links `triggeredByEventId` to the latest logged combat beat.
- **Iconic PF2e Tactical & Skill Actions:** Compact action bar (`Trip`, `Grapple`, `Shove`, `Demoralize`, `Tumble Through`, `Raise a Shield`, `Battle Medicine`) using the physical-dice 4-degree buttons and auto-populating conditions (`Prone`, `Grabbed`/`Restrained`, `Frightened 1`/`2`, `Shield Raised`).
- **Visual Condition Chips:** Toggleable chips (`Prone`, `Frightened`, `Off-Guard`, `Grabbed`, `Shield Raised`, `Dying`) plus auto-derived **`Bloodied`** (`HP <= floor(maxHp / 2)` and `HP > 0`), snapshotted onto every `CombatEvent`.
- Roll physical dice IRL and tap **`Crit Success`**, **`Success`**, **`Fail`**, or **`Crit Fail`** with optional rolled damage, damage type, and tactical notes.

### 6. Exact PF2e 5-10-5 Grid AoE Targeting (`Combat` → `AoE Template`)
- Implements exact PF2e 5-10-5 alternating diagonal grid distance (`(max + floor(min / 2)) * 5`):
  - **Burst:** Snaps to grid intersections (`Math.round`), expanding in 5-10-5 squares (e.g., 5-ft = 4 sq, 10-ft = 12 sq, 20-ft = 44 sq).
  - **Cone:** Originates strictly outward from the caster token's square(s) in 8 compass directions (first orthogonal square shares an edge; diagonal starts at the touching corner; never overlaps caster space).
  - **Emanation:** Radiates outward from all sides of the caster token's footprint (1×1 Medium or 2×2+ Large/Huge) with an **Include Caster** toggle.
  - **Line:** 5-ft wide supercover grid trace radiating strictly outward from the caster token's space.
- **Live 60fps OBR Local Preview (`OBR.scene.local`):**
  - Single-flight serialized render queue + grid-snap deduplication + metadata-tagged cleanup prevents ghost remnants while moving the cursor.
  - Dynamically updates on the map whenever you change spell, shape, size, action variant, caster token, or `Include Caster`—no need to re-activate the tool.
  - Highlights overlapping `CHARACTER` tokens with red target rings, broadcasts **`CAST_FLASH`** so every connected client renders a damage-typed temporary blast flash (`pf2e-aoe-flash`, 1800ms) in `OBR.scene.local` without polluting OBR's undo stack, and broadcasts `SAVE_REQUESTED` to the GM on click.

### 7. GM Pending Saves Queue (`Saves` Tab)
- Displays incoming `SAVE_REQUESTED` cards with spell details, save DC, rolled damage, and spatial summary.
- Per-target **`Crit Pass` / `Pass` / `Fail` / `Crit Fail`** buttons auto-calculate basic save damage (`0×`, `½×`, `1×`, `2×`) with optional damage override and condition input (e.g., `Frightened 2`, `Prone`).

### 8. Named Fight Sessions, Campaign Backup & Optional Cloud Sync (`Combat`, `Party`, `Flow`)
- **Named Fight Sessions (`FightSession`):** Combat logs are grouped into named fight sessions (e.g., `"Session 12 - Crypt Ambush"`) stored in IndexedDB (`DB_VERSION = 4`), while Party Roster, Visual Profiles, Player Assignments, and Custom Spell DB stay permanent at the campaign level.
- **New Fight & Session Archive:** Click **New Fight** from the `Combat` or `Flow` tab to archive the current fight and start a fresh log without touching characters or spell slots. Switch between any archived fight in `Flow` to preview or export its storyboard JSON (`schema: "pf2e-flow-storyboard/v1"`).
- **1-Click Campaign Backup / Restore (`Party` Tab):** Export a single `.json` backup containing roster, visual profiles, player assignments, custom spell DB, and all fight sessions—or restore one in a single click.
- **Optional Supabase Cloud Sync (`src/core/cloudSync.ts`):** When `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are configured (e.g., via GitHub Actions secrets), the GM `Party` tab unlocks **Push to Cloud**, **Pull from Cloud** (keyed by OBR room ID or custom Campaign Code), and a 2-second debounced **Auto-Sync** toggle. Gracefully hidden if env vars are omitted.

---

## Project Structure

```text
public/
  icon.svg                               # Extension & tool icon
  manifest.json                          # OBR v1 manifest (420x640 popover at "/")
src/
  App.tsx                                # Role-aware shell, IndexedDB hydration, OBR broadcast wiring
  main.tsx                               # React entry point
  styles.css                             # Dark theme tailored for 420x640 OBR popover
  core/
    constants.ts                         # Extension ID, broadcast channels, DB version, degree metadata
    storage.ts                           # IndexedDB + localStorage fallback persistence
    types.ts                             # Shared domain types
  features/
    aoe/
      pf2eGrid.ts                        # Pure PF2e 5-10-5 grid math (Burst, Cone, Emanation, Line)
      aoeTool.ts                         # OBR custom tool/mode with serialized local preview & cast
    combat/
      CombatActionPanel.tsx              # Physical-dice Strike/Spell/Tactical/Reaction logger & AoE UI
      ConditionChips.tsx                 # Toggleable condition chips + auto-derived Bloodied badge
      conditions.ts                      # PF2e conditions, Reaction presets & Tactical action rules
    gm/
      GmPartyPanel.tsx                   # GM roster, URL refresh, player↔sheet/pet linking & push
      GmSaveQueue.tsx                    # GM incoming SAVE_REQUESTED queue & IRL save resolution
    obr/
      broadcast.ts                       # Typed OBR.broadcast helpers + standalone event bus
      contextMenu.ts                     # "Log Attack / Spell on Target" CHARACTER context menu
      movementTracker.ts                 # Debounced CHARACTER token drag & 5-10-5 staging capture
      tokens.ts                          # CHARACTER token reader with multi-square footprint detection
      useObrContext.ts                   # OBR lifecycle, role, scene tokens & live party hook
    pathbuilder/
      parser.ts                          # Pathbuilder 2e JSON parser, build.focus & companion extractor
      PathbuilderPanel.tsx               # Player-scoped sheet, live slot/focus tracker & visual profile
      spellDict.ts                       # Built-in PF2e Spell DB + IndexedDB custom spell cache
      urlFetcher.ts                      # URL normalizer & no-store fetcher with dev proxy fallback
    storyboard/
      flowCompiler.ts                    # Flow-ready JSON storyboard compiler
      StoryboardPanel.tsx                # Beat preview, Highlights Only toggle & Copy JSON
```

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm

### Install & Run
```bash
npm install
npm run dev
```

The Vite dev server starts at `http://localhost:5173` with CORS enabled.

### Deploy to GitHub Pages
This repo includes `.github/workflows/deploy.yml` configured for GitHub Pages subpath hosting (`/PF2e-Flow-Fight-Tracker/`):
1. In your GitHub repo, go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
2. Push to `main` (or trigger the **Deploy to GitHub Pages** workflow manually).
3. Add the hosted extension URL in Owlbear Rodeo 2.0:
   ```text
   https://kammenko.github.io/PF2e-Flow-Fight-Tracker/manifest.json
   ```

### Load Locally in Owlbear Rodeo 2.0
1. Open [Owlbear Rodeo](https://www.owlbear.rodeo) in Chrome or Edge.
2. Go to **Extensions → Add Custom Extension** and add:
   ```text
   http://localhost:5173/manifest.json
   ```
3. Enable **PF2e Flow Fight Tracker** in your room.

### Standalone Browser Preview (Without OBR)
Open `http://localhost:5173/` directly in a browser. Use the **Role: PLAYER / GM** toggle in the top-right header to test both views, demo tokens, simulated AoE casts, party connections, and Flow export.

### Scripts
- `npm run dev` — Start Vite dev server on port `5173` (with `/api/sheet-proxy` dev middleware)
- `npm run build` — Run TypeScript project build (`tsc -b`) and Vite production bundle
- `npm run typecheck` — Type-check without emitting files

---

## Notes on Pathbuilder 2e URL Imports
- Direct URL refresh works out of the box for CORS-friendly or raw HTTPS JSON hosts (e.g., raw GitHub Gists).
- `pathbuilder2e.com/json.php?id=...` currently gates automated/proxy requests behind a Cloudflare browser challenge; when importing directly from Pathbuilder, open the `json.php` URL in your browser and copy-paste or save the JSON file into the **Party** tab.
