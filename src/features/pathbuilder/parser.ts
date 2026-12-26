import type {
  CatFallRank,
  CharacterCombatFeats,
  CharacterSheet,
  CharacterSpeeds,
  FocusSpellGroup,
  MovementFeats,
  SheetKind,
  ShieldState,
  SpellCasterEntry,
  SpellRankGroup,
  WeaponEntry,
} from "../../core/types";

interface RawPathbuilderRoot {
  success?: boolean;
  build?: RawPathbuilderBuild;
}

interface RawPathbuilderBuild {
  name?: string;
  class?: string;
  ancestry?: string;
  level?: number;
  abilities?: {
    str?: number;
    dex?: number;
    con?: number;
    int?: number;
    wis?: number;
    cha?: number;
  };
  attributes?: {
    ancestryhp?: number;
    classhp?: number;
    bonushp?: number;
    bonushpPerLevel?: number;
    hp?: number;
    speed?: number;
    speedBonus?: number;
  };
  proficiencies?: Record<string, number>;
  acTotal?: {
    acTotal?: number;
    shieldBonus?: number | null;
  };
  armor?: Array<{
    name?: string;
    display?: string;
    worn?: boolean;
  }>;
  feats?: Array<Array<string | number | boolean | null>>;
  specials?: string[];
  equipmentContainers?: Record<
    string,
    {
      containerName?: string;
      bagOfHolding?: boolean;
      backpack?: boolean;
      augmentations?: boolean;
    }
  >;
  equipment?: Array<Array<string | number | boolean | null>>;
  weapons?: Array<{
    name?: string;
    display?: string;
    die?: string;
    pot?: number;
    str?: string;
    damageType?: string;
    attack?: number;
    damageBonus?: number;
    extraDamage?: string[];
    isRanged?: boolean;
    stowed?: boolean;
    worn?: boolean;
    equipped?: boolean;
    container?: string | null;
    traits?: string[];
  }>;
  spellCasters?: Array<{
    name?: string;
    magicTradition?: string;
    spellcastingType?: string;
    ability?: string;
    proficiency?: number;
    focusPoints?: number;
    perDay?: number[];
    spells?: Array<{ spellLevel?: number; list?: string[] }>;
    prepared?: Array<{ spellLevel?: number; list?: string[] }>;
  }>;
  focusPoints?: number;
  focus?: Record<
    string,
    Record<
      string,
      {
        abilityBonus?: number;
        proficiency?: number;
        itemBonus?: number;
        focusCantrips?: string[];
        focusSpells?: string[];
      }
    >
  >;
  pets?: Array<{
    type?: string;
    name?: string;
    animal?: string;
    mature?: boolean;
    incredible?: boolean;
  }>;
  familiars?: Array<{
    type?: string;
    name?: string;
    abilities?: string[];
  }>;
}

export function parseSpeedsFromBuild(
  build: RawPathbuilderBuild,
  combatFeats: CharacterCombatFeats
): CharacterSpeeds {
  const baseSpeed =
    typeof build.attributes?.speed === "number" && build.attributes.speed > 0
      ? build.attributes.speed
      : 25;
  const bonus =
    typeof build.attributes?.speedBonus === "number"
      ? build.attributes.speedBonus
      : 0;
  const land = Math.max(5, Math.round(baseSpeed + bonus));

  const combinedText = [
    ...(combatFeats.featNames ?? []),
    ...(build.specials ?? []),
  ]
    .join(" | ")
    .toLowerCase();

  const speeds: CharacterSpeeds = { land };
  if (
    combinedText.includes("fledgling flight") ||
    combinedText.includes("full flight") ||
    combinedText.includes("juvenile flight") ||
    combinedText.includes("angelic wings") ||
    combinedText.includes("dragon wings") ||
    combinedText.includes("fly speed")
  ) {
    speeds.fly = land;
  }
  if (combinedText.includes("climb speed")) {
    speeds.climb = land;
  }
  if (combinedText.includes("swim speed")) {
    speeds.swim = land;
  }
  if (combinedText.includes("burrow speed")) {
    speeds.burrow = Math.max(10, Math.floor(land / 2));
  }
  return speeds;
}

export function parseMovementFeatsFromBuild(
  build: RawPathbuilderBuild,
  combatFeats: CharacterCombatFeats
): MovementFeats {
  const lowerFeats = new Set(
    [...(combatFeats.featNames ?? []), ...(build.specials ?? [])].map((f) =>
      f.trim().toLowerCase()
    )
  );
  const has = (needle: string) =>
    Array.from(lowerFeats).some((f) => f.includes(needle));

  let catFall: CatFallRank = "none";
  if (has("cat fall")) {
    const acro = build.proficiencies?.acrobatics ?? 2;
    catFall =
      acro >= 8
        ? "legendary"
        : acro >= 6
        ? "master"
        : acro >= 4
        ? "expert"
        : "trained";
  }

  return {
    quickJump: has("quick jump"),
    powerfulLeap: has("powerful leap"),
    cloudJump: has("cloud jump"),
    combatClimber: has("combat climber"),
    fleet: has("fleet"),
    catFall,
  };
}

/**
 * Parses PF2e creature/monster speed strings such as
 * `"25 feet, fly 40 feet, climb 20 feet, swim 15 feet"` into `CharacterSpeeds`.
 */
export function parseMonsterSpeedString(raw?: string): CharacterSpeeds {
  const text = (raw ?? "").toLowerCase();
  const landMatch = /(?:^|,\s*)(\d+)\s*(?:ft|feet)/.exec(text);
  const flyMatch = /fly\s+(\d+)\s*(?:ft|feet)/.exec(text);
  const climbMatch = /climb\s+(\d+)\s*(?:ft|feet)/.exec(text);
  const swimMatch = /swim\s+(\d+)\s*(?:ft|feet)/.exec(text);
  const burrowMatch = /burrow\s+(\d+)\s*(?:ft|feet)/.exec(text);

  const speeds: CharacterSpeeds = {
    land: landMatch ? Math.max(5, Number(landMatch[1])) : 25,
  };
  if (flyMatch) speeds.fly = Math.max(5, Number(flyMatch[1]));
  if (climbMatch) speeds.climb = Math.max(5, Number(climbMatch[1]));
  if (swimMatch) speeds.swim = Math.max(5, Number(swimMatch[1]));
  if (burrowMatch) speeds.burrow = Math.max(5, Number(burrowMatch[1]));
  return speeds;
}

export function makeCharacterKey(name: string, className: string): string {
  const slug = `${name}-${className}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "unnamed-character";
}

function abilityMod(score: number | undefined): number {
  if (typeof score !== "number" || Number.isNaN(score)) return 0;
  return Math.floor((score - 10) / 2);
}

function getAbilityScore(
  abilities: RawPathbuilderBuild["abilities"],
  code: string | undefined
): number {
  if (!abilities || !code) return 10;
  const key = code.toLowerCase() as keyof NonNullable<RawPathbuilderBuild["abilities"]>;
  return abilities[key] ?? 10;
}

function computeMaxHp(build: RawPathbuilderBuild, level: number): number {
  const attrs = build.attributes;
  if (!attrs) return 10 + level * 8;

  if (typeof attrs.hp === "number" && attrs.hp > 0) {
    return attrs.hp;
  }

  const ancestryHp = attrs.ancestryhp ?? 0;
  const classHp = attrs.classhp ?? 8;
  const bonusHp = attrs.bonushp ?? 0;
  const bonusPerLevel = attrs.bonushpPerLevel ?? 0;
  const conMod = abilityMod(build.abilities?.con);

  return Math.max(1, ancestryHp + (classHp + conMod + bonusPerLevel) * level + bonusHp);
}

const KNOWN_AGILE_WEAPONS = [
  "fist",
  "dagger",
  "shortsword",
  "hatchet",
  "kukri",
  "gauntlet",
  "knuckle duster",
  "starknife",
  "sai",
  "katar",
  "light hammer",
  "light mace",
  "light pick",
  "main-gauche",
  "nightstick",
  "sawtooth saber",
  "kama",
  "shuriken",
  "dart",
  "wakizashi",
  "dogslicer",
  "filcher's fork",
  "clan dagger",
  "claw",
  "talon",
  "karambit",
  "knuckle",
];

function detectIsAgile(name: string, display: string, traits: string[]): boolean {
  if (traits.some((t) => t.toLowerCase().includes("agile"))) {
    return true;
  }
  const combined = `${name} ${display}`.toLowerCase();
  return KNOWN_AGILE_WEAPONS.some((kw) => combined.includes(kw));
}

function buildShieldFromName(rawName: string): ShieldState {
  const lower = rawName.toLowerCase();
  if (lower.includes("sturdy")) {
    if (lower.includes("supreme")) return { name: rawName, hardness: 20, maxHp: 160, currentHp: 160, brokenThreshold: 80 };
    if (lower.includes("major")) return { name: rawName, hardness: 17, maxHp: 136, currentHp: 136, brokenThreshold: 68 };
    if (lower.includes("greater")) return { name: rawName, hardness: 15, maxHp: 120, currentHp: 120, brokenThreshold: 60 };
    if (lower.includes("moderate")) return { name: rawName, hardness: 13, maxHp: 104, currentHp: 104, brokenThreshold: 52 };
    if (lower.includes("lesser")) return { name: rawName, hardness: 10, maxHp: 80, currentHp: 80, brokenThreshold: 40 };
    return { name: rawName, hardness: 8, maxHp: 64, currentHp: 64, brokenThreshold: 32 };
  }
  if (lower.includes("buckler")) {
    return { name: rawName, hardness: 3, maxHp: 6, currentHp: 6, brokenThreshold: 3 };
  }
  if (lower.includes("wooden")) {
    return { name: rawName, hardness: 3, maxHp: 12, currentHp: 12, brokenThreshold: 6 };
  }
  if (lower.includes("fortress")) {
    return { name: rawName, hardness: 6, maxHp: 24, currentHp: 24, brokenThreshold: 12 };
  }
  if (lower.includes("tower")) {
    return { name: rawName, hardness: 5, maxHp: 20, currentHp: 20, brokenThreshold: 10 };
  }
  return { name: rawName, hardness: 5, maxHp: 20, currentHp: 20, brokenThreshold: 10 };
}

function detectShieldFromBuild(build: RawPathbuilderBuild): ShieldState | undefined {
  if (Array.isArray(build.equipment)) {
    for (const tuple of build.equipment) {
      if (!Array.isArray(tuple) || typeof tuple[0] !== "string") continue;
      const itemName = tuple[0].trim();
      if (/\b(shield|buckler)\b/i.test(itemName)) {
        return buildShieldFromName(itemName);
      }
    }
  }
  if (Array.isArray(build.armor)) {
    for (const a of build.armor) {
      const aName = (a.display ?? a.name ?? "").trim();
      if (/\b(shield|buckler)\b/i.test(aName)) {
        return buildShieldFromName(aName);
      }
    }
  }
  if (typeof build.acTotal?.shieldBonus === "number" && build.acTotal.shieldBonus > 0) {
    return buildShieldFromName("Steel Shield");
  }
  return undefined;
}

function extractCombatFeats(
  build: RawPathbuilderBuild,
  className: string
): CharacterCombatFeats {
  const featSet = new Set<string>();
  const assuranceSkills: string[] = [];

  if (Array.isArray(build.feats)) {
    for (const tuple of build.feats) {
      if (!Array.isArray(tuple) || typeof tuple[0] !== "string") continue;
      const featName = tuple[0].trim();
      if (!featName) continue;
      featSet.add(featName);
      if (
        featName.toLowerCase() === "assurance" &&
        typeof tuple[1] === "string" &&
        tuple[1].trim()
      ) {
        assuranceSkills.push(tuple[1].trim());
      }
    }
  }

  if (Array.isArray(build.specials)) {
    for (const spec of build.specials) {
      if (typeof spec === "string" && spec.trim()) {
        featSet.add(spec.trim());
      }
    }
  }

  const featNames = Array.from(featSet);
  const lowerList = featNames.map((n) => n.toLowerCase());
  const isRanger = className.toLowerCase().includes("ranger");

  return {
    hasFlurryEdge:
      (isRanger && lowerList.some((n) => n === "flurry" || n === "flurry edge")) ||
      lowerList.some((n) => n === "hunter's edge: flurry"),
    hasExactingStrike: lowerList.includes("exacting strike"),
    hasDoubleSlice: lowerList.includes("double slice"),
    hasFlurryOfBlows: lowerList.includes("flurry of blows"),
    assuranceSkills: assuranceSkills.length > 0 ? assuranceSkills : undefined,
    featNames,
  };
}

function normalizeSpellGroups(
  groups: Array<{ spellLevel?: number; list?: string[] }> | undefined
): SpellRankGroup[] {
  if (!Array.isArray(groups)) return [];
  return groups
    .map((group) => ({
      rank: typeof group.spellLevel === "number" ? group.spellLevel : 0,
      spells: Array.isArray(group.list)
        ? group.list.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        : [],
    }))
    .filter((group) => group.spells.length > 0)
    .sort((a, b) => a.rank - b.rank);
}

export function parsePathbuilderJson(
  rawJson: string,
  existing?: CharacterSheet,
  sourceUrl?: string
): CharacterSheet {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(
      `Invalid JSON syntax: ${err instanceof Error ? err.message : "Unable to parse"}`
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Pathbuilder JSON must be an object.");
  }

  const root = parsed as RawPathbuilderRoot;
  const build: RawPathbuilderBuild =
    root.build && typeof root.build === "object"
      ? root.build
      : (parsed as RawPathbuilderBuild);

  const name = build.name?.trim();
  if (!name) {
    throw new Error("Missing build.name in Pathbuilder 2e JSON.");
  }

  const level =
    typeof build.level === "number" && build.level >= 1 ? Math.floor(build.level) : 1;
  const className = build.class?.trim() || "Adventurer";
  const ancestry = build.ancestry?.trim() || "Unknown Ancestry";
  const characterKey = makeCharacterKey(name, className);
  const maxHp = computeMaxHp(build, level);
  const ac =
    typeof build.acTotal?.acTotal === "number" ? build.acTotal.acTotal : 10 + level;

  const containerIds = new Set<string>(
    build.equipmentContainers && typeof build.equipmentContainers === "object"
      ? Object.keys(build.equipmentContainers)
      : []
  );

  // Track which equipment item names are stowed in containers vs carried/worn
  const stowedEquipNames = new Set<string>();
  const carriedEquipNames = new Set<string>();
  if (Array.isArray(build.equipment)) {
    for (const tuple of build.equipment) {
      if (!Array.isArray(tuple) || typeof tuple[0] !== "string") continue;
      const itemKey = tuple[0].trim().toLowerCase();
      if (!itemKey) continue;
      const metaFields = tuple.slice(2);
      const inStowedContainer = metaFields.some((val) => {
        if (typeof val !== "string") return false;
        const trimmed = val.trim();
        return trimmed.toLowerCase() === "stowed" || containerIds.has(trimmed);
      });
      if (inStowedContainer) {
        stowedEquipNames.add(itemKey);
      } else {
        carriedEquipNames.add(itemKey);
      }
    }
  }

  const weapons: WeaponEntry[] = Array.isArray(build.weapons)
    ? build.weapons.map((w, idx) => {
        const wName = w.name?.trim() || `Weapon ${idx + 1}`;
        const wDisplay = w.display?.trim() || wName;
        const nameKey = wName.toLowerCase();
        const displayKey = wDisplay.toLowerCase();

        const explicitStowed =
          w.stowed === true ||
          w.worn === false ||
          w.equipped === false ||
          (typeof w.container === "string" &&
            (w.container.trim().toLowerCase() === "stowed" ||
              containerIds.has(w.container.trim())));

        const equipmentStowed =
          (stowedEquipNames.has(nameKey) || stowedEquipNames.has(displayKey)) &&
          !carriedEquipNames.has(nameKey) &&
          !carriedEquipNames.has(displayKey);

        const traits = Array.isArray(w.traits) ? w.traits : [];
        return {
          id: `${characterKey}-w-${idx}`,
          name: wName,
          display: wDisplay,
          damageDie: w.die?.trim() || "d6",
          damageBonus: typeof w.damageBonus === "number" ? w.damageBonus : 0,
          damageType: w.damageType?.trim() || "bludgeoning",
          attackBonus: typeof w.attack === "number" ? w.attack : 0,
          potencyRune: typeof w.pot === "number" ? w.pot : 0,
          strikingRune: w.str?.trim() || "",
          isRanged: Boolean(w.isRanged),
          isAgile: detectIsAgile(wName, wDisplay, traits),
          isStowed: explicitStowed || equipmentStowed,
          traits,
        };
      })
    : [];

  let focusPointsMax = typeof build.focusPoints === "number" ? build.focusPoints : 0;

  const spellCasters: SpellCasterEntry[] = Array.isArray(build.spellCasters)
    ? build.spellCasters.map((sc, idx) => {
        if (typeof sc.focusPoints === "number") {
          focusPointsMax = Math.max(focusPointsMax, sc.focusPoints);
        }
        const prof = typeof sc.proficiency === "number" ? sc.proficiency : 2;
        const mod = abilityMod(getAbilityScore(build.abilities, sc.ability));
        const spellAttack = prof > 0 ? level + prof + mod : mod;
        const spellDc = 10 + spellAttack;

        return {
          id: `${characterKey}-sc-${idx}`,
          name: sc.name?.trim() || `Spellcaster ${idx + 1}`,
          tradition: sc.magicTradition?.trim() || "arcane",
          castingType: sc.spellcastingType?.trim() || "prepared",
          ability: sc.ability?.trim() || "int",
          spellDc,
          spellAttack,
          perDay: Array.isArray(sc.perDay)
            ? sc.perDay.map((n) => (typeof n === "number" ? n : 0))
            : [],
          spellsByRank: normalizeSpellGroups(sc.spells),
          preparedByRank: normalizeSpellGroups(sc.prepared),
        };
      })
    : [];

  const focusRank = Math.max(1, Math.ceil(level / 2));
  const focusSpellGroups: FocusSpellGroup[] = [];
  if (build.focus && typeof build.focus === "object") {
    let fIdx = 0;
    for (const [tradition, byAbility] of Object.entries(build.focus)) {
      if (!byAbility || typeof byAbility !== "object") continue;
      for (const [ability, entry] of Object.entries(byAbility)) {
        if (!entry || typeof entry !== "object") continue;
        const focusCantrips = Array.isArray(entry.focusCantrips)
          ? entry.focusCantrips.filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0
            )
          : [];
        const focusSpells = Array.isArray(entry.focusSpells)
          ? entry.focusSpells.filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0
            )
          : [];
        if (focusCantrips.length === 0 && focusSpells.length === 0) continue;

        const prof = typeof entry.proficiency === "number" ? entry.proficiency : 2;
        const mod =
          typeof entry.abilityBonus === "number"
            ? entry.abilityBonus
            : abilityMod(getAbilityScore(build.abilities, ability));
        const itemBonus = typeof entry.itemBonus === "number" ? entry.itemBonus : 0;
        const spellAttack = (prof > 0 ? level + prof : 0) + mod + itemBonus;
        const spellDc = 10 + spellAttack;

        focusSpellGroups.push({
          id: `${characterKey}-focus-${fIdx++}`,
          tradition,
          ability,
          spellDc,
          spellAttack,
          focusRank,
          focusCantrips,
          focusSpells,
        });
      }
    }
  }

  const combatFeats = extractCombatFeats(build, className);

  const nextCurrentHp = existing
    ? existing.currentHp === existing.maxHp
      ? maxHp
      : Math.max(0, Math.min(maxHp, existing.currentHp + (maxHp - existing.maxHp)))
    : maxHp;

  return {
    id: existing?.id ?? crypto.randomUUID(),
    characterKey: existing?.characterKey ?? characterKey,
    sheetKind: existing?.sheetKind ?? "character",
    ownerCharacterKey: existing?.ownerCharacterKey,
    name,
    ancestry,
    className,
    level,
    ac,
    maxHp,
    currentHp: nextCurrentHp,
    shield: existing?.shield ?? detectShieldFromBuild(build),
    focusPointsMax,
    weapons,
    spellCasters,
    focusSpellGroups,
    combatFeats,
    speeds: existing?.speeds ?? parseSpeedsFromBuild(build, combatFeats),
    movementFeats: parseMovementFeatsFromBuild(build, combatFeats),
    activeConditions: existing?.activeConditions,
    linkedTokenId: existing?.linkedTokenId,
    sourceUrl: sourceUrl ?? existing?.sourceUrl,
    importedAt: Date.now(),
  };
}

/**
 * Extracts embedded Pathbuilder 2e pets[] (Animal/Construct Companions, Eidolons)
 * and familiars[] as standalone CharacterSheet entries linked to the parent PC.
 */
export function extractEmbeddedCompanions(
  rawJson: string,
  parentSheet: CharacterSheet,
  existingSheets: CharacterSheet[]
): CharacterSheet[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }

  const root = parsed as RawPathbuilderRoot;
  const build: RawPathbuilderBuild =
    root?.build && typeof root.build === "object"
      ? root.build
      : (parsed as RawPathbuilderBuild);

  const extracted: CharacterSheet[] = [];

  if (Array.isArray(build.pets)) {
    build.pets.forEach((pet, idx) => {
      const petName = pet.name?.trim() || pet.animal?.trim() || `Companion ${idx + 1}`;
      const typeLabel = pet.type?.trim() || "Companion";
      const kind: SheetKind = typeLabel.toLowerCase().includes("eidolon")
        ? "eidolon"
        : typeLabel.toLowerCase().includes("familiar")
        ? "familiar"
        : "companion";
      const key = makeCharacterKey(`${parentSheet.name}-${petName}`, typeLabel);
      const existing = existingSheets.find((c) => c.characterKey === key);
      const estHp = Math.max(10, 6 + parentSheet.level * 8);
      const estAc = Math.max(14, 13 + parentSheet.level);

      extracted.push({
        id: existing?.id ?? crypto.randomUUID(),
        characterKey: key,
        sheetKind: kind,
        ownerCharacterKey: parentSheet.characterKey,
        name: petName,
        ancestry: pet.animal?.trim() || typeLabel,
        className: typeLabel,
        level: parentSheet.level,
        ac: existing?.ac ?? estAc,
        maxHp: existing?.maxHp ?? estHp,
        currentHp: existing ? Math.min(existing.currentHp, existing.maxHp) : estHp,
        focusPointsMax: existing?.focusPointsMax ?? 0,
        weapons: existing?.weapons ?? [
          {
            id: `${key}-w-0`,
            name: "Primary Strike",
            display: `${pet.animal?.trim() || "Companion"} Strike`,
            damageDie: "d8",
            damageBonus: Math.max(2, Math.floor(parentSheet.level / 2) + 2),
            damageType: "piercing",
            attackBonus: parentSheet.level + 5,
            potencyRune: 0,
            strikingRune: "",
            isRanged: false,
            traits: [],
          },
        ],
        spellCasters: existing?.spellCasters ?? [],
        linkedTokenId: existing?.linkedTokenId,
        importedAt: Date.now(),
      });
    });
  }

  if (Array.isArray(build.familiars)) {
    build.familiars.forEach((fam, idx) => {
      const famName = fam.name?.trim() || `Familiar ${idx + 1}`;
      const key = makeCharacterKey(`${parentSheet.name}-${famName}`, "familiar");
      const existing = existingSheets.find((c) => c.characterKey === key);
      const maxHp = Math.max(5, parentSheet.level * 5);

      extracted.push({
        id: existing?.id ?? crypto.randomUUID(),
        characterKey: key,
        sheetKind: "familiar",
        ownerCharacterKey: parentSheet.characterKey,
        name: famName,
        ancestry: fam.type?.trim() || "Familiar",
        className: "Familiar",
        level: parentSheet.level,
        ac: existing?.ac ?? parentSheet.ac,
        maxHp,
        currentHp: existing ? Math.min(existing.currentHp, maxHp) : maxHp,
        focusPointsMax: existing?.focusPointsMax ?? 0,
        weapons: existing?.weapons ?? [],
        spellCasters: existing?.spellCasters ?? [],
        linkedTokenId: existing?.linkedTokenId,
        importedAt: Date.now(),
      });
    });
  }

  return extracted;
}

export function createQuickCompanionSheet(params: {
  name: string;
  sheetKind: SheetKind;
  level: number;
  ac: number;
  maxHp: number;
  attackName?: string;
  attackBonus?: number;
  damageDie?: string;
  damageBonus?: number;
  damageType?: string;
  spellsCsv?: string;
  spellDc?: number;
}): CharacterSheet {
  const cleanName = params.name.trim() || "Companion";
  const kindLabel =
    params.sheetKind.charAt(0).toUpperCase() + params.sheetKind.slice(1);
  const characterKey = makeCharacterKey(
    `${cleanName}-${Date.now().toString(36).slice(-4)}`,
    params.sheetKind
  );

  const weapons: WeaponEntry[] = params.attackName?.trim()
    ? [
        {
          id: `${characterKey}-w-0`,
          name: params.attackName.trim(),
          display: params.attackName.trim(),
          damageDie: params.damageDie?.trim() || "d8",
          damageBonus: params.damageBonus ?? 3,
          damageType: params.damageType?.trim() || "piercing",
          attackBonus: params.attackBonus ?? params.level + 5,
          potencyRune: 0,
          strikingRune: "",
          isRanged: false,
          traits: [],
        },
      ]
    : [];

  const spellList = (params.spellsCsv ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const spellCasters: SpellCasterEntry[] =
    spellList.length > 0
      ? [
          {
            id: `${characterKey}-sc-0`,
            name: `${kindLabel} Spells`,
            tradition: "innate",
            castingType: "spontaneous",
            ability: "cha",
            spellDc: params.spellDc ?? 10 + params.level + 4,
            spellAttack: params.level + 4,
            perDay: [spellList.length, 2],
            spellsByRank: [{ rank: 1, spells: spellList }],
            preparedByRank: [],
          },
        ]
      : [];

  return {
    id: crypto.randomUUID(),
    characterKey,
    sheetKind: params.sheetKind,
    name: cleanName,
    ancestry: kindLabel,
    className: kindLabel,
    level: Math.max(1, params.level),
    ac: Math.max(10, params.ac),
    maxHp: Math.max(1, params.maxHp),
    currentHp: Math.max(1, params.maxHp),
    focusPointsMax: 0,
    weapons,
    spellCasters,
    importedAt: Date.now(),
  };
}

export const SAMPLE_PATHBUILDER_JSON = JSON.stringify(
  {
    success: true,
    build: {
      name: "Ezren of Absalom",
      class: "Wizard",
      ancestry: "Human",
      level: 5,
      abilities: {
        str: 10,
        dex: 14,
        con: 14,
        int: 19,
        wis: 12,
        cha: 10,
      },
      attributes: {
        ancestryhp: 8,
        classhp: 6,
        bonushp: 0,
        bonushpPerLevel: 0,
      },
      acTotal: {
        acTotal: 20,
      },
      weapons: [
        {
          name: "Staff of Fire",
          display: "+1 Staff of Fire",
          die: "d8",
          pot: 1,
          str: "",
          damageType: "B",
          attack: 8,
          damageBonus: 1,
          isRanged: false,
          traits: ["Two-Hand d8"],
        },
        {
          name: "Crossbow",
          display: "Crossbow",
          die: "d8",
          pot: 0,
          str: "",
          damageType: "P",
          attack: 9,
          damageBonus: 0,
          isRanged: true,
          traits: ["Reload 1"],
        },
      ],
      focusPoints: 2,
      spellCasters: [
        {
          name: "Arcane Prepared",
          magicTradition: "arcane",
          spellcastingType: "prepared",
          ability: "int",
          proficiency: 2,
          focusPoints: 2,
          perDay: [5, 3, 3, 2],
          spells: [
            { spellLevel: 0, list: ["Electric Arc", "Shield", "Ray of Frost"] },
            { spellLevel: 1, list: ["Breathe Fire", "Fear", "Bless"] },
            { spellLevel: 2, list: ["Mist", "Force Barrage"] },
            { spellLevel: 3, list: ["Fireball", "Lightning Bolt", "Heal"] },
          ],
          prepared: [
            { spellLevel: 0, list: ["Electric Arc", "Shield"] },
            { spellLevel: 1, list: ["Breathe Fire", "Fear"] },
            { spellLevel: 3, list: ["Fireball", "Lightning Bolt"] },
          ],
        },
      ],
    },
  },
  null,
  2
);
