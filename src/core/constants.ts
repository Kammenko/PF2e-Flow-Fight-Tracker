export const EXTENSION_ID = "com.pf2eflow.fight-tracker";
export const EXTENSION_VERSION = "1.0.0";
export const GITHUB_REPO_URL = "https://github.com/Kammenko/PF2e-Flow-Fight-Tracker";
export const FEEDBACK_ENDPOINT_URL =
  "https://weqegfdhuyqfaxsotqfy.supabase.co/functions/v1/submit-feedback";
export const HUB_SYNC_ENDPOINT_URL =
  "https://weqegfdhuyqfaxsotqfy.supabase.co/functions/v1/hub-sync";
const BASE_URL =
  (import.meta as unknown as { env?: Record<string, string> }).env?.BASE_URL ?? "/";
export const ICON_URL = `${BASE_URL}icon.svg`;
export const LOGO_URL = `${BASE_URL}logo.svg`;

export const BROADCAST_CHANNELS = {
  SAVE_REQUESTED: `${EXTENSION_ID}/save-requested`,
  SAVE_RESOLVED: `${EXTENSION_ID}/save-resolved`,
  COMBAT_EVENT: `${EXTENSION_ID}/combat-event`,
  CAST_FLASH: `${EXTENSION_ID}/cast-flash`,
  PLAYER_SHEET_ASSIGNED: `${EXTENSION_ID}/player-sheet-assigned`,
  SHEET_SYNC_REQUEST: `${EXTENSION_ID}/sheet-sync-request`,
  PC_VITALS_PATCH: `${EXTENSION_ID}/pc-vitals-patch`,
  BATTLE_SYNC: `${EXTENSION_ID}/battle-sync`,
  BATTLE_SYNC_REQUEST: `${EXTENSION_ID}/battle-sync-request`,
  PLAYER_INITIATIVE_SUBMIT: `${EXTENSION_ID}/player-initiative-submit`,
  PLAYER_END_TURN: `${EXTENSION_ID}/player-end-turn`,
  CONNECTOR_NUDGE: `${EXTENSION_ID}/connector-nudge`,
  FOG_CONFIG_SYNC: `${EXTENSION_ID}/fog-config-sync`,
  FOG_HIDDEN_TOKENS_SYNC: `${EXTENSION_ID}/fog-hidden-tokens-sync`,
  FOG_SYNC_REQUEST: `${EXTENSION_ID}/fog-sync-request`,
  TOKEN_MOVE_REQUEST: `${EXTENSION_ID}/token-move-request`,
  TERRAIN_SYNC: `${EXTENSION_ID}/terrain-sync`,
  TERRAIN_SYNC_REQUEST: `${EXTENSION_ID}/terrain-sync-request`,
  TRIGGER_CROSSED: `${EXTENSION_ID}/trigger-crossed`,
} as const;

export const CONTEXT_MENU_ID = `${EXTENSION_ID}/log-action-on-target`;
export const AOE_TOOL_ID = `${EXTENSION_ID}/aoe-tool`;
export const AOE_TOOL_MODE_ID = `${EXTENSION_ID}/aoe-target-mode`;

export const DB_NAME = "pf2e-flow-fight-tracker";
export const DB_VERSION = 5;

export const DEGREE_META = {
  crit_success: { label: "Crit Success", saveLabel: "Crit Pass", short: "CS", color: "#22c55e" },
  success: { label: "Success", saveLabel: "Pass", short: "S", color: "#38bdf8" },
  fail: { label: "Fail", saveLabel: "Fail", short: "F", color: "#f59e0b" },
  crit_fail: { label: "Crit Fail", saveLabel: "Crit Fail", short: "CF", color: "#ef4444" },
} as const;
