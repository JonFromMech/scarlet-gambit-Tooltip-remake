import { parseCard } from "./cards.mjs";
import { buildScoringContext } from "./informants.mjs";
import { findBestHandsByType } from "./scoring.mjs";
import { informantSellPrice, simulateOffersPlan } from "./shop.mjs";

const SUIT_SORT_ORDER = "rmfn";

/**
 * Mirrors Nt in gambit-run-html: returns array of hand indices sorted by rank or suit.
 */
export function sortHandIndices(handIds, by = "rank") {
  const parsed = handIds.map(parseCard);
  const suitIdx = (idx) => SUIT_SORT_ORDER.indexOf(handIds[idx].replace(/^(10|.)/, "")[0]);
  const rankVal = (idx) => parsed[idx].n;
  return handIds
    .map((_, idx) => idx)
    .sort((a, b) =>
      (by === "rank"
        ? rankVal(b) - rankVal(a) || suitIdx(a) - suitIdx(b)
        : suitIdx(a) - suitIdx(b) || rankVal(b) - rankVal(a)) || a - b
    );
}

/**
 * Mirrors ve in gambit-run-html: evaluates shop offers and finds optimal buy subset.
 */
export function evaluateShopOffers(gameData, stateWithCards, offers) {
  const bestEval = (st) => findBestHandsByType(buildScoringContext(gameData, st.plan, st.run), st.cards)[0];
  const nowBest = bestEval(stateWithCards);
  const nowScore = nowBest?.score ?? 0;
  const rows = [];
  const alreadyOwnedInf = (o) => o.k === "i" && stateWithCards.plan.i.includes(o.slug);
  const refundFor = (gone) =>
    gone.reduce((acc, slug) => acc + informantSellPrice(gameData, slug, stateWithCards.run.e?.[slug]), 0);

  offers.forEach((offer, idx) => {
    if (!offer) return;
    const sim = simulateOffersPlan(gameData, stateWithCards, [offer]);
    const thenBest = alreadyOwnedInf(offer) ? nowBest : bestEval(sim);
    const score = thenBest?.score ?? 0;
    rows.push({
      at: idx,
      offer,
      score,
      gain: nowScore ? score / nowScore - 1 : 0,
      gone: sim.gone[0] ?? null,
      pick: false,
      dear: offer.price - refundFor(sim.gone) > stateWithCards.run.m,
      then: thenBest,
      rules: buildScoringContext(gameData, sim.plan, sim.run).rules,
    });
  });

  const candidates = rows.filter((r) => r.score > nowScore && !r.dear);
  let bestAfter = nowScore;
  let bestCost = 0;
  let bestPicks = [];

  for (let mask = 1; mask < 1 << candidates.length; mask++) {
    const subset = candidates.filter((_, i) => mask & (1 << i));
    if (subset.filter((r) => r.offer.k === "s").length > 2 - stateWithCards.plan.s.length) continue;
    const sim = simulateOffersPlan(
      gameData,
      stateWithCards,
      subset.map((r) => r.offer)
    );
    const cost = subset.reduce((acc, r) => acc + r.offer.price, 0) - refundFor(sim.gone);
    if (cost > stateWithCards.run.m) continue;
    const score = subset.length === 1 ? subset[0].score : (bestEval(sim)?.score ?? 0);
    if (score > bestAfter || (score === bestAfter && cost < bestCost)) {
      bestAfter = score;
      bestCost = cost;
      bestPicks = subset.sort((a, b) => b.gain - a.gain).map((r) => r.at);
    }
  }

  for (const row of rows) {
    row.pick = bestPicks.includes(row.at);
  }
  rows.sort((a, b) => Number(b.pick) - Number(a.pick) || b.gain - a.gain || a.at - b.at);

  return { now: nowBest, after: bestAfter, cost: bestCost, picks: bestPicks, all: rows };
}