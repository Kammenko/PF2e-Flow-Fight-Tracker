import { useMemo, useState, type ChangeEvent } from "react";
import {
  Users,
  Globe,
  Upload,
  Download,
  Cloud,
  CloudUpload,
  CloudDownload,
  Sparkles,
  RefreshCw,
  Send,
  Link2,
  Plus,
  Trash2,
  X,
  PawPrint,
  ChevronDown,
  ChevronUp,
  Coffee,
  Sunrise,
} from "lucide-react";
import type {
  CampaignBackupDocument,
  CharacterSheet,
  PartyMemberRef,
  PlayerSheetAssignment,
  SheetKind,
  TokenRef,
  VisualProfile,
} from "../../core/types";
import { parseCampaignBackup } from "../../core/storage";
import { isCloudSyncConfigured } from "../../core/cloudSync";
import {
  createQuickCompanionSheet,
  extractEmbeddedCompanions,
  parsePathbuilderJson,
  SAMPLE_PATHBUILDER_JSON,
} from "../pathbuilder/parser";
import {
  fetchCharacterJsonFromUrl,
  formatShortSourceUrl,
} from "../pathbuilder/urlFetcher";

interface GmPartyPanelProps {
  partyPlayers: PartyMemberRef[];
  characters: CharacterSheet[];
  visualProfiles: VisualProfile[];
  assignments: PlayerSheetAssignment[];
  sceneTokens: TokenRef[];
  fightSessionsCount: number;
  cloudCampaignCode: string;
  autoSyncEnabled: boolean;
  isCloudBusy: boolean;
  lastCloudSyncedAt: number | null;
  cloudError: string | null;
  onChangeCloudCode: (code: string) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onPushToCloud: () => Promise<void>;
  onPullFromCloud: () => Promise<void>;
  onBuildCampaignBackup: () => CampaignBackupDocument;
  onRestoreCampaignBackup: (backup: CampaignBackupDocument) => Promise<void>;
  onImportCharacter: (sheet: CharacterSheet) => void;
  onUpdateCharacter: (sheet: CharacterSheet) => void;
  onDeleteCharacter: (characterKey: string) => void;
  onSaveVisualProfile: (profile: VisualProfile) => void;
  onUpdatePlayerAssignment: (
    playerId: string,
    playerName: string,
    characterKeys: string[] | null
  ) => void;
  onPushPlayerSheets: (
    playerId: string,
    playerName: string,
    sheets: CharacterSheet[]
  ) => Promise<void>;
  onPartyTenMinRest?: (refocusAll: boolean) => void;
  onPartyDailyPrep?: () => void;
}

interface MergedPlayerRow {
  playerId: string;
  playerName: string;
  color?: string;
  isOnline: boolean;
  characterKeys: string[];
}

const SHEET_KIND_LABELS: Record<SheetKind, string> = {
  character: "Character",
  companion: "Companion",
  familiar: "Familiar",
  eidolon: "Eidolon",
  pet: "Pet",
};

export function GmPartyPanel({
  partyPlayers,
  characters,
  visualProfiles,
  assignments,
  sceneTokens,
  fightSessionsCount,
  cloudCampaignCode,
  autoSyncEnabled,
  isCloudBusy,
  lastCloudSyncedAt,
  cloudError,
  onChangeCloudCode,
  onToggleAutoSync,
  onPushToCloud,
  onPullFromCloud,
  onBuildCampaignBackup,
  onRestoreCampaignBackup,
  onImportCharacter,
  onUpdateCharacter,
  onDeleteCharacter,
  onSaveVisualProfile,
  onUpdatePlayerAssignment,
  onPushPlayerSheets,
  onPartyTenMinRest,
  onPartyDailyPrep,
}: GmPartyPanelProps) {
  const [drawer, setDrawer] = useState<"none" | "url" | "paste" | "companion">("none");
  const [urlInput, setUrlInput] = useState("");
  const [rawJson, setRawJson] = useState("");
  const [newPlayerName, setNewPlayerName] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [refreshingKey, setRefreshingKey] = useState<string | null>(null);
  const [expandedVisualKey, setExpandedVisualKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [refocusOnPartyRest, setRefocusOnPartyRest] = useState<boolean>(true);
  const [confirmDailyPrep, setConfirmDailyPrep] = useState<boolean>(false);

  // Quick Companion / Pet form state
  const [compName, setCompName] = useState("");
  const [compKind, setCompKind] = useState<SheetKind>("companion");
  const [compLevel, setCompLevel] = useState("5");
  const [compAc, setCompAc] = useState("21");
  const [compHp, setCompHp] = useState("46");
  const [compAttack, setCompAttack] = useState("Jaws");
  const [compAttackBonus, setCompAttackBonus] = useState("11");
  const [compDamageDie, setCompDamageDie] = useState("d8");
  const [compDamageBonus, setCompDamageBonus] = useState("4");
  const [compSpells, setCompSpells] = useState("");
  const [compAssignPlayerId, setCompAssignPlayerId] = useState("");

  const charByKey = useMemo(
    () => new Map(characters.map((c) => [c.characterKey, c])),
    [characters]
  );

  const profileByKey = useMemo(
    () => new Map(visualProfiles.map((p) => [p.characterKey, p])),
    [visualProfiles]
  );

  const playerRows = useMemo<MergedPlayerRow[]>(() => {
    const rows: MergedPlayerRow[] = [];
    const matchedAssignmentIds = new Set<string>();

    for (const p of partyPlayers) {
      const assignment =
        assignments.find((a) => a.playerId === p.id) ??
        assignments.find(
          (a) => a.playerName.toLowerCase() === p.name.toLowerCase()
        );
      if (assignment) {
        matchedAssignmentIds.add(assignment.playerId);
      }
      rows.push({
        playerId: p.id,
        playerName: p.name,
        color: p.color,
        isOnline: true,
        characterKeys: assignment?.characterKeys ?? [],
      });
    }

    for (const a of assignments) {
      if (matchedAssignmentIds.has(a.playerId)) continue;
      rows.push({
        playerId: a.playerId,
        playerName: a.playerName,
        isOnline: false,
        characterKeys: a.characterKeys,
      });
    }

    return rows;
  }, [partyPlayers, assignments]);

  const urlLinkedCharacters = useMemo(
    () => characters.filter((c) => Boolean(c.sourceUrl)),
    [characters]
  );

  const resolveSheetsForKeys = (
    keys: string[],
    overrideMap?: Map<string, CharacterSheet>
  ): CharacterSheet[] => {
    return keys
      .map((k) => overrideMap?.get(k) ?? charByKey.get(k))
      .filter((s): s is CharacterSheet => Boolean(s));
  };

  const handleParseSheet = (
    jsonText: string,
    options?: { sourceUrl?: string; existing?: CharacterSheet }
  ): CharacterSheet | null => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const existing =
        options?.existing ??
        characters.find((c) => {
          if (options?.sourceUrl && c.sourceUrl === options.sourceUrl) return true;
          try {
            const parsed = JSON.parse(jsonText);
            const name = parsed?.build?.name ?? parsed?.name;
            return name && c.name.toLowerCase() === String(name).trim().toLowerCase();
          } catch {
            return false;
          }
        });

      const sheet = parsePathbuilderJson(jsonText, existing, options?.sourceUrl);
      onImportCharacter(sheet);

      const embeddedCompanions = extractEmbeddedCompanions(
        jsonText,
        sheet,
        characters
      );
      for (const companion of embeddedCompanions) {
        onImportCharacter(companion);
      }

      const compNote =
        embeddedCompanions.length > 0
          ? ` + ${embeddedCompanions.length} companion/familiar detected`
          : "";
      setStatusMsg(
        `Loaded ${sheet.name} (Lv ${sheet.level} ${sheet.className})${compNote}.`
      );
      setRawJson("");
      setDrawer("none");
      return sheet;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to parse sheet JSON.");
      return null;
    }
  };

  const handleFetchUrl = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setIsBusy(true);
    try {
      const { normalizedUrl, rawJson: fetched } = await fetchCharacterJsonFromUrl(
        urlInput
      );
      handleParseSheet(fetched, { sourceUrl: normalizedUrl });
      setUrlInput("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to fetch sheet URL.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        handleParseSheet(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleCreateQuickCompanion = async () => {
    if (!compName.trim()) return;
    setErrorMsg(null);
    const companion = createQuickCompanionSheet({
      name: compName,
      sheetKind: compKind,
      level: Number(compLevel) || 1,
      ac: Number(compAc) || 16,
      maxHp: Number(compHp) || 20,
      attackName: compAttack,
      attackBonus: Number(compAttackBonus) || 6,
      damageDie: compDamageDie,
      damageBonus: Number(compDamageBonus) || 2,
      spellsCsv: compSpells,
    });
    onImportCharacter(companion);

    const targetRow = playerRows.find((r) => r.playerId === compAssignPlayerId);
    if (targetRow) {
      const nextKeys = Array.from(
        new Set([...targetRow.characterKeys, companion.characterKey])
      );
      onUpdatePlayerAssignment(targetRow.playerId, targetRow.playerName, nextKeys);
      const override = new Map([[companion.characterKey, companion]]);
      await onPushPlayerSheets(
        targetRow.playerId,
        targetRow.playerName,
        resolveSheetsForKeys(nextKeys, override)
      );
      setStatusMsg(
        `Created ${companion.name} (${SHEET_KIND_LABELS[compKind]}) and pushed to ${targetRow.playerName}.`
      );
    } else {
      setStatusMsg(`Created ${companion.name} (${SHEET_KIND_LABELS[compKind]}).`);
    }

    setCompName("");
    setCompSpells("");
    setDrawer("none");
  };

  const handleRefreshSheet = async (sheet: CharacterSheet) => {
    if (!sheet.sourceUrl) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setRefreshingKey(sheet.characterKey);
    try {
      const { normalizedUrl, rawJson: fetched } = await fetchCharacterJsonFromUrl(
        sheet.sourceUrl
      );
      const updated = parsePathbuilderJson(fetched, sheet, normalizedUrl);
      onImportCharacter(updated);

      const override = new Map([[updated.characterKey, updated]]);
      const affectedRows = playerRows.filter((r) =>
        r.characterKeys.includes(updated.characterKey)
      );
      for (const row of affectedRows) {
        await onPushPlayerSheets(
          row.playerId,
          row.playerName,
          resolveSheetsForKeys(row.characterKeys, override)
        );
      }

      setStatusMsg(
        affectedRows.length > 0
          ? `Refreshed ${updated.name} (Lv ${updated.level}) and synced ${affectedRows.map((r) => r.playerName).join(", ")}.`
          : `Refreshed ${updated.name} (Lv ${updated.level}).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${sheet.name}: ${err.message}`
          : `Failed to refresh ${sheet.name}.`
      );
    } finally {
      setRefreshingKey(null);
    }
  };

  const handleRefreshAll = async () => {
    if (urlLinkedCharacters.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setIsBusy(true);

    const updatedMap = new Map<string, CharacterSheet>();
    const errors: string[] = [];

    for (const sheet of urlLinkedCharacters) {
      if (!sheet.sourceUrl) continue;
      try {
        const { normalizedUrl, rawJson: fetched } = await fetchCharacterJsonFromUrl(
          sheet.sourceUrl
        );
        const updated = parsePathbuilderJson(fetched, sheet, normalizedUrl);
        onImportCharacter(updated);
        updatedMap.set(updated.characterKey, updated);
      } catch (err) {
        errors.push(
          `${sheet.name}: ${err instanceof Error ? err.message : "fetch failed"}`
        );
      }
    }

    for (const row of playerRows) {
      const hasUpdated = row.characterKeys.some((k) => updatedMap.has(k));
      if (!hasUpdated) continue;
      await onPushPlayerSheets(
        row.playerId,
        row.playerName,
        resolveSheetsForKeys(row.characterKeys, updatedMap)
      );
    }

    setIsBusy(false);
    if (errors.length > 0) setErrorMsg(errors.join(" | "));
    if (updatedMap.size > 0) {
      setStatusMsg(
        `Refreshed ${updatedMap.size} sheet${updatedMap.size === 1 ? "" : "s"} and synced assigned players.`
      );
    }
  };

  const handleAddSheetToPlayer = async (
    row: MergedPlayerRow,
    characterKey: string
  ) => {
    if (!characterKey) return;
    const sheet = charByKey.get(characterKey);
    if (!sheet) return;

    // Also include any embedded companions owned by this PC if not already assigned
    const ownedCompanions = characters
      .filter((c) => c.ownerCharacterKey === characterKey)
      .map((c) => c.characterKey);

    const nextKeys = Array.from(
      new Set([...row.characterKeys, characterKey, ...ownedCompanions])
    );
    onUpdatePlayerAssignment(row.playerId, row.playerName, nextKeys);
    await onPushPlayerSheets(
      row.playerId,
      row.playerName,
      resolveSheetsForKeys(nextKeys)
    );
    setStatusMsg(
      `Assigned ${sheet.name}${ownedCompanions.length > 0 ? ` (+${ownedCompanions.length} companion)` : ""} → ${row.playerName}.`
    );
  };

  const handleRemoveSheetFromPlayer = async (
    row: MergedPlayerRow,
    characterKey: string
  ) => {
    const nextKeys = row.characterKeys.filter((k) => k !== characterKey);
    onUpdatePlayerAssignment(row.playerId, row.playerName, nextKeys);
    await onPushPlayerSheets(
      row.playerId,
      row.playerName,
      resolveSheetsForKeys(nextKeys)
    );
  };

  const handleAddPrepPlayer = () => {
    const trimmed = newPlayerName.trim();
    if (!trimmed) return;
    const alreadyExists = playerRows.some(
      (r) => r.playerName.toLowerCase() === trimmed.toLowerCase()
    );
    if (alreadyExists) {
      setErrorMsg(`Player "${trimmed}" is already in the list.`);
      return;
    }
    const prepId = `prep:${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    onUpdatePlayerAssignment(prepId, trimmed, []);
    setNewPlayerName("");
    setErrorMsg(null);
    setStatusMsg(
      `Added ${trimmed}. When they join the OBR room with this name, their sheets auto-sync.`
    );
  };

  const updateProfileField = (
    characterKey: string,
    field: "appearance" | "gear" | "spellVfxStyle",
    value: string
  ) => {
    const existing = profileByKey.get(characterKey);
    onSaveVisualProfile({
      characterKey,
      appearance: existing?.appearance ?? "",
      gear: existing?.gear ?? "",
      spellVfxStyle: existing?.spellVfxStyle ?? "",
      [field]: value,
      updatedAt: Date.now(),
    });
  };

  const handleExportCampaignFile = () => {
    const backup = onBuildCampaignBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pf2e-flow-campaign-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setErrorMsg(null);
    setStatusMsg(
      `Exported campaign backup (${backup.characters.length} sheets, ${backup.fightSessions.length} fight sessions).`
    );
  };

  const handleImportCampaignFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (typeof reader.result !== "string") {
          throw new Error("Could not read backup file.");
        }
        const parsed = parseCampaignBackup(JSON.parse(reader.result));
        await onRestoreCampaignBackup(parsed);
        setErrorMsg(null);
        setStatusMsg(
          `Restored campaign: ${parsed.characters.length} sheets, ${parsed.fightSessions.length} fight sessions, ${parsed.customSpells.length} custom spells.`
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to import campaign backup."
        );
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const cloudAvailable = isCloudSyncConfigured();

  return (
    <div className="panel-stack">
      {/* Add Sheets & Companions to GM Roster */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Users size={15} /> GM Party Roster
          </h2>
          <div className="btn-row">
            <button
              type="button"
              className={`btn btn-xs ${drawer === "url" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setDrawer((d) => (d === "url" ? "none" : "url"))}
              title="Add a player or companion sheet via Pathbuilder URL or Build ID"
            >
              <Globe size={12} /> URL
            </button>
            <label className="btn btn-secondary btn-xs file-btn">
              <Upload size={12} /> File
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                hidden
              />
            </label>
            <button
              type="button"
              className={`btn btn-xs ${drawer === "companion" ? "btn-primary" : "btn-secondary"}`}
              onClick={() =>
                setDrawer((d) => (d === "companion" ? "none" : "companion"))
              }
              title="Quick-create a Pet, Companion, Familiar, or Eidolon sheet"
            >
              <PawPrint size={12} /> Pet
            </button>
            <button
              type="button"
              className={`btn btn-xs ${drawer === "paste" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setDrawer((d) => (d === "paste" ? "none" : "paste"))}
            >
              Paste
            </button>
            <button
              type="button"
              className="btn btn-accent btn-xs"
              onClick={() => handleParseSheet(SAMPLE_PATHBUILDER_JSON)}
              title="Add sample Lv 5 Wizard"
            >
              <Sparkles size={12} />
            </button>
          </div>
        </div>

        {drawer === "url" && (
          <div className="stack-sm">
            <label className="field-label" htmlFor="gm-url-input">
              Pathbuilder Build ID, Share Link, or Raw JSON URL
            </label>
            <input
              id="gm-url-input"
              className="input"
              type="text"
              placeholder="e.g. 123456 or https://pathbuilder2e.com/json.php?id=123456"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && urlInput.trim() && !isBusy) {
                  void handleFetchUrl();
                }
              }}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!urlInput.trim() || isBusy}
              onClick={() => void handleFetchUrl()}
            >
              <Globe size={14} /> {isBusy ? "Fetching..." : "Add Sheet from URL"}
            </button>
          </div>
        )}

        {drawer === "paste" && (
          <div className="stack-sm">
            <textarea
              className="textarea"
              rows={4}
              placeholder='Paste Pathbuilder 2e JSON ({ "success": true, "build": { ... } })'
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!rawJson.trim()}
              onClick={() => handleParseSheet(rawJson)}
            >
              Add Sheet to Roster
            </button>
          </div>
        )}

        {drawer === "companion" && (
          <div className="stack-xs">
            <div className="two-col">
              <div>
                <label className="field-label" htmlFor="comp-name">
                  Pet / Companion Name
                </label>
                <input
                  id="comp-name"
                  className="input input-xs"
                  type="text"
                  placeholder="e.g. Ember Fox"
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="comp-kind">
                  Type
                </label>
                <select
                  id="comp-kind"
                  className="select"
                  value={compKind}
                  onChange={(e) => setCompKind(e.target.value as SheetKind)}
                >
                  <option value="companion">Companion</option>
                  <option value="familiar">Familiar</option>
                  <option value="eidolon">Eidolon</option>
                  <option value="pet">Pet / Summon</option>
                </select>
              </div>
            </div>

            <div className="three-col">
              <div>
                <label className="field-label" htmlFor="comp-lv">Level</label>
                <input
                  id="comp-lv"
                  className="input input-xs"
                  type="number"
                  min={1}
                  value={compLevel}
                  onChange={(e) => setCompLevel(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="comp-ac">AC</label>
                <input
                  id="comp-ac"
                  className="input input-xs"
                  type="number"
                  value={compAc}
                  onChange={(e) => setCompAc(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="comp-hp">Max HP</label>
                <input
                  id="comp-hp"
                  className="input input-xs"
                  type="number"
                  value={compHp}
                  onChange={(e) => setCompHp(e.target.value)}
                />
              </div>
            </div>

            <div className="three-col">
              <div>
                <label className="field-label" htmlFor="comp-atk">Strike Name</label>
                <input
                  id="comp-atk"
                  className="input input-xs"
                  type="text"
                  placeholder="Jaws"
                  value={compAttack}
                  onChange={(e) => setCompAttack(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="comp-tohit">+Hit / Die</label>
                <div className="btn-row">
                  <input
                    id="comp-tohit"
                    className="input input-xs"
                    type="number"
                    value={compAttackBonus}
                    onChange={(e) => setCompAttackBonus(e.target.value)}
                  />
                  <input
                    className="input input-xs"
                    type="text"
                    value={compDamageDie}
                    onChange={(e) => setCompDamageDie(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="field-label" htmlFor="comp-dmgb">+Dmg</label>
                <input
                  id="comp-dmgb"
                  className="input input-xs"
                  type="number"
                  value={compDamageBonus}
                  onChange={(e) => setCompDamageBonus(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="comp-spells">
                Spells (optional, comma-separated)
              </label>
              <input
                id="comp-spells"
                className="input input-xs"
                type="text"
                placeholder="e.g. Breathe Fire, Electric Arc"
                value={compSpells}
                onChange={(e) => setCompSpells(e.target.value)}
              />
            </div>

            {playerRows.length > 0 && (
              <div>
                <label className="field-label" htmlFor="comp-owner">
                  Assign Directly to Player
                </label>
                <select
                  id="comp-owner"
                  className="select"
                  value={compAssignPlayerId}
                  onChange={(e) => setCompAssignPlayerId(e.target.value)}
                >
                  <option value="">— Add to Roster Only —</option>
                  {playerRows.map((r) => (
                    <option key={r.playerId} value={r.playerId}>
                      {r.playerName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!compName.trim()}
              onClick={() => void handleCreateQuickCompanion()}
            >
              <PawPrint size={13} /> Create Companion Sheet
            </button>
          </div>
        )}

        {errorMsg && <p className="alert alert-error">{errorMsg}</p>}
        {statusMsg && <p className="alert alert-success">{statusMsg}</p>}

        {urlLinkedCharacters.length > 0 && (
          <div className="btn-row-spread">
            <span className="row-sub">
              {urlLinkedCharacters.length} URL-linked sheet
              {urlLinkedCharacters.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={isBusy}
              onClick={() => void handleRefreshAll()}
            >
              <RefreshCw size={12} className={isBusy ? "spin" : ""} /> Refresh All
            </button>
          </div>
        )}
      </section>

      {/* Connect Players <-> Character + Pet/Companion Sheets */}
      <section className="card">
        <div className="card-header">
          <h3 className="card-title">Player Connections</h3>
          <span className="badge">Players See Only Their Own</span>
        </div>

        <div className="prep-player-row">
          <input
            className="input input-xs"
            type="text"
            placeholder="Pre-add player by OBR name..."
            value={newPlayerName}
            onChange={(e) => setNewPlayerName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAddPrepPlayer();
            }}
          />
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            disabled={!newPlayerName.trim()}
            onClick={handleAddPrepPlayer}
          >
            <Plus size={12} /> Add
          </button>
        </div>

        {playerRows.length === 0 ? (
          <div className="empty-state-inline">
            No players in the room yet. Pre-add players by OBR name above or wait for
            them to join.
          </div>
        ) : (
          <div className="list-stack">
            {playerRows.map((row) => {
              const assignedSheets = resolveSheetsForKeys(row.characterKeys);
              const unassignedSheets = characters.filter(
                (c) => !row.characterKeys.includes(c.characterKey)
              );

              return (
                <div key={row.playerId} className="player-assign-card">
                  <div className="card-header">
                    <div className="player-identity">
                      <span
                        className="player-dot"
                        style={{
                          background: row.isOnline
                            ? row.color ?? "#22c55e"
                            : "#52525b",
                        }}
                      />
                      <strong>{row.playerName}</strong>
                      <span className="pill">
                        {row.isOnline ? "Online" : "Prepped"}
                      </span>
                    </div>

                    <div className="btn-row">
                      {assignedSheets.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          onClick={async () => {
                            await onPushPlayerSheets(
                              row.playerId,
                              row.playerName,
                              assignedSheets
                            );
                            setStatusMsg(
                              `Synced ${assignedSheets.length} sheet${assignedSheets.length === 1 ? "" : "s"} to ${row.playerName}.`
                            );
                          }}
                          title="Push all assigned sheets & companions to this player"
                        >
                          <Send size={11} /> Push
                        </button>
                      )}
                      {!row.isOnline && (
                        <button
                          type="button"
                          className="btn-icon"
                          title="Remove prepped player slot"
                          onClick={() =>
                            onUpdatePlayerAssignment(row.playerId, row.playerName, null)
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Assigned Sheets (Main PC + Pets / Companions / Familiars) */}
                  {assignedSheets.length > 0 && (
                    <div className="assigned-sheets-stack">
                      {assignedSheets.map((sheet) => {
                        const kind = sheet.sheetKind ?? "character";
                        const vp = profileByKey.get(sheet.characterKey);
                        const isVisualsOpen =
                          expandedVisualKey === `${row.playerId}:${sheet.characterKey}`;

                        return (
                          <div key={sheet.characterKey} className="assigned-sheet-item">
                            <div className="card-header">
                              <div className="player-identity">
                                {kind !== "character" && <PawPrint size={12} />}
                                <span className="row-title">{sheet.name}</span>
                                <span className="pill">
                                  {SHEET_KIND_LABELS[kind]}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn-icon"
                                title={`Unassign ${sheet.name} from ${row.playerName}`}
                                onClick={() =>
                                  void handleRemoveSheetFromPlayer(
                                    row,
                                    sheet.characterKey
                                  )
                                }
                              >
                                <X size={12} />
                              </button>
                            </div>

                            <div className="row-sub">
                              Lv {sheet.level} {sheet.className} · AC {sheet.ac} · HP{" "}
                              {sheet.currentHp}/{sheet.maxHp}
                              {sheet.sourceUrl
                                ? ` · ${formatShortSourceUrl(sheet.sourceUrl)}`
                                : ""}
                            </div>

                            <div className="field-row">
                              <label
                                className="field-label"
                                htmlFor={`tok-${row.playerId}-${sheet.characterKey}`}
                              >
                                <Link2 size={11} /> Map Token
                              </label>
                              <select
                                id={`tok-${row.playerId}-${sheet.characterKey}`}
                                className="select"
                                value={sheet.linkedTokenId ?? ""}
                                onChange={(e) => {
                                  const updated: CharacterSheet = {
                                    ...sheet,
                                    linkedTokenId: e.target.value || undefined,
                                  };
                                  onUpdateCharacter(updated);
                                  const override = new Map([
                                    [updated.characterKey, updated],
                                  ]);
                                  void onPushPlayerSheets(
                                    row.playerId,
                                    row.playerName,
                                    resolveSheetsForKeys(row.characterKeys, override)
                                  );
                                }}
                              >
                                <option value="">— Unlinked —</option>
                                {sceneTokens.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="btn-row">
                              {sheet.sourceUrl && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-xs"
                                  disabled={refreshingKey === sheet.characterKey}
                                  onClick={() => void handleRefreshSheet(sheet)}
                                >
                                  <RefreshCw
                                    size={11}
                                    className={
                                      refreshingKey === sheet.characterKey ? "spin" : ""
                                    }
                                  />{" "}
                                  Refresh
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() =>
                                  setExpandedVisualKey(
                                    isVisualsOpen
                                      ? null
                                      : `${row.playerId}:${sheet.characterKey}`
                                  )
                                }
                              >
                                <Sparkles size={11} /> Visuals{" "}
                                {isVisualsOpen ? (
                                  <ChevronUp size={11} />
                                ) : (
                                  <ChevronDown size={11} />
                                )}
                              </button>
                            </div>

                            {isVisualsOpen && (
                              <div className="stack-xs" style={{ paddingTop: 4 }}>
                                <input
                                  className="input input-xs"
                                  type="text"
                                  placeholder="Appearance (for Flow storyboard)"
                                  value={vp?.appearance ?? ""}
                                  onChange={(e) =>
                                    updateProfileField(
                                      sheet.characterKey,
                                      "appearance",
                                      e.target.value
                                    )
                                  }
                                />
                                <input
                                  className="input input-xs"
                                  type="text"
                                  placeholder="Signature gear / features"
                                  value={vp?.gear ?? ""}
                                  onChange={(e) =>
                                    updateProfileField(
                                      sheet.characterKey,
                                      "gear",
                                      e.target.value
                                    )
                                  }
                                />
                                <input
                                  className="input input-xs"
                                  type="text"
                                  placeholder="Spell / attack VFX style"
                                  value={vp?.spellVfxStyle ?? ""}
                                  onChange={(e) =>
                                    updateProfileField(
                                      sheet.characterKey,
                                      "spellVfxStyle",
                                      e.target.value
                                    )
                                  }
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add another sheet (Primary PC or Pet/Companion/Familiar) */}
                  {unassignedSheets.length > 0 && (
                    <select
                      className="select"
                      aria-label={`Add sheet or companion to ${row.playerName}`}
                      value=""
                      onChange={(e) => {
                        if (e.target.value) {
                          void handleAddSheetToPlayer(row, e.target.value);
                        }
                      }}
                    >
                      <option value="">
                        {assignedSheets.length === 0
                          ? "+ Connect character sheet..."
                          : "+ Add pet / companion / extra sheet..."}
                      </option>
                      {unassignedSheets.map((c) => (
                        <option key={c.characterKey} value={c.characterKey}>
                          {c.name} ({SHEET_KIND_LABELS[c.sheetKind ?? "character"]} · Lv{" "}
                          {c.level} {c.className})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Roster Library (Collapsible) */}
      {characters.length > 0 && (
        <details className="disclosure">
          <summary>
            <span className="disclosure-summary-main">Sheet Library</span>
            <span className="badge">{characters.length}</span>
          </summary>
          <div className="disclosure-body">
            <div className="list-stack">
              {characters.map((sheet) => {
                const kind = sheet.sheetKind ?? "character";
                const owners = playerRows
                  .filter((r) => r.characterKeys.includes(sheet.characterKey))
                  .map((r) => r.playerName);

                return (
                  <div key={sheet.characterKey} className="list-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="row-title">
                        {sheet.name}{" "}
                        <span className="pill">{SHEET_KIND_LABELS[kind]}</span>
                      </div>
                      <div className="row-sub">
                        Lv {sheet.level} {sheet.className}
                        {owners.length > 0
                          ? ` · ${owners.join(", ")}`
                          : " · Unassigned"}
                      </div>
                    </div>
                    <div className="btn-row">
                      <select
                        className="select select-compact"
                        aria-label={`Sheet type for ${sheet.name}`}
                        value={kind}
                        onChange={(e) =>
                          onUpdateCharacter({
                            ...sheet,
                            sheetKind: e.target.value as SheetKind,
                          })
                        }
                      >
                        <option value="character">PC</option>
                        <option value="companion">Comp</option>
                        <option value="familiar">Fam</option>
                        <option value="eidolon">Eid</option>
                        <option value="pet">Pet</option>
                      </select>
                      {sheet.sourceUrl && (
                        <button
                          type="button"
                          className="btn-icon"
                          disabled={refreshingKey === sheet.characterKey}
                          onClick={() => void handleRefreshSheet(sheet)}
                          title="Refresh from URL"
                        >
                          <RefreshCw
                            size={12}
                            className={
                              refreshingKey === sheet.characterKey ? "spin" : ""
                            }
                          />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-icon"
                        onClick={() => onDeleteCharacter(sheet.characterKey)}
                        title="Delete sheet from GM roster"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      )}

      {/* GM Exploration Rest & Daily Prep Controls (Collapsible) */}
      {characters.length > 0 && (onPartyTenMinRest || onPartyDailyPrep) && (
        <details className="disclosure">
          <summary>
            <span className="disclosure-summary-main">
              <Coffee size={13} /> Party Rest &amp; Daily Prep
            </span>
            <span className="badge">{characters.length} sheets</span>
          </summary>
          <div className="disclosure-body">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={refocusOnPartyRest}
                onChange={(e) => setRefocusOnPartyRest(e.target.checked)}
              />
              <span>Restore +1 Focus Point on Party 10-Min Rest</span>
            </label>
            <div className="two-col">
              {onPartyTenMinRest && (
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => {
                    onPartyTenMinRest(refocusOnPartyRest);
                    setStatusMsg(
                      `Applied Party 10-Min Rest across ${characters.length} sheets.`
                    );
                  }}
                >
                  <Coffee size={12} /> Party 10-Min Rest
                </button>
              )}
              {onPartyDailyPrep && !confirmDailyPrep && (
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => setConfirmDailyPrep(true)}
                >
                  <Sunrise size={12} /> Daily Prep (All)
                </button>
              )}
              {onPartyDailyPrep && confirmDailyPrep && (
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  onClick={() => {
                    onPartyDailyPrep();
                    setConfirmDailyPrep(false);
                    setStatusMsg(
                      `Daily Prep complete for all ${characters.length} sheets (Full HP, Slots, Focus, Hero Pts = 1).`
                    );
                  }}
                >
                  Confirm Daily Prep?
                </button>
              )}
            </div>
            {confirmDailyPrep && (
              <div className="row-sub">
                Restores full HP, all spell slots &amp; Focus Points, clears Wounded/Dying,
                and resets Hero Points to 1.{" "}
                <button
                  type="button"
                  className="aon-link"
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
                  onClick={() => setConfirmDailyPrep(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </details>
      )}

      {/* Campaign Backup & Optional Cloud Sync (Unified Collapsible) */}
      <details className="disclosure">
        <summary>
          <span className="disclosure-summary-main">
            <Cloud size={13} /> Backup &amp; Cloud Sync
          </span>
          {lastCloudSyncedAt ? (
            <span className="cloud-sync-status">
              Synced{" "}
              {new Date(lastCloudSyncedAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          ) : (
            <span className="badge">
              {characters.length} sheets · {fightSessionsCount} fights
            </span>
          )}
        </summary>
        <div className="disclosure-body">
          <div className="two-col">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={handleExportCampaignFile}
            >
              <Download size={12} /> Export JSON
            </button>
            <label className="btn btn-secondary btn-xs file-btn">
              <Upload size={12} /> Import JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportCampaignFile}
                hidden
              />
            </label>
          </div>

          {cloudAvailable && (
            <div className="stack-xs" style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
              <label className="field-label" htmlFor="cloud-campaign-code">
                Cloud Campaign Code (OBR Room ID or Passphrase)
              </label>
              <input
                id="cloud-campaign-code"
                className="input input-xs"
                type="text"
                placeholder="e.g. abomination-vaults-thursday"
                value={cloudCampaignCode}
                onChange={(e) => onChangeCloudCode(e.target.value)}
              />

              <div className="two-col">
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={isCloudBusy || cloudCampaignCode.trim().length < 4}
                  onClick={() => void onPushToCloud()}
                >
                  <CloudUpload size={12} />{" "}
                  {isCloudBusy ? "Syncing..." : "Push to Cloud"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={isCloudBusy || cloudCampaignCode.trim().length < 4}
                  onClick={() => void onPullFromCloud()}
                >
                  <CloudDownload size={12} /> Pull from Cloud
                </button>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => onToggleAutoSync(e.target.checked)}
                />
                <span>Auto-Sync changes to cloud (2s debounce)</span>
              </label>

              {cloudError && <p className="alert alert-error">{cloudError}</p>}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
