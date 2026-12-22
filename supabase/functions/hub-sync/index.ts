const ALLOWED_COMMAND_TYPES = new Set([
  "HUB_PING",
  "HUB_IMPORT_ENCOUNTER",
  "HUB_SYNC_BATTLE_STATE",
  "HUB_UPDATE_COMBATANT",
  "HUB_SET_TURN",
  "ADVANCE_TURN",
  "END_BATTLE",
  "LOG_COMBAT_EVENT",
]);

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, X-Hub-Secret",
  };
}

function isSafeToken(value: unknown, minLen: number, maxLen: number): value is string {
  return (
    typeof value === "string" &&
    value.length >= minLen &&
    value.length <= maxLen &&
    /^[a-zA-Z0-9._-]+$/.test(value)
  );
}

Deno.serve(async (req: Request) => {
  const headers = {
    ...corsHeaders(),
    "Content-Type": "application/json",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers,
    });
  }

  let body: {
    roomId?: unknown;
    secret?: unknown;
    command?: { type?: unknown; [key: string]: unknown };
  };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers,
    });
  }

  const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
  const secretRaw =
    typeof body.secret === "string"
      ? body.secret.trim()
      : (req.headers.get("X-Hub-Secret") ?? "").trim();

  if (!isSafeToken(roomId, 3, 96)) {
    return new Response(
      JSON.stringify({ error: "Invalid or missing roomId (3-96 safe chars)." }),
      { status: 400, headers }
    );
  }

  if (!isSafeToken(secretRaw, 16, 128)) {
    return new Response(
      JSON.stringify({ error: "Invalid or missing GM pairing secret (min 16 chars)." }),
      { status: 401, headers }
    );
  }

  const command = body.command;
  if (
    !command ||
    typeof command !== "object" ||
    typeof command.type !== "string" ||
    !ALLOWED_COMMAND_TYPES.has(command.type)
  ) {
    return new Response(
      JSON.stringify({
        error: "Invalid or unsupported command.type.",
        allowedTypes: Array.from(ALLOWED_COMMAND_TYPES),
      }),
      { status: 400, headers }
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Server Realtime bridge is not configured." }),
      { status: 500, headers }
    );
  }

  const topic = `pf2e-battle:${roomId}:${secretRaw}`;
  const broadcastPayload = {
    messages: [
      {
        topic,
        event: "CONSOLE_COMMAND",
        payload: {
          ...command,
          _receivedAt: Date.now(),
        },
      },
    ],
  };

  const serialized = JSON.stringify(broadcastPayload);
  if (serialized.length > 220_000) {
    return new Response(
      JSON.stringify({
        error: "Payload exceeds 220 KB Realtime limit. Split encounter into smaller chunks.",
      }),
      { status: 413, headers }
    );
  }

  const rtRes = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: serialized,
  });

  if (!rtRes.ok) {
    const errText = await rtRes.text().catch(() => "");
    console.error("[hub-sync] Realtime broadcast failed:", rtRes.status, errText);
    return new Response(
      JSON.stringify({ error: "Failed to relay command to Realtime channel." }),
      { status: 502, headers }
    );
  }

  return new Response(
    JSON.stringify({
      ok: true,
      relayed: command.type,
      roomId,
      timestamp: Date.now(),
    }),
    { status: 202, headers }
  );
});
