import { parseCard } from "../engine/cards.mjs";
import { HAND_SLUGS } from "../engine/constants.mjs";
import { GROWING_INFORMANTS, isMultiplicativeInformant, sortInformantOrder } from "../engine/informants.mjs";
import { scaleHandBase } from "../engine/scoring.mjs";
import {
  computeRoundRewards,
  getRefreshCost,
  getRoundGoal,
  getRunLimits,
  informantSellPrice,
  parseOffer,
  SEALS,
} from "../engine/shop.mjs";
import { canBuyReason, evalHandInState } from "../engine/run.mjs";
import { sortHandIndices } from "../engine/advisor.mjs";

export const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const fmtNum = (n) => new Intl.NumberFormat("en-US").format(n ?? 0);

const SUIT_META = {
  r: { symbol: "🌹", name: "Rose", cls: "suit-r" },
  m: { symbol: "🌙", name: "Moon", cls: "suit-m" },
  f: { symbol: "🪶", name: "Feather", cls: "suit-f" },
  n: { symbol: "❄️", name: "Snowflake", cls: "suit-n" },
};

const INSIGNIA_SHORT = {
  s: "Seize +30c",
  b: "Bellow +4i",
  w: "Morph Wild",
  x: "Sacrifice ×2",
  l: "Lurk ×1.5",
  h: "Bind +3m",
  o: "Chance",
  c: "Chaos +50c",
};

const EFFECT_SHORT = {
  f: "Fear +50c",
  u: "Cunning +10i",
  d: "Delight ×1.5",
  v: "Fervour +1 slot",
};

const REWARD_LABELS = {
  win: "Victory",
  plays: "Plays left",
  discards: "Discards left",
  bonus: "Bonus Info",
  bind: "Bind",
};

export function renderCardInner(cardId) {
  const c = parseCard(cardId);
  const rawSuit = cardId.replace(/^(10|.)/, "")[0];
  const suit = SUIT_META[rawSuit] ?? { symbol: "✦", name: "Chaos", cls: "suit-c" };
  const isChaos = c.ins === "c";
  const rankLabel = isChaos ? "CHAOS" : c.r;
  const insText = c.ins && !isChaos ? INSIGNIA_SHORT[c.ins] : "";
  const effText = c.eff ? EFFECT_SHORT[c.eff] : "";
  return `
    <span class="card-face ${suit.cls}${isChaos ? " is-chaos" : ""}">
      <span class="card-top"><b>${esc(rankLabel)}</b><i>${suit.symbol}</i></span>
      <span class="card-mid">${suit.symbol}</span>
      <span class="card-badges">
        ${insText ? `<em class="badge-ins">${esc(insText)}</em>` : ""}
        ${effText ? `<em class="badge-eff">${esc(effText)}</em>` : ""}
      </span>
    </span>
  `;
}

export function renderStartScreen(gameData, { selectedDeck, bestScore, hasSaved, hasBeyond, savedDeckIdx, agentStatus = null, watchSeed = 1000000 }) {
  const deck = gameData.decks[selectedDeck] ?? gameData.decks[0];
  const savedDeck = savedDeckIdx !== undefined ? gameData.decks[savedDeckIdx] : null;
  return `
    <section class="sg-start">
      <div class="sg-hero">
        <p class="sg-kicker">Silver Palace · Tooltip.GG 1:1 Remake</p>
        <h1>Scarlet Gambit</h1>
        <p class="sg-lede">Free Table mode — build Informants, shape your deck with Wax Seals, and defeat Red Rose through Round 24 (and beyond).</p>
      </div>
      <div class="sg-panel">
        <div class="sg-panel-head">
          <h2>Free Table</h2>
          ${bestScore ? `<span class="sg-record">Your record: <b>${fmtNum(bestScore)}</b></span>` : `<span class="sg-record">No finished runs yet</span>`}
        </div>
        <div class="sg-deck-grid" role="group" aria-label="Choose your deck">
          ${gameData.decks
            .map(
              (d, idx) => `
              <button type="button" class="sg-deck-btn${idx === selectedDeck ? " is-selected" : ""}" data-do="deck:${idx}" aria-pressed="${idx === selectedDeck}">
                <span class="sg-deck-who">${esc(d.who)}</span>
                <strong>${esc(d.name)}</strong>
                <small>${d.informants} Informant slots</small>
              </button>`
            )
            .join("")}
        </div>
        <div class="sg-deck-desc">
          <strong>${esc(deck.name)} (${esc(deck.who)}):</strong> ${esc(deck.effect)}
        </div>
        <div class="sg-start-actions">
          ${
            hasSaved
              ? `<button type="button" class="sg-btn is-gold" data-do="resume">Resume saved run${savedDeck ? ` (${esc(savedDeck.name)})` : ""}</button>
                 <button type="button" class="sg-btn" data-do="new-free">Start new run</button>`
              : `<button type="button" class="sg-btn is-gold" data-do="new-free">Play now</button>`
          }
          ${hasBeyond ? `<button type="button" class="sg-btn" data-do="onward">Continue past Round 24</button>` : ""}
        </div>
        ${
          agentStatus?.available
            ? `<div class="sg-watch-box">
                 <div>
                   <strong>Watch Trained Agent</strong>
                   <small>${esc(agentStatus.name)} (held-out R24: ${(agentStatus.r24_rate * 100).toFixed(1)}%${agentStatus.endless && agentStatus.mean_round ? ` · mean R${agentStatus.mean_round.toFixed(1)}` : ""} · Lone Thorn)</small>
                 </div>
                 <div class="sg-watch-controls">
                   <label>Seed <input type="number" id="watch-seed" value="${esc(watchSeed)}" min="0" step="1"></label>
                   <button type="button" class="sg-btn" data-do="watch-rand">Random seed</button>
                   <button type="button" class="sg-btn is-gold" data-do="watch-start">Watch agent play</button>
                 </div>
               </div>`
            : ""
        }
      </div>
    </section>
  `;
}

function renderSlots(kind, gameData, state, { showSell = false } = {}) {
  const { plan, run } = state.b;
  const limits = getRunLimits(gameData, state.b);
  const slugs = kind === "i" ? sortInformantOrder(plan.i, run.e) : plan.s;
  const maxSlots = kind === "i" ? Math.max(limits.places, slugs.length) : 2;

  return Array.from({ length: maxSlots }, (_, idx) => {
    const slug = slugs[idx];
    if (!slug) {
      return `<div class="sg-slot is-empty"><span>${kind === "i" ? "Informant" : "Seal"}</span></div>`;
    }
    const def = (kind === "i" ? gameData.informants : gameData.seals).find((x) => x.slug === slug);
    const grow = kind === "i" ? GROWING_INFORMANTS[slug] : null;
    const eff = run.e?.[slug];
    const growVal = grow ? (run.w?.[slug] ?? grow.from) : 0;
    const multCls = kind === "i" && isMultiplicativeInformant(slug, eff) ? " is-mult" : "";
    const sell = showSell && kind === "i" ? informantSellPrice(gameData, slug, eff) : 0;
    return `
      <button type="button" class="sg-slot${eff ? " is-eff" : ""}${multCls}" data-do="${kind}:${esc(slug)}" title="${esc(def.name)}: ${esc(def.does)}">
        <strong class="sg-slot-name">${esc(def.name)}</strong>
        ${grow ? `<small class="sg-slot-stat">${grow.unit === "p" ? `×${growVal}` : `+${fmtNum(growVal)}`}</small>` : ""}
        ${eff ? `<small class="sg-slot-eff">${esc(EFFECT_SHORT[eff] ?? eff)}</small>` : ""}
        ${sell ? `<small class="sg-slot-sell">Sell +${sell}</small>` : ""}
      </button>
    `;
  }).join("");
}

export function renderTip(kind, slug, gameData, state, selectedCount) {
  if (!slug) return "";
  const def = (kind === "i" ? gameData.informants : gameData.seals).find((x) => x.slug === slug);
  if (!def) return "";
  const eff = state.b.run.e?.[slug];
  const effName = eff ? EFFECT_SHORT[eff] : "";
  if (kind === "i") {
    const sellBtn =
      state.phase === "shop"
        ? `<button type="button" class="sg-btn" data-do="sell:${esc(slug)}">Sell for +${informantSellPrice(gameData, slug, eff)} Info</button>`
        : "";
    return `
      <div class="sg-tip-box">
        <div>
          <strong>${esc(def.name)}${effName ? ` <em>(${esc(effName)})</em>` : ""}</strong>
          <p>${esc(def.does)}</p>
        </div>
        ${sellBtn}
      </div>
    `;
  }
  const seal = SEALS[slug];
  const canUse =
    seal.is === "info" ||
    (state.phase === "play" && selectedCount > 0 && selectedCount <= seal.n && (seal.is !== "copy" || state.b.run.h.length < 13));
  const hint =
    state.phase !== "play"
      ? "Used during a round, on your cards."
      : seal.is === "copy" && state.b.run.h.length >= 13
        ? "Hand is already at 13 cards."
        : seal.is === "info"
          ? "Ready to double Insider Info."
          : `Select 1 to ${seal.n} card(s) first.`;
  return `
    <div class="sg-tip-box">
      <div>
        <strong>${esc(def.name)}</strong>
        <p>${esc(def.does)} <small>(${esc(hint)})</small></p>
      </div>
      <button type="button" class="sg-btn is-gold" data-do="use:${esc(slug)}"${canUse ? "" : " disabled"}>Use seal</button>
    </div>
  `;
}

export function renderTableScreen(gameData, state, uiState) {
  const { run, plan } = state.b;
  const limits = getRunLimits(gameData, state.b);
  const goal = getRoundGoal(gameData, run);
  const pct = Math.min(100, (100 * run.y) / Math.max(1, goal));
  const remaining = Math.max(0, goal - run.y);
  const sortedIndices = sortHandIndices(run.h, uiState.sortBy);
  const selected = [...uiState.selected];
  const evalRes = selected.length ? evalHandInState(gameData, state, selected) : null;
  const handDef = evalRes ? gameData.hands.find((h) => h.slug === evalRes.type) : null;
  const scaledBase = handDef ? scaleHandBase(handDef, evalRes.lv) : null;
  const deckCount = run.h.length + run.x.length + state.pile.length;

  return `
    <section class="sg-table">
      <header class="sg-hud">
        <div class="sg-hud-left">
          <button type="button" class="sg-btn-sm" data-do="leave">Leave</button>
          <button type="button" class="sg-btn-sm" data-do="hands">The hands</button>
          <button type="button" class="sg-btn-sm" data-do="sound">${uiState.soundOn ? "Sound: On" : "Sound: Off"}</button>
        </div>
        <div class="sg-hud-center">
          <div class="sg-round-row">
            <strong>Round ${run.r}${run.r > 24 ? " (Endless)" : "/24"}</strong>
            <span>Score: <b>${fmtNum(run.y)}</b> / ${fmtNum(goal)}</span>
            <span>${fmtNum(remaining)} to go</span>
          </div>
          <div class="sg-gauge"><i style="width:${pct}%"></i></div>
        </div>
        <div class="sg-hud-right">
          <span class="sg-pill">Total: <b>${fmtNum(state.total)}</b></span>
          <span class="sg-pill is-info">Info: <b>${fmtNum(run.m)}</b></span>
        </div>
      </header>

      <div class="sg-slots-row">
        <div class="sg-slot-group">
          <small>Informants ${plan.i.length}/${limits.places}</small>
          <div class="sg-slots">${renderSlots("i", gameData, state)}</div>
        </div>
        <div class="sg-slot-group is-seals">
          <small>Wax Seals ${plan.s.length}/2</small>
          <div class="sg-slots">${renderSlots("s", gameData, state)}</div>
        </div>
      </div>

      ${uiState.tip ? renderTip(uiState.tip.kind, uiState.tip.slug, gameData, state, selected.length) : ""}

      <div class="sg-preview">
        ${
          evalRes && handDef
            ? `<div class="sg-preview-hand">
                 <strong>${esc(handDef.name)} <small>(Lv. ${evalRes.lv})</small></strong>
                 <span class="sg-calc">
                   <b class="is-c">${fmtNum(evalRes.c)}</b> × <b class="is-i">${fmtNum(Math.round(evalRes.i * 100) / 100)}</b>
                   = <b class="is-total">${fmtNum(evalRes.score)}</b>
                 </span>
                 <small class="sg-base-note">Base Lv.${evalRes.lv}: ${fmtNum(scaledBase.chips)} × ${fmtNum(scaledBase.integrity)}${
                   evalRes.by.length ? ` · Triggers: ${evalRes.by.map((b) => gameData.informants.find((x) => x.slug === b.slug)?.name ?? b.slug).join(", ")}` : ""
                 }</small>
               </div>`
            : `<div class="sg-preview-hand"><strong>Choose 1 to 5 cards</strong><small>Keys: 1-8 pick · F/Enter play · D/Backspace discard · S sort</small></div>`
        }
      </div>

      <div class="sg-controls">
        <button type="button" class="sg-btn" data-do="throw"${selected.length && run.q > 0 ? "" : " disabled"}>Discard (${run.q})</button>
        <button type="button" class="sg-btn is-gold" data-do="play"${selected.length ? "" : " disabled"}>Play (${run.p})</button>
        <button type="button" class="sg-btn-sm" data-do="sort">Sort: ${uiState.sortBy === "rank" ? "By rank" : "By suit"}</button>
        <button type="button" class="sg-btn-sm" data-do="clear"${selected.length ? "" : " disabled"}>Reset</button>
        <span class="sg-deck-pill">Deck: ${state.pile.length}/${deckCount}</span>
      </div>

      <ul class="sg-hand">
        ${sortedIndices
          .map((origIdx, visIdx) => {
            const id = run.h[origIdx];
            const up = uiState.selected.has(origIdx);
            return `
              <li class="${up ? "is-up" : ""}">
                <button type="button" class="sg-card" data-do="card:${origIdx}" aria-pressed="${up}">
                  ${renderCardInner(id)}
                  ${visIdx < 9 ? `<kbd>${visIdx + 1}</kbd>` : ""}
                </button>
              </li>
            `;
          })
          .join("")}
      </ul>
    </section>
  `;
}

export function renderShopScreen(gameData, state, uiState) {
  const { run } = state.b;
  const rewards = state.won?.length ? state.won : computeRoundRewards(gameData, state.b);
  const refreshCost = getRefreshCost(run);
  const nextGoal = getRoundGoal(gameData, run);

  return `
    <section class="sg-shop">
      <header class="sg-shop-head">
        <div>
          <h2>Table Service</h2>
          <p>Round ${run.r - 1} won! Next: Round ${run.r} (${fmtNum(nextGoal)} to beat)</p>
        </div>
        <ul class="sg-rewards">
          ${rewards
            .map(
              (r) =>
                `<li>${esc(REWARD_LABELS[r.slug] ?? gameData.informants.find((x) => x.slug === r.slug)?.name ?? r.slug)} <b>+${r.n}</b></li>`
            )
            .join("")}
        </ul>
        <div class="sg-pill is-info">Info: <b>${fmtNum(run.m)}</b></div>
      </header>

      <ul class="sg-offers">
        ${run.o
          .map((tok, slotIdx) => {
            const offer = parseOffer(gameData, tok);
            if (!offer) return `<li class="sg-offer is-gone"><span>Taken</span></li>`;
            const reason = canBuyReason(gameData, state, offer);
            const handDef = offer.k === "l" ? gameData.hands.find((h) => h.slug === offer.slug) : null;
            const itemDef =
              offer.k === "i"
                ? gameData.informants.find((i) => i.slug === offer.slug)
                : offer.k === "s"
                  ? gameData.seals.find((s) => s.slug === offer.slug)
                  : null;
            const title = handDef ? handDef.drink : itemDef.name;
            const kindLabel =
              offer.k === "l" ? "Lager Shandy" : offer.k === "s" ? "Wax Seal" : gameData.words.rarity[itemDef.rarity - 1];
            const lv = handDef ? run.v[HAND_SLUGS.indexOf(handDef.slug)] : 0;
            const desc = handDef
              ? `${handDef.name}: level ${lv} -> ${lv + 1}, +${handDef.up.chips} Chips and +${handDef.up.integrity} Integrity.`
              : itemDef.does;
            const effLabel = offer.eff ? EFFECT_SHORT[offer.eff] : "";
            const reasonText = { dear: "Too dear", full: "No place left", own: "Already yours" }[reason] ?? "Buy";

            return `
              <li class="sg-offer is-${offer.k}">
                <div class="sg-offer-top">
                  <small>${esc(kindLabel)}${effLabel ? ` · <em>${esc(effLabel)}</em>` : ""}</small>
                  <h4>${esc(title)}</h4>
                  <p>${esc(desc)}</p>
                </div>
                <button type="button" class="sg-btn is-gold" data-do="buy:${slotIdx}"${reason ? " disabled" : ""}>
                  ${esc(reasonText)} (${offer.price} Info)
                </button>
              </li>
            `;
          })
          .join("")}
      </ul>

      ${uiState.tip ? renderTip(uiState.tip.kind, uiState.tip.slug, gameData, state, 0) : ""}

      <footer class="sg-shop-foot">
        <div class="sg-slot-group">
          <small>Your Informants (click to inspect or sell)</small>
          <div class="sg-slots">${renderSlots("i", gameData, state, { showSell: true })}</div>
        </div>
        <div class="sg-slot-group is-seals">
          <small>Your Wax Seals</small>
          <div class="sg-slots">${renderSlots("s", gameData, state)}</div>
        </div>
        <div class="sg-shop-go">
          <button type="button" class="sg-btn" data-do="refresh"${run.m < refreshCost ? " disabled" : ""}>Reroll offers (${refreshCost} Info)</button>
          <button type="button" class="sg-btn is-gold" data-do="next">Next round</button>
        </div>
      </footer>
    </section>
  `;
}

export function renderEndScreen(gameData, state, recordInfo, { left = false } = {}) {
  const roundsWon = state.done ? state.b.run.r : Math.max(0, state.b.run.r - 1);
  const bestHandDef = state.best ? gameData.hands.find((h) => h.slug === state.best.type) : null;
  const heading = state.done ? "You beat Red Rose!" : left ? "You left the table" : "Red Rose wins this one";
  return `
    <section class="sg-end">
      <h2>${esc(heading)}</h2>
      <p class="sg-end-score"><strong>${fmtNum(state.total)}</strong><span>points scored</span></p>
      ${recordInfo?.isRecord ? `<p class="sg-new-rec">New record! (Previous best: ${fmtNum(recordInfo.was)})</p>` : ""}
      <ul class="sg-end-stats">
        <li>${roundsWon} round${roundsWon === 1 ? "" : "s"} won</li>
        ${bestHandDef ? `<li>Best hand: ${esc(bestHandDef.name)} (${fmtNum(state.best.score)})</li>` : ""}
      </ul>
      ${
        state.b.plan.i.length
          ? `<div class="sg-end-team">${state.b.plan.i
              .map((slug) => `<span class="sg-pill">${esc(gameData.informants.find((i) => i.slug === slug)?.name ?? slug)}</span>`)
              .join("")}</div>`
          : ""
      }
      <div class="sg-end-actions">
        <button type="button" class="sg-btn is-gold" data-do="again">Play again</button>
        ${state.done ? `<button type="button" class="sg-btn" data-do="onward">Go on for fun (Round 25+)</button>` : ""}
        <button type="button" class="sg-btn" data-do="start">Back to start</button>
      </div>
    </section>
  `;
}

export function renderHandsModal(gameData, state) {
  return gameData.hands
    .map((h, idx) => {
      const lv = state.b.run.v[idx];
      const scaled = scaleHandBase(h, lv);
      return `
        <li>
          <div><strong>${esc(h.name)}</strong><small>${esc(h.rule)}</small></div>
          <span>Lv. ${lv}</span>
          <span><b>${fmtNum(scaled.chips)}</b> × <b>${fmtNum(scaled.integrity)}</b></span>
        </li>
      `;
    })
    .join("");
}
export function renderWatchBanner(watch) {
  if (!watch?.active) return "";
  const probs = (watch.topProbs ?? [])
    .map((p) => `<span class="sg-prob">${esc(p.label)} <b>${(p.prob * 100).toFixed(1)}%</b></span>`)
    .join("");
  const logs = (watch.log ?? [])
    .slice(-5)
    .reverse()
    .map((l) => `<li>${esc(l)}</li>`)
    .join("");
  return `
    <aside class="sg-watch-bar">
      <div class="sg-watch-top">
        <div>
          <strong>Agent Watch</strong>
          <span class="sg-pill">Seed: <b>${esc(watch.seed)}</b></span>
          ${watch.value !== null ? `<span class="sg-pill">V(s): <b>${watch.value.toFixed(2)}</b></span>` : ""}
        </div>
        <div class="sg-watch-btns">
          <button type="button" class="sg-btn-sm is-gold" data-do="watch-toggle">${watch.paused ? "Play" : "Pause"}</button>
          <button type="button" class="sg-btn-sm" data-do="watch-step"${watch.paused ? "" : " disabled"}>Step</button>
          <button type="button" class="sg-btn-sm" data-do="watch-speed">Speed: ${esc(watch.speedLabel)}</button>
          <button type="button" class="sg-btn-sm" data-do="watch-stop">Exit watch</button>
        </div>
      </div>
      ${probs ? `<div class="sg-watch-probs"><small>Policy top choices:</small>${probs}</div>` : ""}
      ${logs ? `<ul class="sg-watch-log">${logs}</ul>` : ""}
    </aside>
  `;
}