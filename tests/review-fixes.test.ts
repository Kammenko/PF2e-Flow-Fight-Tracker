import test from "node:test";
import assert from "node:assert/strict";
import { parseImportedMonsterJson } from "../src/features/battle/monsterCatalog.ts";
import { parseCampaignBackup } from "../src/core/storage.ts";
import {
  applyBattleOutcomeToCombatants,
  sanitizeTokensForRealtime,
  chunkPayloadForRealtime,
  reassembleRealtimeChunks,
} from "../src/core/reviewFixHelpers.ts";
import type { BattleCombatant, TokenRef } from "../src/core/types.ts";

test("parseImportedMonsterJson does not turn null AC or null HP into 0/1 and parses flat JSON extras", () => {
  const raw = JSON.stringify({
    name: "Null Safe Fiend",
    level: 2,
    ac: { value: null },
    hp: { value: "" },
    immunities: ["fire"],
    resistances: ["cold 5"],
    weaknesses: ["good 5"],
    spellDc: 19,
    spells: [{ name: "Fear", rank: 1, usesPerDay: 2 }],
    abilities: [{ name: "Frightful Presence", actions: "Passive", description: "Aura 30 ft" }],
  });

  const parsed = parseImportedMonsterJson(raw);
  assert.equal(parsed.ac, 15);
  assert.equal(parsed.maxHp, 15);
  assert.deepEqual(parsed.immunities, ["fire"]);
  assert.deepEqual(parsed.resistances, ["cold 5"]);
  assert.deepEqual(parsed.weaknesses, ["good 5"]);
  assert.equal(parsed.spellDc, 19);
  assert.equal(parsed.spells?.[0]?.name, "Fear");
  assert.equal(parsed.abilities?.[0]?.name, "Frightful Presence");
});

test("parseCampaignBackup preserves FightSession targetConcealment", () => {
  const backup = parseCampaignBackup({
    schema: "pf2e-flow-campaign-backup/v1",
    exportedAt: "2026-12-18T00:00:00.000Z",
    characters: [],
    visualProfiles: [],
    assignments: [],
    customSpells: [],
    fightSessions: [
      {
        id: "s1",
        name: "Fog Fight",
        createdAt: 1,
        updatedAt: 1,
        targetConcealment: { "tok-1": "concealed", "tok-2": "hidden", "tok-bad": "bogus" },
        events: [],
      },
    ],
  });

  assert.deepEqual(backup.fightSessions[0].targetConcealment, {
    "tok-1": "concealed",
    "tok-2": "hidden",
  });
});

test("applyBattleOutcomeToCombatants ignores NaN damage and matches tokenId before single fallback name", () => {
  const combatants: BattleCombatant[] = [
    {
      id: "g1",
      side: "npc",
      name: "Goblin Warrior",
      linkedTokenId: "tok-1",
      initiative: 15,
      initiativeBonus: 2,
      ac: 16,
      maxHp: 6,
      currentHp: 6,
      activeConditions: [],
      isHiddenFromPlayers: false,
      isDefeated: false,
    },
    {
      id: "g2",
      side: "npc",
      name: "Goblin Warrior",
      linkedTokenId: "tok-2",
      initiative: 14,
      initiativeBonus: 2,
      ac: 16,
      maxHp: 6,
      currentHp: 6,
      activeConditions: [],
      isHiddenFromPlayers: false,
      isDefeated: false,
    },
  ];

  // Matching by tokenId hits ONLY tok-2 even though both share the exact same name
  const hitOne = applyBattleOutcomeToCombatants(combatants, {
    tokenId: "tok-2",
    targetName: "Goblin Warrior",
    damage: 4,
    conditions: ["Frightened 2"],
  });
  assert.equal(hitOne.matchedCombatant?.id, "g2");
  assert.equal(hitOne.combatants[0].currentHp, 6);
  assert.equal(hitOne.combatants[1].currentHp, 2);
  assert.deepEqual(hitOne.combatants[1].activeConditions, [
    { name: "Frightened", value: 2 },
  ]);

  // NaN damage must never corrupt HP to NaN
  const nanRes = applyBattleOutcomeToCombatants(combatants, {
    tokenId: "tok-1",
    damage: Number.NaN,
  });
  assert.equal(nanRes.combatants[0].currentHp, 6);
});

test("chunkPayloadForRealtime splits large payloads under maxBytes and reassembles cleanly", () => {
  const bigObj = { items: Array.from({ length: 50 }, (_, i) => `item-${i}-${"x".repeat(400)}`) };
  const chunks = chunkPayloadForRealtime("batch-1", bigObj, 5000);
  assert.ok(chunks.length > 1, "Expected multiple chunks");
  for (const ch of chunks) {
    assert.ok(JSON.stringify(ch).length <= 6000);
  }

  const buffer = new Map<string, string[]>();
  let assembled: unknown = null;
  for (const ch of chunks) {
    const maybe = reassembleRealtimeChunks(buffer, ch);
    if (maybe !== null) assembled = maybe;
  }
  assert.deepEqual(assembled, bigObj);
});

test("sanitizeTokensForRealtime strips oversized inline data URIs to stay well under Realtime limits", () => {
  const bigDataUri = "data:image/svg+xml;charset=utf-8," + "A".repeat(8000);
  const tokens: TokenRef[] = [
    {
      id: "t1",
      name: "Big Token",
      imageUrl: bigDataUri,
      visible: true,
      position: { x: 100, y: 100 },
      tokenSnapshot: {
        imageUrl: bigDataUri,
        gridSize: { width: 1, height: 1 },
      },
    },
  ];

  const cleaned = sanitizeTokensForRealtime(tokens);
  assert.equal(cleaned[0].imageUrl, undefined);
  assert.equal(cleaned[0].tokenSnapshot?.imageUrl, undefined);
  assert.equal(cleaned[0].name, "Big Token");
});
