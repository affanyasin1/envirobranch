import { describe, expect, it } from "vitest";
import { findPath } from "./world";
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
      relationships: c.relationships,
    })),
    pollution: s.pollution.grid,
    factory: { cash: s.factory.cashMinor, filter: s.factory.filterInstalled },
  });
}

describe("simulation", () => {
  it("keeps needs, cash, relationships and pollution bounded over several days", () => {
    const s = new Simulation({ seed: "bounds" });
    s.advance(3 * 24 * 60);
    for (const c of s.characters) {
      for (const v of Object.values(c.needs)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
      expect(c.household.cashMinor).toBeGreaterThanOrEqual(0);
      for (const r of Object.values(c.relationships)) {
        expect(r.familiarity).toBeGreaterThanOrEqual(0);
        expect(r.familiarity).toBeLessThanOrEqual(1);
        expect(r.trust).toBeGreaterThanOrEqual(0);
        expect(r.trust).toBeLessThanOrEqual(1);
        expect(r.recentTension).toBeGreaterThanOrEqual(0);
        expect(r.recentTension).toBeLessThanOrEqual(1);
      }
    }
    for (let x = 0; x < s.world.width; x++) {
      for (let z = 0; z < s.world.height; z++) {
        expect(s.pollution.grid[x][z]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("stops trying to eat when the shop runs out of food", () => {
    const s = new Simulation({ seed: "sold-out" });
    const char = s.byId("fern")!;
    const shop = s.world.objects.find((o) => o.kind === "food" && o.costPerUse > 0)!;
    for (const food of s.world.objects.filter((o) => o.kind === "food")) food.amount = 0;
    char.pos = { ...shop.cell };
    char.path = [];
    char.needs.hunger = 0;
    char.currentAction = {
      type: "eat",
      targetObjectId: shop.id,
      targetCell: shop.cell,
      partnerId: null,
      startedAt: s.clock.totalMinutes,
      progressMinutes: 0,
    };

    s.advance(1);

    expect(char.currentAction.type).not.toBe("eat");
    expect(char.currentAction.targetObjectId).not.toBe(shop.id);
    expect(char.stats.mealsEaten).toBe(0);
  });

  it("keeps object occupancy within capacity", () => {
    const s = new Simulation({ seed: "occ" });
    s.advance(2 * 24 * 60);
    for (const o of s.world.objects) {
      expect(o.occupants.length).toBeLessThanOrEqual(o.capacity);
    }
  });

  it("varies pollution spatially (higher near the factory)", () => {
    const s = new Simulation({ seed: "spatial" });
    s.advance(4 * 60);
    const near = s.pollution.grid[5][5];
    const far = s.pollution.grid[18][18];
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThanOrEqual(0);
  });

  it("characters navigate, work and act over a day (not stuck idle)", () => {
    const s = new Simulation({ seed: "active" });
    s.advance(24 * 60);
    const mara = s.characters.find((c) => c.id === "mara")!;
    expect(mara.stats.workMinutes).toBeGreaterThan(0);
    const totalMeals = s.characters.reduce((a, c) => a + c.stats.mealsEaten, 0);
    expect(totalMeals).toBeGreaterThan(0);
  });

  it("keeps a worker at their station mid-shift (not idle)", () => {
    const s = new Simulation({ seed: "shift" });
    s.advance(3 * 60); // 08:00 -> 11:00
    const mara = s.byId("mara")!;
    expect(mara.currentAction.type).toBe("work");
    expect(mara.stats.workMinutes).toBeGreaterThan(0);
  });

  it("pays the worker a factory wage by day 2 at 18:00", () => {
    const s = new Simulation({ seed: "wage" });
    s.advance(24 * 60 + 18 * 60);
    const mara = s.characters.find((c) => c.id === "mara")!;
    const wageEntries = mara.household.ledger.filter(
      (e) => e.type === "income" && e.counterparty === "factory",
    );
    expect(wageEntries.length).toBeGreaterThanOrEqual(1);
    // The factory ledger records the matching outflow.
    expect(s.factory.ledger.some((e) => e.type === "wage" && e.counterparty === "mara")).toBe(true);
  });

  it("installs the filter: reduces emissions and charges the factory account", () => {
    const s = new Simulation({ seed: "filter" });
    const before = s.factory.cashMinor;
    expect(s.installFilter()).toBe(true);
    expect(s.factory.cashMinor).toBe(before - s.params.filterInstallCost);
    expect(s.factory.currentEmissionPerMinute).toBeCloseTo(
      s.params.factoryBaseEmission * s.params.filterEmissionFactor,
      5,
    );
    const smoke = s.world.objects.find((o) => o.kind === "pollution-source")!;
    expect(smoke.emission!.perMinute).toBeCloseTo(s.factory.currentEmissionPerMinute, 5);
    expect(s.factory.ledger.some((e) => e.type === "intervention_install")).toBe(true);
  });

  it("recovers from a removed target object without crashing", () => {
    const s = new Simulation({ seed: "interrupt" });
    s.advance(120);
    const bed = s.world.objects.find((o) => o.kind === "bed");
    expect(bed).toBeDefined();
    s.removeObject(bed!.id);
    s.advance(120);
    for (const c of s.characters) {
      expect(c.needs.energy).toBeGreaterThanOrEqual(0);
      expect(c.needs.energy).toBeLessThanOrEqual(100);
    }
  });

  it("reaches from every home to its workplace", () => {
    const s = new Simulation({ seed: "reach" });
    for (const c of s.characters) {
      if (!c.workCell) continue;
      expect(findPath(s.world, c.homeCell, c.workCell)).not.toBeNull();
    }
  });

  it("reproduces identical runs for the same seed", () => {
    const a = new Simulation({ seed: "fixed" });
    const b = new Simulation({ seed: "fixed" });
    a.advance(1000);
    b.advance(1000);
    expect(stateKey(a)).toEqual(stateKey(b));
  });

  it("supports a custom character roster with configured attributes", () => {
    const s = new Simulation({
      seed: "roster",
      characters: [
        {
          id: "ann", name: "Ann", role: "Student", education: "Higher",
          personality: { sociability: 0.5, curiosity: 0.6, patience: 0.5, confidence: 0.5, cooperation: 0.5, caution: 0.5, emotionalSensitivity: 0.5 },
          cashMinor: 200, physicalWellbeing: 90, stress: 10, color: "#123456", accessory: "hat", backstory: "A student.", attitude: 0,
        },
        {
          id: "bob", name: "Bob", role: "Unemployed", education: "None",
          personality: { sociability: 0.5, curiosity: 0.5, patience: 0.5, confidence: 0.5, cooperation: 0.5, caution: 0.5, emotionalSensitivity: 0.5 },
          cashMinor: 40, physicalWellbeing: 60, stress: 40, color: "#654321", accessory: "none", backstory: "Unemployed.", attitude: 0,
        },
      ],
    });
    expect(s.characters.length).toBe(2);
    const ann = s.byId("ann")!;
    expect(ann.role).toBe("Student");
    expect(ann.education).toBe("Higher");
    expect(ann.income.kind).toBe("allowance");
    expect(ann.household.cashMinor).toBe(200);
    expect(ann.workCell).not.toBeNull();
    const bob = s.byId("bob")!;
    expect(bob.workCell).toBeNull();
  });

  it("generates the requested population with matching homes", () => {
    const s = new Simulation({ seed: "pop", population: 6 });
    expect(s.characters.length).toBe(6);
    const homes = s.world.structures.filter((st) => st.kind === "home");
    expect(homes.length).toBe(6);
  });

  it("runs a large population headlessly (smoke test)", () => {
    const s = new Simulation({ seed: "big", population: 300 });
    expect(s.characters.length).toBe(300);
    expect(s.world.width).toBeGreaterThan(20);
    s.advance(60);
    for (const c of s.characters) {
      expect(c.needs.energy).toBeGreaterThanOrEqual(0);
      expect(c.needs.energy).toBeLessThanOrEqual(100);
    }
  });

  it("tracks weather and noise deterministically", () => {
    const s = new Simulation({ seed: "wx" });
    s.advance(60);
    expect(["clear", "rain", "heatwave", "cold"]).toContain(s.weather.condition);
    expect(typeof s.weather.temperature).toBe("number");
    expect(s.noise.grid[5][5]).toBeGreaterThan(0);
  });
});
