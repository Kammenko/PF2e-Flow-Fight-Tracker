import OBR, {
  buildPath,
  buildShape,
  buildText,
  Command,
  isImage,
  type Item,
  type PathCommand,
} from "@owlbear-rodeo/sdk";
import { EXTENSION_ID, ICON_URL } from "../../core/constants";
import type { BattlePhase, CharacterSheet } from "../../core/types";
import {
  broadcastTokenMoveRequest,
  broadcastTriggerCrossed,
} from "../obr/broadcast";
import { evaluatePf2eMovement } from "../movement/pf2eMovementEngine";
import type {
  MovementMode,
  TerrainZone,
  TokenAltitudeState,
} from "../movement/types";
import { readSceneWallsAndDoors } from "./fogEngine";
import type { FogGlobalConfig, TokenMoveRequestPayload } from "./types";
import {
  evaluateClickMovePath,
  resolvePlayerViewerTokenIds,
} from "./visibilityMath";

export const CLICK_MOVE_MODE_ID = `${EXTENSION_ID}/click-to-move-mode`;
export const CLICK_MOVE_CONTEXT_MENU_ID = `${EXTENSION_ID}/click-to-move-context`;
const CLICK_MOVE_PREVIEW_META_KEY = `${EXTENSION_ID}/click-move-preview`;

const PREVIEW_RING_ID = `${EXTENSION_ID}/cm-ring`;
const PREVIEW_TILE_ID = `${EXTENSION_ID}/cm-tile`;
const PREVIEW_LINE_ID = `${EXTENSION_ID}/cm-line`;
const PREVIEW_LABEL_ID = `${EXTENSION_ID}/cm-label`;

/**
 * GM helper: locks or unlocks player/party CHARACTER tokens so players cannot
 * freely drag them around when `lockTokenMovement` is enabled.
 */
export async function syncGmTokenMovementLocks(params: {
  partyTokenIds: Set<string>;
  lockTokenMovement: boolean;
}): Promise<number> {
  if (!OBR.isAvailable || !OBR.isReady) return 0;
  const ready = await OBR.scene.isReady();
  if (!ready) return 0;

  const chars = await OBR.scene.items.getItems(
    (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
  );
  const targets = chars.filter((c) => params.partyTokenIds.has(c.id));
  if (targets.length === 0) return 0;

  let changed = 0;
  await OBR.scene.items.updateItems(
    targets.map((t) => t.id),
    (items) => {
      for (const item of items) {
        if (item.locked !== params.lockTokenMovement) {
          item.locked = params.lockTokenMovement;
          changed++;
        }
      }
    }
  );
  return changed;
}

/**
 * GM authoritative handler for `TOKEN_MOVE_REQUEST`:
 * Verifies the requesting player owns the token and that the path isn't blocked
 * by walls/closed doors (when `blockMovementThroughWalls` is enabled), then
 * moves the token cleanly while preserving `locked: config.lockTokenMovement`.
 */
export async function executeGmTokenMoveRequest(params: {
  req: TokenMoveRequestPayload;
  config: FogGlobalConfig;
  assignedTokenIdsByPlayer?: Map<string, Set<string>>;
}): Promise<{ ok: boolean; reason?: string }> {
  const { req, config, assignedTokenIdsByPlayer } = params;
  if (!OBR.isAvailable || !OBR.isReady) return { ok: false, reason: "OBR not ready" };
  const ready = await OBR.scene.isReady();
  if (!ready) return { ok: false, reason: "Scene not ready" };

  const items = await OBR.scene.items.getItems((i) => i.id === req.tokenId);
  const token = items[0];
  if (!token || !isImage(token)) {
    return { ok: false, reason: "Token not found" };
  }

  // Ownership validation: allow if player created it, GM assigned it in Fog or Party, or shared
  const ov = config.tokenOverrides[token.id];
  const lowerReqName = req.playerName.trim().toLowerCase();
  const isOwner =
    token.createdUserId === req.playerId ||
    ov?.ownerPlayerId === req.playerId ||
    ov?.ownerPlayerId === "__ALL__" ||
    (ov?.ownerPlayerName &&
      ov.ownerPlayerName.trim().toLowerCase() === lowerReqName) ||
    Boolean(assignedTokenIdsByPlayer?.get(req.playerId)?.has(token.id)) ||
    config.mode === "directional_shared";

  if (!isOwner) {
    return { ok: false, reason: "Not authorized to move this token" };
  }

  if (config.blockMovementThroughWalls) {
    const dpi = await OBR.scene.grid.getDpi();
    const { segments } = await readSceneWallsAndDoors();
    const facingOffsetDeg =
      ov?.facingOffsetDeg ?? config.defaultFacingOffsetDeg;
    const evalRes = evaluateClickMovePath({
      fromPosition: token.position,
      targetPointer: req.toPosition,
      dpi,
      walls: segments,
      blockThroughWalls: true,
      facingOffsetDeg,
      currentRotationDeg: token.rotation,
    });
    if (evalRes.blockedByWall) {
      return { ok: false, reason: "Blocked by wall" };
    }
  }

  await OBR.scene.items.updateItems([token.id], (drafts) => {
    for (const item of drafts) {
      item.position = { x: req.toPosition.x, y: req.toPosition.y };
      if (typeof req.rotation === "number" && Number.isFinite(req.rotation)) {
        item.rotation = req.rotation;
      }
      item.locked = Boolean(config.lockTokenMovement);
    }
  });

  return { ok: true };
}

async function clearClickMovePreview(): Promise<void> {
  try {
    const items = await OBR.scene.local.getItems(
      (i) => Boolean(i.metadata?.[CLICK_MOVE_PREVIEW_META_KEY])
    );
    if (items.length > 0) {
      await OBR.scene.local.deleteItems(items.map((i) => i.id));
    }
  } catch {
    // Ignore
  }
}

export interface ClickToMoveToolContext {
  getRole: () => "GM" | "PLAYER";
  getPlayerId: () => string;
  getPlayerName: () => string;
  getConfig: () => FogGlobalConfig;
  getLinkedSheetTokenIds: () => string[];
  getFallbackTokenId: () => string;
  getCharacterForToken?: (tokenId: string) => CharacterSheet | undefined;
  getZones?: () => TerrainZone[];
  getAltitudes?: () => Record<string, TokenAltitudeState>;
  getBattlePhase?: () => BattlePhase;
  getMovementMode?: () => MovementMode;
  onMovementCheckPrompt?: (payload: {
    tokenId: string;
    checkTitle: string;
    summary: string;
  }) => void;
}

/**
 * Registers the persistent Click-to-Move tool mode + token context menu item.
 * Step 1: Click your token to select it.
 * Step 2: Hover destination square to preview PF2e 5-10-5 distance & wall check.
 * Step 3: Click destination square to move cleanly (even when token drag is locked!).
 */
export async function registerClickToMoveTool(
  ctx: ClickToMoveToolContext
): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) return () => {};

  let selectedTokenId: string | null = null;
  let lastPreviewAt = 0;

  const findMovableTokenIds = async (): Promise<Set<string>> => {
    const chars = await OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
    );
    if (ctx.getRole() === "GM") {
      return new Set(chars.map((c) => c.id));
    }
    return resolvePlayerViewerTokenIds({
      mode: ctx.getConfig().mode === "off" ? "directional_individual" : ctx.getConfig().mode,
      playerId: ctx.getPlayerId(),
      playerName: ctx.getPlayerName(),
      linkedSheetTokenIds: ctx.getLinkedSheetTokenIds(),
      playerFallbackTokenId: ctx.getFallbackTokenId(),
      config: ctx.getConfig(),
      sceneTokens: chars.map((c) => ({
        id: c.id,
        createdUserId: c.createdUserId,
        name: c.name,
      })),
    });
  };

  const renderMovePreview = async (pointer?: { x: number; y: number }) => {
    if (!selectedTokenId) {
      await clearClickMovePreview();
      return;
    }

    const now = Date.now();
    if (pointer && now - lastPreviewAt < 28) return;
    lastPreviewAt = now;

    const [tokenItems, dpi, wallData] = await Promise.all([
      OBR.scene.items.getItems((i) => i.id === selectedTokenId),
      OBR.scene.grid.getDpi(),
      readSceneWallsAndDoors(),
    ]);
    const tok = tokenItems[0];
    if (!tok || !isImage(tok)) {
      selectedTokenId = null;
      await clearClickMovePreview();
      return;
    }

    const meta = { [CLICK_MOVE_PREVIEW_META_KEY]: true };
    const cfg = ctx.getConfig();
    const ov = cfg.tokenOverrides[tok.id];
    const facingOffsetDeg = ov?.facingOffsetDeg ?? cfg.defaultFacingOffsetDeg;

    const existing = await OBR.scene.local.getItems(
      (i) => Boolean(i.metadata?.[CLICK_MOVE_PREVIEW_META_KEY])
    );
    const existingIds = new Set(existing.map((i) => i.id));

    const evalRes = pointer
      ? evaluateClickMovePath({
          fromPosition: tok.position,
          targetPointer: pointer,
          dpi,
          walls: wallData.segments,
          blockThroughWalls: cfg.blockMovementThroughWalls,
          facingOffsetDeg,
          currentRotationDeg: tok.rotation,
        })
      : null;

    const charSheet = ctx.getCharacterForToken?.(tok.id);
    const zones = ctx.getZones?.() ?? [];
    const altitudes = ctx.getAltitudes?.() ?? {};
    const phase = ctx.getBattlePhase?.() ?? "free_roam";
    const moveMode = ctx.getMovementMode?.() ?? "land";
    const pf2eEval = evalRes
      ? evaluatePf2eMovement({
          fromCell: evalRes.fromCell,
          toCell: evalRes.toCell,
          fromElevationFt: altitudes[tok.id]?.elevationFt ?? 0,
          mode: moveMode,
          speeds: charSheet?.speeds ?? { land: 25 },
          feats: charSheet?.movementFeats,
          activeConditions: (charSheet?.activeConditions ?? []).map((c) =>
            typeof c === "string" ? c : c.name
          ),
          remainingActions: 3,
          enforceTurnBudget: phase === "combat",
          zones,
          isPlayer: ctx.getRole() !== "GM",
        })
      : null;

    const isBlocked = Boolean(
      evalRes?.blockedByWall || (pf2eEval && !pf2eEval.allowed)
    );
    const hasCheck = Boolean(pf2eEval && pf2eEval.requiredChecks.length > 0);
    const accent = isBlocked ? "#ef4444" : hasCheck ? "#f59e0b" : "#38bdf8";
    const previewText = evalRes
      ? evalRes.blockedByWall
        ? `Wall Blocked (${evalRes.distanceFt} ft)`
        : pf2eEval && !pf2eEval.allowed
        ? pf2eEval.blockedReason || "Blocked"
        : pf2eEval
        ? pf2eEval.summaryLabel
        : `Move ${evalRes.distanceFt} ft`
      : "Click destination tile";

    if (
      existingIds.has(PREVIEW_RING_ID) &&
      existingIds.has(PREVIEW_TILE_ID) &&
      existingIds.has(PREVIEW_LINE_ID) &&
      existingIds.has(PREVIEW_LABEL_ID)
    ) {
      await OBR.scene.local.updateItems(
        [PREVIEW_RING_ID, PREVIEW_TILE_ID, PREVIEW_LINE_ID, PREVIEW_LABEL_ID],
        (drafts) => {
          for (const item of drafts) {
            if (item.id === PREVIEW_RING_ID) {
              item.position = { x: tok.position.x, y: tok.position.y };
            } else if (item.id === PREVIEW_TILE_ID) {
              item.visible = Boolean(evalRes && evalRes.distanceFt > 0);
              if (evalRes) {
                item.position = {
                  x: evalRes.toCell.gx * dpi,
                  y: evalRes.toCell.gy * dpi,
                };
                (item as unknown as { style: { strokeColor: string; fillColor: string } }).style.strokeColor = accent;
                (item as unknown as { style: { strokeColor: string; fillColor: string } }).style.fillColor = accent;
              }
            } else if (item.id === PREVIEW_LINE_ID) {
              item.visible = Boolean(evalRes && evalRes.distanceFt > 0);
              if (evalRes) {
                const cmds: PathCommand[] = [
                  [Command.MOVE, tok.position.x, tok.position.y],
                  [
                    Command.LINE,
                    evalRes.snappedPosition.x,
                    evalRes.snappedPosition.y,
                  ],
                ];
                (item as unknown as { commands: PathCommand[]; style: { strokeColor: string } }).commands = cmds;
                (item as unknown as { style: { strokeColor: string } }).style.strokeColor = accent;
              }
            } else if (item.id === PREVIEW_LABEL_ID) {
              item.visible = Boolean(evalRes && evalRes.distanceFt > 0);
              if (evalRes) {
                item.position = {
                  x: evalRes.snappedPosition.x - dpi * 0.38,
                  y: evalRes.snappedPosition.y - dpi * 0.62,
                };
                const txt = previewText;
                (item as unknown as { text: { plainText: string; style: { fillColor: string } } }).text.plainText = txt;
                (item as unknown as { text: { style: { fillColor: string } } }).text.style.fillColor = accent;
              }
            }
          }
        },
        true
      );
      return;
    }

    // Initial creation of the 4 persistent preview items
    await clearClickMovePreview();
    const ring = buildShape()
      .id(PREVIEW_RING_ID)
      .shapeType("CIRCLE")
      .width(dpi * 1.08)
      .height(dpi * 1.08)
      .position({ x: tok.position.x, y: tok.position.y })
      .fillColor("#38bdf8")
      .fillOpacity(0.14)
      .strokeColor("#38bdf8")
      .strokeWidth(4)
      .strokeOpacity(0.95)
      .layer("POINTER")
      .disableHit(true)
      .locked(true)
      .metadata(meta)
      .build();

    const tile = buildShape()
      .id(PREVIEW_TILE_ID)
      .shapeType("RECTANGLE")
      .width(dpi)
      .height(dpi)
      .position(
        evalRes
          ? { x: evalRes.toCell.gx * dpi, y: evalRes.toCell.gy * dpi }
          : { x: tok.position.x - dpi / 2, y: tok.position.y - dpi / 2 }
      )
      .fillColor(accent)
      .fillOpacity(0.22)
      .strokeColor(accent)
      .strokeWidth(3)
      .visible(Boolean(evalRes && evalRes.distanceFt > 0))
      .layer("POINTER")
      .disableHit(true)
      .locked(true)
      .metadata(meta)
      .build();

    const line = buildPath()
      .id(PREVIEW_LINE_ID)
      .commands(
        evalRes
          ? [
              [Command.MOVE, tok.position.x, tok.position.y],
              [Command.LINE, evalRes.snappedPosition.x, evalRes.snappedPosition.y],
            ]
          : [
              [Command.MOVE, tok.position.x, tok.position.y],
              [Command.LINE, tok.position.x, tok.position.y],
            ]
      )
      .fillOpacity(0)
      .strokeColor(accent)
      .strokeWidth(4)
      .strokeDash([10, 8])
      .visible(Boolean(evalRes && evalRes.distanceFt > 0))
      .layer("POINTER")
      .disableHit(true)
      .locked(true)
      .metadata(meta)
      .build();

    const label = buildText()
      .id(PREVIEW_LABEL_ID)
      .plainText(previewText)
      .fontSize(13)
      .fontWeight(800)
      .fillColor(accent)
      .strokeColor("#08090e")
      .strokeWidth(3)
      .position({
        x: (evalRes?.snappedPosition.x ?? tok.position.x) - dpi * 0.38,
        y: (evalRes?.snappedPosition.y ?? tok.position.y) - dpi * 0.62,
      })
      .visible(Boolean(evalRes && evalRes.distanceFt > 0))
      .layer("POINTER")
      .disableHit(true)
      .locked(true)
      .metadata(meta)
      .build();

    const toAdd: Item[] = [ring, tile, line, label];
    await OBR.scene.local.addItems(toAdd);
  };

  await OBR.tool.createMode({
    id: CLICK_MOVE_MODE_ID,
    icons: [
      {
        icon: ICON_URL,
        label: "Click-to-Move Token",
        filter: { activeTools: ["rodeo.owlbear.tool/move"] },
      },
    ],
    cursors: [{ cursor: "pointer" }],
    onToolClick: async (_toolCtx, event) => {
      const movableIds = await findMovableTokenIds();
      const dpi = await OBR.scene.grid.getDpi();

      // Check if user clicked on one of their own tokens
      let clickedOwnTokenId: string | null = null;
      if (event.target && movableIds.has(event.target.id)) {
        clickedOwnTokenId = event.target.id;
      } else {
        // Also check proximity (locked tokens may not populate event.target!)
        const chars = await OBR.scene.items.getItems(
          (item) =>
            item.layer === "CHARACTER" &&
            isImage(item) &&
            !item.attachedTo &&
            movableIds.has(item.id)
        );
        let bestDist = dpi * 0.55;
        for (const c of chars) {
          const d = Math.hypot(
            event.pointerPosition.x - c.position.x,
            event.pointerPosition.y - c.position.y
          );
          if (d < bestDist) {
            bestDist = d;
            clickedOwnTokenId = c.id;
          }
        }
      }

      // Clicking a token selects (or switches) the moving token
      if (clickedOwnTokenId && clickedOwnTokenId !== selectedTokenId) {
        selectedTokenId = clickedOwnTokenId;
        await renderMovePreview();
        return;
      }

      // Clicking the already-selected token cancels selection
      if (clickedOwnTokenId && clickedOwnTokenId === selectedTokenId) {
        selectedTokenId = null;
        await clearClickMovePreview();
        return;
      }

      // Otherwise, if a token is selected, move it to the clicked destination tile!
      if (!selectedTokenId) {
        await OBR.notification.show(
          "Click your token first, then click the destination tile.",
          "INFO"
        );
        return;
      }

      const [tokenItems, wallData] = await Promise.all([
        OBR.scene.items.getItems((i) => i.id === selectedTokenId),
        readSceneWallsAndDoors(),
      ]);
      const tok = tokenItems[0];
      if (!tok || !isImage(tok)) {
        selectedTokenId = null;
        await clearClickMovePreview();
        return;
      }

      const cfg = ctx.getConfig();
      const ov = cfg.tokenOverrides[tok.id];
      const facingOffsetDeg = ov?.facingOffsetDeg ?? cfg.defaultFacingOffsetDeg;
      const evalRes = evaluateClickMovePath({
        fromPosition: tok.position,
        targetPointer: event.pointerPosition,
        dpi,
        walls: wallData.segments,
        blockThroughWalls: cfg.blockMovementThroughWalls,
        facingOffsetDeg,
        currentRotationDeg: tok.rotation,
      });

      if (evalRes.distanceFt === 0) {
        selectedTokenId = null;
        await clearClickMovePreview();
        return;
      }

      if (evalRes.blockedByWall) {
        await OBR.notification.show(
          "Movement blocked by a wall or closed door!",
          "WARNING"
        );
        return;
      }

      const charSheet = ctx.getCharacterForToken?.(tok.id);
      const zones = ctx.getZones?.() ?? [];
      const altitudes = ctx.getAltitudes?.() ?? {};
      const phase = ctx.getBattlePhase?.() ?? "free_roam";
      const moveMode = ctx.getMovementMode?.() ?? "land";
      const pf2eEval = evaluatePf2eMovement({
        fromCell: evalRes.fromCell,
        toCell: evalRes.toCell,
        fromElevationFt: altitudes[tok.id]?.elevationFt ?? 0,
        mode: moveMode,
        speeds: charSheet?.speeds ?? { land: 25 },
        feats: charSheet?.movementFeats,
        activeConditions: (charSheet?.activeConditions ?? []).map((c) =>
          typeof c === "string" ? c : c.name
        ),
        remainingActions: 3,
        enforceTurnBudget: phase === "combat",
        zones,
        isPlayer: ctx.getRole() !== "GM",
      });

      if (!pf2eEval.allowed) {
        await OBR.notification.show(
          pf2eEval.blockedReason || "Movement blocked by PF2e rules.",
          "WARNING"
        );
        return;
      }

      if (pf2eEval.crossedTriggers.length > 0 && ctx.getRole() !== "GM") {
        const trig = pf2eEval.crossedTriggers[0];
        await broadcastTriggerCrossed({
          id: crypto.randomUUID(),
          zoneId: trig.id,
          zoneName: trig.name,
          zoneKind: trig.kind,
          tokenId: tok.id,
          tokenName: tok.name,
          playerId: ctx.getPlayerId(),
          playerName: ctx.getPlayerName(),
          entryPosition: evalRes.snappedPosition,
          previousPosition: tok.position,
          linkedEncounterId: trig.linkedEncounterId,
          triggerNote: trig.triggerNote,
          dc: trig.dc,
          elevationFt: trig.elevationFt,
          at: Date.now(),
        });
        if (trig.pauseAndAskGm || (trig.kind === "pit" && trig.hidden)) {
          await OBR.notification.show(
            "Hold on — you triggered something! Waiting for GM...",
            "INFO"
          );
          selectedTokenId = null;
          await clearClickMovePreview();
          return;
        }
      }

      if (pf2eEval.requiredChecks.length > 0) {
        const first = pf2eEval.requiredChecks[0];
        await OBR.notification.show(
          `${first.title}: Roll ${first.skillLabel} DC ${first.dc} (${first.actionCost}A) — open Terrain to resolve!`,
          "INFO"
        );
        ctx.onMovementCheckPrompt?.({
          tokenId: tok.id,
          checkTitle: first.title,
          summary: first.summary,
        });
      }

      const nextRotation =
        cfg.directionalVisionEnabled && cfg.autoFaceOnMove
          ? evalRes.facingRotationDeg
          : tok.rotation;

      // Clear selection & preview immediately for crisp responsiveness
      const movedId = tok.id;
      selectedTokenId = null;
      await clearClickMovePreview();

      if (ctx.getRole() === "GM" || !tok.locked) {
        try {
          await OBR.scene.items.updateItems([movedId], (drafts) => {
            for (const item of drafts) {
              item.position = evalRes.snappedPosition;
              item.rotation = nextRotation;
            }
          });
          return;
        } catch {
          // Fall through to GM authoritative broadcast request
        }
      }

      // Authoritative GM move request (handles GM-locked tokens!)
      await broadcastTokenMoveRequest({
        requestId: crypto.randomUUID(),
        tokenId: movedId,
        playerId: ctx.getPlayerId(),
        playerName: ctx.getPlayerName(),
        toPosition: evalRes.snappedPosition,
        rotation: nextRotation,
        at: Date.now(),
      });
    },
    onToolMove: async (_toolCtx, event) => {
      if (selectedTokenId) {
        await renderMovePreview(event.pointerPosition);
      }
    },
    onKeyDown: async (_toolCtx, event) => {
      if (event.key === "Escape") {
        selectedTokenId = null;
        await clearClickMovePreview();
      }
    },
    onDeactivate: async () => {
      selectedTokenId = null;
      await clearClickMovePreview();
    },
  });

  // Also register a 1-click context menu shortcut on CHARACTER tokens
  await OBR.contextMenu.create({
    id: CLICK_MOVE_CONTEXT_MENU_ID,
    icons: [
      {
        icon: ICON_URL,
        label: "Click-to-Move Token",
        filter: {
          every: [{ key: "layer", value: "CHARACTER" }],
          max: 1,
        },
      },
    ],
    onClick: async (menuCtx) => {
      const target = menuCtx.items[0];
      if (!target) return;
      const movableIds = await findMovableTokenIds();
      if (!movableIds.has(target.id)) {
        await OBR.notification.show(
          "You can only Click-to-Move your own token.",
          "WARNING"
        );
        return;
      }
      selectedTokenId = target.id;
      await OBR.tool.activateMode("rodeo.owlbear.tool/move", CLICK_MOVE_MODE_ID);
      await renderMovePreview();
    },
  });

  return () => {
    selectedTokenId = null;
    void clearClickMovePreview();
    void OBR.tool.removeMode(CLICK_MOVE_MODE_ID);
    void OBR.contextMenu.remove(CLICK_MOVE_CONTEXT_MENU_ID);
  };
}

export async function activateClickToMoveMode(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.tool.activateMode("rodeo.owlbear.tool/move", CLICK_MOVE_MODE_ID);
  } catch (err) {
    console.warn("[PF2e Flow] Unable to activate Click-to-Move mode:", err);
  }
}
