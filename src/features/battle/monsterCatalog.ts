import type {
  CreatureSize,
  MonsterAbilityEntry,
  MonsterAttackEntry,
  MonsterSpellEntry,
  MonsterTemplate,
} from "../../core/types";

export function slugifyMonsterName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "custom-monster";
}

export function sizeToGridDimensions(size: CreatureSize): {
  width: number;
  height: number;
} {
  switch (size) {
    case "large":
      return { width: 2, height: 2 };
    case "huge":
      return { width: 3, height: 3 };
    case "gargantuan":
      return { width: 4, height: 4 };
    default:
      return { width: 1, height: 1 };
  }
}

export function normalizeCreatureSize(raw: unknown): CreatureSize {
  const s = String(raw ?? "medium").trim().toLowerCase();
  if (s === "tiny") return "tiny";
  if (s === "sm" || s === "small") return "small";
  if (s === "lg" || s === "large") return "large";
  if (s === "huge") return "huge";
  if (s === "grg" || s === "gargantuan") return "gargantuan";
  return "medium";
}

export const BUILTIN_MONSTER_TEMPLATES: MonsterTemplate[] = [
  {
    id: "builtin-goblin-warrior",
    slug: "goblin-warrior",
    name: "Goblin Warrior",
    level: -1,
    size: "small",
    traits: ["Goblin", "Humanoid"],
    ac: 16,
    maxHp: 6,
    fortitude: 5,
    reflex: 7,
    will: 3,
    perception: 2,
    speed: "25 ft",
    attacks: [
      {
        id: "dogslicer",
        name: "Dogslicer",
        attackBonus: 8,
        damageFormula: "1d6",
        damageType: "S",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "backstabber", "finesse"],
      },
      {
        id: "shortbow",
        name: "Shortbow",
        attackBonus: 8,
        damageFormula: "1d6",
        damageType: "P",
        isRanged: true,
        isAgile: false,
        traits: ["deadly d10", "range 60 ft"],
      },
    ],
    abilities: [
      {
        name: "Goblin Scuttle",
        actions: "R",
        description: "Trigger: A goblin ally ends a move action adjacent. Steps 5 ft.",
      },
    ],
    visualNotes: "Scrappy green-skinned goblin in patchwork leather clutching a notched dogslicer.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3022",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-goblin-pyro",
    slug: "goblin-pyro",
    name: "Goblin Pyro",
    level: 1,
    size: "small",
    traits: ["Goblin", "Humanoid"],
    ac: 18,
    maxHp: 24,
    fortitude: 5,
    reflex: 8,
    will: 6,
    perception: 4,
    speed: "25 ft",
    attacks: [
      {
        id: "torch",
        name: "Torch",
        attackBonus: 10,
        damageFormula: "1d4+1",
        damageType: "B",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "finesse"],
        effectNote: "plus 1 fire",
      },
    ],
    spellDc: 17,
    spellAttack: 9,
    spells: [
      {
        name: "Breathe Fire",
        rank: 1,
        usesPerDay: 2,
        notes: "15-ft cone, 2d6 fire, Basic Reflex DC 17",
      },
      {
        name: "Ignition",
        rank: 0,
        notes: "Spell attack +9, 2d4 fire",
      },
    ],
    abilities: [
      {
        name: "Goblin Scuttle",
        actions: "R",
        description: "Trigger: A goblin ally ends a move action adjacent. Steps 5 ft.",
      },
    ],
    visualNotes: "Manic goblin draped in soot-stained rags waving a roaring pitch torch.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3024",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-goblin-commando",
    slug: "goblin-commando",
    name: "Goblin Commando",
    level: 1,
    size: "small",
    traits: ["Goblin", "Humanoid"],
    ac: 17,
    maxHp: 18,
    fortitude: 6,
    reflex: 8,
    will: 5,
    perception: 5,
    speed: "25 ft",
    attacks: [
      {
        id: "horsechopper",
        name: "Horsechopper",
        attackBonus: 8,
        damageFormula: "1d8+2",
        damageType: "S",
        isRanged: false,
        isAgile: false,
        traits: ["reach 10 ft", "trip", "versatile P"],
      },
      {
        id: "shortbow",
        name: "Shortbow",
        attackBonus: 9,
        damageFormula: "1d6",
        damageType: "P",
        isRanged: true,
        isAgile: false,
        traits: ["deadly d10", "range 60 ft"],
      },
    ],
    abilities: [
      {
        name: "Goblin Scuttle",
        actions: "R",
        description: "Steps 5 ft when a goblin ally ends a move adjacent.",
      },
    ],
    visualNotes: "Scarred goblin raider in studded hide hoisting a hooked horsechopper.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3023",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-skeleton-guard",
    slug: "skeleton-guard",
    name: "Skeleton Guard",
    level: -1,
    size: "medium",
    traits: ["Mindless", "Skeleton", "Undead"],
    ac: 16,
    maxHp: 4,
    fortitude: 2,
    reflex: 8,
    will: 2,
    perception: 2,
    speed: "25 ft",
    immunities: ["death effects", "disease", "mental", "paralyzed", "poison", "unconscious"],
    resistances: ["cold 5", "electricity 5", "fire 5", "piercing 5", "slashing 5"],
    attacks: [
      {
        id: "scimitar",
        name: "Scimitar",
        attackBonus: 6,
        damageFormula: "1d6+2",
        damageType: "S",
        isRanged: false,
        isAgile: false,
        traits: ["forceful", "sweep"],
      },
      {
        id: "claw",
        name: "Claw",
        attackBonus: 6,
        damageFormula: "1d4+2",
        damageType: "S",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "finesse"],
      },
      {
        id: "shortbow",
        name: "Shortbow",
        attackBonus: 6,
        damageFormula: "1d6",
        damageType: "P",
        isRanged: true,
        isAgile: false,
        traits: ["deadly d10"],
      },
    ],
    abilities: [
      {
        name: "Collapse",
        actions: "R",
        description: "Trigger: Takes a critical hit. Collapses into a pile of bones.",
      },
    ],
    visualNotes: "Rattling bleached skeleton clad in rusted mail wielding a chipped scimitar.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3193",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-zombie-shambler",
    slug: "zombie-shambler",
    name: "Zombie Shambler",
    level: -1,
    size: "medium",
    traits: ["Mindless", "Undead", "Zombie"],
    ac: 12,
    maxHp: 20,
    fortitude: 6,
    reflex: 0,
    will: 2,
    perception: 0,
    speed: "25 ft",
    immunities: ["death effects", "disease", "mental", "paralyzed", "poison", "unconscious"],
    weaknesses: ["vitality 5", "slashing 5"],
    attacks: [
      {
        id: "fist",
        name: "Fist",
        attackBonus: 7,
        damageFormula: "1d6+3",
        damageType: "B",
        isRanged: false,
        isAgile: false,
        traits: [],
        effectNote: "plus Grab",
      },
      {
        id: "jaws",
        name: "Jaws",
        attackBonus: 7,
        damageFormula: "1d8+3",
        damageType: "P",
        isRanged: false,
        isAgile: false,
        traits: [],
        effectNote: "only against grabbed target",
      },
    ],
    abilities: [
      {
        name: "Slow",
        actions: "Passive",
        description: "Permanently slowed 1 (2 actions per turn) and cannot use reactions.",
      },
    ],
    visualNotes: "Lurching grey corpse in torn burial shrouds grasping with rotting hands.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3249",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-giant-rat",
    slug: "giant-rat",
    name: "Giant Rat",
    level: -1,
    size: "small",
    traits: ["Animal"],
    ac: 15,
    maxHp: 8,
    fortitude: 6,
    reflex: 7,
    will: 3,
    perception: 5,
    speed: "30 ft, climb 10 ft",
    attacks: [
      {
        id: "jaws",
        name: "Jaws",
        attackBonus: 7,
        damageFormula: "1d6+1",
        damageType: "P",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "finesse"],
        effectNote: "plus filth fever",
      },
    ],
    abilities: [
      {
        name: "Filth Fever",
        actions: "Passive",
        description: "Fortitude DC 14 disease on Jaws hit.",
      },
    ],
    visualNotes: "Hunchbacked sewer rat the size of a hound with yellow incisors.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3161",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-kobold-scout",
    slug: "kobold-scout",
    name: "Kobold Scout",
    level: 1,
    size: "small",
    traits: ["Humanoid", "Kobold"],
    ac: 18,
    maxHp: 16,
    fortitude: 4,
    reflex: 9,
    will: 6,
    perception: 8,
    speed: "25 ft",
    attacks: [
      {
        id: "shortsword",
        name: "Shortsword",
        attackBonus: 9,
        damageFormula: "1d6+1",
        damageType: "P",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "finesse", "versatile S"],
      },
      {
        id: "crossbow",
        name: "Crossbow",
        attackBonus: 9,
        damageFormula: "1d8",
        damageType: "P",
        isRanged: true,
        isAgile: false,
        traits: ["range 120 ft"],
      },
    ],
    abilities: [
      {
        name: "Sneak Attack",
        actions: "Passive",
        description: "Deals an extra 1d6 precision damage to off-guard creatures.",
      },
      {
        name: "Hurried Retreat",
        actions: "1",
        description: "Strides up to Speed +5 ft away from adjacent enemies.",
      },
    ],
    visualNotes: "Wiry crimson-scaled kobold peering from behind cover with a loaded crossbow.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3089",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-bandit",
    slug: "bandit",
    name: "Bandit",
    level: 2,
    size: "medium",
    traits: ["Human", "Humanoid"],
    ac: 18,
    maxHp: 30,
    fortitude: 8,
    reflex: 10,
    will: 6,
    perception: 8,
    speed: "25 ft",
    attacks: [
      {
        id: "hatchet",
        name: "Hatchet",
        attackBonus: 10,
        damageFormula: "1d6+4",
        damageType: "S",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "sweep"],
      },
      {
        id: "sling",
        name: "Sling",
        attackBonus: 10,
        damageFormula: "1d6+2",
        damageType: "B",
        isRanged: true,
        isAgile: false,
        traits: ["propulsive", "range 50 ft"],
      },
    ],
    abilities: [
      {
        name: "Ambush",
        actions: "Passive",
        description: "Targets who haven't acted yet in round 1 are off-guard.",
      },
    ],
    visualNotes: "Weathered highwayman in a hooded cloak gripping a scarred hand hatchet.",
    aonUrl: "https://2e.aonprd.com/NPCs.aspx?ID=887",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-orc-brute",
    slug: "orc-brute",
    name: "Orc Brute",
    level: 0,
    size: "medium",
    traits: ["Humanoid", "Orc"],
    ac: 15,
    maxHp: 15,
    fortitude: 7,
    reflex: 4,
    will: 2,
    perception: 5,
    speed: "25 ft",
    attacks: [
      {
        id: "orc-knuckle-dagger",
        name: "Orc Knuckle Dagger",
        attackBonus: 7,
        damageFormula: "1d6+3",
        damageType: "P",
        isRanged: false,
        isAgile: true,
        traits: ["agile", "disarm"],
      },
      {
        id: "javelin",
        name: "Javelin",
        attackBonus: 5,
        damageFormula: "1d6+3",
        damageType: "P",
        isRanged: true,
        isAgile: false,
        traits: ["thrown 30 ft"],
      },
    ],
    abilities: [
      {
        name: "Ferocity",
        actions: "R",
        description: "Trigger: Reduced to 0 HP. Remains at 1 HP and increases Wounded by 1.",
      },
    ],
    visualNotes: "Broad-shouldered orc brawler wrapped in hide armor with iron knuckle daggers.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3117",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-dire-wolf",
    slug: "dire-wolf",
    name: "Dire Wolf",
    level: 3,
    size: "large",
    traits: ["Animal"],
    ac: 19,
    maxHp: 46,
    fortitude: 11,
    reflex: 10,
    will: 6,
    perception: 10,
    speed: "35 ft",
    attacks: [
      {
        id: "jaws",
        name: "Jaws",
        attackBonus: 12,
        damageFormula: "1d10+5",
        damageType: "P",
        isRanged: false,
        isAgile: false,
        traits: [],
        effectNote: "plus Knockdown",
      },
    ],
    abilities: [
      {
        name: "Knockdown",
        actions: "1",
        description: "Automatically trips target hit by Jaws.",
      },
      {
        name: "Pack Attack",
        actions: "Passive",
        description: "Deals +1d4 damage if target is within reach of at least two allies.",
      },
    ],
    visualNotes: "Massive frost-grey timber wolf with amber eyes and bristling shoulders.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3241",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-ogre-warrior",
    slug: "ogre-warrior",
    name: "Ogre Warrior",
    level: 3,
    size: "large",
    traits: ["Giant", "Humanoid"],
    ac: 17,
    maxHp: 50,
    fortitude: 12,
    reflex: 6,
    will: 5,
    perception: 5,
    speed: "25 ft",
    attacks: [
      {
        id: "ogre-hook",
        name: "Ogre Hook",
        attackBonus: 12,
        damageFormula: "1d10+7",
        damageType: "P",
        isRanged: false,
        isAgile: false,
        traits: ["deadly d10", "reach 10 ft", "trip"],
      },
      {
        id: "javelin",
        name: "Javelin",
        attackBonus: 6,
        damageFormula: "1d6+7",
        damageType: "P",
        isRanged: true,
        isAgile: false,
        traits: ["thrown 30 ft"],
      },
    ],
    abilities: [
      {
        name: "Tantrum",
        actions: "1",
        description: "If last Strike missed, lashes out for +2 damage but becomes off-guard.",
      },
    ],
    visualNotes: "Towering hulking ogre dragging a heavy iron hooked pick across the stone floor.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3113",
    source: "supabase",
    updatedAt: 1,
  },
  {
    id: "builtin-owlbear",
    slug: "owlbear",
    name: "Owlbear",
    level: 4,
    size: "large",
    traits: ["Animal"],
    ac: 21,
    maxHp: 70,
    fortitude: 13,
    reflex: 9,
    will: 9,
    perception: 12,
    speed: "25 ft",
    attacks: [
      {
        id: "talon",
        name: "Talon",
        attackBonus: 14,
        damageFormula: "1d10+6",
        damageType: "S",
        isRanged: false,
        isAgile: true,
        traits: ["agile"],
        effectNote: "plus Grab",
      },
      {
        id: "beak",
        name: "Beak",
        attackBonus: 14,
        damageFormula: "1d12+6",
        damageType: "P",
        isRanged: false,
        isAgile: false,
        traits: [],
      },
    ],
    abilities: [
      {
        name: "Bloodcurdling Screech",
        actions: "1",
        description: "80-ft aura: DC 20 Will save or Frightened 1 (Frightened 2 on crit fail).",
      },
      {
        name: "Gnaw",
        actions: "1",
        description: "1d12+6 piercing to a grabbed creature + Fort DC 22 or Sickened 1.",
      },
    ],
    visualNotes: "Ferocious feathered bear-beast with a razor owl beak and curved talons.",
    aonUrl: "https://2e.aonprd.com/Monsters.aspx?ID=3121",
    source: "supabase",
    updatedAt: 1,
  },
];

let remoteBestiaryMonsters: MonsterTemplate[] = [];

export function hydrateRemoteBestiary(monsters: MonsterTemplate[]): void {
  remoteBestiaryMonsters = monsters;
}

export function getBestiaryTemplates(): MonsterTemplate[] {
  const bySlug = new Map<string, MonsterTemplate>();
  for (const m of BUILTIN_MONSTER_TEMPLATES) {
    bySlug.set(m.slug, m);
  }
  for (const m of remoteBestiaryMonsters) {
    bySlug.set(m.slug, m);
  }
  return Array.from(bySlug.values()).sort(
    (a, b) => a.level - b.level || a.name.localeCompare(b.name)
  );
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shortDamageType(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower.startsWith("slash")) return "S";
  if (lower.startsWith("pierc")) return "P";
  if (lower.startsWith("bludg")) return "B";
  return raw.trim() || "B";
}

function safeInt(value: unknown, fallback: number): number {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function mapActionValue(actionType: unknown, actionsCount: unknown): string {
  const t = String(actionType ?? "").toLowerCase();
  if (t === "reaction" || t === "r") return "R";
  if (t === "free" || t === "f") return "F";
  if (t === "passive") return "Passive";
  const count = safeInt(actionsCount, 1);
  return String(Math.max(1, Math.min(3, count)));
}

/**
 * Parses either a Foundry VTT PF2e NPC JSON export or a PF2e Monster Tool JSON export
 * into a clean MonsterTemplate.
 */
export function parseImportedMonsterJson(rawText: string): MonsterTemplate {
  let data: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected a JSON object.");
    }
    data = parsed as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `Invalid JSON: ${err instanceof Error ? err.message : "Unable to parse JSON."}`
    );
  }

  const name = String(data.name ?? "").trim();
  if (!name) {
    throw new Error("Monster JSON is missing a 'name' field.");
  }

  const sys = (data.system as Record<string, unknown> | undefined) ?? undefined;
  const isFoundry = Boolean(sys && typeof sys === "object");

  if (isFoundry && sys) {
    const details = (sys.details as Record<string, unknown>) ?? {};
    const traitsObj = (sys.traits as Record<string, unknown>) ?? {};
    const attrs = (sys.attributes as Record<string, unknown>) ?? {};
    const saves = (sys.saves as Record<string, unknown>) ?? {};
    const perc = (sys.perception as Record<string, unknown>) ?? {};

    const level = safeInt(
      (details.level as Record<string, unknown> | undefined)?.value ?? details.level,
      0
    );
    const size = normalizeCreatureSize(
      (traitsObj.size as Record<string, unknown> | undefined)?.value ?? traitsObj.size
    );
    const traits = Array.isArray(traitsObj.value)
      ? traitsObj.value.map((t) => String(t))
      : [];

    const ac = safeInt(
      (attrs.ac as Record<string, unknown> | undefined)?.value ?? attrs.ac,
      15
    );
    const hpObj = (attrs.hp as Record<string, unknown>) ?? {};
    const maxHp = Math.max(1, safeInt(hpObj.max ?? hpObj.value, 15));
    const fortitude = safeInt(
      (saves.fortitude as Record<string, unknown> | undefined)?.value,
      0
    );
    const reflex = safeInt(
      (saves.reflex as Record<string, unknown> | undefined)?.value,
      0
    );
    const will = safeInt(
      (saves.will as Record<string, unknown> | undefined)?.value,
      0
    );
    const perception = safeInt(perc.mod ?? perc.value, 0);

    const speedObj = (attrs.speed as Record<string, unknown>) ?? {};
    const speedVal = safeInt(speedObj.value, 25);
    const speed = `${speedVal} ft`;

    const immunities = Array.isArray(attrs.immunities)
      ? attrs.immunities
          .map((x) =>
            typeof x === "string"
              ? x
              : String((x as Record<string, unknown>)?.type ?? "")
          )
          .filter(Boolean)
      : [];
    const resistances = Array.isArray(attrs.resistances)
      ? attrs.resistances
          .map((x) => {
            if (typeof x === "string") return x;
            const o = x as Record<string, unknown>;
            return o.type ? `${o.type} ${o.value ?? ""}`.trim() : "";
          })
          .filter(Boolean)
      : [];
    const weaknesses = Array.isArray(attrs.weaknesses)
      ? attrs.weaknesses
          .map((x) => {
            if (typeof x === "string") return x;
            const o = x as Record<string, unknown>;
            return o.type ? `${o.type} ${o.value ?? ""}`.trim() : "";
          })
          .filter(Boolean)
      : [];

    const items = Array.isArray(data.items)
      ? (data.items as Array<Record<string, unknown>>)
      : [];

    const attacks: MonsterAttackEntry[] = [];
    const spells: MonsterSpellEntry[] = [];
    const abilities: MonsterAbilityEntry[] = [];
    let spellDc: number | undefined;
    let spellAttack: number | undefined;

    for (const item of items) {
      const itemType = String(item.type ?? "").toLowerCase();
      const itemSys = (item.system as Record<string, unknown>) ?? {};
      const itemName = String(item.name ?? "").trim();
      if (!itemName) continue;

      if (itemType === "melee" || itemType === "ranged") {
        const atkTraitsRaw = (itemSys.traits as Record<string, unknown>)?.value;
        const atkTraits = Array.isArray(atkTraitsRaw)
          ? atkTraitsRaw.map((t) => String(t))
          : [];
        const isRanged =
          itemType === "ranged" ||
          String(itemSys.weaponType ?? "").toLowerCase() === "ranged" ||
          atkTraits.some((t) => /range|thrown/i.test(t));
        const isAgile = atkTraits.some((t) => t.toLowerCase() === "agile");

        const rollsObj = (itemSys.damageRolls as Record<string, Record<string, unknown>>) ?? {};
        const rollList = Object.values(rollsObj);
        const primary = rollList[0];
        const extras = rollList
          .slice(1)
          .map((r) => `plus ${r.damage ?? ""} ${r.damageType ?? ""}`.trim())
          .filter(Boolean);

        attacks.push({
          id: slugifyMonsterName(itemName) + "-" + attacks.length,
          name: itemName,
          attackBonus: safeInt(
            (itemSys.bonus as Record<string, unknown> | undefined)?.value ??
              itemSys.bonus,
            0
          ),
          damageFormula: String(primary?.damage ?? "1d6"),
          damageType: shortDamageType(String(primary?.damageType ?? "B")),
          isRanged,
          isAgile,
          traits: atkTraits,
          effectNote: extras.length > 0 ? extras.join(", ") : undefined,
        });
      } else if (itemType === "spellcastingentry") {
        const sdc = (itemSys.spelldc as Record<string, unknown>) ?? {};
        const dc = safeInt(sdc.dc, 0);
        const atk = safeInt(sdc.value, 0);
        if (dc > 0) spellDc = dc;
        if (atk > 0) spellAttack = atk;
      } else if (itemType === "spell") {
        const rank = safeInt(
          (itemSys.level as Record<string, unknown> | undefined)?.value ??
            itemSys.level,
          1
        );
        spells.push({ name: itemName, rank });
      } else if (itemType === "action") {
        const actionTypeObj = (itemSys.actionType as Record<string, unknown>) ?? {};
        const actionsObj = (itemSys.actions as Record<string, unknown>) ?? {};
        const descObj = (itemSys.description as Record<string, unknown>) ?? {};
        abilities.push({
          name: itemName,
          actions: mapActionValue(actionTypeObj.value, actionsObj.value),
          description: stripHtml(String(descObj.value ?? "")),
        });
      }
    }

    return {
      id: `imp-${slugifyMonsterName(name)}-${Date.now().toString(36)}`,
      slug: slugifyMonsterName(name),
      name,
      level,
      size,
      traits,
      ac,
      maxHp,
      fortitude,
      reflex,
      will,
      perception,
      speed,
      immunities: immunities.length > 0 ? immunities : undefined,
      resistances: resistances.length > 0 ? resistances : undefined,
      weaknesses: weaknesses.length > 0 ? weaknesses : undefined,
      attacks,
      spellDc,
      spellAttack,
      spells: spells.length > 0 ? spells : undefined,
      abilities: abilities.length > 0 ? abilities : undefined,
      source: "imported",
      updatedAt: Date.now(),
    };
  }

  // PF2e Monster Tool / flat JSON shape
  const readVal = (field: unknown, fallback: number): number => {
    if (typeof field === "number" || typeof field === "string") {
      return safeInt(field, fallback);
    }
    if (field && typeof field === "object") {
      const o = field as Record<string, unknown>;
      return safeInt(o.value ?? o.max ?? o.mod, fallback);
    }
    return fallback;
  };

  const level = readVal(data.level, 0);
  const size = normalizeCreatureSize(data.size);
  const ac = readVal(data.ac, 15);
  const maxHp = Math.max(1, readVal(data.hp ?? data.maxHp, 15));
  const fortitude = readVal(data.fortitude ?? data.fort, 0);
  const reflex = readVal(data.reflex ?? data.ref, 0);
  const will = readVal(data.will, 0);
  const perception = readVal(data.perception, 0);
  const speed = typeof data.speed === "string" ? data.speed : "25 ft";

  const rawStrikes = Array.isArray(data.strikes)
    ? data.strikes
    : Array.isArray(data.attacks)
    ? data.attacks
    : [];

  const attacks: MonsterAttackEntry[] = rawStrikes
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
    .map((s, idx) => {
      const atkName = String(s.name ?? `Strike ${idx + 1}`).trim();
      const traitsRaw = s.traits;
      const traits = Array.isArray(traitsRaw)
        ? traitsRaw.map((t) => String(t).trim()).filter(Boolean)
        : typeof traitsRaw === "string"
        ? traitsRaw
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)
        : [];
      const dmgRaw = String(s.damage ?? s.damageFormula ?? "1d6").trim();
      const dmgMatch = dmgRaw.match(/^([0-9d+\-\s]+)\s*(.*)$/i);
      const damageFormula = dmgMatch ? dmgMatch[1].replace(/\s+/g, "") : dmgRaw;
      const damageType = shortDamageType(
        String(s.damageType ?? (dmgMatch?.[2] || "B"))
      );
      const isRanged =
        String(s.type ?? "").toLowerCase() === "ranged" ||
        Boolean(s.isRanged) ||
        traits.some((t) => /range|thrown/i.test(t));
      const isAgile =
        Boolean(s.isAgile) || traits.some((t) => t.toLowerCase() === "agile");

      return {
        id: `${slugifyMonsterName(atkName)}-${idx}`,
        name: atkName,
        attackBonus: readVal(s.attack ?? s.attackBonus ?? s.bonus, 0),
        damageFormula: damageFormula || "1d6",
        damageType,
        isRanged,
        isAgile,
        traits,
        effectNote: s.effect ? String(s.effect) : undefined,
      };
    });

  const flatStringList = (raw: unknown): string[] | undefined => {
    if (!Array.isArray(raw)) return undefined;
    const out = raw
      .map((x) =>
        typeof x === "string"
          ? x.trim()
          : x && typeof x === "object"
          ? `${(x as Record<string, unknown>).type ?? ""} ${
              (x as Record<string, unknown>).value ?? ""
            }`.trim()
          : ""
      )
      .filter(Boolean);
    return out.length > 0 ? out : undefined;
  };

  const flatSpells: MonsterSpellEntry[] | undefined = Array.isArray(data.spells)
    ? data.spells
        .map((s) => {
          if (typeof s === "string") return { name: s.trim(), rank: 1 };
          if (s && typeof s === "object") {
            const o = s as Record<string, unknown>;
            const spName = String(o.name ?? "").trim();
            if (!spName) return null;
            return {
              name: spName,
              rank: readVal(o.rank ?? o.level, 1),
              usesPerDay:
                o.usesPerDay !== undefined ? readVal(o.usesPerDay, 1) : undefined,
              notes: o.notes ? String(o.notes) : undefined,
            };
          }
          return null;
        })
        .filter((x): x is MonsterSpellEntry => Boolean(x))
    : undefined;

  const flatAbilities: MonsterAbilityEntry[] | undefined = Array.isArray(
    data.abilities
  )
    ? data.abilities
        .map((a): MonsterAbilityEntry | null => {
          if (!a || typeof a !== "object") return null;
          const o = a as Record<string, unknown>;
          const abName = String(o.name ?? "").trim();
          if (!abName) return null;
          return {
            name: abName,
            actions: o.actions ? String(o.actions) : undefined,
            description: stripHtml(String(o.description ?? "")),
          };
        })
        .filter((x): x is MonsterAbilityEntry => x !== null)
    : undefined;

  const flatSpellDc =
    data.spellDc !== undefined && data.spellDc !== null && data.spellDc !== ""
      ? readVal(data.spellDc, 0) || undefined
      : undefined;
  const flatSpellAttack =
    data.spellAttack !== undefined &&
    data.spellAttack !== null &&
    data.spellAttack !== ""
      ? readVal(data.spellAttack, 0) || undefined
      : undefined;

  return {
    id: `imp-${slugifyMonsterName(name)}-${Date.now().toString(36)}`,
    slug: slugifyMonsterName(name),
    name,
    level,
    size,
    traits: Array.isArray(data.traits) ? data.traits.map(String) : [],
    ac,
    maxHp,
    fortitude,
    reflex,
    will,
    perception,
    speed,
    immunities: flatStringList(data.immunities),
    resistances: flatStringList(data.resistances),
    weaknesses: flatStringList(data.weaknesses),
    attacks,
    spellDc: flatSpellDc,
    spellAttack: flatSpellAttack,
    spells: flatSpells && flatSpells.length > 0 ? flatSpells : undefined,
    abilities:
      flatAbilities && flatAbilities.length > 0 ? flatAbilities : undefined,
    visualNotes: typeof data.visualNotes === "string" ? data.visualNotes : undefined,
    aonUrl: typeof data.aonUrl === "string" ? data.aonUrl : undefined,
    source: "imported",
    updatedAt: Date.now(),
  };
}
