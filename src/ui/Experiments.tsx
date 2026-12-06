import { useEffect, useRef, useState } from "react";
import { serialize, type Summary } from "../core";
import { experimentTask } from "./experiment-client";
import type { Simulation } from "../core";
import { BarChart } from "./charts";

type Metric = "physicalWellbeing" | "cash" | "stress" | "accumulatedExposure" | "attitude";
const METRICS: { key: Metric; label: string }[] = [
  { key: "physicalWellbeing", label: "Wellbeing" },
  { key: "cash", label: "Cash" },
  { key: "stress", label: "Stress" },
  { key: "accumulatedExposure", label: "Accum. exposure" },
  { key: "attitude", label: "Support controls" },
];

function metricVal(s: Summary, id: string, m: Metric): number {
  const c = s.chars[id];
  if (!c) return NaN;
  switch (m) {
    case "physicalWellbeing": return c.physicalWellbeing;
    case "cash": return c.cash;
    case "stress": return c.stress;
    case "accumulatedExposure": return c.accumulatedExposure;
    default: return c.attitude;
  }
}

export function ExperimentsPanel({ sim }: { sim: Simulation }) {
  const [runs, setRuns] = useState(5);
  const [days, setDays] = useState(3);
  const [metric, setMetric] = useState<Metric>("physicalWellbeing");
  const [results, setResults] = useState<{ summaries: Summary[] } | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<{ runs: number; days: number; minute: number } | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => { setResults(null); setCompleted(null); controller.current?.abort(); return () => controller.current?.abort(); }, [sim]);

  const names = new Map(sim.characters.map((c) => [c.id, c.name]));
  const colors = new Map(sim.characters.map((c) => [c.id, c.color]));

  const run = async () => {
    controller.current?.abort();
    const current = new AbortController(); controller.current = current;
    setRunning(true); setResults(null); setError(null);
    const captured = { runs, days, minute: sim.clock.totalMinutes };
    try {
      const summaries = await experimentTask<Summary[]>({ kind: "batch", save: serialize(sim), runs, minutes: days * 1440 }, current.signal);
      setResults({ summaries }); setCompleted(captured);
    } catch (e) { if (controller.current === current) setError((e as Error).message); }
    finally { if (controller.current === current) setRunning(false); }
  };

  const ids = sim.characters.map((c) => c.id);
  const stats = results
    ? ids.map((id) => {
        const vals = results.summaries.map((s) => metricVal(s, id, metric));
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const min = Math.min(...vals);
        const max = Math.max(...vals);
        return { id, mean, min, max };
      })
    : [];

  return (
    <div>
      <p className="hint">
        Branches {runs} copies of the current snapshot for {days} simulated day(s), preserving residents, edited world, parameters and filter on/off state. Each trial uses a distinct seeded future random stream. These are model outcomes, not real-world causation.
      </p>
      <div className="experiment-controls">
        <label>Runs<input disabled={running} type="number" min={2} max={20} value={runs} onChange={(e) => setRuns(Math.max(2, Math.min(20, Number(e.target.value))))} /></label>
        <label>Days<input disabled={running} type="number" min={1} max={7} value={days} onChange={(e) => setDays(Math.max(1, Math.min(7, Number(e.target.value))))} /></label>
        <label>Metric<select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>{METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
        <button className="primary" onClick={run} disabled={running}>{running ? "Running…" : "Run experiment"}</button>
      </div>

      {running && <button onClick={() => controller.current?.abort()}>Cancel experiment</button>}
      {error && <p role="alert" className="hint">{error}</p>}
      {results && (
        <>
          <h2>Results · n={completed?.runs} · {completed?.days} day(s) · snapshot minute {completed?.minute}</h2>
          <table className="compare-table">
            <thead><tr><th>Character</th><th>Mean</th><th>Min</th><th>Max</th></tr></thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.id}>
                  <td>{names.get(s.id) ?? s.id}</td>
                  <td>{Number.isFinite(s.mean) ? s.mean.toFixed(1) : "Unavailable"}</td>
                  <td>{Number.isFinite(s.min) ? s.min.toFixed(1) : "Unavailable"}</td>
                  <td>{Number.isFinite(s.max) ? s.max.toFixed(1) : "Unavailable"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 8 }}>
            <BarChart data={stats.filter((s) => Number.isFinite(s.mean)).map((s) => ({ label: names.get(s.id) ?? s.id, value: s.mean, color: colors.get(s.id) ?? "#4fa3d1" }))} />
          </div>
        </>
      )}
    </div>
  );
}
