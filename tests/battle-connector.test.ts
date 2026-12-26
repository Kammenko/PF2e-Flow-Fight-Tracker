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
} from "../src/features/connector/client.ts";
import {
  computeBattleDiffCommands,
  connectorConditionsToEntries,
  connectorStateToGmActiveBattle,
  connectorStateToPlayerSnapshot,
  connectorStatblockToMonsterTemplate,
  entriesToConnectorConditions,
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
  it("exposes all 13 contract commands and rejects unknown commands before network call", async () => {
    assert.equal(ALLOWED_CONNECTOR_COMMANDS.length, 13);
    assert.equal(isAllowedConnectorCommandType("APPLY_HP_DELTA"), true);
    assert.equal(isAllowedConnectorCommandType("SET_TEMP_HP"), true);
    assert.equal(isAllowedConnectorCommandType("ROLL_INITIATIVE"), true);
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

    const badCmd = { type: "DROP_ALL_FIGHTS" } as unknown as ConnectorCommand;
    assert.throws(() => buildCommandEnvelope(badCmd), /UNSUPPORTED_COMMAND/);

    const res = await transport.sendCommand(badCmd);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.equal(res.code, "UNSUPPORTED_COMMAND");
    assert.equal(fetchCalls, 0);
  });
});

describe("HttpConnectorTransport Bearer auth, 204 polling & 409 STALE_TURN", () => {
  it("sends Bearer auth with credentials: omit and handles 204 No Content", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const transport = new HttpConnectorTransport(
      "https://hub.nissatech.com/owlbear/api/v1/",
      "my-token-123",
      async (input, init) => {
        calls.push({ url: String(input), init });
        return makeMockResponse(204);
      }
    );

    const poll = await transport.getFightState("12", 18);
    assert.equal(poll.unchanged, true);
    assert.equal(poll.state, null);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      "https://hub.nissatech.com/owlbear/api/v1/fights/12?v=18"
    );
    assert.equal(calls[0].init?.credentials, "omit");
    assert.equal(
      (calls[0].init?.headers as Record<string, string>)["Authorization"],
      "Bearer my-token-123"
    );
  });

  it("returns fresh server state on 409 STALE_TURN so the client resyncs in one round trip", async () => {
    const freshState: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      phase: "combat",
      round: 2,
      version: 22,
      currentCombatantId: "45",
      combatants: [],
    };
    const transport = new HttpConnectorTransport(
      "https://hub.nissatech.com/owlbear/api/v1",
      "my-token",
      async () =>
        makeMockResponse(409, {
          ok: false,
          code: "STALE_TURN",
          error: "Turn already advanced.",
          state: freshState,
        })
    );

    const res = await transport.sendCommand({
      type: "END_TURN",
      fightId: "12",
      expectedCurrentId: "44",
      expectedRound: 2,
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
    assert.equal(res.code, "STALE_TURN");
    assert.equal(res.state?.version, 22);
    assert.equal(res.state?.currentCombatantId, "45");
  });
});

describe("Player privacy parity & server omissions", () => {
  it("never invents fallback defaults for omitted title, enemy initiative, HP, or AC", () => {
    const playerState: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      // name intentionally omitted by server for players
      phase: "combat",
      round: 1,
      version: 5,
      currentCombatantId: "44",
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
          // initiative, hp, hpMax, ac all omitted by server!
          hpWords: "Bloodied",
          hpView: "words",
          conditions: { prone: null },
          isDefeated: false,
        },
      ],
    };

    const snap = connectorStateToPlayerSnapshot(playerState);
    assert.equal(snap.visible, true);
    assert.equal(snap.phase, "combat");
    assert.equal(snap.name, undefined);

    const pc = snap.combatants[0];
    assert.equal(pc.currentHp, 54);
    assert.equal(pc.maxHp, 68);
    assert.equal(pc.tempHp, 5);
    assert.equal(pc.ac, 22);
    assert.equal(pc.statusLabel, "Hurt");
    assert.deepEqual(pc.activeConditions, [
      { name: "Shield Raised" },
      { name: "Frightened", value: 1 },
    ]);

    const enemy = snap.combatants[1];
    assert.equal(enemy.name, "Creature 1");
    assert.equal(enemy.initiative, null);
    assert.equal(enemy.currentHp, undefined);
    assert.equal(enemy.maxHp, undefined);
    assert.equal(enemy.ac, undefined);
    assert.equal(enemy.hpPercent, undefined);
    assert.equal(enemy.statusLabel, "Bloodied");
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

describe("GM statblock structured Foundry IWR -> automatic damage engine", () => {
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

    // Immunity blocks poison completely
    const poisonRes = calculateIwrDamage({
      rawDamage: 12,
      damageType: "poison",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(poisonRes.immune, true);
    assert.equal(poisonRes.finalDamage, 0);

    // Resistance reduces slashing by 5
    const slashRes = calculateIwrDamage({
      rawDamage: 10,
      damageType: "slashing",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(slashRes.finalDamage, 5);

    // Exception bypasses physical resistance on bludgeoning
    const bludgeonRes = calculateIwrDamage({
      rawDamage: 10,
      damageType: "bludgeoning",
      immunities: tpl.immunities,
      resistances: tpl.resistances,
      weaknesses: tpl.weaknesses,
    });
    assert.equal(bludgeonRes.finalDamage, 10);

    // Weakness adds +5 on vitality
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

describe("2-way battle diff commands & serverTicksFrightened safety", () => {
  it("emits separate APPLY_HP_DELTA, SET_TEMP_HP, SET_CONDITION, REMOVE_CONDITION & TOGGLE_VISIBILITY", () => {
    const state: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "12",
      name: "Crypt Ambush",
      phase: "combat",
      round: 1,
      version: 3,
      currentCombatantId: "44",
      combatants: [
        {
          id: "44",
          kind: "creature",
          name: "Skeleton Guard",
          initiative: 15,
          hp: 20,
          hpMax: 20,
          tempHp: 0,
          ac: 16,
          conditions: { prone: null },
          hidden: true,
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
      combatants: prev.combatants.map((c) => ({
        ...c,
        currentHp: 13,
        tempHp: 4,
        isHiddenFromPlayers: false,
        activeConditions: connectorConditionsToEntries({
          frightened: 2,
          "shield raised": null,
        }),
      })),
    };

    const cmds = computeBattleDiffCommands(prev, next, "12");
    assert.deepEqual(
      cmds.map((c) => c.type),
      [
        "SET_TEMP_HP",
        "APPLY_HP_DELTA",
        "SET_CONDITION",
        "SET_CONDITION",
        "REMOVE_CONDITION",
        "TOGGLE_VISIBILITY",
      ]
    );
    assert.deepEqual(cmds[0], {
      type: "SET_TEMP_HP",
      fightId: "12",
      combatantId: "44",
      tempHp: 4,
    });
    assert.deepEqual(cmds[1], {
      type: "APPLY_HP_DELTA",
      fightId: "12",
      combatantId: "44",
      delta: -7,
    });
    assert.deepEqual(cmds[4], {
      type: "REMOVE_CONDITION",
      fightId: "12",
      combatantId: "44",
      name: "prone",
    });
    assert.deepEqual(cmds[5], {
      type: "TOGGLE_VISIBILITY",
      fightId: "12",
      combatantId: "44",
      hidden: false,
    });
    assert.deepEqual(entriesToConnectorConditions(next.combatants[0].activeConditions), {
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

  it("GM-only relay preserves Hub per-combatant hpView, revealName, revealAc, and omits title/enemy init", () => {
    const gmState: ConnectorFightState = {
      schema: CONNECTOR_SCHEMA,
      fightId: "77",
      name: "Secret Boss Lair",
      phase: "combat",
      round: 2,
      version: 11,
      currentCombatantId: "e-1",
      combatants: [
        {
          id: "pc-1",
          kind: "pc",
          name: "Valeros",
          initiative: 20,
          hp: 50,
          hpMax: 60,
          tempHp: 4,
          ac: 22,
          conditions: {},
          hidden: false,
          revealName: true,
          revealAc: true,
          hpView: "full",
          isDefeated: false,
        },
        {
          id: "e-1",
          kind: "creature",
          name: "Vampire Count",
          initiative: 22,
          hp: 40,
          hpMax: 100,
          ac: 27,
          conditions: { prone: null },
          hidden: false,
          revealName: false,
          revealAc: false,
          hpView: "words",
          isDefeated: false,
        },
        {
          id: "h-1",
          kind: "hazard",
          name: "Scythe Blade Trap",
          initiative: 18,
          hp: 30,
          hpMax: 30,
          ac: 24,
          conditions: {},
          hidden: false,
          revealName: false,
          revealAc: true,
          hpView: "none",
          isDefeated: false,
        },
      ],
    };

    const gmBattle = connectorStateToGmActiveBattle(gmState, {
      existingBattle: null,
      placements: {},
      characters: [],
      statblockTemplates: {},
      fightSessionId: "s-1",
    });
    assert.ok(gmBattle);

    const playerSnap = buildPlayerBattleSnapshot(gmBattle);
    assert.equal(playerSnap.name, undefined);

    const enemy = playerSnap.combatants[1];
    assert.equal(enemy.name, "Creature 1");
    assert.equal(enemy.initiative, null);
    assert.equal(enemy.ac, undefined);
    assert.equal(enemy.currentHp, undefined);
    assert.equal(enemy.hpPercent, undefined);
    assert.equal(enemy.statusLabel, "Bloodied");

    const hazard = playerSnap.combatants[2];
    assert.equal(hazard.name, "Hazard 1");
    assert.equal(hazard.ac, 24);
    assert.equal(hazard.statusLabel, undefined);
    assert.equal(hazard.currentHp, undefined);
  });
});
