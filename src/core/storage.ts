import { DB_NAME, DB_VERSION } from "./constants.ts";
import type {
  ActiveBattleState,
  CampaignBackupDocument,
  CharacterSheet,
  CombatEvent,
  FightSession,
  MonsterTemplate,
  PlannedEncounter,
  PlayerSheetAssignment,
  SaveRequestPayload,
  SessionResources,
  StoredSpellMetadata,
  VisualProfile,
} from "./types";

const STORES = {
  CHARACTERS: "characters",
  VISUAL_PROFILES: "visual_profiles",
  RESOURCES: "session_resources",
  COMBAT_LOG: "combat_log",
  FIGHT_SESSIONS: "fight_sessions",
  PENDING_SAVES: "pending_saves",
  PLAYER_ASSIGNMENTS: "player_assignments",
  SPELL_METADATA: "spell_metadata",
  MONSTER_TEMPLATES: "monster_templates",
  PLANNED_ENCOUNTERS: "planned_encounters",
  ACTIVE_BATTLE: "active_battle",
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

const LS_PREFIX = "pf2e_flow_fallback_";
const ACTIVE_SESSION_LS_KEY = "pf2e_flow_active_session_id";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === "undefined") {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.CHARACTERS)) {
          db.createObjectStore(STORES.CHARACTERS, { keyPath: "characterKey" });
        }
        if (!db.objectStoreNames.contains(STORES.VISUAL_PROFILES)) {
          db.createObjectStore(STORES.VISUAL_PROFILES, { keyPath: "characterKey" });
        }
        if (!db.objectStoreNames.contains(STORES.RESOURCES)) {
          db.createObjectStore(STORES.RESOURCES, { keyPath: "characterKey" });
        }
        if (!db.objectStoreNames.contains(STORES.COMBAT_LOG)) {
          db.createObjectStore(STORES.COMBAT_LOG, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.FIGHT_SESSIONS)) {
          db.createObjectStore(STORES.FIGHT_SESSIONS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.PENDING_SAVES)) {
          db.createObjectStore(STORES.PENDING_SAVES, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.PLAYER_ASSIGNMENTS)) {
          db.createObjectStore(STORES.PLAYER_ASSIGNMENTS, { keyPath: "playerId" });
        }
        if (!db.objectStoreNames.contains(STORES.SPELL_METADATA)) {
          db.createObjectStore(STORES.SPELL_METADATA, { keyPath: "spellKey" });
        }
        if (!db.objectStoreNames.contains(STORES.MONSTER_TEMPLATES)) {
          db.createObjectStore(STORES.MONSTER_TEMPLATES, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.PLANNED_ENCOUNTERS)) {
          db.createObjectStore(STORES.PLANNED_ENCOUNTERS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.ACTIVE_BATTLE)) {
          db.createObjectStore(STORES.ACTIVE_BATTLE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.warn("[PF2e Flow] IndexedDB unavailable, falling back to localStorage.");
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function readFallback<T>(store: StoreName): T[] {
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${store}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeFallback<T>(store: StoreName, items: T[]): void {
  try {
    localStorage.setItem(`${LS_PREFIX}${store}`, JSON.stringify(items));
  } catch (err) {
    console.error(`[PF2e Flow] Failed to persist ${store} to localStorage:`, err);
  }
}

async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDatabase();
  if (!db) return readFallback<T>(store);

  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putItem<T extends Record<string, unknown>>(
  store: StoreName,
  keyField: keyof T,
  value: T
): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    const existing = readFallback<T>(store);
    const idx = existing.findIndex((item) => item[keyField] === value[keyField]);
    if (idx >= 0) {
      existing[idx] = value;
    } else {
      existing.push(value);
    }
    writeFallback(store, existing);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteItem<T extends Record<string, unknown>>(
  store: StoreName,
  keyField: keyof T,
  key: string
): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    const existing = readFallback<T>(store).filter((item) => item[keyField] !== key);
    writeFallback(store, existing);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearStore(store: StoreName): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    writeFallback(store, []);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function replaceAll<T extends Record<string, unknown>>(
  store: StoreName,
  keyField: keyof T,
  items: T[]
): Promise<void> {
  await clearStore(store);
  for (const item of items) {
    await putItem(store, keyField, item);
  }
}

export function createDefaultFightSession(
  name = "Session 1 - Current Fight",
  initialEvents: CombatEvent[] = [],
  setting?: string
): FightSession {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name: name.trim() || "Untitled Fight",
    createdAt: now,
    updatedAt: now,
    setting: setting?.trim() || undefined,
    events: [...initialEvents].sort((a, b) => a.timestamp - b.timestamp),
  };
}

export function parseCampaignBackup(raw: unknown): CampaignBackupDocument {
  if (!raw || typeof raw !== "object") {
    throw new Error("Campaign backup must be a valid JSON object.");
  }
  const obj = raw as Partial<CampaignBackupDocument>;
  if (!Array.isArray(obj.characters) && !Array.isArray(obj.fightSessions)) {
    throw new Error("Invalid campaign backup format (missing characters or fightSessions).");
  }

  const normalizeAssignments = (
    list: unknown
  ): PlayerSheetAssignment[] => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
      .map((a) => ({
        playerId: String(a.playerId ?? ""),
        playerName: String(a.playerName ?? "Player"),
        characterKeys: Array.isArray(a.characterKeys)
          ? a.characterKeys.map(String).filter(Boolean)
          : a.characterKey
          ? [String(a.characterKey)]
          : [],
        updatedAt: typeof a.updatedAt === "number" ? a.updatedAt : Date.now(),
      }))
      .filter((a) => a.playerId.length > 0);
  };

  const fightSessions: FightSession[] = Array.isArray(obj.fightSessions)
    ? obj.fightSessions
        .filter((s): s is FightSession => Boolean(s && typeof s === "object" && s.id))
        .map((s) => {
          let targetConcealment: FightSession["targetConcealment"];
          if (s.targetConcealment && typeof s.targetConcealment === "object") {
            const clean: Record<string, "concealed" | "hidden"> = {};
            for (const [k, v] of Object.entries(s.targetConcealment)) {
              if (v === "concealed" || v === "hidden") {
                clean[k] = v;
              }
            }
            if (Object.keys(clean).length > 0) {
              targetConcealment = clean;
            }
          }
          return {
            id: String(s.id),
            name: String(s.name || "Untitled Fight"),
            createdAt: typeof s.createdAt === "number" ? s.createdAt : Date.now(),
            updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : Date.now(),
            setting:
              typeof s.setting === "string" && s.setting.trim()
                ? s.setting.trim()
                : undefined,
            targetConcealment,
            events: Array.isArray(s.events) ? s.events : [],
          };
        })
    : [];

  return {
    schema: "pf2e-flow-campaign-backup/v1",
    exportedAt: typeof obj.exportedAt === "string" ? obj.exportedAt : new Date().toISOString(),
    activeSessionId:
      typeof obj.activeSessionId === "string" ? obj.activeSessionId : undefined,
    characters: Array.isArray(obj.characters) ? obj.characters : [],
    visualProfiles: Array.isArray(obj.visualProfiles) ? obj.visualProfiles : [],
    assignments: normalizeAssignments(obj.assignments),
    customSpells: Array.isArray(obj.customSpells) ? obj.customSpells : [],
    fightSessions,
    monsterTemplates: Array.isArray(obj.monsterTemplates) ? obj.monsterTemplates : [],
    plannedEncounters: Array.isArray(obj.plannedEncounters)
      ? obj.plannedEncounters
      : [],
    activeBattle:
      obj.activeBattle && typeof obj.activeBattle === "object"
        ? (obj.activeBattle as ActiveBattleState)
        : null,
  };
}

export const localStore = {
  // Characters
  loadCharacters: () => getAll<CharacterSheet>(STORES.CHARACTERS),
  saveCharacter: (char: CharacterSheet) =>
    putItem(STORES.CHARACTERS, "characterKey", char as unknown as Record<string, unknown>),
  replaceCharacters: (chars: CharacterSheet[]) =>
    replaceAll(
      STORES.CHARACTERS,
      "characterKey",
      chars as unknown as Record<string, unknown>[]
    ),
  deleteCharacter: (characterKey: string) =>
    deleteItem(STORES.CHARACTERS, "characterKey", characterKey),

  // Visual Profiles (persisted independently so they survive Pathbuilder re-imports)
  loadVisualProfiles: () => getAll<VisualProfile>(STORES.VISUAL_PROFILES),
  saveVisualProfile: (profile: VisualProfile) =>
    putItem(STORES.VISUAL_PROFILES, "characterKey", profile as unknown as Record<string, unknown>),
  replaceVisualProfiles: (profiles: VisualProfile[]) =>
    replaceAll(
      STORES.VISUAL_PROFILES,
      "characterKey",
      profiles as unknown as Record<string, unknown>[]
    ),

  // Session Resources (expended spell slots & focus points)
  loadResources: () => getAll<SessionResources>(STORES.RESOURCES),
  saveResources: (res: SessionResources) =>
    putItem(STORES.RESOURCES, "characterKey", res as unknown as Record<string, unknown>),

  // Legacy Combat Log (used for one-time migration into FightSessions)
  loadCombatLog: async () => {
    const events = await getAll<CombatEvent>(STORES.COMBAT_LOG);
    return events.sort((a, b) => a.timestamp - b.timestamp);
  },
  clearCombatLog: () => clearStore(STORES.COMBAT_LOG),

  // Named Fight Sessions
  loadFightSessions: async (): Promise<FightSession[]> => {
    const sessions = await getAll<FightSession>(STORES.FIGHT_SESSIONS);
    if (sessions.length > 0) {
      return sessions.sort((a, b) => b.createdAt - a.createdAt);
    }
    // Migrate legacy combat_log events cleanly into an initial FightSession
    const legacyEvents = await getAll<CombatEvent>(STORES.COMBAT_LOG);
    if (legacyEvents.length > 0) {
      const migrated = createDefaultFightSession(
        "Session 1 - Migrated Fight",
        legacyEvents.sort((a, b) => a.timestamp - b.timestamp)
      );
      await putItem(
        STORES.FIGHT_SESSIONS,
        "id",
        migrated as unknown as Record<string, unknown>
      );
      await clearStore(STORES.COMBAT_LOG);
      return [migrated];
    }
    return [];
  },
  saveFightSession: (session: FightSession) =>
    putItem(STORES.FIGHT_SESSIONS, "id", session as unknown as Record<string, unknown>),
  replaceFightSessions: (sessions: FightSession[]) =>
    replaceAll(
      STORES.FIGHT_SESSIONS,
      "id",
      sessions as unknown as Record<string, unknown>[]
    ),
  deleteFightSession: (id: string) =>
    deleteItem(STORES.FIGHT_SESSIONS, "id", id),

  getActiveSessionId: (): string | null => {
    try {
      return localStorage.getItem(ACTIVE_SESSION_LS_KEY);
    } catch {
      return null;
    }
  },
  setActiveSessionId: (id: string): void => {
    try {
      localStorage.setItem(ACTIVE_SESSION_LS_KEY, id);
    } catch {
      // Ignore storage quota errors
    }
  },

  // Pending GM Saves
  loadPendingSaves: async () => {
    const saves = await getAll<SaveRequestPayload>(STORES.PENDING_SAVES);
    return saves.sort((a, b) => a.timestamp - b.timestamp);
  },
  savePendingSave: (req: SaveRequestPayload) =>
    putItem(STORES.PENDING_SAVES, "id", req as unknown as Record<string, unknown>),
  deletePendingSave: (id: string) => deleteItem(STORES.PENDING_SAVES, "id", id),

  // GM Player <-> Character Sheet Assignments
  loadAssignments: async (): Promise<PlayerSheetAssignment[]> => {
    const raw = await getAll<
      PlayerSheetAssignment & { characterKey?: string }
    >(STORES.PLAYER_ASSIGNMENTS);
    return raw.map((item) => ({
      playerId: item.playerId,
      playerName: item.playerName,
      characterKeys: Array.isArray(item.characterKeys)
        ? item.characterKeys.filter(Boolean)
        : item.characterKey
        ? [item.characterKey]
        : [],
      updatedAt: item.updatedAt ?? Date.now(),
    }));
  },
  saveAssignment: (assignment: PlayerSheetAssignment) =>
    putItem(
      STORES.PLAYER_ASSIGNMENTS,
      "playerId",
      assignment as unknown as Record<string, unknown>
    ),
  replaceAssignments: (assignments: PlayerSheetAssignment[]) =>
    replaceAll(
      STORES.PLAYER_ASSIGNMENTS,
      "playerId",
      assignments as unknown as Record<string, unknown>[]
    ),
  deleteAssignment: (playerId: string) =>
    deleteItem(STORES.PLAYER_ASSIGNMENTS, "playerId", playerId),

  // Local Spell Metadata DB
  loadCustomSpells: () => getAll<StoredSpellMetadata>(STORES.SPELL_METADATA),
  saveCustomSpell: (entry: StoredSpellMetadata) =>
    putItem(
      STORES.SPELL_METADATA,
      "spellKey",
      entry as unknown as Record<string, unknown>
    ),
  replaceCustomSpells: (entries: StoredSpellMetadata[]) =>
    replaceAll(
      STORES.SPELL_METADATA,
      "spellKey",
      entries as unknown as Record<string, unknown>[]
    ),
  deleteCustomSpell: (spellKey: string) =>
    deleteItem(STORES.SPELL_METADATA, "spellKey", spellKey),

  // Monster Templates (GM Library)
  loadMonsterTemplates: () => getAll<MonsterTemplate>(STORES.MONSTER_TEMPLATES),
  saveMonsterTemplate: (tpl: MonsterTemplate) =>
    putItem(
      STORES.MONSTER_TEMPLATES,
      "id",
      tpl as unknown as Record<string, unknown>
    ),
  replaceMonsterTemplates: (templates: MonsterTemplate[]) =>
    replaceAll(
      STORES.MONSTER_TEMPLATES,
      "id",
      templates as unknown as Record<string, unknown>[]
    ),
  deleteMonsterTemplate: (id: string) =>
    deleteItem(STORES.MONSTER_TEMPLATES, "id", id),

  // Planned Encounters
  loadPlannedEncounters: async (): Promise<PlannedEncounter[]> => {
    const list = await getAll<PlannedEncounter>(STORES.PLANNED_ENCOUNTERS);
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  savePlannedEncounter: (enc: PlannedEncounter) =>
    putItem(
      STORES.PLANNED_ENCOUNTERS,
      "id",
      enc as unknown as Record<string, unknown>
    ),
  replacePlannedEncounters: (encounters: PlannedEncounter[]) =>
    replaceAll(
      STORES.PLANNED_ENCOUNTERS,
      "id",
      encounters as unknown as Record<string, unknown>[]
    ),
  deletePlannedEncounter: (id: string) =>
    deleteItem(STORES.PLANNED_ENCOUNTERS, "id", id),

  // Active Battle State
  loadActiveBattle: async (): Promise<ActiveBattleState | null> => {
    const rows = await getAll<ActiveBattleState>(STORES.ACTIVE_BATTLE);
    return rows.find((r) => r.id === "current") ?? rows[0] ?? null;
  },
  saveActiveBattle: (battle: ActiveBattleState | null) =>
    battle
      ? putItem(
          STORES.ACTIVE_BATTLE,
          "id",
          { ...battle, id: "current" } as unknown as Record<string, unknown>
        )
      : clearStore(STORES.ACTIVE_BATTLE),

  // Full Campaign Restore (for 1-Click Import & Cloud Pull)
  restoreCampaignBackup: async (backup: CampaignBackupDocument): Promise<void> => {
    await Promise.all([
      localStore.replaceCharacters(backup.characters),
      localStore.replaceVisualProfiles(backup.visualProfiles),
      localStore.replaceAssignments(backup.assignments),
      localStore.replaceCustomSpells(backup.customSpells),
      localStore.replaceFightSessions(backup.fightSessions),
      localStore.replaceMonsterTemplates(backup.monsterTemplates ?? []),
      localStore.replacePlannedEncounters(backup.plannedEncounters ?? []),
      localStore.saveActiveBattle(backup.activeBattle ?? null),
    ]);
    if (backup.activeSessionId) {
      localStore.setActiveSessionId(backup.activeSessionId);
    }
  },
};
