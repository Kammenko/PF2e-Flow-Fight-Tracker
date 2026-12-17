import { useMemo, useState } from "react";
import { Copy, Check, Sparkles, Trash2, Film } from "lucide-react";
import type {
  CharacterSheet,
  CombatEvent,
  VisualProfile,
} from "../../core/types";
import { compileFlowStoryboard } from "./flowCompiler";

interface StoryboardPanelProps {
  events: CombatEvent[];
  characters: CharacterSheet[];
  visualProfiles: VisualProfile[];
  onClearLog: () => void;
}

export function StoryboardPanel({
  events,
  characters,
  visualProfiles,
  onClearLog,
}: StoryboardPanelProps) {
  const [highlightsOnly, setHighlightsOnly] = useState(false);
  const [copied, setCopied] = useState(false);

  const storyboard = useMemo(
    () =>
      compileFlowStoryboard({
        events,
        characters,
        visualProfiles,
        highlightsOnly,
      }),
    [events, characters, visualProfiles, highlightsOnly]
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
      // Fallback for restricted iframe clipboard permissions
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

  return (
    <div className="panel-stack">
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Film size={15} /> Flow Storyboard Export
          </h2>
          <span className="badge">{storyboard.totalBeats} beats</span>
        </div>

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
            {events.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={onClearLog}
                title="Clear combat log"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        {storyboard.beats.length === 0 ? (
          <div className="empty-state-inline">
            No combat beats match the current filter. Log attacks or resolve AoE saves to
            populate the Flow storyboard.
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
