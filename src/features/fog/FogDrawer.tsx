import { useState } from "react";
import {
  Compass,
  DoorClosed,
  DoorOpen,
  Ear,
  Eye,
  EyeOff,
  Lock,
  Navigation,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  Shield,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type {
  CharacterSheet,
  PartyMemberRef,
  TokenRef,
} from "../../core/types";
import type { UseFogOfWarReturn } from "./useFogOfWar";
import {
  DEFAULT_WEAK_SENSES,
  WEAK_SENSE_META,
  getEffectiveConeAngleDeg,
  type FogVisionMode,
  type WeakSenseEntry,
  type WeakSenseKind,
} from "./types";
import {
  inferPf2eVisionRangeFt,
  inferPf2eWeakSenses,
} from "./visibilityMath";

interface FogDrawerProps {
  fog: UseFogOfWarReturn;
  isGm: boolean;
  isObrAvailable: boolean;
  characters: CharacterSheet[];
  playerOwnedSheets: CharacterSheet[];
  sceneTokens: TokenRef[];
  partyPlayers: PartyMemberRef[];
  onClose: () => void;
}

const ANGLE_PRESETS = [60, 90, 110, 120, 180, 270] as const;
const FACING_OFFSETS = [
  { label: "Top (Up)", value: -90 },
  { label: "Right", value: 0 },
  { label: "Bottom", value: 90 },
  { label: "Left", value: 180 },
] as const;

const WEAK_SENSE_KINDS: WeakSenseKind[] = [
  "hearing",
  "scent",
  "tremorsense",
  "lifesense",
];

const MODE_META: Record<FogVisionMode, { label: string; desc: string }> = {
  off: {
    label: "Off",
    desc: "Dynamic fog disabled. Normal Owlbear map behavior.",
  },
  directional_individual: {
    label: "Per-Player Vision",
    desc: "Players see 360° line-of-sight from their own token (or facing cone if directional house rule is enabled). GM view stays 100% clear.",
  },
  directional_shared: {
    label: "Shared Party Vision",
    desc: "Players share combined 360° line-of-sight across all party tokens (or facing cones if enabled). GM view stays 100% clear.",
  },
  reveal_all: {
    label: "Everyone Sees Everything",
    desc: "Clears all player fog & reveals the entire map and non-stealthed tokens.",
  },
};

function findSense(
  list: WeakSenseEntry[],
  kind: WeakSenseKind
): WeakSenseEntry {
  return (
    list.find((s) => s.kind === kind) ??
    DEFAULT_WEAK_SENSES.find((s) => s.kind === kind) ?? {
      kind,
      rangeFt: 30,
      throughWalls: kind !== "scent",
      enabled: false,
    }
  );
}

export function FogDrawer({
  fog,
  isGm,
  isObrAvailable,
  characters,
  playerOwnedSheets,
  sceneTokens,
  partyPlayers,
  onClose,
}: FogDrawerProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedAddTokenId, setSelectedAddTokenId] = useState<string>("");
  const [wallHeightDraft, setWallHeightDraft] = useState<string>("full");
  const { config } = fog;

  const parsedWallHeightFt: number | null =
    wallHeightDraft === "full"
      ? null
      : Math.max(5, Number(wallHeightDraft) || 10);

  const tokenById = new Map(sceneTokens.map((t) => [t.id, t]));
  const sheetByTokenId = new Map<string, CharacterSheet>();
  for (const c of characters) {
    if (c.linkedTokenId) sheetByTokenId.set(c.linkedTokenId, c);
  }

  // Build unified per-token list: all linked PC/companion tokens + any extra tokens added by GM
  const managedTokenIds = Array.from(
    new Set([
      ...characters
        .map((c) => c.linkedTokenId)
        .filter((id): id is string => Boolean(id)),
      ...Object.keys(config.tokenOverrides),
    ])
  );
  const managedSet = new Set(managedTokenIds);
  const addableTokens = sceneTokens.filter((t) => !managedSet.has(t.id));

  const myLinkedSheets = playerOwnedSheets.filter((s) =>
    Boolean(s.linkedTokenId)
  );
  const myViewerIds = Array.from(
    new Set([
      ...fog.activeViewerTokenIds,
      ...myLinkedSheets
        .map((s) => s.linkedTokenId)
        .filter((id): id is string => Boolean(id)),
    ])
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Dynamic Fog of War and Vision"
    >
      <div className="modal-card" style={{ maxWidth: 480, maxHeight: "88vh", overflowY: "auto" }}>
        <div className="card-header">
          <h3 className="card-title">
            <Eye size={14} /> Dynamic Fog, Vision &amp; Senses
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

            <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={!isObrAvailable}
                onClick={() => {
                  void fog.activateClickToMove();
                  onClose();
                }}
              >
                <Navigation size={11} /> Click-to-Move Token
              </button>
              {config.lockTokenMovement && (
                <span className="pill-badge">
                  <Lock size={10} /> Drag Locked (Click token -&gt; Click tile)
                </span>
              )}
            </div>

            {myViewerIds.length > 0 ? (
              myViewerIds.map((tid) => {
                const sheet = myLinkedSheets.find((s) => s.linkedTokenId === tid);
                const tok = tokenById.get(tid);
                const ov = config.tokenOverrides[tid];
                const displayName =
                  sheet?.name ?? ov?.label ?? tok?.name ?? "Your Token";
                const isBlinded = ov?.enabled === false;
                const myAngle = getEffectiveConeAngleDeg(config, ov);
                const myRangeFt =
                  ov?.rangeFt ??
                  inferPf2eVisionRangeFt(sheet, config.defaultRangeFt);
                const mySenses = (
                  ov?.weakSenses ??
                  inferPf2eWeakSenses(sheet, config.defaultWeakSenses)
                ).filter((s) => s.enabled);

                return (
                  <div
                    key={tid}
                    className="stack-xs"
                    style={{
                      padding: 8,
                      borderRadius: 8,
                      border:
                        "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                    }}
                  >
                    <div className="row-title">
                      {displayName}{" "}
                      {isBlinded && (
                        <span className="pill pill-danger">Blinded</span>
                      )}
                    </div>
                    <div className="row-sub">
                      Sight:{" "}
                      <strong>
                        {isBlinded
                          ? "None"
                          : myAngle >= 360
                          ? `360° · ${myRangeFt} ft`
                          : `${myAngle}° cone · ${myRangeFt} ft`}
                      </strong>
                    </div>
                    {mySenses.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {mySenses.map((s) => (
                          <span
                            key={s.kind}
                            className="pill-badge"
                            style={{ color: WEAK_SENSE_META[s.kind].color }}
                          >
                            {WEAK_SENSE_META[s.kind].label} {s.rangeFt} ft
                          </span>
                        ))}
                      </div>
                    )}

                    {!isBlinded && myAngle < 360 && (
                      <div style={{ marginTop: 4 }}>
                        <div className="field-label">
                          <Compass size={11} /> Turn Facing Direction
                        </div>
                        <div
                          className="btn-row"
                          style={{ flexWrap: "wrap", gap: 5 }}
                        >
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            disabled={!isObrAvailable}
                            onClick={() =>
                              void fog.rotateMyFacing({
                                tokenId: tid,
                                deltaDeg: -45,
                              })
                            }
                          >
                            <RotateCcw size={11} /> -45°
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            disabled={!isObrAvailable}
                            onClick={() =>
                              void fog.rotateMyFacing({
                                tokenId: tid,
                                deltaDeg: 45,
                              })
                            }
                          >
                            <RotateCw size={11} /> +45°
                          </button>
                          {(
                            [
                              ["N", 0],
                              ["E", 90],
                              ["S", 180],
                              ["W", 270],
                            ] as const
                          ).map(([dir, deg]) => (
                            <button
                              key={dir}
                              type="button"
                              className="btn btn-ghost btn-xs"
                              disabled={!isObrAvailable}
                              onClick={() =>
                                void fog.rotateMyFacing({
                                  tokenId: tid,
                                  absoluteDeg: deg,
                                })
                              }
                            >
                              {dir}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="alert alert-error stack-xs">
                <div>
                  <strong>No vision token assigned to you yet</strong> (which is
                  why the map looks black). Pick your map token below or ask the
                  GM to set you as its Owner in Fog:
                </div>
                {sceneTokens.length > 0 && (
                  <select
                    className="select"
                    value={fog.playerFallbackTokenId}
                    onChange={(e) => fog.setPlayerFallbackTokenId(e.target.value)}
                  >
                    <option value="">-- Pick your token on this map --</option>
                    {sceneTokens.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {myViewerIds.length > 0 && sceneTokens.length > 0 && (
              <div style={{ marginTop: 4 }}>
                <label className="field-label" htmlFor="player-fallback-tok">
                  My Vision Token (Fallback Override)
                </label>
                <select
                  id="player-fallback-tok"
                  className="select"
                  value={fog.playerFallbackTokenId}
                  onChange={(e) => fog.setPlayerFallbackTokenId(e.target.value)}
                >
                  <option value="">Auto (GM Assigned / Sheet)</option>
                  {sceneTokens.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ) : (
          <div className="stack-xs">
            <div className="alert alert-success" style={{ fontSize: 11.5 }}>
              <strong>GM View is always 100% clear:</strong> Dynamic fog renders
              strictly on Players&apos; screens only—never darkening your GM map.
            </div>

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
                  <Eye size={11} /> Per-Player Vision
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

            {/* Global Vision Range & Optional Directional Facing House Rule */}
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
                <span className="field-label">Vision &amp; Facing</span>
                <span className="pill-badge">
                  {config.directionalVisionEnabled
                    ? `Directional · ${config.defaultConeAngleDeg}°`
                    : "360° PF2e RAW"}
                </span>
              </div>

              <div>
                <label className="field-label" htmlFor="fog-range-ft">
                  Default Range (ft)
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

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(config.directionalVisionEnabled)}
                  onChange={(e) =>
                    fog.updateConfig({
                      directionalVisionEnabled: e.target.checked,
                      defaultConeAngleDeg:
                        e.target.checked && config.defaultConeAngleDeg >= 360
                          ? 110
                          : config.defaultConeAngleDeg,
                    })
                  }
                />
                <span>
                  Enable directional facing cones{" "}
                  <span className="row-sub">(optional — PF2e RAW is 360°)</span>
                </span>
              </label>

              {config.directionalVisionEnabled && (
                <div className="stack-xs" style={{ paddingLeft: 4 }}>
                  <div
                    className="btn-row"
                    style={{ flexWrap: "wrap", gap: 4 }}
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
                        onClick={() =>
                          fog.updateConfig({ defaultConeAngleDeg: deg })
                        }
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={300}
                    step={5}
                    value={Math.min(300, config.defaultConeAngleDeg)}
                    onChange={(e) =>
                      fog.updateConfig({
                        defaultConeAngleDeg: Number(e.target.value),
                      })
                    }
                    style={{ width: "100%" }}
                    aria-label="Default vision cone angle in degrees"
                  />
                  <div>
                    <label className="field-label" htmlFor="fog-facing-offset">
                      Default Token Art Faces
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
              )}
            </div>

            {/* Global Default Weak / Imprecise Senses */}
            <div
              style={{
                borderTop:
                  "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
              }}
              className="stack-xs"
            >
              <div className="field-label">
                <Ear size={11} /> Default Weak / Imprecise Senses (360° Mystery Pings)
              </div>
              <div className="row-sub">
                Shows a <strong>?</strong> sensory ring (without revealing identity)
                when an unseen, non-stealthed creature is nearby—even behind your
                facing cone. Hearing is halved through walls; Scent is blocked by
                walls; Tremorsense &amp; Lifesense penetrate walls.
              </div>
              <div className="stack-xs">
                {WEAK_SENSE_KINDS.map((kind) => {
                  const s = findSense(config.defaultWeakSenses, kind);
                  const meta = WEAK_SENSE_META[kind];
                  return (
                    <div
                      key={kind}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 72px",
                        gap: 6,
                        alignItems: "center",
                      }}
                    >
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={s.enabled}
                          onChange={(e) =>
                            fog.setDefaultWeakSense(kind, {
                              enabled: e.target.checked,
                            })
                          }
                        />
                        <span style={{ color: s.enabled ? meta.color : undefined }}>
                          <strong>{meta.label}</strong>{" "}
                          <span className="row-sub">
                            ({kind === "hearing"
                              ? "½ through walls"
                              : kind === "scent"
                              ? "open air"
                              : "through walls"})
                          </span>
                        </span>
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={120}
                        step={5}
                        className="input input-xs"
                        value={s.rangeFt}
                        disabled={!s.enabled}
                        title={`${meta.label} radius in feet`}
                        onChange={(e) =>
                          fog.setDefaultWeakSense(kind, {
                            rangeFt: Math.max(
                              5,
                              Math.min(120, Number(e.target.value) || 30)
                            ),
                          })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* First-Class Per-Player / Per-Token Individual Vision Settings */}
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
                <span className="field-label">
                  Per-Player / Per-Token Vision &amp; Senses ({managedTokenIds.length})
                </span>
              </div>

              {addableTokens.length > 0 && (
                <div className="inline-add-row">
                  <select
                    className="select"
                    value={selectedAddTokenId}
                    onChange={(e) => setSelectedAddTokenId(e.target.value)}
                  >
                    <option value="">
                      + Add any map token (pet, scout, unlinked PC)...
                    </option>
                    {addableTokens.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    disabled={!selectedAddTokenId}
                    onClick={() => {
                      if (!selectedAddTokenId) return;
                      const tok = tokenById.get(selectedAddTokenId);
                      fog.setTokenOverride(selectedAddTokenId, {
                        label: tok?.name ?? "Token",
                        enabled: true,
                      });
                      setSelectedAddTokenId("");
                    }}
                  >
                    <Plus size={11} /> Add
                  </button>
                </div>
              )}

              {managedTokenIds.length === 0 ? (
                <div className="row-sub">
                  Link PCs to map tokens in the <strong>Party</strong> tab or
                  add any token above to customize each character&apos;s angle,
                  range, facing, and weak senses individually.
                </div>
              ) : (
                <div className="stack-xs">
                  {managedTokenIds.map((tid) => {
                    const sheet = sheetByTokenId.get(tid);
                    const tok = tokenById.get(tid);
                    const ov = config.tokenOverrides[tid];
                    const displayName =
                      sheet?.name ?? ov?.label ?? tok?.name ?? tid.slice(0, 8);
                    const isEnabled = ov?.enabled !== false;
                    const angleVal =
                      ov?.coneAngleDeg ?? config.defaultConeAngleDeg;
                    const rangeVal =
                      ov?.rangeFt ??
                      inferPf2eVisionRangeFt(sheet, config.defaultRangeFt);
                    const offsetVal =
                      ov?.facingOffsetDeg ?? config.defaultFacingOffsetDeg;
                    const tokenSenses =
                      ov?.weakSenses ??
                      inferPf2eWeakSenses(sheet, config.defaultWeakSenses);

                    return (
                      <div
                        key={tid}
                        className="stack-xs"
                        style={{
                          padding: 8,
                          borderRadius: 8,
                          border:
                            "1px solid var(--border-subtle, rgba(255,255,255,0.1))",
                          opacity: isEnabled ? 1 : 0.65,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <label className="checkbox-row" style={{ margin: 0 }}>
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              onChange={(e) =>
                                fog.setTokenOverride(tid, {
                                  enabled: e.target.checked,
                                })
                              }
                            />
                            <strong style={{ fontSize: 12 }}>
                              {displayName}
                            </strong>
                            {!isEnabled && (
                              <span className="pill pill-danger">Blinded</span>
                            )}
                          </label>
                          {!sheet && (
                            <button
                              type="button"
                              className="btn-icon btn-icon-xs"
                              title="Remove custom token override"
                              onClick={() => fog.removeTokenOverride(tid)}
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>

                        <div>
                          <div className="row-sub">Owner (Who Sees Through This)</div>
                          <select
                            className="select"
                            value={ov?.ownerPlayerId ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              const matchedPlayer = partyPlayers.find(
                                (p) => p.id === val
                              );
                              fog.setTokenOverride(tid, {
                                ownerPlayerId: val || undefined,
                                ownerPlayerName: matchedPlayer?.name,
                              });
                            }}
                          >
                            <option value="">
                              Auto (Linked Sheet / Token Creator)
                            </option>
                            <option value="__ALL__">
                              All Players (Shared Torch / Scout)
                            </option>
                            {partyPlayers.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: config.directionalVisionEnabled
                              ? "1fr 1fr 1fr"
                              : "1fr",
                            gap: 6,
                          }}
                        >
                          {config.directionalVisionEnabled && (
                            <div>
                              <div className="row-sub">Angle (°)</div>
                              <input
                                type="number"
                                min={30}
                                max={360}
                                step={10}
                                className="input input-xs"
                                value={angleVal}
                                disabled={!isEnabled}
                                onChange={(e) =>
                                  fog.setTokenOverride(tid, {
                                    coneAngleDeg: Math.max(
                                      30,
                                      Math.min(360, Number(e.target.value) || 110)
                                    ),
                                  })
                                }
                              />
                            </div>
                          )}
                          <div>
                            <div className="row-sub">Range (ft)</div>
                            <input
                              type="number"
                              min={5}
                              max={300}
                              step={5}
                              className="input input-xs"
                              value={rangeVal}
                              disabled={!isEnabled}
                              onChange={(e) =>
                                fog.setTokenOverride(tid, {
                                  rangeFt: Math.max(
                                    5,
                                    Math.min(300, Number(e.target.value) || 60)
                                  ),
                                })
                              }
                            />
                          </div>
                          {config.directionalVisionEnabled && (
                            <div>
                              <div className="row-sub">Art Faces</div>
                              <select
                                className="select"
                                value={offsetVal}
                                disabled={!isEnabled}
                                onChange={(e) =>
                                  fog.setTokenOverride(tid, {
                                    facingOffsetDeg: Number(e.target.value),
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
                          )}
                        </div>

                        {/* Per-Token Weak Senses */}
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 4,
                            alignItems: "center",
                          }}
                        >
                          {WEAK_SENSE_KINDS.map((kind) => {
                            const s = findSense(tokenSenses, kind);
                            const meta = WEAK_SENSE_META[kind];
                            return (
                              <div
                                key={kind}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 3,
                                }}
                              >
                                <button
                                  type="button"
                                  className={`cond-chip ${
                                    s.enabled ? "cond-chip-active" : ""
                                  }`}
                                  style={
                                    s.enabled
                                      ? {
                                          borderColor: meta.color,
                                          color: meta.color,
                                        }
                                      : undefined
                                  }
                                  onClick={() =>
                                    fog.setTokenWeakSense(tid, kind, {
                                      enabled: !s.enabled,
                                    })
                                  }
                                  title={`Toggle ${meta.label} (${s.rangeFt} ft) for ${displayName}`}
                                >
                                  {meta.label}
                                  {s.enabled ? ` ${s.rangeFt}ft` : ""}
                                </button>
                                {s.enabled && (
                                  <input
                                    type="number"
                                    min={5}
                                    max={120}
                                    step={5}
                                    className="input input-xs"
                                    style={{ width: 46, padding: "2px 4px" }}
                                    value={s.rangeFt}
                                    title={`${displayName} ${meta.label} range (ft)`}
                                    onChange={(e) =>
                                      fog.setTokenWeakSense(tid, kind, {
                                        rangeFt: Math.max(
                                          5,
                                          Math.min(
                                            120,
                                            Number(e.target.value) || 30
                                          )
                                        ),
                                      })
                                    }
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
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
                  Hide live enemies outside active sight (show live token in
                  sight; mystery ? ping for weak senses)
                </span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.elevationAwareVision !== false}
                  onChange={(e) =>
                    fog.updateConfig({
                      elevationAwareVision: e.target.checked,
                    })
                  }
                />
                <span>
                  3D elevation-aware vision{" "}
                  <span className="row-sub">
                    (platforms, pits, flying altitude, 3D range &amp; wall heights)
                  </span>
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

            {/* Locked Movement / Click-to-Move Controls */}
            <div
              style={{
                borderTop:
                  "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: 8,
              }}
              className="stack-xs"
            >
              <div className="field-label">
                <Lock size={11} /> Locked Movement (Click-to-Move Only)
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(config.lockTokenMovement)}
                  onChange={async (e) => {
                    const locked = e.target.checked;
                    const n = await fog.setLockTokenMovement(locked);
                    setNotice(
                      locked
                        ? `Locked ${n} party token(s) against dragging. Players move via Click-to-Move!`
                        : `Unlocked ${n} party token(s) for normal dragging.`
                    );
                  }}
                />
                <span>
                  Lock player token dragging (players click token -&gt; click
                  destination tile)
                </span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.blockMovementThroughWalls !== false}
                  onChange={(e) =>
                    fog.updateConfig({
                      blockMovementThroughWalls: e.target.checked,
                    })
                  }
                />
                <span>Block Click-to-Move through walls &amp; closed doors</span>
              </label>
              {config.directionalVisionEnabled && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(config.autoFaceOnMove)}
                    onChange={(e) =>
                      fog.updateConfig({ autoFaceOnMove: e.target.checked })
                    }
                  />
                  <span>Auto-turn token facing toward movement direction</span>
                </label>
              )}
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={!isObrAvailable}
                  onClick={() => {
                    void fog.activateClickToMove();
                    onClose();
                  }}
                >
                  <Navigation size={11} /> Activate Click-to-Move Tool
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
              <div className="field-row">
                <label className="field-label" htmlFor="fog-wall-height">
                  Wall Height (for next drawn wall/door)
                </label>
                <select
                  id="fog-wall-height"
                  className="select input-xs"
                  value={wallHeightDraft}
                  onChange={(e) => setWallHeightDraft(e.target.value)}
                >
                  <option value="full">Full height (floor-to-ceiling)</option>
                  <option value="5">5 ft (low wall / cover)</option>
                  <option value="10">10 ft (parapet / battlement)</option>
                  <option value="15">15 ft (tall wall)</option>
                  <option value="20">20 ft (keep wall)</option>
                  <option value="30">30 ft (fortress wall)</option>
                </select>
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
                      : void fog.startDrawWall({ heightFt: parsedWallHeightFt })
                  }
                >
                  <PenTool size={11} />{" "}
                  {fog.drawingMode === "wall"
                    ? "Stop Wall Tool (Esc)"
                    : parsedWallHeightFt
                    ? `Draw ${parsedWallHeightFt} ft Wall`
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
                      : void fog.startDrawDoor({ heightFt: parsedWallHeightFt })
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

            {notice && <div className="alert alert-success">{notice}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
