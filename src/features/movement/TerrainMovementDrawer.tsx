import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Footprints,
  Mountain,
  Paintbrush,
  RotateCcw,
  Trash2,
  Wind,
  X,
} from "lucide-react";
import type {
  CharacterSheet,
  CharacterSpeeds,
  PlannedEncounter,
  TokenRef,
} from "../../core/types";
import {
  calculateFallOutcome,
  getFreeHorizontalLeapFt,
  getFreeVerticalLeapFt,
} from "./pf2eMovementEngine";
import {
  TERRAIN_ZONE_META,
  type MovementMode,
  type RequiredMovementCheck,
  type TerrainZoneKind,
} from "./types";
import type { UseTerrainMovementReturn } from "./useTerrainMovement";

interface TerrainMovementDrawerProps {
  terrain: UseTerrainMovementReturn;
  isGm: boolean;
  isObrAvailable: boolean;
  activeCharacter: CharacterSheet | null;
  characters: CharacterSheet[];
  encounters: PlannedEncounter[];
  sceneTokens: TokenRef[];
  movementMode: MovementMode;
  onChangeMovementMode: (mode: MovementMode) => void;
  onUpdateCharacterSpeeds: (
    characterKey: string,
    speeds: CharacterSpeeds
  ) => void;
  onTriggerQuickCheck: (check: RequiredMovementCheck) => void;
  onClose: () => void;
}

const ZONE_KINDS: TerrainZoneKind[] = [
  "platform",
  "pit",
  "difficult",
  "greater_difficult",
  "water",
  "balance",
  "boundary",
  "trigger",
];

export function TerrainMovementDrawer({
  terrain,
  isGm,
  isObrAvailable,
  activeCharacter,
  characters,
  encounters,
  sceneTokens,
  movementMode,
  onChangeMovementMode,
  onUpdateCharacterSpeeds,
  onTriggerQuickCheck,
  onClose,
}: TerrainMovementDrawerProps) {
  // GM painter draft state
  const [kind, setKind] = useState<TerrainZoneKind>("platform");
  const [name, setName] = useState<string>("");
  const [elevationFt, setElevationFt] = useState<number>(10);
  const [dc, setDc] = useState<number>(15);
  const [hidden, setHidden] = useState<boolean>(false);
  const [linkedEncounterId, setLinkedEncounterId] = useState<string>("");
  const [triggerNote, setTriggerNote] = useState<string>("");
  const [pauseAndAskGm, setPauseAndAskGm] = useState<boolean>(true);
  const [quickFallFt, setQuickFallFt] = useState<number>(20);
  const [quickGapFt, setQuickGapFt] = useState<number>(15);
  const [quickClimbDc, setQuickClimbDc] = useState<number>(15);

  const handleSelectKind = (nextKind: TerrainZoneKind) => {
    setKind(nextKind);
    const meta = TERRAIN_ZONE_META[nextKind];
    setElevationFt(meta.defaultElevationFt);
    setDc(meta.defaultDc ?? 15);
    setHidden(Boolean(meta.defaultHidden));
  };

  const activeSpeeds: CharacterSpeeds = activeCharacter?.speeds ?? { land: 25 };
  const activeFeats = activeCharacter?.movementFeats;
  const activeTokenId = activeCharacter?.linkedTokenId;
  const activeElevationFt = activeTokenId
    ? terrain.altitudes[activeTokenId]?.elevationFt ?? 0
    : 0;
  const freeLeapFt = getFreeHorizontalLeapFt(activeSpeeds.land, activeFeats);
  const freeVertFt = getFreeVerticalLeapFt(activeFeats);

  const fallPreview = calculateFallOutcome({
    fallDistanceFt: quickFallFt,
    catFall: activeFeats?.catFall,
  });

  const handleSpeedField = (
    sheet: CharacterSheet,
    field: keyof CharacterSpeeds,
    raw: string
  ) => {
    const val = Number(raw);
    const current: CharacterSpeeds = sheet.speeds ?? { land: 25 };
    const next: CharacterSpeeds = { ...current };
    if (field === "land") {
      next.land = Math.max(5, Math.round(Number.isFinite(val) ? val : 25));
    } else if (!raw.trim() || !Number.isFinite(val) || val <= 0) {
      delete next[field];
    } else {
      next[field] = Math.max(5, Math.round(val));
    }
    onUpdateCharacterSpeeds(sheet.characterKey, next);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Terrain, Elevation, Speeds and Movement"
    >
      <div
        className="modal-card"
        style={{ maxWidth: 480, maxHeight: "88vh", overflowY: "auto" }}
      >
        <div className="card-header">
          <h3 className="card-title">
            <Mountain size={14} /> Terrain, Heights, Speeds &amp; Movement
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close Terrain and Movement"
          >
            <X size={14} />
          </button>
        </div>

        {/* Active Character Movement Mode, Speeds & 3D Altitude */}
        {activeCharacter && (
          <div
            className="stack-xs"
            style={{
              padding: 8,
              borderRadius: 8,
              border: "1px solid var(--border-subtle, rgba(255,255,255,0.1))",
              marginBottom: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: 12 }}>
                <Footprints size={12} /> {activeCharacter.name} · Movement
              </strong>
              <span className="pill-badge">
                Free Leap: {freeLeapFt} ft · Vert {freeVertFt} ft
              </span>
            </div>

            {/* Movement Mode Pills */}
            <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
              {(
                [
                  ["land", `Land ${activeSpeeds.land}ft`],
                  ...(activeSpeeds.fly
                    ? [["fly", `Fly ${activeSpeeds.fly}ft`]]
                    : []),
                  [
                    "climb",
                    activeSpeeds.climb
                      ? `Climb ${activeSpeeds.climb}ft`
                      : "Climb (Check)",
                  ],
                  [
                    "swim",
                    activeSpeeds.swim
                      ? `Swim ${activeSpeeds.swim}ft`
                      : "Swim (Check)",
                  ],
                  ...(activeSpeeds.burrow
                    ? [["burrow", `Burrow ${activeSpeeds.burrow}ft`]]
                    : []),
                  ["step", "Step 5ft"],
                  ["crawl", "Crawl 5ft"],
                ] as Array<[MovementMode, string]>
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  className={`btn btn-xs ${
                    movementMode === m ? "btn-primary" : "btn-secondary"
                  }`}
                  onClick={() => onChangeMovementMode(m)}
                >
                  {m === "fly" && <Wind size={11} />} {label}
                </button>
              ))}
            </div>

            {/* Editable Speeds (Land / Fly / Climb / Swim / Burrow) */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(5, 1fr)",
                gap: 4,
                marginTop: 4,
              }}
            >
              {(
                [
                  ["land", "Land"],
                  ["fly", "Fly"],
                  ["climb", "Climb"],
                  ["swim", "Swim"],
                  ["burrow", "Burrow"],
                ] as const
              ).map(([field, lbl]) => (
                <div key={field}>
                  <div className="row-sub" style={{ fontSize: 10 }}>
                    {lbl} (ft)
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    step={5}
                    className="input input-xs"
                    placeholder="—"
                    value={activeSpeeds[field] ?? ""}
                    onChange={(e) =>
                      handleSpeedField(activeCharacter, field, e.target.value)
                    }
                  />
                </div>
              ))}
            </div>

            {/* Detected Movement Feats */}
            {activeFeats && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {activeFeats.quickJump && (
                  <span className="pill-badge">Quick Jump (1A)</span>
                )}
                {activeFeats.powerfulLeap && (
                  <span className="pill-badge">Powerful Leap (+5ft)</span>
                )}
                {activeFeats.combatClimber && (
                  <span className="pill-badge">Combat Climber</span>
                )}
                {activeFeats.cloudJump && (
                  <span className="pill-badge">Cloud Jump</span>
                )}
                {activeFeats.catFall && activeFeats.catFall !== "none" && (
                  <span className="pill-badge">
                    Cat Fall ({activeFeats.catFall})
                  </span>
                )}
              </div>
            )}

            {/* Live 3D Altitude Controls for Linked Token */}
            {activeTokenId && (
              <div
                style={{
                  borderTop:
                    "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                  paddingTop: 6,
                  marginTop: 4,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 4,
                  }}
                >
                  <span className="field-label">3D Token Altitude</span>
                  <span className="pill-badge">
                    {activeElevationFt > 0
                      ? `+${activeElevationFt} ft`
                      : `${activeElevationFt} ft`}
                  </span>
                </div>
                <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() =>
                      terrain.setTokenElevation(
                        activeTokenId,
                        activeElevationFt - 10,
                        { usedFlyAction: movementMode === "fly" }
                      )
                    }
                  >
                    <ArrowDown size={11} /> -10 ft
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() =>
                      terrain.setTokenElevation(
                        activeTokenId,
                        activeElevationFt - 5,
                        { usedFlyAction: movementMode === "fly" }
                      )
                    }
                  >
                    -5 ft
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() =>
                      terrain.setTokenElevation(activeTokenId, 0, {
                        usedFlyAction: false,
                      })
                    }
                  >
                    Ground (0 ft)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() =>
                      terrain.setTokenElevation(
                        activeTokenId,
                        activeElevationFt + 5,
                        { usedFlyAction: true }
                      )
                    }
                  >
                    +5 ft
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() =>
                      terrain.setTokenElevation(
                        activeTokenId,
                        activeElevationFt + 10,
                        { usedFlyAction: true }
                      )
                    }
                  >
                    <ArrowUp size={11} /> +10 ft
                  </button>
                </div>
              </div>
            )}

            {/* Quick PF2e Jump / Climb / Fall Check Triggers */}
            <div
              style={{
                borderTop:
                  "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 6,
                marginTop: 4,
              }}
              className="stack-xs"
            >
              <div className="field-label">Quick PF2e Movement Checks (IRL Dice)</div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                <input
                  type="number"
                  min={5}
                  max={60}
                  step={5}
                  className="input input-xs"
                  style={{ width: 52 }}
                  value={quickGapFt}
                  title="Jump gap / height in ft"
                  onChange={(e) => setQuickGapFt(Number(e.target.value) || 15)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    onTriggerQuickCheck({
                      kind: "long_jump",
                      title: `Long Jump (${quickGapFt} ft gap)`,
                      skillLabel: "Athletics",
                      dc: 15,
                      actionCost: activeFeats?.quickJump ? 1 : 2,
                      distanceFt: quickGapFt,
                      summary: `Remaster flat Athletics DC 15 — roll >= ${quickGapFt} to clear.`,
                    })
                  }
                >
                  Long Jump (DC 15)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    onTriggerQuickCheck({
                      kind: "high_jump",
                      title: `High Jump (${Math.min(8, quickGapFt)} ft up)`,
                      skillLabel: "Athletics",
                      dc: 30,
                      actionCost: activeFeats?.quickJump ? 1 : 2,
                      distanceFt: Math.min(8, quickGapFt),
                      summary: "Athletics DC 30: Success = 5 ft up, Crit = 8 ft up.",
                    })
                  }
                >
                  High Jump (DC 30)
                </button>
              </div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                <input
                  type="number"
                  min={5}
                  max={45}
                  step={5}
                  className="input input-xs"
                  style={{ width: 52 }}
                  value={quickClimbDc}
                  title="Climb / Swim DC"
                  onChange={(e) => setQuickClimbDc(Number(e.target.value) || 15)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    onTriggerQuickCheck({
                      kind: "climb",
                      title: `Climb (DC ${quickClimbDc})`,
                      skillLabel: "Athletics",
                      dc: quickClimbDc,
                      actionCost: 1,
                      distanceFt: 10,
                      summary: `1A Athletics DC ${quickClimbDc} (Off-Guard unless Climb Speed / Combat Climber).`,
                    })
                  }
                >
                  Climb
                </button>
                <input
                  type="number"
                  min={5}
                  max={200}
                  step={5}
                  className="input input-xs"
                  style={{ width: 54 }}
                  value={quickFallFt}
                  title="Fall distance in ft"
                  onChange={(e) => setQuickFallFt(Number(e.target.value) || 20)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    onTriggerQuickCheck({
                      kind: "fall",
                      title: `Fall ${quickFallFt} ft`,
                      skillLabel: "Reflex",
                      dc: quickClimbDc,
                      actionCost: 0,
                      distanceFt: quickFallFt,
                      summary: fallPreview.note,
                      canGrabEdge: true,
                      canArrestFall: Boolean(activeSpeeds.fly && activeSpeeds.fly > 0),
                    })
                  }
                >
                  Fall ({fallPreview.damage} dmg)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* GM Terrain, Elevation, Boundary & Trigger Painter */}
        {isGm && (
          <div className="stack-xs">
            <div className="field-label">
              <Paintbrush size={11} /> GM Map Zone Painter (2-Click Grid Rect)
            </div>
            <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
              {ZONE_KINDS.map((k) => {
                const m = TERRAIN_ZONE_META[k];
                return (
                  <button
                    key={k}
                    type="button"
                    className={`btn btn-xs ${
                      kind === k ? "btn-primary" : "btn-secondary"
                    }`}
                    onClick={() => handleSelectKind(k)}
                  >
                    {m.shortTag}
                  </button>
                );
              })}
            </div>

            <div className="two-col">
              <div>
                <div className="row-sub">Zone Label</div>
                <input
                  className="input input-xs"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={TERRAIN_ZONE_META[kind].label}
                />
              </div>

              {(kind === "platform" || kind === "pit") && (
                <div>
                  <div className="row-sub">
                    {kind === "platform" ? "Height (+ft)" : "Depth (-ft)"}
                  </div>
                  <input
                    type="number"
                    step={5}
                    className="input input-xs"
                    value={elevationFt}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 0;
                      setElevationFt(
                        kind === "platform" ? Math.abs(v) : -Math.abs(v)
                      );
                    }}
                  />
                </div>
              )}

              {(kind === "platform" ||
                kind === "pit" ||
                kind === "water" ||
                kind === "balance") && (
                <div>
                  <div className="row-sub">
                    {kind === "water"
                      ? "Swim DC"
                      : kind === "balance"
                      ? "Balance DC"
                      : "Climb / Edge DC"}
                  </div>
                  <input
                    type="number"
                    min={5}
                    max={45}
                    className="input input-xs"
                    value={dc}
                    onChange={(e) => setDc(Number(e.target.value) || 15)}
                  />
                </div>
              )}
            </div>

            {kind === "pit" && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={hidden}
                  onChange={(e) => setHidden(e.target.checked)}
                />
                <span>
                  Hidden Pit Trap (invisible to players until stepped on!)
                </span>
              </label>
            )}

            {kind === "trigger" && (
              <div className="stack-xs">
                <div>
                  <div className="row-sub">Trigger Event Note (GM Alert)</div>
                  <input
                    className="input input-xs"
                    value={triggerNote}
                    onChange={(e) => setTriggerNote(e.target.value)}
                    placeholder="e.g. Ambush springs from the alcoves!"
                  />
                </div>
                {encounters.length > 0 && (
                  <div>
                    <div className="row-sub">
                      Optional: Link Planned Encounter (1-Click Launch)
                    </div>
                    <select
                      className="select"
                      value={linkedEncounterId}
                      onChange={(e) => setLinkedEncounterId(e.target.value)}
                    >
                      <option value="">-- No linked encounter --</option>
                      {encounters.map((enc) => (
                        <option key={enc.id} value={enc.id}>
                          {enc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={pauseAndAskGm}
                    onChange={(e) => setPauseAndAskGm(e.target.checked)}
                  />
                  <span>
                    Hold player at zone entry &amp; ask GM what happens
                  </span>
                </label>
              </div>
            )}

            <div className="btn-row" style={{ gap: 6, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={!isObrAvailable}
                onClick={() => {
                  if (terrain.isPainting) {
                    terrain.stopPainting();
                  } else {
                    void terrain.startPaintZone({
                      kind,
                      name: name.trim() || TERRAIN_ZONE_META[kind].shortTag,
                      elevationFt:
                        kind === "platform"
                          ? Math.abs(elevationFt) || 10
                          : kind === "pit"
                          ? -Math.abs(elevationFt || 20)
                          : 0,
                      dc,
                      hidden: kind === "trigger" ? true : hidden,
                      linkedEncounterId: linkedEncounterId || undefined,
                      triggerNote: triggerNote.trim() || undefined,
                      pauseAndAskGm,
                    });
                    onClose();
                  }
                }}
              >
                <Paintbrush size={11} />{" "}
                {terrain.isPainting
                  ? "Stop Painting (Esc)"
                  : `Paint ${TERRAIN_ZONE_META[kind].shortTag} on Map`}
              </button>
              {terrain.zones.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={terrain.clearAllZones}
                >
                  <Trash2 size={11} /> Clear All ({terrain.zones.length})
                </button>
              )}
            </div>

            {/* Active Painted Zones List */}
            {terrain.zones.length > 0 && (
              <div
                style={{
                  borderTop:
                    "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                  paddingTop: 8,
                  marginTop: 6,
                }}
                className="stack-xs"
              >
                <div className="field-label">
                  Active Map Zones ({terrain.zones.length})
                </div>
                {terrain.zones.map((z) => (
                  <div
                    key={z.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 6px",
                      borderRadius: 6,
                      border:
                        "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="row-title" style={{ fontSize: 12 }}>
                        <span
                          style={{
                            color: TERRAIN_ZONE_META[z.kind].color,
                            marginRight: 4,
                          }}
                        >
                          ●
                        </span>
                        {z.name}
                        {z.elevationFt !== 0 && (
                          <span className="pill-badge" style={{ marginLeft: 4 }}>
                            {z.elevationFt > 0
                              ? `+${z.elevationFt} ft`
                              : `${z.elevationFt} ft`}
                          </span>
                        )}
                      </div>
                      <div className="row-sub">
                        {TERRAIN_ZONE_META[z.kind].shortTag} · Grid (
                        {z.minGx},{z.minGy})–({z.maxGx},{z.maxGy})
                        {z.dc ? ` · DC ${z.dc}` : ""}
                        {z.hidden ? " · Hidden" : ""}
                        {z.triggered ? " · Triggered" : ""}
                      </div>
                    </div>
                    <div className="btn-row" style={{ gap: 4 }}>
                      {z.kind === "pit" && (
                        <button
                          type="button"
                          className="btn-icon btn-icon-xs"
                          title={z.hidden ? "Reveal pit to players" : "Hide pit"}
                          onClick={() =>
                            terrain.updateZone(z.id, { hidden: !z.hidden })
                          }
                        >
                          {z.hidden ? <Eye size={11} /> : <EyeOff size={11} />}
                        </button>
                      )}
                      {z.triggered && (
                        <button
                          type="button"
                          className="btn-icon btn-icon-xs"
                          title="Rearm trigger"
                          onClick={() =>
                            terrain.updateZone(z.id, { triggered: false })
                          }
                        >
                          <RotateCcw size={11} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-icon btn-icon-xs"
                        title="Delete zone"
                        onClick={() => terrain.deleteZone(z.id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* GM Token Elevation Quick Adjuster */}
            {sceneTokens.length > 0 && (
              <details className="disclosure" style={{ marginTop: 6 }}>
                <summary>
                  Token 3D Altitudes ({sceneTokens.length} tokens)
                </summary>
                <div className="disclosure-body stack-xs">
                  {sceneTokens.map((tok) => {
                    const alt = terrain.altitudes[tok.id]?.elevationFt ?? 0;
                    return (
                      <div
                        key={tok.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <span className="row-title" style={{ fontSize: 12 }}>
                          {tok.name}{" "}
                          <span className="pill-badge">
                            {alt > 0 ? `+${alt} ft` : `${alt} ft`}
                          </span>
                        </span>
                        <div className="btn-row" style={{ gap: 3 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() =>
                              terrain.setTokenElevation(tok.id, alt - 5)
                            }
                          >
                            -5
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => terrain.setTokenElevation(tok.id, 0)}
                          >
                            0
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() =>
                              terrain.setTokenElevation(tok.id, alt + 5, {
                                usedFlyAction: true,
                              })
                            }
                          >
                            +5
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}

            {/* GM Party Speeds Quick Reference */}
            {characters.length > 0 && (
              <details className="disclosure">
                <summary>Party Speeds ({characters.length} characters)</summary>
                <div className="disclosure-body stack-xs">
                  {characters.map((ch) => {
                    const sp = ch.speeds ?? { land: 25 };
                    return (
                      <div
                        key={ch.characterKey}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 56px 56px 56px",
                          gap: 4,
                          alignItems: "center",
                        }}
                      >
                        <span className="row-title" style={{ fontSize: 12 }}>
                          {ch.name}
                        </span>
                        <input
                          type="number"
                          className="input input-xs"
                          value={sp.land}
                          title="Land Speed (ft)"
                          onChange={(e) =>
                            handleSpeedField(ch, "land", e.target.value)
                          }
                        />
                        <input
                          type="number"
                          className="input input-xs"
                          placeholder="Fly"
                          value={sp.fly ?? ""}
                          title="Fly Speed (ft)"
                          onChange={(e) =>
                            handleSpeedField(ch, "fly", e.target.value)
                          }
                        />
                        <input
                          type="number"
                          className="input input-xs"
                          placeholder="Climb"
                          value={sp.climb ?? ""}
                          title="Climb Speed (ft)"
                          onChange={(e) =>
                            handleSpeedField(ch, "climb", e.target.value)
                          }
                        />
                      </div>
                    );
                  })}
                  <div className="row-sub">
                    Columns: Character · Land · Fly · Climb (ft)
                  </div>
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
