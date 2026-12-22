import type {
  MonsterTemplate,
  PlannedEncounter,
  PlannedMonsterSlot,
} from "../../core/types";
import {
  parseImportedMonsterJson,
  slugifyMonsterName,
} from "./monsterCatalog.ts";

export interface EncounterExportDocument {
  schema: "pf2e-flow-encounter/v1";
  exportedAt: string;
  name: string;
  setting?: string;
  includePartyPcs: boolean;
  monsters: MonsterTemplate[];
  slots: PlannedMonsterSlot[];
}

export interface EncounterImportResult {
  encounter: PlannedEncounter;
  newTemplates: MonsterTemplate[];
  warnings: string[];
}

function makePlaceholderMonster(name: string): MonsterTemplate {
  const slug = slugifyMonsterName(name);
  return {
    id: `custom-${slug}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    slug,
    name: name.trim(),
    level: 1,
    size: "medium",
    traits: ["Custom"],
    ac: 16,
    maxHp: 20,
    fortitude: 5,
    reflex: 5,
    will: 5,
    perception: 5,
    speed: "25 ft",
    attacks: [
      {
        id: "strike-0",
        name: "Strike",
        attackBonus: 8,
        damageFormula: "1d6+3",
        damageType: "B",
        isRanged: false,
        isAgile: false,
        traits: [],
      },
    ],
    source: "custom",
    updatedAt: Date.now(),
  };
}

function findTemplateByRef(
  pool: MonsterTemplate[],
  ref: { templateId?: string; slug?: string; name?: string }
): MonsterTemplate | undefined {
  if (ref.templateId) {
    const byId = pool.find((m) => m.id === ref.templateId);
    if (byId) return byId;
  }
  if (ref.slug) {
    const lower = ref.slug.trim().toLowerCase();
    const bySlug = pool.find((m) => m.slug.toLowerCase() === lower);
    if (bySlug) return bySlug;
  }
  if (ref.name) {
    const lower = ref.name.trim().toLowerCase();
    const exact = pool.find((m) => m.name.trim().toLowerCase() === lower);
    if (exact) return exact;
    const slug = slugifyMonsterName(ref.name);
    const bySlug = pool.find((m) => m.slug === slug);
    if (bySlug) return bySlug;
  }
  return undefined;
}

function normalizeBundledMonster(raw: unknown): MonsterTemplate | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  // Already a MonsterTemplate shape?
  if (
    typeof o.id === "string" &&
    typeof o.name === "string" &&
    Array.isArray(o.attacks) &&
    typeof o.maxHp === "number"
  ) {
    return {
      ...(o as unknown as MonsterTemplate),
      slug: typeof o.slug === "string" ? o.slug : slugifyMonsterName(o.name),
      source: o.source === "supabase" ? "supabase" : "imported",
      updatedAt: Date.now(),
    };
  }
  try {
    return parseImportedMonsterJson(JSON.stringify(o));
  } catch {
    return null;
  }
}

/**
 * Exports a PlannedEncounter into portable `pf2e-flow-encounter/v1` JSON,
 * bundling any non-builtin/custom monsters referenced by its slots so another GM
 * or external campaign Hub can import it cleanly.
 */
export function exportEncounterToJson(
  encounter: PlannedEncounter,
  allTemplates: MonsterTemplate[]
): string {
  const usedIds = new Set(encounter.slots.map((s) => s.templateId));
  const bundledMonsters = allTemplates.filter(
    (m) => usedIds.has(m.id) && m.source !== "supabase"
  );
  const doc: EncounterExportDocument = {
    schema: "pf2e-flow-encounter/v1",
    exportedAt: new Date().toISOString(),
    name: encounter.name,
    setting: encounter.setting,
    includePartyPcs: encounter.includePartyPcs,
    monsters: bundledMonsters,
    slots: encounter.slots,
  };
  return JSON.stringify(doc, null, 2);
}

/**
 * Parses either:
 * 1) JSON (`pf2e-flow-encounter/v1`, or generic Hub JSON with `{ name, monsters[], slots[] }`), OR
 * 2) Smart plain-text creature lists (e.g. "Crypt Ambush\n3x Goblin Warrior, 1x Goblin Pyro").
 */
export function parseEncounterImport(
  rawText: string,
  existingTemplates: MonsterTemplate[]
): EncounterImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Paste encounter JSON or a creature list (e.g. '3x Goblin Warrior').");
  }

  const warnings: string[] = [];
  const newTemplates: MonsterTemplate[] = [];
  const workingPool: MonsterTemplate[] = [...existingTemplates];

  const ensureTemplate = (ref: {
    templateId?: string;
    slug?: string;
    name?: string;
  }): MonsterTemplate => {
    const found = findTemplateByRef(workingPool, ref);
    if (found) return found;
    const label = ref.name?.trim() || ref.slug?.trim() || "Unknown Monster";
    const placeholder = makePlaceholderMonster(label);
    workingPool.push(placeholder);
    newTemplates.push(placeholder);
    warnings.push(`Created placeholder statblock for "${label}" (edit in Monster Library).`);
    return placeholder;
  };

  // --- JSON PATH ---
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        `Invalid encounter JSON: ${err instanceof Error ? err.message : "parse error"}`
      );
    }

    const obj: Record<string, unknown> = Array.isArray(parsed)
      ? { name: "Imported Encounter", slots: parsed }
      : (parsed as Record<string, unknown>);

    // 1. Ingest any bundled monster statblocks first
    const rawMonsters = Array.isArray(obj.monsters) ? obj.monsters : [];
    for (const rm of rawMonsters) {
      const tpl = normalizeBundledMonster(rm);
      if (!tpl) continue;
      if (!workingPool.some((m) => m.id === tpl.id)) {
        workingPool.push(tpl);
        if (tpl.source !== "supabase") {
          newTemplates.push(tpl);
        }
      }
    }

    const name =
      typeof obj.name === "string" && obj.name.trim()
        ? obj.name.trim()
        : "Imported Encounter";
    const setting =
      typeof obj.setting === "string" && obj.setting.trim()
        ? obj.setting.trim()
        : undefined;
    const includePartyPcs =
      typeof obj.includePartyPcs === "boolean" ? obj.includePartyPcs : true;

    const rawSlots = Array.isArray(obj.slots)
      ? obj.slots
      : Array.isArray(obj.combatants)
      ? obj.combatants
      : Array.isArray(obj.enemies)
      ? obj.enemies
      : rawMonsters;

    const slots: PlannedMonsterSlot[] = [];
    const countByTpl = new Map<string, number>();

    for (const item of rawSlots) {
      if (!item || typeof item !== "object") continue;
      const s = item as Record<string, unknown>;
      const qty = Math.max(
        1,
        Math.min(20, Math.round(Number(s.count ?? s.quantity ?? 1) || 1))
      );
      const tpl = ensureTemplate({
        templateId: typeof s.templateId === "string" ? s.templateId : undefined,
        slug: typeof s.slug === "string" ? s.slug : undefined,
        name:
          typeof s.monsterName === "string"
            ? s.monsterName
            : typeof s.name === "string"
            ? s.name
            : typeof s.displayName === "string"
            ? s.displayName.replace(/\s*#\d+$/, "")
            : undefined,
      });

      for (let i = 0; i < qty; i++) {
        const nextIdx = (countByTpl.get(tpl.id) ?? 0) + 1;
        countByTpl.set(tpl.id, nextIdx);
        const rawDisplay =
          typeof s.displayName === "string" && s.displayName.trim()
            ? s.displayName.trim()
            : typeof s.name === "string" && s.name.trim()
            ? s.name.trim()
            : tpl.name;
        const displayName =
          qty > 1 ? `${rawDisplay.replace(/\s*#\d+$/, "")} #${nextIdx}` : rawDisplay;

        slots.push({
          id: `slot-${crypto.randomUUID().slice(0, 8)}`,
          externalId: typeof s.externalId === "string" ? s.externalId : undefined,
          templateId: tpl.id,
          displayName,
          countIndex: nextIdx,
          linkedTokenId:
            typeof s.linkedTokenId === "string" ? s.linkedTokenId : undefined,
          plannedPosition:
            s.plannedPosition && typeof s.plannedPosition === "object"
              ? {
                  x: Number((s.plannedPosition as Record<string, unknown>).x) || 0,
                  y: Number((s.plannedPosition as Record<string, unknown>).y) || 0,
                }
              : undefined,
          plannedGridCell:
            s.plannedGridCell && typeof s.plannedGridCell === "object"
              ? {
                  x: Number((s.plannedGridCell as Record<string, unknown>).x) || 0,
                  y: Number((s.plannedGridCell as Record<string, unknown>).y) || 0,
                }
              : undefined,
          tokenSnapshot:
            (s.tokenSnapshot as PlannedMonsterSlot["tokenSnapshot"]) ??
            tpl.defaultToken,
          startHidden: Boolean(s.startHidden ?? s.isHidden),
          initiativeOverride:
            typeof s.initiativeOverride === "number"
              ? s.initiativeOverride
              : typeof s.initiative === "number"
              ? s.initiative
              : undefined,
          notes: typeof s.notes === "string" ? s.notes : undefined,
        });
      }
    }

    return {
      encounter: {
        id: `enc-${crypto.randomUUID().slice(0, 8)}`,
        name,
        setting,
        includePartyPcs,
        slots,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      newTemplates,
      warnings,
    };
  }

  // --- SMART PLAIN-TEXT PATH ---
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let encounterName = "Imported Encounter";
  const entryTokens: string[] = [];

  // If the first line has no count prefix (e.g. "3x ..." or "2 ...") and there are more lines, treat it as the encounter name
  const hasCountPrefix = (line: string) =>
    /^(?:[-*•]\s*)?\d+\s*[x×]?\s+\S/i.test(line) || /\s+[x×]\s*\d+$/i.test(line);

  let startIdx = 0;
  if (lines.length > 1 && !hasCountPrefix(lines[0]) && !lines[0].includes(",")) {
    encounterName = lines[0].replace(/^#+\s*/, "").trim();
    startIdx = 1;
  }

  for (let i = startIdx; i < lines.length; i++) {
    const parts = lines[i]
      .split(",")
      .map((p) => p.replace(/^[-*•]\s*/, "").trim())
      .filter(Boolean);
    entryTokens.push(...parts);
  }

  const slots: PlannedMonsterSlot[] = [];
  const countByTpl = new Map<string, number>();

  for (const token of entryTokens) {
    let qty = 1;
    let monsterName = token;

    const leadMatch = token.match(/^(\d+)\s*[x×]?\s+(.+)$/i);
    const trailMatch = token.match(/^(.+?)\s*[x×]\s*(\d+)$/i);
    if (leadMatch) {
      qty = Math.max(1, Math.min(20, Number(leadMatch[1]) || 1));
      monsterName = leadMatch[2].trim();
    } else if (trailMatch) {
      monsterName = trailMatch[1].trim();
      qty = Math.max(1, Math.min(20, Number(trailMatch[2]) || 1));
    }

    if (!monsterName) continue;
    const tpl = ensureTemplate({ name: monsterName });
    for (let k = 0; k < qty; k++) {
      const nextIdx = (countByTpl.get(tpl.id) ?? 0) + 1;
      countByTpl.set(tpl.id, nextIdx);
      slots.push({
        id: `slot-${crypto.randomUUID().slice(0, 8)}`,
        templateId: tpl.id,
        displayName: qty > 1 || nextIdx > 1 ? `${tpl.name} #${nextIdx}` : tpl.name,
        countIndex: nextIdx,
        tokenSnapshot: tpl.defaultToken,
        startHidden: false,
      });
    }
  }

  if (slots.length === 0) {
    throw new Error("Could not find any creatures in the pasted text.");
  }

  return {
    encounter: {
      id: `enc-${crypto.randomUUID().slice(0, 8)}`,
      name: encounterName,
      includePartyPcs: true,
      slots,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    newTemplates,
    warnings,
  };
}
