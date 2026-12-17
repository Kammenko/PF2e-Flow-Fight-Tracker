import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const GITHUB_OWNER = "Kammenko";
const GITHUB_REPO = "PF2e-Flow-Fight-Tracker";
const MAX_SUBMISSIONS_PER_10_MIN = 15;

const ALLOWED_ORIGINS = new Set([
  "https://kammenko.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowedOrigin =
    origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://kammenko.github.io";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    Vary: "Origin",
  };
}

interface FeedbackPayload {
  kind?: "suggestion" | "bug";
  title?: string;
  details?: string;
  authorName?: string;
  includeContext?: boolean;
  website?: string; // Honeypot field
  context?: {
    role?: string;
    environment?: string;
    activeTab?: string;
    extensionVersion?: string;
  };
}

function clampText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = {
    ...corsHeaders(origin),
    "Content-Type": "application/json",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers,
    });
  }

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ error: "Origin not allowed." }), {
      status: 403,
      headers,
    });
  }

  let body: FeedbackPayload;
  try {
    body = (await req.json()) as FeedbackPayload;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers,
    });
  }

  // Silently accept honeypot bot triggers without creating an issue
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return new Response(JSON.stringify({ ok: true, savedToSupabase: false }), {
      status: 200,
      headers,
    });
  }

  const kind = body.kind === "bug" ? "bug" : "suggestion";
  const rawTitle = clampText(body.title, 160);
  const details = clampText(body.details, 3000);
  const authorName = clampText(body.authorName, 60) || "Anonymous";

  if (!rawTitle && !details) {
    return new Response(
      JSON.stringify({ error: "Please enter a summary or details." }),
      { status: 400, headers }
    );
  }

  const titlePrefix = kind === "bug" ? "[Bug] " : "[Suggestion] ";
  const finalTitle = `${titlePrefix}${rawTitle || details.slice(0, 72)}`;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  // Basic rate-limiting via recent rows in feedback_submissions
  if (supabaseUrl && serviceRoleKey) {
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const countRes = await fetch(
      `${supabaseUrl}/rest/v1/feedback_submissions?select=id&created_at=gte.${encodeURIComponent(tenMinAgo)}`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          Prefer: "count=exact",
        },
      }
    );
    const contentRange = countRes.headers.get("content-range") ?? "";
    const totalMatch = /\/(\d+)$/.exec(contentRange);
    const recentCount = totalMatch ? Number(totalMatch[1]) : 0;
    if (recentCount >= MAX_SUBMISSIONS_PER_10_MIN) {
      return new Response(
        JSON.stringify({
          error: "Too many submissions right now. Please try again in a few minutes.",
        }),
        { status: 429, headers }
      );
    }
  }

  // Build Markdown body for GitHub Issue
  const issueBodyLines = [
    kind === "bug" ? "### Bug Report" : "### Feature Suggestion",
    "",
    details || "_No additional details provided._",
    "",
    "---",
    `- **Submitted by:** ${authorName} _(via in-app feedback)_`,
  ];

  if (body.includeContext && body.context) {
    if (body.context.extensionVersion) {
      issueBodyLines.push(
        `- **Extension Version:** v${clampText(body.context.extensionVersion, 24)}`
      );
    }
    if (body.context.environment) {
      issueBodyLines.push(
        `- **Environment:** ${clampText(body.context.environment, 40)}`
      );
    }
    if (body.context.role) {
      issueBodyLines.push(`- **Role:** ${clampText(body.context.role, 20)}`);
    }
    if (body.context.activeTab) {
      issueBodyLines.push(
        `- **Active Tab:** ${clampText(body.context.activeTab, 24)}`
      );
    }
  }

  let githubIssueNumber: number | null = null;
  let githubIssueUrl: string | null = null;
  let githubError: string | null = null;

  const githubToken = Deno.env.get("GITHUB_TOKEN")?.trim();
  if (githubToken) {
    try {
      const ghRes = await fetch(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/issues`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${githubToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "PF2e-Flow-Fight-Tracker-Supabase",
          },
          body: JSON.stringify({
            title: finalTitle,
            body: issueBodyLines.join("\n"),
            labels: [kind === "bug" ? "bug" : "enhancement"],
          }),
        }
      );

      if (ghRes.ok) {
        const created = (await ghRes.json()) as {
          number?: number;
          html_url?: string;
        };
        githubIssueNumber = created.number ?? null;
        githubIssueUrl = created.html_url ?? null;
      } else {
        const errText = await ghRes.text();
        githubError = `GitHub API ${ghRes.status}: ${errText.slice(0, 200)}`;
        console.error("[submit-feedback]", githubError);
      }
    } catch (err) {
      githubError =
        err instanceof Error ? err.message : "Failed to reach GitHub API.";
      console.error("[submit-feedback]", githubError);
    }
  }

  // Persist submission in Supabase Postgres
  let savedToSupabase = false;
  if (supabaseUrl && serviceRoleKey) {
    const insertRes = await fetch(
      `${supabaseUrl}/rest/v1/feedback_submissions`,
      {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          kind,
          title: finalTitle,
          details: details || rawTitle,
          author_name: authorName,
          role: body.includeContext ? clampText(body.context?.role, 20) || null : null,
          environment: body.includeContext
            ? clampText(body.context?.environment, 40) || null
            : null,
          active_tab: body.includeContext
            ? clampText(body.context?.activeTab, 24) || null
            : null,
          extension_version: body.includeContext
            ? clampText(body.context?.extensionVersion, 24) || null
            : null,
          github_issue_number: githubIssueNumber,
          github_issue_url: githubIssueUrl,
        }),
      }
    );
    savedToSupabase = insertRes.ok;
    if (!insertRes.ok) {
      console.error(
        "[submit-feedback] Supabase insert failed:",
        insertRes.status,
        await insertRes.text()
      );
    }
  }

  if (!savedToSupabase && !githubIssueUrl) {
    return new Response(
      JSON.stringify({
        error: githubError ?? "Unable to record feedback right now.",
      }),
      { status: 502, headers }
    );
  }

  return new Response(
    JSON.stringify({
      ok: true,
      savedToSupabase,
      issueCreated: Boolean(githubIssueUrl),
      issueNumber: githubIssueNumber,
      issueUrl: githubIssueUrl,
    }),
    { status: 201, headers }
  );
});
