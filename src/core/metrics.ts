// Time-series sampling and summary metrics for charts and comparison.
// These are pure read functions over Simulation state.

import { Simulation } from "./simulation";
import type { Character, SimulationConfig } from "./types";

export type CharSnapshot = {
  energy: number;
  hunger: number;
  mood: number;
  stress: number;
  socialComfort: number;
  physicalWellbeing: number;
  cash: number;
  attitude: number;
  exposure: number; // current concentration (indoor-adjusted)
  accumulatedExposure: number;
};

export type HistorySample = {
  minute: number;
  avgPollution: number;
  maxPollution: number;
  chars: Record<string, CharSnapshot>;
};

export type CharSummary = {
  cash: number;
  physicalWellbeing: number;
  stress: number;
  attitude: number;
  accumulatedExposure: number;
  workMinutes: number;
  mealsEaten: number;
  careVisits: number;
  socialInteractions: number;
  income: number;
  expenses: number;
};

export type Summary = {
  factoryCash: number;
  minute: number;
  avgPollution: number;
  maxPollution: number;
  chars: Record<string, CharSummary>;
};

function charSnapshot(c: Character): CharSnapshot {
  return {
    energy: c.needs.energy,
    hunger: c.needs.hunger,
    mood: c.needs.mood,
    stress: c.needs.stress,
    socialComfort: c.needs.socialComfort,
    physicalWellbeing: c.needs.physicalWellbeing,
    cash: c.household.cashMinor,
    attitude: c.attitude.supportEmissionControls,
    exposure: c.exposure.currentConcentration,
    accumulatedExposure: c.exposure.accumulatedExposure,
  };
}

export function snapshot(sim: Simulation): HistorySample {
  let total = 0;
  let max = 0;
  for (let x = 0; x < sim.world.width; x++) {
    for (let z = 0; z < sim.world.height; z++) {
      const v = sim.pollution.grid[x][z];
      total += v;
      if (v > max) max = v;
    }
  }
  const avg = total / (sim.world.width * sim.world.height);
  const chars: Record<string, CharSnapshot> = {};
  for (const c of sim.characters) chars[c.id] = charSnapshot(c);
  return { minute: sim.clock.totalMinutes, avgPollution: avg, maxPollution: max, chars };
}

export function summarize(sim: Simulation): Summary {
  let total = 0;
  let max = 0;
  for (let x = 0; x < sim.world.width; x++) {
    for (let z = 0; z < sim.world.height; z++) {
      const v = sim.pollution.grid[x][z];
      total += v;
      if (v > max) max = v;
    }
  }
  const chars: Record<string, CharSummary> = {};
  for (const c of sim.characters) {
    let income = 0;
    let expenses = 0;
    for (const e of c.household.ledger) {
      if (e.amount > 0) income += e.amount;
      else expenses += -e.amount;
    }
    chars[c.id] = {
      cash: c.household.cashMinor,
      physicalWellbeing: c.needs.physicalWellbeing,
      stress: c.needs.stress,
      attitude: c.attitude.supportEmissionControls,
      accumulatedExposure: c.exposure.accumulatedExposure,
      workMinutes: c.stats.workMinutes,
      mealsEaten: c.stats.mealsEaten,
      careVisits: c.stats.careVisits,
      socialInteractions: c.stats.socialInteractions,
      income,
      expenses,
    };
  }
  return {
    factoryCash: sim.factory.cashMinor,
    minute: sim.clock.totalMinutes,
    avgPollution: total / (sim.world.width * sim.world.height),
    maxPollution: max,
    chars,
  };
}

export type RunResult = {
  samples: HistorySample[];
  summary: Summary;
  sim: Simulation;
};

export function runWithHistory(
  config: SimulationConfig | Simulation,
  minutes: number,
  sampleEvery = 60,
): RunResult {
  const sim = config instanceof Simulation ? config.clone() : new Simulation(config);
  const samples: HistorySample[] = [snapshot(sim)];
  for (let i = 0; i < minutes; i++) {
    sim.step();
    if ((i + 1) % sampleEvery === 0) samples.push(snapshot(sim));
  }
  if ((minutes % sampleEvery) !== 0) samples.push(snapshot(sim));
  return { samples, summary: summarize(sim), sim };
}

/** Collect crossed simulated-hour boundaries, independently of UI frame batching. */
export function advanceWithSampling(sim: Simulation, minutes: number, history: HistorySample[], interval = 60, limit = 2000): void {
  if (!Number.isInteger(minutes) || minutes < 0 || !Number.isInteger(interval) || interval < 1) throw new Error("Invalid sampling interval or advance duration.");
  for (let i = 0; i < minutes; i++) {
    sim.step();
    if (sim.clock.totalMinutes % interval === 0) history.push(snapshot(sim));
    if (history.length > limit) history.shift();
  }
}
