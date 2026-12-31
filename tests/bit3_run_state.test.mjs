import test from "node:test";
import assert from "node:assert/strict";
import { loadRawGameData, buildEffectiveGameData } from "../src/engine/data.mjs";
import { loadOracle } from "../oracle/oracle.mjs";
import { prng } from "../src/engine/rng.mjs";
import {
  canBuyReason,
  createEndlessContinuation,
  createRun,
  encodeAction,
  encodeIndexMask,
  evalHandInState,
  findBestHandsByType,
  getRoundGoal,
  stepRun,
} from "../src/engine/run.mjs";
import { buildScoringContext } from "../src/engine/informants.mjs";
import { parseCard } from "../src/engine/cards.mjs";
import { getRefreshCost, parseOffer, SEALS } from "../src/engine/shop.mjs";

function assertSameState(mine, theirs, label) {
  assert.deepEqual(mine, theirs, `State mismatch at ${label}`);
}

test("Bit 3: prng matches Oracle K 1:1 across 32-bit and >32-bit seeds", async () => {
  const oracle = await loadOracle();
  const seeds = [0, 1, 7, 123456789, 0xffffffff, 0x123456789abc];
  for (const seed of seeds) {
    for (let step = 0; step < 25; step++) {
      assert.equal(prng(seed, step, step * 3, 17), oracle.duel.r(seed, step, step * 3, 17));
    }
  }
});

test("Bit 3: Full multi-round deterministic differential replay across all 6 decks", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());

  for (let deckIdx = 0; deckIdx < eff.decks.length; deckIdx++) {
    const seed = 900001 + deckIdx * 7919;
    let my = createRun(eff, seed, deckIdx, "2026-12-29");
    let or = oracle.duel.o(eff, seed, deckIdx, "2026-12-29");
    assertSameState(my, or, `deck ${deckIdx} init`);

    for (let turn = 0; turn < 120 && my.phase !== "over"; turn++) {
      let action = null;

      if (my.phase === "play") {
        // Use any held seal occasionally to test seal consumption + card mutations
        if (my.b.plan.s.length > 0 && my.b.run.h.length >= 2) {
          const sealSlug = my.b.plan.s[0];
          const seal = SEALS[sealSlug];
          if (seal.is === "info") {
            action = encodeAction(3, 0);
          } else if (seal.is !== "copy" || my.b.run.h.length < 13) {
            const count = Math.min(seal.n, my.b.run.h.length);
            action = encodeAction(3, encodeIndexMask(Array.from({ length: count }, (_, i) => i)));
          }
        }

        if (action === null) {
          const ctx = buildScoringContext(eff, my.b.plan, my.b.run, my.old);
          const best = findBestHandsByType(ctx, my.b.run.h.map(parseCard))[0];
          const playedIndices = best.cards.map((c) => my.b.run.h.indexOf(c.id));
          // Verify evalHandInState matches oracle.duel.n
          assert.deepEqual(
            evalHandInState(eff, my, playedIndices),
            oracle.duel.n(eff, or, playedIndices),
            `deck ${deckIdx} turn ${turn} evalHandInState`
          );

          const remaining = getRoundGoal(eff, my.b.run) - my.b.run.y;
          if (my.b.run.q > 0 && best.score * my.b.run.p < remaining && my.b.run.h.length > playedIndices.length) {
            const discardIndices = my.b.run.h
              .map((_, idx) => idx)
              .filter((idx) => !playedIndices.includes(idx))
              .slice(0, 5);
            action = encodeAction(1, encodeIndexMask(discardIndices));
          } else {
            action = encodeAction(0, encodeIndexMask(playedIndices));
          }
        }
      } else if (my.phase === "shop") {
        // Test buying affordable items, rerolling once if rich, selling if full, else next round
        let bought = false;
        for (let slot = 0; slot < 4; slot++) {
          const offer = parseOffer(eff, my.b.run.o[slot]);
          if (offer && !canBuyReason(eff, my, offer)) {
            action = encodeAction(2, slot);
            bought = true;
            break;
          }
        }
        if (!bought && my.b.plan.i.length >= 2 && my.b.run.m < 3 && turn % 5 === 0) {
          action = encodeAction(2, 16); // test sell informant
        } else if (!bought && my.b.run.n === 0 && my.b.run.m >= getRefreshCost(my.b.run) + 4) {
          action = encodeAction(2, 4); // test reroll
        } else if (!bought) {
          action = encodeAction(2, 5); // next round
        }
      }

      my = stepRun(eff, my, action);
      or = oracle.duel.s(eff, or, action);
      assertSameState(my, or, `deck ${deckIdx} turn ${turn} action ${action}`);
    }
  }
});

test("Bit 3: Round 24 victory, devouring-crown stripping, and endless continuation match Oracle", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());

  let my = createRun(eff, 777777, 0, "2026-12-29");
  let or = oracle.duel.o(eff, 777777, 0, "2026-12-29");

  // Setup a synthetic round-24 state with devouring-crown, ouroboros-crown, favoured-crown, chaos-summoner & seals
  const patchState = (s) => ({
    ...s,
    pairs: 3,
    b: {
      ...s.b,
      plan: {
        d: "lone-thorn",
        i: ["devouring-crown", "ouroboros-crown", "favoured-crown", "chaos-summoner"],
        s: ["data-leak", "offering"],
      },
      run: {
        ...s.b.run,
        r: 24,
        y: 459900,
        m: 20,
        h: ["Ars", "Amx", "Krb", "Kmc", "9fl", "8nh", "7ro", "6mw"],
        v: s.b.run.v.map(() => 10),
      },
    },
  });

  my = patchState(my);
  or = patchState(or);

  // Use data-leak seal (doubles info 20 -> 40)
  const actLeak = encodeAction(3, 0);
  my = stepRun(eff, my, actLeak);
  or = oracle.duel.s(eff, or, actLeak);
  assertSameState(my, or, "data-leak");
  assert.equal(my.b.run.m, 40);

  // Play Two Pair (Ars, Amx, Krb, Kmc) -> triggers devouring-crown permanent insignia strip into run.z,
  // ouroboros-crown +2 discards, favoured-crown level up, AND round 24 win (done: true, phase: "over")!
  const actPlay = encodeAction(0, encodeIndexMask([0, 1, 2, 3]));
  my = stepRun(eff, my, actPlay);
  or = oracle.duel.s(eff, or, actPlay);
  assertSameState(my, or, "round 24 win");
  assert.equal(my.phase, "over");
  assert.equal(my.done, true);
  assert.ok(my.b.run.z.includes("-Ars") && my.b.run.z.includes("+Ar"));

  // Endless continuation past round 24
  const cont = createEndlessContinuation(eff, my, 888888);
  assert.equal(cont.phase, "shop");
  assert.equal(cont.b.run.r, 25);
  assert.equal(getRoundGoal(eff, cont.b.run), 690000);
  assert.equal(cont.b.run.o.length, 4);
});