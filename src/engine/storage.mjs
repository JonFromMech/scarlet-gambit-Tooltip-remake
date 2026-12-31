import { createEndlessContinuation, createRun, encodeAction, replayActions, stepRun } from "./run.mjs";

export const ACTIVE_RUN_KEY = "tt-sp-duel";
export const STATS_KEY = "tt-mg-scarlet-gambit";

export const todayUtc = (nowMs = Date.now()) => new Date(nowMs).toISOString().slice(0, 10);

const defaultStorage = () => globalThis.localStorage;

const saveSlotName = (meta) => (meta.base ? "beyond" : meta.mode === "endless" && meta.friend !== undefined ? "dare" : meta.mode);

export function loadActiveRuns(storage = defaultStorage()) {
  try {
    const parsed = JSON.parse(storage.getItem(ACTIVE_RUN_KEY) ?? "{}");
    if (parsed.endless && saveSlotName(parsed.endless) === "dare") {
      delete parsed.endless;
      parsed.dare ??= parsed.endless;
    }
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveActiveRun(meta, keep = true, storage = defaultStorage()) {
  const all = loadActiveRuns(storage);
  const slot = saveSlotName(meta);
  if (keep) all[slot] = meta;
  else delete all[slot];
  try {
    storage.setItem(ACTIVE_RUN_KEY, JSON.stringify(all));
  } catch {}
}

export function loadStats(storage = defaultStorage()) {
  const fallback = { row: { last: "", run: 0, best: 0 }, best: {}, daily: null };
  try {
    const parsed = JSON.parse(storage.getItem(STATS_KEY) ?? "null");
    if (!parsed || typeof parsed !== "object") return fallback;
    const best = parsed.best ?? {};
    const validNum = (n) => Number.isInteger(n) && n >= 0 && n < 1e15;
    return {
      row: parsed.row ?? fallback.row,
      best: {
        ...(validNum(best.daily) ? { daily: best.daily } : {}),
        ...(validNum(best.endless) ? { endless: best.endless } : {}),
      },
      daily: parsed.daily ?? null,
    };
  } catch {
    return fallback;
  }
}

export function recordFinishedFreeRun(score, storage = defaultStorage()) {
  if (typeof score !== "number" || !Number.isInteger(score) || score < 0) return { best: 0, isRecord: false, was: 0 };
  const stats = loadStats(storage);
  const was = stats.best.endless ?? 0;
  const best = Math.max(was, score);
  const nextStats = { ...stats, best: { ...stats.best, endless: best } };
  try {
    storage.setItem(STATS_KEY, JSON.stringify(nextStats));
  } catch {}
  return { best, isRecord: score > was, was };
}

export function randomSeed32() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

export function startOrResumeFreeRun(gameData, deckIndex = 0, options = {}) {
  const storage = options.storage ?? defaultStorage();
  const resumeSaved = options.resumeSaved ?? true;
  const saved = loadActiveRuns(storage).endless;

  if (resumeSaved && saved && !saved.run) {
    const resumed = replayActions(gameData, saved.seed, saved.trail, true, saved.day);
    if (resumed && resumed.phase !== "over") {
      return { meta: { ...saved }, state: resumed, resumed: true };
    }
  }

  const seed = options.seed ?? randomSeed32();
  const day = todayUtc(options.nowMs ?? Date.now());
  const meta = {
    mode: "endless",
    day,
    seed,
    ranked: false,
    trail: [encodeAction(5, deckIndex)],
    ms: 0,
    deck: deckIndex,
  };
  const state = createRun(gameData, seed, deckIndex, day);
  saveActiveRun(meta, true, storage);
  return { meta, state, resumed: false };
}

export function startOrResumeBeyondRun(gameData, completedState, lastMeta, options = {}) {
  const storage = options.storage ?? defaultStorage();
  const savedBeyond = loadActiveRuns(storage).beyond;

  if (savedBeyond?.base) {
    let state = savedBeyond.base;
    for (const act of savedBeyond.trail ?? []) {
      state = state ? stepRun(gameData, state, act) : null;
    }
    if (state && state.phase !== "over") {
      return { meta: { ...savedBeyond }, state, resumed: true };
    }
    saveActiveRun(savedBeyond, false, storage);
  }

  if (!completedState?.done) return null;
  const seed = options.seed ?? randomSeed32();
  const meta = {
    mode: "endless",
    day: todayUtc(options.nowMs ?? Date.now()),
    seed,
    ranked: false,
    trail: [],
    ms: 0,
    deck: lastMeta?.deck,
    base: createEndlessContinuation(gameData, completedState, seed),
  };
  saveActiveRun(meta, true, storage);
  return { meta, state: meta.base, resumed: false };
}