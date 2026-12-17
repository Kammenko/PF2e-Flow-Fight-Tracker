import { DEGREE_META } from "../../core/constants";
import type {
  AoeSpatialSummary,
  CharacterSheet,
  CombatEvent,
  FightSession,
  VisualProfile,
} from "../../core/types";

export interface FlowStoryboardCharacter {
  characterKey: string;
  name: string;
  ancestry?: string;
  className?: string;
  level?: number;
  visualProfile: {
    appearance: string;
    gear: string;
    spellVfxStyle: string;
  };
}

export interface FlowStoryboardBeat {
  beatNumber: number;
  eventId: string;
  timestampIso: string;
  kind: CombatEvent["kind"];
  isHighlight: boolean;
  isReaction?: boolean;
  triggeredByEventId?: string;
  movementContext?: string;
  actor: {
    characterKey: string;
    name: string;
    visualCue?: string;
    conditions?: string[];
  };
  action: string;
  spatialSummary?: AoeSpatialSummary;
  outcomeSummary: string;
  cinematicPrompt: string;
  rawMetrics: {
    damage?: number;
    damageType?: string;
    degree?: string;
    conditions?: string[];
    actorConditions?: string[];
    movementContext?: string;
    isReaction?: boolean;
    triggeredByEventId?: string;
    targets?: Array<{
      name: string;
      degree: string;
      damage?: number;
      condition?: string;
    }>;
  };
}

export interface FlowStoryboardDocument {
  schema: "pf2e-flow-storyboard/v1";
  generatedAt: string;
  session?: {
    id: string;
    name: string;
    setting?: string;
    createdAtIso: string;
  };
  filter: "highlights_only" | "all_events";
  totalBeats: number;
  cast: FlowStoryboardCharacter[];
  beats: FlowStoryboardBeat[];
}

function buildOutcomeSummary(event: CombatEvent): string {
  const reactionTag = event.isReaction ? "[Reaction] " : "";

  if (event.kind === "stride") {
    const moveText = event.movementContext ?? "Repositions on the battlefield";
    return `${reactionTag}${event.actorName}: ${moveText}.`;
  }

  if (event.kind === "aoe_save_resolved" && event.saveOutcomes) {
    if (event.saveOutcomes.length === 0) {
      return `${reactionTag}${event.actionName} detonates with no targets caught.`;
    }
    const parts = event.saveOutcomes.map((o) => {
      const deg = DEGREE_META[o.degree].saveLabel;
      const dmg =
        o.damage !== undefined ? ` (${o.damage} ${event.damageType ?? "dmg"})` : "";
      const cond = o.condition ? ` [${o.condition}]` : "";
      return `${o.tokenName}: ${deg}${dmg}${cond}`;
    });
    return `${reactionTag}${parts.join("; ")}`;
  }

  const degLabel = event.degree ? DEGREE_META[event.degree].label : "Resolved";
  const dmgPart =
    event.damage !== undefined
      ? ` dealing ${event.damage} ${event.damageType ?? ""} damage`.replace(/\s+/g, " ")
      : "";
  const condPart =
    event.conditions && event.conditions.length > 0
      ? ` [${event.conditions.join(", ")}]`
      : "";
  const notePart = event.notes ? ` — ${event.notes}` : "";
  const targetPart =
    event.targetName && event.targetName !== "Unselected Target"
      ? ` against ${event.targetName}`
      : "";

  return `${reactionTag}${event.actorName} uses ${event.actionName}${targetPart}: ${degLabel}${dmgPart}${condPart}${notePart}.`;
}

function buildCinematicPrompt(
  event: CombatEvent,
  profile: VisualProfile | undefined,
  outcomeSummary: string
): string {
  const appearance = profile?.appearance?.trim();
  const gear = profile?.gear?.trim();
  const vfx = profile?.spellVfxStyle?.trim();

  const stateParts: string[] = [];
  if (appearance) stateParts.push(appearance);
  if (event.actorConditions && event.actorConditions.length > 0) {
    stateParts.push(`currently ${event.actorConditions.join(", ")}`);
  }

  const subject =
    stateParts.length > 0
      ? `${event.actorName} (${stateParts.join("; ")})`
      : event.actorName;
  const gearCue = gear ? ` wielding ${gear}` : "";

  if (event.kind === "stride") {
    const moveText = event.movementContext ?? "repositions across the battlefield";
    const reactPrefix = event.isReaction ? "As an off-turn reaction, " : "";
    return `${reactPrefix}${subject}${gearCue} — ${moveText}.`;
  }

  const reactPrefix = event.isReaction
    ? event.triggeredByEventId
      ? `Interrupting the previous beat as a reaction, `
      : `As an off-turn reaction, `
    : "";
  const moveLead = event.movementContext ? `After having ${event.movementContext.toLowerCase()}, ` : "";
  const vfxCue =
    event.kind !== "weapon_strike" && event.kind !== "tactical_action" && vfx
      ? ` Spell VFX: ${vfx}.`
      : "";
  const spatialCue = event.spatialSummary
    ? ` Spatial: ${event.spatialSummary.summaryText}`
    : "";

  return `${reactPrefix}${moveLead}${subject}${gearCue} executes ${event.actionName}. ${outcomeSummary}${spatialCue}${vfxCue}`;
}

export function compileFlowStoryboard(params: {
  events: CombatEvent[];
  characters: CharacterSheet[];
  visualProfiles: VisualProfile[];
  highlightsOnly: boolean;
  session?: FightSession;
}): FlowStoryboardDocument {
  const { events, characters, visualProfiles, highlightsOnly, session } = params;

  const profileByKey = new Map(visualProfiles.map((p) => [p.characterKey, p]));
  const charByKey = new Map(characters.map((c) => [c.characterKey, c]));

  const filteredEvents = highlightsOnly
    ? events.filter((e) => e.isHighlight)
    : events;

  const referencedKeys = new Set<string>([
    ...characters.map((c) => c.characterKey),
    ...filteredEvents.map((e) => e.actorCharacterKey),
  ]);

  const cast: FlowStoryboardCharacter[] = Array.from(referencedKeys).map((key) => {
    const char = charByKey.get(key);
    const vp = profileByKey.get(key);
    return {
      characterKey: key,
      name:
        char?.name ??
        filteredEvents.find((e) => e.actorCharacterKey === key)?.actorName ??
        key,
      ancestry: char?.ancestry,
      className: char?.className,
      level: char?.level,
      visualProfile: {
        appearance: vp?.appearance ?? "",
        gear: vp?.gear ?? "",
        spellVfxStyle: vp?.spellVfxStyle ?? "",
      },
    };
  });

  const beats: FlowStoryboardBeat[] = filteredEvents.map((event, idx) => {
    const vp = profileByKey.get(event.actorCharacterKey);
    const outcomeSummary = buildOutcomeSummary(event);
    const visualCue = [vp?.appearance, vp?.gear, vp?.spellVfxStyle]
      .filter((s) => s && s.trim().length > 0)
      .join(" | ");

    return {
      beatNumber: idx + 1,
      eventId: event.id,
      timestampIso: new Date(event.timestamp).toISOString(),
      kind: event.kind,
      isHighlight: event.isHighlight,
      isReaction: event.isReaction || undefined,
      triggeredByEventId: event.triggeredByEventId,
      movementContext: event.movementContext,
      actor: {
        characterKey: event.actorCharacterKey,
        name: event.actorName,
        visualCue: visualCue || undefined,
        conditions:
          event.actorConditions && event.actorConditions.length > 0
            ? event.actorConditions
            : undefined,
      },
      action: event.actionName,
      spatialSummary: event.spatialSummary,
      outcomeSummary,
      cinematicPrompt: buildCinematicPrompt(event, vp, outcomeSummary),
      rawMetrics: {
        damage: event.damage,
        damageType: event.damageType,
        degree: event.degree,
        conditions: event.conditions,
        actorConditions: event.actorConditions,
        movementContext: event.movementContext,
        isReaction: event.isReaction,
        triggeredByEventId: event.triggeredByEventId,
        targets: event.saveOutcomes?.map((o) => ({
          name: o.tokenName,
          degree: o.degree,
          damage: o.damage,
          condition: o.condition,
        })),
      },
    };
  });

  return {
    schema: "pf2e-flow-storyboard/v1",
    generatedAt: new Date().toISOString(),
    session: session
      ? {
          id: session.id,
          name: session.name,
          setting: session.setting,
          createdAtIso: new Date(session.createdAt).toISOString(),
        }
      : undefined,
    filter: highlightsOnly ? "highlights_only" : "all_events",
    totalBeats: beats.length,
    cast,
    beats,
  };
}
