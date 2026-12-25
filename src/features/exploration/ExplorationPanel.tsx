import { Coffee, Compass, Heart, RefreshCw, Shield, Sparkles } from "lucide-react";
import type { CharacterSheet, SessionResources } from "../../core/types";
import { formatCondition, normalizeConditions } from "../combat/conditions";

interface ExplorationPanelProps {
  activeCharacter: CharacterSheet | null;
  resources: SessionResources;
  postBattleNotice?: string | null;
  onDismissNotice?: () => void;
  onOpenRestModal: () => void;
  onRequestSheetFromGm?: () => void;
}

export function ExplorationPanel({
  activeCharacter,
  resources,
  postBattleNotice,
  onDismissNotice,
  onOpenRestModal,
  onRequestSheetFromGm,
}: ExplorationPanelProps) {
  const focusRemaining = activeCharacter
    ? Math.max(0, activeCharacter.focusPointsMax - resources.expendedFocusPoints)
    : 0;
  const activeConds = activeCharacter
    ? normalizeConditions(activeCharacter.activeConditions)
    : [];

  return (
    <div className="panel-stack">
      {postBattleNotice && (
        <div className="alert alert-success" style={{ justifyContent: "space-between" }}>
          <span>{postBattleNotice}</span>
          {onDismissNotice && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={onDismissNotice}
            >
              OK
            </button>
          )}
        </div>
      )}

      {/* Calm Exploration Mode Header */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Compass size={15} style={{ color: "var(--accent)" }} /> Free Roam ·
            Exploration
          </h2>
          <span className="badge badge-ok">Out of Combat</span>
        </div>

        <p className="row-sub" style={{ margin: 0 }}>
          Battle tools stay out of your way while exploring. When your GM initiates an
          encounter, you&apos;ll automatically be prompted to roll Initiative.
        </p>

        {activeCharacter ? (
          <div className="stat-grid">
            <div className="stat-box">
              <span className="stat-label">
                <Heart size={11} /> HP
              </span>
              <span className="stat-value">
                {activeCharacter.currentHp}/{activeCharacter.maxHp}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                <Shield size={11} /> AC
              </span>
              <span className="stat-value">{activeCharacter.ac}</span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                <Sparkles size={11} /> Focus
              </span>
              <span className="stat-value">
                {activeCharacter.focusPointsMax > 0
                  ? `${focusRemaining}/${activeCharacter.focusPointsMax}`
                  : "—"}
              </span>
            </div>
          </div>
        ) : (
          <div className="empty-state-inline">
            Waiting for your GM to assign your character sheet.
            {onRequestSheetFromGm && (
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={onRequestSheetFromGm}
                >
                  <RefreshCw size={11} /> Sync Sheet from GM
                </button>
              </div>
            )}
          </div>
        )}

        {activeConds.length > 0 && (
          <div className="compact-status-bar">
            {activeConds.map((c) => (
              <span key={c.name} className="cond-chip cond-chip-active">
                {formatCondition(c)}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Free Roam Actions (extensible for custom exploration activities decided later) */}
      <section className="card">
        <div className="card-header">
          <h3 className="card-title">Exploration Actions</h3>
          <span className="badge">Free Roam</span>
        </div>

        <div className="stack-xs">
          {activeCharacter && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenRestModal}
            >
              <Coffee size={14} /> 10-Minute Rest (Refocus · Treat Wounds · Repair)
            </button>
          )}

          {onRequestSheetFromGm && activeCharacter && (
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={onRequestSheetFromGm}
            >
              <RefreshCw size={12} /> Sync Latest Sheet from GM
            </button>
          )}

          <div className="empty-state-inline" style={{ marginTop: 2 }}>
            More free-roam exploration activities (e.g. Search, Scout, Avoid Notice,
            Detect Magic, Investigate) will live here.
          </div>
        </div>
      </section>
    </div>
  );
}
