import { CARD_RE, HAND_MAX_CARDS, HAND_SLUGS, LIMITS, OFFER_RE, PREVIEW_CARD_RE } from "./constants.mjs";

const SLUG_RE = /^[a-z][a-z0-9-]{0,39}$/;
const PLAN_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const RUN_KEYS = new Set(["g", "r", "m", "p", "q", "y", "h", "x", "v", "o", "n", "w", "e", "z", "k", "j"]);

const isIntIn = (val, min, max) => Number.isInteger(val) && val >= min && val <= max;
const isStringList = (arr, maxLen, pred) =>
  Array.isArray(arr) && arr.length <= maxLen && arr.every((x) => typeof x === "string" && pred(x));
const isOptionalMap = (obj, maxKeys, valPred) =>
  obj === undefined ||
  (Boolean(obj) &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    Object.keys(obj).length <= maxKeys &&
    Object.entries(obj).every(([k, v]) => SLUG_RE.test(k) && valPred(v)));

export function validateRunData(run) {
  if (!run || typeof run !== "object" || Array.isArray(run)) return false;
  if (Object.keys(run).some((k) => !RUN_KEYS.has(k))) return false;
  return (
    isIntIn(run.g, 0, LIMITS.lounge) &&
    isIntIn(run.r, 1, LIMITS.round) &&
    isIntIn(run.m, 0, LIMITS.info) &&
    isIntIn(run.p, 0, LIMITS.plays) &&
    isIntIn(run.q, 0, LIMITS.discards) &&
    isIntIn(run.y, 0, 1e15) &&
    isStringList(run.h, 14, (id) => CARD_RE.test(id)) &&
    isStringList(run.x, 70, (id) => CARD_RE.test(id)) &&
    Array.isArray(run.v) &&
    run.v.length === HAND_SLUGS.length &&
    run.v.every((lv) => isIntIn(lv, 1, LIMITS.level)) &&
    Array.isArray(run.o) &&
    run.o.length === 4 &&
    isStringList(run.o, 4, (tok) => OFFER_RE.test(tok)) &&
    isIntIn(run.n, 0, 99) &&
    isOptionalMap(run.w, 24, (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e7) &&
    isOptionalMap(run.e, 12, (v) => typeof v === "string" && /^[fudv]$/.test(v)) &&
    (run.j === undefined || isStringList(run.j, 5, (id) => CARD_RE.test(id))) &&
    (run.z === undefined || isStringList(run.z, 80, (m) => /^[+-]/.test(m) && CARD_RE.test(m.slice(1)))) &&
    (run.k === undefined || HAND_SLUGS.includes(run.k))
  );
}

export function validatePlanData(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return false;
  if (Object.keys(plan).some((k) => !["d", "i", "s", "h", "lv", "c", "r"].includes(k))) return false;
  if ("r" in plan && !validateRunData(plan.r)) return false;
  const uniqueSlugs = (arr, max) =>
    Array.isArray(arr) &&
    arr.length <= max &&
    arr.every((s) => typeof s === "string" && PLAN_SLUG_RE.test(s)) &&
    new Set(arr).size === arr.length;
  return (
    typeof plan.d === "string" &&
    PLAN_SLUG_RE.test(plan.d) &&
    uniqueSlugs(plan.i, 6) &&
    uniqueSlugs(plan.s, 2) &&
    typeof plan.h === "string" &&
    Object.hasOwn(HAND_MAX_CARDS, plan.h) &&
    Number.isInteger(plan.lv) &&
    plan.lv >= 1 &&
    plan.lv <= 30 &&
    Array.isArray(plan.c) &&
    plan.c.length <= (HAND_MAX_CARDS[plan.h] ?? 5) &&
    plan.c.every((tok) => typeof tok === "string" && PREVIEW_CARD_RE.test(tok))
  );
}

export function serializeShareCode(plan) {
  return [plan.d, plan.i.join("."), plan.s.join("."), `${plan.h}.${plan.lv}`, plan.c.join(".")].join("~");
}

export function parseShareCode(raw, validSlugs) {
  const parts = raw.replace(/^#/, "").split("~");
  if (parts.length !== 5 || parts.join("~").length > 400) return null;
  const [deck, infStr, sealStr, handLv, cardStr] = parts;
  const m = /^([a-z-]+)\.(\d{1,2})$/.exec(handLv);
  if (!m || !validSlugs.decks.includes(deck)) return null;
  const splitDots = (s) => (s ? s.split(".") : []);
  const parsed = {
    d: deck,
    i: [...new Set(splitDots(infStr))].filter((s) => validSlugs.informants.includes(s)).slice(0, 6),
    s: [...new Set(splitDots(sealStr))].filter((s) => validSlugs.seals.includes(s)).slice(0, 2),
    h: m[1],
    lv: +m[2],
    c: splitDots(cardStr).filter((c) => PREVIEW_CARD_RE.test(c)).slice(0, HAND_MAX_CARDS[m[1]] ?? 5),
  };
  return validatePlanData(parsed) ? parsed : null;
}