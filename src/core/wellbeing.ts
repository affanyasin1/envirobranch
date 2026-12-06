// Simplified physical wellbeing with delayed effects and recovery.
// Wellbeing changes hourly and depends on a *lagged* exposure history plus
// food, rest, housing and care. All thresholds and rates are illustrative
// assumptions, documented in docs/model.md — not medical claims.

import type { Character, SimContext } from "./types";

const BOUND = { min: 0, max: 100 };
const clamp = (v: number) => Math.min(BOUND.max, Math.max(BOUND.min, v));

function recentAvg(history: number[], n: number): number {
  if (history.length === 0) return 0;
  const slice = history.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

/** Apply one hour of wellbeing dynamics. Returns the applied change. */
export function stepWellbeing(sim: SimContext, char: Character): number {
  const n = char.needs;
  const exposureAvg = recentAvg(char.exposure.exposureHistory, 24);

  let delta = 0.4; // baseline recovery toward full health

  if (n.hunger < 40) delta -= 0.25; // poor nutrition
  if (n.energy < 30) delta -= 0.2; // sustained fatigue

  // Delayed exposure effect: only the trailing 24-hour average matters, so a
  // brief spike has little effect while persistent pollution does.
  const exposureThreshold = 2.0;
  if (exposureAvg > exposureThreshold) {
    delta -= 0.35 * Math.min(1, (exposureAvg - exposureThreshold) / 6);
  }

  // Housing/rest protective factor: resting indoors at home aids recovery.
  const atHomeIndoors =
    char.currentAction.type === "rest" &&
    char.path.length === 0 &&
    sim.world.cells[Math.floor(char.pos.x)]?.[Math.floor(char.pos.z)]?.structure === "home";
  if (atHomeIndoors) delta += 0.2;

  const before = n.physicalWellbeing;
  n.physicalWellbeing = clamp(n.physicalWellbeing + delta);
  return n.physicalWellbeing - before;
}
