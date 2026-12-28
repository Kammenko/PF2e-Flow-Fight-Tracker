import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_CONNECTOR_COMMANDS,
  CONNECTOR_SCHEMA,
  isAllowedConnectorCommandType,
  type ConnectorCommand,
  type ConnectorFightState,
  type ConnectorStatblock,
} from "../src/features/connector/types.ts";
import {
  buildCommandEnvelope,
  HttpConnectorTransport,
  WsConnectorTransport,
} from "../src/features/connector/client.ts";
import {
  computeBattleDiffCommands,
  connectorConditionsToEntries,
  connectorStateToGmActiveBattle,
  connectorStateToPlayerSnapshot,
  connectorStatblockToMonsterTemplate,
  entriesToConnectorConditions,
  shouldAcceptFightState,
} from "../src/features/connector/adapter.ts";
import { calculateIwrDamage } from "../src/features/battle/damageAutomation.ts";
import { buildPlayerBattleSnapshot } from "../src/features/battle/battleEngine.ts";
import { tickConditionsOnEndTurn } from "../src/features/combat/conditions.ts";
import type { CharacterSheet } from "../src/core/types";

function makeMockResponse(status: number, body?: unknown): Response {
  if (status === 204) {
    return new Response(null, { status: 204 });
  }
  return new Response(JSON.stringify(body ?? {}), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("pf2e-battle-connector/v1 strict command allowlist", () => {
  it("exposes the 11 Hub commands (10 live + REPORT_ACTION) and rejects removed/unknown commands before network call", async () => {
    assert.deepEqual([...ALLOWED_CONNECTOR_COMMANDS], [
      "PING",
      "BEGIN_COMBAT",
      "ADVANCE_TURN",
      "END_BATTLE",
      "APPLY_HP_DELTA",
      "SET_CONDITION",
      "REMOVE_CONDITION",
      "SUBMIT_INITIATIVE",
      "SET_TEMP_HP",
      "END_TURN",
      "REPORT_ACTION",
    ]);
    assert.equal(isAllowedConnectorCommandType("APPLY_HP_DELTA"), true);
    assert.equal(isAllowedConnectorCommandType("SET_TEMP_HP"), true);
    assert.equal(isAllowedConnectorCommandType("END_BATTLE"), true);
    assert.equal(isAllowedConnectorCommandType("REPORT_ACTION"), true);
    assert.equal(isAllowedConnectorCommandType("ROLL_INITIATIVE"), false);
    assert.equal(isAllowedConnectorCommandType("TOGGLE_VISIBILITY"), false);
    assert.equal(isAllowedConnectorCommandType("LOG_COMBAT_EVENT"), false);
    assert.equal(isAllowedConnectorCommandType("DELETE_ENCOUNTER"), false);

    let fetchCalls = 0;
    const transport = new HttpConnectorTransport(
      "https://hub.nissatech.com/owlbear/api/v1",
      "tok_secret",
      async () => {
        fetchCalls += 1;
        return makeMockResponse(200, { ok: true });
      }
    );

    for (const removed of ["ROLL_INITIATIVE", "TOGGLE_VISIBILITY", "LOG_COMBAT_EVENT"]) {
      const badCmd = { type: removed } as unknown as ConnectorCommand;
      assert.throws(() => buildCommandEnvelope(badCmd), /UNSUPPORTED_COMMAND/);
      const res = await transport.sendCommand(badCmd);
      assert.equal(res.ok, false);
      assert.equal(res.status, 400);
      assert.equal(res.code, "UNSUPPORTED_COMMAND");
    }
    assert.equal(fetchCalls, 0);
  });
});

describe("HttpConnectorTransport Bearer auth, 204/404 polling, concurrency guards & END_BATTLE", () => {
  it("sends Bearer auth with credentials: omit, handles 204 No Content and uniform 404 NOT_FOUND", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const transport = new HttpConnectorTransport(
      "https://hub.nissatech.com/owlbear/api/v1/",
      "my-token-123",
      async (input, init) => {
        calls.push({ url: String(input), init });
        if (calls.length === 1) return makeMockResponse(204);
        return makeMockResponse(404, { ok: false, code: "NOT_FOUND" });
      }
    );

    const poll = await transport.getFightState("12", 18);
    assert.equal(poll.unchanged, true);
    assert.equal(poll.state, null);
    assert.equal(
      calls[0].url,
      "https://hub.nissatech.com/owlbear/api/v1/fights/12?v=18"
    );
    assert.equal(calls[0].init?.credentials, "omit");
    assert.equal(
      (calls[0].init?.headers as Record<string, string>)["Authorization"],
      "Bearer my-token-123"
    );

    const missing = await transport.getFightState("99");
    assert.equal(missing.unchanged, false);
    assert.equal(missing.state, null);
  });

  it("handles 409 STALE_TURN resync, 409 ALREADY_STARTED, and END_BATTLE 200 with no state", async () => {
    const freshState: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "combat",
      round: 2,
      version: 22,
      currentCombatantId: "45",
      canEndTurn: false,
      combatants: [],
    };
    const sentBodies: Array<Record<string, unknown>> = [];
    const responses = [
      makeMockResponse(409, {
        ok: false,
        code: "STALE_TURN",
        error: "Turn already advanced.",
        state: freshState,
      }),
      makeMockResponse(409, {
        ok: false,
        code: "ALREADY_STARTED",
        error: "Fight already started.",
      }),
      makeMockResponse(200, { ok: true, version: 23 }),
      makeMockResponse(200, { ok: true, version: 24, state: freshState }),
    ];

    const transport = new HttpConnectorTransport(
      "https://hub.nissatech.com/owlbear/api/v1",
      "my-token",
      async (_input, init) => {
        sentBodies.push(JSON.parse(String(init?.body ?? "{}")));
        return responses.shift()!;
      }
    );

    const staleRes = await transport.sendCommand({
      type: "END_TURN",
      fightId: "12",
      expectedCurrentId: "44",
      expectedRound: 2,
    });
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.status, 409);
    assert.equal(staleRes.code, "STALE_TURN");
    assert.equal(staleRes.state?.version, 22);

    const startedRes = await transport.sendCommand({
      type: "BEGIN_COMBAT",
      fightId: "12",
    });
    assert.equal(startedRes.ok, false);
    assert.equal(startedRes.status, 409);
    assert.equal(startedRes.code, "ALREADY_STARTED");

    const endRes = await transport.sendCommand({
      type: "END_BATTLE",
      fightId: "12",
    });
    assert.equal(endRes.ok, true);
    assert.equal(endRes.status, 200);
    assert.equal(endRes.version, 23);
    assert.equal(endRes.state, undefined);

    const hiddenAdv = await transport.sendCommand({
      type: "ADVANCE_TURN",
      fightId: "12",
      delta: 1,
      expectedCurrentId: null,
      expectedVersion: 22,
    });
    assert.equal(hiddenAdv.ok, true);
    assert.deepEqual(sentBodies[3].command, {
      type: "ADVANCE_TURN",
      fightId: "12",
      delta: 1,
      expectedCurrentId: null,
      expectedVersion: 22,
    });
  });

  it("ignores lower-version snapshots for the same fightId", () => {
    const v10: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "combat",
      round: 2,
      version: 10,
      currentCombatantId: "41",
      combatants: [],
    };
    assert.equal(shouldAcceptFightState(v10, { ...v10, version: 9 }), false);
    assert.equal(shouldAcceptFightState(v10, { ...v10, version: 10 }), true);
    assert.equal(shouldAcceptFightState(v10, { ...v10, version: 11 }), true);
    assert.equal(
      shouldAcceptFightState(v10, { ...v10, fightId: "13", version: 1 }),
      true
    );
    assert.equal(shouldAcceptFightState(v10, null), true);
  });

  it("reports supportsStatblocks: false on WS fallback getMe()", async () => {
    const ws = new WsConnectorTransport("wss://example.com/ws", "tok");
    // Override sendCommand to avoid opening a real socket in unit tests
    ws.sendCommand = async () => ({ ok: true, role: "player" });
    const me = await ws.getMe();
    assert.equal(me.capabilities.supportsStatblocks, false);
  });
});

describe("steps HP view, hiddenTurn/canEndTurn & zero invented defaults", () => {
  it("propagates hpSteps (0..4) without inventing HP, percent, words, or AC for players or GM", () => {
    const state: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "combat",
      round: 1,
      version: 5,
      currentCombatantId: "41",
      canEndTurn: false,
      combatants: [
        {
          id: "41",
          kind: "pc",
          name: "Valeros",
          isOwnedByMe: true,
          initiative: 21,
          hp: 54,
          hpMax: 68,
          tempHp: 5,
          hpPercent: 79,
          hpWords: "Hurt",
          hpView: "full",
          ac: 22,
          conditions: { "shield raised": null, frightened: 1 },
          isDefeated: false,
        },
        {
          id: "44",
          kind: "creature",
          name: "Creature 1",
          hpSteps: 2,
          hpView: "steps",
          conditions: { prone: null },
          isDefeated: false,
        },
        {
          id: "45",
          kind: "hazard",
          name: "Hazard 1",
          hpView: "none",
          conditions: {},
          isDefeated: false,
        },
      ],
    };

    const snap = connectorStateToPlayerSnapshot(state);
    assert.equal(snap.visible, true);
    assert.equal(snap.name, undefined);
    assert.equal(snap.canEndTurn, false);

    const enemy = snap.combatants[1];
    assert.equal(enemy.hpSteps, 2);
    assert.equal(enemy.initiative, null);
    assert.equal(enemy.currentHp, undefined);
    assert.equal(enemy.maxHp, undefined);
    assert.equal(enemy.tempHp, undefined);
    assert.equal(enemy.hpPercent, undefined);
    assert.equal(enemy.statusLabel, undefined);
    assert.equal(enemy.ac, undefined);

    const gmBattle = connectorStateToGmActiveBattle(state, {
      existingBattle: null,
      placements: {},
      characters: [],
      statblockTemplates: {},
      fightSessionId: "sess-1",
    });
    assert.ok(gmBattle);
    const gmEnemy = gmBattle.combatants[1];
    assert.equal(gmEnemy.hpSteps, 2);
    assert.equal(gmEnemy.currentHp, undefined);
    assert.equal(gmEnemy.maxHp, undefined);
    assert.equal(gmEnemy.hpPercent, undefined);
    assert.equal(gmEnemy.hpWords, undefined);
    assert.equal(gmEnemy.ac, undefined);
    assert.equal(gmEnemy.isHiddenFromPlayers, false);

    const gmHazard = gmBattle.combatants[2];
    assert.equal(gmHazard.combatantKind, "hazard");
    assert.equal(gmHazard.currentHp, undefined);
    assert.equal(gmHazard.maxHp, undefined);
    assert.equal(gmHazard.ac, undefined);

    const builtPlayerSnap = buildPlayerBattleSnapshot(gmBattle);
    assert.equal(builtPlayerSnap.combatants[1].hpSteps, 2);
    assert.equal(builtPlayerSnap.combatants[1].hpPercent, undefined);
    assert.equal(builtPlayerSnap.combatants[1].currentHp, undefined);
    assert.equal(builtPlayerSnap.combatants[1].statusLabel, undefined);
  });

  it("handles GM hiddenTurn: true with activeTurnIndex === -1 and player canEndTurn gating", () => {
    const gmHiddenTurn: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "combat",
      round: 3,
      version: 14,
      currentCombatantId: null,
      hiddenTurn: true,
      combatants: [
        {
          id: "41",
          kind: "pc",
          name: "Valeros",
          initiative: 20,
          hp: 50,
          hpMax: 60,
          hpView: "full",
          conditions: {},
          isDefeated: false,
        },
        {
          id: "44",
          kind: "creature",
          name: "Creature 1",
          hpWords: "Bloodied",
          hpView: "words",
          conditions: {},
          isDefeated: false,
        },
      ],
    };

    const gmBattle = connectorStateToGmActiveBattle(gmHiddenTurn, {
      existingBattle: null,
      placements: {},
      characters: [],
      statblockTemplates: {},
      fightSessionId: "sess-1",
    });
    assert.ok(gmBattle);
    assert.equal(gmBattle.hiddenTurn, true);
    assert.equal(gmBattle.activeTurnIndex, -1);
    assert.equal(gmBattle.round, 3);

    const playerTurnAllowed = connectorStateToPlayerSnapshot({
      ...gmHiddenTurn,
      hiddenTurn: undefined,
      currentCombatantId: "41",
      canEndTurn: true,
    });
    assert.equal(playerTurnAllowed.canEndTurn, true);
    assert.equal(playerTurnAllowed.activeTurnCombatantId, "41");

    const playerTurnCovered = connectorStateToPlayerSnapshot({
      ...gmHiddenTurn,
      hiddenTurn: undefined,
      currentCombatantId: "41",
      canEndTurn: false,
    });
    assert.equal(playerTurnCovered.canEndTurn, false);
    assert.equal(playerTurnCovered.activeTurnCombatantId, "41");
  });

  it("returns free_roam snapshot when fight is closed or in free_roam", () => {
    const snap = connectorStateToPlayerSnapshot({
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "free_roam",
      round: 0,
      version: 9,
      currentCombatantId: null,
      combatants: [],
    });
    assert.equal(snap.visible, false);
    assert.equal(snap.phase, "free_roam");
    assert.deepEqual(snap.combatants, []);
  });
});

describe("Narrowed GM diff commands & serverTicksFrightened safety", () => {
  it("restricts Hub GM diff commands to APPLY_HP_DELTA/SET_CONDITION/REMOVE_CONDITION on shown non-PCs only", () => {
    const state: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "combat",
      round: 1,
      version: 3,
      currentCombatantId: "44",
      combatants: [
        {
          id: "41",
          kind: "pc",
          name: "Valeros",
          initiative: 20,
          hp: 50,
          hpMax: 60,
          tempHp: 0,
          ac: 22,
          conditions: {},
          isDefeated: false,
        },
        {
          id: "44",
          kind: "creature",
          name: "Creature 1",
          hp: 20,
          hpMax: 20,
          tempHp: 0,
          conditions: { prone: null },
          isDefeated: false,
        },
        {
          id: "45",
          kind: "hazard",
          name: "Hazard 1",
          hpSteps: 3,
          hpView: "steps",
          conditions: {},
          isDefeated: false,
        },
      ],
    };

    const prev = connectorStateToGmActiveBattle(state, {
      existingBattle: null,
      placements: {},
      characters: [],
      statblockTemplates: {},
      fightSessionId: "sess-1",
    });
    assert.ok(prev);

    const next = {
      ...prev,
      combatants: prev.combatants.map((c) => {
        if (c.id === "41") {
          // PC edits MUST be ignored by GM diff (Hub returns 403)
          return {
            ...c,
            currentHp: 10,
            tempHp: 5,
            initiative: 99,
            activeConditions: connectorConditionsToEntries({ stunned: 1 }),
          };
        }
        if (c.id === "44") {
          return {
            ...c,
            currentHp: 13,
            tempHp: 4,
            initiative: 15,
            activeConditions: connectorConditionsToEntries({
              frightened: 2,
              "shield raised": null,
            }),
          };
        }
        // Hazard without exact HP only emits condition diff
        return {
          ...c,
          activeConditions: connectorConditionsToEntries({ broken: null }),
        };
      }),
    };

    const cmds = computeBattleDiffCommands(prev, next, "12");
    assert.deepEqual(
      cmds.map((c) => c.type),
      [
        "APPLY_HP_DELTA",
        "SET_CONDITION",
        "SET_CONDITION",
        "REMOVE_CONDITION",
        "SET_CONDITION",
      ]
    );
    assert.deepEqual(cmds[0], {
      type: "APPLY_HP_DELTA",
      fightId: "12",
      combatantId: "44",
      delta: -7,
    });
    assert.deepEqual(cmds[3], {
      type: "REMOVE_CONDITION",
      fightId: "12",
      combatantId: "44",
      name: "prone",
    });
    assert.deepEqual(cmds[4], {
      type: "SET_CONDITION",
      fightId: "12",
      combatantId: "45",
      name: "broken",
      value: null,
    });
    assert.deepEqual(entriesToConnectorConditions(next.combatants[1].activeConditions), {
      frightened: 2,
      "shield raised": null,
    });
  });

  it("does not double-decrement Frightened on End Turn when serverTicksFrightened is true", () => {
    const sheet = {
      id: "pc-1",
      characterKey: "valeros",
      name: "Valeros",
      ancestry: "Human",
      className: "Fighter",
      level: 5,
      ac: 22,
      maxHp: 68,
      currentHp: 54,
      focusPointsMax: 0,
      weapons: [],
      spellCasters: [],
      activeConditions: [
        { name: "Frightened", value: 2 },
        { name: "Bless", roundsRemaining: 3 },
      ],
      importedAt: Date.now(),
    } as CharacterSheet;

    const res = tickConditionsOnEndTurn(sheet, { skipFrightenedTick: true });
    assert.deepEqual(res.sheet.activeConditions, [
      { name: "Frightened", value: 2 },
      { name: "Bless", roundsRemaining: 2 },
    ]);
  });
});

describe("Legacy statblock structured Foundry IWR -> automatic damage engine", () => {
  it("maps structured immunities, weaknesses, resistances (with exceptions), and hardness cleanly", () => {
    const sb: ConnectorStatblock = {
      schema: CONNECTOR_SCHEMA,
      combatantId: "44",
      kind: "creature",
      name: "Skeleton Guard",
      level: -1,
      traits: ["medium", "skeleton", "undead"],
      ac: 16,
      hpMax: 4,
      hardness: null,
      perception: 2,
      speed: "25 feet",
      saves: { fortitude: 2, reflex: 8, will: 2 },
      iwr: {
        immunities: ["poison", "mental"],
        weaknesses: [{ type: "vitality", value: 5 }],
        resistances: [
          { type: "slashing", value: 5, exceptions: [] },
          { type: "physical", value: 5, exceptions: ["bludgeoning", "silver"] },
        ],
      },
      strikes: [
        {
          name: "Scimitar",
          attackBonus: 6,
          damageFormula: "1d6+2",
          damageType: "slashing",
          traits: ["forceful", "sweep"],
        },
      ],
      spells: [],
      abilities: [],
    };

    const tpl = connectorStatblockToMonsterTemplate(sb);
    assert.equal(tpl.size, "medium");
    assert.equal(tpl.attacks[0].name, "Scimitar");

    const poisonRes = calculateIwrDamage({
      rawDamage: 12,
      damageType: "poison",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(poisonRes.immune, true);
    assert.equal(poisonRes.finalDamage, 0);

    const slashRes = calculateIwrDamage({
      rawDamage: 10,
      damageType: "slashing",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(slashRes.finalDamage, 5);

    const bludgeonRes = calculateIwrDamage({
      rawDamage: 10,
      damageType: "bludgeoning",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(bludgeonRes.finalDamage, 10);

    const vitalityRes = calculateIwrDamage({
      rawDamage: 8,
      damageType: "vitality",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(vitalityRes.finalDamage, 13);
  });
});
