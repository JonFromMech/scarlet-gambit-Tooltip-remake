import { readFileSync } from "node:fs";
import { buildEffectiveGameData } from "./lounge.mjs";

export function loadRawGameData(jsonUrl = new URL("../../data/game_data.json", import.meta.url)) {
  return JSON.parse(readFileSync(jsonUrl, "utf8"));
}

export { buildEffectiveGameData };