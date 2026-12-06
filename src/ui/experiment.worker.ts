import { compareIntervention, runBatch } from "../core/scenario";
import { deserialize } from "../core/persistence";

self.onmessage = (event: MessageEvent<{ kind: "compare" | "batch"; save: string; minutes: number; runs?: number }>) => {
  try {
    const { kind, save, minutes, runs } = event.data;
    const source = deserialize(save);
    if (kind === "compare") {
      const r = compareIntervention(source, minutes);
      self.postMessage({ ok: true, result: {
        seed: r.seed, minutes: r.minutes, startMinute: r.startMinute, population: r.population,
        baseline: { samples: r.baseline.samples, summary: r.baseline.summary },
        intervention: { samples: r.intervention.samples, summary: r.intervention.summary },
      } });
    } else self.postMessage({ ok: true, result: runBatch(source, runs ?? 1, minutes) });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : "Experiment failed." });
  }
};
