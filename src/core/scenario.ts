// Paired branches copy the current source, including custom people, edited world,
// parameters, clock and RNG. They never mutate the live simulation.
import { runWithHistory, summarize, type RunResult, type Summary } from "./metrics";
import { Simulation } from "./simulation";
import { SeededRng, hashString } from "./rng";
import type { SimulationConfig } from "./types";

export type ExperimentSource = string | SimulationConfig | Simulation;
export type Comparison = {
  seed: string; minutes: number; startMinute: number; population: number;
  baseline: RunResult; intervention: RunResult;
};
function copySource(source: ExperimentSource): Simulation {
  if (source instanceof Simulation) return source.clone();
  return new Simulation(typeof source === "string" ? { seed: source } : source);
}
function requireDuration(minutes: number): void {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 7 * 1440) throw new Error("Choose a duration between one minute and seven days.");
}
export function compareIntervention(source: ExperimentSource, minutes: number, sampleEvery = 60): Comparison {
  requireDuration(minutes);
  const start = copySource(source);
  const baseline = start.clone(); baseline.setFilterOperating(false);
  const intervention = start.clone();
  if (intervention.factory.filterInstalled) intervention.setFilterOperating(true);
  else if (!intervention.installFilter()) throw new Error(`Comparison not run: the factory needs ${intervention.params.filterInstallCost} credits to install the filter. The live simulation is unchanged.`);
  return { seed: start.seed, minutes, startMinute: start.clock.totalMinutes, population: start.characters.length,
    baseline: runWithHistory(baseline, minutes, sampleEvery), intervention: runWithHistory(intervention, minutes, sampleEvery) };
}
export function runBatch(source: ExperimentSource, runs: number, minutes: number, filterOperating?: boolean): Summary[] {
  requireDuration(minutes);
  if (!Number.isInteger(runs) || runs < 1 || runs > 20) throw new Error("Choose 1–20 experiment runs.");
  const start = copySource(source); const out: Summary[] = [];
  for (let i = 0; i < runs; i++) {
    const plain = JSON.parse(JSON.stringify(start.toPlain())) as ReturnType<Simulation["toPlain"]>;
    plain.rng = new SeededRng(hashString(`${start.seed}-trial-${i}`)).getState();
    const sim = Simulation.fromPlain(plain);
    if (filterOperating === true && !sim.factory.filterInstalled && !sim.installFilter()) throw new Error("The factory cannot afford the requested intervention.");
    if (filterOperating !== undefined) sim.setFilterOperating(filterOperating);
    sim.advance(minutes); out.push(summarize(sim));
  }
  return out;
}
export type { RunResult, Summary };
