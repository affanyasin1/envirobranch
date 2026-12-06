import { describe, expect, it } from "vitest";
import { Simulation } from "./simulation";
import { advanceWithSampling, snapshot } from "./metrics";
import { serializeSession, deserializeSession } from "./session";
import { serialize } from "./persistence";

describe("session and chart persistence", () => {
  it("restores sampled history and resumes with identical future state", () => {
    const original = new Simulation({ seed: "session", population: 5, overrides: { factoryBaseEmission: 14 } });
    const history = [snapshot(original)]; advanceWithSampling(original, 180, history);
    const loaded = deserializeSession(serializeSession(original, history));
    expect(loaded.legacyHistory).toBe(false); expect(loaded.history).toEqual(history);
    advanceWithSampling(original, 90, history); advanceWithSampling(loaded.sim, 90, loaded.history);
    expect(serialize(loaded.sim)).toBe(serialize(original)); expect(loaded.history).toEqual(history);
  });
  it("does not change historical averages when saving between sample boundaries", () => {
    const s = new Simulation({ seed: "between-hours" }); const history = [snapshot(s)];
    advanceWithSampling(s, 90, history);
    const loaded = deserializeSession(serializeSession(s, history));
    expect(loaded.sim.clock.totalMinutes).toBe(s.clock.totalMinutes);
    expect(loaded.history).toEqual(history);
  });
  it("marks old saves explicitly without inventing past chart samples", () => {
    const s = new Simulation({ seed: "legacy" }); s.advance(123);
    const loaded = deserializeSession(serialize(s));
    expect(loaded.legacyHistory).toBe(true); expect(loaded.history).toEqual([snapshot(s)]);
  });
  it("rejects mismatched or future chart history before loading", () => {
    const s = new Simulation({ seed: "invalid-session" });
    const raw = JSON.parse(serializeSession(s, [snapshot(s)]));
    raw.sessionHistory[0].minute += 1;
    expect(() => deserializeSession(JSON.stringify(raw))).toThrow(/history/);
    raw.sessionHistory[0].minute -= 1; delete raw.sessionHistory[0].chars.mara;
    expect(() => deserializeSession(JSON.stringify(raw))).toThrow(/residents/);
  });
});
