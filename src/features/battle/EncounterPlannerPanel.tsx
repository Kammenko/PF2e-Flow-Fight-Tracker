import { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Plus,
  Trash2,
  MapPin,
  EyeOff,
  Link2,
  Crosshair,
  Sparkles,
  Upload,
  Download,
} from "lucide-react";
import type {
  CharacterSheet,
  MonsterTemplate,
  PlannedEncounter,
  PlannedMonsterSlot,
  TokenRef,
} from "../../core/types";
import { computeEncounterThreat } from "./battleEngine";
import { exportEncounterToJson, parseEncounterImport } from "./encounterImport";
import { getBestiaryTemplates } from "./monsterCatalog";
import { startPinSpotMode } from "./tokenSpawner";

interface EncounterPlannerPanelProps {
  encounters: PlannedEncounter[];
  customTemplates: MonsterTemplate[];
  characters: CharacterSheet[];
  gmSceneTokens: TokenRef[];
  isObrAvailable: boolean;
  catalogVersion?: number;
  selectedEncounterId?: string;
  onSelectEncounter?: (id: string) => void;
  onSaveTemplate?: (tpl: MonsterTemplate) => void;
  onSaveEncounter: (encounter: PlannedEncounter) => void;
  onDeleteEncounter: (id: string) => void;
  onStartEncounter: (
    encounter: PlannedEncounter,
    opts: { spawnPlannedUnplaced: boolean }
  ) => Promise<void>;
  onRemotePinSpot?: (encounterId: string, slotId: string) => void;
}

export function EncounterPlannerPanel({
  encounters,
  customTemplates,
  characters,
  gmSceneTokens,
  isObrAvailable,
  catalogVersion = 0,
  selectedEncounterId,
  onSelectEncounter,
  onSaveTemplate,
  onSaveEncounter,
  onDeleteEncounter,
  onStartEncounter,
  onRemotePinSpot,
}: EncounterPlannerPanelProps) {
  const [localSelectedId, setLocalSelectedId] = useState<string>(
    encounters[0]?.id ?? ""
  );
  const [pinningSlotId, setPinningSlotId] = useState<string | null>(null);
  const [quickAddTemplateId, setQuickAddTemplateId] = useState<string>("");
  const [isStarting, setIsStarting] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const pinCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      pinCleanupRef.current?.();
      pinCleanupRef.current = null;
    };
  }, []);

  const activeId = selectedEncounterId || localSelectedId || encounters[0]?.id || "";
  const selectedEncounter =
    encounters.find((e) => e.id === activeId) ?? encounters[0] ?? null;

  const allTemplates = useMemo(() => {
    void catalogVersion;
    const map = new Map<string, MonsterTemplate>();
    for (const m of getBestiaryTemplates()) map.set(m.id, m);
    for (const m of customTemplates) map.set(m.id, m);
    return Array.from(map.values()).sort(
      (a, b) => a.level - b.level || a.name.localeCompare(b.name)
    );
  }, [customTemplates, catalogVersion]);

  const tplById = useMemo(
    () => new Map(allTemplates.map((t) => [t.id, t])),
    [allTemplates]
  );

  const avgPartyLevel = useMemo(() => {
    const pcs = characters.filter((c) => (c.sheetKind ?? "character") === "character");
    if (pcs.length === 0) return 1;
    return Math.round(pcs.reduce((sum, c) => sum + c.level, 0) / pcs.length);
  }, [characters]);

  const threat = selectedEncounter
    ? computeEncounterThreat(selectedEncounter.slots, allTemplates, avgPartyLevel)
    : null;

  const selectEnc = (id: string) => {
    setLocalSelectedId(id);
    onSelectEncounter?.(id);
  };

  const handleCreateEncounter = () => {
    const fresh: PlannedEncounter = {
      id: `enc-${crypto.randomUUID().slice(0, 8)}`,
      name: `Planned Fight ${encounters.length + 1}`,
      setting: "",
      includePartyPcs: true,
      slots: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    onSaveEncounter(fresh);
    selectEnc(fresh.id);
  };

  const updateSelected = (patch: Partial<PlannedEncounter>) => {
    if (!selectedEncounter) return;
    onSaveEncounter({
      ...selectedEncounter,
      ...patch,
      updatedAt: Date.now(),
    });
  };

  const handleAddMonsterSlots = (tpl: MonsterTemplate, count: number) => {
    if (!selectedEncounter) return;
    const existingSame = selectedEncounter.slots.filter(
      (s) => s.templateId === tpl.id
    ).length;
    const added: PlannedMonsterSlot[] = [];
    for (let i = 0; i < count; i++) {
      const idx = existingSame + i + 1;
      added.push({
        id: `slot-${crypto.randomUUID().slice(0, 8)}`,
        templateId: tpl.id,
        displayName: count > 1 || existingSame > 0 ? `${tpl.name} #${idx}` : tpl.name,
        countIndex: idx,
        tokenSnapshot: tpl.defaultToken,
        startHidden: false,
      });
    }
    updateSelected({ slots: [...selectedEncounter.slots, ...added] });
  };

  const updateSlot = (slotId: string, patch: Partial<PlannedMonsterSlot>) => {
    if (!selectedEncounter) return;
    updateSelected({
      slots: selectedEncounter.slots.map((s) =>
        s.id === slotId ? { ...s, ...patch } : s
      ),
    });
  };

  const removeSlot = (slotId: string) => {
    if (!selectedEncounter) return;
    updateSelected({
      slots: selectedEncounter.slots.filter((s) => s.id !== slotId),
    });
  };

  const handleLinkToken = (slotId: string, tokenId: string) => {
    if (!tokenId) {
      updateSlot(slotId, { linkedTokenId: undefined });
      return;
    }
    const token = gmSceneTokens.find((t) => t.id === tokenId);
    if (!token) return;
    updateSlot(slotId, {
      linkedTokenId: token.id,
      plannedPosition: { ...token.position },
      plannedGridCell: token.gridCell ? { ...token.gridCell } : undefined,
      tokenSnapshot: token.tokenSnapshot,
      startHidden: token.visible === false ? true : undefined,
    });
  };

  const handlePinOnMap = async (slotId: string) => {
    if (!selectedEncounter) return;
    if (!isObrAvailable && onRemotePinSpot) {
      onRemotePinSpot(selectedEncounter.id, slotId);
      return;
    }
    if (!isObrAvailable) return;
    pinCleanupRef.current?.();
    pinCleanupRef.current = null;
    setPinningSlotId(slotId);
    const cleanup = await startPinSpotMode((pos, gridCell) => {
      updateSlot(slotId, {
        plannedPosition: pos,
        plannedGridCell: gridCell,
      });
      pinCleanupRef.current = null;
      setPinningSlotId(null);
    });
    pinCleanupRef.current = cleanup;
  };

  const handleLaunchEncounter = async (
    enc: PlannedEncounter,
    spawnPlannedUnplaced: boolean
  ) => {
    if (isStarting) return;
    setIsStarting(true);
    try {
      await onStartEncounter(enc, { spawnPlannedUnplaced });
    } finally {
      setIsStarting(false);
    }
  };

  const handleLaunch = async (spawnPlannedUnplaced: boolean) => {
    if (!selectedEncounter) return;
    await handleLaunchEncounter(selectedEncounter, spawnPlannedUnplaced);
  };

  const handleRunImport = (raw: string) => {
    setImportError(null);
    setImportWarnings([]);
    try {
      const result = parseEncounterImport(raw, allTemplates);
      for (const tpl of result.newTemplates) {
        onSaveTemplate?.(tpl);
      }
      onSaveEncounter(result.encounter);
      selectEnc(result.encounter.id);
      setImportWarnings(result.warnings);
      setImportText("");
      if (result.warnings.length === 0) {
        setShowImport(false);
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to parse encounter."
      );
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    handleRunImport(text);
  };

  const handleExportEncounter = () => {
    if (!selectedEncounter) return;
    const json = exportEncounterToJson(selectedEncounter, allTemplates);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const slug =
      selectedEncounter.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "encounter";
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.encounter.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="panel-stack">
      <section className="card">
        <div className="card-header">
          <h3 className="card-title">
            <Sparkles size={14} /> Planned Fights
          </h3>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                setShowImport((v) => !v);
                setImportError(null);
              }}
              title="Import encounter from JSON or paste a monster list (e.g. 3x Goblin Warrior)"
            >
              <Upload size={11} /> Import
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={handleCreateEncounter}
            >
              <Plus size={11} /> New Fight
            </button>
          </div>
        </div>

        {showImport && (
          <div className="stack-xs" style={{ marginBottom: 8 }}>
            <div className="row-sub">
              Paste <code>pf2e-flow-encounter/v1</code> JSON (or Hub JSON), OR a
              plain-text list like:
              <br />
              <code>Crypt Ambush</code> · <code>3x Goblin Warrior, 1x Goblin Pyro</code>
            </div>
            <textarea
              className="textarea input-xs"
              rows={4}
              placeholder={"Crypt Ambush\n3x Goblin Warrior\n1x Goblin Pyro"}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={!importText.trim()}
                onClick={() => handleRunImport(importText)}
              >
                Import Pasted Encounter
              </button>
              <label className="btn btn-secondary btn-xs" style={{ cursor: "pointer" }}>
                <Upload size={11} /> Upload .json
                <input
                  type="file"
                  accept=".json,application/json,text/plain"
                  style={{ display: "none" }}
                  onChange={(e) => void handleImportFile(e)}
                />
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setShowImport(false)}
              >
                Close
              </button>
            </div>
            {importError && <div className="alert alert-error">{importError}</div>}
            {importWarnings.length > 0 && (
              <div className="alert alert-success">
                Imported! Notes: {importWarnings.join(" ")}
              </div>
            )}
          </div>
        )}

        {encounters.length === 0 ? (
          <div className="empty-state-inline">
            No planned fights yet. Click <strong>+ New Fight</strong> to prep an
            encounter ahead of time and launch it in 1 click.
          </div>
        ) : (
          <div className="list-stack">
            {encounters.map((enc) => {
              const isSelected = enc.id === selectedEncounter?.id;
              const mappedCount = enc.slots.filter(
                (s) => Boolean(s.linkedTokenId || s.plannedPosition)
              ).length;
              return (
                <div
                  key={enc.id}
                  className={`encounter-pill-row ${
                    isSelected ? "encounter-pill-active" : ""
                  }`}
                >
                  <button
                    type="button"
                    className="encounter-select-btn"
                    onClick={() => selectEnc(enc.id)}
                  >
                    <span className="row-title">{enc.name}</span>
                    <span className="row-sub">
                      {enc.slots.length} monster{enc.slots.length === 1 ? "" : "s"} ·{" "}
                      {mappedCount > 0 ? `${mappedCount} mapped` : "Unplaced"}
                    </span>
                  </button>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={isStarting}
                      onClick={() => void handleLaunchEncounter(enc, true)}
                      title="Start this fight immediately (1 click)"
                    >
                      <Play size={10} /> Start
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => onDeleteEncounter(enc.id)}
                      title="Delete planned fight"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {selectedEncounter && (
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">Encounter Builder</h3>
            <div className="btn-row">
              {threat && (
                <span
                  className={`badge ${
                    threat.label === "Severe" || threat.label === "Extreme"
                      ? "badge-warn"
                      : "badge-ok"
                  }`}
                  title={`Based on avg party level ${avgPartyLevel}`}
                >
                  {threat.label} · {threat.xp} XP
                </span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={handleExportEncounter}
                title="Export this encounter (with bundled custom monsters) as JSON"
              >
                <Download size={11} /> Export
              </button>
            </div>
          </div>

          <div className="stack-xs">
            <input
              className="input input-xs"
              placeholder="Encounter name (e.g. Crypt Ambush)"
              value={selectedEncounter.name}
              onChange={(e) => updateSelected({ name: e.target.value })}
            />
            <input
              className="input input-xs"
              placeholder="Scene setting (optional, feeds Flow storyboard)"
              value={selectedEncounter.setting ?? ""}
              onChange={(e) => updateSelected({ setting: e.target.value })}
            />
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={selectedEncounter.includePartyPcs}
                onChange={(e) =>
                  updateSelected({ includePartyPcs: e.target.checked })
                }
              />
              <span>Auto-include Party PCs ({characters.length} in roster)</span>
            </label>

            <div className="inline-add-row">
              <select
                className="select input-xs"
                value={quickAddTemplateId}
                onChange={(e) => setQuickAddTemplateId(e.target.value)}
              >
                <option value="">— Add monster from Library —</option>
                {allTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    Lv {t.level} · {t.name} (AC {t.ac}, HP {t.maxHp})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                disabled={!quickAddTemplateId}
                onClick={() => {
                  const tpl = tplById.get(quickAddTemplateId);
                  if (tpl) handleAddMonsterSlots(tpl, 1);
                }}
              >
                +1
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                disabled={!quickAddTemplateId}
                onClick={() => {
                  const tpl = tplById.get(quickAddTemplateId);
                  if (tpl) handleAddMonsterSlots(tpl, 3);
                }}
              >
                +3
              </button>
            </div>

            <div className="list-stack">
              {selectedEncounter.slots.map((slot) => {
                const tpl = tplById.get(slot.templateId);
                const linkedTok = gmSceneTokens.find(
                  (t) => t.id === slot.linkedTokenId
                );
                return (
                  <div key={slot.id} className="slot-card">
                    <div className="card-header">
                      <input
                        className="input input-xs"
                        style={{ maxWidth: 165 }}
                        value={slot.displayName}
                        onChange={(e) =>
                          updateSlot(slot.id, { displayName: e.target.value })
                        }
                      />
                      <div className="btn-row">
                        <span className="pill">
                          Lv {tpl?.level ?? "?"} · HP {tpl?.maxHp ?? "?"} · AC{" "}
                          {tpl?.ac ?? "?"}
                        </span>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => removeSlot(slot.id)}
                          title="Remove from encounter"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>

                    <div className="slot-placement-row">
                      <select
                        className="select input-xs"
                        value={slot.linkedTokenId ?? ""}
                        onChange={(e) => handleLinkToken(slot.id, e.target.value)}
                        title="Capture an existing hidden or visible map token"
                      >
                        <option value="">
                          {slot.plannedPosition
                            ? `Planned Spot (${slot.plannedGridCell?.x ?? "?"}, ${
                                slot.plannedGridCell?.y ?? "?"
                              }) · Auto-Spawn`
                            : "Unplaced (Place Later)"}
                        </option>
                        {gmSceneTokens.map((tok) => (
                          <option key={tok.id} value={tok.id}>
                            {tok.name}
                            {tok.visible === false ? " [Hidden Token]" : ""}
                          </option>
                        ))}
                      </select>

                      {(isObrAvailable || onRemotePinSpot) && (
                        <button
                          type="button"
                          className={`btn btn-xs ${
                            pinningSlotId === slot.id
                              ? "btn-primary"
                              : "btn-secondary"
                          }`}
                          onClick={() => void handlePinOnMap(slot.id)}
                          title="Click a square on the OBR map to save this monster's planned spot"
                        >
                          {pinningSlotId === slot.id ? (
                            <>
                              <Crosshair size={11} /> Click Map...
                            </>
                          ) : (
                            <>
                              <MapPin size={11} /> Pin Spot
                            </>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        className={`cond-chip ${
                          slot.startHidden ? "cond-chip-active" : ""
                        }`}
                        onClick={() =>
                          updateSlot(slot.id, { startHidden: !slot.startHidden })
                        }
                        title="Keep hidden from players when the fight starts"
                      >
                        <EyeOff size={10} /> {slot.startHidden ? "Hidden" : "Visible"}
                      </button>
                    </div>

                    {linkedTok && (
                      <div className="row-sub">
                        <Link2 size={10} /> Linked to{" "}
                        <strong>{linkedTok.name}</strong>
                        {linkedTok.visible === false ? " (Hidden on map)" : ""}
                      </div>
                    )}
                  </div>
                );
              })}

              {selectedEncounter.slots.length === 0 && (
                <div className="empty-state-inline">
                  Add monsters above or from the <strong>Monster Library</strong>.
                  Even unplaced monsters launch immediately into the Battle Tracker.
                </div>
              )}
            </div>

            <div className="two-col" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={isStarting}
                onClick={() => void handleLaunch(true)}
              >
                <Play size={13} />{" "}
                {isStarting ? "Starting..." : "Start Fight (Reveal & Spawn)"}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isStarting}
                onClick={() => void handleLaunch(false)}
                title="Start immediately in the Battle Tracker without spawning map tokens yet"
              >
                Start Without Map Tokens
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
