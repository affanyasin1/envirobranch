import { describe, expect, it } from "vitest";
import { RemoteLlmAdapter, TemplateDialogueAdapter, parseScenarioFromText } from "./ai";
import { Simulation } from "./simulation";

describe("ai", () => {
  it("template fallback returns a non-empty line", async () => {
    const sim = new Simulation({ seed: "ai" });
    const line = await new TemplateDialogueAdapter().dialogue({ character: sim.characters[0] });
    expect(typeof line).toBe("string");
    expect(line.length).toBeGreaterThan(0);
  });

  it("remote adapter falls back gracefully when the server is unreachable", async () => {
    const sim = new Simulation({ seed: "ai" });
    const adapter = new RemoteLlmAdapter("http://127.0.0.1:1", 500);
    const line = await adapter.dialogue({ character: sim.characters[0], maxTokens: 80 });
    expect(typeof line).toBe("string");
    expect(line.length).toBeGreaterThan(0);
  });

  it("parses natural-language scenarios deterministically", () => {
    const r = parseScenarioFromText("a drought hits and 100 people are poor");
    expect(r.config.population).toBe(100);
    expect(r.config.overrides?.wageDaily).toBe(55);
    expect(r.goal).toContain("solvent");
  });
});
