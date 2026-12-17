import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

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
 * Local dev middleware so browser CORS restrictions on Pathbuilder 2e JSON URLs
 * (e.g. https://pathbuilder2e.com/json.php?id=...) do not block live Refresh.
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

export default defineConfig({
  plugins: [react(), sheetProxyPlugin()],
  server: {
    port: 5173,
    cors: true,
  },
});
