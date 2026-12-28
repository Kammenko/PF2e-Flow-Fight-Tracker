import OBR from "@owlbear-rodeo/sdk";

export const DEFAULT_POPOVER_WIDTH = 420;
export const COMPACT_MAP_PICK_WIDTH = 220;

let lastWidth: number | null = null;
let lastBadgeActive: boolean | null = null;

/**
 * Dynamically adjusts the OBR extension popover width (e.g. narrows to ~220px
 * while placing an AoE or painting a terrain zone so the map stays unobstructed).
 */
export async function setObrPopoverWidth(width: number): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  if (lastWidth === width) return;
  lastWidth = width;
  try {
    await OBR.action.setWidth(width);
  } catch {
    // Older OBR hosts or standalone preview may ignore setWidth
  }
}

/**
 * Displays a crisp `!` badge on the Owlbear toolbar icon when it's your turn
 * (even while the popover is closed!), and clears it otherwise.
 */
export async function setObrTurnBadge(isYourTurn: boolean): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  if (lastBadgeActive === isYourTurn) return;
  lastBadgeActive = isYourTurn;
  try {
    if (isYourTurn) {
      await OBR.action.setBadgeBackgroundColor("#a63c14");
      await OBR.action.setBadgeText("!");
    } else {
      await OBR.action.setBadgeText(undefined);
    }
  } catch {
    // Ignore unsupported badge APIs
  }
}
