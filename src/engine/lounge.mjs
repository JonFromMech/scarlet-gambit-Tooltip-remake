/**
 * Mirrors SpGambitDuel's Qe(e):
 * Takes the last lounge ("scarlet-depths") and extends goals to 80 rounds
 * by multiplying the previous goal by 1.5 and rounding up to the nearest 5000.
 */
export function buildEffectiveGameData(raw) {
  const lastLounge = raw.lounges[raw.lounges.length - 1];
  const goals = [...lastLounge.goals];
  while (goals.length < 80) {
    goals.push(Math.ceil((goals[goals.length - 1] * 1.5) / 5000) * 5000);
  }
  return {
    ...raw,
    lounges: [{ ...lastLounge, goals }],
  };
}