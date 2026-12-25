import { useState } from "react";
import {
  Compass,
  DoorClosed,
  DoorOpen,
  Eye,
  EyeOff,
  PenTool,
  RotateCcw,
  RotateCw,
  Shield,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { CharacterSheet } from "../../core/types";
import type { UseFogOfWarReturn } from "./useFogOfWar";
import type { FogVisionMode } from "./types";

interface FogDrawerProps {
  fog: UseFogOfWarReturn;
  isGm: boolean;
  isObrAvailable: boolean;
  characters: CharacterSheet[];
  playerOwnedSheets: CharacterSheet[];
  onClose: () => void;
}

const ANGLE_PRESETS = [60, 90, 120, 180, 270, 360] as const;
const FACING_OFFSETS = [
  { label: "Top (Up)", value: -90 },
  { label: "Right", value: 0 },
  { label: "Bottom", value: 90 },
  { label: "Left", value: 180 },
] as const;

const MODE_META: Record<
  FogVisionMode,
  { label: string; desc: string }
> = {
  off: {
    label: "Off",
    desc: "Dynamic fog disabled. Normal Owlbear map behavior.",
  },
  directional_individual: {
    label: "Directional (Per-Player)",
    desc: "Each player sees only through their own PC's facing cone. Unexplored is black; explored shows dimmed structures without unseen monsters.",
  },
  directional_shared: {
    label: "Shared Party Vision",
    desc: "Players share combined directional vision cones across all linked party tokens.",
  },
  reveal_all: {
    label: "Everyone Sees Everything",
    desc: "Clears fog and reveals the entire map & non-stealthed tokens to all players.",
  },
};

export function FogDrawer({
  fog,
  isGm,
  isObrAvailable,
  characters,
  playerOwnedSheets,
  onClose,
}: FogDrawerProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const { config } = fog;

  const linkedPcs = characters.filter((c) => Boolean(c.linkedTokenId));
  const myPrimaryPc = playerOwnedSheets.find((s) => Boolean(s.linkedTokenId));
  const myOverride = myPrimaryPc?.linkedTokenId
    ? config.tokenOverrides[myPrimaryPc.linkedTokenId]
    : undefined;
  const myAngle = myOverride?.coneAngleDeg ?? config.defaultConeAngleDeg;
  const myRangeFt = myOverride?.rangeFt ?? config.defaultRangeFt;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Dynamic Fog of War and Vision"
    >
      <div className="modal-card" style={{ maxWidth: 450 }}>
        <div className="card-header">
          <h3 className="card-title">
            <Eye size={14} /> Dynamic Fog &amp; Directional Vision
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close Fog and Vision"
          >
            <X size={14} />
          </button>
        </div>

        {!isGm ? (
          <div className="stack-xs">
            <div className="alert alert-info">
              <strong>Current Mode:</strong> {MODE_META[config.mode].label}
              <div className="row-sub" style={{ marginTop: 3 }}>
                {MODE_META[config.mode].desc}
              </div>
            </div>

            {myPrimaryPc ? (
              <>
                <div className="row-sub">
                  <strong>{myPrimaryPc.name}</strong> · Vision Cone:{" "}
                  <strong>{myAngle >= 360 ? "360° (Full)" : `${myAngle}°`}</strong> ·
                  Range: <strong>{myRangeFt} ft</strong>
                </div>

                {myAngle < 360 && (
                  <div
                    style={{
                      borderTop:
                        "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                      paddingTop: 8,
                    }}
                  >
                    <div className="field-label">
                      <Compass size={11} /> Turn Your Facing Direction
                    </div>
                    <div className="row-sub" style={{ marginBottom: 6 }}>
                      Rotate your token directly on the map, or tap a button
                      below to look around:
                    </div>
                    <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={!isObrAvailable}
                        onClick={() => void fog.rotateMyFacing({ deltaDeg: -45 })}
                      >
                        <RotateCcw size={11} /> -45°
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={!isObrAvailable}
                        onClick={() => void fog.rotateMyFacing({ deltaDeg: 45 })}
                      >
                        <RotateCw size={11} /> +45°
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={!isObrAvailable}
                        onClick={() => void fog.rotateMyFacing({ absoluteDeg: 0 })}
                      >
                        N
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={!isObrAvailable}
                        onClick={() => void fog.rotateMyFacing({ absoluteDeg: 90 })}
                      >
                        E
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={!isObrAvailable}
                        onClick={() => void fog.rotateMyFacing({ absoluteDeg: 180 })}
                      >
                        S
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={!isObrAvailable}
                        onClick={() => void fog.rotateMyFacing({ absoluteDeg: 270 })}
                      >
                        W
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="row-sub">
                Link your character sheet to your map token in the{" "}
                <strong>Sheet</strong> tab so your directional vision cone
                attaches to your token.
              </div>
            )}
          </div>
        ) : (
          <div className="stack-xs">
            {/* Vision Mode Selector */}
            <div>
              <div className="field-label">Table Vision Mode</div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 5 }}>
                <button
                  type="button"
                  className={`btn btn-xs ${
                    config.mode === "directional_individual"
                      ? "btn-primary"
                      : "btn-secondary"
                  }`}
                  onClick={() => fog.setMode("directional_individual")}
                >
                  <Eye size={11} /> Directional (Per-Player)
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${
                    config.mode === "directional_shared"
                      ? "btn-primary"
                      : "btn-secondary"
                  }`}
                  onClick={() => fog.setMode("directional_shared")}
                >
                  <Users size={11} /> Shared Party
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${
                    config.mode === "reveal_all"
                      ? "btn-primary"
                      : "btn-secondary"
                  }`}
                  onClick={() => fog.setMode("reveal_all")}
                  title="Let everyone see the entire map immediately"
                >
                  <Sun size={11} /> Everyone Sees Everything
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${
                    config.mode === "off" ? "btn-primary" : "btn-ghost"
                  }`}
                  onClick={() => fog.setMode("off")}
                >
                  <EyeOff size={11} /> Off
                </button>
              </div>
              <div className="row-sub" style={{ marginTop: 4 }}>
                {MODE_META[config.mode].desc}
              </div>
            </div>

            {/* Vision Cone Angle Controls */}
            <div
              style={{
                borderTop:
                  "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span className="field-label">
                  Vision Cone Angle (Facing Direction)
                </span>
                <span className="pill-badge">
                  {config.defaultConeAngleDeg >= 360
                    ? "360° Full"
                    : `${config.defaultConeAngleDeg}°`}
                </span>
              </div>
              <div
                className="btn-row"
                style={{ flexWrap: "wrap", gap: 4, marginBottom: 6 }}
              >
                {ANGLE_PRESETS.map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    className={`btn btn-xs ${
                      config.defaultConeAngleDeg === deg
                        ? "btn-primary"
                        : "btn-secondary"
                    }`}
                    onClick={() => fog.updateConfig({ defaultConeAngleDeg: deg })}
                  >
                    {deg === 360 ? "360°" : `${deg}°`}
                  </button>
                ))}
              </div>
              <input
                type="range"
                min={30}
                max={360}
                step={5}
                value={config.defaultConeAngleDeg}
                onChange={(e) =>
                  fog.updateConfig({
                    defaultConeAngleDeg: Number(e.target.value),
                  })
                }
                style={{ width: "100%" }}
                aria-label="Default vision cone angle in degrees"
              />

              <div className="two-col" style={{ marginTop: 6 }}>
                <div>
                  <label className="field-label" htmlFor="fog-range-ft">
                    Default Vision Range (ft)
                  </label>
                  <input
                    id="fog-range-ft"
                    type="number"
                    min={10}
                    max={300}
                    step={5}
                    className="input input-xs"
                    value={config.defaultRangeFt}
                    onChange={(e) =>
                      fog.updateConfig({
                        defaultRangeFt: Math.max(
                          10,
                          Math.min(300, Number(e.target.value) || 60)
                        ),
                      })
                    }
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="fog-facing-offset">
                    Token Art Faces
                  </label>
                  <select
                    id="fog-facing-offset"
                    className="select"
                    value={config.defaultFacingOffsetDeg}
                    onChange={(e) =>
                      fog.updateConfig({
                        defaultFacingOffsetDeg: Number(e.target.value),
                      })
                    }
                  >
                    {FACING_OFFSETS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 3-State Explored Memory & Live Token LOS Hiding */}
            <div
              style={{
                borderTop:
                  "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
              }}
              className="stack-xs"
            >
              <div className="field-label">3-State Fog Rules</div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.rememberExplored}
                  onChange={(e) =>
                    fog.updateConfig({ rememberExplored: e.target.checked })
                  }
                />
                <span>
                  Remember explored map (dim static structures; unexplored stays
                  black)
                </span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.hideOutOfSightTokens}
                  onChange={(e) =>
                    fog.updateConfig({ hideOutOfSightTokens: e.target.checked })
                  }
                />
                <span>
                  Hide live enemies outside active sight (show only when in
                  facing cone &amp; LOS)
                </span>
              </label>

              <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={!isObrAvailable}
                  onClick={async () => {
                    const count = await fog.enforceHiddenEnemiesNow();
                    setNotice(
                      count > 0
                        ? `Synced LOS visibility on ${count} non-party token(s).`
                        : "All enemy tokens already synced for LOS hiding."
                    );
                  }}
                >
                  <Shield size={11} /> Sync Enemy LOS Visibility
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    fog.resetExploredForAll();
                    setNotice("Reset explored fog memory for all players.");
                  }}
                >
                  <RotateCcw size={11} /> Reset Explored Tiles
                </button>
              </div>
            </div>

            {/* GM Sight Walls & Toggleable Doors */}
            <div
              style={{
                borderTop:
                  "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
              }}
              className="stack-xs"
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span className="field-label">Sight Walls &amp; Doors</span>
                <span className="pill-badge">
                  {fog.wallCount} wall{fog.wallCount === 1 ? "" : "s"}
                </span>
              </div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-xs ${
                    fog.drawingMode === "wall" ? "btn-primary" : "btn-secondary"
                  }`}
                  disabled={!isObrAvailable}
                  onClick={() =>
                    fog.drawingMode === "wall"
                      ? fog.stopDrawing()
                      : void fog.startDrawWall()
                  }
                >
                  <PenTool size={11} />{" "}
                  {fog.drawingMode === "wall"
                    ? "Stop Wall Tool (Esc)"
                    : "Draw Vision Wall"}
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${
                    fog.drawingMode === "door" ? "btn-primary" : "btn-secondary"
                  }`}
                  disabled={!isObrAvailable}
                  onClick={() =>
                    fog.drawingMode === "door"
                      ? fog.stopDrawing()
                      : void fog.startDrawDoor()
                  }
                >
                  <DoorClosed size={11} />{" "}
                  {fog.drawingMode === "door"
                    ? "Click 2 Points..."
                    : "Draw Door"}
                </button>
                {fog.wallCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    disabled={!isObrAvailable}
                    onClick={async () => {
                      const n = await fog.clearManagedWalls();
                      setNotice(`Removed ${n} managed vision wall(s).`);
                    }}
                  >
                    <Trash2 size={11} /> Clear Walls
                  </button>
                )}
              </div>

              {fog.doors.length > 0 && (
                <div className="btn-row" style={{ flexWrap: "wrap", gap: 5 }}>
                  {fog.doors.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`btn btn-xs ${
                        d.blocking ? "btn-secondary" : "btn-primary"
                      }`}
                      onClick={() => void fog.toggleDoor(d.id, !d.blocking)}
                      title={
                        d.blocking
                          ? "Door is CLOSED (blocks sight) — click to Open"
                          : "Door is OPEN (allows sight) — click to Close"
                      }
                    >
                      {d.blocking ? (
                        <DoorClosed size={11} />
                      ) : (
                        <DoorOpen size={11} />
                      )}{" "}
                      {d.name}: {d.blocking ? "Closed" : "Open"}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Per-PC Vision Overrides */}
            {linkedPcs.length > 0 && (
              <details className="disclosure">
                <summary>
                  Per-Character Vision Overrides ({linkedPcs.length} linked PCs)
                </summary>
                <div className="disclosure-body stack-xs">
                  {linkedPcs.map((pc) => {
                    const tid = pc.linkedTokenId as string;
                    const ov = config.tokenOverrides[tid];
                    const angleVal = ov?.coneAngleDeg ?? config.defaultConeAngleDeg;
                    const rangeVal = ov?.rangeFt ?? config.defaultRangeFt;
                    return (
                      <div
                        key={pc.characterKey}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 74px 74px",
                          gap: 6,
                          alignItems: "center",
                        }}
                      >
                        <span className="row-title" style={{ fontSize: 12 }}>
                          {pc.name}
                        </span>
                        <input
                          type="number"
                          min={30}
                          max={360}
                          step={10}
                          className="input input-xs"
                          value={angleVal}
                          title="Cone angle in degrees (360 = full)"
                          onChange={(e) =>
                            fog.setTokenOverride(tid, {
                              coneAngleDeg: Math.max(
                                30,
                                Math.min(360, Number(e.target.value) || 110)
                              ),
                            })
                          }
                        />
                        <input
                          type="number"
                          min={10}
                          max={300}
                          step={5}
                          className="input input-xs"
                          value={rangeVal}
                          title="Vision range in feet"
                          onChange={(e) =>
                            fog.setTokenOverride(tid, {
                              rangeFt: Math.max(
                                10,
                                Math.min(300, Number(e.target.value) || 60)
                              ),
                            })
                          }
                        />
                      </div>
                    );
                  })}
                  <div className="row-sub">
                    Columns: Character · Angle (°) · Range (ft)
                  </div>
                </div>
              </details>
            )}

            {notice && <div className="alert alert-success">{notice}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
