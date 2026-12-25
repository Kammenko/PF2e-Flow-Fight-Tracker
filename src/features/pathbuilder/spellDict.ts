import type { SpellDictEntry, StoredSpellMetadata } from "../../core/types";

/**
 * Curated PF2e Remaster / Core spell metadata DB for instant AoE geometry,
 * action variants, save DC, and heightened damage guidance.
 * Users can also save custom/unmapped spells to IndexedDB via the UI.
 */
export const PF2E_SPELL_DICT: Record<string, SpellDictEntry> = {
  // === Core AoE & Save Spells ===
  fireball: {
    name: "Fireball",
    actions: "2",
    area: { shape: "burst", sizeFt: 20 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 3,
    baseDice: "6d6",
    heightenStep: 1,
    heightenDice: "2d6",
    damageType: "fire",
    traits: ["Concentrate", "Fire", "Manipulate"],
    description: "500-ft range · 20-ft burst · Basic Reflex save.",
  },
  "breathe fire": {
    name: "Breathe Fire",
    actions: "2",
    area: { shape: "cone", sizeFt: 15 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "2d6",
    heightenStep: 1,
    heightenDice: "2d6",
    damageType: "fire",
    traits: ["Concentrate", "Fire", "Manipulate"],
    description: "15-ft cone of flame from your mouth · Basic Reflex save.",
  },
  "burning hands": {
    name: "Burning Hands",
    actions: "2",
    area: { shape: "cone", sizeFt: 15 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "2d6",
    heightenStep: 1,
    heightenDice: "2d6",
    damageType: "fire",
    traits: ["Concentrate", "Fire", "Manipulate"],
    description: "Legacy name for Breathe Fire · 15-ft cone · Basic Reflex.",
  },
  "cone of cold": {
    name: "Cone of Cold",
    actions: "2",
    area: { shape: "cone", sizeFt: 60 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 5,
    baseDice: "12d6",
    heightenStep: 1,
    heightenDice: "2d6",
    damageType: "cold",
    traits: ["Cold", "Concentrate", "Manipulate"],
    description: "60-ft cone of freezing air · Basic Reflex save.",
  },
  "lightning bolt": {
    name: "Lightning Bolt",
    actions: "2",
    area: { shape: "line", sizeFt: 120 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 3,
    baseDice: "4d12",
    heightenStep: 1,
    heightenDice: "1d12",
    damageType: "electricity",
    traits: ["Concentrate", "Electricity", "Manipulate"],
    description: "120-ft line · Basic Reflex save.",
  },
  fear: {
    name: "Fear",
    actions: "2",
    save: "Will",
    isBasicSave: false,
    baseRank: 1,
    damageType: "mental",
    traits: ["Concentrate", "Emotion", "Fear", "Manipulate", "Mental"],
    conditionsByDegree: {
      success: ["Frightened 1"],
      fail: ["Frightened 2"],
      crit_fail: ["Frightened 3", "Fleeing (1 rd)"],
    },
    description:
      "30-ft range · 1 target (up to 5 at Rank 3) · Will: Frightened 1 / 2 / 3 + Fleeing.",
  },
  "electric arc": {
    name: "Electric Arc",
    actions: "2",
    save: "Reflex",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "2d4",
    heightenStep: 1,
    heightenDice: "1d4",
    damageType: "electricity",
    traits: ["Cantrip", "Concentrate", "Electricity", "Manipulate"],
    description: "30-ft range · 1 or 2 targets · Basic Reflex save.",
  },
  bless: {
    name: "Bless",
    actions: "2",
    area: { shape: "emanation", sizeFt: 15 },
    save: "None",
    baseRank: 1,
    damageType: "status",
    traits: ["Aura", "Concentrate", "Manipulate", "Mental"],
    description: "15-ft emanation (Sustain expands +10 ft) · Allies gain +1 status to attacks.",
  },
  bane: {
    name: "Bane",
    actions: "2",
    area: { shape: "emanation", sizeFt: 10 },
    save: "Will",
    baseRank: 1,
    damageType: "mental",
    traits: ["Aura", "Concentrate", "Manipulate", "Mental"],
    conditionsByDegree: {
      fail: ["Bane (10 rds)"],
      crit_fail: ["Bane (10 rds)"],
    },
    description: "10-ft emanation · Enemies take -1 status to attacks on failed Will save.",
  },
  heal: {
    name: "Heal",
    actions: "1 to 3",
    area: { shape: "emanation", sizeFt: 30 },
    variants: [
      { label: "1A · Touch", actions: "1", damageNote: "1d8/rank" },
      { label: "2A · 30ft (+8/rank)", actions: "2", damageNote: "1d8+8/rank" },
      {
        label: "3A · 30ft Emanation",
        actions: "3",
        area: { shape: "emanation", sizeFt: 30 },
        damageNote: "1d8/rank",
      },
    ],
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "1d8",
    heightenStep: 1,
    heightenDice: "1d8",
    damageType: "vitality",
    traits: ["Healing", "Manipulate", "Vitality"],
    description: "Heals living or Basic Fortitude vitality damage to undead.",
  },
  harm: {
    name: "Harm",
    actions: "1 to 3",
    area: { shape: "emanation", sizeFt: 30 },
    variants: [
      { label: "1A · Touch", actions: "1", damageNote: "1d8/rank" },
      { label: "2A · 30ft (+8/rank)", actions: "2", damageNote: "1d8+8/rank" },
      {
        label: "3A · 30ft Emanation",
        actions: "3",
        area: { shape: "emanation", sizeFt: 30 },
        damageNote: "1d8/rank",
      },
    ],
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "1d8",
    heightenStep: 1,
    heightenDice: "1d8",
    damageType: "void",
    traits: ["Manipulate", "Void"],
    description: "Void damage (Basic Fortitude) to living or heals undead.",
  },

  // === Monk & Focus Spells (incl. Qi / Ki / Student of Perfection) ===
  "qi blast": {
    name: "Qi Blast",
    actions: "1 to 3",
    area: { shape: "cone", sizeFt: 15 },
    variants: [
      {
        label: "1A · 15-ft Cone",
        actions: "1",
        area: { shape: "cone", sizeFt: 15 },
        damageNote: "2d6 (+1d6/rank >3)",
      },
      {
        label: "2A · 30-ft Cone",
        actions: "2",
        area: { shape: "cone", sizeFt: 30 },
        damageNote: "3d6 (+2d6/rank >3)",
      },
      {
        label: "3A · 60-ft Cone",
        actions: "3",
        area: { shape: "cone", sizeFt: 60 },
        damageNote: "4d6 (+3d6/rank >3)",
      },
    ],
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 3,
    baseDice: "2d6",
    heightenStep: 1,
    heightenDice: "1d6",
    damageType: "force",
    traits: ["Concentrate", "Focus", "Force", "Manipulate", "Monk"],
    description:
      "1A=15ft, 2A=30ft, 3A=60ft cone · Basic Fortitude · Fail pushes 5ft (Crit Fail 10ft).",
  },
  "ki blast": {
    name: "Ki Blast",
    actions: "1 to 3",
    area: { shape: "cone", sizeFt: 15 },
    variants: [
      {
        label: "1A · 15-ft Cone",
        actions: "1",
        area: { shape: "cone", sizeFt: 15 },
        damageNote: "2d6 (+1d6/rank >3)",
      },
      {
        label: "2A · 30-ft Cone",
        actions: "2",
        area: { shape: "cone", sizeFt: 30 },
        damageNote: "3d6 (+2d6/rank >3)",
      },
      {
        label: "3A · 60-ft Cone",
        actions: "3",
        area: { shape: "cone", sizeFt: 60 },
        damageNote: "4d6 (+3d6/rank >3)",
      },
    ],
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 3,
    baseDice: "2d6",
    heightenStep: 1,
    heightenDice: "1d6",
    damageType: "force",
    traits: ["Concentrate", "Focus", "Force", "Manipulate", "Monk"],
    description:
      "Legacy name for Qi Blast · 1A=15ft, 2A=30ft, 3A=60ft cone · Basic Fortitude + push.",
  },
  "ki strike": {
    name: "Ki Strike",
    actions: "1",
    save: "None",
    baseRank: 1,
    baseDice: "1d6",
    heightenStep: 2,
    heightenDice: "1d6",
    damageType: "force",
    traits: ["Concentrate", "Focus", "Monk"],
    description:
      "Make an unarmed Strike or Flurry of Blows with +1 status to hit and +1d6 extra damage (+1d6 at R5/R9).",
  },
  "inner upheaval": {
    name: "Inner Upheaval",
    actions: "1",
    save: "None",
    baseRank: 1,
    baseDice: "1d6",
    heightenStep: 2,
    heightenDice: "1d6",
    damageType: "force",
    traits: ["Concentrate", "Focus", "Monk"],
    description:
      "Remaster Ki Strike · Unarmed Strike / Flurry with +1 status to hit & extra force/vitality/void damage.",
  },
  "qi rush": {
    name: "Qi Rush",
    actions: "1",
    save: "None",
    baseRank: 1,
    damageType: "status",
    traits: ["Concentrate", "Focus", "Monk"],
    description:
      "Stride twice or Step twice; become Concealed until the start of your next turn.",
  },
  "ki rush": {
    name: "Ki Rush",
    actions: "1",
    save: "None",
    baseRank: 1,
    damageType: "status",
    traits: ["Concentrate", "Focus", "Monk"],
    description:
      "Legacy name for Qi Rush · Stride/Step twice and gain Concealed.",
  },
  "untwisting iron buffer": {
    name: "Untwisting Iron Buffer",
    actions: "1",
    save: "None",
    baseRank: 3,
    damageType: "status",
    traits: ["Concentrate", "Earth", "Focus", "Uncommon"],
    description:
      "Gain 15 temp HP (+5/rank >3) for 1 min; while active, resistance to physical damage.",
  },
  "lay on hands": {
    name: "Lay on Hands",
    actions: "1",
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 1,
    damageType: "vitality",
    traits: ["Focus", "Healing", "Manipulate", "Vitality"],
    description: "Touch · Heals 6 HP/rank (+2 AC 1 rd) or 1d6/rank vitality vs undead.",
  },
  "tempest surge": {
    name: "Tempest Surge",
    actions: "2",
    save: "Reflex",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "1d12",
    heightenStep: 1,
    heightenDice: "1d12",
    damageType: "electricity",
    traits: ["Air", "Concentrate", "Electricity", "Focus", "Manipulate"],
    conditionsByDegree: {
      fail: ["Clumsy 2 (1 rd)"],
      crit_fail: ["Clumsy 2 (1 rd)"],
    },
    persistentDamageByDegree: {
      fail: [{ formula: "1d4", damageType: "Electricity", flatCheckDc: 15 }],
      crit_fail: [{ formula: "2d4", damageType: "Electricity", flatCheckDc: 15 }],
    },
    description: "30-ft range · 1 target · Basic Reflex + Clumsy 2 & persistent electricity on fail.",
  },

  // === Popular Combat AoEs, Lines, Cones & Cantrips ===
  "chilling spray": {
    name: "Chilling Spray",
    actions: "2",
    area: { shape: "cone", sizeFt: 15 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "2d4",
    heightenStep: 1,
    heightenDice: "2d4",
    damageType: "cold",
    traits: ["Cold", "Concentrate", "Manipulate"],
    conditionsByDegree: {
      fail: ["Speed -5 ft (2 rds)"],
      crit_fail: ["Speed -10 ft (2 rds)"],
    },
    description: "15-ft cone · Basic Reflex · Fail: -5ft Speed (Crit Fail -10ft) for 2 rounds.",
  },
  "grim tendrils": {
    name: "Grim Tendrils",
    actions: "2",
    area: { shape: "line", sizeFt: 30 },
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "2d4",
    heightenStep: 1,
    heightenDice: "2d4",
    damageType: "void",
    traits: ["Concentrate", "Manipulate", "Void"],
    persistentDamageByDegree: {
      fail: [{ formula: "1", damageType: "Bleed", flatCheckDc: 15 }],
      crit_fail: [{ formula: "2", damageType: "Bleed", flatCheckDc: 15 }],
    },
    description: "30-ft line · Basic Fortitude · Fail adds persistent bleed.",
  },
  "inner radiance torrent": {
    name: "Inner Radiance Torrent",
    actions: "2",
    area: { shape: "line", sizeFt: 60 },
    variants: [
      { label: "2A · 60-ft Line", actions: "2", area: { shape: "line", sizeFt: 60 }, damageNote: "4d4" },
      { label: "2-Round · 120-ft Line", actions: "3", area: { shape: "line", sizeFt: 120 }, damageNote: "8d4" },
    ],
    save: "Reflex",
    isBasicSave: true,
    baseRank: 2,
    baseDice: "4d4",
    heightenStep: 1,
    heightenDice: "2d4",
    damageType: "force",
    traits: ["Concentrate", "Force", "Light", "Manipulate"],
    conditionsByDegree: {
      crit_fail: ["Blinded (1 rd)"],
    },
    description: "60-ft (or 120-ft charged) line of force · Basic Reflex + Blinded on crit fail.",
  },
  "noise blast": {
    name: "Noise Blast",
    actions: "2",
    area: { shape: "burst", sizeFt: 10 },
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 2,
    baseDice: "2d10",
    heightenStep: 1,
    heightenDice: "1d10",
    damageType: "sonic",
    traits: ["Concentrate", "Manipulate", "Sonic"],
    conditionsByDegree: {
      fail: ["Deafened (10 rds)"],
      crit_fail: ["Deafened (10 rds)", "Stunned 1"],
    },
    description: "30-ft range · 10-ft burst · Basic Fortitude + Deafened/Stunned on fail.",
  },
  "sound burst": {
    name: "Sound Burst",
    actions: "2",
    area: { shape: "burst", sizeFt: 10 },
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 2,
    baseDice: "2d10",
    heightenStep: 1,
    heightenDice: "1d10",
    damageType: "sonic",
    traits: ["Concentrate", "Manipulate", "Sonic"],
    conditionsByDegree: {
      fail: ["Deafened (10 rds)"],
      crit_fail: ["Deafened (10 rds)", "Stunned 1"],
    },
    description: "Legacy name for Noise Blast · 10-ft burst · Basic Fortitude.",
  },
  "divine wrath": {
    name: "Divine Wrath",
    actions: "2",
    area: { shape: "burst", sizeFt: 20 },
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 4,
    baseDice: "4d10",
    heightenStep: 1,
    heightenDice: "1d10",
    damageType: "spirit",
    traits: ["Concentrate", "Manipulate", "Sanctified", "Spirit"],
    conditionsByDegree: {
      fail: ["Sickened 1"],
      crit_fail: ["Sickened 2", "Slowed 1 (1 rd)"],
    },
    description: "120-ft range · 20-ft burst · Basic Fortitude + Sickened on fail.",
  },
  "howling blizzard": {
    name: "Howling Blizzard",
    actions: "2 to 3",
    area: { shape: "cone", sizeFt: 60 },
    variants: [
      { label: "2A · 60-ft Cone", actions: "2", area: { shape: "cone", sizeFt: 60 } },
      { label: "3A · 30-ft Burst", actions: "3", area: { shape: "burst", sizeFt: 30 } },
    ],
    save: "Reflex",
    isBasicSave: true,
    baseRank: 5,
    baseDice: "10d6",
    heightenStep: 1,
    heightenDice: "2d6",
    damageType: "cold",
    traits: ["Air", "Cold", "Concentrate", "Manipulate"],
    description: "60-ft cone or 30-ft burst · Basic Reflex + difficult terrain.",
  },
  "eclipse burst": {
    name: "Eclipse Burst",
    actions: "2",
    area: { shape: "burst", sizeFt: 60 },
    save: "Reflex",
    isBasicSave: true,
    baseRank: 7,
    baseDice: "8d10",
    heightenStep: 1,
    heightenDice: "1d10",
    damageType: "cold",
    traits: ["Cold", "Concentrate", "Darkness", "Manipulate", "Void"],
    description: "500-ft range · 60-ft burst · 8d10 cold + 8d4 void vs living · Basic Reflex.",
  },
  "chain lightning": {
    name: "Chain Lightning",
    actions: "2",
    save: "Reflex",
    isBasicSave: true,
    baseRank: 6,
    baseDice: "8d12",
    heightenStep: 1,
    heightenDice: "1d12",
    damageType: "electricity",
    traits: ["Concentrate", "Electricity", "Manipulate"],
    description: "500-ft range · Jumps 30 ft between targets until a target critically succeeds.",
  },
  grease: {
    name: "Grease",
    actions: "2",
    area: { shape: "burst", sizeFt: 5 },
    save: "Reflex",
    baseRank: 1,
    damageType: "status",
    traits: ["Concentrate", "Manipulate"],
    conditionsByDegree: {
      fail: ["Prone"],
      crit_fail: ["Prone"],
    },
    description: "30-ft range · 4 contiguous 5-ft squares · Reflex or fall Prone.",
  },
  web: {
    name: "Web",
    actions: "2",
    area: { shape: "burst", sizeFt: 10 },
    save: "Reflex",
    baseRank: 2,
    damageType: "status",
    traits: ["Concentrate", "Manipulate"],
    conditionsByDegree: {
      fail: ["Immobilized"],
      crit_fail: ["Restrained"],
    },
    description: "30-ft range · 10-ft burst · Difficult terrain + Immobilized on fail.",
  },
  mist: {
    name: "Mist",
    actions: "2",
    area: { shape: "burst", sizeFt: 20 },
    save: "None",
    baseRank: 2,
    damageType: "status",
    traits: ["Concentrate", "Manipulate", "Water"],
    description: "120-ft range · 20-ft burst · All creatures within are Concealed.",
  },
  slow: {
    name: "Slow",
    actions: "2",
    save: "Fortitude",
    baseRank: 3,
    damageType: "status",
    traits: ["Concentrate", "Manipulate"],
    conditionsByDegree: {
      success: ["Slowed 1 (1 rd)"],
      fail: ["Slowed 1 (10 rds)"],
      crit_fail: ["Slowed 2 (10 rds)"],
    },
    description: "30-ft range · 1 target (10 at Rank 6) · Fortitude: Slowed 1 / 2.",
  },
  "force barrage": {
    name: "Force Barrage",
    actions: "1 to 3",
    save: "None",
    baseRank: 1,
    baseDice: "1d4+1",
    damageType: "force",
    traits: ["Concentrate", "Force", "Manipulate"],
    description: "120-ft range · Auto-hit force shards (1 per action, +1 shard every +2 ranks).",
  },
  ignition: {
    name: "Ignition",
    actions: "2",
    save: "Spell Attack",
    baseRank: 1,
    baseDice: "2d4",
    heightenStep: 1,
    heightenDice: "1d4",
    damageType: "fire",
    traits: ["Attack", "Cantrip", "Concentrate", "Fire", "Manipulate"],
    persistentDamageByDegree: {
      crit_success: [{ formula: "1d4", damageType: "Fire", flatCheckDc: 15 }],
    },
    description: "30-ft ranged (d4) or melee (d6) spell attack + persistent fire on crit.",
  },
  "ray of frost": {
    name: "Ray of Frost",
    actions: "2",
    save: "Spell Attack",
    baseRank: 1,
    baseDice: "2d4",
    heightenStep: 1,
    heightenDice: "1d4",
    damageType: "cold",
    traits: ["Attack", "Cantrip", "Cold", "Concentrate", "Manipulate"],
    conditionsByDegree: {
      crit_success: ["Speed -10 ft (1 rd)"],
    },
    description: "120-ft ranged spell attack · Crit imposes -10ft Speed.",
  },
  frostbite: {
    name: "Frostbite",
    actions: "2",
    save: "Fortitude",
    isBasicSave: true,
    baseRank: 1,
    baseDice: "2d4",
    heightenStep: 1,
    heightenDice: "1d4",
    damageType: "cold",
    traits: ["Cantrip", "Cold", "Concentrate", "Manipulate"],
    conditionsByDegree: {
      crit_fail: ["Weakness 1 Bludgeoning (1 rd)"],
    },
    description: "60-ft range · 1 target · Basic Fortitude + Weakness 1 bludgeoning on crit fail.",
  },
  "telekinetic projectile": {
    name: "Telekinetic Projectile",
    actions: "2",
    save: "Spell Attack",
    baseRank: 1,
    baseDice: "2d6",
    heightenStep: 1,
    heightenDice: "1d6",
    damageType: "bludgeoning",
    traits: ["Attack", "Cantrip", "Concentrate", "Manipulate"],
    description: "30-ft ranged spell attack · B/P/S damage.",
  },
  "hydraulic push": {
    name: "Hydraulic Push",
    actions: "2",
    save: "Spell Attack",
    baseRank: 1,
    baseDice: "3d6",
    heightenStep: 1,
    heightenDice: "2d6",
    damageType: "bludgeoning",
    traits: ["Attack", "Concentrate", "Manipulate", "Water"],
    description: "60-ft ranged spell attack · Pushes target 5 ft (10 ft on crit).",
  },
  "gouging claw": {
    name: "Gouging Claw",
    actions: "2",
    save: "Spell Attack",
    baseRank: 1,
    baseDice: "2d6",
    heightenStep: 1,
    heightenDice: "1d6",
    damageType: "slashing",
    traits: ["Attack", "Cantrip", "Concentrate", "Manipulate", "Morph"],
    persistentDamageByDegree: {
      crit_success: [{ formula: "1d4", damageType: "Bleed", flatCheckDc: 15 }],
    },
    description: "Touch melee spell attack · Adds persistent bleed on crit.",
  },
  shield: {
    name: "Shield",
    actions: "1",
    save: "None",
    baseRank: 1,
    damageType: "force",
    traits: ["Cantrip", "Concentrate", "Force"],
    description: "+1 circumstance bonus to AC until start of next turn; can Shield Block.",
  },
};

// Runtime caches: user IndexedDB custom spells (highest priority) + remote Supabase AoN catalog
const customSpellCache = new Map<string, SpellDictEntry>();
const remoteAonSpellCache = new Map<string, SpellDictEntry>();

export function hydrateCustomSpellDict(entries: StoredSpellMetadata[]): void {
  customSpellCache.clear();
  for (const entry of entries) {
    customSpellCache.set(entry.spellKey, { ...entry, isCustom: true });
  }
}

export function hydrateRemoteAonSpells(
  entries: Array<{ spellKey: string; entry: SpellDictEntry }>
): void {
  remoteAonSpellCache.clear();
  for (const { spellKey, entry } of entries) {
    remoteAonSpellCache.set(spellKey, entry);
  }
}

export function upsertCustomSpellInCache(entry: StoredSpellMetadata): void {
  customSpellCache.set(entry.spellKey, { ...entry, isCustom: true });
}

export function normalizeSpellKey(spellName: string): string {
  return spellName
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function lookupSpellMetadata(spellName: string): SpellDictEntry | null {
  const key = normalizeSpellKey(spellName);
  if (!key) return null;
  return (
    customSpellCache.get(key) ??
    remoteAonSpellCache.get(key) ??
    PF2E_SPELL_DICT[key] ??
    null
  );
}

export function getAllKnownSpellNames(): string[] {
  const names = new Set<string>();
  for (const [key, entry] of Object.entries(PF2E_SPELL_DICT)) {
    names.add(entry.name ?? key);
  }
  for (const [key, entry] of remoteAonSpellCache.entries()) {
    names.add(entry.name ?? key);
  }
  for (const [key, entry] of customSpellCache.entries()) {
    names.add(entry.name ?? key);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/**
 * Formats expected dice at a given spell rank when baseDice & heightenDice are known.
 */
export function formatHeightenedDamage(
  entry: SpellDictEntry,
  castRank?: number
): string | null {
  if (!entry.baseDice) return null;
  if (
    !castRank ||
    !entry.baseRank ||
    !entry.heightenDice ||
    castRank <= entry.baseRank
  ) {
    return `${entry.baseDice}${entry.damageType ? ` ${entry.damageType}` : ""}`;
  }

  const step = entry.heightenStep ?? 1;
  const increments = Math.floor((castRank - entry.baseRank) / step);
  if (increments <= 0) {
    return `${entry.baseDice}${entry.damageType ? ` ${entry.damageType}` : ""}`;
  }

  const baseMatch = /^(\d+)d(\d+)$/i.exec(entry.baseDice.trim());
  const hMatch = /^(\d+)d(\d+)$/i.exec(entry.heightenDice.trim());
  if (baseMatch && hMatch && baseMatch[2] === hMatch[2]) {
    const totalCount = Number(baseMatch[1]) + increments * Number(hMatch[1]);
    return `${totalCount}d${baseMatch[2]}${entry.damageType ? ` ${entry.damageType}` : ""}`;
  }

  return `${entry.baseDice} + ${increments}×${entry.heightenDice}${entry.damageType ? ` ${entry.damageType}` : ""}`;
}

export function getAonSpellSearchUrl(spellName: string): string {
  return `https://2e.aonprd.com/Search.aspx?q=${encodeURIComponent(spellName.trim())}`;
}

export const COMMON_DAMAGE_TYPES = [
  "fire",
  "cold",
  "electricity",
  "acid",
  "sonic",
  "force",
  "mental",
  "poison",
  "spirit",
  "vitality",
  "void",
  "bludgeoning",
  "piercing",
  "slashing",
  "status",
] as const;
