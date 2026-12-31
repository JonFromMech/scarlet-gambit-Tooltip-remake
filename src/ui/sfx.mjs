const SOUND_KEY = "tt-sg-sound";

export function createSfxPlayer(storage = globalThis.localStorage) {
  let enabled = true;
  try {
    enabled = storage?.getItem(SOUND_KEY) !== "off";
  } catch {}

  let ctx = null;
  const ensureCtx = () => {
    if (!enabled || typeof globalThis.AudioContext !== "function") return null;
    if (!ctx) ctx = new globalThis.AudioContext();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  };

  const tone = (freq, dur = 0.08, type = "triangle", gainVal = 0.08, delay = 0) => {
    const audio = ensureCtx();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + dur);
  };

  return {
    isEnabled: () => enabled,
    toggle() {
      enabled = !enabled;
      try {
        storage?.setItem(SOUND_KEY, enabled ? "on" : "off");
      } catch {}
      return enabled;
    },
    play(name) {
      if (!enabled) return;
      if (name === "pick") tone(520, 0.05, "sine", 0.06);
      else if (name === "back") tone(360, 0.05, "sine", 0.05);
      else if (name === "play") {
        tone(440, 0.07, "triangle", 0.07, 0);
        tone(587, 0.09, "triangle", 0.07, 0.06);
      } else if (name === "throw") tone(240, 0.09, "sine", 0.06);
      else if (name === "buy" || name === "seal") {
        tone(587, 0.07, "triangle", 0.07, 0);
        tone(784, 0.11, "triangle", 0.07, 0.06);
      } else if (name === "won") {
        tone(523, 0.1, "triangle", 0.08, 0);
        tone(659, 0.1, "triangle", 0.08, 0.08);
        tone(784, 0.16, "triangle", 0.09, 0.16);
      } else if (name === "end") {
        tone(330, 0.14, "sawtooth", 0.05, 0);
        tone(247, 0.22, "sawtooth", 0.05, 0.12);
      }
    },
  };
}