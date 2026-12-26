import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import rawManifest from "./public/manifest.json";

const GITHUB_PAGES_BASE = "/PF2e-Flow-Fight-Tracker/";

function isDisallowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "0.0.0.0" ||
    lower.endsWith(".local") ||
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  );
}

/**
 * Local dev middleware so browser CORS restrictions on external JSON URLs
 * do not block live Refresh during `npm run dev`.
 */
function sheetProxyPlugin(): Plugin {
  return {
    name: "pf2e-sheet-url-proxy",
    configureServer(server) {
      server.middlewares.use("/api/sheet-proxy", async (req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Cache-Control", "no-store");

        try {
          const rawReqUrl = (req as { url?: string }).url ?? "";
          const reqUrl = new URL(rawReqUrl, "http://localhost");
          const targetParam = reqUrl.searchParams.get("url")?.trim();
          if (!targetParam) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Missing url query parameter." }));
            return;
          }

          let targetUrl: URL;
          try {
            targetUrl = new URL(targetParam);
          } catch {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Invalid target URL." }));
            return;
          }

          if (targetUrl.protocol !== "https:" || isDisallowedHost(targetUrl.hostname)) {
            res.statusCode = 403;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                error: "Only public HTTPS URLs are permitted by the sheet proxy.",
              })
            );
            return;
          }

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 10_000);
          try {
            const upstream = await fetch(targetUrl.toString(), {
              headers: {
                Accept: "application/json, text/plain, */*",
                "User-Agent": "PF2e-Flow-Fight-Tracker/1.0",
              },
              signal: controller.signal,
            });

            const body = await upstream.text();
            res.statusCode = upstream.status;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(body);
          } finally {
            clearTimeout(timer);
          }
        } catch (err) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              error:
                err instanceof Error
                  ? `Proxy fetch failed: ${err.message}`
                  : "Proxy fetch failed.",
            })
          );
        }
      });
    },
  };
}

/**
 * Rewrites dist/manifest.json paths to match the Vite production base path
 * (e.g. /PF2e-Flow-Fight-Tracker/) while keeping public/manifest.json clean
 * for local `http://localhost:5173/manifest.json` dev.
 */
function obrManifestBasePlugin(base: string): Plugin {
  return {
    name: "obr-manifest-base",
    apply: "build",
    generateBundle() {
      const normalizedBase = base.endsWith("/") ? base : `${base}/`;
      if (normalizedBase === "/") return;

      const prefixPath = (p: string) => `${normalizedBase}${p.replace(/^\/+/, "")}`;

      const manifest = {
        ...rawManifest,
        icon: prefixPath(rawManifest.icon),
        background_url: rawManifest.background_url
          ? prefixPath(rawManifest.background_url)
          : undefined,
        action: {
          ...rawManifest.action,
          icon: prefixPath(rawManifest.action.icon),
          popover: prefixPath(rawManifest.action.popover),
        },
      };

      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig(({ command }) => {
  const base = command === "build" ? GITHUB_PAGES_BASE : "/";

  return {
    base,
    plugins: [react(), sheetProxyPlugin(), obrManifestBasePlugin(base)],
    build: {
      rollupOptions: {
        input: {
          main: "index.html",
          background: "background.html",
        },
      },
    },
    server: {
      port: 5173,
      cors: true,
    },
  };
});
