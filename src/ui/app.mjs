import { buildEffectiveGameData } from "../engine/lounge.mjs";
import { sortHandIndices } from "../engine/advisor.mjs";
import { createEndlessContinuation, createRun, encodeAction, encodeIndexMask, stepRun } from "../engine/run.mjs";
import { SEALS } from "../engine/shop.mjs";
import {
  loadActiveRuns,
  loadStats,
  recordFinishedFreeRun,
  saveActiveRun,
  startOrResumeBeyondRun,
  startOrResumeFreeRun,
} from "../engine/storage.mjs";
import { resolveKeyAction } from "./keybindings.mjs";
import {
  renderEndScreen,
  renderHandsModal,
  renderShopScreen,
  renderStartScreen,
  renderTableScreen,
  renderWatchBanner,
} from "./render.mjs";
import { createSfxPlayer } from "./sfx.mjs";

const SPEEDS = [
  { label: "1×", ms: 550 },
  { label: "2×", ms: 240 },
  { label: "5×", ms: 80 },
  { label: "Turbo", ms: 16 },
];

async function boot() {
  const root = document.getElementById("app");
  const handsDlg = document.getElementById("dlg-hands");
  const handsList = document.getElementById("hands-list");
  const leaveDlg = document.getElementById("dlg-leave");

  const rawData = await (await fetch("./data/game_data.json")).json();
  const gameData = buildEffectiveGameData(rawData);
  const sfx = createSfxPlayer();

  let agentStatus = null;
  try {
    const res = await fetch("./api/agent-status");
    if (res.ok) agentStatus = await res.json();
  } catch {}

  let screen = "start";
  let selectedDeck = 0;
  let watchSeed = 1000000;
  let state = null;
  let meta = null;
  let endRecordInfo = null;
  let leftTable = false;
  let lastTick = 0;
  let watchTimer = null;
  let watchInFlight = false;

  const uiState = {
    sortBy: "rank",
    selected: new Set(),
    tip: null,
    soundOn: sfx.isEnabled(),
  };

  const watch = {
    active: false,
    paused: false,
    speedIdx: 0,
    speedLabel: SPEEDS[0].label,
    seed: 1000000,
    endless: false,
    endlessSeed: null,
    endlessTrail: [],
    lastVisPicked: -1,
    value: null,
    topProbs: [],
    log: [],
  };

  const bumpElapsed = () => {
    if (meta && lastTick) {
      meta.ms += Math.min(Date.now() - lastTick, 120000);
    }
    lastTick = Date.now();
  };

  function clearWatchTimer() {
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
  }

  function render() {
    if (screen === "start") {
      const saved = loadActiveRuns();
      const stats = loadStats();
      root.innerHTML = renderStartScreen(gameData, {
        selectedDeck,
        bestScore: stats.best.endless ?? 0,
        hasSaved: Boolean(saved.endless && !saved.endless.run),
        hasBeyond: Boolean(saved.beyond),
        savedDeckIdx: saved.endless?.deck,
        agentStatus,
        watchSeed,
      });
      return;
    }

    const banner = renderWatchBanner(watch);
    if (screen === "table") {
      root.innerHTML = banner + renderTableScreen(gameData, state, uiState);
    } else if (screen === "shop") {
      root.innerHTML = banner + renderShopScreen(gameData, state, uiState);
    } else if (screen === "end") {
      root.innerHTML = banner + renderEndScreen(gameData, state, endRecordInfo, { left: leftTable });
    }
  }

  function enterStateScreen() {
    uiState.selected.clear();
    uiState.tip = null;
    watch.lastVisPicked = -1;
    screen = state.phase === "shop" ? "shop" : state.phase === "over" ? "end" : "table";
    render();
  }

  function startRun(resumeSaved) {
    watch.active = false;
    clearWatchTimer();
    const started = startOrResumeFreeRun(gameData, selectedDeck, { resumeSaved });
    meta = started.meta;
    state = started.state;
    selectedDeck = meta.deck ?? selectedDeck;
    lastTick = Date.now();
    endRecordInfo = null;
    leftTable = false;
    enterStateScreen();
  }

  function startBeyond() {
    const started = startOrResumeBeyondRun(gameData, state, meta);
    if (!started) return;
    meta = started.meta;
    state = started.state;
    lastTick = Date.now();
    endRecordInfo = null;
    leftTable = false;
    enterStateScreen();
  }

  function dispatchAction(action, { persist = true } = {}) {
    if (!state || !meta) return;
    const prevPhase = state.phase;
    const next = stepRun(gameData, state, action);
    if (!next) return;

    bumpElapsed();
    if (watch.active && watch.endlessSeed !== null) watch.endlessTrail.push(action);
    else meta.trail.push(action);
    state = next;
    if (persist) saveActiveRun(meta, state.phase !== "over");

    const group = Math.floor(action / 8192);
    const payload = action % 8192;

    if (state.phase === "over") {
      leftTable = group === 2 && payload === 6;
      const isBeyond = Boolean(meta.base);
      endRecordInfo = !persist || isBeyond ? { isRecord: false, was: 0 } : recordFinishedFreeRun(state.total);
      if (watch.active && watch.endless && state.done && state.b.run.r < 80) {
        const es = ((watch.seed * 1664525 + 1013904223) >>> 0) || 1;
        watch.endlessSeed = es;
        watch.endlessTrail = [];
        watch.log.push(`R24 WON! Continuing Endless (seed ${es})`);
        state = createEndlessContinuation(gameData, state, es);
        sfx.play("won");
        enterStateScreen();
        return;
      }
      if (persist && state.done && !isBeyond) {
        startOrResumeBeyondRun(gameData, state, meta);
      }
      sfx.play(state.done ? "won" : "end");
      enterStateScreen();
      return;
    }

    if (prevPhase === "play" && state.phase === "shop") sfx.play("won");
    else if (group === 0) sfx.play("play");
    else if (group === 1) sfx.play("throw");
    else if (group === 2 && payload < 4) sfx.play("buy");
    else if (group === 3 || group === 4) sfx.play("seal");

    enterStateScreen();
  }

  function toggleCard(origIdx) {
    if (screen !== "table" || !state?.b.run.h[origIdx]) return;
    if (uiState.selected.has(origIdx)) {
      uiState.selected.delete(origIdx);
      sfx.play("back");
    } else if (uiState.selected.size >= 5) {
      return;
    } else {
      uiState.selected.add(origIdx);
      sfx.play("pick");
    }
    render();
  }

  function scheduleWatchStep() {
    clearWatchTimer();
    if (!watch.active || watch.paused || !state || state.phase === "over") return;
    watchTimer = setTimeout(() => stepAgentOnce(), SPEEDS[watch.speedIdx].ms);
  }

  async function stepAgentOnce() {
    if (!watch.active || watchInFlight || !state || state.phase === "over") return;
    watchInFlight = true;
    try {
      let mask = 0;
      for (const idx of uiState.selected) mask |= 1 << idx;

      const res = await fetch("./api/agent-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seed: watch.seed,
          trail: meta.trail.slice(1),
          endlessSeed: watch.endlessSeed,
          endlessTrail: watch.endlessTrail,
          selectedOrigMask: mask,
          lastVisPicked: watch.lastVisPicked,
        }),
      });
      if (!res.ok) {
        watch.paused = true;
        render();
        return;
      }
      const decision = await res.json();
      watch.value = decision.value;
      watch.topProbs = decision.top_probs;
      watch.log.push(`R${state.b.run.r} ${state.phase}: ${decision.label}`);

      const a = decision.action;
      if (a < 13) {
        const sorted = sortHandIndices(state.b.run.h, "rank");
        const origIdx = sorted[a];
        uiState.sortBy = "rank";
        uiState.selected.add(origIdx);
        watch.lastVisPicked = a;
        sfx.play("pick");
        render();
      } else {
        let engineAct = -1;
        if (a === 13) engineAct = encodeAction(0, mask);
        else if (a === 14) engineAct = encodeAction(1, mask);
        else if (a === 15) engineAct = encodeAction(3, mask);
        else if (a === 16) engineAct = encodeAction(4, mask);
        else if (a >= 17 && a <= 20) engineAct = encodeAction(2, a - 17);
        else if (a === 21) engineAct = encodeAction(2, 4);
        else if (a === 22) engineAct = encodeAction(2, 5);
        else if (a >= 23 && a <= 32) engineAct = encodeAction(2, 16 + (a - 23));
        dispatchAction(engineAct, { persist: false });
      }
    } finally {
      watchInFlight = false;
      scheduleWatchStep();
    }
  }

  function startWatch() {
    const input = document.getElementById("watch-seed");
    if (input) watchSeed = Math.max(0, Math.floor(Number(input.value) || 0));
    selectedDeck = 0; // Lone Thorn
    watch.active = true;
    watch.paused = false;
    watch.seed = watchSeed;
    watch.endless = Boolean(agentStatus?.endless);
    watch.endlessSeed = null;
    watch.endlessTrail = [];
    watch.lastVisPicked = -1;
    watch.value = null;
    watch.topProbs = [];
    watch.log = [];

    meta = { mode: "endless", day: "", seed: watch.seed, ranked: false, trail: [encodeAction(5, 0)], ms: 0, deck: 0 };
    state = createRun(gameData, watch.seed, 0, "2026-12-29");
    endRecordInfo = null;
    leftTable = false;
    uiState.sortBy = "rank";
    enterStateScreen();
    scheduleWatchStep();
  }

  const actions = {
    deck: (arg) => {
      selectedDeck = +arg;
      render();
    },
    resume: () => startRun(true),
    "new-free": () => startRun(false),
    onward: () => startBeyond(),
    again: () => (watch.active ? ((watchSeed += 1), startWatch()) : startRun(false)),
    start: () => {
      watch.active = false;
      clearWatchTimer();
      state = null;
      meta = null;
      screen = "start";
      render();
    },
    "watch-rand": () => {
      watchSeed = Math.floor(Math.random() * 10_000_000);
      const input = document.getElementById("watch-seed");
      if (input) input.value = String(watchSeed);
    },
    "watch-start": () => startWatch(),
    "watch-toggle": () => {
      watch.paused = !watch.paused;
      render();
      if (!watch.paused) scheduleWatchStep();
    },
    "watch-step": () => {
      if (watch.paused) stepAgentOnce();
    },
    "watch-speed": () => {
      watch.speedIdx = (watch.speedIdx + 1) % SPEEDS.length;
      watch.speedLabel = SPEEDS[watch.speedIdx].label;
      render();
      scheduleWatchStep();
    },
    "watch-stop": () => actions.start(),
    card: (arg) => !watch.active && toggleCard(+arg),
    play: () => {
      if (!watch.active && uiState.selected.size > 0) dispatchAction(encodeAction(0, encodeIndexMask([...uiState.selected])));
    },
    throw: () => {
      if (!watch.active && uiState.selected.size > 0) dispatchAction(encodeAction(1, encodeIndexMask([...uiState.selected])));
    },
    sort: () => {
      uiState.sortBy = uiState.sortBy === "rank" ? "suit" : "rank";
      render();
    },
    clear: () => {
      if (watch.active) return;
      uiState.selected.clear();
      sfx.play("back");
      render();
    },
    i: (slug) => {
      uiState.tip = uiState.tip?.kind === "i" && uiState.tip.slug === slug ? null : { kind: "i", slug };
      render();
    },
    s: (slug) => {
      uiState.tip = uiState.tip?.kind === "s" && uiState.tip.slug === slug ? null : { kind: "s", slug };
      render();
    },
    use: (slug) => {
      if (watch.active) return;
      const idx = state.b.plan.s.indexOf(slug);
      if (idx < 0) return;
      const mask = SEALS[slug]?.is === "info" ? 0 : encodeIndexMask([...uiState.selected]);
      dispatchAction(encodeAction(3 + idx, mask));
    },
    sell: (slug) => {
      if (watch.active) return;
      const idx = state.b.plan.i.indexOf(slug);
      if (idx >= 0) dispatchAction(encodeAction(2, 16 + idx));
    },
    buy: (arg) => !watch.active && dispatchAction(encodeAction(2, +arg)),
    refresh: () => !watch.active && dispatchAction(encodeAction(2, 4)),
    next: () => !watch.active && dispatchAction(encodeAction(2, 5)),
    hands: () => {
      handsList.innerHTML = renderHandsModal(gameData, state);
      handsDlg.showModal();
    },
    sound: () => {
      uiState.soundOn = sfx.toggle();
      render();
    },
    leave: () => {
      if (watch.active) return actions.start();
      leaveDlg.showModal();
    },
    later: () => {
      leaveDlg.close();
      bumpElapsed();
      saveActiveRun(meta, true);
      actions.start();
    },
    quit: () => {
      leaveDlg.close();
      dispatchAction(encodeAction(2, 6));
    },
    "close-dlg": (_arg, el) => el.closest("dialog")?.close(),
  };

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-do]");
    if (!btn || btn.disabled) return;
    const [cmd, arg = ""] = btn.dataset.do.split(":");
    actions[cmd]?.(arg, btn);
  });

  document.addEventListener("keydown", (e) => {
    if (watch.active || screen !== "table" || handsDlg.open || leaveDlg.open) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      if (uiState.selected.size) {
        uiState.selected.clear();
        render();
      }
      return;
    }
    const act = resolveKeyAction(e.code);
    if (!act) return;
    e.preventDefault();
    if (act[0] === "c") {
      const visIdx = Number(act.slice(1)) - 1;
      const sorted = sortHandIndices(state.b.run.h, uiState.sortBy);
      if (sorted[visIdx] !== undefined) toggleCard(sorted[visIdx]);
    } else if (act === "play") {
      actions.play();
    } else if (act === "throw") {
      actions.throw();
    } else if (act === "sort") {
      actions.sort();
    }
  });

  render();
}

boot();