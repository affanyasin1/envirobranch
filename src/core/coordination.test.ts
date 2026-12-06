import { describe, expect, it } from "vitest";
import { applyVoteNorms, clinicTurn, runShiftAuction } from "./coordination";
import { Simulation } from "./simulation";

function workerSpecs(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `w${i}`,
    name: `W${i}`,
    role: "Factory worker",
    education: "Vocational",
    personality: { sociability: 0.5, curiosity: 0.4, patience: 0.5, confidence: 0.6, cooperation: 0.5, caution: 0.4, emotionalSensitivity: 0.4 },
    cashMinor: 100,
    physicalWellbeing: 85,
    stress: 15,
    color: "#e07a5f",
    accessory: "none",
    backstory: "x",
    attitude: 0,
  }));
}

describe("coordination", () => {
  it("clinic queue serves FIFO within desk capacity", () => {
    expect(clinicTurn(["a", "b", "c"], "a", 2)).toBe("served");
    expect(clinicTurn(["a", "b", "c"], "b", 2)).toBe("served");
    expect(clinicTurn(["a", "b", "c"], "c", 2)).toBe("waiting");
  });

  it("shift auction allocates scarce work slots", () => {
    const s = new Simulation({ seed: "auction", characters: workerSpecs(8) });
    const { assigned, unassigned } = runShiftAuction(s);
    expect(assigned.length).toBe(4); // 4 factory workstations
    expect(unassigned.length).toBe(4);
    expect(assigned.length + unassigned.length).toBe(8);
  });

  it("vote norms move attitudes toward the majority", () => {
    const s = new Simulation({ seed: "vote" });
    const before = s.characters[0].attitude.supportEmissionControls;
    const votes = s.characters.map((c) => ({ id: c.id, name: c.name, support: true, score: 1, reason: "" }));
    applyVoteNorms(s, votes, true);
    expect(s.characters[0].attitude.supportEmissionControls).toBeGreaterThanOrEqual(before);
  });

  it("holdVote is deterministic", () => {
    const a = new Simulation({ seed: "dv" });
    const b = new Simulation({ seed: "dv" });
    expect(a.holdVote()).toEqual(b.holdVote());
  });
});
