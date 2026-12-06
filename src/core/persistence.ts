// Save/load with versioning and validation.
// Imports are validated and unsupported versions fail safely with a clear
// error rather than loading partial or malformed state.

import { Simulation } from "./simulation";

export const SAVE_FORMAT_VERSION = 1;

export function serialize(sim: Simulation, pretty = false): string {
  return JSON.stringify(sim.toPlain(), null, pretty ? 2 : 0);
}

export function deserialize(json: string): Simulation {
  let plain: unknown;
  try {
    plain = JSON.parse(json);
  } catch {
    throw new Error("Invalid save file: it is not valid JSON.");
  }
  validatePlain(plain);
  return Simulation.fromPlain(plain as ReturnType<Simulation["toPlain"]>);
}

function fail(message: string): never {
  throw new Error(`Invalid save file: ${message}`);
}

function validatePlain(p: unknown): void {
  if (!p || typeof p !== "object") fail("not an object.");
  const v = p as Record<string, any>;

  if (v.version !== SAVE_FORMAT_VERSION) {
    fail(`unsupported version ${String(v.version)} (expected ${SAVE_FORMAT_VERSION}).`);
  }
  if (!v.world || !Array.isArray(v.world.cells)) fail("missing world grid.");
  if (!Array.isArray(v.characters)) fail("missing characters.");
  if (!v.pollution || !Array.isArray(v.pollution.grid)) fail("missing pollution grid.");
  if (!v.factory || typeof v.factory.cashMinor !== "number") fail("missing factory account.");

  const w = v.world.width;
  const h = v.world.height;
  if (typeof w !== "number" || typeof h !== "number") fail("world dimensions invalid.");
  if (v.pollution.grid.length !== w) fail("pollution grid width mismatch.");

  for (let x = 0; x < w; x++) {
    const row = v.pollution.grid[x];
    if (!Array.isArray(row) || row.length !== h) fail("pollution grid height mismatch.");
    for (let z = 0; z < h; z++) {
      if (typeof row[z] !== "number" || row[z] < 0) fail("negative pollution concentration.");
    }
  }

  for (const c of v.characters as any[]) {
    if (!c || typeof c !== "object") fail("invalid character.");
    if (!c.needs) fail("character missing needs.");
    for (const k of ["energy", "hunger", "mood", "stress", "socialComfort", "physicalWellbeing"]) {
      const val = c.needs[k];
      if (typeof val !== "number" || val < 0 || val > 100) fail(`character need '${k}' out of bounds.`);
    }
    if (!c.household || typeof c.household.cashMinor !== "number" || c.household.cashMinor < 0) {
      fail("character cash is negative.");
    }
  }

  if (v.factory.cashMinor < 0) fail("factory cash is negative.");
}
