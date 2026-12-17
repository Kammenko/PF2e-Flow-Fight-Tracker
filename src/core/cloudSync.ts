import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CampaignBackupDocument } from "./types";
import { parseCampaignBackup } from "./storage";

const CAMPAIGN_CODE_LS_KEY = "pf2e_flow_cloud_campaign_code";
const AUTO_SYNC_LS_KEY = "pf2e_flow_cloud_auto_sync";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const SUPABASE_PUBLISHABLE_KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""
).trim();

let cachedClient: SupabaseClient | null = null;

export function isCloudSyncConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_PUBLISHABLE_KEY.length > 0;
}

function getSupabaseClient(): SupabaseClient | null {
  if (!isCloudSyncConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedClient;
}

export function loadSavedCampaignCode(fallbackRoomId?: string | null): string {
  try {
    const saved = localStorage.getItem(CAMPAIGN_CODE_LS_KEY);
    if (saved && saved.trim().length > 0) return saved;
  } catch {
    // Ignore storage errors
  }
  return fallbackRoomId?.trim() || "";
}

export function saveCampaignCode(code: string): void {
  try {
    localStorage.setItem(CAMPAIGN_CODE_LS_KEY, code.trim());
  } catch {
    // Ignore storage errors
  }
}

export function loadAutoSyncEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_SYNC_LS_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveAutoSyncEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_LS_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export async function pushCampaignToCloud(
  code: string,
  payload: CampaignBackupDocument
): Promise<{ updatedAt: string }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Cloud Sync is not configured (missing Supabase env vars).");
  }

  const trimmedCode = code.trim();
  if (trimmedCode.length < 4) {
    throw new Error("Campaign Code must be at least 4 characters.");
  }

  const { data, error } = await client.rpc("save_campaign", {
    p_code: trimmedCode,
    p_payload: payload,
  });

  if (error) {
    throw new Error(error.message || "Failed to push campaign to cloud.");
  }

  const res = (data ?? {}) as { updatedAt?: string };
  return {
    updatedAt: res.updatedAt ?? new Date().toISOString(),
  };
}

export async function pullCampaignFromCloud(
  code: string
): Promise<{ backup: CampaignBackupDocument; updatedAt?: string } | null> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Cloud Sync is not configured (missing Supabase env vars).");
  }

  const trimmedCode = code.trim();
  if (trimmedCode.length < 4) {
    throw new Error("Campaign Code must be at least 4 characters.");
  }

  const { data, error } = await client.rpc("get_campaign", {
    p_code: trimmedCode,
  });

  if (error) {
    throw new Error(error.message || "Failed to pull campaign from cloud.");
  }

  if (!data) {
    return null;
  }

  // Handle either { payload, updatedAt } wrapper or raw backup object
  const wrapper = data as { payload?: unknown; updatedAt?: string };
  const rawPayload = wrapper.payload ?? data;
  const backup = parseCampaignBackup(rawPayload);

  return {
    backup,
    updatedAt: wrapper.updatedAt,
  };
}
