import { describe, expect, it } from "vitest";
import restSave from "../../repros/repro-rest-before.json";
import noFoodSave from "../../repros/repro-no-food.json";
import legacySave from "../../repros/jingyi-crisis-day1.json";
import { Simulation } from "./simulation";
import { compareIntervention, runBatch } from "./scenario";
import { advanceWithSampling, snapshot } from "./metrics";
import { deserialize, serialize } from "./persistence";

describe("round-one team regressions", () => {
  it("compares five residents and edited worlds for short and long runs without changing the source", () => {
    const source = new Simulation({ seed: "crisis", population: 5, overrides: { factoryBaseEmission: 14 } });
    const marker = source.addObject("pollution-source", { x: 10, z: 10 });
    expect(marker).not.toBeNull();
    const before = serialize(source);
    for (const minutes of [720, 5760]) {
      const result = compareIntervention(source, minutes);
      expect(Object.keys(result.baseline.summary.chars)).toHaveLength(5);
      expect(result.intervention.summary.chars[source.characters[4].id]).toBeDefined();
      expect(result.baseline.sim.params.factoryBaseEmission).toBe(14);
      expect(result.intervention.sim.world.objects.some((o) => o.id === marker!.id)).toBe(true);
      expect(result.intervention.sim.factory.ledger.some((e) => e.type === "intervention_install" && e.amount === -800)).toBe(true);
    }
    expect(serialize(source)).toBe(before);
  });

  it("rejects unaffordable comparisons explicitly without spending live money", () => {
    const s = new Simulation({ seed: "low" }); s.factory.cashMinor = 100;
    expect(() => compareIntervention(s, 60)).toThrow(/needs 800/);
    expect(s.factory.cashMinor).toBe(100);
  });

  it("batch results keep the custom population and repeat identical experiment requests", () => {
    const s = new Simulation({ seed: "five", population: 5, overrides: { foodCost: 12 } });
    const a = runBatch(s, 2, 120);
    expect(a.every((r) => Object.keys(r.chars).length === 5)).toBe(true);
    expect(a).toEqual(runBatch(s, 2, 120));
  });

  it("keeps preinstalled filter status, emissions and daily costs consistent", () => {
    const s = new Simulation({ seed: "preinstalled", factoryFilter: true });
    expect(s.factory.filterOperating).toBe(true);
    expect(s.factory.currentEmissionPerMinute).toBeCloseTo(1.2);
    s.advance(22 * 60);
    expect(s.factory.ledger.some((e) => e.type === "intervention_operating" && e.amount === -40)).toBe(true);
  });

  it("never partially charges failed installations or unpaid daily operation", () => {
    const s = new Simulation({ seed: "funds" }); s.factory.cashMinor = 100;
    expect(s.installFilter()).toBe(false);
    expect(s.factory.cashMinor).toBe(100);
    expect(s.factory.ledger).toHaveLength(0);
    const operating = new Simulation({ seed: "upkeep", factoryFilter: true });
    operating.advance(21 * 60 + 59); operating.factory.cashMinor = 20; operating.step();
    expect(operating.factory.cashMinor).toBe(20);
    expect(operating.factory.filterOperating).toBe(false);
    expect(operating.factory.currentEmissionPerMinute).toBe(8);
    expect(operating.factorySource?.emission?.perMinute).toBe(8);
  });

  it("samples the same minute boundaries at slow and fast playback batches", () => {
    const slow = new Simulation({ seed: "sampling" }); const fast = slow.clone();
    const a = [snapshot(slow)]; const b = [snapshot(fast)];
    for (let i = 0; i < 5760; i++) advanceWithSampling(slow, 1, a);
    for (let i = 0; i < 6; i++) advanceWithSampling(fast, 900, b);
    advanceWithSampling(fast, 360, b);
    expect(a).toHaveLength(97); expect(b).toEqual(a);
    expect(serialize(fast)).toBe(serialize(slow));
  });

  it("continues resting on one's own occupied bed through replanning", () => {
    const s = deserialize(JSON.stringify(restSave));
    const fern = s.byId("fern")!; const target = fern.currentAction.targetObjectId;
    s.step();
    expect(fern.currentAction.type).toBe("rest");
    expect(fern.currentAction.targetObjectId).toBe(target);
    fern.needs.energy = 100; s.advance(31);
    expect(s.world.objects.find((o) => o.id === target)?.occupants).not.toContain(fern.id);
  });

  it("explains no feasible food action instead of claiming nothing is urgent", () => {
    const s = deserialize(JSON.stringify(noFoodSave));
    s.advance(31);
    expect(s.byId("fern")!.actionReasons.join(" ")).toMatch(/no food/);
    expect(s.byId("fern")!.actionReasons.join(" ")).not.toMatch(/Nothing urgent/);
  });

  it("persists the initial scenario for Reset while supporting existing saves", () => {
    const s = new Simulation({ seed: "crisis", population: 5, overrides: { factoryBaseEmission: 14 } }); s.advance(90);
    const loaded = deserialize(serialize(s));
    const reset = new Simulation(loaded.initialConfig);
    expect(reset.characters).toHaveLength(5); expect(reset.params.factoryBaseEmission).toBe(14);
    expect(reset.clock.totalMinutes).toBe(480);
    const legacy = deserialize(JSON.stringify(legacySave));
    expect(new Simulation(legacy.initialConfig).characters).toHaveLength(5);
  });
});
