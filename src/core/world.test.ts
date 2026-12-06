import { describe, expect, it } from "vitest";
import { hashString, SeededRng } from "./rng";
import { buildSettlementWorld, cellOf, findPath, isWalkable, objectAt } from "./world";

function makeWorld() {
  return buildSettlementWorld(new SeededRng(hashString("test")), 20);
}

describe("world", () => {
  it("builds a 20x20 grid with structures and objects", () => {
    const w = makeWorld();
    expect(w.width).toBe(20);
    expect(w.height).toBe(20);
    expect(w.structures.length).toBeGreaterThanOrEqual(7);
    expect(w.objects.length).toBeGreaterThan(15);
    expect(w.objects.some((o) => o.kind === "pollution-source")).toBe(true);
    expect(w.objects.some((o) => o.kind === "bed")).toBe(true);
    expect(w.objects.some((o) => o.kind === "workstation")).toBe(true);
    expect(w.objects.some((o) => o.kind === "service")).toBe(true);
  });

  it("finds a walkable path from a home to the factory workstation", () => {
    const w = makeWorld();
    const path = findPath(w, { x: 10, z: 2 }, { x: 3, z: 3 });
    expect(path).not.toBeNull();
    for (const c of path!) expect(isWalkable(w, c.x, c.z)).toBe(true);
  });

  it("returns null when the destination is the unwalkable pond", () => {
    const w = makeWorld();
    expect(findPath(w, { x: 3, z: 3 }, { x: 17, z: 15 })).toBeNull();
  });

  it("places the factory workstation and smokestack at expected cells", () => {
    const w = makeWorld();
    expect(objectAt(w, 3, 3)?.kind).toBe("workstation");
    const smoke = w.objects.find((o) => o.kind === "pollution-source");
    expect(smoke).toBeDefined();
    expect(cellOf({ x: smoke!.cell.x, z: smoke!.cell.z })).toEqual(smoke!.cell);
  });
});
