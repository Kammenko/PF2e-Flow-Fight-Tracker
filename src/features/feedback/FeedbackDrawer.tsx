import { useState } from "react";
import {
  Bug,
  Lightbulb,
  ExternalLink,
  X,
  Send,
  CheckCircle2,
  UserX,
} from "lucide-react";
import {
  EXTENSION_VERSION,
  FEEDBACK_ENDPOINT_URL,
  GITHUB_REPO_URL,
} from "../../core/constants";

export type FeedbackKind = "suggestion" | "bug";

interface FeedbackDrawerProps {
  role: "GM" | "PLAYER";
  playerName: string;
  isObrAvailable: boolean;
  activeTab: string;
  onClose: () => void;
}

interface SubmitResponse {
  ok?: boolean;
  savedToSupabase?: boolean;
  issueCreated?: boolean;
  issueNumber?: number | null;
  issueUrl?: string | null;
  error?: string;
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
  playerName,
  isObrAvailable,
  activeTab,
  onClose,
}: FeedbackDrawerProps) {
  const [kind, setKind] = useState<FeedbackKind>("suggestion");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [customName, setCustomName] = useState(playerName || "");
  const [includeContext, setIncludeContext] = useState(true);
  const [honeypot, setHoneypot] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    issueNumber?: number | null;
    issueUrl?: string | null;
    issueCreated?: boolean;
  } | null>(null);

  const contextPayload = {
    role,
    environment: isObrAvailable ? "Owlbear Rodeo" : "Standalone Browser",
    activeTab,
    extensionVersion: EXTENSION_VERSION,
  };

  const handleDirectSubmit = async () => {
    setErrorMsg(null);
    setResult(null);
    setIsSubmitting(true);

    try {
      const res = await fetch(FEEDBACK_ENDPOINT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          title: title.trim(),
          details: details.trim(),
          authorName: anonymous ? "Anonymous" : customName.trim() || "Anonymous",
          includeContext,
          website: honeypot,
          context: contextPayload,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as SubmitResponse;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Submission failed (HTTP ${res.status}).`);
      }

      setResult({
        issueNumber: data.issueNumber,
        issueUrl: data.issueUrl,
        issueCreated: data.issueCreated,
      });
      setTitle("");
      setDetails("");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not submit feedback. Try again or use Open on GitHub."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenGitHubFallback = () => {
    const url = buildGitHubIssueUrl({
      kind,
      title,
      details,
      includeContext,
      context: contextPayload,
    });
    window.open(url, "_blank", "noopener,noreferrer");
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

        {errorMsg && <p className="alert alert-error">{errorMsg}</p>}

        {result && (
          <div className="alert alert-success">
            <CheckCircle2 size={14} />
            <span>
              {result.issueCreated && result.issueUrl ? (
                <>
                  Submitted! Created{" "}
                  <a
                    className="aon-link"
                    href={result.issueUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    GitHub Issue #{result.issueNumber ?? ""} <ExternalLink size={10} />
                  </a>
                </>
              ) : (
                "Saved to Supabase! Thank you for the feedback."
              )}
            </span>
          </div>
        )}

        <div className="stack-xs">
          {/* Hidden anti-spam honeypot */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{ display: "none" }}
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />

          <label className="field-label" htmlFor="fb-title">
            Summary
          </label>
          <input
            id="fb-title"
            className="input input-xs"
            type="text"
            maxLength={160}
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
            maxLength={3000}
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
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
            />
            <span>
              <UserX size={11} /> Submit anonymously (no GitHub login needed)
            </span>
          </label>

          {!anonymous && (
            <input
              className="input input-xs"
              type="text"
              maxLength={60}
              placeholder="Your name or handle"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
          )}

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
          <div className="btn-row">
            <a
              className="aon-link"
              href={`${GITHUB_REPO_URL}/issues`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Issues <ExternalLink size={10} />
            </a>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={!title.trim() && !details.trim()}
              onClick={handleOpenGitHubFallback}
              title="Open pre-filled issue on GitHub using your own account"
            >
              GitHub UI
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-xs"
            disabled={isSubmitting || (!title.trim() && !details.trim())}
            onClick={() => void handleDirectSubmit()}
          >
            <Send size={11} /> {isSubmitting ? "Sending..." : "Submit"}
          </button>
        </div>
      </div>
    </div>
  );
}
