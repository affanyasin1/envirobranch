// Issue-specific attitudes. One attitude is implemented: support for factory
// emission controls. It changes only through perceived experience and known
// information, and is recorded in the event log so the cause is inspectable.
// Workers weigh wages against exposure, producing mixed views.

import type { Character, SimContext } from "./types";

const clamp = (v: number) => Math.min(1, Math.max(-1, v));

function recentAvg(history: number[], n: number): number {
  if (history.length === 0) return 0;
  const slice = history.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

/** Whether a character's livelihood depends on the factory wage. */
function isFactoryWorker(char: Character): boolean {
  return char.role === "Factory worker";
}

/** Slow hourly drift driven by ongoing personal exposure and information. */
export function stepAttitude(sim: SimContext, char: Character): number {
  const a = char.attitude.supportEmissionControls;
  const avgExposure = recentAvg(char.exposure.exposureHistory, 24);

  let delta = 0;
  if (char.beliefs.perceivesBadAir || avgExposure > 1.5) {
    const urgency = Math.min(1, avgExposure / 6);
    delta += 0.004 * urgency; // personal experience supports controls
  }
  if (char.beliefs.informedAboutHealth) delta += 0.002; // learned health link
  if (isFactoryWorker(char)) delta *= 0.4; // wages weigh against personal discomfort
  if (char.beliefs.knowsFilterInstalled) delta *= 0.7; // a filter is already in place

  const before = char.attitude.supportEmissionControls;
  char.attitude.supportEmissionControls = clamp(before + delta);
  return char.attitude.supportEmissionControls - before;
}

/** Discrete, recorded shift when a character first personally perceives bad air. */
export function recordFirstBadAir(sim: SimContext, char: Character): boolean {
  if (char.beliefs.perceivesBadAir) return false;
  char.beliefs.perceivesBadAir = true;
  // Direct experience nudges support up immediately (recorded, bounded).
  char.attitude.supportEmissionControls = clamp(char.attitude.supportEmissionControls + 0.1);
  return true;
}

/** Discrete, recorded shift when a character learns the filter was installed. */
export function recordFilterInstalled(sim: SimContext, char: Character): boolean {
  if (char.beliefs.knowsFilterInstalled) return false;
  char.beliefs.knowsFilterInstalled = true;
  const gain = isFactoryWorker(char) ? 0.03 : 0.12;
  char.attitude.supportEmissionControls = clamp(char.attitude.supportEmissionControls + gain);
  return true;
}
