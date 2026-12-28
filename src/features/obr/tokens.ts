import OBR, { isImage, type Item } from "@owlbear-rodeo/sdk";
import type { TokenRef } from "../../core/types";

export function extractTokenName(item: Item): string {
  if (isImage(item)) {
    const plain = item.text?.plainText?.trim();
    if (plain) return plain;
  }
  const raw = item.name?.trim();
  return raw || `Token ${item.id.slice(0, 6)}`;
}

export function itemToTokenRef(item: Item, dpi?: number): TokenRef {
  let gridSize: { width: number; height: number } = { width: 1, height: 1 };
  if (isImage(item) && item.grid?.dpi > 0) {
    const width = Math.max(
      1,
      Math.round((item.image.width / item.grid.dpi) * Math.abs(item.scale.x))
    );
    const height = Math.max(
      1,
      Math.round((item.image.height / item.grid.dpi) * Math.abs(item.scale.y))
    );
    gridSize = { width, height };
  }

  const gridCell =
    dpi && dpi > 0
      ? {
          x:
            gridSize.width === 1
              ? Math.floor(item.position.x / dpi)
              : Math.round(item.position.x / dpi - gridSize.width / 2),
          y:
            gridSize.height === 1
              ? Math.floor(item.position.y / dpi)
              : Math.round(item.position.y / dpi - gridSize.height / 2),
        }
      : undefined;

  return {
    id: item.id,
    name: extractTokenName(item),
    imageUrl: isImage(item) ? item.image.url : undefined,
    visible: item.visible,
    createdUserId: item.createdUserId,
    position: { x: item.position.x, y: item.position.y },
    gridCell,
    gridSize,
    tokenSnapshot: isImage(item)
      ? {
          imageUrl: item.image.url,
          imageWidth: item.image.width,
          imageHeight: item.image.height,
          gridDpi: item.grid?.dpi,
          scaleX: item.scale.x,
          scaleY: item.scale.y,
          gridSize,
        }
      : { gridSize },
  };
}

export async function getCharacterTokens(includeHidden = false): Promise<TokenRef[]> {
  if (!OBR.isAvailable || !OBR.isReady) return [];
  const isSceneReady = await OBR.scene.isReady();
  if (!isSceneReady) return [];

  const [dpi, items] = await Promise.all([
    OBR.scene.grid.getDpi(),
    OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER" && (includeHidden || item.visible)
    ),
  ]);

  return items.map((item) => itemToTokenRef(item, dpi));
}

export const DEMO_TOKENS: TokenRef[] = [
  {
    id: "demo-goblin-1",
    name: "Goblin Pyro",
    position: { x: 450, y: 300 },
    gridCell: { x: 3, y: 2 },
  },
  {
    id: "demo-goblin-2",
    name: "Goblin Commando",
    position: { x: 600, y: 300 },
    gridCell: { x: 4, y: 2 },
  },
  {
    id: "demo-ogre-1",
    name: "Ogre Warrior",
    position: { x: 450, y: 450 },
    gridCell: { x: 3, y: 3 },
  },
];
