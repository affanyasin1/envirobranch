// Simplified spatial air-pollution model.
// Sources emit onto a grid; concentration then diffuses to neighbors and
// decays. Open boundaries let pollution escape at the edges. Units are
// abstract "AQ units" — they are NOT real-world concentrations.

import { BOUNDS } from "./constants";
import type { PollutionState, SimContext } from "./types";

export function initPollution(sim: SimContext): PollutionState {
  const grid: number[][] = [];
  for (let x = 0; x < sim.world.width; x++) {
    grid[x] = new Array(sim.world.height).fill(0);
  }
  return {
    grid,
    diffusion: sim.params.pollutionDiffusion,
    decay: sim.params.pollutionDecay,
    indoorFactor: sim.params.indoorExposureFactor,
  };
}

export function stepPollution(sim: SimContext, dtMinutes: number): void {
  const p = sim.pollution;
  const w = sim.world.width;
  const h = sim.world.height;

  // 1. Emissions from every pollution-source object.
  for (const o of sim.world.objects) {
    if (o.kind !== "pollution-source" || !o.emission) continue;
    const x = o.cell.x;
    const z = o.cell.z;
    if (x < 0 || x >= w || z < 0 || z >= h) continue;
    p.grid[x][z] += o.emission.perMinute * dtMinutes;
  }

  // 2. Diffusion (explicit Euler) + decay, with nonnegative clamp.
  const next: number[][] = [];
  for (let x = 0; x < w; x++) next[x] = new Array(h).fill(0);
  for (let x = 0; x < w; x++) {
    for (let z = 0; z < h; z++) {
      const c = p.grid[x][z];
      const neighborSum =
        (x > 0 ? p.grid[x - 1][z] : 0) +
        (x < w - 1 ? p.grid[x + 1][z] : 0) +
        (z > 0 ? p.grid[x][z - 1] : 0) +
        (z < h - 1 ? p.grid[x][z + 1] : 0);
      let cNew = c + p.diffusion * (neighborSum - 4 * c);
      cNew *= 1 - p.decay * dtMinutes;
      next[x][z] = Math.max(BOUNDS.concentration.min, cNew);
    }
  }
  p.grid = next;
}

/** Concentration at a continuous position, clamped to the nearest cell. */
export function concentrationAt(sim: SimContext, x: number, z: number): number {
  const cx = Math.max(0, Math.min(sim.world.width - 1, Math.floor(x)));
  const cz = Math.max(0, Math.min(sim.world.height - 1, Math.floor(z)));
  return sim.pollution.grid[cx][cz];
}

/** Shared grid diffusion/decay step (used by pollution and noise). */
function stepGrid(
  grid: number[][],
  width: number,
  height: number,
  sources: { x: number; z: number; amount: number }[],
  diffusion: number,
  decay: number,
  dtMinutes: number,
): void {
  for (const s of sources) {
    if (s.x < 0 || s.x >= width || s.z < 0 || s.z >= height) continue;
    grid[s.x][s.z] += s.amount * dtMinutes;
  }
  const next: number[][] = [];
  for (let x = 0; x < width; x++) next[x] = new Array(height).fill(0);
  for (let x = 0; x < width; x++) {
    for (let z = 0; z < height; z++) {
      const c = grid[x][z];
      const neighborSum =
        (x > 0 ? grid[x - 1][z] : 0) +
        (x < width - 1 ? grid[x + 1][z] : 0) +
        (z > 0 ? grid[x][z - 1] : 0) +
        (z < height - 1 ? grid[x][z + 1] : 0);
      let cNew = c + diffusion * (neighborSum - 4 * c);
      cNew *= 1 - decay * dtMinutes;
      next[x][z] = Math.max(BOUNDS.concentration.min, cNew);
    }
  }
  for (let x = 0; x < width; x++) grid[x] = next[x];
}

export function initNoise(sim: SimContext): PollutionState {
  const grid: number[][] = [];
  for (let x = 0; x < sim.world.width; x++) grid[x] = new Array(sim.world.height).fill(0);
  return {
    grid,
    diffusion: sim.params.noiseDiffusion,
    decay: sim.params.noiseDecay,
    indoorFactor: sim.params.noiseIndoorFactor,
  };
}

export function stepNoise(sim: SimContext, dtMinutes: number): void {
  const sources: { x: number; z: number; amount: number }[] = [];
  // The factory smokestack is the main noise source; the plaza adds ambient noise.
  const smoke = sim.world.objects.find((o) => o.kind === "pollution-source");
  if (smoke) sources.push({ x: smoke.cell.x, z: smoke.cell.z, amount: sim.params.factoryNoise });
  const plaza = sim.world.structures.find((s) => s.kind === "social");
  if (plaza && plaza.cells.length > 0) {
    const c = plaza.cells[Math.floor(plaza.cells.length / 2)];
    sources.push({ x: c.x, z: c.z, amount: 1.5 });
  }
  stepGrid(sim.noise.grid, sim.world.width, sim.world.height, sources, sim.params.noiseDiffusion, sim.params.noiseDecay, dtMinutes);
}

export function noiseAt(sim: SimContext, x: number, z: number): number {
  const cx = Math.max(0, Math.min(sim.world.width - 1, Math.floor(x)));
  const cz = Math.max(0, Math.min(sim.world.height - 1, Math.floor(z)));
  return sim.noise.grid[cx][cz];
}
