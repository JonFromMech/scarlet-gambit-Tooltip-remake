import {
  matchesSuit,
  parseCard,
  rankChips,
  removeCardsOnce,
  stripInsignia,
} from "./cards.mjs";
import { HAND_MAX_CARDS, INCLUDED_SUBHANDS, PREVIEW_CARD_RE, SUIT_ORDER } from "./constants.mjs";
import {
  CARD_TRIGGER_INFORMANTS,
  GROWING_INFORMANTS,
  HAND_STATIC_INFORMANTS,
  RETRIGGER_INFORMANTS,
} from "./informants.mjs";

export const round4 = (x) => Math.round(x * 1e4) / 1e4;

export function scaleHandBase(handDef, level) {
  return {
    chips: handDef.chips + handDef.up.chips * (level - 1),
    integrity: handDef.integrity + handDef.up.integrity * (level - 1),
  };
}

export function previewScore(handDef, level, cardTokens) {
  const base = scaleHandBase(handDef, level);
  let chips = base.chips;
  let integrity = base.integrity;
  let mult = 1;
  for (const token of cardTokens.slice(0, HAND_MAX_CARDS[handDef.slug] ?? 5)) {
    const m = PREVIEW_CARD_RE.exec(token);
    if (!m) continue;
    const [, rank, ins, eff] = m;
    chips += (ins === "c" ? 50 : rankChips(rank)) + (ins === "s" ? 30 : 0) + (eff === "f" ? 50 : 0);
    integrity += (ins === "b" ? 4 : 0) + (eff === "u" ? 10 : 0);
    mult *= (ins === "x" ? 2 : 1) * (eff === "d" ? 1.5 : 1);
  }
  const finalIntegrity = integrity * mult;
  return {
    chips,
    integrity: finalIntegrity,
    score: Math.floor(chips * finalIntegrity),
  };
}

export function findStraight(cards, minLen, maxGap) {
  const byRank = new Map();
  for (const c of cards) {
    if (!byRank.has(c.n)) byRank.set(c.n, c);
    if (c.n === 14 && !byRank.has(1)) byRank.set(1, c);
  }
  const keys = [...byRank.keys()].sort((a, b) => b - a);
  for (let start = 0; start + minLen <= keys.length; start++) {
    let end = start;
    while (end + 1 < keys.length && keys[end] - keys[end + 1] <= maxGap) {
      end++;
    }
    const seq = [...new Set(keys.slice(start, end + 1).map((k) => byRank.get(k)))];
    if (seq.length >= minLen) {
      return seq.slice(0, 5);
    }
  }
  return null;
}

export function recognizeHand(cards, rules) {
  const ranked = cards.filter((c) => c.n);
  const minRun = rules.four ? 4 : 5;
  const maxGap = rules.gap ? 2 : 1;

  const groupsMap = new Map();
  for (const c of ranked) {
    groupsMap.set(c.n, [...(groupsMap.get(c.n) ?? []), c]);
  }
  const [g1, g2] = [...groupsMap.values()].sort((a, b) => b.length - a.length || b[0].n - a[0].n);

  const flushCards =
    ranked.length >= minRun
      ? SUIT_ORDER.map((suit) => ranked.filter((c) => matchesSuit(c, suit, rules))).find((arr) => arr.length >= minRun)
      : undefined;
  const straightCards = ranked.length >= minRun ? findStraight(ranked, minRun, maxGap) : null;
  const sortDesc = (arr) => [...arr].sort((a, b) => b.n - a.n);

  let base;
  if (flushCards && straightCards) {
    base = { type: "straight-flush", on: sortDesc([...new Set([...straightCards, ...flushCards])]) };
  } else if (g1?.length >= 4) {
    base = { type: "four-of-a-kind", on: g1.slice(0, 4) };
  } else if (g1?.length === 3 && g2?.length >= 2) {
    base = { type: "full-house", on: [...g1, ...g2.slice(0, 2)] };
  } else if (flushCards) {
    base = { type: "flush", on: sortDesc(flushCards) };
  } else if (straightCards) {
    base = { type: "straight", on: straightCards };
  } else if (g1?.length === 3) {
    base = { type: "three-of-a-kind", on: g1 };
  } else if (g1?.length === 2 && g2?.length === 2) {
    base = { type: "two-pair", on: [...g1, ...g2] };
  } else if (g1?.length === 2) {
    base = { type: "one-pair", on: g1 };
  } else {
    base = { type: "high-card", on: g1 ? [g1[0]] : [] };
  }

  const extras = cards.filter((c) => !base.on.includes(c) && (rules.all || !c.n));
  return {
    type: base.type,
    on: [...base.on, ...extras],
  };
}

export function evalInformant(slug, handResult, ctx) {
  const res = { slug, c: 0, i: 0, x: 1 };
  const eff = ctx.eff[slug];
  const apply = (val, unit, times = 1) => {
    if (!times) return;
    if (unit === "c") res.c += val * times;
    else if (unit === "i") res.i += val * times;
    else res.x *= unit === "x" ? val : 1 + val * times;
  };

  if (eff === "f") res.c += 50;
  if (eff === "u") res.i += 10;

  const stat = HAND_STATIC_INFORMANTS[slug];
  if (stat) apply(stat[0], stat[1], stat[2](handResult, ctx));

  const grow = GROWING_INFORMANTS[slug];
  if (grow) {
    const val = (ctx.grown[slug] ?? grow.from) + grow.n * (grow.times?.(handResult, ctx.rules) ?? 0);
    if (grow.unit === "c") res.c += val;
    else if (grow.unit === "i") res.i += val;
    else res.x *= val;
    if (slug === "refreshing-approach") {
      res.x *= 1 + (val - 20) / 200;
    }
  }

  if (eff === "d") res.x *= 1.5;
  return res;
}

export function scoreHand(ctx, playedCards, heldCards = []) {
  const rec = recognizeHand(playedCards, ctx.rules);
  const handObj = {
    type: rec.type,
    cards: playedCards,
    on: rec.on,
    has: INCLUDED_SUBHANDS[rec.type],
  };
  const lv = ctx.levels[rec.type] ?? 1;
  const base = scaleHandBase(ctx.hands[rec.type], lv);

  const hasDevour = ctx.order.includes("devouring-crown");
  const oldDevour = hasDevour && ctx.old;
  const stripDevour = hasDevour && !ctx.old;
  const maybeStrip = (c) => (stripDevour && c.ins ? parseCard(stripInsignia(c.id)) : c);

  const effectiveHand = stripDevour
    ? { ...handObj, cards: playedCards.map(maybeStrip), on: rec.on.map(maybeStrip) }
    : handObj;

  const effectiveCtx = stripDevour
    ? {
        ...ctx,
        deck: [
          ...removeCardsOnce(
            ctx.deck.map((c) => c.id),
            playedCards.map((c) => c.id)
          ),
          ...effectiveHand.cards.map((c) => c.id),
        ].map(parseCard),
      }
    : ctx;

  const cardTriggers = ctx.order.flatMap((slug) => (CARD_TRIGGER_INFORMANTS[slug] ?? []).map((t) => [slug, ...t]));
  const retriggerPreds = ctx.order.map((slug) => RETRIGGER_INFORMANTS[slug]).filter(Boolean);

  const byMap = new Map();
  const addBy = (slug, c, i, x) => {
    const prev = byMap.get(slug) ?? { slug, c: 0, i: 0, x: 1 };
    byMap.set(slug, { slug, c: prev.c + c, i: prev.i + i, x: prev.x * x });
  };

  let totalChips = base.chips;
  let totalIntegrity = base.integrity;

  const countMults = (card) =>
    Number(!oldDevour && card.ins === "x") +
    Number(card.eff === "d") +
    cardTriggers.filter(([, , unit, pred]) => unit === "x" && pred(card, ctx.rules)).length;

  const orderedOn = [...rec.on]
    .map((card, idx) => ({ card, idx, mults: countMults(maybeStrip(card)) }))
    .sort((a, b) => a.mults - b.mults || a.idx - b.idx)
    .map((entry) => entry.card);

  for (const rawCard of orderedOn) {
    const card = maybeStrip(rawCard);
    const activeIns = oldDevour ? "" : card.ins;
    const triggers = 1 + retriggerPreds.filter((pred) => pred(card, ctx.rules)).length;

    for (let t = triggers; t > 0; t--) {
      totalChips +=
        (card.n ? rankChips(card.r) : 0) +
        (card.ins === "c" ? 50 : 0) +
        (activeIns === "s" ? 30 : 0) +
        (card.eff === "f" ? 50 : 0);
      totalIntegrity += (activeIns === "b" ? 4 : 0) + (card.eff === "u" ? 10 : 0);
      totalIntegrity *= (activeIns === "x" ? 2 : 1) * (card.eff === "d" ? 1.5 : 1);

      for (const [slug, val, unit, pred] of cardTriggers) {
        if (pred(card, ctx.rules)) {
          if (unit === "c") {
            totalChips += val;
            addBy(slug, val, 0, 1);
          } else if (unit === "i") {
            totalIntegrity += val;
            addBy(slug, 0, val, 1);
          } else {
            totalIntegrity *= val;
            addBy(slug, 0, 0, val);
          }
        }
      }
    }
  }

  for (const held of heldCards) {
    if (held.ins === "l") {
      totalIntegrity *= 1.5;
    }
  }

  for (const slug of ctx.order) {
    const contrib = slug === "devouring-crown" ? evalInformant(slug, handObj, ctx) : evalInformant(slug, effectiveHand, effectiveCtx);
    totalChips += contrib.c;
    totalIntegrity = (totalIntegrity + contrib.i) * contrib.x;
    if (contrib.c || contrib.i || contrib.x !== 1) {
      addBy(slug, contrib.c, contrib.i, contrib.x);
    }
  }

  totalIntegrity = round4(totalIntegrity);
  return {
    ...handObj,
    on: orderedOn,
    cards: [...orderedOn, ...playedCards.filter((c) => !orderedOn.includes(c))],
    lv,
    c: totalChips,
    i: totalIntegrity,
    score: Math.floor(round4(totalChips * totalIntegrity)),
    by: [...byMap.values()],
  };
}

export function* combinationsUpTo(len, maxLen = 5) {
  const buf = [];
  function* dfs(start) {
    for (let i = start; i < len; i++) {
      buf.push(i);
      yield buf;
      if (buf.length < maxLen) yield* dfs(i + 1);
      buf.pop();
    }
  }
  yield* dfs(0);
}

export function findBestHandsByType(ctx, handCards) {
  const best = new Map();
  for (const idxs of combinationsUpTo(handCards.length)) {
    const played = idxs.map((i) => handCards[i]);
    const held = handCards.filter((_, i) => !idxs.includes(i));
    const scored = scoreHand(ctx, played, held);
    const prev = best.get(scored.type);
    if (!prev || scored.score > prev.score || (scored.score === prev.score && scored.cards.length < prev.cards.length)) {
      best.set(scored.type, scored);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.cards.length - b.cards.length);
}