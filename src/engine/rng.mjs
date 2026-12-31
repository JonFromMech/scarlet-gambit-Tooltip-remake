/**
 * Verbatim 32/64-bit hash PRNG from SpGambitDuel (K).
 * Returns a float in [0, 1).
 */
export function prng(seed, ...args) {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const x of args) {
    h = Math.imul(h ^ (x + 0x7f4a7c15), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
  }
  const hi = Math.floor(seed / 4294967296);
  if (hi) {
    h = Math.imul(h ^ Math.imul(hi, 0x9e3779b1), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
  }
  return h / 4294967296;
}