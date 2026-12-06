import { useState } from "react";
import { snapshot } from "../core/metrics";
import type { Character, CharSnapshot, HistorySample, Simulation } from "../core";
import { BarChart, LineChart, PieChart, type Series } from "./charts";

type Var =
  | "physicalWellbeing"
  | "stress"
  | "cash"
  | "attitude"
  | "accumulatedExposure"
  | "energy"
  | "hunger"
  | "mood"
  | "socialComfort"
  | "pollution";

const VAR_LABELS: Record<Var, string> = {
  physicalWellbeing: "Physical wellbeing",
  stress: "Stress",
  cash: "Cash",
  attitude: "Support for controls",
  accumulatedExposure: "Accumulated exposure",
  energy: "Energy",
  hunger: "Satiety",
  mood: "Mood",
  socialComfort: "Social comfort",
  pollution: "Avg pollution",
};

const TRAIT_LABELS: { key: keyof Character["personality"]; label: string }[] = [
  { key: "sociability", label: "Sociability" },
  { key: "curiosity", label: "Curiosity" },
  { key: "patience", label: "Patience" },
  { key: "confidence", label: "Confidence" },
  { key: "cooperation", label: "Cooperation" },
  { key: "caution", label: "Caution" },
  { key: "emotionalSensitivity", label: "Sensitivity" },
];

const BAR_VARS: { key: string; label: string; get: (c: Character) => number }[] = [
  { key: "cash", label: "Cash", get: (c) => c.household.cashMinor },
  { key: "physicalWellbeing", label: "Wellbeing", get: (c) => c.needs.physicalWellbeing },
  { key: "stress", label: "Stress", get: (c) => c.needs.stress },
  { key: "accumulatedExposure", label: "Accum. exposure", get: (c) => c.exposure.accumulatedExposure },
  { key: "workMinutes", label: "Work (min)", get: (c) => c.stats.workMinutes },
  { key: "socialInteractions", label: "Social count", get: (c) => c.stats.socialInteractions },
  { key: "mealsEaten", label: "Meals eaten", get: (c) => c.stats.mealsEaten },
  { key: "attitude", label: "Support controls", get: (c) => c.attitude.supportEmissionControls },
];

const ACTION_LABELS: [string, string][] = [
  ["idle", "Idle"],
  ["travel", "Travel"],
  ["work", "Work"],
  ["eat", "Eat"],
  ["rest", "Rest"],
  ["socialize", "Socialize"],
  ["seek_care", "Seek care"],
  ["recover", "Recover"],
];

const ACTION_COLORS: Record<string, string> = {
  idle: "#8fa3b3",
  travel: "#4fa3d1",
  work: "#e07a5f",
  eat: "#5fae4f",
  rest: "#9a8fbf",
  socialize: "#e0b04f",
  seek_care: "#6fa3c8",
  recover: "#7fb069",
};

const JOB_COLORS: Record<string, string> = {
  "Factory worker": "#e07a5f",
  Shopkeeper: "#e0b04f",
  Caregiver: "#6fa3c8",
  Student: "#4fa3d1",
  Resident: "#7fb069",
  Unemployed: "#8fa3b3",
};

type Insight = { severity: "bad" | "warn" | "info" | "good"; text: string };

function snapVal(s: CharSnapshot, v: Var): number {
  switch (v) {
    case "accumulatedExposure": return s.accumulatedExposure;
    case "cash": return s.cash;
    case "attitude": return s.attitude;
    case "pollution": return 0;
    default: return s[v];
  }
}

function seriesFor(sim: Simulation, history: HistorySample[], v: Var): Series[] {
  if (v === "pollution") {
    return [{ label: "Avg pollution", color: "#e67e22", points: history.map((s) => ({ x: s.minute, y: s.avgPollution })) }];
  }
  return sim.characters.map((c) => ({
    label: c.name,
    color: c.color,
    points: history.map((s) => ({ x: s.minute, y: snapVal(s.chars[c.id], v) })),
  }));
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const mx = mean(xs.slice(0, n));
  const my = mean(ys.slice(0, n));
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? 0 : num / den;
}

function slope(points: { x: number; y: number }[]): number {
  const n = points.length;
  if (n < 2) return 0;
  const mx = mean(points.map((p) => p.x));
  const my = mean(points.map((p) => p.y));
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) * (p.x - mx);
  }
  return den === 0 ? 0 : num / den;
}

function generateInsights(sim: Simulation, history: HistorySample[]): Insight[] {
  const out: Insight[] = [];
  const chars = sim.characters;
  const p = sim.params;

  // Financial stress.
  const stressed = chars.filter((c) => c.household.cashMinor < p.dailyEssentialExpense * 2);
  if (stressed.length > 0) {
    out.push({
      severity: "bad",
      text: `${stressed.map((c) => c.name).join(", ")} ${stressed.length === 1 ? "is" : "are"} financially stressed (under ${p.dailyEssentialExpense * 2} credits).`,
    });
  }

  // Unwell.
  const unwell = chars.filter((c) => c.needs.physicalWellbeing < 50);
  if (unwell.length > 0) {
    out.push({
      severity: "bad",
      text: `${unwell.map((c) => c.name).join(", ")} ${unwell.length === 1 ? "is" : "are"} unwell (wellbeing under 50).`,
    });
  }

  // Declining wellbeing.
  const declines = chars
    .map((c) => ({ c, s: slope(history.map((h) => ({ x: h.minute, y: h.chars[c.id].physicalWellbeing }))) }))
    .filter((x) => x.s < -0.0005)
    .sort((a, b) => a.s - b.s);
  for (const d of declines.slice(0, 3)) {
    out.push({
      severity: "warn",
      text: `${d.c.name}'s wellbeing is trending down (${(d.s * 60).toFixed(2)} points/hour).`,
    });
  }

  // Highest exposure.
  const maxExp = chars.reduce((a, c) => (c.exposure.accumulatedExposure > a.exposure.accumulatedExposure ? c : a), chars[0]);
  if (maxExp && maxExp.exposure.accumulatedExposure > 0) {
    out.push({
      severity: "warn",
      text: `${maxExp.name} has the highest accumulated exposure (${maxExp.exposure.accumulatedExposure.toFixed(0)} AQ).`,
    });
  }

  // Factory filter affordability.
  if (!sim.factory.filterInstalled) {
    if (sim.factory.cashMinor < p.filterInstallCost) {
      out.push({
        severity: "warn",
        text: `The factory cannot yet afford the pollution filter (${sim.factory.cashMinor}/${p.filterInstallCost} credits).`,
      });
    } else {
      out.push({
        severity: "info",
        text: `The factory can now afford the pollution filter (${sim.factory.cashMinor} credits available).`,
      });
    }
  } else {
    out.push({
      severity: "good",
      text: `The factory filter is installed${sim.factory.filterOperating ? " and operating" : " but turned off"}.`,
    });
  }

  // Pollution trend.
  if (history.length >= 2) {
    const first = history[0].avgPollution;
    const last = history[history.length - 1].avgPollution;
    if (last > first + 0.05) {
      out.push({ severity: "warn", text: `Pollution is spreading: average concentration rose from ${first.toFixed(2)} to ${last.toFixed(2)} AQ.` });
    } else if (first > 0.05) {
      out.push({ severity: "good", text: `Average pollution is stable or falling (${last.toFixed(2)} AQ).` });
    }
  }

  // Strongest attitude.
  const maxAtt = chars.reduce((a, c) => (c.attitude.supportEmissionControls > a.attitude.supportEmissionControls ? c : a), chars[0]);
  if (maxAtt && maxAtt.attitude.supportEmissionControls > 0.4) {
    out.push({ severity: "info", text: `${maxAtt.name} is the strongest supporter of emission controls (${maxAtt.attitude.supportEmissionControls.toFixed(2)}).` });
  }

  // Social isolation.
  const isolated = chars.filter((c) => Object.values(c.relationships).every((r) => r.familiarity < 0.05));
  if (isolated.length > 0) {
    out.push({
      severity: "info",
      text: `${isolated.map((c) => c.name).join(", ")} ${isolated.length === 1 ? "has" : "have"} few social connections so far.`,
    });
  }

  // Work attendance.
  const mostWork = chars.reduce((a, c) => (c.stats.workMinutes > a.stats.workMinutes ? c : a), chars[0]);
  if (mostWork && mostWork.stats.workMinutes > 0) {
    out.push({ severity: "info", text: `${mostWork.name} has worked the most (${mostWork.stats.workMinutes} min).` });
  }

  const order = { bad: 3, warn: 2, info: 1, good: 0 };
  out.sort((a, b) => order[b.severity] - order[a.severity]);
  return out.slice(0, 10);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

function PersonalityCard({ c }: { c: Character }) {
  return (
    <div className="personality-card">
      <div className="personality-head">
        <span className="char-dot" style={{ background: c.color }} />
        <span className="name">{c.name}</span>
        <span className="role">{c.role}</span>
      </div>
      {TRAIT_LABELS.map((t) => (
        <div className="traitbar" key={t.key}>
          <span>{t.label}</span>
          <div className="traitbar-track"><div style={{ width: `${Math.round(c.personality[t.key] * 100)}%`, background: c.color }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Dashboard({ sim, history }: { sim: Simulation; history: HistorySample[] }) {
  const [v, setV] = useState<Var>("physicalWellbeing");
  const [barVar, setBarVar] = useState("cash");
  const chars = sim.characters;
  const insights = generateInsights(sim, history);

  const meanWellbeing = mean(chars.map((c) => c.needs.physicalWellbeing));
  const meanStress = mean(chars.map((c) => c.needs.stress));
  const meanCash = mean(chars.map((c) => c.household.cashMinor));
  const currentPollution = snapshot(sim);
  const avgPollution = mean(history.map((s) => s.avgPollution));
  const maxPollution = history.reduce((a, s) => Math.max(a, s.maxPollution), 0);
  const totalExposure = chars.reduce((a, c) => a + c.exposure.accumulatedExposure, 0);

  const barDef = BAR_VARS.find((b) => b.key === barVar) ?? BAR_VARS[0];
  const barData = chars.map((c) => ({ label: c.name, value: barDef.get(c), color: c.color }));

  const jobCounts = new Map<string, number>();
  for (const c of chars) jobCounts.set(c.role, (jobCounts.get(c.role) ?? 0) + 1);
  const jobPie = [...jobCounts.entries()].map(([label, value]) => ({
    label,
    value,
    color: JOB_COLORS[label] ?? "#8fa3b3",
  }));

  const timePie = ACTION_LABELS.map(([key, label]) => ({
    label,
    value: chars.reduce((a, c) => a + ((c.stats.minutesByAction as Record<string, number>)[key] ?? 0), 0),
    color: ACTION_COLORS[key],
  })).filter((d) => d.value > 0);

  const correlations: { label: string; r: number; note: string }[] = [
    { label: "Exposure ↔ wellbeing", r: pearson(chars.map((c) => c.exposure.accumulatedExposure), chars.map((c) => c.needs.physicalWellbeing)), note: "more exposure, lower wellbeing" },
    { label: "Cash ↔ stress", r: pearson(chars.map((c) => c.household.cashMinor), chars.map((c) => c.needs.stress)), note: "less money, more stress" },
    { label: "Exposure ↔ support for controls", r: pearson(chars.map((c) => c.exposure.accumulatedExposure), chars.map((c) => c.attitude.supportEmissionControls)), note: "more exposure, more support" },
    { label: "Satiety ↔ mood", r: pearson(chars.map((c) => c.needs.hunger), chars.map((c) => c.needs.mood)), note: "well-fed, better mood" },
  ];

  const trends = chars.map((c) => ({ c, s: slope(history.map((h) => ({ x: h.minute, y: snapVal(h.chars[c.id], v) }))) }));

  return (
    <div className="dashboard">
      <h2>Key insights</h2>
      {insights.length === 0 && <p className="hint">Run the simulation a little to generate insights.</p>}
      <div className="insights">
        {insights.map((ins, i) => (
          <div key={i} className={`insight ${ins.severity}`}>{ins.text}</div>
        ))}
      </div>

      <h2>Overview</h2>
      <div className="stat-grid">
        <Stat label="Population" value={String(chars.length)} />
        <Stat label="Day" value={`${sim.clock.day} · ${String(sim.clock.hour).padStart(2, "0")}:${String(sim.clock.minute).padStart(2, "0")}`} />
        <Stat label="Mean wellbeing" value={meanWellbeing.toFixed(0)} />
        <Stat label="Mean stress" value={meanStress.toFixed(0)} />
        <Stat label="Mean cash" value={meanCash.toFixed(0)} />
        <Stat label="Current pollution" value={currentPollution.avgPollution.toFixed(2)} hint={`current peak ${currentPollution.maxPollution.toFixed(1)} AQ`} />
        <Stat label="Sampled-history avg" value={avgPollution.toFixed(2)} hint={`${history.length} samples · history peak ${maxPollution.toFixed(1)} AQ`} />
        <Stat label="Factory cash" value={sim.factory.cashMinor.toFixed(0)} hint={sim.factory.filterOperating ? "filter running" : "filter off"} />
        <Stat label="Total exposure" value={totalExposure.toFixed(0)} />
        <Stat label="Events" value={String(sim.events.length)} />
      </div>

      <p className="hint">Current pollution reads the grid now. Historical values summarize the retained hourly samples (up to 2,000), not continuous-time averages or all-time peaks. New session saves retain chart samples; legacy saves start a new history at the loaded moment.</p>
      <h2>Charts</h2>
      <select value={v} onChange={(e) => setV(e.target.value as Var)} aria-label="Dashboard chart variable">
        {Object.keys(VAR_LABELS).map((k) => <option key={k} value={k}>{VAR_LABELS[k as Var]}</option>)}
      </select>
      <div style={{ marginTop: 8 }}>
        <LineChart series={seriesFor(sim, history, v)} />
      </div>

      <h2>Compare by character</h2>
      <select value={barVar} onChange={(e) => setBarVar(e.target.value)} aria-label="Bar chart variable">
        {BAR_VARS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
      </select>
      <div style={{ marginTop: 8 }}>
        <BarChart data={barData} />
      </div>

      <h2>Distributions</h2>
      <div className="pie-grid">
        <div>
          <h3>Population by job</h3>
          <PieChart data={jobPie} />
        </div>
        <div>
          <h3>Time allocation</h3>
          <PieChart data={timePie} />
        </div>
      </div>

      <h2>What's driving what</h2>
      <p className="hint">Sample correlations across the current population. Small N — outcomes of the configured model, not real-world causation.</p>
      <table className="compare-table">
        <thead><tr><th>Factor pair</th><th>r</th><th>Direction</th></tr></thead>
        <tbody>
          {correlations.map((c) => (
            <tr key={c.label}>
              <td>{c.label}</td>
              <td>{c.r.toFixed(2)}</td>
              <td>{c.note}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Trends · {VAR_LABELS[v]}</h2>
      <table className="compare-table">
        <thead><tr><th>Character</th><th>Slope</th></tr></thead>
        <tbody>
          {trends.map(({ c, s }) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td className={s > 0.0005 ? "diff-better" : s < -0.0005 ? "diff-worse" : ""}>
                {s > 0.0005 ? "↑" : s < -0.0005 ? "↓" : "→"} {s.toFixed(3)}/min
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Personalities</h2>
      <div className="personality-grid">
        {chars.map((c) => <PersonalityCard key={c.id} c={c} />)}
      </div>
    </div>
  );
}
