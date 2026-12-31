export const CARD_RE = /^(A|K|Q|J|10|[2-9])([rmfn])([sbxcwlho])?([fud])?$/;
export const OFFER_RE = /^(?:([ils])\.([a-z][a-z0-9-]{0,39})(?::([fudv]))?)?$/;
export const PREVIEW_CARD_RE = /^(A|[2-9]|10|J|Q|K)([sbxc])?([fud])?$/;

export const SUIT_ORDER = ["r", "m", "f", "n"];
export const RANK_ORDER = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"];
export const RANK_VALUE = { A: 14, K: 13, Q: 12, J: 11 };

export const HAND_SLUGS = [
  "straight-flush",
  "four-of-a-kind",
  "full-house",
  "flush",
  "straight",
  "three-of-a-kind",
  "two-pair",
  "one-pair",
  "high-card",
];

export const HAND_MAX_CARDS = {
  "straight-flush": 5,
  "four-of-a-kind": 4,
  "full-house": 5,
  flush: 5,
  straight: 5,
  "three-of-a-kind": 3,
  "two-pair": 4,
  "one-pair": 2,
  "high-card": 1,
};

export const LIMITS = {
  lounge: 7,
  round: 24,
  info: 500,
  plays: 12,
  discards: 20,
  level: 30,
};

export const EFFECT_EXTRA_PRICE = { f: 2, u: 3, d: 5, v: 5 };

export const SHOP_CONSTANTS = {
  info: 5,
  refresh: 4,
  up: 1,
  step: 5,
  bonus: 5,
};

export const MAX_FERVOUR_SLOTS = 5;

export const ALLIANCE_MAP = {
  r: "rm",
  m: "rm",
  n: "nf",
  f: "nf",
};

export const INCLUDED_SUBHANDS = Object.fromEntries(
  Object.entries({
    "straight-flush": ["straight-flush", "flush", "straight"],
    "four-of-a-kind": ["four-of-a-kind", "three-of-a-kind", "two-pair", "one-pair"],
    "full-house": ["full-house", "two-pair", "one-pair"],
    flush: ["flush"],
    straight: ["straight"],
    "three-of-a-kind": ["three-of-a-kind", "one-pair"],
    "two-pair": ["two-pair", "one-pair"],
    "one-pair": ["one-pair"],
    "high-card": ["high-card"],
  }).map(([k, v]) => [k, new Set(v)])
);

export const ACTION_STRIDE = 8192; // Je in SpGambitDuel
export const MAX_TOTAL_SCORE = 0x38d7ea4c67fff; // Ye in SpGambitDuel (999,999,999,999,999)