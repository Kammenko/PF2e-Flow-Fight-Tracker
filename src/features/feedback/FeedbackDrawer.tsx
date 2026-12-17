import { useState } from "react";
import { Bug, Lightbulb, ExternalLink, X, Send } from "lucide-react";
import { EXTENSION_VERSION, GITHUB_REPO_URL } from "../../core/constants";

export type FeedbackKind = "suggestion" | "bug";

interface FeedbackDrawerProps {
  role: "GM" | "PLAYER";
  isObrAvailable: boolean;
  activeTab: string;
  onClose: () => void;
}

export function buildGitHubIssueUrl(params: {
  kind: FeedbackKind;
  title: string;
  details: string;
  includeContext: boolean;
  context: {
    role: string;
    environment: string;
    activeTab: string;
  };
}): string {
  const { kind, title, details, includeContext, context } = params;
  const label = kind === "bug" ? "bug" : "enhancement";
  const prefix = kind === "bug" ? "[Bug] " : "[Suggestion] ";
  const cleanTitle = title.trim()
    ? `${prefix}${title.trim()}`
    : `${prefix}Feedback from PF2e Flow Fight Tracker`;

  const bodyLines = [
    kind === "bug" ? "### Bug Report" : "### Feature Suggestion",
    "",
    details.trim() || "_No additional details provided._",
  ];

  if (includeContext) {
    bodyLines.push(
      "",
      "---",
      "### Session Context",
      `- **Extension Version:** v${EXTENSION_VERSION}`,
      `- **Environment:** ${context.environment}`,
      `- **Role:** ${context.role}`,
      `- **Active Tab:** ${context.activeTab}`
    );
  }

  const query = new URLSearchParams({
    title: cleanTitle,
    body: bodyLines.join("\n"),
    labels: label,
  });

  return `${GITHUB_REPO_URL}/issues/new?${query.toString()}`;
}

export function FeedbackDrawer({
  role,
  isObrAvailable,
  activeTab,
  onClose,
}: FeedbackDrawerProps) {
  const [kind, setKind] = useState<FeedbackKind>("suggestion");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [includeContext, setIncludeContext] = useState(true);

  const handleOpenGitHub = () => {
    const url = buildGitHubIssueUrl({
      kind,
      title,
      details,
      includeContext,
      context: {
        role,
        environment: isObrAvailable ? "Owlbear Rodeo" : "Standalone Browser",
        activeTab,
      },
    });
    window.open(url, "_blank", "noopener,noreferrer");
    setTitle("");
    setDetails("");
    onClose();
  };

  return (
    <div className="feedback-backdrop" role="dialog" aria-label="Suggestions and Issues">
      <div className="feedback-card">
        <div className="card-header">
          <h2 className="card-title">
            {kind === "bug" ? <Bug size={14} /> : <Lightbulb size={14} />}
            <span>Suggestions &amp; Issues</span>
          </h2>
          <button
            type="button"
            className="btn-icon btn-icon-xs"
            aria-label="Close feedback"
            onClick={onClose}
          >
            <X size={12} />
          </button>
        </div>

        <div className="two-col">
          <button
            type="button"
            className={`btn btn-xs ${
              kind === "suggestion" ? "btn-primary" : "btn-secondary"
            }`}
            onClick={() => setKind("suggestion")}
          >
            <Lightbulb size={12} /> Suggestion
          </button>
          <button
            type="button"
            className={`btn btn-xs ${kind === "bug" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setKind("bug")}
          >
            <Bug size={12} /> Bug / Issue
          </button>
        </div>

        <div className="stack-xs">
          <label className="field-label" htmlFor="fb-title">
            Summary
          </label>
          <input
            id="fb-title"
            className="input input-xs"
            type="text"
            placeholder={
              kind === "bug"
                ? "e.g. Cone preview didn't update after moving token"
                : "e.g. Add Haste / Slow quick condition buttons"
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <label className="field-label" htmlFor="fb-details">
            Details
          </label>
          <textarea
            id="fb-details"
            className="textarea"
            rows={4}
            placeholder={
              kind === "bug"
                ? "What happened, and what did you expect?"
                : "Describe the feature or improvement..."
            }
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(e) => setIncludeContext(e.target.checked)}
            />
            <span>Include version, role &amp; active tab context</span>
          </label>
        </div>

        <div className="btn-row-spread">
          <a
            className="aon-link"
            href={`${GITHUB_REPO_URL}/issues`}
            target="_blank"
            rel="noopener noreferrer"
          >
            View GitHub Issues <ExternalLink size={10} />
          </a>

          <button
            type="button"
            className="btn btn-primary btn-xs"
            disabled={!title.trim() && !details.trim()}
            onClick={handleOpenGitHub}
          >
            <Send size={11} /> Post on GitHub
          </button>
        </div>
      </div>
    </div>
  );
}
