import type { Comparison, Summary } from "../core";

export type ComparisonData = Omit<Comparison, "baseline" | "intervention"> & {
  baseline: Pick<Comparison["baseline"], "samples" | "summary">;
  intervention: Pick<Comparison["intervention"], "samples" | "summary">;
};
type Request = { kind: "compare" | "batch"; save: string; minutes: number; runs?: number };

export function experimentTask<T extends ComparisonData | Summary[]>(request: Request, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Experiment cancelled.")); return; }
    const worker = new Worker(new URL("./experiment.worker.ts", import.meta.url), { type: "module" });
    const finish = () => { worker.terminate(); clearTimeout(timer); signal.removeEventListener("abort", cancel); };
    const cancel = () => { finish(); reject(new Error("Experiment cancelled.")); };
    const timer = setTimeout(() => { finish(); reject(new Error("Experiment exceeded two minutes. Try a shorter duration or fewer residents.")); }, 120000);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = (event) => { finish(); reject(new Error(event.message || "Experiment worker failed.")); };
    worker.onmessage = (event: MessageEvent<{ ok: boolean; result?: T; error?: string }>) => {
      finish();
      if (event.data.ok && event.data.result !== undefined) resolve(event.data.result);
      else reject(new Error(event.data.error || "Experiment failed."));
    };
    worker.postMessage(request);
  });
}
