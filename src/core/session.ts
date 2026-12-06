// Optional UI history accompanies the existing version-1 simulation save.
// Existing plain JSON saves remain loadable; playback/selection are not restored.
import { deserialize } from "./persistence";
import { snapshot, type HistorySample } from "./metrics";
import type { Simulation } from "./simulation";

export function serializeSession(sim: Simulation, history: HistorySample[], pretty = false): string {
  const samples = history.slice(-2000);
  if (!samples.length) samples.push(snapshot(sim));
  return JSON.stringify({ ...sim.toPlain(), sessionHistory: samples }, null, pretty ? 2 : 0);
}

export function deserializeSession(text: string): { sim: Simulation; history: HistorySample[]; legacyHistory: boolean } {
  const sim = deserialize(text);
  const plain = JSON.parse(text) as { sessionHistory?: unknown };
  if (plain.sessionHistory === undefined) return { sim, history: [snapshot(sim)], legacyHistory: true };
  if (!Array.isArray(plain.sessionHistory) || plain.sessionHistory.length > 2000) throw new Error("Invalid saved chart history.");
  let previous = -1;
  const fields = Object.keys(snapshot(sim).chars[sim.characters[0].id]);
  for (const value of plain.sessionHistory) {
    const s = value as Partial<HistorySample> | null;
    if (!s || !Number.isFinite(s.minute) || s.minute! < previous || s.minute! > sim.clock.totalMinutes ||
        !Number.isFinite(s.avgPollution) || !Number.isFinite(s.maxPollution) || !s.chars) throw new Error("Invalid saved chart history.");
    for (const c of sim.characters) {
      const values = s.chars[c.id] as unknown as Record<string, unknown> | undefined;
      if (!values || fields.some((key) => typeof values[key] !== "number" || !Number.isFinite(values[key]))) throw new Error("Saved chart history does not match the residents.");
    }
    previous = s.minute!;
  }
  const history = plain.sessionHistory as HistorySample[];
  return { sim, history: history.length ? history : [snapshot(sim)], legacyHistory: false };
}
