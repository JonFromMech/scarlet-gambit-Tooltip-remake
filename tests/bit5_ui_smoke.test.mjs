import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { loadRawGameData, buildEffectiveGameData } from "../src/engine/data.mjs";
import { createRun, encodeAction, encodeIndexMask, stepRun } from "../src/engine/run.mjs";
import { resolveKeyAction } from "../src/ui/keybindings.mjs";
import {
  renderEndScreen,
  renderHandsModal,
  renderShopScreen,
  renderStartScreen,
  renderTableScreen,
} from "../src/ui/render.mjs";
import { createStaticServer } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("Bit 5: UI renderers produce valid Start, Table, Shop, End, and Hands HTML", () => {
  const eff = buildEffectiveGameData(loadRawGameData());
  const startHtml = renderStartScreen(eff, {
    selectedDeck: 0,
    bestScore: 12345,
    hasSaved: true,
    hasBeyond: false,
    savedDeckIdx: 0,
  });
  assert.match(startHtml, /Lone Thorn/);
  assert.match(startHtml, /Resume saved run/);

  let state = createRun(eff, 111222, 0, "2026-12-29");
  const tableHtml = renderTableScreen(eff, state, {
    sortBy: "rank",
    selected: new Set([0, 1]),
    tip: null,
    soundOn: true,
  });
  assert.match(tableHtml, /Round 1\/24/);
  assert.match(tableHtml, /Play \(4\)/);

  // Play hands until shop
  for (let i = 0; i < 4 && state.phase === "play"; i++) {
    state = stepRun(eff, state, encodeAction(0, encodeIndexMask([0, 1, 2, 3, 4])));
  }
  assert.equal(state.phase, "shop");
  const shopHtml = renderShopScreen(eff, state, { sortBy: "rank", selected: new Set(), tip: null, soundOn: true });
  assert.match(shopHtml, /Table Service/);
  assert.match(shopHtml, /Next round/);

  const handsHtml = renderHandsModal(eff, state);
  assert.match(handsHtml, /Straight Flush/);

  const endHtml = renderEndScreen(eff, { ...state, phase: "over", done: true }, { isRecord: true, was: 100 });
  assert.match(endHtml, /You beat Red Rose!/);
  assert.match(endHtml, /Go on for fun/);

  assert.equal(resolveKeyAction("KeyF"), "play");
  assert.equal(resolveKeyAction("Enter"), "play");
  assert.equal(resolveKeyAction("KeyD"), "throw");
  assert.equal(resolveKeyAction("Backspace"), "throw");
  assert.equal(resolveKeyAction("Digit1"), "c1");
  assert.equal(resolveKeyAction("Numpad9"), "c9");
});

test("Bit 5: Local HTTP server serves index, game_data.json, CSS, and browser ESM cleanly", async () => {
  const server = createStaticServer(ROOT);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    for (const [path, expectedMime] of [
      ["/", "text/html"],
      ["/data/game_data.json", "application/json"],
      ["/src/ui/styles.css", "text/css"],
      ["/src/ui/app.mjs", "application/javascript"],
      ["/src/engine/lounge.mjs", "application/javascript"],
    ]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, `${path} status`);
      assert.ok(res.headers.get("content-type").includes(expectedMime), `${path} mime`);
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});