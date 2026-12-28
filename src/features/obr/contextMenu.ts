import OBR from "@owlbear-rodeo/sdk";
import { CONTEXT_MENU_ID, ICON_URL } from "../../core/constants";
import type { TokenRef } from "../../core/types";
import { itemToTokenRef } from "./tokens";

export type TargetSelectedHandler = (target: TokenRef) => void;

/**
 * Registers a token context menu item on CHARACTER layer tokens.
 * Clicking it opens the extension popover with that token pre-selected as target.
 */
export async function registerCombatContextMenu(
  onTargetSelected: TargetSelectedHandler
): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) {
    return () => {};
  }

  await OBR.contextMenu.create({
    id: CONTEXT_MENU_ID,
    icons: [
      {
        icon: ICON_URL,
        label: "Actions on Target (Strike / Spell)",
        filter: {
          every: [{ key: "layer", value: "CHARACTER" }],
          min: 1,
          max: 1,
        },
      },
    ],
    async onClick(context) {
      const targetItem = context.items[0];
      if (!targetItem) return;

      let dpi: number | undefined;
      try {
        dpi = await OBR.scene.grid.getDpi();
      } catch {
        dpi = undefined;
      }

      const tokenRef = itemToTokenRef(targetItem, dpi);
      onTargetSelected(tokenRef);
      await OBR.action.open();
    },
  });

  return () => {
    OBR.contextMenu.remove(CONTEXT_MENU_ID).catch(() => {});
  };
}
