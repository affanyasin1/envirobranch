import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./persistence";
import { Simulation } from "./simulation";

function stateKey(s: Simulation) {
  return JSON.stringify({
    clock: s.clock,
    rng: s.rng.getState(),
    chars: s.characters.map((c) => ({
      id: c.id,
      pos: c.pos,
      needs: c.needs,
      cash: c.household.cashMinor,
      attitude: c.attitude,
      accumulated: c.exposure.accumulatedExposure,
    })),
    pollution: s.pollution.grid,
    factory: { cash: s.factory.cashMinor, filter: s.factory.filterInstalled },
  });
}

describe("persistence", () => {
  it("save/load continuation matches an uninterrupted seeded run", () => {
    const a = new Simulation({ seed: "cont" });
    a.advance(500);
    const b = deserialize(serialize(a));
    b.advance(500);
    const c = new Simulation({ seed: "cont" });
    c.advance(1000);
    expect(stateKey(b)).toEqual(stateKey(c));
  });

  it("rejects non-JSON input", () => {
    expect(() => deserialize("not json")).toThrow(/JSON/);
  });

  it("rejects unsupported versions gracefully", () => {
    const s = new Simulation({ seed: "ver" });
    const plain = JSON.parse(serialize(s));
    plain.version = 999;
    expect(() => deserialize(JSON.stringify(plain))).toThrow(/version/);
  });

  it("rejects negative pollution concentrations", () => {
    const s = new Simulation({ seed: "neg" });
    const plain = JSON.parse(serialize(s));
    plain.pollution.grid[0][0] = -1;
    expect(() => deserialize(JSON.stringify(plain))).toThrow(/pollution/);
  });

  it("rejects out-of-bounds character needs", () => {
    const s = new Simulation({ seed: "need" });
    const plain = JSON.parse(serialize(s));
    plain.characters[0].needs.energy = 999;
    expect(() => deserialize(JSON.stringify(plain))).toThrow(/need/);
  });
});
