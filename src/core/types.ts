export type DegreeOfSuccess = "crit_success" | "success" | "fail" | "crit_fail";

export type AoeShape = "burst" | "cone" | "emanation" | "line" | "freehand";

export type SaveType = "Reflex" | "Fortitude" | "Will" | "None" | "Spell Attack";

export interface AoeSpec {
  shape: AoeShape;
  sizeFt: number;
}

export interface SpellActionVariant {
  label: string;
  actions: string;
  area?: AoeSpec;
  damageNote?: string;
}

export interface PersistentDamageSpec {
  formula: string;
  damageType: string;
  flatCheckDc?: number;
}

export interface SpellDictEntry {
  name?: string;
  actions?: string;
  area?: AoeSpec;
  variants?: SpellActionVariant[];
  save: SaveType;
  isBasicSave?: boolean;
  baseRank?: number;
  baseDice?: string;
  heightenStep?: number;
  heightenDice?: string;
  damageType?: string;
  traits?: string[];
  conditionsByDegree?: Partial<Record<DegreeOfSuccess, string[]>>;
  persistentDamageByDegree?: Partial<Record<DegreeOfSuccess, PersistentDamageSpec[]>>;
  description?: string;
  aonUrl?: string;
  isCustom?: boolean;
}

export interface CombatActionSpec {
  actionKey: string;
  name: string;
  kind: "feat_attack" | "tactical_action" | "reaction" | "class_feature";
  actions: string;
  traits: string[];
  hasAttackTrait: boolean;
  skipMapOnMiss: boolean;
  ignoresMap: boolean;
  mapIncrement: number;
  conditionsByDegree?: Partial<Record<DegreeOfSuccess, string[]>>;
  description?: string;
  aonUrl?: string;
}

export interface CharacterCombatFeats {
  hasFlurryEdge?: boolean;
  hasExactingStrike?: boolean;
  hasDoubleSlice?: boolean;
  hasFlurryOfBlows?: boolean;
  assuranceSkills?: string[];
  featNames: string[];
}

export interface CharacterSpeeds {
  land: number;
  fly?: number;
  climb?: number;
  swim?: number;
  burrow?: number;
}

export type CatFallRank = "none" | "trained" | "expert" | "master" | "legendary";

export interface MovementFeats {
  quickJump?: boolean;
  powerfulLeap?: boolean;
  cloudJump?: boolean;
  combatClimber?: boolean;
  fleet?: boolean;
  catFall?: CatFallRank;
}

export interface StoredSpellMetadata extends SpellDictEntry {
  spellKey: string;
  updatedAt: number;
}

export interface VisualProfile {
  characterKey: string;
  appearance: string;
  gear: string;
  spellVfxStyle: string;
  updatedAt: number;
}

export interface ShieldState {
  name: string;
  hardness: number;
  maxHp: number;
  currentHp: number;
  brokenThreshold: number;
}

export interface WeaponEntry {
  id: string;
  name: string;
  display: string;
  damageDie: string;
  damageBonus: number;
  damageType: string;
  attackBonus: number;
  potencyRune: number;
  strikingRune: string;
  isRanged: boolean;
  isAgile?: boolean;
  isStowed?: boolean;
  traits: string[];
}

export interface SpellRankGroup {
  rank: number;
  spells: string[];
}

export interface SpellCasterEntry {
  id: string;
  name: string;
  tradition: string;
  castingType: string;
  ability: string;
  spellDc: number;
  spellAttack: number;
  perDay: number[];
  spellsByRank: SpellRankGroup[];
  preparedByRank: SpellRankGroup[];
}

export type SheetKind = "character" | "companion" | "familiar" | "eidolon" | "pet";

export interface FocusSpellGroup {
  id: string;
  tradition: string;
  ability: string;
  spellDc: number;
  spellAttack: number;
  focusRank: number;
  focusCantrips: string[];
  focusSpells: string[];
}

export interface ConditionEntry {
  name: string;
  value?: number;
  roundsRemaining?: number;
}

export interface PersistentDamageEntry {
  id: string;
  formula: string;
  damageType: string;
  flatCheckDc: number;
}

export type TargetConcealment = "concealed" | "hidden";

export interface PcVitalsPatchPayload {
  characterKey: string;
  senderPlayerId: string;
  currentHp?: number;
  shield?: ShieldState;
  activeConditions?: ConditionEntry[];
  persistentDamage?: PersistentDamageEntry[];
  dying?: number;
  wounded?: number;
  heroPoints?: number;
  updatedAt: number;
}

export interface PlayerInitiativeSubmitPayload {
  characterKey: string;
  characterName: string;
  initiative: number;
  senderPlayerId: string;
  submittedAt: number;
}

export interface CharacterSheet {
  id: string;
  characterKey: string;
  sheetKind?: SheetKind;
  ownerCharacterKey?: string;
  name: string;
  ancestry: string;
  className: string;
  level: number;
  ac: number;
  maxHp: number;
  currentHp: number;
  shield?: ShieldState;
  focusPointsMax: number;
  weapons: WeaponEntry[];
  spellCasters: SpellCasterEntry[];
  focusSpellGroups?: FocusSpellGroup[];
  combatFeats?: CharacterCombatFeats;
  speeds?: CharacterSpeeds;
  movementFeats?: MovementFeats;
  activeConditions?: Array<string | ConditionEntry>;
  persistentDamage?: PersistentDamageEntry[];
  heroPoints?: number;
  dying?: number;
  wounded?: number;
  linkedTokenId?: string;
  sourceUrl?: string;
  importedAt: number;
}

export interface SessionResources {
  characterKey: string;
  /** Map of `${casterId}:${rank}` -> expended count */
  expendedSlots: Record<string, number>;
  expendedFocusPoints: number;
}

export interface TokenRef {
  id: string;
  name: string;
  imageUrl?: string;
  visible?: boolean;
  /** Owlbear player ID of the user who created/placed this token. */
  createdUserId?: string;
  position: { x: number; y: number };
  gridCell?: { x: number; y: number };
  /** Token footprint in grid squares (e.g. 1x1 Medium, 2x2 Large) */
  gridSize?: { width: number; height: number };
  tokenSnapshot?: TokenSnapshot;
}

export interface AoeSpatialSummary {
  shape: AoeShape;
  sizeFt: number;
  originGrid: { x: number; y: number };
  direction?: string;
  includeCaster?: boolean;
  affectedSquaresCount: number;
  caughtTargetNames: string[];
  summaryText: string;
}

export interface SaveTargetOutcome {
  tokenId: string;
  tokenName: string;
  degree: DegreeOfSuccess;
  damage?: number;
  rawDamage?: number;
  iwrNote?: string;
  condition?: string;
  persistentDamage?: PersistentDamageSpec[];
}

export interface SaveRequestPayload {
  id: string;
  timestamp: number;
  casterPlayerId: string;
  casterCharacterKey: string;
  casterName: string;
  spellName: string;
  spellRank?: number;
  saveType: SaveType;
  saveDc?: number;
  damageType?: string;
  rolledDamage?: number;
  spatialSummary: AoeSpatialSummary;
  targets: Array<{ tokenId: string; tokenName: string }>;
}

export interface SaveResolvedPayload {
  requestId: string;
  resolvedAt: number;
  resolvedByPlayerId: string;
  outcomes: SaveTargetOutcome[];
}

export type CombatEventKind =
  | "weapon_strike"
  | "spell_attack"
  | "aoe_save_resolved"
  | "tactical_action"
  | "stride";

export interface CombatEvent {
  id: string;
  timestamp: number;
  kind: CombatEventKind;
  actorCharacterKey: string;
  actorName: string;
  actionName: string;
  targetName?: string;
  targetTokenId?: string;
  degree?: DegreeOfSuccess;
  damage?: number;
  damageType?: string;
  saveType?: SaveType;
  saveDc?: number;
  conditions?: string[];
  persistentDamage?: PersistentDamageSpec[];
  iwrSummary?: string;
  attackTraits?: string[];
  notes?: string;
  spatialSummary?: AoeSpatialSummary;
  saveOutcomes?: SaveTargetOutcome[];
  isReaction?: boolean;
  triggeredByEventId?: string;
  movementContext?: string;
  actorConditions?: string[];
  isHighlight: boolean;
}

export interface CastFlashPayload {
  id: string;
  squares: Array<{ x: number; y: number }>;
  color: string;
  durationMs: number;
  spellName?: string;
}

export interface PendingMovement {
  tokenId: string;
  tokenName: string;
  distanceFt: number;
  fromCell: { x: number; y: number };
  toCell: { x: number; y: number };
  adjacentTargetName?: string;
  summary: string;
  shortLabel: string;
  timestamp: number;
}

export interface ActiveAoeConfig {
  casterCharacterKey: string;
  casterName: string;
  casterTokenId?: string;
  spellName: string;
  spellRank?: number;
  shape: AoeShape;
  sizeFt: number;
  saveType: SaveType;
  saveDc?: number;
  damageType?: string;
  rolledDamage?: number;
  includeCaster: boolean;
  actionCost?: 1 | 2 | 3;
  /**
   * When true, clicking on the map captures the caught tokens and grid squares
   * back into the freehand Actions panel instead of auto-broadcasting a GM save request.
   */
  captureOnly?: boolean;
}

export interface PartyMemberRef {
  id: string;
  name: string;
  color?: string;
  role: "GM" | "PLAYER";
  isOnline: boolean;
}

export interface PlayerSheetAssignment {
  playerId: string;
  playerName: string;
  /** Primary character + any pets, companions, familiars, or eidolons */
  characterKeys: string[];
  updatedAt: number;
}

export interface SheetSyncRequestPayload {
  playerId: string;
  playerName: string;
}

export interface PlayerSheetAssignedPayload {
  targetPlayerId: string;
  targetPlayerName: string;
  sheets: CharacterSheet[];
  visualProfiles: VisualProfile[];
}

export interface FightSession {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  setting?: string;
  targetConcealment?: Record<string, TargetConcealment>;
  events: CombatEvent[];
}

export type CreatureSize =
  | "tiny"
  | "small"
  | "medium"
  | "large"
  | "huge"
  | "gargantuan";

export interface MonsterAttackEntry {
  id: string;
  name: string;
  attackBonus: number;
  damageFormula: string;
  damageType: string;
  isRanged: boolean;
  isAgile?: boolean;
  traits: string[];
  effectNote?: string;
}

export interface MonsterSpellEntry {
  name: string;
  rank: number;
  usesPerDay?: number;
  notes?: string;
}

export interface MonsterAbilityEntry {
  name: string;
  actions?: string;
  description: string;
}

export interface TokenSnapshot {
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  gridDpi?: number;
  scaleX?: number;
  scaleY?: number;
  gridSize: { width: number; height: number };
}

export interface MonsterTemplate {
  id: string;
  slug: string;
  name: string;
  level: number;
  size: CreatureSize;
  traits: string[];
  ac: number;
  maxHp: number;
  fortitude: number;
  reflex: number;
  will: number;
  perception: number;
  speed: string;
  immunities?: string[];
  resistances?: string[];
  weaknesses?: string[];
  attacks: MonsterAttackEntry[];
  spellDc?: number;
  spellAttack?: number;
  spells?: MonsterSpellEntry[];
  abilities?: MonsterAbilityEntry[];
  visualNotes?: string;
  defaultToken?: TokenSnapshot;
  aonUrl?: string;
  source: "custom" | "supabase" | "imported";
  updatedAt: number;
}

export interface PlannedMonsterSlot {
  id: string;
  externalId?: string;
  templateId: string;
  displayName: string;
  countIndex?: number;
  linkedTokenId?: string;
  plannedPosition?: { x: number; y: number };
  plannedGridCell?: { x: number; y: number };
  tokenSnapshot?: TokenSnapshot;
  startHidden?: boolean;
  initiativeOverride?: number;
  notes?: string;
}

export interface PlannedEncounter {
  id: string;
  name: string;
  setting?: string;
  includePartyPcs: boolean;
  slots: PlannedMonsterSlot[];
  createdAt: number;
  updatedAt: number;
}

export type PlayerHpVisibility = "hidden" | "status_bar" | "exact";

export interface BattleVisibilitySettings {
  showInitiativeToPlayers: boolean;
  playerMonsterHp: PlayerHpVisibility;
  showMapOverlaysToPlayers: boolean;
  showGmMapOverlays: boolean;
  /** Defaults to true when undefined: automatically applies strikes, spells, IWR & conditions to Battle Tracker */
  autoApplyCombatOutcomes?: boolean;
}

export interface BattleCombatant {
  id: string;
  externalId?: string;
  side: "pc" | "npc";
  combatantKind?: "pc" | "creature" | "hazard";
  name: string;
  characterKey?: string;
  monsterTemplateId?: string;
  linkedTokenId?: string;
  plannedPosition?: { x: number; y: number };
  tokenSnapshot?: TokenSnapshot;
  initiative: number | null;
  initiativeBonus: number;
  ac?: number;
  maxHp?: number;
  currentHp?: number;
  tempHp?: number;
  hpPercent?: number;
  hpSteps?: 0 | 1 | 2 | 3 | 4;
  hpWords?: string;
  fortitude?: number;
  reflex?: number;
  will?: number;
  activeConditions: ConditionEntry[];
  persistentDamage?: PersistentDamageEntry[];
  isHiddenFromPlayers: boolean;
  revealName?: boolean;
  revealAc?: boolean;
  hpView?: "none" | "bar" | "steps" | "words" | "full";
  isDefeated: boolean;
  expendedAbilityUses?: Record<string, number>;
}

export interface ActiveBattleState {
  id: string;
  encounterId?: string;
  fightSessionId: string;
  name: string;
  status: "prep" | "active" | "ended";
  round: number;
  activeTurnIndex: number;
  hiddenTurn?: boolean;
  combatants: BattleCombatant[];
  visibility: BattleVisibilitySettings;
  updatedAt: number;
}

export interface PlayerBattleCombatantView {
  id: string;
  side: "pc" | "npc";
  combatantKind?: "pc" | "creature" | "hazard";
  name: string;
  characterKey?: string;
  isOwnedByMe?: boolean;
  linkedTokenId?: string;
  initiative: number | null;
  ac?: number;
  currentHp?: number;
  maxHp?: number;
  tempHp?: number;
  hpPercent?: number;
  hpSteps?: 0 | 1 | 2 | 3 | 4;
  statusLabel?:
    | "Healthy"
    | "Wounded"
    | "Bloodied"
    | "Critical"
    | "Defeated"
    | "Unhurt"
    | "Hurt"
    | "Near death"
    | "Down";
  activeConditions: ConditionEntry[];
  isDefeated: boolean;
}

export type BattlePhase = "free_roam" | "initiative" | "combat";

export interface PlayerBattleSnapshot {
  visible: boolean;
  phase?: BattlePhase;
  battleId?: string;
  name?: string;
  round?: number;
  activeTurnCombatantId?: string;
  canEndTurn?: boolean;
  showMapOverlays?: boolean;
  playerMonsterHp?: PlayerHpVisibility;
  combatants: PlayerBattleCombatantView[];
  updatedAt: number;
}

export interface HubCombatantInput {
  externalId?: string;
  id?: string;
  side?: "pc" | "npc";
  name: string;
  characterKey?: string;
  monsterTemplateId?: string;
  linkedTokenId?: string;
  initiative?: number | null;
  initiativeBonus?: number;
  ac?: number;
  maxHp?: number;
  currentHp?: number;
  fortitude?: number;
  reflex?: number;
  will?: number;
  conditions?: Array<string | ConditionEntry>;
  isHidden?: boolean;
  isDefeated?: boolean;
}

export interface HubSyncBattlePayload {
  name?: string;
  round?: number;
  activeTurnIndex?: number;
  activeTurnExternalId?: string;
  activeTurnName?: string;
  combatants: HubCombatantInput[];
}

export interface HubUpdateCombatantPayload {
  externalId?: string;
  id?: string;
  linkedTokenId?: string;
  name?: string;
  initiative?: number | null;
  ac?: number;
  maxHp?: number;
  currentHp?: number;
  conditions?: Array<string | ConditionEntry>;
  isHidden?: boolean;
  isDefeated?: boolean;
}

export interface CampaignBackupDocument {
  schema: "pf2e-flow-campaign-backup/v1";
  exportedAt: string;
  activeSessionId?: string;
  characters: CharacterSheet[];
  visualProfiles: VisualProfile[];
  assignments: PlayerSheetAssignment[];
  customSpells: StoredSpellMetadata[];
  fightSessions: FightSession[];
  monsterTemplates?: MonsterTemplate[];
  plannedEncounters?: PlannedEncounter[];
  activeBattle?: ActiveBattleState | null;
}
