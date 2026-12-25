export type HelpCategory = "quickstart" | "player" | "gm" | "advanced";

export interface HelpBullet {
  lead: string;
  text: string;
}

export interface HelpSection {
  id: string;
  category: HelpCategory;
  title: string;
  badge: string;
  intro: string;
  bullets: HelpBullet[];
  tip?: string;
  defaultOpen?: boolean;
}

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "quick-start",
    category: "quickstart",
    title: "Quick Start (2-Minute Table Setup)",
    badge: "Start Here",
    defaultOpen: true,
    intro:
      "PF2e Flow Fight Tracker is designed for tables that roll physical dice IRL while tracking turns, actions, PF2e grid AoEs, saves, and cinematic Flow logs—using 0 bytes of Owlbear Rodeo room metadata.",
    bullets: [
      {
        lead: "1. GM imports the party (Party tab)",
        text: "Click URL, File, Paste, or Pet to add Pathbuilder 2e character sheets and companions. Embedded pets/familiars are detected automatically.",
      },
      {
        lead: "2. GM connects Players to Sheets & Tokens",
        text: "Under Player Connections, assign each player their PC (and any companions), link their map token, and click Push. Players only ever see their own assigned sheet(s).",
      },
      {
        lead: "3. Free Roam → Initiative → Combat → End Battle",
        text: "During Free Roam / exploration, players only see Explore (10-Min Rest & quick vitals) and Sheet—battle tabs stay hidden. When the GM launches a fight from Battle → Planner, players automatically enter Stage 1: Roll for Initiative! Once rolls are in, GM clicks Begin Round 1 to unlock Combat for everyone, and End Battle returns the party cleanly to Free Roam.",
      },
      {
        lead: "4. Roll IRL initiative & combat dice",
        text: "Players type their rolled Initiative right at the top of their Battle tab (auto-syncing into the GM's turn order even if the GM keeps enemies hidden). During combat, right-click any map token → 'Log Attack / Spell on Target', roll IRL dice, and tap Crit Success, Success, Fail, or Crit Fail.",
      },
    ],
    tip: "Standalone preview tip: Opening the URL outside Owlbear Rodeo shows a Role: GM / PLAYER switch in the header so you can test both views safely.",
  },
  {
    id: "player-combat-turn",
    category: "player",
    title: "Your Turn in Combat (Strikes, MAP & Actions)",
    badge: "Players",
    intro:
      "The Combat tab keeps your 3-action turn front and center so you can log strikes and spells in two clicks without scrolling.",
    bullets: [
      {
        lead: "Action Pips (◆ ◆ ◆ ↺) & End Turn",
        text: "Logging a Strike or Tactical Action automatically spends 1 ◆; Spells spend 2 ◆ (or 1/2/3 ◆ for variable-action spells like Qi Blast or Heal); Reactions spend ↺. Click any pip to toggle it manually, and click End Turn to reset pips, MAP, and tick conditions.",
      },
      {
        lead: "Live MAP & Auto-Detected Feats",
        text: "Select a ready weapon to see your 1st / 2nd / 3rd attack modifiers—automatically accounting for Agile (-4/-8), Ranger Flurry Edge (-3/-6 or -2/-4), and Exacting Strike (missing doesn't advance MAP). Tap any tier to override manually.",
      },
      {
        lead: "Draw / Stow Weapons",
        text: "Only non-stowed weapons appear in your Strike dropdown. Click Draw / Stow right above the weapon picker to draw or stow gear mid-fight.",
      },
      {
        lead: "Automatic Flanking & Concealment",
        text: "When you and a linked party ally flank your selected target on the map, an Off-Guard (Flanked −2 AC) banner appears automatically. Use the Visibility link beside Target to flag Concealed (DC 5) or Hidden (DC 11) flat checks.",
      },
      {
        lead: "Tactical Actions, Character Feats & Reactions",
        text: "Expand Tactical Actions & Character Feats below the dice buttons for Trip, Grapple, Shove, Demoralize, Tumble Through, Raise a Shield, Battle Medicine, or Pathbuilder feats. Toggle ⚡ Reaction for Reactive Strike, Shield Block, or Nimble Dodge (skips MAP).",
      },
      {
        lead: "Quick HP Math (½ · 2×) & Undo",
        text: "Tap ½ · 2× next to Damage for instant halving, doubling, or resistance subtraction. Made a mistake? Click Undo or press Ctrl+Z / Cmd+Z to revert your last logged beat and restore spent pips/slots.",
      },
    ],
    tip: "Dragging your linked token on the Owlbear map automatically captures your 5-10-5 distance and melee adjacency (e.g. 'Moved 25 ft into melee with Goblin') and attaches it to your next logged action.",
  },
  {
    id: "conditions-dying-rest",
    category: "player",
    title: "Conditions, Persistent Damage, Shield Block & Rest",
    badge: "Players",
    intro:
      "Never forget end-of-turn PF2e bookkeeping—conditions, timers, Dying recovery checks, and Shield Block math are automated right on your turn.",
    bullets: [
      {
        lead: "Compact Conditions Bar",
        text: "Combat shows only your currently active conditions (plus auto-derived Bloodied at ≤ 50% HP) to keep the screen calm. Click + Conditions anytime to toggle Prone, Frightened, Off-Guard, Grabbed, Shield Raised, valued conditions (Sickened/Slowed/Drained), timed buffs (Bless 10 rds), or Persistent Damage.",
      },
      {
        lead: "Automatic End-Turn Ticking",
        text: "Clicking End Turn reduces Frightened by 1, ticks down round-duration buffs, clears Shield Raised, and pops a high-visibility Persistent Damage banner (roll damage, then DC 15 or Assisted DC 10 flat check).",
      },
      {
        lead: "Dying, Wounded & Hero Points",
        text: "Dropping to 0 HP prompts Dying = 1 + Wounded (+1 for Crit) and adds Unconscious/Prone. While Dying > 0, a Recovery Check banner (DC 10 + Dying) gives 1-tap Crit Pass / Pass / Fail / Crit Fail / ★ Stabilize (Hero Pt) buttons and increments Wounded when you recover.",
      },
      {
        lead: "Shield Block Calculator",
        text: "Configure your shield once in Sheet (or auto-import from Pathbuilder). In Combat, click ↺ Shield Block, type incoming damage, and Apply Block automatically subtracts Hardness and deducts overflow from both Character HP and Shield HP.",
      },
      {
        lead: "1-Tap 10-Minute Rest (☕ Rest)",
        text: "Between fights, click Rest to Refocus (+1 Focus Point), clear combat conditions and persistent damage, apply Treat Wounds healing (clearing Wounded at full HP), and repair your shield in one step.",
      },
    ],
  },
  {
    id: "aoe-targeting",
    category: "player",
    title: "PF2e 5-10-5 Grid AoE Targeting & Spell DB",
    badge: "Spells & Map",
    intro:
      "Cast pixel-accurate PF2e templates straight onto the Owlbear Rodeo grid without leaving remnants or cluttering the scene undo stack.",
    bullets: [
      {
        lead: "Exact PF2e 5-10-5 Geometry",
        text: "Bursts snap to grid intersections. Cones (8 compass directions), Lines (supercover trace), and Emanations (with Include Caster toggle) radiate strictly outward from your linked caster token's square(s), supporting Medium 1×1 and Large/Huge 2×2+ footprints.",
      },
      {
        lead: "Live Auto-Syncing Preview",
        text: "Click Activate Map AoE Tool once, then move your cursor over the map. Changing spell, shape, size, or action variant (e.g. Qi Blast 1A/2A/3A or Heal 1A/2A/3A) updates the live map preview immediately.",
      },
      {
        lead: "Room-Wide Cast Flash & GM Save Queue",
        text: "Clicking on the map highlights all caught CHARACTER tokens, flashes the damage-typed blast color across every player's screen locally for 1.8s, and sends a SAVE_REQUESTED card to the GM's Saves tab.",
      },
      {
        lead: "Built-in + Supabase + Custom Spell DB",
        text: "35+ PF2e spells & focus spells auto-populate shape, save type, heightened scaling, and Archives of Nethys links. For homebrew or unmapped spells, pick specs manually and click Save to Spell DB to remember them permanently.",
      },
    ],
    tip: "If a Cone, Line, or Emanation warns about a missing Caster Origin Token, select your token in the Caster Origin dropdown (or click your token on the map).",
  },
  {
    id: "gm-battle-console",
    category: "gm",
    title: "GM Battle Tracker, Encounter Planner & Full-Screen Console",
    badge: "GM Guide",
    intro:
      "Prep fights in advance, run monsters smoothly with full PF2e stats, and decide exactly how much information your players see.",
    bullets: [
      {
        lead: "Monster Library (Battle → Monsters)",
        text: "Search the built-in + Supabase PF2e Bestiary, create custom statblocks with the Quick Builder, or paste Foundry VTT / PF2e Monster Tool JSON.",
      },
      {
        lead: "Encounter Planner (Battle → Planner)",
        text: "Create named fights with live PF2e Threat XP budgets (Trivial → Extreme). Link hidden tokens already on the map, click Pin Spot to save spawn coordinates, or leave monsters unplaced—then hit Start Fight in 1 click.",
      },
      {
        lead: "Import & Export Encounters",
        text: "Click Import in Planner to upload a .encounter.json file OR paste plain text like 'Crypt Ambush' on line 1 followed by '3x Goblin Warrior, 1x Goblin Pyro'. Unknown creatures get automatic editable placeholder statblocks.",
      },
      {
        lead: "Automatic IWR, Conditions & Zero-Click Resolution",
        text: "With Auto-Apply: On (default in Battle → Controls & Visibility), every player or GM hit automatically calculates monster Immunities (0 dmg), Weaknesses (+W), and Resistances (−R, respecting exceptions like silver/force), deducts HP, applies spell/tactical/monster conditions (Fear, Slow, Grease, Grab, Knockdown, persistent bleed/fire), updates map HP bars, and syncs PC Dying/Wounded—all reversible with Ctrl+Z.",
      },
      {
        lead: "Pilot NPCs & Apply Outcomes",
        text: "Click Act on any NPC in Battle to pilot it directly in Combat—complete with Strikes, Agile MAP, Monster Defenses, clickable Special Abilities, and automatic on-hit monster effects (like Grab, Knockdown, or persistent bleed).",
      },
      {
        lead: "Player Privacy & Map Overlays",
        text: "Expand Controls & Visibility in a live battle to toggle Player Initiative (Shown/Hidden), Monster HP display (Hidden / Bar / Exact), on-map HP/condition chips, Roll NPC Init, Sort, and drop-in reinforcements. Use the Eye icon on any monster row to hide/reveal both its tracker row and its OBR map token.",
      },
      {
        lead: "Full-Screen Connected Browser Tab (Console ↗)",
        text: "Click Console ↗ in the Battle tab to open a wide 3-column desktop Battle Console in a separate browser tab, synced live two-way with Owlbear Rodeo over a secret-scoped Realtime channel (great for a second monitor!).",
      },
    ],
  },
  {
    id: "gm-party-saves",
    category: "gm",
    title: "GM Party Roster, Companions & Pending Saves",
    badge: "GM Guide",
    intro:
      "Manage every player's sheets, pets, map tokens, and incoming AoE saving throws from one central place.",
    bullets: [
      {
        lead: "Pathbuilder 2e Imports & Dynamic Refresh",
        text: "Import via URL/Build ID (for CORS-friendly raw JSON hosts), JSON file, or Paste. Note: pathbuilder2e.com currently gates direct fetches behind Cloudflare—open the json.php URL in your browser and copy-paste or save the file into Party.",
      },
      {
        lead: "Multi-Sheet Players & Companions",
        text: "Assign multiple sheets (main PC + Animal Companion, Familiar, Eidolon, Summon) to a single player. Players automatically get a quick switcher pill bar across Combat and Sheet.",
      },
      {
        lead: "GM Pending Saves Queue (Saves tab)",
        text: "When a player drops an AoE spell, caught tokens appear with Save DC, rolled damage, and GM-only IWR hints. Tapping Crit Pass / Pass / Fail / Crit Fail auto-calculates basic save scaling + monster Immunity/Weakness/Resistance AND auto-fills spell conditions/persistent damage (e.g. Fear → Frightened 1/2/3 + Fleeing, Grease → Prone, Slow → Slowed 1/2). Clicking Resolve & Auto-Apply All updates every combatant at once.",
      },
      {
        lead: "Party 10-Min Rest & Daily Prep",
        text: "Expand Party Rest & Daily Prep in the Party tab to clear combat conditions and refocus everyone at once, or run Daily Prep (All) to restore full HP, all spell slots, Focus Points, and reset Hero Points to 1.",
      },
    ],
  },
  {
    id: "cloud-flow-hub",
    category: "advanced",
    title: "Flow Storyboard, Cloud Sync & Campaign Hub API",
    badge: "Sync & Export",
    intro:
      "Keep your campaign backed up across devices, export cinematic combat storyboards, or connect an external Django/React Campaign Hub in real time.",
    bullets: [
      {
        lead: "Named Fight Sessions & Flow Export (Flow tab)",
        text: "Every fight's logged beats, movement staging, reactions, conditions, and Visual Profiles compile into a Flow-ready JSON storyboard (with a Highlights Only filter and 1-click Copy JSON). Click New Fight to archive the current battle and start a fresh log.",
      },
      {
        lead: "1-Click Backup & Supabase Cloud Sync",
        text: "Expand Backup & Cloud Sync in the Party tab to download/restore a single campaign .json file, or enter a Campaign Code to Push/Pull/Auto-Sync your entire roster, encounters, monsters, and fight logs to Supabase.",
      },
      {
        lead: "Real-Time 2-Way Campaign Hub Sync (Battle → Hub)",
        text: "Click Hub in the Battle tab (or Hub Sync in the full-screen Console) to copy your Room ID, masked GM Pairing Secret, Webhook URL, and ready-to-paste Django & React snippets. Your Hub can push HP, turns, conditions, hidden visibility, and encounters straight into Owlbear Rodeo in real time.",
      },
    ],
  },
  {
    id: "shortcuts-troubleshooting",
    category: "advanced",
    title: "Keyboard Shortcuts & Quick Troubleshooting",
    badge: "Tips & FAQ",
    intro:
      "Fast shortcuts and quick fixes for the most common table hiccups.",
    bullets: [
      {
        lead: "Keyboard Shortcuts",
        text: "Press Ctrl+Z (or Cmd+Z on Mac) anywhere outside a text input to undo the last logged combat beat or resolved save. Press Esc to close any open modal.",
      },
      {
        lead: "Player says 'I don't see my character sheet'",
        text: "Have the GM open Party → Player Connections, assign the character to that player's name, and click Push. The player can also click Sync Sheet from GM on their Sheet tab.",
      },
      {
        lead: "Token isn't showing in Target or Caster dropdown",
        text: "Ensure the token is placed on Owlbear Rodeo's CHARACTER layer (not Prop or Map) and is visible to players.",
      },
      {
        lead: "Full-Screen Console shows 'Waiting for OBR…'",
        text: "Keep your Owlbear Rodeo GM tab open in the background (it acts as the live bridge host) and click the status pill to re-sync. If you rotated the GM key, re-open Console ↗ from OBR.",
      },
    ],
  },
];
