let cached = null;

export async function loadOracle() {
  if (cached) return cached;

  if (!globalThis.document) {
    globalThis.document = {
      documentElement: { lang: "en" },
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      hidden: false,
    };
  }
  if (!globalThis.location) {
    globalThis.location = { hash: "", pathname: "/", origin: "http://localhost", search: "" };
  }
  if (!globalThis.addEventListener) {
    globalThis.addEventListener = () => {};
  }
  if (!globalThis.localStorage) {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
  }

  const math = await import("./verbatim/gambit-math.BCgHfCMr.js");
  const runHtml = await import("./verbatim/gambit-run-html.D4Iz1sBB.js");
  const duel = await import("./verbatim/SpGambitDuel.astro_astro_type_script_index_0_lang.C9hnlMUo.js");
  const live = await import("./verbatim/gambit-live.BHUib50p.js");

  cached = { math, runHtml, duel, live };
  return cached;
}