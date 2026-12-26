import OBR, { buildShape, buildText, type Item } from "@owlbear-rodeo/sdk";
import type {
  ActiveBattleState,
  PlayerBattleSnapshot,
  TokenRef,
} from "../../core/types";
import { EXTENSION_ID } from "../../core/constants";
import { formatCondition } from "../combat/conditions";

const OVERLAY_META_KEY = `${EXTENSION_ID}/battle-overlay`;

interface OverlayRenderJob {
  role: "GM" | "PLAYER";
  gmBattle?: ActiveBattleState | null;
  playerSnapshot?: PlayerBattleSnapshot | null;
  tokens: TokenRef[];
}

let isDraining = false;
let pendingJob: OverlayRenderJob | null = null;
let lastRenderedSignature = "";

function buildSignature(job: OverlayRenderJob): string {
  const tokenSig = job.tokens
    .map(
      (t) =>
        `${t.id}:${Math.round(t.position.x)},${Math.round(t.position.y)}:${
          t.gridSize?.width ?? 1
        }x${t.gridSize?.height ?? 1}`
    )
    .join("|");

  if (job.role === "GM") {
    const b = job.gmBattle;
    if (!b || b.status !== "active" || !b.visibility.showGmMapOverlays) {
      return "EMPTY";
    }
    const cSig = b.combatants
      .map(
        (c, i) =>
          `${c.id}:${i === b.activeTurnIndex ? 1 : 0}:${c.linkedTokenId ?? ""}:${
            c.currentHp ?? ""
          }/${c.maxHp ?? ""}:${c.hpSteps ?? ""}:${c.hpPercent ?? ""}:${
            c.hpWords ?? ""
          }:${c.ac ?? ""}:${c.activeConditions.map(formatCondition).join(",")}`
      )
      .join(";");
    return `GM|${b.hiddenTurn ? 1 : 0}|${cSig}|${tokenSig}`;
  }

  const snap = job.playerSnapshot;
  if (!snap || !snap.visible || !snap.showMapOverlays) {
    return "EMPTY";
  }
  const pSig = snap.combatants
    .map(
      (c) =>
        `${c.id}:${c.id === snap.activeTurnCombatantId ? 1 : 0}:${
          c.linkedTokenId ?? ""
        }:${c.hpPercent ?? ""}:${c.hpSteps ?? ""}:${c.statusLabel ?? ""}:${c.activeConditions
          .map(formatCondition)
          .join(",")}`
    )
    .join(";");
  return `PL|${pSig}|${tokenSig}`;
}

async function deleteExistingOverlays(): Promise<void> {
  const existing = await OBR.scene.local.getItems(
    (item) => Boolean(item.metadata?.[OVERLAY_META_KEY])
  );
  if (existing.length > 0) {
    await OBR.scene.local.deleteItems(existing.map((i) => i.id));
  }
}

function buildOverlayItemsForToken(params: {
  token: TokenRef;
  dpi: number;
  isActiveTurn: boolean;
  hpPercent?: number;
  hpSteps?: 0 | 1 | 2 | 3 | 4;
  hpLabel?: string;
  conditionsText?: string;
  isPc: boolean;
}): Item[] {
  const {
    token,
    dpi,
    isActiveTurn,
    hpPercent,
    hpSteps,
    hpLabel,
    conditionsText,
    isPc,
  } = params;
  const items: Item[] = [];
  const wSquares = Math.max(1, token.gridSize?.width ?? 1);
  const hSquares = Math.max(1, token.gridSize?.height ?? 1);
  const widthPx = wSquares * dpi;
  const heightPx = hSquares * dpi;
  const meta = { [OVERLAY_META_KEY]: true };

  // 1. Active Turn Ring
  if (isActiveTurn) {
    const ring = buildShape()
      .shapeType("CIRCLE")
      .width(widthPx * 1.12)
      .height(heightPx * 1.12)
      .position({ x: token.position.x, y: token.position.y })
      .fillColor("#f59e0b")
      .fillOpacity(0.12)
      .strokeColor("#f59e0b")
      .strokeWidth(5)
      .strokeOpacity(0.95)
      .attachedTo(token.id)
      .disableHit(true)
      .locked(true)
      .layer("ATTACHMENT")
      .metadata(meta)
      .build();
    items.push(ring);
  }

  const barW = Math.max(54, Math.round(widthPx * 0.82));
  const barH = 10;
  const barLeft = token.position.x - barW / 2;
  const barTop = token.position.y + heightPx / 2 + 4;
  const hasBar = hpSteps !== undefined || hpPercent !== undefined;

  // 2a. 4-Segment Stepped HP Bar (no numbers or continuous percentages)
  if (hpSteps !== undefined) {
    const clampedSteps = Math.max(0, Math.min(4, Math.round(hpSteps)));
    const gap = 3;
    const segW = Math.max(6, (barW - gap * 3) / 4);
    const fillColor =
      clampedSteps <= 1
        ? "#ef4444"
        : clampedSteps === 2
        ? "#f59e0b"
        : isPc
        ? "#38bdf8"
        : "#22c55e";

    for (let i = 0; i < 4; i++) {
      const filled = i < clampedSteps;
      const seg = buildShape()
        .shapeType("RECTANGLE")
        .width(segW)
        .height(barH)
        .position({ x: barLeft + i * (segW + gap), y: barTop })
        .fillColor(filled ? fillColor : "#111114")
        .fillOpacity(filled ? 0.95 : 0.88)
        .strokeColor(filled ? fillColor : "#2e2e3a")
        .strokeWidth(1.5)
        .attachedTo(token.id)
        .disableHit(true)
        .locked(true)
        .layer("ATTACHMENT")
        .metadata(meta)
        .build();
      items.push(seg);
    }
  } else if (hpPercent !== undefined) {
    // 2b. Compact Continuous HP Bar underneath token
    const track = buildShape()
      .shapeType("RECTANGLE")
      .width(barW)
      .height(barH)
      .position({ x: barLeft, y: barTop })
      .fillColor("#111114")
      .fillOpacity(0.88)
      .strokeColor("#2e2e3a")
      .strokeWidth(1.5)
      .attachedTo(token.id)
      .disableHit(true)
      .locked(true)
      .layer("ATTACHMENT")
      .metadata(meta)
      .build();
    items.push(track);

    const fillW = Math.max(
      0,
      Math.round(((barW - 2) * Math.max(0, Math.min(100, hpPercent))) / 100)
    );
    if (fillW > 0) {
      const fillColor =
        hpPercent <= 25
          ? "#ef4444"
          : hpPercent <= 50
          ? "#f59e0b"
          : isPc
          ? "#38bdf8"
          : "#22c55e";
      const fill = buildShape()
        .shapeType("RECTANGLE")
        .width(fillW)
        .height(barH - 2)
        .position({ x: barLeft + 1, y: barTop + 1 })
        .fillColor(fillColor)
        .fillOpacity(0.95)
        .strokeOpacity(0)
        .attachedTo(token.id)
        .disableHit(true)
        .locked(true)
        .layer("ATTACHMENT")
        .metadata(meta)
        .build();
      items.push(fill);
    }
  }

  if (hpLabel) {
    const text = buildText()
      .plainText(hpLabel)
      .fontSize(11)
      .fontWeight(700)
      .fillColor("#f4f4f6")
      .strokeColor("#111114")
      .strokeWidth(2)
      .position({ x: barLeft, y: hasBar ? barTop + barH + 2 : barTop })
      .attachedTo(token.id)
      .disableHit(true)
      .locked(true)
      .layer("ATTACHMENT")
      .metadata(meta)
      .build();
    items.push(text);
  }

  // 3. Condition Chip Pill above token
  if (conditionsText) {
    const condText = buildText()
      .plainText(conditionsText)
      .fontSize(11)
      .fontWeight(700)
      .fillColor("#fde68a")
      .strokeColor("#111114")
      .strokeWidth(2.5)
      .position({
        x: token.position.x - widthPx / 2,
        y: token.position.y - heightPx / 2 - 20,
      })
      .attachedTo(token.id)
      .disableHit(true)
      .locked(true)
      .layer("ATTACHMENT")
      .metadata(meta)
      .build();
    items.push(condText);
  }

  return items;
}

async function drainOverlayQueue(): Promise<void> {
  if (isDraining) return;
  isDraining = true;

  try {
    while (pendingJob) {
      const job = pendingJob;
      pendingJob = null;

      if (!OBR.isAvailable || !OBR.isReady) continue;
      const ready = await OBR.scene.isReady();
      if (!ready) continue;

      const sig = buildSignature(job);
      if (sig === lastRenderedSignature) continue;

      await deleteExistingOverlays();
      if (sig === "EMPTY") {
        lastRenderedSignature = sig;
        continue;
      }

      const dpi = await OBR.scene.grid.getDpi();
      const tokenById = new Map(job.tokens.map((t) => [t.id, t]));
      const itemsToAdd: Item[] = [];

      if (job.role === "GM" && job.gmBattle) {
        const b = job.gmBattle;
        const isHubBattle = b.id.startsWith("connector:");
        b.combatants.forEach((c, idx) => {
          if (!c.linkedTokenId) return;
          const tok = tokenById.get(c.linkedTokenId);
          if (!tok) return;
          const conds = c.activeConditions.map(formatCondition).join(" · ");
          const hasExactHp = c.currentHp !== undefined && c.maxHp !== undefined;
          const pct = hasExactHp
            ? c.maxHp! > 0
              ? Math.round((c.currentHp! / c.maxHp!) * 100)
              : 0
            : c.hpSteps === undefined
            ? c.hpPercent
            : undefined;
          const acPart = c.ac !== undefined ? `AC ${c.ac}` : "";
          const hpPart = hasExactHp
            ? `${c.currentHp}/${c.maxHp}`
            : !isHubBattle
            ? ""
            : c.hpSteps === undefined && c.hpPercent === undefined && c.hpWords
            ? c.hpWords
            : "";
          const labelParts = [hpPart, acPart].filter(Boolean);
          itemsToAdd.push(
            ...buildOverlayItemsForToken({
              token: tok,
              dpi,
              isActiveTurn: !b.hiddenTurn && idx === b.activeTurnIndex,
              hpPercent: pct,
              hpSteps: c.hpSteps,
              hpLabel: labelParts.length > 0 ? labelParts.join(" · ") : undefined,
              conditionsText: conds || undefined,
              isPc: c.side === "pc",
            })
          );
        });
      } else if (job.role === "PLAYER" && job.playerSnapshot) {
        const snap = job.playerSnapshot;
        for (const c of snap.combatants) {
          if (!c.linkedTokenId) continue;
          const tok = tokenById.get(c.linkedTokenId);
          if (!tok) continue;
          const conds = c.activeConditions.map(formatCondition).join(" · ");
          const hpLabel =
            c.currentHp !== undefined && c.maxHp !== undefined
              ? `${c.currentHp}/${c.maxHp}`
              : c.hpSteps === undefined &&
                c.hpPercent === undefined &&
                c.statusLabel &&
                c.statusLabel !== "Healthy"
              ? c.statusLabel
              : undefined;
          itemsToAdd.push(
            ...buildOverlayItemsForToken({
              token: tok,
              dpi,
              isActiveTurn: c.id === snap.activeTurnCombatantId,
              hpPercent: c.hpSteps === undefined ? c.hpPercent : undefined,
              hpSteps: c.hpSteps,
              hpLabel,
              conditionsText: conds || undefined,
              isPc: c.side === "pc",
            })
          );
        }
      }

      if (itemsToAdd.length > 0) {
        await OBR.scene.local.addItems(itemsToAdd);
      }
      lastRenderedSignature = sig;
    }
  } catch (err) {
    lastRenderedSignature = "";
    console.warn("[PF2e Flow] Local battle overlay sync error:", err);
  } finally {
    isDraining = false;
  }
}

export function syncBattleOverlays(job: OverlayRenderJob): void {
  pendingJob = job;
  void drainOverlayQueue();
}

export async function clearBattleOverlays(): Promise<void> {
  pendingJob = null;
  lastRenderedSignature = "";
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    const ready = await OBR.scene.isReady();
    if (!ready) return;
    await deleteExistingOverlays();
  } catch {
    // Ignore cleanup errors on scene unload
  }
}
