import { useCallback, useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Flame,
  Swords,
  Wand2,
  Target,
  CheckCircle2,
  Link2,
  BookmarkPlus,
  ExternalLink,
  BookOpen,
  Zap,
  Footprints,
  X,
  Shield,
  RotateCcw,
  AlertTriangle,
  EyeOff,
  Skull,
  Undo2,
  ShieldOff,
  Coffee,
} from "lucide-react";
import { DEGREE_META } from "../../core/constants";
import type {
  ActiveAoeConfig,
  AoeShape,
  BattleCombatant,
  CharacterSheet,
  CombatEvent,
  DegreeOfSuccess,
  FightSession,
  MonsterTemplate,
  PendingMovement,
  SaveRequestPayload,
  SaveType,
  SpellActionVariant,
  StoredSpellMetadata,
  TargetConcealment,
  TokenRef,
} from "../../core/types";
import {
  COMMON_DAMAGE_TYPES,
  formatHeightenedDamage,
  getAllKnownSpellNames,
  getAonSpellSearchUrl,
  lookupSpellMetadata,
  normalizeSpellKey,
} from "../pathbuilder/spellDict";
import {
  activateObrAoeTool,
  getAoeColor,
  setActiveAoeConfig,
  type AoeLivePreviewState,
} from "../aoe/aoeTool";
import {
  buildSpatialSummary,
  computeAoeArea,
  findOverlappingTokens,
  isFlanked,
  type TokenFootprint,
} from "../aoe/pf2eGrid";
import { broadcastCastFlash, broadcastSaveRequested } from "../obr/broadcast";
import { parseAttackEffectNote } from "../battle/damageAutomation";
import { ConditionChips } from "./ConditionChips";
import { FightSessionBar } from "./FightSessionBar";
import { HpMathBar } from "./HpMathBar";
import {
  applyHpChangeWithDying,
  clearStartOfTurnConditions,
  ensureSheetCondition,
  getEffectiveConditions,
  REACTION_PRESETS,
  resolveDyingRecovery,
  TACTICAL_ACTIONS,
  tickConditionsOnEndTurn,
  type ReactionPreset,
} from "./conditions";
import {
  ATTACK_TRAIT_TACTICAL_IDS,
  computeMapTiers,
  computeNextAttacksThisTurn,
  computeShieldBlock,
  createFreshTurnEconomy,
  formatSignedBonus,
  getActiveMapTierIndex,
  getMapStepLabel,
  isShieldBroken,
  parseSpellActionCost,
  spendActionPips,
  toggleActionPip,
  type TurnEconomyState,
} from "./turnEconomy";
import { getCharacterFeatActions } from "../../core/aonCatalogSync";

type ActionMode = "weapon" | "spell_attack" | "aoe";

interface CombatActionPanelProps {
  isGm: boolean;
  fightSessions: FightSession[];
  activeSessionId: string;
  onSelectActiveSession: (sessionId: string) => void;
  onCreateFightSession: (name: string, setting?: string) => void;
  activeCharacter: CharacterSheet | null;
  turnEconomy: TurnEconomyState;
  onUpdateTurnEconomy: (updater: (prev: TurnEconomyState) => TurnEconomyState) => void;
  selectedTarget: TokenRef | null;
  sceneTokens: TokenRef[];
  playerId: string;
  isObrAvailable: boolean;
  isAoeToolActive: boolean;
  aoePreview: AoeLivePreviewState;
  spellDbVersion: number;
  pendingMovement: PendingMovement | null;
  latestEventId?: string;
  quickSpellRequest: { spellName: string; rank: number; spellDc: number } | null;
  onClearQuickSpell: () => void;
  onConsumePendingMovement: () => void;
  onDismissPendingMovement: () => void;
  onSelectTarget: (target: TokenRef | null) => void;
  onUpdateCharacter: (sheet: CharacterSheet) => void;
  onSaveSpellMetadata: (entry: StoredSpellMetadata) => void;
  onLogCombatEvent: (event: CombatEvent) => void;
  onAoeCastSimulated?: (payload: SaveRequestPayload) => void;
  targetConcealment?: Record<string, TargetConcealment>;
  onSetTargetConcealment?: (tokenId: string, level: TargetConcealment | null) => void;
  allyTokenIds?: string[];
  canUndo?: boolean;
  undoLabel?: string;
  onUndo?: () => void;
  onOpenRestModal?: () => void;
  monsterContext?: {
    template: MonsterTemplate;
    combatant: BattleCombatant;
    onSpendAbilityUse?: (abilityKey: string) => void;
  } | null;
  onRemoteArmAoe?: (config: ActiveAoeConfig) => void;
  onApplyOutcomeToBattle?: (params: {
    tokenId?: string;
    targetName?: string;
    damage?: number;
    conditions?: string[];
  }) => void;
  serverTicksFrightened?: boolean;
  onConnectorEndTurn?: () => Promise<void> | void;
  endTurnDisabled?: boolean;
  endTurnDisabledReason?: string;
}

function tokenToFootprint(token: TokenRef): TokenFootprint {
  const w = Math.max(1, token.gridSize?.width ?? 1);
  const h = Math.max(1, token.gridSize?.height ?? 1);
  const minX = token.gridCell?.x ?? Math.floor(token.position.x / 150);
  const minY = token.gridCell?.y ?? Math.floor(token.position.y / 150);
  const maxX = minX + w - 1;
  const maxY = minY + h - 1;
  const cells = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      cells.push({ x, y });
    }
  }
  return { minX, minY, maxX, maxY, cells };
}

const DEGREES: DegreeOfSuccess[] = ["crit_success", "success", "fail", "crit_fail"];
const SIZE_OPTIONS = [5, 10, 15, 20, 30, 60, 120];

export function CombatActionPanel({
  isGm,
  fightSessions,
  activeSessionId,
  onSelectActiveSession,
  onCreateFightSession,
  activeCharacter,
  turnEconomy,
  onUpdateTurnEconomy,
  selectedTarget,
  sceneTokens,
  playerId,
  isObrAvailable,
  isAoeToolActive,
  aoePreview,
  spellDbVersion,
  pendingMovement,
  latestEventId,
  quickSpellRequest,
  onClearQuickSpell,
  onConsumePendingMovement,
  onDismissPendingMovement,
  onSelectTarget,
  onUpdateCharacter,
  onSaveSpellMetadata,
  onLogCombatEvent,
  onAoeCastSimulated,
  targetConcealment,
  onSetTargetConcealment,
  allyTokenIds = [],
  canUndo = false,
  undoLabel,
  onUndo,
  onOpenRestModal,
  monsterContext = null,
  onRemoteArmAoe,
  onApplyOutcomeToBattle,
  serverTicksFrightened = false,
  onConnectorEndTurn,
  endTurnDisabled = false,
  endTurnDisabledReason,
}: CombatActionPanelProps) {
  const [mode, setMode] = useState<ActionMode>("weapon");

  // Weapon / single-target spell / tactical / reaction state
  const [selectedWeaponId, setSelectedWeaponId] = useState<string>("");
  const [customActionName, setCustomActionName] = useState<string>("");
  const [damageInput, setDamageInput] = useState<string>("");
  const [damageType, setDamageType] = useState<string>("fire");
  const [notes, setNotes] = useState<string>("");
  const [lastLoggedBanner, setLastLoggedBanner] = useState<string | null>(null);
  const [pendingApplyOutcome, setPendingApplyOutcome] = useState<{
    tokenId?: string;
    targetName?: string;
    damage?: number;
    conditions?: string[];
  } | null>(null);
  const [selectedTacticalId, setSelectedTacticalId] = useState<string | null>(null);
  const [selectedFeatKey, setSelectedFeatKey] = useState<string | null>(null);
  const [isReaction, setIsReaction] = useState<boolean>(false);
  const [reactionPreset, setReactionPreset] = useState<ReactionPreset>("Reactive Strike");
  const [gearDrawerOpen, setGearDrawerOpen] = useState<boolean>(false);
  const [shieldBlockOpen, setShieldBlockOpen] = useState<boolean>(false);
  const [incomingBlockDamage, setIncomingBlockDamage] = useState<string>("");
  const [persistentReminderDue, setPersistentReminderDue] = useState<boolean>(false);
  const [showTargetVis, setShowTargetVis] = useState<boolean>(false);
  const [showDmgMath, setShowDmgMath] = useState<boolean>(false);
  const [showNotes, setShowNotes] = useState<boolean>(false);
  const [dyingCritToggle, setDyingCritToggle] = useState<boolean>(false);

  // AoE configuration state
  const [aoeSpellName, setAoeSpellName] = useState<string>("Fireball");
  const [aoeRank, setAoeRank] = useState<number>(3);
  const [aoeShape, setAoeShape] = useState<AoeShape>("burst");
  const [aoeSizeFt, setAoeSizeFt] = useState<number>(20);
  const [aoeSaveType, setAoeSaveType] = useState<SaveType>("Reflex");
  const [aoeDamageType, setAoeDamageType] = useState<string>("fire");
  const [aoeSaveDc, setAoeSaveDc] = useState<string>("21");
  const [aoeRolledDamage, setAoeRolledDamage] = useState<string>("");
  const [includeCaster, setIncludeCaster] = useState<boolean>(false);
  const [localCasterTokenId, setLocalCasterTokenId] = useState<string>("");
  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number>(0);

  const effectiveCasterTokenId =
    activeCharacter?.linkedTokenId ?? (localCasterTokenId || undefined);

  const selectedTactical = selectedTacticalId
    ? TACTICAL_ACTIONS.find((a) => a.id === selectedTacticalId) ?? null
    : null;

  const characterFeatActions = getCharacterFeatActions(activeCharacter);
  const selectedFeatAction = selectedFeatKey
    ? characterFeatActions.find((a) => a.actionKey === selectedFeatKey) ?? null
    : null;

  const allCharacterSpells = activeCharacter
    ? [
        ...activeCharacter.spellCasters.flatMap((sc) => {
          const groups =
            sc.preparedByRank.length > 0 ? sc.preparedByRank : sc.spellsByRank;
          return groups.flatMap((g) =>
            g.spells.map((spell) => ({
              spell,
              rank: g.rank,
              dc: sc.spellDc,
            }))
          );
        }),
        ...(activeCharacter.focusSpellGroups ?? []).flatMap((fg) => [
          ...fg.focusCantrips.map((spell) => ({ spell, rank: 0, dc: fg.spellDc })),
          ...fg.focusSpells.map((spell) => ({
            spell,
            rank: fg.focusRank,
            dc: fg.spellDc,
          })),
        ]),
      ]
    : [];

  const readyWeapons = activeCharacter
    ? activeCharacter.weapons.filter((w) => !w.isStowed)
    : [];
  const stowedWeaponsCount = activeCharacter
    ? activeCharacter.weapons.length - readyWeapons.length
    : 0;

  const prevCharKeyRef = useRef<string>("");

  // Sync default weapon when loadout changes; only reset AoE DC/rank when switching characters
  useEffect(() => {
    if (!activeCharacter) {
      setSelectedWeaponId("");
      prevCharKeyRef.current = "";
      return;
    }
    const available = activeCharacter.weapons.filter((w) => !w.isStowed);
    const stillValid = available.some((w) => w.id === selectedWeaponId);
    if (!stillValid) {
      setSelectedWeaponId(available[0]?.id ?? "");
    }
    if (prevCharKeyRef.current !== activeCharacter.characterKey) {
      prevCharKeyRef.current = activeCharacter.characterKey;
      setLocalCasterTokenId("");
      if (activeCharacter.spellCasters.length > 0) {
        setAoeSaveDc(String(activeCharacter.spellCasters[0].spellDc));
      } else if (
        activeCharacter.focusSpellGroups &&
        activeCharacter.focusSpellGroups.length > 0
      ) {
        setAoeSaveDc(String(activeCharacter.focusSpellGroups[0].spellDc));
        setAoeRank(activeCharacter.focusSpellGroups[0].focusRank);
      }
    }
  }, [activeCharacter, selectedWeaponId]);

  const buildCurrentAoeConfig = useCallback((): ActiveAoeConfig => {
    const parsedDc = aoeSaveDc.trim() ? Number(aoeSaveDc) : undefined;
    const parsedDmg = aoeRolledDamage.trim() ? Number(aoeRolledDamage) : undefined;
    const meta = lookupSpellMetadata(aoeSpellName);
    const variant = meta?.variants?.[selectedVariantIdx];
    const actionCost = parseSpellActionCost(meta?.actions, variant?.actions);

    return {
      casterCharacterKey: activeCharacter?.characterKey ?? "unknown",
      casterName: activeCharacter?.name ?? "Caster",
      casterTokenId: effectiveCasterTokenId,
      spellName: aoeSpellName.trim() || "Custom AoE Spell",
      spellRank: aoeRank,
      shape: aoeShape,
      sizeFt: aoeSizeFt,
      saveType: aoeSaveType,
      saveDc: parsedDc !== undefined && !Number.isNaN(parsedDc) ? parsedDc : undefined,
      damageType: aoeDamageType,
      rolledDamage:
        parsedDmg !== undefined && !Number.isNaN(parsedDmg) ? parsedDmg : undefined,
      includeCaster,
      actionCost,
    };
  }, [
    activeCharacter,
    effectiveCasterTokenId,
    aoeSpellName,
    aoeRank,
    aoeShape,
    aoeSizeFt,
    aoeSaveType,
    aoeSaveDc,
    aoeDamageType,
    aoeRolledDamage,
    includeCaster,
    selectedVariantIdx,
  ]);

  // Dynamically sync AoE settings into the OBR tool whenever any AoE parameter changes
  useEffect(() => {
    setActiveAoeConfig(buildCurrentAoeConfig());
  }, [buildCurrentAoeConfig]);

  // Handle quick spell selection from Pathbuilder sheet
  useEffect(() => {
    if (!quickSpellRequest) return;
    const { spellName, rank, spellDc } = quickSpellRequest;
    const meta = lookupSpellMetadata(spellName);

    setAoeSaveDc(String(spellDc));
    setAoeRank(rank);
    setSelectedVariantIdx(0);
    setSelectedTacticalId(null);

    if (meta?.area) {
      setMode("aoe");
      setAoeSpellName(spellName);
      setAoeShape(meta.area.shape);
      setAoeSizeFt(meta.area.sizeFt);
      setAoeSaveType(meta.save);
      setAoeDamageType(meta.damageType ?? "fire");
    } else if (meta && meta.save !== "Spell Attack" && meta.save !== "None") {
      setMode("aoe");
      setAoeSpellName(spellName);
      setAoeSaveType(meta.save);
      setAoeDamageType(meta.damageType ?? "mental");
    } else {
      setMode("spell_attack");
      setCustomActionName(spellName);
      if (meta?.damageType) setDamageType(meta.damageType);
    }
    onClearQuickSpell();
  }, [quickSpellRequest, onClearQuickSpell]);

  const handleAoeSpellNameChange = (name: string) => {
    setAoeSpellName(name);
    setSelectedVariantIdx(0);
    const meta = lookupSpellMetadata(name);
    if (meta) {
      if (meta.area) {
        setAoeShape(meta.area.shape);
        setAoeSizeFt(meta.area.sizeFt);
      }
      setAoeSaveType(meta.save);
      if (meta.damageType) setAoeDamageType(meta.damageType);
    }
  };

  const handleSelectVariant = (variant: SpellActionVariant, idx: number) => {
    setSelectedVariantIdx(idx);
    if (variant.area) {
      setAoeShape(variant.area.shape);
      setAoeSizeFt(variant.area.sizeFt);
    }
  };

  const handleSaveCurrentToSpellDb = () => {
    const cleanName = aoeSpellName.trim();
    const key = normalizeSpellKey(cleanName);
    if (!key) return;

    const existing = lookupSpellMetadata(cleanName);
    const entry: StoredSpellMetadata = {
      ...(existing ?? {}),
      spellKey: key,
      name: cleanName,
      area: { shape: aoeShape, sizeFt: aoeSizeFt },
      save: aoeSaveType,
      damageType: aoeDamageType,
      isCustom: true,
      updatedAt: Date.now(),
    };
    onSaveSpellMetadata(entry);
    setLastLoggedBanner(
      `Saved "${cleanName}" (${aoeSizeFt}-ft ${aoeShape}, ${aoeSaveType}, ${aoeDamageType}) to local Spell DB.`
    );
  };

  const handleCasterTokenChange = (tokenId: string) => {
    setLocalCasterTokenId(tokenId);
    if (activeCharacter) {
      onUpdateCharacter({
        ...activeCharacter,
        linkedTokenId: tokenId || undefined,
      });
    }
  };

  const handleSelectReactionPreset = (preset: ReactionPreset) => {
    setReactionPreset(preset);
    setSelectedTacticalId(null);
    if (preset === "Shield Block") {
      setCustomActionName(preset);
      if (activeCharacter?.shield) {
        setShieldBlockOpen(true);
      }
    } else if (preset === "Nimble Dodge") {
      setCustomActionName(preset);
      setShieldBlockOpen(false);
    } else if (preset === "Custom") {
      setCustomActionName("");
      setShieldBlockOpen(false);
    } else {
      setShieldBlockOpen(false);
    }
  };

  const handleApplyShieldBlock = () => {
    const shield = activeCharacter?.shield;
    if (!activeCharacter || !shield) return;
    const incoming = Number(incomingBlockDamage);
    if (Number.isNaN(incoming) || incoming <= 0) return;

    const { prevented, overflow } = computeShieldBlock(incoming, shield.hardness);
    const nextCharHp = Math.max(0, activeCharacter.currentHp - overflow);
    const nextShieldHp = Math.max(0, shield.currentHp - overflow);

    const hpTransition = applyHpChangeWithDying(
      {
        ...activeCharacter,
        shield: {
          ...shield,
          currentHp: nextShieldHp,
        },
      },
      nextCharHp
    );
    const updatedSheet: CharacterSheet = hpTransition.sheet;
    onUpdateCharacter(updatedSheet);

    onUpdateTurnEconomy((prev) => ({
      ...prev,
      reactionUsed: true,
    }));

    const actorConditions = getEffectiveConditions(updatedSheet);
    const brokenNote =
      nextShieldHp <= shield.brokenThreshold ? " · Shield BROKEN!" : "";

    const event: CombatEvent = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      kind: "tactical_action",
      actorCharacterKey: activeCharacter.characterKey,
      actorName: activeCharacter.name,
      actionName: `Shield Block (${shield.name})`,
      targetName: activeCharacter.name,
      damage: overflow,
      conditions: nextShieldHp <= shield.brokenThreshold ? ["Shield Broken"] : undefined,
      notes: `Blocked ${incoming} incoming dmg (Hardness ${shield.hardness} prevented ${prevented}; Char & Shield each took ${overflow} dmg)${brokenNote}`,
      isReaction: true,
      triggeredByEventId: latestEventId,
      actorConditions: actorConditions.length > 0 ? actorConditions : undefined,
      isHighlight: true,
    };

    onLogCombatEvent(event);
    setLastLoggedBanner(
      `↺ Shield Block: prevented ${prevented} dmg · ${activeCharacter.name} (${nextCharHp}/${activeCharacter.maxHp}) & ${shield.name} (${nextShieldHp}/${shield.maxHp}) each took ${overflow} dmg.${brokenNote}`
    );
    setIncomingBlockDamage("");
    setShieldBlockOpen(false);
    setIsReaction(false);
  };

  const handleLogStandaloneStride = () => {
    if (!pendingMovement) return;
    const actorConditions = getEffectiveConditions(activeCharacter);
    const event: CombatEvent = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      kind: "stride",
      actorCharacterKey: activeCharacter?.characterKey ?? "unknown",
      actorName: activeCharacter?.name ?? pendingMovement.tokenName,
      actionName: "Stride",
      targetName: pendingMovement.adjacentTargetName,
      movementContext: pendingMovement.summary,
      actorConditions: actorConditions.length > 0 ? actorConditions : undefined,
      isReaction: isReaction || undefined,
      triggeredByEventId: isReaction ? latestEventId : undefined,
      isHighlight: false,
    };

    onLogCombatEvent(event);
    onUpdateTurnEconomy((prev) =>
      isReaction
        ? { ...prev, reactionUsed: true }
        : { ...prev, actionsUsed: spendActionPips(prev.actionsUsed, 1) }
    );
    onConsumePendingMovement();
    setIsReaction(false);
    setLastLoggedBanner(`${event.actorName}: ${pendingMovement.summary}`);
  };

  // Re-evaluate lookup whenever spellDbVersion ticks after saving to IndexedDB
  void spellDbVersion;
  const spellDictMatch = lookupSpellMetadata(aoeSpellName);
  const spellAttackMeta = lookupSpellMetadata(customActionName);
  const needsCasterOrigin = aoeShape !== "burst";
  const knownSpellNames = getAllKnownSpellNames();
  const heightenedHint = spellDictMatch
    ? formatHeightenedDamage(spellDictMatch, aoeRank)
    : null;
  const activeVariant = spellDictMatch?.variants?.[selectedVariantIdx];

  const handleToggleWeaponStowed = (weaponId: string) => {
    if (!activeCharacter) return;
    onUpdateCharacter({
      ...activeCharacter,
      weapons: activeCharacter.weapons.map((w) =>
        w.id === weaponId ? { ...w, isStowed: !w.isStowed } : w
      ),
    });
  };

  const handleLogDegree = (degree: DegreeOfSuccess) => {
    const actorName = activeCharacter?.name ?? "Unknown Actor";
    const actorCharacterKey = activeCharacter?.characterKey ?? "unknown";
    const weapon = readyWeapons.find((w) => w.id === selectedWeaponId);

    const parsedDamage = damageInput.trim() ? Number(damageInput) : undefined;
    const validDamage =
      parsedDamage !== undefined && !Number.isNaN(parsedDamage) ? parsedDamage : undefined;

    let kind: CombatEvent["kind"] =
      mode === "weapon" ? "weapon_strike" : "spell_attack";
    let actionName =
      mode === "weapon"
        ? weapon?.display || customActionName.trim() || "Unarmed Strike"
        : customActionName.trim() || "Spell Attack";
    let conditions: string[] | undefined;
    let persistentDamage: CombatEvent["persistentDamage"];
    let attackTraits: string[] | undefined;
    let resolvedSaveType: CombatEvent["saveType"];
    let combinedNotes = notes.trim();
    let updatedSheet = activeCharacter;
    const effectiveIsReaction =
      isReaction || selectedFeatAction?.actions === "reaction";

    const pushConditions = (list?: string[]) => {
      if (!list || list.length === 0) return;
      conditions = conditions ? [...conditions, ...list] : [...list];
    };
    const pushPersistent = (list?: CombatEvent["persistentDamage"]) => {
      if (!list || list.length === 0) return;
      persistentDamage = persistentDamage ? [...persistentDamage, ...list] : [...list];
    };

    // Auto-detected PF2e Feat / Class Feature Attack overrides (e.g. Exacting Strike, Vicious Swing, Flurry of Blows)
    if (selectedFeatAction) {
      kind = "weapon_strike";
      actionName = weapon?.display
        ? `${selectedFeatAction.name} (${weapon.display})`
        : selectedFeatAction.name;
      pushConditions(selectedFeatAction.conditionsByDegree?.[degree]);
      if (
        selectedFeatAction.skipMapOnMiss &&
        (degree === "fail" || degree === "crit_fail")
      ) {
        const missNote = "Missed — MAP unchanged (Exacting)";
        combinedNotes = combinedNotes ? `${combinedNotes} · ${missNote}` : missNote;
      }
    } else if (selectedTactical) {
      kind = "tactical_action";
      actionName = selectedTactical.label;
      pushConditions(selectedTactical.targetConditionsByDegree[degree]);
      const autoNote = selectedTactical.selfNoteByDegree?.[degree];
      if (autoNote) {
        combinedNotes = combinedNotes ? `${combinedNotes} · ${autoNote}` : autoNote;
      }
      if (
        updatedSheet &&
        selectedTactical.selfConditionOnSuccess &&
        (degree === "success" || degree === "crit_success")
      ) {
        updatedSheet = ensureSheetCondition(
          updatedSheet,
          selectedTactical.selfConditionOnSuccess
        );
        onUpdateCharacter(updatedSheet);
      }
    } else if (isReaction) {
      if (reactionPreset === "Reactive Strike") {
        actionName = weapon?.display
          ? `Reactive Strike (${weapon.display})`
          : "Reactive Strike";
      } else if (reactionPreset === "Shield Block" || reactionPreset === "Nimble Dodge") {
        actionName = reactionPreset;
      } else if (customActionName.trim()) {
        actionName = customActionName.trim();
      }
    }

    // Auto-extract spell conditions, persistent damage, traits & save type (single-target spells)
    if (mode === "spell_attack" && !selectedTactical && spellAttackMeta) {
      resolvedSaveType = spellAttackMeta.save;
      attackTraits = spellAttackMeta.traits;
      pushConditions(spellAttackMeta.conditionsByDegree?.[degree]);
      pushPersistent(spellAttackMeta.persistentDamageByDegree?.[degree]);
    }

    // Auto-extract weapon traits & monster strike on-hit effects (e.g. "plus Grab", "plus Knockdown", persistent bleed)
    if (mode === "weapon" && weapon) {
      if (weapon.traits?.length) {
        attackTraits = [...weapon.traits];
      }
      if (
        monsterContext &&
        (degree === "success" || degree === "crit_success")
      ) {
        const matchedMonsterAtk = monsterContext.template.attacks.find(
          (a) =>
            `m-${a.id}` === weapon.id ||
            a.name.trim().toLowerCase() === weapon.name.trim().toLowerCase()
        );
        if (matchedMonsterAtk?.effectNote) {
          const parsedEffect = parseAttackEffectNote(matchedMonsterAtk.effectNote);
          pushConditions(parsedEffect.conditions);
          pushPersistent(parsedEffect.persistentDamage);
        }
      }
    }

    const selectedWeaponObj = readyWeapons.find((w) => w.id === selectedWeaponId);
    const isFlankingStrike =
      mode === "weapon" &&
      !selectedTactical &&
      !selectedWeaponObj?.isRanged &&
      flankStatus.flanked;

    if (isFlankingStrike) {
      const flankNote = flankStatus.allyName
        ? `Flanked with ${flankStatus.allyName} (Off-Guard -2 AC)`
        : "Flanked (Off-Guard -2 AC)";
      combinedNotes = combinedNotes ? `${combinedNotes} · ${flankNote}` : flankNote;
      pushConditions(["Flanked"]);
    }

    const actorConditions = getEffectiveConditions(updatedSheet);
    const movementContext = pendingMovement?.summary;
    const resolvedDamageType =
      mode === "weapon"
        ? weapon?.damageType || damageType
        : spellAttackMeta?.damageType || damageType;

    const event: CombatEvent = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      kind,
      actorCharacterKey,
      actorName,
      actionName,
      targetName: selectedTarget?.name ?? "Unselected Target",
      targetTokenId: selectedTarget?.id,
      degree,
      damage: validDamage,
      damageType: validDamage !== undefined ? resolvedDamageType : undefined,
      saveType: resolvedSaveType,
      conditions,
      persistentDamage,
      attackTraits,
      notes: combinedNotes || undefined,
      isReaction: effectiveIsReaction || undefined,
      triggeredByEventId: effectiveIsReaction ? latestEventId : undefined,
      movementContext,
      actorConditions: actorConditions.length > 0 ? actorConditions : undefined,
      isHighlight:
        degree === "crit_success" ||
        degree === "crit_fail" ||
        effectiveIsReaction ||
        (validDamage !== undefined && validDamage >= 20),
    };

    onLogCombatEvent(event);
    if (pendingMovement) {
      onConsumePendingMovement();
    }

    // Spend action/reaction pips & compute next MAP (honoring Reactions, Exacting Strike, Vicious Swing, etc.)
    const actionCost = selectedFeatAction
      ? selectedFeatAction.actions === "reaction"
        ? 0
        : parseSpellActionCost(selectedFeatAction.actions)
      : selectedTactical
      ? 1
      : mode === "weapon"
      ? 1
      : parseSpellActionCost(spellAttackMeta?.actions);

    const hasAttackTrait = selectedFeatAction
      ? selectedFeatAction.hasAttackTrait
      : kind === "weapon_strike" ||
        kind === "spell_attack" ||
        (selectedTactical !== null && ATTACK_TRAIT_TACTICAL_IDS.has(selectedTactical.id));

    const skipMapOnMiss = Boolean(selectedFeatAction?.skipMapOnMiss);
    const mapIncrement = selectedFeatAction ? selectedFeatAction.mapIncrement : 1;

    onUpdateTurnEconomy((prev) => ({
      actionsUsed: effectiveIsReaction
        ? prev.actionsUsed
        : spendActionPips(prev.actionsUsed, actionCost),
      reactionUsed: effectiveIsReaction ? true : prev.reactionUsed,
      attacksThisTurn: computeNextAttacksThisTurn({
        currentAttacks: prev.attacksThisTurn,
        degree,
        isReaction: effectiveIsReaction,
        hasAttackTrait,
        skipMapOnMiss,
        mapIncrement,
      }),
    }));

    const condBanner = conditions ? ` [${conditions.join(", ")}]` : "";
    const reactPrefix = effectiveIsReaction ? "⚡ " : "";
    const mapKeptNote =
      skipMapOnMiss && (degree === "fail" || degree === "crit_fail")
        ? " · MAP kept!"
        : "";
    setLastLoggedBanner(
      `${reactPrefix}${actorName}: ${actionName} → ${event.targetName} (${DEGREE_META[degree].label}${
        validDamage !== undefined ? `, ${validDamage} ${resolvedDamageType}` : ""
      }${condBanner}${mapKeptNote})`
    );
    if (
      onApplyOutcomeToBattle &&
      (validDamage !== undefined || (conditions && conditions.length > 0))
    ) {
      setPendingApplyOutcome({
        tokenId: selectedTarget?.id,
        targetName: selectedTarget?.name,
        damage: validDamage,
        conditions,
      });
    } else {
      setPendingApplyOutcome(null);
    }
    setDamageInput("");
    setNotes("");
    setIsReaction(false);
    setSelectedTacticalId(null);
    setSelectedFeatKey(null);
  };

  const handleArmAoeTool = async () => {
    const config = buildCurrentAoeConfig();
    if (!isObrAvailable && onRemoteArmAoe) {
      onRemoteArmAoe(config);
      setLastLoggedBanner(`Armed ${config.spellName} AoE on your OBR map!`);
      return;
    }
    await activateObrAoeTool(config);
  };

  const handleDisarmAoeTool = () => {
    setActiveAoeConfig(null);
  };

  // Standalone browser simulation for testing the full 5-10-5 + GM Save Queue flow outside OBR
  const handleSimulateStandaloneCast = async () => {
    const config = buildCurrentAoeConfig();
    const dpi = 150;
    const cursorWorld = selectedTarget?.position ?? { x: 450, y: 300 };
    const casterToken =
      sceneTokens.find((t) => t.id === config.casterTokenId) ?? sceneTokens[0];

    const result = computeAoeArea({
      shape: config.shape,
      sizeFt: config.sizeFt,
      cursorWorld,
      casterToken,
      dpi,
      includeCaster: config.includeCaster,
    });

    if (result.missingCasterToken) {
      setLastLoggedBanner(
        `Select a Caster Token before casting a ${config.shape} spell.`
      );
      return;
    }

    const caughtTargets = findOverlappingTokens(result.cells, sceneTokens, dpi);
    const spatialSummary = buildSpatialSummary({
      shape: config.shape,
      sizeFt: config.sizeFt,
      originGrid: result.originGrid,
      direction: result.direction,
      includeCaster: config.includeCaster,
      affectedSquaresCount: result.cells.length,
      caughtTargets,
    });

    const payload: SaveRequestPayload = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      casterPlayerId: playerId,
      casterCharacterKey: config.casterCharacterKey,
      casterName: config.casterName,
      spellName: config.spellName,
      spellRank: config.spellRank,
      saveType: config.saveType,
      saveDc: config.saveDc,
      damageType: config.damageType,
      rolledDamage: config.rolledDamage,
      spatialSummary,
      targets: caughtTargets.map((t) => ({ tokenId: t.id, tokenName: t.name })),
    };

    await Promise.all([
      broadcastCastFlash({
        id: crypto.randomUUID(),
        squares: result.cells,
        color: getAoeColor(config.damageType),
        durationMs: 1800,
        spellName: config.spellName,
      }),
      broadcastSaveRequested(payload),
    ]);
    onAoeCastSimulated?.(payload);
    onUpdateTurnEconomy((prev) => ({
      ...prev,
      actionsUsed: spendActionPips(prev.actionsUsed, config.actionCost ?? 2),
    }));
    setLastLoggedBanner(
      `Broadcast CAST_FLASH & SAVE_REQUESTED for ${config.spellName} (${caughtTargets.length} targets caught).`
    );
  };

  const handleEndTurn = () => {
    if (endTurnDisabled) return;
    onUpdateTurnEconomy(() => createFreshTurnEconomy());
    if (!activeCharacter) return;

    const ticked = tickConditionsOnEndTurn(activeCharacter, {
      skipFrightenedTick: serverTicksFrightened,
    });
    const nextSheet = clearStartOfTurnConditions(ticked.sheet);
    const changed =
      ticked.expired.length > 0 ||
      ticked.decremented.length > 0 ||
      nextSheet.activeConditions?.length !== ticked.sheet.activeConditions?.length;

    if (changed) {
      onUpdateCharacter(nextSheet);
    }

    void onConnectorEndTurn?.();

    if ((nextSheet.persistentDamage ?? []).length > 0) {
      setPersistentReminderDue(true);
    } else {
      setPersistentReminderDue(false);
    }

    const summaryParts: string[] = [];
    if (ticked.decremented.length > 0) {
      summaryParts.push(`ticked ${ticked.decremented.join(", ")}`);
    }
    if (ticked.expired.length > 0) {
      summaryParts.push(`cleared ${ticked.expired.join(", ")}`);
    }
    if (nextSheet.activeConditions?.length !== ticked.sheet.activeConditions?.length) {
      summaryParts.push("cleared Shield Raised");
    }
    if (summaryParts.length > 0) {
      setLastLoggedBanner(`End Turn: ${summaryParts.join(" · ")}.`);
    }
  };

  const handleResolvePersistent = (
    id: string,
    action: "recovered" | "keep" | "assisted"
  ) => {
    if (!activeCharacter) return;
    const list = activeCharacter.persistentDamage ?? [];
    if (action === "recovered") {
      const remaining = list.filter((p) => p.id !== id);
      onUpdateCharacter({ ...activeCharacter, persistentDamage: remaining });
      if (remaining.length === 0) setPersistentReminderDue(false);
      setLastLoggedBanner("Persistent damage recovered and cleared!");
    } else if (action === "assisted") {
      onUpdateCharacter({
        ...activeCharacter,
        persistentDamage: list.map((p) =>
          p.id === id ? { ...p, flatCheckDc: 10 } : p
        ),
      });
      setLastLoggedBanner("Persistent damage Assisted: flat check lowered to DC 10.");
    } else {
      setPersistentReminderDue(false);
      setLastLoggedBanner("Persistent damage remains active for next turn.");
    }
  };

  const selectedTargetConcealment = selectedTarget
    ? targetConcealment?.[selectedTarget.id]
    : undefined;

  const flankStatus = (() => {
    if (!selectedTarget || !effectiveCasterTokenId) {
      return { flanked: false as const, allyName: undefined as string | undefined };
    }
    const attackerToken = sceneTokens.find((t) => t.id === effectiveCasterTokenId);
    if (!attackerToken || attackerToken.id === selectedTarget.id) {
      return { flanked: false as const, allyName: undefined as string | undefined };
    }
    const allyTokens = sceneTokens.filter(
      (t) =>
        t.id !== attackerToken.id &&
        t.id !== selectedTarget.id &&
        allyTokenIds.includes(t.id)
    );
    if (allyTokens.length === 0) {
      return { flanked: false as const, allyName: undefined as string | undefined };
    }
    const check = isFlanked(
      tokenToFootprint(attackerToken),
      tokenToFootprint(selectedTarget),
      allyTokens.map(tokenToFootprint)
    );
    if (!check.flanked) {
      return { flanked: false as const, allyName: undefined as string | undefined };
    }
    const allyName =
      check.flankingAllyIndex !== undefined
        ? allyTokens[check.flankingAllyIndex]?.name
        : undefined;
    return { flanked: true as const, allyName };
  })();

  const activePersistent = activeCharacter?.persistentDamage ?? [];
  const activeDying = activeCharacter?.dying ?? 0;
  const activeWounded = activeCharacter?.wounded ?? 0;
  const activeHeroPoints = activeCharacter?.heroPoints ?? 1;

  return (
    <div className="panel-stack">
      {/* 3-Action Pip Bar (◆ ◆ ◆) + Reaction (↺) + End Turn */}
      <div className="turn-bar" aria-label="Turn action economy">
        <div className="turn-pips">
          {([0, 1, 2] as const).map((idx) => {
            const spent = turnEconomy.actionsUsed[idx];
            return (
              <button
                key={idx}
                type="button"
                className={`pip-action ${spent ? "pip-action-spent" : ""}`}
                aria-pressed={spent}
                aria-label={`Action ${idx + 1} (${spent ? "spent" : "available"})`}
                title={`Action ${idx + 1} — click to toggle`}
                onClick={() =>
                  onUpdateTurnEconomy((prev) => ({
                    ...prev,
                    actionsUsed: toggleActionPip(prev.actionsUsed, idx),
                  }))
                }
              >
                ◆
              </button>
            );
          })}
          <button
            type="button"
            className={`pip-reaction ${turnEconomy.reactionUsed ? "pip-reaction-spent" : ""}`}
            aria-pressed={turnEconomy.reactionUsed}
            aria-label={`Reaction (${turnEconomy.reactionUsed ? "spent" : "available"})`}
            title="Reaction (↺) — click to toggle"
            onClick={() =>
              onUpdateTurnEconomy((prev) => ({
                ...prev,
                reactionUsed: !prev.reactionUsed,
              }))
            }
          >
            ↺
          </button>
        </div>

        <div className="btn-row">
          {activeCharacter && !monsterContext && (
            <div className="hero-pips" title={`Hero Points: ${activeHeroPoints}/3`}>
              {[1, 2, 3].map((pip) => {
                const filled = pip <= activeHeroPoints;
                return (
                  <button
                    key={pip}
                    type="button"
                    className={`hero-pip ${filled ? "hero-pip-filled" : ""}`}
                    aria-label={`Hero Points ${pip}`}
                    onClick={() =>
                      onUpdateCharacter({
                        ...activeCharacter,
                        heroPoints: filled && pip === activeHeroPoints ? pip - 1 : pip,
                      })
                    }
                  >
                    ★
                  </button>
                );
              })}
            </div>
          )}
          {!isGm && activeCharacter && onOpenRestModal && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={onOpenRestModal}
              title="10-Minute Rest checklist"
            >
              <Coffee size={11} /> Rest
            </button>
          )}
          {canUndo && onUndo && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={onUndo}
              title={
                undoLabel
                  ? `Undo: ${undoLabel} (Ctrl+Z)`
                  : "Undo last combat action (Ctrl+Z)"
              }
            >
              <Undo2 size={11} /> Undo
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            disabled={endTurnDisabled}
            onClick={handleEndTurn}
            title={
              endTurnDisabled
                ? endTurnDisabledReason || "It is not your turn."
                : "Reset action pips/MAP, tick Frightened & durations, clear Shield Raised, and check Persistent Damage"
            }
          >
            <RotateCcw size={11} /> End Turn
          </button>
        </div>
      </div>

      {/* Dying Recovery Check Banner (PCs only: DC 10 + Dying) */}
      {activeCharacter && !monsterContext && activeDying > 0 && (
        <div className="reminder-banner reminder-banner-danger" role="alert">
          <div className="card-header">
            <span className="row-title">
              <Skull size={13} /> Recovery Check: Roll flat check{" "}
              <strong>DC {10 + activeDying}</strong>
            </span>
            <span className="pill pill-danger">
              Dying {activeDying}/4 · Wounded {activeWounded}
            </span>
          </div>
          <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() =>
                onUpdateCharacter(resolveDyingRecovery(activeCharacter, "crit_success"))
              }
            >
              Crit Pass (-2)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() =>
                onUpdateCharacter(resolveDyingRecovery(activeCharacter, "success"))
              }
            >
              Pass (-1)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() =>
                onUpdateCharacter(resolveDyingRecovery(activeCharacter, "fail"))
              }
            >
              Fail (+1)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() =>
                onUpdateCharacter(resolveDyingRecovery(activeCharacter, "crit_fail"))
              }
            >
              Crit Fail (+2)
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={activeHeroPoints <= 0}
              title={
                activeHeroPoints > 0
                  ? "Spend all Hero Points to stabilize at Dying 0 without increasing Wounded"
                  : "No Hero Points remaining"
              }
              onClick={() =>
                onUpdateCharacter(
                  resolveDyingRecovery(activeCharacter, "stabilize_hero_point")
                )
              }
            >
              ★ Stabilize (Hero Pt)
            </button>
          </div>
        </div>
      )}

      {/* 0 HP Dying Prompt (PCs only: if HP is 0 and Dying not yet set) */}
      {activeCharacter && !monsterContext && activeCharacter.currentHp === 0 && activeDying === 0 && (
        <div className="reminder-banner reminder-banner-warn">
          <div className="card-header">
            <span className="row-title">
              <AlertTriangle size={13} /> At 0 HP — set Dying {Math.min(4, 1 + activeWounded + (dyingCritToggle ? 1 : 0))}?
            </span>
            <label className="checkbox-inline" style={{ fontSize: 11 }}>
              <input
                type="checkbox"
                checked={dyingCritToggle}
                onChange={(e) => setDyingCritToggle(e.target.checked)}
              />
              +1 Crit
            </label>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() => {
              const res = applyHpChangeWithDying(activeCharacter, 0, {
                wasCrit: dyingCritToggle,
              });
              onUpdateCharacter(res.sheet);
              setDyingCritToggle(false);
            }}
          >
            Apply Dying {Math.min(4, 1 + activeWounded + (dyingCritToggle ? 1 : 0))} + Unconscious/Prone
          </button>
        </div>
      )}

      {/* End-of-Turn Persistent Damage Reminder Banner */}
      {activeCharacter && persistentReminderDue && activePersistent.length > 0 && (
        <div className="reminder-banner reminder-banner-persistent" role="alert">
          {activePersistent.map((pd) => (
            <div key={pd.id} className="stack-xs">
              <div className="row-title">
                <Flame size={13} /> Persistent Damage: Roll{" "}
                <strong>
                  {pd.formula} {pd.damageType}
                </strong>{" "}
                (apply HP), then roll your <strong>DC {pd.flatCheckDc}</strong> flat check!
              </div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => handleResolvePersistent(pd.id, "recovered")}
                >
                  Recovered (Clear)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => handleResolvePersistent(pd.id, "keep")}
                >
                  Still Burning (Keep)
                </button>
                {pd.flatCheckDc > 10 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => handleResolvePersistent(pd.id, "assisted")}
                  >
                    Assisted (DC 10)
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Mode Selector */}
      <div className="segmented">
        <button
          type="button"
          className={`seg-btn ${mode === "weapon" ? "seg-active" : ""}`}
          onClick={() => setMode("weapon")}
        >
          <Swords size={13} /> Strike
        </button>
        <button
          type="button"
          className={`seg-btn ${mode === "spell_attack" ? "seg-active" : ""}`}
          onClick={() => setMode("spell_attack")}
        >
          <Wand2 size={13} /> Spell
        </button>
        <button
          type="button"
          className={`seg-btn ${mode === "aoe" ? "seg-active" : ""}`}
          onClick={() => setMode("aoe")}
        >
          <Flame size={13} /> AoE
        </button>
      </div>

      {/* Dismissible Auto-Captured Movement Pill */}
      {pendingMovement && (
        <div className="movement-pill">
          <div className="movement-pill-text">
            <Footprints size={13} />
            <span>
              <strong>Moved:</strong> {pendingMovement.shortLabel}
            </span>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={handleLogStandaloneStride}
              title="Log this movement as a standalone Stride beat"
            >
              Stride
            </button>
            <button
              type="button"
              className="btn-icon btn-icon-xs"
              aria-label="Dismiss last movement"
              onClick={onDismissPendingMovement}
            >
              <X size={11} />
            </button>
          </div>
        </div>
      )}

      {lastLoggedBanner && (
        <div className="alert alert-success" style={{ justifyContent: "space-between" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <CheckCircle2 size={14} /> <span>{lastLoggedBanner}</span>
          </span>
          {pendingApplyOutcome &&
            onApplyOutcomeToBattle &&
            Boolean(pendingApplyOutcome.tokenId || pendingApplyOutcome.targetName) && (
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => {
                  onApplyOutcomeToBattle(pendingApplyOutcome);
                  setPendingApplyOutcome(null);
                  setLastLoggedBanner(
                    `Applied outcome to ${pendingApplyOutcome.targetName ?? "target"} in Battle Tracker.`
                  );
                }}
              >
                Apply to Target
              </button>
            )}
        </div>
      )}

      {mode !== "aoe" ? (
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Target size={15} />{" "}
              {selectedTactical
                ? selectedTactical.label
                : selectedFeatAction
                ? selectedFeatAction.name
                : isReaction
                ? `Reaction · ${reactionPreset}`
                : mode === "weapon"
                ? "Strike"
                : "Spell / Focus"}
            </h2>
            <div className="btn-row">
              {(selectedTactical || selectedFeatAction) && (
                <button
                  type="button"
                  className="link-toggle-btn"
                  onClick={() => {
                    setSelectedTacticalId(null);
                    setSelectedFeatKey(null);
                  }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className={`reaction-toggle ${isReaction ? "reaction-toggle-active" : ""}`}
                aria-pressed={isReaction}
                onClick={() => setIsReaction((v) => !v)}
                title="Mark as off-turn Reaction (links to latest logged event)"
              >
                <Zap size={12} /> Reaction
              </button>
            </div>
          </div>

          {/* Reaction Quick Presets */}
          {isReaction && (
            <div className="reaction-bar">
              {REACTION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`variant-pill ${
                    reactionPreset === preset ? "variant-pill-active" : ""
                  }`}
                  onClick={() => handleSelectReactionPreset(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}

          {/* Selected Feat / Tactical Summary Hint */}
          {selectedFeatAction && (
            <div className="spell-spec-box">
              <div className="card-header">
                <span className="row-title">
                  {selectedFeatAction.name}
                  {selectedFeatAction.skipMapOnMiss
                    ? " · Miss keeps MAP"
                    : selectedFeatAction.ignoresMap
                    ? " · No MAP"
                    : selectedFeatAction.mapIncrement > 1
                    ? ` · +${selectedFeatAction.mapIncrement} MAP`
                    : ""}
                </span>
                {selectedFeatAction.aonUrl && (
                  <a
                    className="aon-link"
                    href={selectedFeatAction.aonUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    AoN <ExternalLink size={10} />
                  </a>
                )}
              </div>
              {selectedFeatAction.description && (
                <div className="row-sub">{selectedFeatAction.description}</div>
              )}
            </div>
          )}

          {selectedTactical && (
            <div className="row-sub">
              <strong>{selectedTactical.label}:</strong> {selectedTactical.skillHint} —
              tap a result below to auto-apply conditions.
            </div>
          )}

          {/* Target Selection (auto-filled by OBR Context Menu) */}
          <div className="stack-xs">
            <div className="card-header">
              <label className="field-label" htmlFor="target-select">
                Target
              </label>
              {selectedTarget && onSetTargetConcealment && (
                <button
                  type="button"
                  className={`link-toggle-btn ${
                    showTargetVis || selectedTargetConcealment ? "link-toggle-btn-active" : ""
                  }`}
                  onClick={() => setShowTargetVis((v) => !v)}
                  title="Mark target as Concealed (DC 5) or Hidden (DC 11)"
                >
                  <EyeOff size={11} />{" "}
                  {selectedTargetConcealment === "hidden"
                    ? "Hidden (DC 11)"
                    : selectedTargetConcealment === "concealed"
                    ? "Concealed (DC 5)"
                    : "Visibility"}
                </button>
              )}
            </div>
            <select
              id="target-select"
              className="select"
              value={selectedTarget?.id ?? ""}
              onChange={(e) => {
                const found = sceneTokens.find((t) => t.id === e.target.value) ?? null;
                onSelectTarget(found);
              }}
            >
              <option value="">— Pick target (or right-click token on map) —</option>
              {sceneTokens.map((token) => (
                <option key={token.id} value={token.id}>
                  {token.name}
                  {targetConcealment?.[token.id]
                    ? ` [${targetConcealment[token.id] === "hidden" ? "Hidden DC 11" : "Concealed DC 5"}]`
                    : ""}
                </option>
              ))}
            </select>

            {selectedTarget && onSetTargetConcealment && (showTargetVis || selectedTargetConcealment) && (
              <div className="conceal-row">
                <div className="btn-row">
                  <button
                    type="button"
                    className={`cond-chip ${!selectedTargetConcealment ? "cond-chip-active" : ""}`}
                    onClick={() => {
                      onSetTargetConcealment(selectedTarget.id, null);
                      setShowTargetVis(false);
                    }}
                  >
                    Observed
                  </button>
                  <button
                    type="button"
                    className={`cond-chip ${
                      selectedTargetConcealment === "concealed" ? "cond-chip-active" : ""
                    }`}
                    onClick={() =>
                      onSetTargetConcealment(
                        selectedTarget.id,
                        selectedTargetConcealment === "concealed" ? null : "concealed"
                      )
                    }
                  >
                    Concealed (DC 5)
                  </button>
                  <button
                    type="button"
                    className={`cond-chip ${
                      selectedTargetConcealment === "hidden" ? "cond-chip-danger" : ""
                    }`}
                    onClick={() =>
                      onSetTargetConcealment(
                        selectedTarget.id,
                        selectedTargetConcealment === "hidden" ? null : "hidden"
                      )
                    }
                  >
                    Hidden (DC 11)
                  </button>
                </div>
              </div>
            )}

            {!selectedTactical &&
              (mode === "weapon" ? (
                <>
                  <div className="card-header">
                    <label className="field-label" htmlFor="weapon-select">
                      {isReaction && reactionPreset === "Custom"
                        ? "Custom Reaction Name"
                        : "Weapon (Ready)"}
                    </label>
                    {activeCharacter && activeCharacter.weapons.length > 0 && (
                      <button
                        type="button"
                        className="aon-link"
                        style={{
                          background: "none",
                          border: "none",
                          cursor: "pointer",
                          padding: 0,
                        }}
                        onClick={() => setGearDrawerOpen((v) => !v)}
                      >
                        {gearDrawerOpen
                          ? "Hide Draw/Stow"
                          : stowedWeaponsCount > 0
                          ? `Draw / Stow (${stowedWeaponsCount} stowed)`
                          : "Draw / Stow"}
                      </button>
                    )}
                  </div>

                  {gearDrawerOpen &&
                    activeCharacter &&
                    activeCharacter.weapons.length > 0 && (
                      <div className="gear-toggle-strip">
                        {activeCharacter.weapons.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            className={`cond-chip ${
                              w.isStowed ? "" : "cond-chip-active"
                            }`}
                            aria-pressed={!w.isStowed}
                            onClick={() => handleToggleWeaponStowed(w.id)}
                            title={
                              w.isStowed
                                ? "Click to Draw (show in dropdown)"
                                : "Click to Stow (hide from dropdown)"
                            }
                          >
                            {w.display} {w.isStowed ? "(Stowed)" : "✓"}
                          </button>
                        ))}
                      </div>
                    )}

                  {isReaction &&
                  (reactionPreset === "Custom" ||
                    reactionPreset === "Shield Block" ||
                    reactionPreset === "Nimble Dodge") ? (
                    <input
                      id="weapon-select"
                      className="input"
                      type="text"
                      placeholder="e.g. Shield Block, Stand Still, Nimble Dodge"
                      value={customActionName}
                      onChange={(e) => setCustomActionName(e.target.value)}
                    />
                  ) : activeCharacter && activeCharacter.weapons.length > 0 ? (
                    readyWeapons.length > 0 ? (
                      <>
                        <select
                          id="weapon-select"
                          className="select"
                          value={selectedWeaponId}
                          onChange={(e) => setSelectedWeaponId(e.target.value)}
                        >
                          {readyWeapons.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.display} (+{w.attackBonus} · {w.damageDie}
                              {w.damageBonus >= 0 ? `+${w.damageBonus}` : w.damageBonus}{" "}
                              {w.damageType})
                            </option>
                          ))}
                        </select>
                        {(() => {
                          const selectedWeapon = readyWeapons.find(
                            (w) => w.id === selectedWeaponId
                          );
                          if (!selectedWeapon) return null;
                          const agile = Boolean(selectedWeapon.isAgile);
                          const mapOptions = {
                            hasFlurryEdge: Boolean(
                              activeCharacter?.combatFeats?.hasFlurryEdge
                            ),
                            level: activeCharacter?.level,
                          };
                          const tiers = computeMapTiers(
                            selectedWeapon.attackBonus,
                            agile,
                            mapOptions
                          );
                          const noMapNow =
                            isReaction || Boolean(selectedFeatAction?.ignoresMap);
                          const activeTier = noMapNow
                            ? 0
                            : getActiveMapTierIndex(turnEconomy.attacksThisTurn);
                          const labels = ["1st", "2nd", "3rd"];

                          return (
                            <div className="map-bar" aria-label="Multiple Attack Penalty">
                              <div className="map-tiers">
                                {tiers.map((bonus, idx) => (
                                  <button
                                    key={labels[idx]}
                                    type="button"
                                    className={`map-tier ${
                                      idx === activeTier ? "map-tier-active" : ""
                                    }`}
                                    title={`Click to set current MAP to ${labels[idx]} attack`}
                                    onClick={() =>
                                      onUpdateTurnEconomy((prev) => ({
                                        ...prev,
                                        attacksThisTurn: idx,
                                      }))
                                    }
                                  >
                                    {labels[idx]} {formatSignedBonus(bonus)}
                                  </button>
                                ))}
                              </div>
                              <span className="pill">
                                {noMapNow
                                  ? "No MAP (↺)"
                                  : selectedFeatAction?.skipMapOnMiss
                                  ? "Exacting"
                                  : getMapStepLabel(agile, mapOptions)}
                              </span>
                            </div>
                          );
                        })()}
                      </>
                    ) : (
                      <div className="empty-state-inline">
                        All weapons are stowed. Click <strong>Draw / Stow</strong> above
                        to ready a weapon, or log an Unarmed Strike.
                      </div>
                    )
                  ) : (
                    <input
                      id="weapon-select"
                      className="input"
                      type="text"
                      placeholder="e.g. +1 Striking Longsword"
                      value={customActionName}
                      onChange={(e) => setCustomActionName(e.target.value)}
                    />
                  )}
                </>
              ) : (
                <>
                  <label className="field-label" htmlFor="spell-attack-name">
                    Spell / Focus Spell Name
                  </label>
                  <input
                    id="spell-attack-name"
                    className="input"
                    type="text"
                    list="character-spells-datalist"
                    placeholder="e.g. Ki Strike, Qi Rush, Ray of Frost"
                    value={customActionName}
                    onChange={(e) => setCustomActionName(e.target.value)}
                  />
                  <datalist id="character-spells-datalist">
                    {allCharacterSpells.map((s, idx) => (
                      <option key={`${s.spell}-${idx}`} value={s.spell} />
                    ))}
                  </datalist>

                  {spellAttackMeta && (
                    <div className="spell-spec-box">
                      <div className="card-header">
                        <span className="row-title">
                          <BookOpen size={12} /> {spellAttackMeta.name ?? customActionName}
                          {spellAttackMeta.actions ? ` (${spellAttackMeta.actions}A)` : ""}
                        </span>
                        <a
                          className="aon-link"
                          href={getAonSpellSearchUrl(customActionName)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          AoN <ExternalLink size={10} />
                        </a>
                      </div>
                      {spellAttackMeta.description && (
                        <div className="row-sub">{spellAttackMeta.description}</div>
                      )}
                    </div>
                  )}
                </>
              ))}

            <div className={mode === "spell_attack" && !selectedTactical ? "two-col" : "stack-xs"}>
              <div className="stack-xs">
                <div className="card-header">
                  <label className="field-label" htmlFor="dmg-input">
                    Damage / Healing (optional)
                  </label>
                  <div className="btn-row">
                    <button
                      type="button"
                      className={`link-toggle-btn ${showDmgMath ? "link-toggle-btn-active" : ""}`}
                      onClick={() => setShowDmgMath((v) => !v)}
                      title="Quick half / double / resistance math"
                    >
                      ½ · 2×
                    </button>
                    <button
                      type="button"
                      className={`link-toggle-btn ${
                        showNotes || notes.trim() ? "link-toggle-btn-active" : ""
                      }`}
                      onClick={() => setShowNotes((v) => !v)}
                      title="Add optional tactical note"
                    >
                      + Note
                    </button>
                  </div>
                </div>
                <input
                  id="dmg-input"
                  className="input"
                  type="number"
                  min={0}
                  placeholder="Rolled damage"
                  value={damageInput}
                  onChange={(e) => setDamageInput(e.target.value)}
                />
                {showDmgMath && (
                  <HpMathBar value={damageInput} onChange={setDamageInput} compact />
                )}
              </div>
              {mode === "spell_attack" && !selectedTactical && (
                <div>
                  <label className="field-label" htmlFor="dmg-type-select">
                    Damage Type
                  </label>
                  <select
                    id="dmg-type-select"
                    className="select"
                    value={damageType}
                    onChange={(e) => setDamageType(e.target.value)}
                  >
                    {COMMON_DAMAGE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {(showNotes || notes.trim().length > 0) && (
              <input
                id="action-notes"
                className="input input-xs"
                type="text"
                placeholder="Note (e.g. Flanking, Stunning Blows)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
          </div>

          {/* Automatic PF2e Flanking Hint Badge */}
          {mode === "weapon" && !selectedTactical && flankStatus.flanked && (
            <div className="flank-banner" role="status">
              <ShieldOff size={14} />
              <span>
                <strong>Off-Guard (Flanked −2 AC)</strong>
                {flankStatus.allyName
                  ? ` — flanking ${selectedTarget?.name} with ${flankStatus.allyName}`
                  : ` — flanking ${selectedTarget?.name}`}
              </span>
            </div>
          )}

          {/* High-Visibility Flat Check Banner for Concealed / Hidden Targets */}
          {selectedTarget && selectedTargetConcealment && (
            <div className="flat-check-banner" role="alert">
              <AlertTriangle size={14} />
              <span>
                {selectedTargetConcealment === "concealed" ? (
                  <>
                    <strong>Concealed ({selectedTarget.name}):</strong> Flat Check
                    Required: Roll <strong>DC 5</strong> before rolling to hit.
                  </>
                ) : (
                  <>
                    <strong>Hidden ({selectedTarget.name}):</strong> Flat Check
                    Required: Roll <strong>DC 11</strong> before rolling to hit.
                  </>
                )}
              </span>
            </div>
          )}

          {/* 4-Degree Physical Dice Outcome Buttons (Prominent Above the Fold) */}
          <div className="degree-grid">
            {DEGREES.map((deg) => (
              <button
                key={deg}
                type="button"
                className={`degree-btn degree-${deg}`}
                onClick={() => handleLogDegree(deg)}
              >
                {DEGREE_META[deg].label}
              </button>
            ))}
          </div>

          {/* Secondary Tactical & Feat Actions (Collapsible Disclosure) */}
          <details
            className="disclosure disclosure-subtle"
            open={Boolean(selectedTactical || selectedFeatAction) || undefined}
          >
            <summary>
              <span className="disclosure-summary-main">
                Tactical Actions
                {mode === "weapon" && characterFeatActions.length > 0
                  ? " & Character Feats"
                  : ""}
              </span>
              <span className="row-sub">
                {selectedTactical
                  ? selectedTactical.label
                  : selectedFeatAction
                  ? selectedFeatAction.name
                  : "Trip, Grapple, Demoralize…"}
              </span>
            </summary>
            <div className="disclosure-body">
              {mode === "weapon" && characterFeatActions.length > 0 && (
                <div className="stack-xs">
                  <span className="field-label">Character Feat Attacks</span>
                  <div className="tactical-bar">
                    {characterFeatActions.map((feat) => {
                      const isSelected = selectedFeatKey === feat.actionKey;
                      const costBadge =
                        feat.actions === "reaction" ? "↺" : `${feat.actions}◆`;
                      return (
                        <button
                          key={feat.actionKey}
                          type="button"
                          className={`tactical-chip ${isSelected ? "tactical-chip-active" : ""}`}
                          aria-pressed={isSelected}
                          title={feat.description}
                          onClick={() => {
                            setSelectedTacticalId(null);
                            setSelectedFeatKey((prev) =>
                              prev === feat.actionKey ? null : feat.actionKey
                            );
                            if (feat.actions === "reaction") {
                              setIsReaction(true);
                            }
                          }}
                        >
                          {feat.name} ({costBadge})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="stack-xs">
                <span className="field-label">PF2e Skill &amp; Tactical Actions</span>
                <div className="tactical-bar">
                  {TACTICAL_ACTIONS.map((act) => {
                    const isSelected = selectedTacticalId === act.id;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        className={`tactical-chip ${isSelected ? "tactical-chip-active" : ""}`}
                        aria-pressed={isSelected}
                        title={act.skillHint}
                        onClick={() => {
                          setSelectedFeatKey(null);
                          setSelectedTacticalId((prev) =>
                            prev === act.id ? null : act.id
                          );
                        }}
                      >
                        {act.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </details>
        </section>
      ) : (
        /* AoE Template Configurator & Live-Synced Tool Trigger */
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Crosshair size={15} /> PF2e 5-10-5 AoE Targeter
            </h2>
            <span className={`badge ${spellDictMatch ? "badge-ok" : "badge-warn"}`}>
              {spellDictMatch?.isCustom
                ? "Custom Spell DB"
                : spellDictMatch
                ? "Spell DB"
                : "Fallback Picker"}
            </span>
          </div>

          <div className="stack-xs">
            <label className="field-label" htmlFor="aoe-spell-name">
              Spell Name
            </label>
            <input
              id="aoe-spell-name"
              className="input"
              type="text"
              list="aoe-spells-datalist"
              placeholder="Qi Blast, Fireball, Breathe Fire, Cone of Cold..."
              value={aoeSpellName}
              onChange={(e) => handleAoeSpellNameChange(e.target.value)}
            />
            <datalist id="aoe-spells-datalist">
              {allCharacterSpells.map((s, idx) => (
                <option key={`char-aoe-${s.spell}-${idx}`} value={s.spell} />
              ))}
              {knownSpellNames.map((name) => (
                <option key={`db-${name}`} value={name} />
              ))}
            </datalist>

            {/* Spell Metadata Specs Box (from Built-in + IndexedDB Spell DB) */}
            {spellDictMatch && (
              <div className="spell-spec-box">
                <div className="card-header">
                  <span className="row-title">
                    <BookOpen size={12} />{" "}
                    {spellDictMatch.actions ? `${spellDictMatch.actions}A · ` : ""}
                    {spellDictMatch.isBasicSave ? "Basic " : ""}
                    {spellDictMatch.save}
                    {activeVariant?.damageNote
                      ? ` · ${activeVariant.damageNote}`
                      : heightenedHint
                      ? ` · R${aoeRank}: ${heightenedHint}`
                      : ""}
                  </span>
                  <a
                    className="aon-link"
                    href={spellDictMatch.aonUrl ?? getAonSpellSearchUrl(aoeSpellName)}
                    target="_blank"
                    rel="noreferrer"
                    title="Open official Archives of Nethys rules"
                  >
                    AoN <ExternalLink size={10} />
                  </a>
                </div>
                {spellDictMatch.description && (
                  <div className="row-sub">{spellDictMatch.description}</div>
                )}

                {/* Variable-action variants (e.g. Qi Blast 1A/2A/3A cones, Heal 1A/2A/3A) */}
                {spellDictMatch.variants && spellDictMatch.variants.length > 0 && (
                  <div className="variant-row">
                    {spellDictMatch.variants.map((variant, idx) => (
                      <button
                        key={variant.label}
                        type="button"
                        className={`variant-pill ${
                          selectedVariantIdx === idx ? "variant-pill-active" : ""
                        }`}
                        onClick={() => handleSelectVariant(variant, idx)}
                      >
                        {variant.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Inline Fallback / Override Picker */}
            <div className="two-col">
              <div>
                <label className="field-label" htmlFor="aoe-shape">
                  Shape
                </label>
                <select
                  id="aoe-shape"
                  className="select"
                  value={aoeShape}
                  onChange={(e) => setAoeShape(e.target.value as AoeShape)}
                >
                  <option value="burst">Burst (Intersection)</option>
                  <option value="cone">Cone (From Caster Token)</option>
                  <option value="emanation">Emanation (From Caster Token)</option>
                  <option value="line">Line (From Caster Token)</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="aoe-size">
                  Size (ft)
                </label>
                <select
                  id="aoe-size"
                  className="select"
                  value={aoeSizeFt}
                  onChange={(e) => setAoeSizeFt(Number(e.target.value))}
                >
                  {SIZE_OPTIONS.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft} ft
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {needsCasterOrigin && (
              <div>
                <label className="field-label" htmlFor="aoe-caster-token">
                  <Link2 size={12} /> Caster Origin Token (required for {aoeShape})
                </label>
                <select
                  id="aoe-caster-token"
                  className={`select ${!effectiveCasterTokenId ? "select-attention" : ""}`}
                  value={effectiveCasterTokenId ?? ""}
                  onChange={(e) => handleCasterTokenChange(e.target.value)}
                >
                  <option value="">
                    — Pick caster token (or select token on map) —
                  </option>
                  {sceneTokens.map((token) => (
                    <option key={token.id} value={token.id}>
                      {token.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {aoeShape === "emanation" && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeCaster}
                  onChange={(e) => setIncludeCaster(e.target.checked)}
                />
                <span>Include Caster in Emanation</span>
              </label>
            )}

            <div className="three-col">
              <div>
                <label className="field-label" htmlFor="aoe-save">
                  Save
                </label>
                <select
                  id="aoe-save"
                  className="select"
                  value={aoeSaveType}
                  onChange={(e) => setAoeSaveType(e.target.value as SaveType)}
                >
                  <option value="Reflex">Reflex</option>
                  <option value="Fortitude">Fortitude</option>
                  <option value="Will">Will</option>
                  <option value="None">None</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="aoe-dc">
                  Save DC
                </label>
                <input
                  id="aoe-dc"
                  className="input"
                  type="number"
                  value={aoeSaveDc}
                  onChange={(e) => setAoeSaveDc(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="aoe-dmg">
                  Rolled Dmg
                </label>
                <input
                  id="aoe-dmg"
                  className="input"
                  type="number"
                  min={0}
                  placeholder="IRL roll"
                  value={aoeRolledDamage}
                  onChange={(e) => setAoeRolledDamage(e.target.value)}
                />
              </div>
            </div>

            <div className="two-col" style={{ alignItems: "end" }}>
              <div>
                <label className="field-label" htmlFor="aoe-dmg-type">
                  Damage / Effect Type
                </label>
                <select
                  id="aoe-dmg-type"
                  className="select"
                  value={aoeDamageType}
                  onChange={(e) => setAoeDamageType(e.target.value)}
                >
                  {COMMON_DAMAGE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!aoeSpellName.trim()}
                onClick={handleSaveCurrentToSpellDb}
                title="Save these spell specs to local IndexedDB so they auto-load next time"
              >
                <BookmarkPlus size={13} /> Save to Spell DB
              </button>
            </div>
          </div>

          <div className="btn-row-spread">
            {isObrAvailable ? (
              <>
                {isAoeToolActive ? (
                  <span className="badge badge-ok">
                    AoE Tool Active · Auto-Syncs on Change
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleArmAoeTool()}
                  >
                    <Crosshair size={14} /> Activate Map AoE Tool
                  </button>
                )}
                {isAoeToolActive && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={handleDisarmAoeTool}
                  >
                    Clear Preview
                  </button>
                )}
              </>
            ) : onRemoteArmAoe ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleArmAoeTool()}
              >
                <Crosshair size={14} /> Aim AoE on OBR Map ↗
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleSimulateStandaloneCast()}
              >
                <Flame size={14} /> Cast AoE on Demo Grid (Broadcast Save)
              </button>
            )}
          </div>

          {isAoeToolActive && aoePreview.missingCasterToken && (
            <div className="alert alert-error">
              Select a <strong>Caster Origin Token</strong> above (or select a token on the
              map) — PF2e {aoeShape}s must originate from the caster&apos;s square.
            </div>
          )}

          {isAoeToolActive && !aoePreview.missingCasterToken && (
            <div className="preview-box">
              <div className="row-title">
                Live Preview: {aoePreview.squaresCount} squares ·{" "}
                {aoePreview.caughtTargets.length} caught
              </div>
              <div className="row-sub">
                {aoePreview.caughtTargets.length > 0
                  ? aoePreview.caughtTargets.map((t) => t.name).join(", ")
                  : "Move cursor over the OBR map and click to send SAVE_REQUESTED to GM."}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Compact Active Conditions Bar (shows active conditions + 1-click "+ Conditions") */}
      {activeCharacter && (
        <ConditionChips
          character={activeCharacter}
          onUpdateCharacter={onUpdateCharacter}
          compact
        />
      )}

      {/* Compact Shield Status Strip + Inline Shield Block Math */}
      {activeCharacter?.shield && (
        <div
          className={`shield-strip ${
            isShieldBroken(activeCharacter.shield) ? "shield-strip-broken" : ""
          }`}
        >
          <div className="shield-strip-row">
            <div className="shield-strip-meta">
              <Shield size={12} />
              <strong>
                {activeCharacter.shield.name}: {activeCharacter.shield.currentHp}/
                {activeCharacter.shield.maxHp}
              </strong>
              <span className="row-sub">
                · H {activeCharacter.shield.hardness} · BT{" "}
                {activeCharacter.shield.brokenThreshold}
              </span>
              {isShieldBroken(activeCharacter.shield) && (
                <span className="pill pill-danger">BROKEN</span>
              )}
            </div>
            <button
              type="button"
              className={`btn btn-xs ${
                shieldBlockOpen ? "btn-primary" : "btn-secondary"
              }`}
              onClick={() => setShieldBlockOpen((v) => !v)}
              title="Open Shield Block reaction damage calculator"
            >
              ↺ Shield Block
            </button>
          </div>

          {shieldBlockOpen && (() => {
            const shield = activeCharacter.shield!;
            const parsedIncoming = Number(incomingBlockDamage);
            const hasValidDmg =
              incomingBlockDamage.trim() !== "" &&
              !Number.isNaN(parsedIncoming) &&
              parsedIncoming > 0;
            const preview = hasValidDmg
              ? computeShieldBlock(parsedIncoming, shield.hardness)
              : null;

            return (
              <div className="shield-block-box">
                <div className="shield-block-row">
                  <input
                    className="input input-xs"
                    type="number"
                    min={1}
                    placeholder="Incoming damage"
                    value={incomingBlockDamage}
                    onChange={(e) => setIncomingBlockDamage(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && hasValidDmg) {
                        handleApplyShieldBlock();
                      }
                    }}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    disabled={!hasValidDmg}
                    onClick={handleApplyShieldBlock}
                  >
                    Apply Block
                  </button>
                </div>
                {preview && (
                  <div className="row-sub">
                    Prevented {preview.prevented} ·{" "}
                    <strong>
                      Char takes {preview.overflow} dmg · Shield takes {preview.overflow}{" "}
                      dmg
                    </strong>
                    {shield.currentHp - preview.overflow <= shield.brokenThreshold &&
                      " (Breaks shield!)"}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Monster Defenses & Clickable Special Abilities (Collapsible when GM pilots an NPC) */}
      {monsterContext && (
        <details className="disclosure monster-context-card" open>
          <summary>
            <span className="disclosure-summary-main">
              {monsterContext.combatant.name} · Lv {monsterContext.template.level}
            </span>
            <span className="pill">
              AC {monsterContext.combatant.ac} · F+{monsterContext.template.fortitude} R+
              {monsterContext.template.reflex} W+{monsterContext.template.will}
            </span>
          </summary>
          <div className="disclosure-body">
            <div className="row-sub">
              Speed {monsterContext.template.speed}
              {monsterContext.template.immunities?.length
                ? ` · Imm: ${monsterContext.template.immunities.join(", ")}`
                : ""}
              {monsterContext.template.resistances?.length
                ? ` · Res: ${monsterContext.template.resistances.join(", ")}`
                : ""}
              {monsterContext.template.weaknesses?.length
                ? ` · Weak: ${monsterContext.template.weaknesses.join(", ")}`
                : ""}
            </div>
            {monsterContext.template.spells &&
              monsterContext.template.spells.length > 0 && (
                <div className="tactical-bar">
                  {monsterContext.template.spells.map((sp) => {
                    const key = `spell:${sp.name}`;
                    const used =
                      monsterContext.combatant.expendedAbilityUses?.[key] ?? 0;
                    const maxUses = sp.usesPerDay;
                    const remaining =
                      maxUses !== undefined ? Math.max(0, maxUses - used) : undefined;
                    const exhausted = remaining !== undefined && remaining <= 0;
                    return (
                      <button
                        key={key}
                        type="button"
                        className="tactical-chip"
                        disabled={exhausted}
                        title={sp.notes ?? `Rank ${sp.rank} spell`}
                        onClick={() => {
                          monsterContext.onSpendAbilityUse?.(key);
                          setAoeSpellName(sp.name);
                          setAoeRank(sp.rank);
                          if (monsterContext.template.spellDc) {
                            setAoeSaveDc(String(monsterContext.template.spellDc));
                          }
                          const meta = lookupSpellMetadata(sp.name);
                          if (meta?.area) {
                            setAoeShape(meta.area.shape);
                            setAoeSizeFt(meta.area.sizeFt);
                            setMode("aoe");
                          } else {
                            setCustomActionName(sp.name);
                            setMode("spell_attack");
                          }
                          setLastLoggedBanner(
                            `Loaded ${sp.name} (R${sp.rank}) for ${monsterContext.combatant.name}${
                              remaining !== undefined
                                ? ` · ${Math.max(0, remaining - 1)}/${maxUses} left`
                                : ""
                            }.`
                          );
                        }}
                      >
                        ✦ {sp.name} (R{sp.rank}
                        {remaining !== undefined ? ` · ${remaining}/${maxUses}` : ""})
                      </button>
                    );
                  })}
                </div>
              )}
            {monsterContext.template.abilities &&
              monsterContext.template.abilities.length > 0 && (
                <div className="tactical-bar">
                  {monsterContext.template.abilities.map((ab) => {
                    const used =
                      monsterContext.combatant.expendedAbilityUses?.[ab.name] ?? 0;
                    const actIcon =
                      ab.actions === "R"
                        ? "↺"
                        : ab.actions === "F"
                        ? "◇"
                        : ab.actions === "Passive"
                        ? "●"
                        : `${ab.actions ?? "1"}◆`;
                    return (
                      <button
                        key={ab.name}
                        type="button"
                        className="tactical-chip"
                        title={ab.description}
                        onClick={() => {
                          const isReact = ab.actions === "R";
                          const cost =
                            ab.actions === "Passive" || ab.actions === "F" || isReact
                              ? 0
                              : Number(ab.actions) || 1;
                          onUpdateTurnEconomy((prev) => ({
                            ...prev,
                            actionsUsed: isReact
                              ? prev.actionsUsed
                              : spendActionPips(prev.actionsUsed, cost),
                            reactionUsed: isReact ? true : prev.reactionUsed,
                          }));
                          monsterContext.onSpendAbilityUse?.(ab.name);
                          const ev: CombatEvent = {
                            id: crypto.randomUUID(),
                            timestamp: Date.now(),
                            kind: "tactical_action",
                            actorCharacterKey: `npc:${monsterContext.combatant.id}`,
                            actorName: monsterContext.combatant.name,
                            actionName: ab.name,
                            targetName: selectedTarget?.name,
                            targetTokenId: selectedTarget?.id,
                            notes: ab.description || undefined,
                            isReaction: isReact || undefined,
                            triggeredByEventId: isReact ? latestEventId : undefined,
                            actorConditions: getEffectiveConditions(activeCharacter),
                            isHighlight: isReact,
                          };
                          onLogCombatEvent(ev);
                          setLastLoggedBanner(
                            `${monsterContext.combatant.name} used ${ab.name} (${actIcon}).`
                          );
                        }}
                      >
                        {ab.name} ({actIcon}
                        {used > 0 ? ` · ${used}×` : ""})
                      </button>
                    );
                  })}
                </div>
              )}
          </div>
        </details>
      )}

      {/* Always-accessible Active Persistent Damage Strip at bottom of Combat */}
      {activeCharacter && !persistentReminderDue && activePersistent.length > 0 && (
        <div className="reminder-banner reminder-banner-persistent">
          {activePersistent.map((pd) => (
            <div key={pd.id} className="stack-xs">
              <div className="row-title">
                <Flame size={12} /> Active Persistent:{" "}
                <strong>
                  {pd.formula} {pd.damageType}
                </strong>{" "}
                · End-of-turn flat check <strong>DC {pd.flatCheckDc}</strong>
              </div>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => handleResolvePersistent(pd.id, "recovered")}
                >
                  Recovered (Clear)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => handleResolvePersistent(pd.id, "keep")}
                >
                  Still Burning
                </button>
                {pd.flatCheckDc > 10 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => handleResolvePersistent(pd.id, "assisted")}
                  >
                    Assisted (DC 10)
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Named Fight Session Selector (GM — tucked cleanly at bottom of Combat) */}
      {isGm && fightSessions.length > 0 && (
        <FightSessionBar
          sessions={fightSessions}
          selectedSessionId={activeSessionId}
          activeSessionId={activeSessionId}
          label="Fight log"
          onSelectSession={onSelectActiveSession}
          onCreateSession={onCreateFightSession}
        />
      )}
    </div>
  );
}
