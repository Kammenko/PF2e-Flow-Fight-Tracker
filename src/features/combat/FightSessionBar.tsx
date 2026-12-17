import { useState } from "react";
import { Plus, ScrollText, X } from "lucide-react";
import type { FightSession } from "../../core/types";

interface FightSessionBarProps {
  sessions: FightSession[];
  selectedSessionId: string;
  activeSessionId: string;
  label?: string;
  onSelectSession: (sessionId: string) => void;
  onCreateSession: (name: string, setting?: string) => void;
}

export function FightSessionBar({
  sessions,
  selectedSessionId,
  activeSessionId,
  label = "Fight Session",
  onSelectSession,
  onCreateSession,
}: FightSessionBarProps) {
  const [creating, setCreating] = useState(false);
  const [fightName, setFightName] = useState("");
  const [setting, setSetting] = useState("");

  const handleSubmit = () => {
    const trimmed = fightName.trim();
    if (!trimmed) return;
    onCreateSession(trimmed, setting.trim() || undefined);
    setFightName("");
    setSetting("");
    setCreating(false);
  };

  return (
    <div className="session-bar">
      <div className="session-bar-top">
        <div className="session-bar-select-wrap">
          <ScrollText size={13} className="session-bar-icon" />
          <select
            className="select select-session"
            aria-label={label}
            value={selectedSessionId}
            onChange={(e) => onSelectSession(e.target.value)}
          >
            {sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              return (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.events.length}){isActive ? " ★" : ""}
                </option>
              );
            })}
          </select>
        </div>

        <button
          type="button"
          className={`btn btn-xs ${creating ? "btn-ghost" : "btn-secondary"}`}
          onClick={() => setCreating((v) => !v)}
          title="Archive current fight and start a new named fight session"
        >
          {creating ? <X size={12} /> : <Plus size={12} />}{" "}
          {creating ? "Cancel" : "New Fight"}
        </button>
      </div>

      {creating && (
        <div className="session-create-drawer">
          <input
            className="input input-xs"
            type="text"
            placeholder="Fight name (e.g. Session 12 - Crypt Ambush)"
            value={fightName}
            onChange={(e) => setFightName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && fightName.trim()) handleSubmit();
            }}
            autoFocus
          />
          <input
            className="input input-xs"
            type="text"
            placeholder="Optional setting (e.g. Foggy sunken crypt, torchlit)"
            value={setting}
            onChange={(e) => setSetting(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && fightName.trim()) handleSubmit();
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-xs"
            disabled={!fightName.trim()}
            onClick={handleSubmit}
          >
            Start New Fight (Archives Current)
          </button>
        </div>
      )}
    </div>
  );
}
