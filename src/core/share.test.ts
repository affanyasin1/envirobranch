import { describe, expect, it } from "vitest";
import { decodeShare, encodeShare, payloadToConfig } from "./share";

describe("share", () => {
  it("round-trips a payload and converts it to a config", () => {
    const p = {
      seed: "abc",
      population: 5,
      factoryFilter: true,
      overrides: { wageDaily: 55 },
      goal: "Keep solvent",
    };
    const decoded = decodeShare("#" + encodeShare(p));
    expect(decoded).toEqual(p);
    const cfg = payloadToConfig(decoded!);
    expect(cfg.seed).toBe("abc");
    expect(cfg.population).toBe(5);
    expect(cfg.factoryFilter).toBe(true);
    expect(cfg.overrides).toEqual({ wageDaily: 55 });
  });

  it("rejects invalid hashes", () => {
    expect(decodeShare("")).toBeNull();
    expect(decodeShare("#other=1")).toBeNull();
    expect(decodeShare("#scenario=%7B%22bad%22")).toBeNull(); // malformed JSON
    expect(decodeShare("#scenario=" + encodeURIComponent(JSON.stringify({ nope: 1 })))).toBeNull(); // missing seed
  });
});
