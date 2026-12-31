import test from "node:test";
import assert from "node:assert/strict";
import { loadRawGameData, buildEffectiveGameData } from "../src/engine/data.mjs";
import { loadOracle } from "../oracle/oracle.mjs";

test("Bit 1: game_data.json & extended lounge goals", () => {
  const raw = loadRawGameData();
  assert.equal(raw.decks.length, 6);
  assert.equal(raw.hands.length, 9);
  assert.ok(raw.informants.length > 50);
  assert.ok(raw.seals.length > 10);

  const eff = buildEffectiveGameData(raw);
  assert.equal(eff.lounges.length, 1);
  assert.equal(eff.lounges[0].slug, "scarlet-depths");
  assert.equal(eff.lounges[0].goals.length, 80);
  assert.equal(eff.lounges[0].goals[0], 150);
  assert.equal(eff.lounges[0].goals[23], 460000);
  assert.equal(eff.lounges[0].goals[24], 690000);
});

test("Bit 1: verbatim Tooltip JS oracle loads and initializes a run", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());

  // SpGambitDuel exports: o=st, s=_t, n=pt, c=xt, r=K, a=G, i=Xe, t=Je
  const state = oracle.duel.o(eff, 123456, 0, "2026-12-29");
  assert.equal(state.phase, "play");
  assert.equal(state.b.plan.d, "lone-thorn");
  assert.equal(state.b.run.m, 15); // 5 base + 10 Lone Thorn
  assert.equal(state.b.run.h.length, 8);
  assert.equal(oracle.duel.c(eff, state), 150);
  assert.equal(oracle.duel.t, 8192);
});