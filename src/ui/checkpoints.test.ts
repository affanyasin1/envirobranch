import { describe, expect, it } from "vitest";
import { addCheckpoint, readCheckpoints, deleteCheckpoint, type CheckpointStorage, CHECKPOINT_KEY } from "./checkpoints";

function memory(): CheckpointStorage & { value: string | null; fail: boolean } {
  return { value: null, fail: false, getItem() { return this.value; }, setItem(_key, value) { if (this.fail) throw new Error("Quota"); this.value = value; } };
}
const entry = { label: "Before filter", minute: 540, seed: "crisis", people: 5, kind: "manual" as const, data: "snapshot" };
describe("persistent checkpoint index", () => {
  it("reloads named saves and a backup entry without changing snapshot bytes", () => {
    const storage = memory(); addCheckpoint(storage, entry, 1);
    const all = addCheckpoint(storage, { ...entry, kind: "backup", label: "Before restore" }, 2);
    expect(readCheckpoints(storage)).toEqual(all); expect(all[1].data).toBe("snapshot");
    expect(deleteCheckpoint(storage, all[0].id)).toHaveLength(1);
  });
  it("keeps ten named entries while rotating only automatic/recovery entries", () => {
    const storage = memory();
    for (let i = 0; i < 10; i++) addCheckpoint(storage, entry, i);
    for (let i = 10; i < 15; i++) addCheckpoint(storage, { ...entry, kind: "auto" }, i);
    const all = readCheckpoints(storage);
    expect(all).toHaveLength(12); expect(all.filter((x) => x.kind === "manual")).toHaveLength(10);
    expect(() => addCheckpoint(storage, entry, 20)).toThrow(/Ten named/);
  });
  it("preserves previous saves on storage quota failure", () => {
    const storage = memory(); addCheckpoint(storage, entry, 1); const previous = storage.value;
    storage.fail = true;
    expect(() => addCheckpoint(storage, { ...entry, kind: "auto" }, 2)).toThrow(/Previous checkpoints were kept/);
    expect(storage.value).toBe(previous);
  });
  it("does not silently overwrite a corrupt checkpoint index", () => {
    const storage = memory(); storage.setItem(CHECKPOINT_KEY, '{"bad":true}');
    expect(() => addCheckpoint(storage, entry)).toThrow(/index is invalid/);
    expect(storage.value).toBe('{"bad":true}');
  });
});
