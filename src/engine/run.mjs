import { buildDeckIds, cardOrderIndex, parseCard } from "./cards.mjs";
import { ACTION_STRIDE, HAND_SLUGS, MAX_TOTAL_SCORE, RANK_ORDER, SUIT_ORDER } from "./constants.mjs";
import { buildScoringContext, NON_NUMERIC_INFORMANTS } from "./informants.mjs";
import { prng } from "./rng.mjs";
import { findBestHandsByType, scoreHand } from "./scoring.mjs";
import {
  applyCardMutation,
  applyDiscardToRun,
  applyPlayToRun,
  buyShopOffer,
  computeRoundRewards,
  consumeSeal,
  getMaxInformantPlaces,
  getRefreshCost,
  getRoundGoal,
  getRunLimits,
  informantSellPrice,
  isRoundWon,
  parseOffer,
  rerollShop,
  SEALS,
  settleRoundToShop,
  syncLimitsChange,
} from "./shop.mjs";

export const SHOP_EXCLUDED_INFORMANTS = new Set([
  ...[...NON_NUMERIC_INFORMANTS].filter(
    (s) =>
      !new Set([
        "silverium-insight",
        "commoners-chronicle",
        "ouroboros-crown",
        "favoured-crown",
        "chaos-summoner",
      ]).has(s)
  ),
  "speculator",
  "collector",
]);

export const SHOP_EXCLUDED_SEALS = new Set(["opportunity"]);

const RARITY_WEIGHTS = [0, 128, 57, 71, 89];
const EFFECT_WEIGHTS = [
  ["", 8130],
  ["f", 800],
  ["u", 560],
  ["d", 300],
  ["v", 210],
];

export const encodeAction = (group, payload = 0) => group * ACTION_STRIDE + payload;
export const encodeIndexMask = (indices) => indices.reduce((mask, idx) => mask | (1 << idx), 0);
export function decodeIndexMask(mask, handLen) {
  if (mask >> handLen) return null;
  const indices = [];
  for (let i = 0; i < handLen; i++) {
    if (mask & (1 << i)) indices.push(i);
  }
  return indices;
}

function weightedPick(entries, rand01) {
  let rem = rand01 * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [item, w] of entries) {
    rem -= w;
    if (rem < 0) return item;
  }
  return entries.at(-1)?.[0];
}

const sealWeight = (idx, weights) => (idx === 3 ? weights[1] : idx === 17 ? weights[2] : idx === 15 ? 0 : weights[0]);

export function generateShopOffers(gameData, tableState) {
  const { plan, run } = tableState.b;
  const picked = [];
  const roll = (slot, sub = 0) => prng(tableState.seed, 2, run.r, run.n, slot, sub);
  const sealEntries = (weights) =>
    gameData.seals.map((s, idx) => [
      `s.${s.slug}`,
      SHOP_EXCLUDED_SEALS.has(s.slug) || plan.s.includes(s.slug) ? 0 : sealWeight(idx, weights),
    ]);
  const drinkEntries = (w) => HAND_SLUGS.map((slug) => [`l.${slug}`, w]);
  const filterPool = (entries) =>
    entries.filter(([tok, w]) => w > 0 && !picked.some((p) => p.split(":")[0] === tok));

  for (const slot of [0, 1]) {
    const choice = weightedPick(
      filterPool([
        ...gameData.informants.map((inf) => [
          `i.${inf.slug}`,
          SHOP_EXCLUDED_INFORMANTS.has(inf.slug) || plan.i.includes(inf.slug) ? 0 : RARITY_WEIGHTS[inf.rarity],
        ]),
        ...drinkEntries(159),
        ...sealEntries([83, 72, 114]),
      ]),
      roll(slot)
    );
    const eff = choice[0] === "i" ? weightedPick(EFFECT_WEIGHTS, roll(slot, 1)) : "";
    picked.push(eff ? `${choice}:${eff}` : choice);
  }

  picked.push(weightedPick(filterPool(drinkEntries(1)), roll(2)));
  picked.push(weightedPick(filterPool(sealEntries([580, 500, 800])), roll(3)));
  return picked;
}

export function populateShopOffers(gameData, tableState) {
  return {
    ...tableState,
    b: {
      ...tableState.b,
      run: { ...tableState.b.run, o: generateShopOffers(gameData, tableState) },
    },
  };
}

export function shuffleDeck(seed, bState) {
  const counts = new Map();
  return buildDeckIds(bState.plan.d, bState.run.z)
    .map((id) => {
      const ord = cardOrderIndex(id);
      const dup = counts.get(ord) ?? 0;
      counts.set(ord, dup + 1);
      return { id, at: prng(seed, 1, bState.run.r, ord, dup) };
    })
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.id);
}

export function drawToHand(gameData, tableState) {
  const hand = tableState.b.run.h;
  const need = Math.max(0, Math.min(13, getRunLimits(gameData, tableState.b).hand) - hand.length);
  if (!need || !tableState.pile.length) return tableState;
  return {
    ...tableState,
    b: {
      ...tableState.b,
      run: { ...tableState.b.run, h: [...hand, ...tableState.pile.slice(0, need)] },
    },
    pile: tableState.pile.slice(need),
  };
}

export function startRound(gameData, tableState) {
  let bState = tableState.b;
  if (bState.plan.i.includes("chaos-summoner")) {
    const idx = Math.floor(prng(tableState.seed, 5, bState.run.r) * 52);
    bState = applyCardMutation(bState, `${RANK_ORDER[idx >> 2]}${SUIT_ORDER[idx & 3]}c`, { is: "copy" });
  }
  return drawToHand(gameData, {
    ...tableState,
    b: bState,
    pile: shuffleDeck(tableState.seed, bState),
    phase: "play",
    won: [],
    marks: 0,
  });
}

export function createRun(gameData, seed, deckIndex, dayOrOld) {
  const pickedIdx = deckIndex ?? Math.floor(prng(seed, 0) * gameData.decks.length);
  const deck = gameData.decks[pickedIdx];
  const basePlan = { d: deck.slug, i: [], s: [], h: "one-pair", lv: 1, c: [] };
  const baseRun = {
    g: 0,
    r: 1,
    m: 5 + (deck.slug === "lone-thorn" ? 10 : 0),
    p: 4,
    q: 4,
    y: 0,
    h: [],
    x: [],
    v: HAND_SLUGS.map(() => 1),
    o: ["", "", "", ""],
    n: 0,
  };
  const limits = getRunLimits(gameData, { plan: basePlan, run: baseRun });
  const initialB = { plan: basePlan, run: { ...baseRun, p: limits.plays, q: limits.discards } };
  const old = Boolean(dayOrOld) && dayOrOld < "2026-12-24";

  return startRound(gameData, {
    seed,
    b: initialB,
    pile: [],
    phase: "play",
    total: 0,
    hands: 0,
    best: null,
    won: [],
    marks: 0,
    pairs: 0,
    ...(old ? { old: true } : {}),
  });
}

export function createEndlessContinuation(gameData, tableState, newSeed) {
  const { done: _done, ...rest } = tableState;
  return populateShopOffers(gameData, { ...rest, seed: newSeed, phase: "shop" });
}

export function evalHandInState(gameData, tableState, indices) {
  const handIds = tableState.b.run.h;
  const ctx = buildScoringContext(gameData, tableState.b.plan, tableState.b.run, tableState.old);
  return scoreHand(
    ctx,
    indices.map((i) => parseCard(handIds[i])),
    handIds.filter((_, i) => !indices.includes(i)).map(parseCard)
  );
}

export function canBuyReason(gameData, tableState, offer) {
  if (!offer) return "gone";
  const { plan, run } = tableState.b;
  if (offer.price > run.m) return "dear";
  if (offer.k === "s") return plan.s.includes(offer.slug) ? "own" : plan.s.length >= 2 ? "full" : "";
  if (offer.k === "l") return "";
  if (plan.i.includes(offer.slug)) return "own";
  const nextInf = [...plan.i, offer.slug];
  const nextEff = offer.eff ? { ...run.e, [offer.slug]: offer.eff } : (run.e ?? {});
  return nextInf.length > getMaxInformantPlaces(gameData, { d: plan.d, i: nextInf }, { g: 0, e: nextEff }) ? "full" : "";
}

const levelUpHand = (tableState, handSlug) => ({
  ...tableState,
  b: {
    ...tableState.b,
    run: {
      ...tableState.b.run,
      v: tableState.b.run.v.map((lv, idx) => (HAND_SLUGS[idx] === handSlug ? Math.min(30, lv + 1) : lv)),
    },
  },
});

function playHandStep(gameData, tableState, indices) {
  const scored = evalHandInState(gameData, tableState, indices);
  const round = tableState.b.run.r;
  const playsLeft = tableState.b.run.p;
  let nextB = applyPlayToRun(gameData, tableState.b, scored, tableState.old);

  let nextState = {
    ...tableState,
    total: Math.min(MAX_TOTAL_SCORE, tableState.total + scored.score),
    hands: tableState.hands + 1,
    best:
      tableState.best && tableState.best.score >= scored.score
        ? tableState.best
        : { type: scored.type, score: scored.score },
  };

  if (tableState.old || !tableState.b.plan.i.includes("devouring-crown")) {
    for (const card of scored.on) {
      if (card.ins === "x" && prng(tableState.seed, 3, round, playsLeft, cardOrderIndex(card.id)) < 0.25) {
        nextB = applyCardMutation(nextB, card.id, { is: "destroy" });
      }
    }
  }

  if (nextB.plan.i.includes("ouroboros-crown")) {
    const newMarks = tableState.marks + scored.cards.filter((c) => c.ins).length;
    const extraDiscards = Math.floor(newMarks / 2) - Math.floor(tableState.marks / 2);
    nextState = { ...nextState, marks: newMarks };
    nextB = { ...nextB, run: { ...nextB.run, q: nextB.run.q + extraDiscards } };
  }

  nextState = { ...nextState, b: nextB };

  if (scored.type === "two-pair") {
    nextState.pairs = tableState.pairs + 1;
    if (nextB.plan.i.includes("favoured-crown") && nextState.pairs % 4 === 0) {
      nextState = levelUpHand(nextState, "two-pair");
    }
  }

  if (isRoundWon(gameData, nextState.b.run)) {
    const settled = {
      ...nextState,
      won: computeRoundRewards(gameData, nextState.b),
      b: settleRoundToShop(gameData, nextState.b),
      pile: [],
      phase: "shop",
    };
    return !tableState.old && round === 24 ? { ...settled, phase: "over", done: true } : populateShopOffers(gameData, settled);
  }

  if (!nextState.b.run.p) return { ...nextState, phase: "over" };
  nextState = drawToHand(gameData, nextState);
  return nextState.b.run.h.length ? nextState : { ...nextState, phase: "over" };
}

export function stepRun(gameData, tableState, action) {
  if (tableState.phase === "over" || !Number.isInteger(action) || action < 0) return null;
  const group = Math.floor(action / ACTION_STRIDE);
  const payload = action % ACTION_STRIDE;
  const { plan, run } = tableState.b;

  if (group === 2 && payload === 6) return { ...tableState, phase: "over" };

  if (group === 0 || group === 1) {
    const indices = tableState.phase === "play" ? decodeIndexMask(payload, run.h.length) : null;
    if (!indices || !indices.length || indices.length > 5) return null;
    if (group === 0) return playHandStep(gameData, tableState, indices);
    return run.q > 0 ? drawToHand(gameData, { ...tableState, b: applyDiscardToRun(gameData, tableState.b, indices.map((i) => run.h[i])) }) : null;
  }

  if (group === 3 || group === 4) {
    const sealSlug = plan.s[group - 3];
    const seal = sealSlug && SEALS[sealSlug];
    if (!seal) return null;
    if (seal.is === "info") return payload ? null : { ...tableState, b: consumeSeal(tableState.b, sealSlug) };
    const indices = tableState.phase === "play" ? decodeIndexMask(payload, run.h.length) : null;
    if (!indices || !indices.length || indices.length > seal.n || (seal.is === "copy" && run.h.length >= 13)) return null;
    let nextB = consumeSeal(tableState.b, sealSlug);
    for (const id of indices.map((i) => run.h[i])) {
      nextB = applyCardMutation(nextB, id, seal.is ? { is: seal.is } : { ins: seal.ins, eff: seal.eff, suit: seal.suit });
    }
    const nextState = { ...tableState, b: nextB };
    return nextB.run.h.length ? nextState : drawToHand(gameData, nextState);
  }

  if (group !== 2 || tableState.phase !== "shop") return null;
  if (payload === 5) {
    return startRound(gameData, { ...tableState, b: { ...tableState.b, run: { ...run, o: ["", "", "", ""] } } });
  }
  if (payload === 4) {
    return run.m >= getRefreshCost(run) ? populateShopOffers(gameData, { ...tableState, b: rerollShop(tableState.b) }) : null;
  }
  if (payload < 4) {
    const offer = parseOffer(gameData, run.o[payload]);
    return offer && !canBuyReason(gameData, tableState, offer) ? { ...tableState, b: buyShopOffer(gameData, tableState.b, payload, offer) } : null;
  }

  const sellSlug = plan.i[payload - 16];
  if (!sellSlug) return null;
  const oldLimits = getRunLimits(gameData, tableState.b);
  const nextB = {
    plan: { ...plan, i: plan.i.filter((s) => s !== sellSlug) },
    run: { ...run, m: Math.min(500, run.m + informantSellPrice(gameData, sellSlug, run.e?.[sellSlug])) },
  };
  return { ...tableState, b: syncLimitsChange(nextB, oldLimits, getRunLimits(gameData, nextB)) };
}

export function replayActions(gameData, seed, actions, allowDeckHeader = false, day = undefined) {
  const hasDeckHeader = allowDeckHeader && actions.length > 0 && Math.floor(actions[0] / ACTION_STRIDE) === 5;
  const deckIdx = hasDeckHeader ? actions[0] % ACTION_STRIDE : undefined;
  if (deckIdx !== undefined && deckIdx >= gameData.decks.length) return null;
  let state = createRun(gameData, seed, deckIdx, day);
  for (const act of hasDeckHeader ? actions.slice(1) : actions) {
    state = stepRun(gameData, state, act);
    if (!state) return null;
  }
  return state;
}

export { getRoundGoal, findBestHandsByType };