import { buildDeckIds, isFaceCard, parseCard, removeCardsOnce, stripInsignia } from "./cards.mjs";
import { EFFECT_EXTRA_PRICE, HAND_SLUGS, LIMITS, OFFER_RE, SHOP_CONSTANTS } from "./constants.mjs";
import {
  buildScoringContext,
  computeLimits,
  GROWING_INFORMANTS,
  ROUND_END_INFO_INFORMANTS,
} from "./informants.mjs";
import { findBestHandsByType } from "./scoring.mjs";

// C in gambit-run-html
export const SEALS = {
  empowerment: { n: 2, ins: "b" },
  ascension: { n: 2, ins: "s" },
  alchemy: { n: 1, ins: "w" },
  transformation: { n: 1, ins: "c" },
  disappearance: { n: 1, ins: "l" },
  offering: { n: 1, ins: "x" },
  chains: { n: 1, ins: "h" },
  opportunity: { n: 1, ins: "o" },
  deterrence: { n: 1, eff: "f" },
  affectation: { n: 1, eff: "u" },
  ingratiation: { n: 1, eff: "d" },
  "frost-over": { n: 3, suit: "n" },
  "spout-wings": { n: 3, suit: "f" },
  "verdant-growth": { n: 3, suit: "r" },
  "moonlight-fervour": { n: 3, suit: "m" },
  fission: { n: 1, is: "copy" },
  decay: { n: 2, is: "destroy" },
  "data-leak": { n: 0, is: "info" },
};

export const clampInt = (val, max) => Math.min(max, Math.max(0, Math.round(val)));

export function getLounge(gameData, run) {
  return gameData.lounges[run.g] ?? gameData.lounges[0];
}

export function getMaxInformantPlaces(gameData, plan, run) {
  const basePlaces = gameData.decks.find((d) => d.slug === plan.d)?.informants ?? 5;
  return computeLimits(plan, basePlaces, getLounge(gameData, run), run.e).places;
}

export function getRunLimits(gameData, state) {
  const basePlaces = gameData.decks.find((d) => d.slug === state.plan.d)?.informants ?? 5;
  return {
    ...computeLimits(state.plan, basePlaces, getLounge(gameData, state.run), state.run.e),
    places: getMaxInformantPlaces(gameData, state.plan, state.run),
  };
}

export function getRoundGoal(gameData, run) {
  return getLounge(gameData, run).goals[run.r - 1] ?? 0;
}

export function isRoundWon(gameData, run) {
  return run.y > 0 && run.y >= getRoundGoal(gameData, run);
}

export function remainingDeckIds(state) {
  return removeCardsOnce(buildDeckIds(state.plan.d, state.run.z), state.run.h, state.run.x);
}

export function informantSellPrice(gameData, slug, eff = "") {
  const base = gameData.informants.find((i) => i.slug === slug)?.price ?? 0;
  return Math.floor((base + (EFFECT_EXTRA_PRICE[eff] ?? 0)) / 2);
}

export function parseOffer(gameData, token) {
  const m = OFFER_RE.exec(token);
  if (!m?.[1]) return null;
  const k = m[1];
  const slug = m[2];
  const eff = k === "i" ? (m[3] ?? "") : "";
  const price =
    k === "l"
      ? gameData.hands.some((h) => h.slug === slug)
        ? 3
        : undefined
      : (k === "i" ? gameData.informants : gameData.seals).find((x) => x.slug === slug)?.price;
  if (price === undefined) return null;
  return { k, slug, eff, price: price + (EFFECT_EXTRA_PRICE[eff] ?? 0) };
}

export function growRunInformants(run, deltas) {
  const nextW = { ...run.w };
  for (const [slug, delta] of Object.entries(deltas)) {
    if (delta) {
      nextW[slug] = Math.round(((nextW[slug] ?? GROWING_INFORMANTS[slug].from) + delta) * 1e4) / 1e4;
    }
  }
  return Object.keys(nextW).length ? { ...run, w: nextW } : run;
}

export function collectGrowthDeltas(plan, eventAt, timesFn) {
  return Object.fromEntries(
    plan.i
      .filter((slug) => GROWING_INFORMANTS[slug]?.at === eventAt)
      .map((slug) => [slug, GROWING_INFORMANTS[slug].n * timesFn(slug)])
  );
}

export function appendMutation(mutations, op, cardId) {
  const opposite = (op === "+" ? "-" : "+") + cardId;
  const idx = mutations.indexOf(opposite);
  return idx >= 0 ? mutations.filter((_, i) => i !== idx) : [...mutations, op + cardId];
}

export function applyPlayToRun(gameData, state, scoredHand, old = false) {
  const { run, plan } = state;
  const playedIds = scoredHand.cards.map((c) => c.id);
  const storedIds = !old && plan.i.includes("devouring-crown") ? playedIds.map(stripInsignia) : playedIds;
  const ctx = buildScoringContext(gameData, plan, run);

  const nextRun = {
    ...run,
    y: clampInt(run.y + scoredHand.score, 1e15),
    p: clampInt(run.p - 1, LIMITS.plays),
    h: removeCardsOnce(run.h, playedIds),
    x: [...run.x, ...storedIds],
    k: scoredHand.type,
    j: storedIds,
  };

  const nextZ = playedIds.reduce(
    (acc, oldId, idx) =>
      storedIds[idx] === oldId ? acc : appendMutation(appendMutation(acc, "-", oldId), "+", storedIds[idx]),
    run.z ?? []
  );
  if (nextZ.length) nextRun.z = nextZ;
  else delete nextRun.z;

  return {
    plan,
    run: growRunInformants(
      nextRun,
      collectGrowthDeltas(plan, "hand", (slug) => GROWING_INFORMANTS[slug].times?.(scoredHand, ctx.rules) ?? 0)
    ),
  };
}

export function applyDiscardToRun(gameData, state, cardIds) {
  const { run, plan } = state;
  const rules = buildScoringContext(gameData, plan, run).rules;
  const faceCount = cardIds.filter((id) => isFaceCard(parseCard(id), rules)).length;
  const chronicleBonus =
    plan.i.includes("commoners-chronicle") && cardIds.filter((id) => parseCard(id).ins).length >= 2 ? 5 : 0;

  return {
    plan,
    run: growRunInformants(
      {
        ...run,
        q: clampInt(run.q - 1, LIMITS.discards),
        m: clampInt(run.m + chronicleBonus, LIMITS.info),
        h: removeCardsOnce(run.h, cardIds),
        x: [...run.x, ...cardIds],
      },
      collectGrowthDeltas(plan, "discard", () => faceCount)
    ),
  };
}

export function computeRoundRewards(gameData, state) {
  const { plan, run } = state;
  const wonInOnePlay = getRunLimits(gameData, state).plays - run.p <= 1;
  const bindCount = run.h.filter((id) => parseCard(id).ins === "h").length;

  return [
    { slug: "win", n: getLounge(gameData, run).win },
    { slug: "plays", n: run.p },
    plan.d === "flowing-source"
      ? { slug: "discards", n: run.q }
      : { slug: "bonus", n: Math.min(SHOP_CONSTANTS.bonus, Math.floor(run.m / SHOP_CONSTANTS.step)) },
    ...plan.i.filter((slug) => ROUND_END_INFO_INFORMANTS[slug]).map((slug) => ({ slug, n: ROUND_END_INFO_INFORMANTS[slug] })),
    ...(plan.i.includes("double-dealer") && !wonInOnePlay ? [{ slug: "double-dealer", n: 3 }] : []),
    ...(bindCount ? [{ slug: "bind", n: 3 * bindCount }] : []),
  ].filter((entry) => entry.n > 0);
}

export function settleRoundToShop(gameData, state) {
  const { plan, run } = state;
  const limits = getRunLimits(gameData, state);
  const wonInOnePlay = limits.plays - run.p <= 1;
  const rewardInfo = computeRoundRewards(gameData, state).reduce((acc, r) => acc + r.n, 0);

  return {
    plan,
    run: {
      ...growRunInformants(
        run,
        collectGrowthDeltas(plan, "won", (slug) => Number(slug === "austerity" ? run.q >= 3 : wonInOnePlay))
      ),
      m: clampInt(run.m + rewardInfo, LIMITS.info),
      r: Math.min(getLounge(gameData, run).goals.length, run.r + 1),
      y: 0,
      p: limits.plays,
      q: limits.discards,
      h: [],
      x: [],
      n: 0,
    },
  };
}

export function syncLimitsChange(state, oldLimits, newLimits) {
  const filterByOwned = (obj) =>
    obj && Object.fromEntries(Object.entries(obj).filter(([slug]) => state.plan.i.includes(slug)));
  const nextW = filterByOwned(state.run.w);
  const nextE = filterByOwned(state.run.e);

  const nextRun = {
    ...state.run,
    p: clampInt(state.run.p + newLimits.plays - oldLimits.plays, LIMITS.plays),
    q: clampInt(state.run.q + newLimits.discards - oldLimits.discards, LIMITS.discards),
  };
  if (nextW && Object.keys(nextW).length) nextRun.w = nextW;
  else delete nextRun.w;
  if (nextE && Object.keys(nextE).length) nextRun.e = nextE;
  else delete nextRun.e;

  return { plan: state.plan, run: nextRun };
}

export const getRefreshCost = (run) => SHOP_CONSTANTS.refresh + SHOP_CONSTANTS.up * run.n;

export function rerollShop({ plan, run }) {
  return {
    plan,
    run: growRunInformants(
      {
        ...run,
        m: clampInt(run.m - getRefreshCost(run), LIMITS.info),
        n: run.n + 1,
        o: ["", "", "", ""],
      },
      collectGrowthDeltas(plan, "refresh", () => 1)
    ),
  };
}

export function applyCardMutation(state, cardId, mutation) {
  const m = /^(A|K|Q|J|10|[2-9])([rmfn])([sbxcwlho])?([fud])?$/.exec(cardId);
  const newCardId = m[1] + (mutation.suit ?? m[2]) + (mutation.ins ?? m[3] ?? "") + (mutation.eff ?? m[4] ?? "");
  let nextZ = state.run.z ?? [];
  if (mutation.is !== "copy") nextZ = appendMutation(nextZ, "-", cardId);
  if (mutation.is !== "destroy") nextZ = appendMutation(nextZ, "+", mutation.is === "copy" ? cardId : newCardId);

  const updateHand = (hand) => {
    const idx = hand.indexOf(cardId);
    if (idx < 0) return hand;
    if (mutation.is === "destroy") return removeCardsOnce(hand, [cardId]);
    if (mutation.is === "copy") return [...hand, cardId];
    return hand.map((id, i) => (i === idx ? newCardId : id));
  };

  const nextRun = { ...state.run, h: updateHand(state.run.h) };
  if (nextZ.length) nextRun.z = nextZ;
  else delete nextRun.z;

  const isDestroy = mutation.is === "destroy";
  const wasFace = isFaceCard(parseCard(cardId), {
    all: false,
    four: false,
    gap: false,
    merge: false,
    faces: state.plan.i.includes("ensemble"),
  });

  return {
    plan: state.plan,
    run: isDestroy
      ? growRunInformants(nextRun, collectGrowthDeltas(state.plan, "gone", (slug) => (slug === "spy" ? Number(wasFace) : 1)))
      : mutation.is === "copy"
        ? growRunInformants(nextRun, collectGrowthDeltas(state.plan, "more", () => 1))
        : nextRun,
  };
}

export function consumeSeal(state, sealSlug) {
  const nextRun =
    SEALS[sealSlug]?.is === "info" ? { ...state.run, m: clampInt(state.run.m * 2, LIMITS.info) } : state.run;
  return {
    plan: { ...state.plan, s: state.plan.s.filter((s) => s !== sealSlug) },
    run: growRunInformants(nextRun, collectGrowthDeltas(state.plan, "seal", () => 1)),
  };
}

function bestHandEval(gameData, { plan, run, cards }) {
  return findBestHandsByType(buildScoringContext(gameData, plan, run), cards)[0];
}

function rewriteCardId(card, ins, eff, suit) {
  const m = /^(A|K|Q|J|10|[2-9])([rmfn])/.exec(card.id);
  return parseCard(m[1] + (suit || m[2]) + (ins || card.ins) + (eff || card.eff));
}

export function simulateSealOnCards(gameData, stateWithCards, sealSlug) {
  const seal = SEALS[sealSlug];
  if (!seal || seal.is === "destroy" || seal.is === "info") return stateWithCards.cards;
  const evalScore = (cards) => bestHandEval(gameData, { ...stateWithCards, cards })?.score ?? 0;

  if (seal.is === "copy") {
    return stateWithCards.cards
      .map((c) => [...stateWithCards.cards, c])
      .reduce((best, cand) => (evalScore(cand) > evalScore(best) ? cand : best), stateWithCards.cards);
  }

  if (seal.suit) {
    const rules = buildScoringContext(gameData, stateWithCards.plan, stateWithCards.run).rules;
    const candidates = stateWithCards.cards
      .filter((c) => c.n && !(c.s && (c.ins === "w" || c.s === seal.suit || (rules.merge && ((seal.suit === "r" || seal.suit === "m") ? "rm" : "nf").includes(c.s)))))
      .sort((a, b) => b.n - a.n);
    const applySuit = (chosen) =>
      stateWithCards.cards.map((c) => (chosen.includes(c) ? rewriteCardId(c, "", "", seal.suit) : c));
    const options = [
      candidates.slice(0, 1),
      candidates.slice(0, 2),
      candidates.slice(0, 3),
      bestHandEval(gameData, stateWithCards)?.on.filter((c) => candidates.includes(c)).slice(0, 3) ?? [],
    ];
    return options.map(applySuit).reduce((best, cand) => (evalScore(cand) > evalScore(best) ? cand : best), stateWithCards.cards);
  }

  let cur = stateWithCards.cards;
  const used = new Set();
  for (let step = 0; step < seal.n; step++) {
    let bestScore = evalScore(cur);
    let bestIdx = -1;
    let bestCards = cur;
    cur.forEach((c, idx) => {
      if (used.has(idx) || (seal.ins && c.ins) || (seal.eff && c.eff)) return;
      const cand = cur.map((x, i) => (i === idx ? rewriteCardId(x, seal.ins ?? "", seal.eff ?? "", "") : x));
      const sc = evalScore(cand);
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = idx;
        bestCards = cand;
      }
    });
    if (bestIdx < 0) break;
    used.add(bestIdx);
    cur = bestCards;
  }
  return cur;
}

export function simulateOffersPlan(gameData, stateWithCards, offers) {
  let plan = stateWithCards.plan;
  let run = stateWithCards.run;
  let cards = stateWithCards.cards;
  const gone = [];

  for (const offer of offers) {
    if (offer.k === "l") {
      const idx = HAND_SLUGS.indexOf(offer.slug);
      run = { ...run, v: run.v.map((lv, i) => (i === idx ? lv + 1 : lv)) };
    }
  }

  for (const offer of offers) {
    if (offer.k === "i" && !plan.i.includes(offer.slug)) {
      const nextE = offer.eff ? { ...run.e, [offer.slug]: offer.eff } : run.e;
      const nextPlan = { ...plan, i: [...plan.i, offer.slug] };
      run = { ...run, e: nextE };
      if (nextPlan.i.length <= getMaxInformantPlaces(gameData, nextPlan, run)) {
        plan = nextPlan;
        continue;
      }
      const bestReplace = plan.i
        .map((dropSlug) => ({
          slug: dropSlug,
          plan: { ...plan, i: nextPlan.i.filter((s) => s !== dropSlug) },
        }))
        .map((cand) => ({
          ...cand,
          score: bestHandEval(gameData, { plan: cand.plan, run, cards })?.score ?? 0,
        }))
        .sort((a, b) => b.score - a.score)[0];
      if (bestReplace) {
        plan = bestReplace.plan;
        gone.push(bestReplace.slug);
      }
    }
  }

  for (const offer of offers) {
    if (offer.k === "s") {
      cards = simulateSealOnCards(gameData, { plan, run, cards }, offer.slug);
    }
  }

  return { plan, run, cards, gone };
}

export function buyShopOffer(gameData, state, slotIdx, offer) {
  const nextRunBase = {
    ...state.run,
    m: clampInt(state.run.m - offer.price, LIMITS.info),
    o: state.run.o.map((tok, idx) => (idx === slotIdx ? "" : tok)),
  };

  if (offer.k === "l") {
    return {
      plan: state.plan,
      run: {
        ...nextRunBase,
        v: nextRunBase.v.map((lv, idx) => (HAND_SLUGS[idx] === offer.slug ? Math.min(30, lv + 1) : lv)),
      },
    };
  }

  if (offer.k === "s") {
    return {
      plan: {
        ...state.plan,
        s: [...state.plan.s.filter((s) => s !== offer.slug), offer.slug].slice(-2),
      },
      run: nextRunBase,
    };
  }

  const refCards = (nextRunBase.h.length ? nextRunBase.h : nextRunBase.j ?? []).map(parseCard);
  const sim = simulateOffersPlan(gameData, { plan: state.plan, run: nextRunBase, cards: refCards }, [offer]);
  const refund = sim.gone.reduce((acc, slug) => acc + informantSellPrice(gameData, slug, nextRunBase.e?.[slug]), 0);
  const nextE = { ...nextRunBase.e, ...(offer.eff ? { [offer.slug]: offer.eff } : {}) };
  const oldLimits = getRunLimits(gameData, state);
  const updated = {
    plan: { ...state.plan, i: [...sim.plan.i] },
    run: {
      ...nextRunBase,
      m: clampInt(state.run.m - offer.price + refund, LIMITS.info),
      e: nextE,
    },
  };
  return syncLimitsChange(updated, oldLimits, getRunLimits(gameData, updated));
}