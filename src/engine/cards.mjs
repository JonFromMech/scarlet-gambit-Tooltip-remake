import { ALLIANCE_MAP, CARD_RE, RANK_ORDER, RANK_VALUE, SUIT_ORDER } from "./constants.mjs";

export function rankChips(rankStr) {
  if (rankStr === "A") return 11;
  if (rankStr === "J" || rankStr === "Q" || rankStr === "K") return 10;
  return +rankStr;
}

export function parseCard(id) {
  const m = CARD_RE.exec(id);
  const isChaos = m[3] === "c";
  return {
    id,
    r: isChaos ? "" : m[1],
    n: isChaos ? 0 : (RANK_VALUE[m[1]] ?? +m[1]),
    s: isChaos ? "" : m[2],
    ins: m[3] ?? "",
    eff: m[4] ?? "",
  };
}

export function stripInsignia(id) {
  return id.replace(/^((?:A|K|Q|J|10|[2-9])[rmfn])[sbxcwlho]/, "$1");
}

export function baseCardId(id) {
  const m = CARD_RE.exec(id);
  return m[1] + m[2];
}

export function cardOrderIndex(id) {
  const base = baseCardId(id);
  return RANK_ORDER.indexOf(base.slice(0, -1)) * 4 + SUIT_ORDER.indexOf(base.slice(-1));
}

export function matchesSuit(card, suit, rules) {
  return Boolean(card.s) && (card.ins === "w" || card.s === suit || (rules.merge && ALLIANCE_MAP[suit].includes(card.s)));
}

export function isFaceCard(card, rules) {
  return rules.faces || (card.n >= 11 && card.n <= 13);
}

export function isOddCard(card) {
  return card.n === 14 || (card.n > 0 && card.n < 10 && card.n % 2 === 1);
}

export function isEvenCard(card) {
  return card.n > 0 && card.n <= 10 && card.n % 2 === 0;
}

export function isUnenhanced(card) {
  return !card.ins && !card.eff;
}

export function cardPointValue(card) {
  return card.n === 14 ? 11 : Math.min(card.n, 10);
}

export function buildDeckIds(deckSlug, mutations = []) {
  const suits = deckSlug === "pure-of-heart" ? ["m", "m", "f", "f"] : [...SUIT_ORDER];
  const ranks = RANK_ORDER.filter((r) => deckSlug !== "the-crownless" || !"KQJ".includes(r));
  const cards = suits.flatMap((s) => ranks.map((r) => r + s));
  for (const mut of mutations) {
    if (mut[0] === "+") {
      cards.push(mut.slice(1));
    } else {
      const idx = cards.indexOf(mut.slice(1));
      if (idx >= 0) cards.splice(idx, 1);
    }
  }
  return cards;
}

export function removeCardsOnce(list, ...items) {
  const out = [...list];
  for (const item of items.flat()) {
    const idx = out.indexOf(item);
    if (idx >= 0) out.splice(idx, 1);
  }
  return out;
}