/**
 * Normalizes a Pathbuilder 2e Build ID, share link, json.php link, or any raw JSON URL
 * into a direct fetchable JSON URL.
 */
export function normalizeSheetUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Enter a Pathbuilder Build ID or character JSON URL.");
  }

  // Bare numeric Pathbuilder 2e build ID (e.g. "123456")
  if (/^\d+$/.test(trimmed)) {
    return `https://pathbuilder2e.com/json.php?id=${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "Invalid URL. Paste a Pathbuilder Build ID (e.g. 123456), a Pathbuilder link, or a direct JSON URL."
    );
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Sheet URL must start with https:// or http://.");
  }

  // Convert Pathbuilder web launch/share URL (?build=123456) to json.php?id=123456
  if (parsed.hostname.toLowerCase().endsWith("pathbuilder2e.com")) {
    const buildId =
      parsed.searchParams.get("build") ?? parsed.searchParams.get("id");
    if (buildId && /^\d+$/.test(buildId.trim())) {
      return `https://pathbuilder2e.com/json.php?id=${buildId.trim()}`;
    }
  }

  return parsed.toString();
}

export function formatShortSourceUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith("pathbuilder2e.com")) {
      const id = parsed.searchParams.get("id");
      if (id) return `Pathbuilder #${id}`;
    }
    const path = parsed.pathname.length > 24
      ? `${parsed.pathname.slice(0, 22)}…`
      : parsed.pathname;
    return `${parsed.hostname}${path}`;
  } catch {
    return url;
  }
}

function appendCacheBuster(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("_t", String(Date.now()));
    return parsed.toString();
  } catch {
    return url;
  }
}

async function readAndValidateJson(response: Response): Promise<string> {
  const text = await response.text();
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errObj = JSON.parse(text) as { error?: string };
      if (errObj?.error) detail = errObj.error;
    } catch {
      // Non-JSON error body
    }
    throw new Error(`Failed to fetch sheet (${detail}).`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      "URL did not return valid JSON. Make sure you use a Pathbuilder JSON ID/link or a raw JSON URL."
    );
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    "success" in parsed &&
    (parsed as { success?: unknown }).success === false
  ) {
    throw new Error(
      "Pathbuilder returned success: false. Verify the Build ID exists and has JSON export enabled."
    );
  }

  return text;
}

/**
 * Fetches a live Pathbuilder 2e JSON sheet from URL.
 * Tries direct browser fetch first; if blocked by CORS, transparently falls back
 * to the local Vite dev proxy (/api/sheet-proxy).
 */
export async function fetchCharacterJsonFromUrl(
  inputUrl: string
): Promise<{ normalizedUrl: string; rawJson: string }> {
  const normalizedUrl = normalizeSheetUrl(inputUrl);
  const directUrl = appendCacheBuster(normalizedUrl);

  try {
    const directRes = await fetch(directUrl, {
      cache: "no-store",
      headers: { Accept: "application/json, text/plain, */*" },
    });
    const rawJson = await readAndValidateJson(directRes);
    return { normalizedUrl, rawJson };
  } catch (directErr) {
    // Only fall back to proxy when direct fetch failed due to CORS/network (TypeError)
    const isNetworkOrCors = directErr instanceof TypeError;
    if (!isNetworkOrCors) {
      throw directErr;
    }
  }

  if (!import.meta.env.DEV) {
    throw new Error(
      "This URL blocked browser CORS requests. On GitHub Pages, use a CORS-enabled raw JSON URL (e.g. GitHub Gist) or paste/upload the JSON file."
    );
  }

  const proxyUrl = `/api/sheet-proxy?url=${encodeURIComponent(directUrl)}`;
  try {
    const proxyRes = await fetch(proxyUrl, { cache: "no-store" });
    const rawJson = await readAndValidateJson(proxyRes);
    return { normalizedUrl, rawJson };
  } catch (proxyErr) {
    if (proxyErr instanceof Error) {
      throw proxyErr;
    }
    throw new Error(
      "Unable to fetch sheet URL (blocked by CORS or network error)."
    );
  }
}
