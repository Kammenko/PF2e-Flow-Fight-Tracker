import { DB_NAME, DB_VERSION } from "./constants";
import type {
  CharacterSheet,
  CombatEvent,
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
  PENDING_SAVES: "pending_saves",
  PLAYER_ASSIGNMENTS: "player_assignments",
  SPELL_METADATA: "spell_metadata",
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

const LS_PREFIX = "pf2e_flow_fallback_";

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
        if (!db.objectStoreNames.contains(STORES.PENDING_SAVES)) {
          db.createObjectStore(STORES.PENDING_SAVES, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.PLAYER_ASSIGNMENTS)) {
          db.createObjectStore(STORES.PLAYER_ASSIGNMENTS, { keyPath: "playerId" });
        }
        if (!db.objectStoreNames.contains(STORES.SPELL_METADATA)) {
          db.createObjectStore(STORES.SPELL_METADATA, { keyPath: "spellKey" });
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

export const localStore = {
  // Characters
  loadCharacters: () => getAll<CharacterSheet>(STORES.CHARACTERS),
  saveCharacter: (char: CharacterSheet) =>
    putItem(STORES.CHARACTERS, "characterKey", char as unknown as Record<string, unknown>),
  replaceCharacters: async (chars: CharacterSheet[]) => {
    await clearStore(STORES.CHARACTERS);
    for (const c of chars) {
      await putItem(
        STORES.CHARACTERS,
        "characterKey",
        c as unknown as Record<string, unknown>
      );
    }
  },
  deleteCharacter: (characterKey: string) =>
    deleteItem(STORES.CHARACTERS, "characterKey", characterKey),

  // Visual Profiles (persisted independently so they survive Pathbuilder re-imports)
  loadVisualProfiles: () => getAll<VisualProfile>(STORES.VISUAL_PROFILES),
  saveVisualProfile: (profile: VisualProfile) =>
    putItem(STORES.VISUAL_PROFILES, "characterKey", profile as unknown as Record<string, unknown>),

  // Session Resources (expended spell slots & focus points)
  loadResources: () => getAll<SessionResources>(STORES.RESOURCES),
  saveResources: (res: SessionResources) =>
    putItem(STORES.RESOURCES, "characterKey", res as unknown as Record<string, unknown>),

  // Combat Log
  loadCombatLog: async () => {
    const events = await getAll<CombatEvent>(STORES.COMBAT_LOG);
    return events.sort((a, b) => a.timestamp - b.timestamp);
  },
  saveCombatEvent: (event: CombatEvent) =>
    putItem(STORES.COMBAT_LOG, "id", event as unknown as Record<string, unknown>),
  clearCombatLog: () => clearStore(STORES.COMBAT_LOG),

  // Pending GM Saves
  loadPendingSaves: async () => {
    const saves = await getAll<SaveRequestPayload>(STORES.PENDING_SAVES);
    return saves.sort((a, b) => a.timestamp - b.timestamp);
  },
  savePendingSave: (req: SaveRequestPayload) =>
    putItem(STORES.PENDING_SAVES, "id", req as unknown as Record<string, unknown>),
  deletePendingSave: (id: string) => deleteItem(STORES.PENDING_SAVES, "id", id),

  // GM Player <-> Character Sheet Assignments (with backward-compat migration)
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
  deleteAssignment: (playerId: string) =>
    deleteItem(STORES.PLAYER_ASSIGNMENTS, "playerId", playerId),

  // Local Spell Metadata DB (overrides / extends built-in PF2E_SPELL_DICT)
  loadCustomSpells: () => getAll<StoredSpellMetadata>(STORES.SPELL_METADATA),
  saveCustomSpell: (entry: StoredSpellMetadata) =>
    putItem(
      STORES.SPELL_METADATA,
      "spellKey",
      entry as unknown as Record<string, unknown>
    ),
  deleteCustomSpell: (spellKey: string) =>
    deleteItem(STORES.SPELL_METADATA, "spellKey", spellKey),
};
