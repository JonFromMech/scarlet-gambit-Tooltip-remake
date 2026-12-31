import test from "node:test";
import assert from "node:assert/strict";
import { loadRawGameData, buildEffectiveGameData } from "../src/engine/data.mjs";
import { loadOracle } from "../oracle/oracle.mjs";
import { evaluateShopOffers, sortHandIndices } from "../src/engine/advisor.mjs";
import { parseCard } from "../src/engine/cards.mjs";
import { parseOffer } from "../src/engine/shop.mjs";
import { createRun, encodeAction, encodeIndexMask, stepRun } from "../src/engine/run.mjs";
import { parseShareCode, serializeShareCode, validateRunData } from "../src/engine/validation.mjs";
import {
  loadActiveRuns,
  loadStats,
  recordFinishedFreeRun,
  saveActiveRun,
  startOrResumeBeyondRun,
  startOrResumeFreeRun,
} from "../src/engine/storage.mjs";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("Bit 4: evaluateShopOffers matches Oracle ve 1:1 across shop states", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());

  for (let i = 0; i < 30; i++) {
    let state = createRun(eff, 50000 + i * 97, i % eff.decks.length, "2026-12-29");
    // Step into shop by playing highest-scoring hands
    for (let t = 0; t < 5 && state.phase === "play"; t++) {
      state = stepRun(eff, state, encodeAction(0, encodeIndexMask([0, 1, 2, 3, 4])));
    }
    if (state.phase !== "shop") continue;

    const refHand = ["Ars", "Am", "Krb", "Km", "Qf", "10n", "9r", "8m"];
    const myOffers = state.b.run.o.map((tok) => parseOffer(eff, tok));
    const orOffers = state.b.run.o.map((tok) => oracle.runHtml.V(eff, tok));

    const myEval = evaluateShopOffers(
      eff,
      { plan: state.b.plan, run: state.b.run, cards: refHand.map(parseCard) },
      myOffers
    );
    const orEval = oracle.runHtml.z(
      eff,
      { plan: state.b.plan, run: state.b.run, cards: refHand.map(oracle.runHtml.K) },
      orOffers
    );

    assert.equal(myEval.after, orEval.after, `iter ${i} after`);
    assert.equal(myEval.cost, orEval.cost, `iter ${i} cost`);
    assert.deepEqual(myEval.picks, orEval.picks, `iter ${i} picks`);
    assert.deepEqual(
      myEval.all.map((r) => [r.at, r.score, r.pick, r.dear, r.gone]),
      orEval.all.map((r) => [r.at, r.score, r.pick, r.dear, r.gone]),
      `iter ${i} rows`
    );
  }
});

test("Bit 4: sortHandIndices & gambit-math validation/share serialization", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());

  const hand = ["3n", "Ar", "9mc", "Kf", "10r", "Am", "2f", "Kn"];
  const byRank = sortHandIndices(hand, "rank").map((i) => hand[i]);
  const bySuit = sortHandIndices(hand, "suit").map((i) => hand[i]);

  assert.deepEqual(byRank, ["Ar", "Am", "Kf", "Kn", "10r", "3n", "2f", "9mc"]);
  assert.deepEqual(bySuit, ["Ar", "10r", "Am", "9mc", "Kf", "2f", "Kn", "3n"]);

  const state = createRun(eff, 12345, 0, "2026-12-29");
  assert.equal(validateRunData(state.b.run), true);

  const plan = { d: "lone-thorn", i: ["pair-crown", "family-ties"], s: ["alchemy"], h: "one-pair", lv: 4, c: ["As", "Ab"] };
  const code = serializeShareCode(plan);
  assert.equal(code, oracle.math.i(plan));

  const validSlugs = {
    decks: eff.decks.map((d) => d.slug),
    informants: eff.informants.map((i) => i.slug),
    seals: eff.seals.map((s) => s.slug),
  };
  assert.deepEqual(parseShareCode(code, validSlugs), oracle.math.r(code, validSlugs));
});

test("Bit 4: Free Table persistence, resume replay, record tracking & beyond round 24", () => {
  const eff = buildEffectiveGameData(loadRawGameData());
  const storage = makeMemoryStorage();

  // Start fresh run on deck 2 (The Crownless)
  const started = startOrResumeFreeRun(eff, 2, { storage, seed: 44444, nowMs: Date.parse("2026-12-29T12:00:00Z") });
  assert.equal(started.resumed, false);
  assert.equal(started.state.b.plan.d, "the-crownless");

  // Play 1 hand and persist trail
  const act = encodeAction(0, encodeIndexMask([0, 1, 2, 3, 4]));
  const nextState = stepRun(eff, started.state, act);
  started.meta.trail.push(act);
  started.meta.ms = 1234;
  saveActiveRun(started.meta, nextState.phase !== "over", storage);

  // Resume from storage and verify identical state
  const resumed = startOrResumeFreeRun(eff, 0, { storage });
  assert.equal(resumed.resumed, true);
  assert.deepEqual(resumed.state, nextState);

  // Record finished score
  const rec1 = recordFinishedFreeRun(4200, storage);
  assert.equal(rec1.isRecord, true);
  assert.equal(rec1.best, 4200);
  const rec2 = recordFinishedFreeRun(3100, storage);
  assert.equal(rec2.isRecord, false);
  assert.equal(loadStats(storage).best.endless, 4200);

  // Start endless continuation from a completed round-24 run
  const doneState = { ...nextState, phase: "over", done: true, b: { ...nextState.b, run: { ...nextState.b.run, r: 24 } } };
  const beyond = startOrResumeBeyondRun(eff, doneState, started.meta, { storage, seed: 55555 });
  assert.equal(beyond.resumed, false);
  assert.equal(beyond.state.phase, "shop");
  assert.ok(loadActiveRuns(storage).beyond);
  const beyondResumed = startOrResumeBeyondRun(eff, null, null, { storage });
  assert.equal(beyondResumed.resumed, true);
  assert.deepEqual(beyondResumed.state, beyond.state);
});