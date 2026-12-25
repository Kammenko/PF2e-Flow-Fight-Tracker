import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ExternalLink, HelpCircle, Search, X } from "lucide-react";
import { EXTENSION_VERSION, GITHUB_REPO_URL } from "../../core/constants";
import { HELP_SECTIONS, type HelpCategory } from "./helpContent";

interface HelpModalProps {
  role: "GM" | "PLAYER";
  onClose: () => void;
}

type FilterOption = "all" | HelpCategory;

const FILTER_LABELS: Array<{ id: FilterOption; label: string }> = [
  { id: "all", label: "All Topics" },
  { id: "quickstart", label: "Quick Start" },
  { id: "player", label: "Player Guide" },
  { id: "gm", label: "GM Guide" },
  { id: "advanced", label: "Sync & Tips" },
];

export function HelpModal({ role, onClose }: HelpModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FilterOption>("all");

  // Open native top-layer modal & attach Safari light-dismiss fallback (Modern Web Guidance dialog pattern)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      onClose();
    };

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("close", handleClose);
    const needsFallback = !("closedBy" in HTMLDialogElement.prototype);
    if (needsFallback) {
      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      if (needsFallback) {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      }
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [onClose]);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HELP_SECTIONS.filter((sec) => {
      if (category !== "all" && sec.category !== category) return false;
      if (!q) return true;
      const haystack = [
        sec.title,
        sec.badge,
        sec.intro,
        sec.tip ?? "",
        ...sec.bullets.map((b) => `${b.lead} ${b.text}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, category]);

  const isSearching = query.trim().length > 0;

  return (
    <dialog
      ref={dialogRef}
      className="help-dialog"
      aria-labelledby="help-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <header className="help-dialog-header">
        <h1 id="help-dialog-title" className="help-dialog-title">
          <HelpCircle size={17} style={{ color: "var(--accent)" }} />
          <span>PF2e Flow Guide &amp; Help</span>
          <span className="pill">{role}</span>
        </h1>
        <button
          type="button"
          className="btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close help guide"
          title="Close (Esc)"
        >
          <X size={15} />
        </button>
      </header>

      <div className="help-dialog-toolbar">
        <div className="search-input-wrap">
          <Search size={13} />
          <input
            type="search"
            className="input input-xs"
            placeholder="Search help (e.g. flanking, Qi Blast, Pathbuilder, Hub, Undo)..."
            aria-label="Search help guide"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button
              type="button"
              className="btn-icon btn-icon-xs"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <X size={11} />
            </button>
          )}
        </div>

        <div className="help-filter-row" role="group" aria-label="Filter help topics">
          {FILTER_LABELS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`cond-chip ${category === f.id ? "cond-chip-active" : ""}`}
              aria-pressed={category === f.id}
              onClick={() => setCategory(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="help-dialog-body">
        {filteredSections.length === 0 ? (
          <div className="empty-state-inline">
            No help topics matched &ldquo;{query}&rdquo;. Try searching for{" "}
            <strong>AoE</strong>, <strong>MAP</strong>, <strong>Rest</strong>,{" "}
            <strong>Battle</strong>, or <strong>Hub</strong>.
          </div>
        ) : (
          filteredSections.map((section) => (
            <details
              key={section.id}
              className="disclosure"
              open={isSearching || section.defaultOpen || category !== "all"}
            >
              <summary>
                <span className="disclosure-summary-main">{section.title}</span>
                <span className="badge">{section.badge}</span>
              </summary>
              <div className="disclosure-body">
                <p className="help-section-intro">{section.intro}</p>
                <ul className="help-list">
                  {section.bullets.map((b) => (
                    <li key={b.lead}>
                      <strong>{b.lead}:</strong> {b.text}
                    </li>
                  ))}
                </ul>
                {section.tip && <div className="help-tip-box">💡 {section.tip}</div>}
              </div>
            </details>
          ))
        )}
      </div>

      <footer className="help-dialog-footer">
        <span>
          v{EXTENSION_VERSION} · Press <kbd className="help-kbd">Esc</kbd> or click outside
          to close
        </span>
        <div className="btn-row" style={{ gap: 10 }}>
          <a
            className="aon-link"
            href={`${GITHUB_REPO_URL}#readme`}
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen size={11} /> Full README <ExternalLink size={10} />
          </a>
          <a
            className="aon-link"
            href={`${GITHUB_REPO_URL}/blob/main/docs/HUB_INTEGRATION.md`}
            target="_blank"
            rel="noreferrer"
          >
            Hub API Docs <ExternalLink size={10} />
          </a>
        </div>
      </footer>
    </dialog>
  );
}
