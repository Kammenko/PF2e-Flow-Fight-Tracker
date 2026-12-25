import { useState } from "react";
import {
  Sparkles,
  Flame,
  Shield,
  Heart,
  RotateCcw,
  RefreshCw,
  Globe,
  Link2,
  PawPrint,
  User,
  Wand2,
  Swords,
  Coffee,
} from "lucide-react";
import type {
  CharacterSheet,
  SessionResources,
  SheetKind,
  TokenRef,
  VisualProfile,
} from "../../core/types";
import { parsePathbuilderJson } from "./parser";
import { lookupSpellMetadata } from "./spellDict";
import {
  fetchCharacterJsonFromUrl,
  formatShortSourceUrl,
} from "./urlFetcher";
import { ConditionChips } from "../combat/ConditionChips";
import { applyHpChangeWithDying } from "../combat/conditions";
import { HpMathBar } from "../combat/HpMathBar";
import { isShieldBroken, SHIELD_PRESETS } from "../combat/turnEconomy";

interface PathbuilderPanelProps {
  activeCharacter: CharacterSheet | null;
  visualProfile: VisualProfile | null;
  resources: SessionResources;
  sceneTokens: TokenRef[];
  gmSyncNotice?: string | null;
  onRequestSheetFromGm?: () => void;
  onUpdateCharacter: (sheet: CharacterSheet) => void;
  onSaveVisualProfile: (profile: VisualProfile) => void;
  onUpdateResources: (resources: SessionResources) => void;
  onQuickTargetSpell: (spellName: string, rank: number, spellDc: number) => void;
  onOpenRestModal?: () => void;
}

const KIND_LABELS: Record<SheetKind, string> = {
  character: "Character",
  companion: "Companion",
  familiar: "Familiar",
  eidolon: "Eidolon",
  pet: "Pet",
};

function summarizeRefreshChanges(
  prev: CharacterSheet,
  next: CharacterSheet
): string {
  const changes: string[] = [];
  if (prev.level !== next.level) changes.push(`Lv ${prev.level} → ${next.level}`);
  if (prev.maxHp !== next.maxHp) changes.push(`HP ${prev.maxHp} → ${next.maxHp}`);
  if (prev.ac !== next.ac) changes.push(`AC ${prev.ac} → ${next.ac}`);
  if (changes.length === 0) {
    return `Refreshed ${next.name} (up to date).`;
  }
  return `Refreshed ${next.name}: ${changes.join(", ")}.`;
}

export function PathbuilderPanel({
  activeCharacter,
  visualProfile,
  resources,
  sceneTokens,
  gmSyncNotice,
  onRequestSheetFromGm,
  onUpdateCharacter,
  onSaveVisualProfile,
  onUpdateResources,
  onQuickTargetSpell,
  onOpenRestModal,
}: PathbuilderPanelProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshSuccess, setRefreshSuccess] = useState<string | null>(null);
  const [shieldEditing, setShieldEditing] = useState(false);
  const [shieldName, setShieldName] = useState("Steel Shield");
  const [shieldHardness, setShieldHardness] = useState("5");
  const [shieldMaxHp, setShieldMaxHp] = useState("20");
  const [shieldBt, setShieldBt] = useState("10");
  const [hpDeltaInput, setHpDeltaInput] = useState("");

  const openShieldEditor = () => {
    const s = activeCharacter?.shield;
    setShieldName(s?.name ?? "Steel Shield");
    setShieldHardness(String(s?.hardness ?? 5));
    setShieldMaxHp(String(s?.maxHp ?? 20));
    setShieldBt(String(s?.brokenThreshold ?? Math.floor((s?.maxHp ?? 20) / 2)));
    setShieldEditing(true);
  };

  const handleSaveShield = () => {
    if (!activeCharacter) return;
    const maxHp = Math.max(1, Number(shieldMaxHp) || 20);
    const hardness = Math.max(0, Number(shieldHardness) || 0);
    const bt =
      shieldBt.trim() !== "" && !Number.isNaN(Number(shieldBt))
        ? Math.max(0, Number(shieldBt))
        : Math.floor(maxHp / 2);
    const prevCurrent = activeCharacter.shield?.currentHp;
    const currentHp =
      prevCurrent !== undefined ? Math.min(prevCurrent, maxHp) : maxHp;

    onUpdateCharacter({
      ...activeCharacter,
      shield: {
        name: shieldName.trim() || "Shield",
        hardness,
        maxHp,
        currentHp,
        brokenThreshold: bt,
      },
    });
    setShieldEditing(false);
  };

  const handleRefreshActiveSheet = async () => {
    if (!activeCharacter?.sourceUrl) return;
    setRefreshError(null);
    setRefreshSuccess(null);
    setIsRefreshing(true);
    try {
      const { normalizedUrl, rawJson } = await fetchCharacterJsonFromUrl(
        activeCharacter.sourceUrl
      );
      const updated = parsePathbuilderJson(rawJson, activeCharacter, normalizedUrl);
      onUpdateCharacter(updated);
      setRefreshSuccess(summarizeRefreshChanges(activeCharacter, updated));
    } catch (err) {
      setRefreshError(
        err instanceof Error ? err.message : "Failed to refresh sheet from URL."
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const adjustSlot = (casterId: string, rank: number, maxSlots: number, delta: number) => {
    const key = `${casterId}:${rank}`;
    const current = resources.expendedSlots[key] ?? 0;
    const next = Math.max(0, Math.min(maxSlots, current + delta));
    onUpdateResources({
      ...resources,
      expendedSlots: {
        ...resources.expendedSlots,
        [key]: next,
      },
    });
  };

  const adjustFocus = (delta: number) => {
    if (!activeCharacter) return;
    const next = Math.max(
      0,
      Math.min(activeCharacter.focusPointsMax, resources.expendedFocusPoints + delta)
    );
    onUpdateResources({
      ...resources,
      expendedFocusPoints: next,
    });
  };

  const resetAllResources = () => {
    onUpdateResources({
      characterKey: resources.characterKey,
      expendedSlots: {},
      expendedFocusPoints: 0,
    });
  };

  const updateProfileField = (
    field: "appearance" | "gear" | "spellVfxStyle",
    value: string
  ) => {
    if (!activeCharacter) return;
    onSaveVisualProfile({
      characterKey: activeCharacter.characterKey,
      appearance: visualProfile?.appearance ?? "",
      gear: visualProfile?.gear ?? "",
      spellVfxStyle: visualProfile?.spellVfxStyle ?? "",
      [field]: value,
      updatedAt: Date.now(),
    });
  };

  if (!activeCharacter) {
    return (
      <div className="panel-stack">
        <div className="empty-state">
          <User size={20} style={{ marginBottom: 6, opacity: 0.7 }} />
          <div>
            Waiting for your GM to connect your character sheet (and any pets or
            companions).
          </div>
          {onRequestSheetFromGm && (
            <button
              type="button"
              className="btn btn-primary btn-xs"
              style={{ marginTop: 10 }}
              onClick={onRequestSheetFromGm}
            >
              <RefreshCw size={12} /> Sync Sheet from GM
            </button>
          )}
        </div>
      </div>
    );
  }

  const kind = activeCharacter.sheetKind ?? "character";
  const linkedToken = sceneTokens.find((t) => t.id === activeCharacter.linkedTokenId);

  return (
    <div className="panel-stack">
      {refreshError && <p className="alert alert-error">{refreshError}</p>}
      {refreshSuccess && <p className="alert alert-success">{refreshSuccess}</p>}
      {gmSyncNotice && !refreshSuccess && (
        <p className="alert alert-success">{gmSyncNotice}</p>
      )}

      {/* Character / Companion Core Stats */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            {kind === "character" ? <User size={15} /> : <PawPrint size={15} />}
            <span>{activeCharacter.name}</span>
          </h2>
          <div className="btn-row">
            {onOpenRestModal && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={onOpenRestModal}
                title="10-Minute Rest: Refocus, clear combat conditions, Treat Wounds, Repair Shield"
              >
                <Coffee size={11} /> 10-Min Rest
              </button>
            )}
            <span className="badge">
              {KIND_LABELS[kind]} · {activeCharacter.className}
            </span>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat-box">
            <span className="stat-label">Level</span>
            <span className="stat-value">{activeCharacter.level}</span>
          </div>
          <div className="stat-box">
            <span className="stat-label">
              <Shield size={12} /> AC
            </span>
            <span className="stat-value">{activeCharacter.ac}</span>
          </div>
          <div className="stat-box stat-box-hp">
            <span className="stat-label">
              <Heart size={12} /> HP
            </span>
            <div className="hp-controls">
              <button
                type="button"
                className="btn-icon"
                aria-label="Decrease HP"
                onClick={() => {
                  const res = applyHpChangeWithDying(
                    activeCharacter,
                    activeCharacter.currentHp - 1
                  );
                  onUpdateCharacter(res.sheet);
                }}
              >
                −
              </button>
              <span className="stat-value">
                {activeCharacter.currentHp}/{activeCharacter.maxHp}
              </span>
              <button
                type="button"
                className="btn-icon"
                aria-label="Increase HP"
                onClick={() => {
                  const res = applyHpChangeWithDying(
                    activeCharacter,
                    activeCharacter.currentHp + 1
                  );
                  onUpdateCharacter(res.sheet);
                }}
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Quick HP Damage / Heal Box with Fast Math (½, 2×, -R) */}
        <div className="hp-quick-row">
          <input
            className="input input-xs"
            type="number"
            min={0}
            placeholder="HP dmg / heal"
            value={hpDeltaInput}
            onChange={(e) => setHpDeltaInput(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            disabled={!hpDeltaInput.trim() || Number(hpDeltaInput) <= 0}
            onClick={() => {
              const amt = Number(hpDeltaInput);
              if (!Number.isFinite(amt) || amt <= 0) return;
              const res = applyHpChangeWithDying(
                activeCharacter,
                activeCharacter.currentHp - amt
              );
              onUpdateCharacter(res.sheet);
              setHpDeltaInput("");
            }}
          >
            − Dmg
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            disabled={!hpDeltaInput.trim() || Number(hpDeltaInput) <= 0}
            onClick={() => {
              const amt = Number(hpDeltaInput);
              if (!Number.isFinite(amt) || amt <= 0) return;
              const res = applyHpChangeWithDying(
                activeCharacter,
                activeCharacter.currentHp + amt
              );
              onUpdateCharacter(res.sheet);
              setHpDeltaInput("");
            }}
          >
            + Heal
          </button>
          <HpMathBar value={hpDeltaInput} onChange={setHpDeltaInput} compact />
        </div>

        {/* Hero Points (0-3) + Dying (0-4) / Wounded (0-3) */}
        <div className="vitals-meta-row">
          <div className="vitals-group" title="Hero Points (0–3)">
            <span className="field-label">Hero Pts</span>
            <div className="hero-pips">
              {[1, 2, 3].map((pip) => {
                const hpCount = activeCharacter.heroPoints ?? 1;
                const filled = pip <= hpCount;
                return (
                  <button
                    key={pip}
                    type="button"
                    className={`hero-pip ${filled ? "hero-pip-filled" : ""}`}
                    aria-label={`Set Hero Points to ${filled && pip === hpCount ? pip - 1 : pip}`}
                    onClick={() =>
                      onUpdateCharacter({
                        ...activeCharacter,
                        heroPoints: filled && pip === hpCount ? pip - 1 : pip,
                      })
                    }
                  >
                    ★
                  </button>
                );
              })}
            </div>
          </div>

          <div className="vitals-group">
            <span className="field-label">Dying</span>
            <div className="mini-stepper">
              <button
                type="button"
                className="btn-icon btn-icon-xs"
                aria-label="Decrease Dying"
                onClick={() => {
                  const prev = activeCharacter.dying ?? 0;
                  const next = Math.max(0, prev - 1);
                  const nextWounded =
                    prev > 0 && next === 0
                      ? Math.min(3, (activeCharacter.wounded ?? 0) + 1)
                      : activeCharacter.wounded ?? 0;
                  onUpdateCharacter({
                    ...activeCharacter,
                    dying: next,
                    wounded: nextWounded,
                  });
                }}
              >
                −
              </button>
              <span
                className={`stat-pill-num ${
                  (activeCharacter.dying ?? 0) > 0 ? "text-danger" : ""
                }`}
              >
                {activeCharacter.dying ?? 0}/4
              </span>
              <button
                type="button"
                className="btn-icon btn-icon-xs"
                aria-label="Increase Dying"
                onClick={() =>
                  onUpdateCharacter({
                    ...activeCharacter,
                    dying: Math.min(4, (activeCharacter.dying ?? 0) + 1),
                  })
                }
              >
                +
              </button>
            </div>
          </div>

          <div className="vitals-group">
            <span className="field-label">Wounded</span>
            <div className="mini-stepper">
              <button
                type="button"
                className="btn-icon btn-icon-xs"
                aria-label="Decrease Wounded"
                onClick={() =>
                  onUpdateCharacter({
                    ...activeCharacter,
                    wounded: Math.max(0, (activeCharacter.wounded ?? 0) - 1),
                  })
                }
              >
                −
              </button>
              <span className="stat-pill-num">{activeCharacter.wounded ?? 0}/3</span>
              <button
                type="button"
                className="btn-icon btn-icon-xs"
                aria-label="Increase Wounded"
                onClick={() =>
                  onUpdateCharacter({
                    ...activeCharacter,
                    wounded: Math.min(3, (activeCharacter.wounded ?? 0) + 1),
                  })
                }
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Visual Condition Chips (plus auto-derived Bloodied) */}
        <ConditionChips
          character={activeCharacter}
          onUpdateCharacter={onUpdateCharacter}
        />

        {/* Linked Token & Optional URL Refresh */}
        <div className="sync-row">
          <div className="sync-meta">
            <div className="row-title">
              <Link2 size={12} />{" "}
              {linkedToken ? linkedToken.name : "No map token linked yet"}
            </div>
            <div className="row-sub">
              {activeCharacter.sourceUrl
                ? formatShortSourceUrl(activeCharacter.sourceUrl)
                : "Managed by GM"}
            </div>
          </div>
          <div className="btn-row">
            {activeCharacter.sourceUrl && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                disabled={isRefreshing}
                onClick={() => void handleRefreshActiveSheet()}
                title="Refresh latest stats from Pathbuilder URL"
              >
                <RefreshCw size={12} className={isRefreshing ? "spin" : ""} /> Refresh
              </button>
            )}
            {onRequestSheetFromGm && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={onRequestSheetFromGm}
                title="Request latest sheet assignment from GM"
              >
                <Globe size={12} /> Sync
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Shield Card (View / Adjust HP / Configure) */}
      <section className="card">
        <div className="card-header">
          <h3 className="card-title">
            <Shield size={14} />{" "}
            {activeCharacter.shield ? activeCharacter.shield.name : "Shield"}
          </h3>
          <div className="btn-row">
            {activeCharacter.shield && isShieldBroken(activeCharacter.shield) && (
              <span className="pill pill-danger">BROKEN</span>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() =>
                shieldEditing ? setShieldEditing(false) : openShieldEditor()
              }
            >
              {shieldEditing
                ? "Cancel"
                : activeCharacter.shield
                ? "Edit"
                : "+ Add Shield"}
            </button>
          </div>
        </div>

        {activeCharacter.shield && !shieldEditing && (
          <div className="resource-row">
            <div>
              <div className="row-title">
                HP {activeCharacter.shield.currentHp}/{activeCharacter.shield.maxHp}
              </div>
              <div className="row-sub">
                Hardness {activeCharacter.shield.hardness} · BT{" "}
                {activeCharacter.shield.brokenThreshold}
              </div>
            </div>
            <div className="btn-row">
              <button
                type="button"
                className="btn-icon"
                aria-label="Damage Shield"
                onClick={() =>
                  onUpdateCharacter({
                    ...activeCharacter,
                    shield: {
                      ...activeCharacter.shield!,
                      currentHp: Math.max(0, activeCharacter.shield!.currentHp - 1),
                    },
                  })
                }
              >
                −
              </button>
              <button
                type="button"
                className="btn-icon"
                aria-label="Repair Shield"
                onClick={() =>
                  onUpdateCharacter({
                    ...activeCharacter,
                    shield: {
                      ...activeCharacter.shield!,
                      currentHp: Math.min(
                        activeCharacter.shield!.maxHp,
                        activeCharacter.shield!.currentHp + 1
                      ),
                    },
                  })
                }
              >
                +
              </button>
              {activeCharacter.shield.currentHp < activeCharacter.shield.maxHp && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() =>
                    onUpdateCharacter({
                      ...activeCharacter,
                      shield: {
                        ...activeCharacter.shield!,
                        currentHp: activeCharacter.shield!.maxHp,
                      },
                    })
                  }
                >
                  Repair
                </button>
              )}
            </div>
          </div>
        )}

        {shieldEditing && (
          <div className="stack-xs">
            <div className="variant-row">
              {SHIELD_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  className="variant-pill"
                  onClick={() => {
                    setShieldName(preset.name);
                    setShieldHardness(String(preset.hardness));
                    setShieldMaxHp(String(preset.maxHp));
                    setShieldBt(String(preset.brokenThreshold));
                  }}
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <input
              className="input input-xs"
              type="text"
              placeholder="Shield name"
              value={shieldName}
              onChange={(e) => setShieldName(e.target.value)}
            />
            <div className="three-col">
              <div>
                <label className="field-label" htmlFor="sh-hard">Hardness</label>
                <input
                  id="sh-hard"
                  className="input input-xs"
                  type="number"
                  min={0}
                  value={shieldHardness}
                  onChange={(e) => setShieldHardness(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="sh-hp">Max HP</label>
                <input
                  id="sh-hp"
                  className="input input-xs"
                  type="number"
                  min={1}
                  value={shieldMaxHp}
                  onChange={(e) => {
                    const val = e.target.value;
                    setShieldMaxHp(val);
                    const num = Number(val);
                    if (!Number.isNaN(num) && num > 0) {
                      setShieldBt(String(Math.floor(num / 2)));
                    }
                  }}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="sh-bt">BT</label>
                <input
                  id="sh-bt"
                  className="input input-xs"
                  type="number"
                  min={0}
                  value={shieldBt}
                  onChange={(e) => setShieldBt(e.target.value)}
                />
              </div>
            </div>
            <div className="btn-row-spread">
              {activeCharacter.shield ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    onUpdateCharacter({ ...activeCharacter, shield: undefined });
                    setShieldEditing(false);
                  }}
                >
                  Remove Shield
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={handleSaveShield}
              >
                Save Shield
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Weapons / Strikes */}
      {activeCharacter.weapons.length > 0 && (
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Swords size={14} /> Attacks &amp; Weapons
            </h3>
            <span className="badge">
              {activeCharacter.weapons.filter((w) => !w.isStowed).length}/
              {activeCharacter.weapons.length} Ready
            </span>
          </div>
          <div className="list-stack">
            {[...activeCharacter.weapons]
              .sort((a, b) => Number(Boolean(a.isStowed)) - Number(Boolean(b.isStowed)))
              .map((w) => (
                <div
                  key={w.id}
                  className={`list-row ${w.isStowed ? "list-row-stowed" : ""}`}
                >
                  <div>
                    <div className="row-title">{w.display}</div>
                    <div className="row-sub">
                      +{w.attackBonus} to hit · {w.damageDie}
                      {w.damageBonus >= 0 ? `+${w.damageBonus}` : w.damageBonus}{" "}
                      {w.damageType} · {w.isRanged ? "Ranged" : "Melee"}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-xs ${w.isStowed ? "btn-ghost" : "btn-secondary"}`}
                    onClick={() =>
                      onUpdateCharacter({
                        ...activeCharacter,
                        weapons: activeCharacter.weapons.map((item) =>
                          item.id === w.id
                            ? { ...item, isStowed: !item.isStowed }
                            : item
                        ),
                      })
                    }
                    title={
                      w.isStowed
                        ? "Mark ready (shows in Combat weapon dropdown)"
                        : "Stow weapon (hides from Combat weapon dropdown)"
                    }
                  >
                    {w.isStowed ? "Stowed" : "Ready"}
                  </button>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Spell Slots & Focus Points */}
      {(activeCharacter.spellCasters.length > 0 ||
        (activeCharacter.focusSpellGroups?.length ?? 0) > 0 ||
        activeCharacter.focusPointsMax > 0) && (
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Wand2 size={14} /> Spell Slots &amp; Focus
            </h3>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={resetAllResources}
              title="Daily Preparations — restore all slots & focus"
            >
              <RotateCcw size={12} /> Daily Prep
            </button>
          </div>

          {activeCharacter.focusPointsMax > 0 && (
            <div className="resource-row">
              <div>
                <div className="row-title">Focus Points</div>
                <div className="row-sub">
                  {activeCharacter.focusPointsMax - resources.expendedFocusPoints} /{" "}
                  {activeCharacter.focusPointsMax} remaining
                </div>
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={
                    resources.expendedFocusPoints >= activeCharacter.focusPointsMax
                  }
                  onClick={() => adjustFocus(1)}
                >
                  Spend
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={resources.expendedFocusPoints <= 0}
                  onClick={() => adjustFocus(-1)}
                >
                  Refocus
                </button>
              </div>
            </div>
          )}

          {(activeCharacter.focusSpellGroups ?? []).map((group) => (
            <div key={group.id} className="caster-block">
              <div className="caster-header">
                <strong>
                  {group.tradition.charAt(0).toUpperCase() + group.tradition.slice(1)}{" "}
                  Focus
                </strong>
                <span className="row-sub">
                  {group.ability.toUpperCase()} · DC {group.spellDc} · +{group.spellAttack}
                </span>
              </div>
              <div className="spell-chip-list">
                {group.focusCantrips.map((spellName, idx) => {
                  const meta = lookupSpellMetadata(spellName);
                  return (
                    <button
                      key={`fc-${spellName}-${idx}`}
                      type="button"
                      className={`spell-chip ${meta?.area ? "spell-chip-aoe" : ""}`}
                      onClick={() => onQuickTargetSpell(spellName, 0, group.spellDc)}
                    >
                      {meta?.area && <Flame size={11} />}
                      <span>{spellName}</span>
                      <span className="spell-rank-tag">FC</span>
                    </button>
                  );
                })}
                {group.focusSpells.map((spellName, idx) => {
                  const meta = lookupSpellMetadata(spellName);
                  return (
                    <button
                      key={`fs-${spellName}-${idx}`}
                      type="button"
                      className={`spell-chip ${meta?.area ? "spell-chip-aoe" : ""}`}
                      onClick={() =>
                        onQuickTargetSpell(spellName, group.focusRank, group.spellDc)
                      }
                      title={
                        meta?.area
                          ? `${meta.area.sizeFt}-ft ${meta.area.shape} (${meta.save})`
                          : `Rank ${group.focusRank} Focus Spell · DC ${group.spellDc}`
                      }
                    >
                      {meta?.area && <Flame size={11} />}
                      <span>{spellName}</span>
                      <span className="spell-rank-tag">F{group.focusRank}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {activeCharacter.spellCasters.map((caster) => {
            const spellGroups =
              caster.preparedByRank.length > 0
                ? caster.preparedByRank
                : caster.spellsByRank;

            return (
              <div key={caster.id} className="caster-block">
                <div className="caster-header">
                  <strong>{caster.name}</strong>
                  <span className="row-sub">
                    {caster.tradition} · DC {caster.spellDc} · +{caster.spellAttack}
                  </span>
                </div>

                {caster.perDay.map((maxSlots, rank) => {
                  if (rank === 0 || maxSlots <= 0) return null;
                  const key = `${caster.id}:${rank}`;
                  const expended = resources.expendedSlots[key] ?? 0;
                  const remaining = Math.max(0, maxSlots - expended);

                  return (
                    <div key={rank} className="slot-row">
                      <span className="slot-rank">Rank {rank}</span>
                      <div className="slot-pips">
                        {Array.from({ length: maxSlots }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`pip ${idx < remaining ? "pip-full" : "pip-used"}`}
                          />
                        ))}
                      </div>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn-icon"
                          disabled={expended >= maxSlots}
                          onClick={() => adjustSlot(caster.id, rank, maxSlots, 1)}
                          title="Expend slot"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          disabled={expended <= 0}
                          onClick={() => adjustSlot(caster.id, rank, maxSlots, -1)}
                          title="Restore slot"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div className="spell-chip-list">
                  {spellGroups.flatMap((group) =>
                    group.spells.map((spellName, idx) => {
                      const meta = lookupSpellMetadata(spellName);
                      return (
                        <button
                          key={`${group.rank}-${spellName}-${idx}`}
                          type="button"
                          className={`spell-chip ${meta?.area ? "spell-chip-aoe" : ""}`}
                          onClick={() =>
                            onQuickTargetSpell(spellName, group.rank, caster.spellDc)
                          }
                          title={
                            meta?.area
                              ? `${meta.area.sizeFt}-ft ${meta.area.shape} (${meta.save})`
                              : "Click to cast or configure AoE"
                          }
                        >
                          {meta?.area && <Flame size={11} />}
                          <span>{spellName}</span>
                          <span className="spell-rank-tag">
                            {group.rank === 0 ? "C" : `R${group.rank}`}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* VisualProfile Sidecar (Collapsible — configured once per character) */}
      <details className="disclosure">
        <summary>
          <span className="disclosure-summary-main">
            <Sparkles size={13} /> Visual Profile (Flow Storyboard)
          </span>
          <span className="badge">
            {visualProfile?.appearance || visualProfile?.spellVfxStyle
              ? "Configured"
              : "Optional"}
          </span>
        </summary>
        <div className="disclosure-body">
          <label className="field-label" htmlFor="vp-appearance">
            Appearance
          </label>
          <input
            id="vp-appearance"
            className="input input-xs"
            type="text"
            placeholder="e.g. Silver-haired human mage in weathered navy robes"
            value={visualProfile?.appearance ?? ""}
            onChange={(e) => updateProfileField("appearance", e.target.value)}
          />
          <label className="field-label" htmlFor="vp-gear">
            Signature Gear
          </label>
          <input
            id="vp-gear"
            className="input input-xs"
            type="text"
            placeholder="e.g. Charred oak Staff of Fire with glowing ember crystal"
            value={visualProfile?.gear ?? ""}
            onChange={(e) => updateProfileField("gear", e.target.value)}
          />
          <label className="field-label" htmlFor="vp-vfx">
            Spell / Attack VFX Style
          </label>
          <input
            id="vp-vfx"
            className="input input-xs"
            type="text"
            placeholder="e.g. Geometric golden runes erupting into roaring crimson flames"
            value={visualProfile?.spellVfxStyle ?? ""}
            onChange={(e) => updateProfileField("spellVfxStyle", e.target.value)}
          />
        </div>
      </details>
    </div>
  );
}
