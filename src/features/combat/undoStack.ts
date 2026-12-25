import type {
  ActiveBattleState,
  CharacterSheet,
  SaveRequestPayload,
  SessionResources,
} from "../../core/types";
import type { TurnEconomyState } from "./turnEconomy";

export interface UndoEntry {
  id: string;
  label: string;
  timestamp: number;
  eventId?: string;
  sessionId: string;
  characterKey?: string;
  previousTurnEconomy?: TurnEconomyState;
  previousResources?: SessionResources;
  previousCharacter?: CharacterSheet;
  previousBattle?: ActiveBattleState | null;
  restoredPendingSave?: SaveRequestPayload;
}

export function pushUndoEntry(
  stack: UndoEntry[],
  entry: UndoEntry,
  max = 10
): UndoEntry[] {
  const next = [...stack, entry];
  if (next.length > max) {
    return next.slice(next.length - max);
  }
  return next;
}

export function popUndoEntry(stack: UndoEntry[]): {
  entry: UndoEntry | null;
  nextStack: UndoEntry[];
} {
  if (stack.length === 0) {
    return { entry: null, nextStack: [] };
  }
  return {
    entry: stack[stack.length - 1],
    nextStack: stack.slice(0, -1),
  };
}
