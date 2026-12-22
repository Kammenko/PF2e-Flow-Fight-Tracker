import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBattleConsoleUrl,
  buildBattleRealtimeTopic,
  parseBattleConsoleLocation,
} from "../src/core/battleRealtimeBridge.ts";

test("buildBattleConsoleUrl places gm secret strictly in URL hash fragment", () => {
  const url = buildBattleConsoleUrl(
    "https://kammenko.github.io/PF2e-Flow-Fight-Tracker/",
    "room-abc-123",
    "deadbeef01234567"
  );
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("view"), "battle");
  assert.equal(parsed.searchParams.get("room"), "room-abc-123");
  assert.equal(parsed.searchParams.get("gm"), null);
  assert.equal(parsed.hash, "#gm=deadbeef01234567");
});

test("parseBattleConsoleLocation parses live OBR bridge params and standalone mode cleanly", () => {
  const live = parseBattleConsoleLocation({
    search: "?view=battle&room=room-xyz",
    hash: "#gm=secret999",
  });
  assert.equal(live.isBattleConsole, true);
  assert.equal(live.roomId, "room-xyz");
  assert.equal(live.secret, "secret999");

  const standalone = parseBattleConsoleLocation({
    search: "?view=battle",
    hash: "",
  });
  assert.equal(standalone.isBattleConsole, true);
  assert.equal(standalone.roomId, undefined);
  assert.equal(standalone.secret, undefined);

  const normal = parseBattleConsoleLocation({
    search: "",
    hash: "",
  });
  assert.equal(normal.isBattleConsole, false);
});

test("buildBattleRealtimeTopic scopes channel topic by roomId and secret", () => {
  const topic = buildBattleRealtimeTopic("room-42", "abc123def456");
  assert.equal(topic, "pf2e-battle:room-42:abc123def456");
});
