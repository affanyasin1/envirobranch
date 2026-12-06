import { describe, expect, it } from "vitest";
import { appraiseEmotion, availabilityWeight, lossAverse, updateSocialModel } from "./cognition";
import { Simulation } from "./simulation";

describe("cognition", () => {
  it("loss aversion weights losses 1.8x", () => {
    expect(lossAverse(5)).toBe(5);
    expect(lossAverse(-5)).toBe(-9);
  });

  it("availability favors recent memories over old ones", () => {
    const now = 1000;
    const recent = availabilityWeight([{ time: 990, participants: ["bob"] }], "bob", now);
    const old = availabilityWeight([{ time: 100, participants: ["bob"] }], "bob", now);
    expect(recent).toBeGreaterThan(old);
  });

  it("appraises a blocked goal as distress with an inspectable reason", () => {
    const s = new Simulation({ seed: "occ" });
    const c = s.characters[0];
    appraiseEmotion(s, c, { kind: "goal_blocked", cause: "could not afford care" });
    expect(c.emotion).toBe("distress");
    expect(c.emotionReason).toContain("could not afford care");
  });

  it("updates theory-of-mind beliefs about others", () => {
    const s = new Simulation({ seed: "tom" });
    const a = s.characters[0];
    const b = s.characters[1];
    const before = a.socialModel[b.id].supportsControls;
    updateSocialModel(a, b.id, "supportsControls", 0.8, 0.5);
    const after = a.socialModel[b.id].supportsControls;
    expect(after).toBeGreaterThan(before); // moved toward 0.8
    expect(after).toBeLessThanOrEqual(1);
    expect(after).toBeGreaterThanOrEqual(-1);
  });

  it("forms BDI intentions during routine behavior", () => {
    const s = new Simulation({ seed: "bdi" });
    s.advance(3 * 60);
    const mara = s.byId("mara")!;
    expect(mara.intention).not.toBeNull();
    expect(mara.intention!.goal.length).toBeGreaterThan(0);
  });
});
