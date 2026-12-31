import {
  cardPointValue,
  isEvenCard,
  isFaceCard,
  isOddCard,
  isUnenhanced,
  matchesSuit,
  parseCard,
  buildDeckIds,
} from "./cards.mjs";
import { HAND_SLUGS, MAX_FERVOUR_SLOTS, SUIT_ORDER } from "./constants.mjs";

const hasHand = (slug) => (hand) => +Boolean(hand.has.has(slug));
const countDeckInsignias = (ctx) => ctx.deck.filter((c) => c.ins).length;

// ee in gambit-run-html: per-card scoring triggers
export const CARD_TRIGGER_INFORMANTS = {
  "frost-crown": [[3, "i", (card, rules) => matchesSuit(card, "n", rules)]],
  "bloodrose-crown": [[3, "i", (card, rules) => matchesSuit(card, "r", rules)]],
  "crescent-crown": [[3, "i", (card, rules) => matchesSuit(card, "m", rules)]],
  "windswept-crown": [[3, "i", (card, rules) => matchesSuit(card, "f", rules)]],
  "elite-privilege": [[30, "c", isFaceCard]],
  "grand-debut": [[6, "i", isFaceCard]],
  "convergence-crown": [[4, "i", isEvenCard]],
  "wonder-crown": [[31, "c", isOddCard]],
  "heir-crown": [
    [3, "c", isUnenhanced],
    [2, "i", isUnenhanced],
  ],
  coronation: [[2, "x", (card) => card.n === 13 || card.n === 12]],
};

// g in gambit-run-html: static per-hand triggers
export const HAND_STATIC_INFORMANTS = {
  "pair-crown": [8, "i", hasHand("one-pair")],
  "trio-crown": [12, "i", hasHand("three-of-a-kind")],
  "mirror-crown": [10, "i", hasHand("two-pair")],
  "flow-crown": [12, "i", hasHand("straight")],
  "family-crown": [10, "i", hasHand("flush")],
  "gemini-crown": [50, "c", hasHand("one-pair")],
  "triple-crown": [80, "c", hasHand("three-of-a-kind")],
  "synergy-crown": [60, "c", hasHand("two-pair")],
  "consecutive-crown": [60, "c", hasHand("straight")],
  "lineage-crown": [60, "c", hasHand("flush")],
  frugality: [25, "c", (_hand, ctx) => ctx.discards],
  "cornered-crown": [15, "i", (_hand, ctx) => +(ctx.discards >= 2)],
  acquaintances: [3, "i", (_hand, ctx) => ctx.order.length],
  "sacrificial-crown": [20, "c", (hand) => hand.cards.length - hand.on.length],
  "diversity-set": [
    60,
    "c",
    (hand) => +(hand.on.length >= 2 && new Set(hand.on.map(cardPointValue)).size === hand.on.length),
  ],
  "complete-set": [4, "i", (hand) => +(hand.cards.length === 5 && hand.on.length === 5)],
  "duality-crown": [15, "i", (hand) => +(hand.on.length === 2)],
  "higher-education": [15, "c", (hand, ctx) => ctx.levels[hand.type]],
  "chaos-crown": [25, "c", (_hand, ctx) => ctx.deck.filter((c) => c.ins === "c").length],
  assassin: [10, "i", (_hand, ctx) => Math.max(0, ctx.full - ctx.deck.length)],
  "the-lurker": [0.15, "p", (_hand, ctx) => Math.floor(countDeckInsignias(ctx) / 2)],
  "family-ties": [2, "x", hasHand("flush")],
  "straight-and-narrow": [3, "x", hasHand("straight")],
  "final-throes": [3, "x", (_hand, ctx) => +(ctx.plays === 1)],
};

// _ in gambit-run-html: growing/accumulating informants
export const GROWING_INFORMANTS = {
  "rhythm-crown": { n: 15, unit: "c", from: 0, at: "hand", times: hasHand("straight") },
  "twin-crown": { n: 8, unit: "i", from: 0, at: "hand", times: hasHand("one-pair") },
  cajoling: {
    n: 50,
    unit: "c",
    from: 50,
    at: "hand",
    times: (hand, rules) =>
      hand.has.has("straight") &&
      SUIT_ORDER.some((suit) => hand.cards.filter((c) => matchesSuit(c, suit, rules)).length >= 3)
        ? 1
        : 0,
  },
  "solitary-crown": { n: 4, unit: "i", from: 5, at: "hand", times: (hand) => hand.cards.length - hand.on.length },
  "high-stability": { n: 10, unit: "i", from: 0, at: "hand", times: (hand) => +(hand.cards.length - hand.on.length === 2) },
  "devouring-crown": { n: 0.1, unit: "p", from: 1, at: "hand", times: (hand) => hand.cards.filter((c) => c.ins).length },
  betrayal: { n: 5, unit: "c", from: 0, at: "discard" },
  "refreshing-approach": { n: 20, unit: "c", from: 20, at: "refresh" },
  "wax-collector": { n: 0.1, unit: "p", from: 1, at: "seal" },
  austerity: { n: 0.3, unit: "p", from: 1, at: "won" },
  "double-dealer": { n: 0.1, unit: "p", from: 1, at: "won" },
  thief: { n: 20, unit: "c", from: 0, at: "gone" },
  spy: { n: 0.3, unit: "p", from: 1, at: "gone" },
  "the-benevolent": { n: 0.2, unit: "p", from: 1, at: "more" },
  speculator: { n: 0.2, unit: "p", from: 1, at: "own" },
  collector: { n: 0.3, unit: "p", from: 1, at: "own" },
};

// v in gambit-run-html: rule modifiers
export const RULE_INFORMANTS = {
  radiatio: "all",
  clemency: "four",
  "leap-of-faith": "gap",
  alliance: "merge",
  ensemble: "faces",
};

// te in gambit-run-html: card retrigger predicates
export const RETRIGGER_INFORMANTS = {
  "odd-supremacy": isOddCard,
  "even-supremacy": isEvenCard,
  encore: isFaceCard,
};

// y in gambit-run-html: hand/play/discard modifiers
export const LIMIT_MODIFIER_INFORMANTS = {
  "the-privileged": { hand: 1 },
  "the-deal": { hand: -1, discards: 3 },
  miser: { hand: 2, plays: -1 },
  "the-fastidious": { discards: 1 },
};

// b in gambit-run-html: flat round-end info informants
export const ROUND_END_INFO_INFORMANTS = {
  "silverium-insight": 4,
};

// x in gambit-run-html: informants not quantified by tooltip UI preview
export const NON_NUMERIC_INFORMANTS = new Set([
  "silverium-insight",
  "commoners-chronicle",
  "streak-crown",
  "professional-quaffer",
  "ouroboros-crown",
  "chaos-summoner",
  "fortune-crown",
  "favoured-crown",
  "horned-crown",
  "goodwill-crown",
]);

export function isMultiplicativeInformant(slug, eff) {
  return (
    eff === "d" ||
    slug === "refreshing-approach" ||
    GROWING_INFORMANTS[slug]?.unit === "p" ||
    ["x", "p"].includes(HAND_STATIC_INFORMANTS[slug]?.[1] ?? "")
  );
}

export function sortInformantOrder(informants, effMap = {}) {
  return [
    ...informants.filter((slug) => !isMultiplicativeInformant(slug, effMap[slug])),
    ...informants.filter((slug) => isMultiplicativeInformant(slug, effMap[slug])),
  ];
}

export function computeLimits(plan, basePlaces, lounge, effMap = {}) {
  const sumMod = (prop) => plan.i.reduce((acc, slug) => acc + (LIMIT_MODIFIER_INFORMANTS[slug]?.[prop] ?? 0), 0);
  return {
    hand: 8 + (plan.d === "hearty-banquet" ? 2 : 0) + sumMod("hand"),
    plays: Math.max(1, 4 - (plan.d === "unsated-curiosity" ? 1 : 0) + sumMod("plays")),
    discards: lounge.discards + sumMod("discards"),
    places: basePlaces + Math.min(MAX_FERVOUR_SLOTS, plan.i.filter((slug) => effMap[slug] === "v").length),
  };
}

export function buildScoringContext(gameData, plan, run, old = false) {
  const rules = { all: false, four: false, gap: false, merge: false, faces: false };
  for (const slug of plan.i) {
    if (RULE_INFORMANTS[slug]) {
      rules[RULE_INFORMANTS[slug]] = true;
    }
  }
  return {
    hands: Object.fromEntries(gameData.hands.map((h) => [h.slug, h])),
    levels: Object.fromEntries(HAND_SLUGS.map((slug, idx) => [slug, run.v[idx]])),
    rules,
    order: sortInformantOrder(plan.i, run.e),
    eff: run.e ?? {},
    grown: run.w ?? {},
    plays: run.p,
    discards: run.q,
    deck: buildDeckIds(plan.d, run.z).map(parseCard),
    full: buildDeckIds(plan.d).length,
    ...(old ? { old } : {}),
  };
}