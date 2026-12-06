export const CHECKPOINT_KEY = "settlement-checkpoints-v1";
export type CheckpointKind = "manual" | "auto" | "backup";
export type Checkpoint = {
  id: string; label: string; createdAt: number; minute: number; seed: string;
  people: number; kind: CheckpointKind; data: string;
};
export type CheckpointStorage = Pick<Storage, "getItem" | "setItem">;

export function readCheckpoints(storage: CheckpointStorage): Checkpoint[] {
  const raw = storage.getItem(CHECKPOINT_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > 12 || parsed.some((x: Partial<Checkpoint>) => !x || typeof x.id !== "string" ||
      typeof x.data !== "string" || typeof x.label !== "string" || typeof x.seed !== "string" ||
      !Number.isFinite(x.createdAt) || !Number.isFinite(x.minute) || !Number.isInteger(x.people) ||
      !["manual", "auto", "backup"].includes(x.kind ?? ""))) throw new Error("Saved checkpoint index is invalid. Export existing saves before clearing browser storage.");
  return parsed as Checkpoint[];
}

export function addCheckpoint(storage: CheckpointStorage, item: Omit<Checkpoint, "id" | "createdAt">, now = Date.now()): Checkpoint[] {
  const old = readCheckpoints(storage);
  if (item.kind === "manual" && old.filter((x) => x.kind === "manual").length >= 10) throw new Error("Ten named checkpoints are already stored. Export or delete one before adding another.");
  let suffix = 0;
  while (old.some((x) => x.id === `${now}-${suffix}-${item.kind}`)) suffix++;
  const entry: Checkpoint = { ...item, id: `${now}-${suffix}-${item.kind}`, createdAt: now };
  const all = [entry, ...old];
  const manual = all.filter((x) => x.kind === "manual");
  const recent = all.filter((x) => x.kind !== "manual").slice(0, 2);
  const next = [...manual, ...recent].sort((a, b) => b.createdAt - a.createdAt);
  // localStorage writes are atomic. On quota failure, all previous entries survive.
  try { storage.setItem(CHECKPOINT_KEY, JSON.stringify(next)); }
  catch { throw new Error("Checkpoint storage is full or unavailable. Previous checkpoints were kept; use Save to download this session."); }
  return next;
}

export function deleteCheckpoint(storage: CheckpointStorage, id: string): Checkpoint[] {
  const next = readCheckpoints(storage).filter((x) => x.id !== id);
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(next));
  return next;
}
