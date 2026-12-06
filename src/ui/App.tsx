import { useCallback, useEffect, useRef, useState } from "react";
import {
  Simulation,
  serialize,
  deserialize,
  snapshot,
  advanceWithSampling,
  serializeSession,
  deserializeSession,
  actionLabel,
  resolveSpecs,
  SeededRng,
  hashString,
  dialogueAdapter,
  encodeShare,
  decodeShare,
  payloadToConfig,
  configureRemoteAdapter,
  buildScenarioFromText,
} from "../core";
import type {
  Character,
  CharacterSpec,
  CharSnapshot,
  Clock,
  EventType,
  HistorySample,
  ObjectKind,
  Personality,
  SharePayload,
  SimulationConfig,
  WorldObject,
} from "../core";
import { WorldScene, type Selection } from "../render/scene";
import { LineChart, type Series } from "./charts";
import { Dashboard } from "./Dashboard";
import { ExperimentsPanel } from "./Experiments";
import { experimentTask, type ComparisonData } from "./experiment-client";
import { HistoryPanel } from "./HistoryPanel";
import { readCheckpoints, addCheckpoint, deleteCheckpoint, type Checkpoint, type CheckpointKind } from "./checkpoints";

type ChartVar =
  | "energy"
  | "hunger"
  | "mood"
  | "stress"
  | "socialComfort"
  | "physicalWellbeing"
  | "cash"
  | "attitude"
  | "exposure"
  | "accumulatedExposure"
  | "pollution";

const VAR_LABELS: Record<ChartVar, string> = {
  energy: "Energy",
  hunger: "Satiety",
  mood: "Mood",
  stress: "Stress",
  socialComfort: "Social comfort",
  physicalWellbeing: "Physical wellbeing",
  cash: "Cash (credits)",
  attitude: "Support for controls",
  exposure: "Exposure (current)",
  accumulatedExposure: "Exposure (accumulated)",
  pollution: "Avg pollution",
};

const JOBS = ["Factory worker", "Shopkeeper", "Caregiver", "Student", "Resident", "Unemployed"];
const EDUCATIONS = ["None", "Basic", "Vocational", "Higher"];
const FINANCE_OPTIONS = [
  { label: "Poor", cash: 60 },
  { label: "Modest", cash: 120 },
  { label: "Comfortable", cash: 220 },
  { label: "Wealthy", cash: 400 },
];
const HEALTH_OPTIONS = [
  { label: "Healthy", wb: 88, stress: 12 },
  { label: "Unwell", wb: 55, stress: 45 },
];
const PERSONALITY_KEYS: { key: keyof Personality; label: string }[] = [
  { key: "sociability", label: "Sociability" },
  { key: "curiosity", label: "Curiosity" },
  { key: "patience", label: "Patience" },
  { key: "confidence", label: "Confidence" },
  { key: "cooperation", label: "Cooperation" },
  { key: "caution", label: "Caution" },
  { key: "emotionalSensitivity", label: "Sensitivity" },
];

function fmtClock(c: Clock): string {
  const hh = String(c.hour).padStart(2, "0");
  const mm = String(c.minute).padStart(2, "0");
  return `Day ${c.day}, ${hh}:${mm}`;
}

function charVar(c: Character, v: ChartVar): number {
  switch (v) {
    case "exposure": return c.exposure.currentConcentration;
    case "accumulatedExposure": return c.exposure.accumulatedExposure;
    case "cash": return c.household.cashMinor;
    case "attitude": return c.attitude.supportEmissionControls;
    case "pollution": return 0;
    default: return c.needs[v];
  }
}

function snapVar(s: CharSnapshot, v: ChartVar): number {
  switch (v) {
    case "exposure": return s.exposure;
    case "accumulatedExposure": return s.accumulatedExposure;
    case "cash": return s.cash;
    case "attitude": return s.attitude;
    case "pollution": return 0;
    default: return s[v];
  }
}

function financeLabel(cash: number): string {
  let best = FINANCE_OPTIONS[0];
  for (const o of FINANCE_OPTIONS) if (Math.abs(o.cash - cash) < Math.abs(best.cash - cash)) best = o;
  return best.label;
}

function healthLabel(spec: { physicalWellbeing: number }): string {
  return spec.physicalWellbeing < 70 ? "Unwell" : "Healthy";
}

function incomeLabel(c: Character): string {
  const i = c.income;
  if (i.kind === "wage") return `${i.amountPerDay}/day (${i.payer})`;
  if (i.kind === "allowance") return `${i.amountPerDay}/day allowance`;
  if (i.kind === "sales") return "shop sales";
  return "none";
}

function Meter({ value, warn = 40, crit = 20 }: { value: number; warn?: number; crit?: number }) {
  const cls = value <= crit ? "meter crit" : value <= warn ? "meter warn" : "meter";
  return (
    <div className={cls} title={`${value.toFixed(0)} / 100`}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

function CharacterInspector({ c, sim }: { c: Character; sim: Simulation }) {
  const [line, setLine] = useState<string | null>(null);
  const needs: [string, number][] = [
    ["Energy", c.needs.energy],
    ["Satiety", c.needs.hunger],
    ["Mood", c.needs.mood],
    ["Stress", c.needs.stress],
    ["Social comfort", c.needs.socialComfort],
    ["Physical wellbeing", c.needs.physicalWellbeing],
  ];
  let income = 0;
  let expenses = 0;
  for (const e of c.household.ledger) (e.amount > 0 ? (income += e.amount) : (expenses += -e.amount));
  return (
    <div className="inspector">
      <h2>{c.name} · {c.role}</h2>
      <p style={{ fontSize: 12, color: "var(--muted)" }}>{c.backstory}</p>
      <button onClick={async () => setLine(await dialogueAdapter.dialogue({ character: c }))} title="Offline preview — no model configured">
        Speak (demo)
      </button>
      {line && <div className="dialogue">{line}</div>}
      <div className="row"><span className="k">Education</span><span className="v">{c.education}</span></div>
      <div className="row"><span className="k">Income</span><span className="v">{incomeLabel(c)}</span></div>
      <div className="row"><span className="k">Action</span><span className="v">{actionLabel(c)}</span></div>
      <div className="row"><span className="k">Goal</span><span className="v">{c.currentGoal}</span></div>
      {c.intention && <div className="row"><span className="k">Intention</span><span className="v">{c.intention.goal}</span></div>}
      <div className="row"><span className="k">Emotion</span><span className="v">{c.emotion}{c.emotionReason ? ` — ${c.emotionReason}` : ""}</span></div>
      <div className="row"><span className="k">Cash</span><span className="v">{c.household.cashMinor} cr</span></div>
      <div className="row"><span className="k">Income / spend</span><span className="v">+{income} / −{expenses}</span></div>
      <div className="row"><span className="k">Exposure now</span><span className="v">{c.exposure.currentConcentration.toFixed(2)} AQ</span></div>
      <div className="row"><span className="k">Accum. exposure</span><span className="v">{c.exposure.accumulatedExposure.toFixed(0)}</span></div>
      <div className="row"><span className="k">Supports controls</span><span className="v">{c.attitude.supportEmissionControls.toFixed(2)}</span></div>
      <div className="row"><span className="k">Noticed bad air</span><span className="v">{c.beliefs.perceivesBadAir ? "yes" : "no"}</span></div>
      {Object.keys(c.socialModel).length > 0 && (
        <>
          <h2 style={{ marginTop: 12 }}>Beliefs about others</h2>
          {Object.entries(c.socialModel).map(([id, m]) => (
            <div key={id} className="row">
              <span className="k">{sim.characters.find((x) => x.id === id)?.name ?? id}</span>
              <span className="v">supports controls {m.supportsControls.toFixed(2)}</span>
            </div>
          ))}
        </>
      )}
      <h2 style={{ marginTop: 12 }}>Needs</h2>
      {needs.map(([k, v]) => (
        <div key={k} style={{ marginBottom: 4 }}>
          <div className="row" style={{ borderBottom: "none", padding: 0 }}>
            <span className="k">{k}</span><span className="v">{v.toFixed(0)}</span>
          </div>
          <Meter value={v} warn={40} crit={20} />
        </div>
      ))}
      <h2 style={{ marginTop: 12 }}>Why this decision?</h2>
      <div className="reasons">
        <ul>{c.actionReasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      </div>
    </div>
  );
}

function ObjectInspector({ obj, factoryFilter }: { obj: WorldObject; factoryFilter: boolean }) {
  return (
    <div className="inspector">
      <h2>{obj.label}</h2>
      <div className="row"><span className="k">Kind</span><span className="v">{obj.kind}</span></div>
      <div className="row"><span className="k">Location</span><span className="v">{obj.cell.x}, {obj.cell.z}</span></div>
      <div className="row"><span className="k">Capacity</span><span className="v">{obj.capacity}</span></div>
      <div className="row"><span className="k">Occupants</span><span className="v">{obj.occupants.length || "—"}</span></div>
      {obj.amount > 0 && <div className="row"><span className="k">Amount</span><span className="v">{obj.amount}</span></div>}
      {obj.costPerUse > 0 && <div className="row"><span className="k">Cost</span><span className="v">{obj.costPerUse} cr</span></div>}
      {obj.benefit && <div className="row"><span className="k">Benefit</span><span className="v">{obj.benefit}</span></div>}
      {obj.emission && (
        <div className="row"><span className="k">Emission</span><span className="v">{obj.emission.perMinute} AQ/min{obj.emission.filterInstalled ? " (filtered)" : ""}</span></div>
      )}
      {obj.kind === "pollution-source" && (
        <p style={{ fontSize: 12, color: "var(--muted)" }}>
          {factoryFilter ? "The factory pollution filter is installed and operating on this smokestack." : "No filter is installed on this source."}
        </p>
      )}
    </div>
  );
}

function CellInspector({ cell, sim }: { cell: { x: number; z: number }; sim: Simulation }) {
  const c = sim.world.cells[cell.x][cell.z];
  const conc = sim.pollution.grid[cell.x][cell.z];
  const objects = sim.world.objects.filter((o) => o.cell.x === cell.x && o.cell.z === cell.z);
  return (
    <div className="inspector">
      <h2>Cell {cell.x}, {cell.z}</h2>
      <div className="row"><span className="k">Ground</span><span className="v">{c.kind}</span></div>
      <div className="row"><span className="k">Structure</span><span className="v">{c.structureLabel ?? c.structure ?? "open"}</span></div>
      <div className="row"><span className="k">Indoor</span><span className="v">{c.indoor ? "yes" : "no"}</span></div>
      <div className="row"><span className="k">Pollution</span><span className="v">{conc.toFixed(2)} AQ</span></div>
      {objects.length > 0 && (
        <div className="row"><span className="k">Objects</span><span className="v">{objects.map((o) => o.label).join(", ")}</span></div>
      )}
    </div>
  );
}

function Timeline({ sim, filter }: { sim: Simulation; filter: EventType | "all" }) {
  const events = sim.events.filter((e) => filter === "all" || e.type === filter).slice(-250).reverse();
  if (events.length === 0) return <p className="hint">No events yet.</p>;
  return (
    <div className="timeline">
      {events.map((e) => (
        <div key={e.id} className={`ev ${e.type}`}>
          <span className="t">{fmtClock({ totalMinutes: e.time, day: Math.floor(e.time / 1440) + 1, hour: Math.floor((e.time % 1440) / 60), minute: e.time % 60 })}</span>
          {e.text}
        </div>
      ))}
    </div>
  );
}

function liveSeries(sim: Simulation, history: HistorySample[], v: ChartVar): Series[] {
  if (v === "pollution") {
    return [{ label: "Avg pollution", color: "#e67e22", points: history.map((s) => ({ x: s.minute, y: s.avgPollution })) }];
  }
  return sim.characters.map((c) => ({
    label: c.name,
    color: c.color,
    points: history.map((s) => ({ x: s.minute, y: charVar(c, v) })),
  }));
}

function ChartsPanel({ sim, history, v, setV }: {
  sim: Simulation; history: HistorySample[]; v: ChartVar; setV: (v: ChartVar) => void;
}) {
  return (
    <div>
      <select value={v} onChange={(e) => setV(e.target.value as ChartVar)} aria-label="Chart variable">
        {Object.keys(VAR_LABELS).map((k) => <option key={k} value={k}>{VAR_LABELS[k as ChartVar]}</option>)}
      </select>
      <div style={{ marginTop: 8 }}>
        <LineChart series={liveSeries(sim, history, v)} />
      </div>
    </div>
  );
}

function ComparePanel({ sim, comparison, comparing, onRun, char, setChar, v, setV, days: propsDays, setDays, onCancel }: {
  sim: Simulation;
  comparison: ComparisonData | null;
  comparing: boolean;
  onRun: () => void;
  char: string;
  setChar: (c: string) => void;
  v: ChartVar;
  setV: (v: ChartVar) => void;
  days: number; setDays: (days: number) => void; onCancel: () => void;
}) {
  const metrics: { key: string; label: string; goodWhenHigher: boolean }[] = [
    { key: "cash", label: "Cash", goodWhenHigher: true },
    { key: "physicalWellbeing", label: "Wellbeing", goodWhenHigher: true },
    { key: "stress", label: "Stress", goodWhenHigher: false },
    { key: "attitude", label: "Support controls", goodWhenHigher: true },
    { key: "accumulatedExposure", label: "Accum. exposure", goodWhenHigher: false },
  ];
  return (
    <div>
      <p className="hint">Branches from the current paused snapshot, preserving residents, edited world, parameters and RNG. Filter-off vs. filter-on; installation is charged to the factory if needed. Earlier exposure and costs are shared starting conditions.</p>
      <label>Simulated days <select aria-label="Comparison days" disabled={comparing} value={propsDays} onChange={(e) => setDays(Number(e.target.value))}>{[0.5, 1, 2, 4, 7].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
      <button className="primary" onClick={onRun} disabled={comparing}>{comparing ? "Running in background…" : "Run filter-off vs. filter-on comparison"}</button>
      {comparing && <button onClick={onCancel}>Cancel comparison</button>}

      {comparison && (
        <>
          <p className="hint">Source minute {comparison.startMinute} · {comparison.population} residents · {comparison.minutes / 1440} day(s). Live simulation unchanged. Factory cash: off {comparison.baseline.summary.factoryCash.toFixed(0)}, on {comparison.intervention.summary.factoryCash.toFixed(0)} credits.</p>
          <h2 style={{ marginTop: 12 }}>Final outcomes</h2>
          <table className="compare-table">
            <thead><tr><th>Character</th><th>Metric</th><th>Filter off</th><th>Filter on</th><th>Δ</th></tr></thead>
            <tbody>
              {sim.characters.map((c) =>
                metrics.map((m) => {
                  const b = comparison.baseline.summary.chars[c.id]?.[m.key as "cash"];
                  const i = comparison.intervention.summary.chars[c.id]?.[m.key as "cash"];
                  if (b === undefined || i === undefined) return <tr key={`${c.id}-${m.key}`}><td>{c.name}</td><td>{m.label}</td><td colSpan={3}>Result unavailable</td></tr>;
                  const diff = i - b;
                  const better = m.goodWhenHigher ? diff >= 0 : diff <= 0;
                  return (
                    <tr key={`${c.id}-${m.key}`}>
                      <td>{c.name}</td><td>{m.label}</td>
                      <td>{b.toFixed(m.key === "cash" || m.key === "accumulatedExposure" ? 0 : 2)}</td>
                      <td>{i.toFixed(m.key === "cash" || m.key === "accumulatedExposure" ? 0 : 2)}</td>
                      <td className={better ? "diff-better" : "diff-worse"}>{diff >= 0 ? "+" : ""}{diff.toFixed(m.key === "cash" || m.key === "accumulatedExposure" ? 0 : 2)}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>

          <h2 style={{ marginTop: 12 }}>Trajectory (baseline vs. filter)</h2>
          <select value={char} onChange={(e) => setChar(e.target.value)} aria-label="Compare character">
            {sim.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>{" "}
          <select value={v} onChange={(e) => setV(e.target.value as ChartVar)} aria-label="Compare variable">
            {Object.keys(VAR_LABELS).map((k) => <option key={k} value={k}>{VAR_LABELS[k as ChartVar]}</option>)}
          </select>
          <div style={{ marginTop: 8 }}>
            <LineChart
              series={[
                {
                  label: "Filter off",
                  color: "#d16a4f",
                  points: comparison.baseline.samples.filter((s) => v === "pollution" || !!s.chars[char]).map((s) => ({ x: s.minute, y: v === "pollution" ? s.avgPollution : snapVar(s.chars[char], v) })),
                },
                {
                  label: "Filter on",
                  color: "#7fb069",
                  points: comparison.intervention.samples.filter((s) => v === "pollution" || !!s.chars[char]).map((s) => ({ x: s.minute, y: v === "pollution" ? s.avgPollution : snapVar(s.chars[char], v) })),
                },
              ]}
            />
          </div>
          <p className="hint">These are outcomes of the configured illustrative model, not real-world causation.</p>
        </>
      )}
    </div>
  );
}

function AiSettings() {
  const [url, setUrl] = useState(() => { try { return localStorage.getItem("sandbox-ai-url") ?? ""; } catch { return ""; } });
  const [status, setStatus] = useState<string>(dialogueAdapter.available ? "remote" : "offline");
  const apply = () => {
    const trimmed = url.trim();
    configureRemoteAdapter(trimmed || null);
    try { if (trimmed) localStorage.setItem("sandbox-ai-url", trimmed); else localStorage.removeItem("sandbox-ai-url"); } catch { /* ignore */ }
    setStatus(dialogueAdapter.available ? "remote" : "offline");
  };
  return (
    <div style={{ marginBottom: 14, padding: 10, background: "var(--panel-2)", borderRadius: 8, border: "1px solid var(--border)" }}>
      <div style={{ fontWeight: 600, fontSize: 13 }}>Dialogue (optional)</div>
      <p className="hint">Point &quot;Speak&quot; at your own server-side endpoint (see <code>server/dialogue.example.mjs</code>). The API key stays on your server — never in this app.</p>
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-server.example" style={{ width: "100%", margin: "6px 0" }} aria-label="Dialogue server URL" />
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={apply}>Apply</button>
        <button onClick={() => { setUrl(""); configureRemoteAdapter(null); setStatus("offline"); try { localStorage.removeItem("sandbox-ai-url"); } catch { /* ignore */ } }}>Reset</button>
        <span className="hint" style={{ marginTop: 0 }}>Status: {status}</span>
      </div>
    </div>
  );
}

function ScenarioBuilder({ onBuild }: { onBuild: (config: SimulationConfig, goal: string) => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const build = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setBuilding(true);
    const result = await buildScenarioFromText(trimmed);
    setNote(result.note);
    onBuild(result.config, result.goal);
    setBuilding(false);
  };
  return (
    <div style={{ marginBottom: 14, padding: 10, background: "var(--panel-2)", borderRadius: 8, border: "1px solid var(--border)" }}>
      <div style={{ fontWeight: 600, fontSize: 13 }}>Build a scenario from text</div>
      <p className="hint">Describe a situation — e.g. &quot;a drought hits and 100 people are poor&quot;. Works offline (keyword parsing) or via a configured model server.</p>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. a drought hits and incomes drop" style={{ width: "100%", margin: "6px 0" }} aria-label="Scenario description" />
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="primary" onClick={build} disabled={building}>{building ? "Building…" : "Build"}</button>
        {note && <span className="hint" style={{ marginTop: 0 }}>{note}</span>}
      </div>
    </div>
  );
}

function HelpPanel() {
  const tabs: { name: string; effect: string }[] = [
    { name: "Dashboard", effect: "Live analytics: plain-language key insights, overview stats, line/bar/pie charts, per-character trends, personalities, and factor correlations. Read-only — it observes the simulation." },
    { name: "Timeline", effect: "A filterable log of every event (decisions, transactions, social, health, attitude, interventions). It explains what happened and why, with the recorded reasons behind each decision." },
    { name: "Charts", effect: "Plot any variable (wellbeing, stress, cash, exposure, attitude…) over time, per character. Read-only." },
    { name: "Compare", effect: "Runs the same seeded scenario with vs. without the pollution filter and compares outcomes side by side. Headless — it does not touch your live world." },
    { name: "Experiments", effect: "Runs repeated seeded batches and shows mean / min / max to reveal variability. Headless." },
    { name: "Model", effect: "The model's assumptions and parameters, plus the scenario builder and the optional dialogue-server setting." },
  ];

  const controls: { name: string; effect: string }[] = [
    { name: "Play / Pause · Step", effect: "Start/stop simulated time, or advance exactly one minute." },
    { name: "Speed", effect: "How fast simulated time passes (from 1 min/s to ~2.5 days/s)." },
    { name: "Reset", effect: "Rebuild the settlement from the current seed and configuration." },
    { name: "Save / Load", effect: "Download a versioned snapshot or restore one (a loaded run continues deterministically)." },
    { name: "Pollution / Noise", effect: "Toggle the spatial air-pollution or noise overlay to see where exposure is highest." },
    { name: "Roofs", effect: "Hide building roofs so you can see people inside." },
    { name: "Camera · Follow", effect: "Reset the view, or have the camera track a selected character." },
    { name: "People", effect: "Set the population and each person's job, education, personality, finances, and starting health." },
    { name: "Edit", effect: "Place, move, or remove objects and pollution sources while paused." },
    { name: "Install filter", effect: "The intervention: pay an install cost + daily operating cost to cut factory emissions." },
    { name: "Vote", effect: "Hold a town vote on the filter — each person weighs private interest, social influence, and conformity, then attitudes shift toward the result." },
    { name: "Scenarios", effect: "Apply a guided preset (pollution crisis, economic downturn, large city, …)." },
    { name: "Capture · Record · Share", effect: "Save a screenshot, record a video of the 3D view, or copy a shareable link." },
  ];

  const concepts: { name: string; effect: string }[] = [
    { name: "Environment", effect: "The factory emits pollution and noise onto a grid; concentration diffuses and decays. Exposure depends on where a person is and how long they stay, with indoor protection." },
    { name: "Needs & decisions", effect: "Each person has energy, hunger, mood, stress, social comfort, and wellbeing. Every few minutes they score possible actions (work, eat, rest, socialize, seek care…) and pick the best one — the reasons are recorded." },
    { name: "Economy", effect: "Integer credits, no debt. People earn wages/allowances, pay rent and living costs, and every transfer is logged in a ledger." },
    { name: "Attitudes & beliefs", effect: "Support for emission controls changes only through perceived experience and information; workers weigh wages against discomfort." },
    { name: "Relationships & theory of mind", effect: "Directional familiarity/trust/tension, plus each person's beliefs about others (who supports controls, who is trustworthy)." },
    { name: "Cognition", effect: "OCC-style emotions (appraised against goals), BDI intentions (plans persist until achieved or blocked), and two biases: loss aversion and availability." },
    { name: "Determinism", effect: "Everything is seeded and deterministic; the same seed reproduces the same run. This is an illustrative model, not real-world prediction." },
  ];

  return (
    <div className="help">
      <p className="hint">
        This is an exploratory sandbox — a set of illustrative assumptions, not a validated
        predictor of real people, health, or economies. Run it paused until you press Play.
      </p>

      <h2>Tabs</h2>
      {tabs.map((t) => (
        <div className="help-item" key={t.name}>
          <div className="help-name">{t.name}</div>
          <div className="help-text">{t.effect}</div>
        </div>
      ))}

      <h2>Controls</h2>
      {controls.map((c) => (
        <div className="help-item" key={c.name}>
          <div className="help-name">{c.name}</div>
          <div className="help-text">{c.effect}</div>
        </div>
      ))}

      <h2>Concepts</h2>
      {concepts.map((c) => (
        <div className="help-item" key={c.name}>
          <div className="help-name">{c.name}</div>
          <div className="help-text">{c.effect}</div>
        </div>
      ))}
    </div>
  );
}

function EnvironmentControls({ sim }: { sim: Simulation | null }) {
  const [pollution, setPollution] = useState(20);
  const [noise, setNoise] = useState(5);
  if (!sim) return null;
  return (
    <div style={{ marginBottom: 14, padding: 10, background: "var(--panel-2)", borderRadius: 8, border: "1px solid var(--border)" }}>
      <div style={{ fontWeight: 600, fontSize: 13 }}>Environment</div>
      <p className="hint">Inject pollution or noise to see the effect immediately (works while paused).</p>
      <label className="field" style={{ margin: "6px 0" }}>
        <span>Pollution burst</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="range" min={0} max={200} value={pollution} onChange={(e) => setPollution(Number(e.target.value))} aria-label="Pollution amount" />
          <span style={{ minWidth: 24, textAlign: "right" }}>{pollution}</span>
          <button onClick={() => sim.injectPollution(pollution)}>Apply</button>
        </div>
      </label>
      <label className="field" style={{ margin: "6px 0" }}>
        <span>Noise burst</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="range" min={0} max={100} value={noise} onChange={(e) => setNoise(Number(e.target.value))} aria-label="Noise amount" />
          <span style={{ minWidth: 24, textAlign: "right" }}>{noise}</span>
          <button onClick={() => sim.injectNoise(noise)}>Apply</button>
        </div>
      </label>
    </div>
  );
}

function ModelPanel({ onBuild, sim }: { onBuild: (config: SimulationConfig, goal: string) => void; sim: Simulation | null }) {
  const items: [string, string][] = [
    ["Pollution", "A spatial grid; sources emit, concentration diffuses and decays (open boundaries). Abstract 'AQ units'."],
    ["Exposure", "Depends on location and time indoors; indoor exposure is 25% of outdoor."],
    ["Wellbeing", "Hourly, with a delayed 24h exposure effect plus food/rest/care/housing recovery factors."],
    ["Economy", "Integer credits, no debt. Wages/allowances daily; meals and care cost money; every transfer is ledgered."],
    ["Attitude", "Support for emission controls changes only through perceived exposure and information; workers weigh wages."],
    ["Intervention", "Filter install (800 cr) + 40 cr/day operating cost, paid by the factory account."],
    ["Randomness", "Seeded (mulberry32); repeated seeds reproduce identical reproducible runs."],
  ];
  return (
    <div>
      <EnvironmentControls sim={sim} />
      <ScenarioBuilder onBuild={onBuild} />
      <AiSettings />
      <p className="hint">All relationships below are <strong>illustrative assumptions</strong> — this sandbox is an exploratory model, not a validated predictor of real people or health. See <code>docs/model.md</code>.</p>
      {items.map(([k, v]) => (
        <div key={k} style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{k}</div>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{v}</div>
        </div>
      ))}
    </div>
  );
}

function SetupModal({ specs, onApply, onCancel }: {
  specs: CharacterSpec[];
  onApply: (specs: CharacterSpec[]) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<CharacterSpec[]>(() => specs.map((s) => ({ ...s, personality: { ...s.personality } })));

  const update = (i: number, patch: Partial<CharacterSpec>) => {
    setDraft((d) => d.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  };
  const updatePersonality = (i: number, key: keyof Personality, value: number) => {
    setDraft((d) => d.map((s, idx) => (idx === i ? { ...s, personality: { ...s.personality, [key]: value } } : s)));
  };
  const setCount = (n: number) => {
    const count = Math.max(2, Math.min(8, n));
    setDraft((d) => {
      if (count === d.length) return d;
      if (count > d.length) {
        const rng = new SeededRng(hashString("people-extras"));
        const extras = resolveSpecs({ population: count }, rng).slice(d.length);
        return [...d, ...extras];
      }
      return d.slice(0, count);
    });
  };

  return (
    <div className="modal">
      <div className="modal-card">
        <h2>People &amp; setup</h2>
        <p className="hint">Choose how many people live here, and set each person's job, education, personality, finances, and health. Applying restarts the simulation with this roster.</p>
        <label className="field">
          <span>Population</span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="range" min={2} max={8} value={draft.length} onChange={(e) => setCount(Number(e.target.value))} aria-label="Population" />
            <strong>{draft.length}</strong>
          </div>
        </label>

        <div className="person-list">
          {draft.map((s, i) => (
            <div className="person-card" key={s.id}>
              <div className="person-head">
                <span className="char-dot" style={{ background: s.color }} />
                <input value={s.name} onChange={(e) => update(i, { name: e.target.value })} aria-label="Name" />
                <select value={s.role} onChange={(e) => update(i, { role: e.target.value })} aria-label="Job">
                  {JOBS.map((j) => <option key={j}>{j}</option>)}
                </select>
              </div>
              <div className="person-row">
                <label>Education
                  <select value={s.education} onChange={(e) => update(i, { education: e.target.value })}>
                    {EDUCATIONS.map((e) => <option key={e}>{e}</option>)}
                  </select>
                </label>
                <label>Finances
                  <select value={financeLabel(s.cashMinor)} onChange={(e) => update(i, { cashMinor: FINANCE_OPTIONS.find((o) => o.label === e.target.value)!.cash })}>
                    {FINANCE_OPTIONS.map((o) => <option key={o.label}>{o.label}</option>)}
                  </select>
                </label>
                <label>Health
                  <select value={healthLabel(s)} onChange={(e) => {
                    const h = HEALTH_OPTIONS.find((o) => o.label === e.target.value)!;
                    update(i, { physicalWellbeing: h.wb, stress: h.stress });
                  }}>
                    {HEALTH_OPTIONS.map((o) => <option key={o.label}>{o.label}</option>)}
                  </select>
                </label>
              </div>
              <div className="person-traits">
                {PERSONALITY_KEYS.map((p) => (
                  <label key={p.key} className="trait">
                    <span>{p.label}</span>
                    <input type="range" min={0} max={1} step={0.05} value={s.personality[p.key]}
                      onChange={(e) => updatePersonality(i, p.key, Number(e.target.value))} />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="modal-actions">
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" onClick={() => onApply(draft)}>Apply &amp; restart</button>
        </div>
      </div>
    </div>
  );
}

function Onboarding({ onDone }: { onDone: () => void }) {
  const steps = [
    "Build or edit a settlement, then watch people live in it — they work, eat, rest, travel, and talk.",
    "People have jobs, education, personalities, finances, and health. Click one to inspect their needs and the reasons behind each decision.",
    "Use the Dashboard for insights, charts, personalities, and factor analysis; run Experiments to see variability across seeds.",
    "Turn on Pollution, install the factory filter, and compare scenarios to explore trade-offs.",
  ];
  return (
    <div className="modal">
      <div className="modal-card">
        <h2>Welcome to Settlement Sandbox</h2>
        <ul className="onboarding-steps">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ul>
        <div className="modal-actions">
          <button className="primary" onClick={onDone}>Let&apos;s go</button>
        </div>
      </div>
    </div>
  );
}

const workerSpecs = (n: number): CharacterSpec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `worker-${i + 1}`,
    name: `Worker ${i + 1}`,
    role: "Factory worker",
    education: "Vocational",
    personality: { sociability: 0.5, curiosity: 0.4, patience: 0.5, confidence: 0.6, cooperation: 0.5, caution: 0.4, emotionalSensitivity: 0.4 },
    cashMinor: 100,
    physicalWellbeing: 85,
    stress: 15,
    color: "#e07a5f",
    accessory: "none",
    backstory: "A factory worker in a crowded job market.",
    attitude: 0,
  }));

const SCENARIOS: { id: string; name: string; goal: string; config: SimulationConfig }[] = [
  { id: "default", name: "Default · Harbor", goal: "Observe how the settlement evolves on its own.", config: { seed: "harbor" } },
  { id: "pollution", name: "Pollution crisis", goal: "Reduce residents' exposure before wellbeing collapses.", config: { seed: "crisis", population: 5, overrides: { factoryBaseEmission: 14 } } },
  { id: "austerity", name: "Economic downturn", goal: "Keep households solvent as incomes shrink and rent rises.", config: { seed: "austerity", overrides: { wageDaily: 55, rentDaily: 12, dailyEssentialExpense: 12 } } },
  { id: "healthy", name: "Healthy community", goal: "Keep everyone well — the filter is already installed.", config: { seed: "healthy", factoryFilter: true, population: 5 } },
  { id: "city", name: "Large city (500)", goal: "Run a 500-person city with instanced rendering.", config: { seed: "city", population: 500 } },
  { id: "mega", name: "Megacity (2000)", goal: "Stress-test with 2,000 people.", config: { seed: "mega", population: 2000 } },
  { id: "jobs", name: "Job shortage", goal: "More workers than workstations — watch the morning shift auction.", config: { seed: "jobs", characters: workerSpecs(8) } },
];

const PALETTE: ObjectKind[] = ["seat", "food", "decor", "pollution-source"];

export function App() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<WorldScene | null>(null);
  const simRef = useRef<Simulation | null>(null);
  const historyRef = useRef<HistorySample[]>([]);
  const playingRef = useRef(false);
  const speedRef = useRef(5);
  const fileRef = useRef<HTMLInputElement>(null);
  const configRef = useRef<SimulationConfig>({ seed: "harbor" });
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [, setTick] = useState(0);
  const [seed, setSeed] = useState("harbor");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [selection, setSelection] = useState<Selection>(null);
  const [overlay, setOverlay] = useState<{ pollution: boolean; noise: boolean }>({ pollution: false, noise: false });
  const [roofs, setRoofs] = useState(true);
  const [follow, setFollow] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [paletteKind, setPaletteKind] = useState<ObjectKind>("seat");
  const [editTool, setEditTool] = useState<"place" | "move" | "remove">("place");
  const [pendingMove, setPendingMove] = useState<string | null>(null);
  const [tab, setTab] = useState<"dashboard" | "timeline" | "charts" | "compare" | "experiments" | "model" | "help">("dashboard");
  const [chartVar, setChartVar] = useState<ChartVar>("physicalWellbeing");
  const [eventFilter, setEventFilter] = useState<EventType | "all">("all");
  const [comparison, setComparison] = useState<ComparisonData | null>(null);
  const [compareDays, setCompareDays] = useState(0.5);
  const [compareError, setCompareError] = useState<string | null>(null);
  const compareController = useRef<AbortController | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [checkpointMessage, setCheckpointMessage] = useState<string | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>(() => { try { return readCheckpoints(localStorage); } catch { return []; } });
  const autoSaveEnabled = useRef(false);
  const lastAutoData = useRef("");
  const [comparing, setComparing] = useState(false);
  const [compareChar, setCompareChar] = useState("fern");
  const [compareVar, setCompareVar] = useState<ChartVar>("physicalWellbeing");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [customSpecs, setCustomSpecs] = useState<CharacterSpec[] | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [shareDone, setShareDone] = useState(false);
  const [recording, setRecording] = useState(false);
  const [onboarded, setOnboarded] = useState(() => {
    try { return localStorage.getItem("sandbox-onboarded") === "1"; } catch { return true; }
  });

  useEffect(() => {
    playingRef.current = playing;
    if (playing) autoSaveEnabled.current = true;
    sceneRef.current?.setPaused(!playing);
  }, [playing]);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { sceneRef.current?.setOverlays(overlay.pollution, overlay.noise); }, [overlay]);
  useEffect(() => { sceneRef.current?.setRoofsVisible(roofs); }, [roofs]);
  useEffect(() => { sceneRef.current?.setFollow(follow); }, [follow]);
  useEffect(() => {
    try { const u = localStorage.getItem("sandbox-ai-url"); if (u) configureRemoteAdapter(u); } catch { /* ignore */ }
  }, []);

  const rebuild = useCallback((s: Simulation, history?: HistorySample[]) => {
    compareController.current?.abort();
    setComparing(false); setCompareError(null);
    configRef.current = JSON.parse(JSON.stringify(s.initialConfig));
    setSeed(s.seed); setCustomSpecs(s.initialConfig.characters ?? null);
    setCompareChar(s.characters[0]?.id ?? "fern");
    setPlaying(false); playingRef.current = false;
    simRef.current = s;
    sceneRef.current?.build(s);
    historyRef.current = history ?? [snapshot(s)];
    setSelection(null);
    setFollow(null);
    setComparison(null);
    setPendingMove(null);
    setTick((t) => t + 1);
  }, []);

  const storeCheckpoint = useCallback((kind: CheckpointKind, label: string) => {
    const current = simRef.current; if (!current) return;
    const data = serializeSession(current, historyRef.current);
    if (kind === "auto" && data === lastAutoData.current) return;
    const entries = addCheckpoint(localStorage, { kind, label: label.trim() || fmtClock(current.clock), minute: current.clock.totalMinutes, seed: current.seed, people: current.characters.length, data });
    setCheckpoints(entries); autoSaveEnabled.current = true;
    if (kind === "auto") lastAutoData.current = data;
    setCheckpointMessage(kind === "auto" ? "Automatic recovery checkpoint saved." : "Checkpoint saved.");
  }, []);

  useEffect(() => {
    try { setCheckpoints(readCheckpoints(localStorage)); }
    catch (e) { setCheckpointMessage((e as Error).message); setSessionMessage("History storage could not be read. Open History for details; download Save before leaving."); }
    const attempt = () => {
      if (!autoSaveEnabled.current) return;
      try { storeCheckpoint("auto", "Automatic recovery"); }
      catch (e) { setCheckpointMessage((e as Error).message); setSessionMessage("Automatic recovery save failed. Use Save to download the session."); }
    };
    const hidden = () => { if (document.visibilityState === "hidden") attempt(); };
    const timer = window.setInterval(attempt, 60000);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", attempt);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", attempt); compareController.current?.abort(); };
  }, [storeCheckpoint]);

  const restoreCheckpoint = (entry: Checkpoint) => {
    try {
      const loaded = deserializeSession(entry.data);
      storeCheckpoint("backup", "Before restoring " + entry.label);
      rebuild(loaded.sim, loaded.history); setGoal(null);
      setHistoryOpen(false); setSessionMessage("Restored checkpoint, paused. Your previous session is retained as a recovery backup.");
    } catch (e) { setCheckpointMessage((e as Error).message); }
  };

  const applyConfig = useCallback((config: SimulationConfig, goalText?: string | null) => {
    configRef.current = config;
    rebuild(new Simulation(config));
    if (goalText !== undefined) setGoal(goalText);
  }, [rebuild]);

  useEffect(() => {
    const onHash = () => {
      const shared = decodeShare(window.location.hash);
      if (!shared) return;
      const cfg = payloadToConfig(shared);
      applyConfig(cfg, shared.goal ?? null);
      setSeed(cfg.seed);
      if (cfg.characters) setCustomSpecs(cfg.characters);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [applyConfig]);

  const handleEdit = useCallback((sel: Selection) => {
    const sim = simRef.current;
    if (!sim) return;
    if (editTool === "place") {
      if (sel?.kind === "cell") { sim.addObject(paletteKind, sel.cell); setTick((t) => t + 1); }
    } else if (editTool === "remove") {
      if (sel?.kind === "object") { sim.removeObject(sel.id); setTick((t) => t + 1); }
    } else if (editTool === "move") {
      if (!pendingMove && sel?.kind === "object") setPendingMove(sel.id);
      else if (pendingMove && sel?.kind === "cell") { sim.moveObject(pendingMove, sel.cell); setPendingMove(null); setTick((t) => t + 1); }
      else if (pendingMove && sel?.kind === "object") setPendingMove(sel.id);
    }
  }, [editTool, paletteKind, pendingMove]);

  const selectHandlerRef = useRef(handleEdit);
  selectHandlerRef.current = handleEdit;
  const selectRef = useRef((sel: Selection) => {
    if (editMode) selectHandlerRef.current(sel);
    else setSelection(sel);
    if (!editMode && sel?.kind === "character") {
      const c = simRef.current?.characters.find((x) => x.id === sel.id);
      if (c) sceneRef.current?.focusOn(c.pos);
    }
  });
  selectRef.current = (sel: Selection) => {
    if (editMode) selectHandlerRef.current(sel);
    else setSelection(sel);
    if (!editMode && sel?.kind === "character") {
      const c = simRef.current?.characters.find((x) => x.id === sel.id);
      if (c) sceneRef.current?.focusOn(c.pos);
    }
  };

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const shared = decodeShare(window.location.hash);
    const initConfig: SimulationConfig = shared ? payloadToConfig(shared) : { seed };
    let scene: WorldScene;
    let sim: Simulation;
    try {
      scene = new WorldScene(viewport);
      sim = new Simulation(initConfig);
    } catch (e) {
      setFatalError((e as Error).message);
      return;
    }
    configRef.current = initConfig;
    if (shared) {
      setSeed(initConfig.seed);
      if (initConfig.characters) setCustomSpecs(initConfig.characters);
      if (shared.goal) setGoal(shared.goal);
    }
    sceneRef.current = scene;
    simRef.current = sim;
    historyRef.current = [snapshot(sim)];
    scene.build(sim);
    scene.setRoofsVisible(roofs);
    scene.setPaused(true); // start paused until the user presses Play
    scene.onSelect = (sel) => selectRef.current(sel);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const s = simRef.current;
      const sc = sceneRef.current;
      if (s && sc) {
        if (playingRef.current) {
          // Accumulate fractional simulated minutes so slow speeds still tick.
          acc += speedRef.current * dt;
          const steps = Math.min(4000, Math.floor(acc));
          if (steps > 0) {
            acc -= steps;
            advanceWithSampling(s, steps, historyRef.current);
          }
        } else {
          acc = 0;
        }
        sc.update(s);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const uiTimer = setInterval(() => setTick((t) => t + 1), 120);
    const ro = new ResizeObserver(() => {
      if (viewport.clientWidth > 0) scene.resize(viewport.clientWidth, viewport.clientHeight);
    });
    ro.observe(viewport);
    scene.resize(viewport.clientWidth, viewport.clientHeight);

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(uiTimer);
      ro.disconnect();
      recorderRef.current?.stop();
      scene.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sim = simRef.current;
  const selectedChar = selection?.kind === "character" ? sim?.characters.find((c) => c.id === selection.id) ?? null : null;
  const selectedObject = selection?.kind === "object" ? sim?.world.objects.find((o) => o.id === selection.id) ?? null : null;

  const save = () => {
    if (!sim) return;
    const blob = new Blob([serializeSession(sim, historyRef.current, true)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `settlement-${sim.seed}-day${sim.clock.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const share = async () => {
    const cfg = configRef.current;
    const payload: SharePayload = {
      seed: cfg.seed,
      population: cfg.population,
      characters: cfg.characters,
      factoryFilter: cfg.factoryFilter,
      overrides: cfg.overrides,
      goal: goal ?? undefined,
    };
    const hash = "#" + encodeShare(payload);
    window.history.replaceState(null, "", hash);
    try { await navigator.clipboard.writeText(window.location.href); } catch { setSessionMessage("Scenario link is in the address bar, but clipboard access failed. Copy the URL manually. Use Save for live progress or edited maps."); return; }
    setShareDone(true);
    setTimeout(() => setShareDone(false), 2000);
  };

  const toggleRecording = () => {
    if (recording) {
      recorderRef.current?.stop();
      recorderRef.current = null;
      setRecording(false);
      return;
    }
    const canvas = sceneRef.current?.getCanvas();
    if (!canvas || typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      window.alert("Recording is not supported in this browser.");
      return;
    }
    const mime = ["video/webm", "video/webm;codecs=vp9", "video/webm;codecs=vp8"].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) { window.alert("No supported video format for recording."); return; }
    const stream = canvas.captureStream(30);
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: mime });
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `settlement-replay-${seed}-day${simRef.current?.clock.day ?? 1}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
  };

  const loadFile = (file: File) => {
    file.text().then((text) => {
      try {
        const loaded = deserializeSession(text);
        rebuild(loaded.sim, loaded.history);
        setGoal(null);
        setSessionMessage(loaded.legacyHistory ? "Legacy save loaded: chart history starts at the saved moment; Reset uses the saved attributes because the original setup was not recorded." : "Session and sampled chart history restored. Comparison/batch result tables are not stored.");
        autoSaveEnabled.current = true;
      } catch (e) {
        window.alert(`Could not load save: ${(e as Error).message}`);
      }
    });
  };

  const runComparison = async () => {
    const source = simRef.current; if (!source) return;
    compareController.current?.abort();
    const controller = new AbortController(); compareController.current = controller;
    setPlaying(false); playingRef.current = false;
    setComparing(true); setComparison(null); setCompareError(null); setTab("compare");
    try {
      const result = await experimentTask<ComparisonData>({ kind: "compare", save: serialize(source), minutes: compareDays * 1440 }, controller.signal);
      setComparison(result);
    } catch (e) { if (compareController.current === controller) setCompareError((e as Error).message); }
    finally { if (compareController.current === controller) setComparing(false); }
  };

  const toggleFilter = () => {
    if (!sim) return;
    if (!sim.factory.filterInstalled) sim.installFilter();
    else sim.setFilterOperating(!sim.factory.filterOperating);
    setTick((t) => t + 1);
  };

  if (fatalError) {
    return (
      <div className="app">
        <div className="fatal">
          <h1>Failed to start the simulation</h1>
          <p>{fatalError}</p>
          <p className="hint">This usually means the browser could not create a WebGL context (the limit is reached when many 3D tabs are open). Close other 3D tabs and reload.</p>
        </div>
      </div>
    );
  }

  const openSetup = () => {
    if (!sim) return;
    const specs: CharacterSpec[] = sim.characters.map((c) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      education: c.education,
      personality: { ...c.personality },
      cashMinor: c.household.cashMinor,
      physicalWellbeing: c.needs.physicalWellbeing,
      stress: c.needs.stress,
      color: c.color,
      accessory: c.accessory,
      backstory: c.backstory,
      attitude: c.attitude.supportEmissionControls,
    }));
    setCustomSpecs(specs);
    setSetupOpen(true);
  };

  return (
    <div className="app">
      <header className="header">
        <h1>Settlement Sandbox</h1>
        <span className="clock">{sim ? fmtClock(sim.clock) : "—"}</span>
        {sim && <span className="weather" title="Today's weather">{sim.weather.condition} · {sim.weather.temperature}°C</span>}
        <button onClick={() => setPlaying((p) => !p)} title="Play/pause">{playing ? "Pause" : "Play"}</button>
        <button onClick={() => { if (simRef.current) advanceWithSampling(simRef.current, 1, historyRef.current); setTick((t) => t + 1); }} title="Advance one minute">Step</button>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Speed">
          <option value={1}>1× (1 min/s)</option>
          <option value={5}>5 min/s</option>
          <option value={30}>30 min/s</option>
          <option value={120}>2 hours/s</option>
          <option value={600}>10 hours/s</option>
          <option value={3600}>2.5 days/s</option>
        </select>
        <button onClick={() => { applyConfig({ ...configRef.current, seed }, null); setSessionMessage("Restarted the configured scenario. Use Default · Harbor to return to defaults."); setPlaying(false); }}>Reset</button>
        <button onClick={save} title="Download simulation state and chart samples; result tables are excluded">Save</button>
        <button onClick={() => { setPlaying(false); setHistoryOpen(true); }}>History</button>
        <button onClick={() => fileRef.current?.click()}>Load</button>
        <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: "none" }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) loadFile(f); e.target.value = ""; }} />
        <button className={overlay.pollution ? "active" : ""} onClick={() => setOverlay((o) => ({ ...o, pollution: !o.pollution }))}>Pollution</button>
        <button className={overlay.noise ? "active" : ""} onClick={() => setOverlay((o) => ({ ...o, noise: !o.noise }))}>Noise</button>
        <button className={roofs ? "active" : ""} onClick={() => setRoofs((r) => !r)}>Roofs</button>
        <button onClick={() => sceneRef.current?.resetCamera()}>Camera</button>
        <button className={follow ? "active" : ""} disabled={!selectedChar}
          onClick={() => setFollow(follow ? null : selectedChar?.id ?? null)}>Follow</button>
        <button onClick={openSetup}>People</button>
        <button className={editMode ? "active" : ""} onClick={() => { setEditMode((m) => !m); setPendingMove(null); }}>Edit</button>
        <button className="primary" onClick={toggleFilter} title="Install or toggle the factory pollution filter">
          {sim?.factory.filterInstalled ? (sim.factory.filterOperating ? "Filter: on" : "Filter: off") : "Install filter (800 cr)"}
        </button>
        <button onClick={() => { simRef.current?.holdVote(); setTick((t) => t + 1); }} title="Hold a town vote on the filter">Vote</button>
        <button onClick={() => { const url = sceneRef.current?.capture(); if (url) { const a = document.createElement("a"); a.href = url; a.download = `settlement-view-${seed}-day${simRef.current?.clock.day ?? 1}.png`; a.click(); } }} title="Download a screenshot of the 3D view">Capture</button>
        <button className={recording ? "danger" : ""} onClick={toggleRecording} title="Record the 3D view as a video">{recording ? "Stop" : "Record"}</button>
        <button onClick={share} title="Share the configured starting setup; live progress and map edits require Save or History export">{shareDone ? "Link copied" : "Share"}</button>
        <select value="" onChange={(e) => { const sc = SCENARIOS.find((x) => x.id === e.target.value); if (sc) { applyConfig(sc.config, sc.goal); setPlaying(false); } }} aria-label="Scenarios">
          <option value="" disabled>Scenarios…</option>
          {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input className="seed-input" value={seed} onChange={(e) => setSeed(e.target.value)} aria-label="Seed" title="Change the seed, then click Reset to apply it" />
      </header>

      {(sessionMessage || checkpoints.length > 0) && <div className="goal-banner"><span>{sessionMessage ?? "Previous history checkpoints are available in this browser. Open History to restore before starting a new run."}</span><button onClick={() => setHistoryOpen(true)}>History</button></div>}

      {goal && (
        <div className="goal-banner">
          <span><strong>Goal:</strong> {goal}</span>
          <button onClick={() => setGoal(null)}>Dismiss</button>
        </div>
      )}

      <div className="main">
        <aside className="panel">
          <h2>Characters</h2>
          <div className="char-list">
            {sim?.characters.map((c) => (
              <div key={c.id}
                className={`char-card ${selection?.kind === "character" && selection.id === c.id ? "selected" : ""}`}
                onClick={() => { setEditMode(false); setSelection({ kind: "character", id: c.id }); }}
                role="button" tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { setEditMode(false); setSelection({ kind: "character", id: c.id }); } }}>
                <span className="char-dot" style={{ background: c.color }} />
                <div>
                  <div className="name">{c.name}</div>
                  <div className="role">{c.role}</div>
                </div>
                <span className="status">{actionLabel(c)}</span>
              </div>
            ))}
          </div>

          {editMode && (
            <>
              <h2 style={{ marginTop: 14 }}>Edit palette</h2>
              <div className="palette">
                {PALETTE.map((k) => (
                  <button key={k} className={editTool === "place" && paletteKind === k ? "active" : ""}
                    onClick={() => { setEditTool("place"); setPaletteKind(k); }}>{k}</button>
                ))}
                <button className={editTool === "move" ? "active" : ""} onClick={() => setEditTool("move")}>Move</button>
                <button className={editTool === "remove" ? "active" : ""} onClick={() => setEditTool("remove")}>Remove</button>
              </div>
              <p className="hint">
                {editTool === "place" && `Click a cell to place a ${paletteKind}.`}
                {editTool === "move" && (pendingMove ? "Click a destination cell to move the object." : "Click an object to move.")}
                {editTool === "remove" && "Click an object to remove it."}
              </p>
            </>
          )}

          <h2 style={{ marginTop: 14 }}>Inspector</h2>
          {!selection && <p className="hint">Click a character, object, or cell in the 3D view to inspect it.</p>}
          {selectedChar && sim && <CharacterInspector c={selectedChar} sim={sim} />}
          {selectedObject && <ObjectInspector obj={selectedObject} factoryFilter={sim?.factory.filterInstalled ?? false} />}
          {selection?.kind === "cell" && sim && <CellInspector cell={selection.cell} sim={sim} />}
        </aside>

        <div className="viewport" ref={viewportRef} />
        {(overlay.pollution || overlay.noise) && (
          <div className="legend">
            {overlay.pollution && (
              <>
                <div style={{ color: "var(--text)" }}>Pollution (abstract AQ units)</div>
                <div className="bar" />
                <div className="labels"><span>low</span><span>high</span></div>
              </>
            )}
            {overlay.noise && (
              <>
                <div style={{ color: "var(--text)", marginTop: overlay.pollution ? 10 : 0 }}>Noise (abstract units)</div>
                <div className="bar noise" />
                <div className="labels"><span>low</span><span>high</span></div>
              </>
            )}
          </div>
        )}

        <aside className="panel right">
          <div className="tabs" role="tablist">
            {(["dashboard", "timeline", "charts", "compare", "experiments", "model", "help"] as const).map((t) => (
              <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)} role="tab" aria-selected={tab === t}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>

          {tab === "dashboard" && sim && <Dashboard sim={sim} history={historyRef.current} />}
          {tab === "timeline" && sim && (
            <>
              <div className="tabs">
                {(["all", "decision", "transaction", "social", "health", "attitude", "intervention", "info"] as const).map((f) => (
                  <button key={f} className={eventFilter === f ? "active" : ""} onClick={() => setEventFilter(f)}>{f}</button>
                ))}
              </div>
              <Timeline sim={sim} filter={eventFilter} />
            </>
          )}
          {tab === "charts" && sim && <ChartsPanel sim={sim} history={historyRef.current} v={chartVar} setV={setChartVar} />}
          {compareError && tab === "compare" && <p className="hint" role="alert">{compareError}</p>}
          {tab === "compare" && sim && (
            <ComparePanel sim={sim} comparison={comparison} comparing={comparing} onRun={runComparison}
              char={compareChar} setChar={setCompareChar} v={compareVar} setV={setCompareVar} days={compareDays} setDays={setCompareDays} onCancel={() => compareController.current?.abort()} />
          )}
          {tab === "experiments" && sim && <ExperimentsPanel sim={sim} />}
          {tab === "model" && <ModelPanel onBuild={(config, goal) => { applyConfig(config, goal); setPlaying(false); }} sim={sim} />}
          {tab === "help" && <HelpPanel />}
        </aside>
      </div>

      {setupOpen && customSpecs && (
        <SetupModal
          specs={customSpecs}
          onCancel={() => setSetupOpen(false)}
          onApply={(specs) => {
            setCustomSpecs(specs);
            setSetupOpen(false);
            applyConfig({ ...configRef.current, seed: simRef.current?.seed ?? seed, characters: specs, population: undefined }, null);
            setPlaying(false);
          }}
        />
      )}

      {historyOpen && <HistoryPanel entries={checkpoints} message={checkpointMessage} onCreate={(label) => { try { storeCheckpoint("manual", label); } catch (e) { setCheckpointMessage((e as Error).message); } }} onRestore={restoreCheckpoint} onDelete={(id) => { try { setCheckpoints(deleteCheckpoint(localStorage, id)); } catch (e) { setCheckpointMessage((e as Error).message); } }} onClose={() => setHistoryOpen(false)} />}

      {!onboarded && (
        <Onboarding onDone={() => { try { localStorage.setItem("sandbox-onboarded", "1"); } catch { /* ignore */ } setOnboarded(true); }} />
      )}
    </div>
  );
}
