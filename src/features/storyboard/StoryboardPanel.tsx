import { useEffect, useMemo, useState } from "react";
import { Copy, Check, Sparkles, Trash2, Film } from "lucide-react";
import type {
  CharacterSheet,
  FightSession,
  VisualProfile,
} from "../../core/types";
import { FightSessionBar } from "../combat/FightSessionBar";
import { compileFlowStoryboard } from "./flowCompiler";

interface StoryboardPanelProps {
  sessions: FightSession[];
  activeSessionId: string;
  characters: CharacterSheet[];
  visualProfiles: VisualProfile[];
  onCreateSession: (name: string, setting?: string) => void;
  onClearSessionEvents: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

export function StoryboardPanel({
  sessions,
  activeSessionId,
  characters,
  visualProfiles,
  onCreateSession,
  onClearSessionEvents,
  onDeleteSession,
}: StoryboardPanelProps) {
  const [viewedSessionId, setViewedSessionId] = useState<string>(activeSessionId);
  const [highlightsOnly, setHighlightsOnly] = useState(false);
  const [copied, setCopied] = useState(false);

  // Follow newly created active sessions automatically, or recover if deleted
  useEffect(() => {
    if (!sessions.some((s) => s.id === viewedSessionId)) {
      setViewedSessionId(activeSessionId);
    }
  }, [sessions, viewedSessionId, activeSessionId]);

  const viewedSession = useMemo(
    () =>
      sessions.find((s) => s.id === viewedSessionId) ??
      sessions.find((s) => s.id === activeSessionId) ??
      sessions[0] ??
      null,
    [sessions, viewedSessionId, activeSessionId]
  );

  const events = viewedSession?.events ?? [];

  const storyboard = useMemo(
    () =>
      compileFlowStoryboard({
        events,
        characters,
        visualProfiles,
        highlightsOnly,
        session: viewedSession ?? undefined,
      }),
    [events, characters, visualProfiles, highlightsOnly, viewedSession]
  );

  const jsonOutput = useMemo(
    () => JSON.stringify(storyboard, null, 2),
    [storyboard]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonOutput);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = jsonOutput;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleCreateAndView = (name: string, setting?: string) => {
    onCreateSession(name, setting);
  };

  const isViewingActive = viewedSession?.id === activeSessionId;

  return (
    <div className="panel-stack">
      <FightSessionBar
        sessions={sessions}
        selectedSessionId={viewedSession?.id ?? activeSessionId}
        activeSessionId={activeSessionId}
        label="Browse fight session storyboard"
        onSelectSession={setViewedSessionId}
        onCreateSession={handleCreateAndView}
      />

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Film size={15} /> Flow Storyboard Export
          </h2>
          <div className="btn-row">
            <span className={`badge ${isViewingActive ? "badge-ok" : ""}`}>
              {isViewingActive ? "Active" : "Archived"}
            </span>
            <span className="badge">{storyboard.totalBeats} beats</span>
          </div>
        </div>

        {viewedSession?.setting && (
          <div className="row-sub">Setting: {viewedSession.setting}</div>
        )}

        <div className="btn-row-spread">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={highlightsOnly}
              onChange={(e) => setHighlightsOnly(e.target.checked)}
            />
            <span>
              <Sparkles size={12} /> Highlights Only
            </span>
          </label>

          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}{" "}
              {copied ? "Copied!" : "Copy JSON"}
            </button>
            {viewedSession && events.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onClearSessionEvents(viewedSession.id)}
                title="Clear beats in this fight session"
              >
                <Trash2 size={13} />
              </button>
            )}
            {viewedSession && !isViewingActive && sessions.length > 1 && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onDeleteSession(viewedSession.id)}
                title="Delete archived fight session"
              >
                Delete
              </button>
            )}
          </div>
        </div>

        {storyboard.beats.length === 0 ? (
          <div className="empty-state-inline">
            No combat beats match the current filter in{" "}
            <strong>{viewedSession?.name ?? "this session"}</strong>. Log attacks or
            resolve AoE saves to populate the Flow storyboard.
          </div>
        ) : (
          <div className="beat-list">
            {storyboard.beats.map((beat) => (
              <div key={beat.eventId} className="beat-card">
                <div className="beat-header">
                  <strong>
                    #{beat.beatNumber} {beat.actor.name} · {beat.action}
                  </strong>
                  {beat.isHighlight && <span className="pill pill-gold">Highlight</span>}
                </div>
                <p className="row-sub">{beat.outcomeSummary}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <h3 className="card-title">Compiled Flow JSON</h3>
        </div>
        <pre className="json-preview">{jsonOutput}</pre>
      </section>
    </div>
  );
}
