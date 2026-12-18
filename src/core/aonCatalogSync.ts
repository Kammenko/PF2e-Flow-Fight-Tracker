import { createClient } from "@supabase/supabase-js";
import type {
  AoeShape,
  CharacterSheet,
  CombatActionSpec,
  DegreeOfSuccess,
  SaveType,
  SpellActionVariant,
  SpellDictEntry,
} from "./types";
import { hydrateRemoteAonSpells } from "../features/pathbuilder/spellDict";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const SUPABASE_PUBLISHABLE_KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""
).trim();

/**
 * Built-in offline fallback matching our seeded Supabase `public.pf2e_combat_actions` table.
 * When Supabase env vars are present, live rows from Supabase extend/override these automatically.
 */
const BUILTIN_COMBAT_ACTIONS: CombatActionSpec[] = [
  {
    actionKey: "exacting strike",
    name: "Exacting Strike",
    kind: "feat_attack",
    actions: "1",
    traits: ["Fighter", "Press"],
    hasAttackTrait: true,
    skipMapOnMiss: true,
    ignoresMap: false,
    mapIncrement: 1,
    description:
      "Make a Strike. If this Strike misses (Fail or Crit Fail), it does NOT count toward your Multiple Attack Penalty.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4788",
  },
  {
    actionKey: "double slice",
    name: "Double Slice",
    kind: "feat_attack",
    actions: "2",
    traits: ["Fighter"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 2,
    description:
      "Make two Strikes with two melee weapons at your current MAP (-2 on 2nd if non-agile); counts as 2 attacks for MAP afterward.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4769",
  },
  {
    actionKey: "flurry of blows",
    name: "Flurry of Blows",
    kind: "class_feature",
    actions: "1",
    traits: ["Flourish", "Monk"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    description:
      "Make two unarmed Strikes for 1 action. Apply MAP normally between Strikes; combine damage for resistances.",
    aonUrl: "https://2e.aonprd.com/Actions.aspx?ID=2817",
  },
  {
    actionKey: "vicious swing",
    name: "Vicious Swing",
    kind: "feat_attack",
    actions: "2",
    traits: ["Fighter", "Flourish"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 2,
    description:
      "Make a melee Strike dealing extra weapon damage dice. Counts as 2 attacks toward MAP.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4775",
  },
  {
    actionKey: "power attack",
    name: "Power Attack",
    kind: "feat_attack",
    actions: "2",
    traits: ["Fighter", "Flourish"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 2,
    description:
      "Legacy name for Vicious Swing. Make a melee Strike with extra damage dice; counts as 2 attacks toward MAP.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4775",
  },
  {
    actionKey: "snagging strike",
    name: "Snagging Strike",
    kind: "feat_attack",
    actions: "1",
    traits: ["Fighter"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    conditionsByDegree: {
      crit_success: ["Off-Guard"],
      success: ["Off-Guard"],
    },
    description: "Make a Strike with a free hand; target is Off-Guard on a hit.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4773",
  },
  {
    actionKey: "certain strike",
    name: "Certain Strike",
    kind: "feat_attack",
    actions: "1",
    traits: ["Fighter", "Press"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    description:
      "Make a melee Strike. On a regular Failure (not Crit Fail), still deal weapon damage excluding damage dice.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4825",
  },
  {
    actionKey: "sudden charge",
    name: "Sudden Charge",
    kind: "feat_attack",
    actions: "2",
    traits: ["Barbarian", "Fighter", "Flourish"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    description: "Stride twice and make a melee Strike at the end of movement.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4774",
  },
  {
    actionKey: "twin takedown",
    name: "Twin Takedown",
    kind: "feat_attack",
    actions: "1",
    traits: ["Flourish", "Ranger"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    description:
      "Make two Strikes against your hunted prey with two melee weapons for 1 action.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4864",
  },
  {
    actionKey: "hunted shot",
    name: "Hunted Shot",
    kind: "feat_attack",
    actions: "1",
    traits: ["Flourish", "Ranger"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    description:
      "Make two Strikes against your hunted prey with a reload 0 ranged weapon for 1 action.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4861",
  },
  {
    actionKey: "slam down",
    name: "Slam Down",
    kind: "feat_attack",
    actions: "2",
    traits: ["Fighter", "Flourish"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 2,
    conditionsByDegree: {
      crit_success: ["Prone"],
      success: ["Prone"],
    },
    description:
      "Melee Strike followed by Trip at the same MAP (counts as 2 attacks afterward).",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4794",
  },
  {
    actionKey: "knockdown",
    name: "Knockdown",
    kind: "feat_attack",
    actions: "2",
    traits: ["Fighter", "Flourish"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 2,
    conditionsByDegree: {
      crit_success: ["Prone"],
      success: ["Prone"],
    },
    description:
      "Legacy name for Slam Down. Melee Strike + Trip; counts as 2 attacks toward MAP.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4794",
  },
  {
    actionKey: "intimidating strike",
    name: "Intimidating Strike",
    kind: "feat_attack",
    actions: "2",
    traits: ["Emotion", "Fear", "Fighter", "Mental"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: false,
    mapIncrement: 1,
    conditionsByDegree: {
      crit_success: ["Frightened 2"],
      success: ["Frightened 1"],
    },
    description:
      "Make a melee Strike; on a hit target is Frightened 1 (Frightened 2 on crit).",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=4782",
  },
  {
    actionKey: "stand still",
    name: "Stand Still",
    kind: "reaction",
    actions: "reaction",
    traits: ["Monk"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: true,
    mapIncrement: 0,
    conditionsByDegree: {
      crit_success: ["Disrupted Move"],
    },
    description:
      "Reaction when a creature within reach moves; make a melee Strike (no MAP) and disrupt on crit.",
    aonUrl: "https://2e.aonprd.com/Feats.aspx?ID=5997",
  },
  {
    actionKey: "reactive strike",
    name: "Reactive Strike",
    kind: "reaction",
    actions: "reaction",
    traits: ["Fighter"],
    hasAttackTrait: true,
    skipMapOnMiss: false,
    ignoresMap: true,
    mapIncrement: 0,
    conditionsByDegree: {
      crit_success: ["Disrupted Manipulate"],
    },
    description:
      "Reaction against manipulate/move/ranged trigger; make a melee Strike without MAP.",
    aonUrl: "https://2e.aonprd.com/Actions.aspx?ID=2256",
  },
];

const combatActionsMap = new Map<string, CombatActionSpec>(
  BUILTIN_COMBAT_ACTIONS.map((a) => [a.actionKey, a])
);

interface RawSupabaseSpellRow {
  spell_key: string;
  name: string;
  actions?: string | null;
  area_shape?: AoeShape | null;
  area_size_ft?: number | null;
  variants?: SpellActionVariant[] | null;
  save_type?: SaveType | null;
  is_basic_save?: boolean | null;
  base_rank?: number | null;
  base_dice?: string | null;
  heighten_step?: number | null;
  heighten_dice?: string | null;
  damage_type?: string | null;
  traits?: string[] | null;
  description?: string | null;
  aon_url?: string | null;
}

interface RawSupabaseActionRow {
  action_key: string;
  name: string;
  kind: CombatActionSpec["kind"];
  actions?: string | null;
  traits?: string[] | null;
  has_attack_trait?: boolean | null;
  skip_map_on_miss?: boolean | null;
  ignores_map?: boolean | null;
  map_increment?: number | null;
  conditions_by_degree?: Partial<Record<DegreeOfSuccess, string[]>> | null;
  description?: string | null;
  aon_url?: string | null;
}

/**
 * Fetches live AoN-sourced PF2e spells and MAP-aware combat feat actions from
 * Supabase (`public.pf2e_spells` and `public.pf2e_combat_actions`) when configured.
 * Silently no-ops if Supabase env vars are missing or network is offline.
 */
export async function syncAonCatalogFromSupabase(): Promise<{
  spellsLoaded: number;
  actionsLoaded: number;
}> {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    return { spellsLoaded: 0, actionsLoaded: 0 };
  }

  try {
    const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const [spellsRes, actionsRes] = await Promise.all([
      client.from("pf2e_spells").select("*"),
      client.from("pf2e_combat_actions").select("*"),
    ]);

    let spellsLoaded = 0;
    if (!spellsRes.error && Array.isArray(spellsRes.data)) {
      const mapped = (spellsRes.data as RawSupabaseSpellRow[]).map((row) => {
        const entry: SpellDictEntry = {
          name: row.name,
          actions: row.actions ?? undefined,
          area:
            row.area_shape && row.area_size_ft
              ? { shape: row.area_shape, sizeFt: row.area_size_ft }
              : undefined,
          variants: Array.isArray(row.variants) ? row.variants : undefined,
          save: (row.save_type as SaveType) || "None",
          isBasicSave: Boolean(row.is_basic_save),
          baseRank: row.base_rank ?? undefined,
          baseDice: row.base_dice ?? undefined,
          heightenStep: row.heighten_step ?? undefined,
          heightenDice: row.heighten_dice ?? undefined,
          damageType: row.damage_type ?? undefined,
          traits: Array.isArray(row.traits) ? row.traits : undefined,
          description: row.description ?? undefined,
          aonUrl: row.aon_url ?? undefined,
        };
        return { spellKey: row.spell_key.toLowerCase(), entry };
      });
      hydrateRemoteAonSpells(mapped);
      spellsLoaded = mapped.length;
    }

    let actionsLoaded = 0;
    if (!actionsRes.error && Array.isArray(actionsRes.data)) {
      for (const row of actionsRes.data as RawSupabaseActionRow[]) {
        const key = row.action_key.toLowerCase();
        combatActionsMap.set(key, {
          actionKey: key,
          name: row.name,
          kind: row.kind,
          actions: row.actions ?? "1",
          traits: Array.isArray(row.traits) ? row.traits : [],
          hasAttackTrait: Boolean(row.has_attack_trait),
          skipMapOnMiss: Boolean(row.skip_map_on_miss),
          ignoresMap: Boolean(row.ignores_map),
          mapIncrement: typeof row.map_increment === "number" ? row.map_increment : 1,
          conditionsByDegree: row.conditions_by_degree ?? undefined,
          description: row.description ?? undefined,
          aonUrl: row.aon_url ?? undefined,
        });
      }
      actionsLoaded = actionsRes.data.length;
    }

    return { spellsLoaded, actionsLoaded };
  } catch (err) {
    console.warn("[PF2e Flow] Optional AoN Supabase catalog sync skipped:", err);
    return { spellsLoaded: 0, actionsLoaded: 0 };
  }
}

/**
 * Returns MAP-aware feat/class attacks owned by the active character
 * (matched automatically from Pathbuilder `build.feats[]` & `build.specials[]`).
 */
export function getCharacterFeatActions(
  sheet: CharacterSheet | null
): CombatActionSpec[] {
  if (!sheet?.combatFeats?.featNames?.length) return [];

  const matched: CombatActionSpec[] = [];
  const seen = new Set<string>();

  for (const rawName of sheet.combatFeats.featNames) {
    const key = rawName.trim().toLowerCase();
    const spec = combatActionsMap.get(key);
    if (
      spec &&
      spec.kind !== "tactical_action" &&
      !seen.has(spec.actionKey)
    ) {
      seen.add(spec.actionKey);
      matched.push(spec);
    }
  }

  return matched;
}
