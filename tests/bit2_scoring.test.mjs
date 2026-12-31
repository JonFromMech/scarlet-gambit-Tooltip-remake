import test from "node:test";
import assert from "node:assert/strict";
import { loadRawGameData, buildEffectiveGameData } from "../src/engine/data.mjs";
import { loadOracle } from "../oracle/oracle.mjs";
import { buildDeckIds, parseCard, stripInsignia } from "../src/engine/cards.mjs";
import { buildScoringContext, computeLimits, sortInformantOrder } from "../src/engine/informants.mjs";
import { findBestHandsByType, previewScore, scoreHand } from "../src/engine/scoring.mjs";
import { HAND_SLUGS } from "../src/engine/constants.mjs";

function makeRng(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x ^ (x >>> 15), 0x85ebca6b) + 0x9e3779b9) >>> 0;
    return x / 4294967296;
  };
}

function pickMany(rng, arr, count) {
  const pool = [...arr];
  const out = [];
  while (out.length < count && pool.length) {
    const idx = Math.floor(rng() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

test("Bit 2: parseCard, stripInsignia & buildDeckIds match Oracle 1:1", async () => {
  const oracle = await loadOracle();
  const raw = loadRawGameData();

  const sampleIds = [
    "Ar", "10mf", "Kns", "Qfb", "Jrx", "9mc", "8nw", "7fl", "6rh", "5mo",
    "2rud", "3nbf", "Axx", "Krcf", "10ncd",
  ];
  for (const id of sampleIds) {
    if (!/^(A|K|Q|J|10|[2-9])([rmfn])([sbxcwlho])?([fud])?$/.test(id)) continue;
    assert.deepEqual(parseCard(id), oracle.runHtml.K(id), `parseCard(${id})`);
  }

  // Test stripInsignia via devouring-crown context behavior and direct token forms
  assert.equal(stripInsignia("Ars"), "Ar");
  assert.equal(stripInsignia("10mc"), "10m");
  assert.equal(stripInsignia("Qnfud"), "Qnfud");
  assert.equal(stripInsignia("Knxf"), "Knf");

  for (const deck of raw.decks) {
    assert.deepEqual(buildDeckIds(deck.slug), oracle.runHtml.q(deck.slug), `deck ${deck.slug}`);
    const muts = ["-Ar", "+Ars", "-10m", "+9mc"];
    assert.deepEqual(buildDeckIds(deck.slug, muts), oracle.runHtml.q(deck.slug, muts), `deck+muts ${deck.slug}`);
  }
});

test("Bit 2: previewScore & computeLimits & sortInformantOrder match Oracle 1:1", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());

  for (const handDef of eff.hands) {
    for (const lv of [1, 3, 12, 30]) {
      const tokens = ["A", "Ks", "Qb", "Jx", "10cfd"];
      assert.deepEqual(previewScore(handDef, lv, tokens), oracle.math.c(handDef, lv, tokens));
    }
  }

  const informantSlugs = eff.informants.map((i) => i.slug);
  const rng = makeRng(4242);
  for (let i = 0; i < 50; i++) {
    const deck = eff.decks[i % eff.decks.length];
    const infs = pickMany(rng, informantSlugs, i % 7);
    const effMap = {};
    for (const slug of infs) {
      const r = rng();
      if (r < 0.2) effMap[slug] = "f";
      else if (r < 0.4) effMap[slug] = "u";
      else if (r < 0.6) effMap[slug] = "d";
      else if (r < 0.75) effMap[slug] = "v";
    }
    const plan = { d: deck.slug, i: infs, s: [] };
    assert.deepEqual(
      sortInformantOrder(infs, effMap),
      oracle.runHtml.W(infs, effMap),
      `sortInformantOrder iter ${i}`
    );
    assert.deepEqual(
      computeLimits(plan, deck.informants, eff.lounges[0], effMap),
      oracle.runHtml.J(plan, deck.informants, eff.lounges[0], effMap),
      `computeLimits iter ${i}`
    );
  }
});

test("Bit 2: scoreHand & findBestHandsByType match Oracle 1:1 across 200 random scenarios", async () => {
  const oracle = await loadOracle();
  const eff = buildEffectiveGameData(loadRawGameData());
  const rng = makeRng(20261229);

  const informantSlugs = eff.informants.map((i) => i.slug);
  const insignias = ["", "", "", "s", "b", "x", "c", "w", "l", "h", "o"];
  const cardEffects = ["", "", "", "f", "u", "d"];
  const infEffects = ["", "", "f", "u", "d", "v"];
  const baseRanks = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"];
  const baseSuits = ["r", "m", "f", "n"];

  const makeCardId = () => {
    const r = baseRanks[Math.floor(rng() * baseRanks.length)];
    const s = baseSuits[Math.floor(rng() * baseSuits.length)];
    const ins = insignias[Math.floor(rng() * insignias.length)];
    const ef = cardEffects[Math.floor(rng() * cardEffects.length)];
    return r + s + ins + ef;
  };

  for (let i = 0; i < 200; i++) {
    const deck = eff.decks[Math.floor(rng() * eff.decks.length)];
    const infCount = Math.floor(rng() * 7);
    const infs = pickMany(rng, informantSlugs, infCount);
    // Explicitly test devouring-crown, radiatio, clemency, leap-of-faith, alliance, ensemble regularly
    if (i % 10 === 0 && !infs.includes("devouring-crown")) infs[0] = "devouring-crown";
    if (i % 11 === 0 && !infs.includes("clemency")) infs.push("clemency");
    if (i % 12 === 0 && !infs.includes("leap-of-faith")) infs.push("leap-of-faith");
    if (i % 13 === 0 && !infs.includes("alliance")) infs.push("alliance");
    if (i % 14 === 0 && !infs.includes("radiatio")) infs.push("radiatio");
    if (i % 15 === 0 && !infs.includes("ensemble")) infs.push("ensemble");

    const eMap = {};
    const wMap = {};
    for (const slug of infs) {
      const ef = infEffects[Math.floor(rng() * infEffects.length)];
      if (ef) eMap[slug] = ef;
      if (rng() < 0.4) wMap[slug] = Math.floor(rng() * 5) * 10;
    }

    const plan = { d: deck.slug, i: [...new Set(infs)], s: [] };
    const muts = rng() < 0.5 ? ["-Ar", "+9mc", "+Krf"] : [];
    const run = {
      g: 0,
      r: 1 + Math.floor(rng() * 24),
      m: Math.floor(rng() * 50),
      p: 1 + Math.floor(rng() * 4),
      q: Math.floor(rng() * 5),
      y: 0,
      h: Array.from({ length: 8 }, makeCardId),
      x: [],
      v: HAND_SLUGS.map(() => 1 + Math.floor(rng() * 6)),
      o: ["", "", "", ""],
      n: Math.floor(rng() * 4),
      e: eMap,
      w: wMap,
      z: muts,
    };

    const myCtx = buildScoringContext(eff, plan, run, false);
    const orCtx = oracle.runHtml.Z(eff.hands, plan, run, false);

    // 1. Direct play subset (1..5 cards)
    const playCount = 1 + Math.floor(rng() * 5);
    const playedIds = run.h.slice(0, playCount);
    const heldIds = run.h.slice(playCount);

    const myScored = scoreHand(myCtx, playedIds.map(parseCard), heldIds.map(parseCard));
    const orScored = oracle.runHtml.X(orCtx, playedIds.map(oracle.runHtml.K), heldIds.map(oracle.runHtml.K));

    assert.equal(myScored.type, orScored.type, `iter ${i} type`);
    assert.equal(myScored.c, orScored.c, `iter ${i} chips`);
    assert.equal(myScored.i, orScored.i, `iter ${i} integrity`);
    assert.equal(myScored.score, orScored.score, `iter ${i} score`);
    assert.deepEqual(
      myScored.on.map((c) => c.id),
      orScored.on.map((c) => c.id),
      `iter ${i} on order`
    );
    assert.deepEqual(myScored.by, orScored.by, `iter ${i} by breakdown`);

    // 2. Full 8-card best-hand-per-type search (every 4th iteration to keep suite fast)
    if (i % 4 === 0) {
      const myBest = findBestHandsByType(myCtx, run.h.map(parseCard));
      const orBest = oracle.runHtml.G(orCtx, run.h.map(oracle.runHtml.K));
      assert.equal(myBest.length, orBest.length, `iter ${i} best count`);
      for (let j = 0; j < myBest.length; j++) {
        assert.equal(myBest[j].type, orBest[j].type, `iter ${i} best[${j}].type`);
        assert.equal(myBest[j].score, orBest[j].score, `iter ${i} best[${j}].score`);
        assert.deepEqual(
          myBest[j].cards.map((c) => c.id),
          orBest[j].cards.map((c) => c.id),
          `iter ${i} best[${j}].cards`
        );
      }
    }
  }
});