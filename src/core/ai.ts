// Optional language-model adapter layer + deterministic scenario builder.
//
// The core simulation NEVER requires an API key and runs fully offline.
// This module defines the seam where an optional server-side language model
// can provide dialogue, scenario interpretation, memory summaries, or
// natural-language scenario building, while always keeping a deterministic
// fallback that works without any network or credentials.
//
// Security boundary: remote models must be called through a server-side
// adapter. No API keys or private conversation history may ever live in the
// client bundle, save files, or logs.

import { hashString } from "./rng";
import type { Character, ModelParams, SimulationConfig } from "./types";

export type AiDialogueRequest = {
  character: Character;
  context?: string;
  maxTokens?: number;
};

export type ScenarioBuildResult = {
  config: SimulationConfig;
  goal: string;
  note: string;
};

export type AiAdapter = {
  name: string;
  /** Whether a real remote model is configured (false for the offline fallback). */
  available: boolean;
  dialogue(req: AiDialogueRequest): Promise<string>;
  scenario(text: string): Promise<ScenarioBuildResult>;
};

/** Deterministic, offline fallback. Produces a plausible line from state only. */
export class TemplateDialogueAdapter implements AiAdapter {
  readonly name = "deterministic-fallback";
  readonly available = false;

  async dialogue(req: AiDialogueRequest): Promise<string> {
    const c = req.character;
    const lines: string[] = [];
    if (c.needs.hunger < 40) lines.push("I could use a proper meal soon.");
    if (c.needs.energy < 35) lines.push("I'm running on fumes today.");
    if (c.needs.stress > 60) lines.push("It's been a heavy week.");
    if (c.beliefs.perceivesBadAir) lines.push("The air near the factory has been thick lately.");
    if (c.attitude.supportEmissionControls > 0.5) lines.push("Honestly, a filter on that smokestack would help us all.");
    if (c.currentAction.type === "work") lines.push("Back to work for now.");
    if (lines.length === 0) lines.push("Just taking it one day at a time.");
    return lines[Math.floor(c.id.length) % lines.length];
  }

  async scenario(text: string): Promise<ScenarioBuildResult> {
    return parseScenarioFromText(text);
  }
}

/**
 * Deterministic keyword-based scenario parser. Works with no model: maps phrases
 * to parameter overrides, population, and a goal. This is also the fallback
 * when a remote adapter fails.
 */
export function parseScenarioFromText(text: string): ScenarioBuildResult {
  const t = text.toLowerCase();
  const overrides: Partial<ModelParams> = {};
  let population: number | undefined;
  let factoryFilter: boolean | undefined;
  let goal = "Respond to the described conditions.";
  const notes: string[] = [];

  if (/\bpollution\b|\bsmog\b|\bsmoke\b|\bemissions?\b/.test(t)) {
    overrides.factoryBaseEmission = 14;
    goal = "Reduce residents' exposure before wellbeing collapses.";
    notes.push("heavy factory pollution");
  }
  if (/\bfilter\b|\bscrubber\b|\bclean air\b/.test(t)) {
    factoryFilter = true;
    notes.push("filter installed");
  }
  if (/\bdrought\b/.test(t)) {
    overrides.wageDaily = Math.round(90 * 0.7);
    overrides.factoryDailyRevenue = Math.round(260 * 0.6);
    notes.push("drought, lower incomes");
  }
  if (/\bausterity\b|\brecession\b|\bdownturn\b|\bpoor\b|\bbroke\b/.test(t)) {
    overrides.wageDaily = 55;
    overrides.rentDaily = 12;
    overrides.dailyEssentialExpense = 12;
    goal = "Keep households solvent as incomes shrink.";
    notes.push("economic downturn");
  }
  if (/\bwealth\b|\brich\b|\bprosper\b|\bboom\b/.test(t)) {
    overrides.wageDaily = 130;
    overrides.factoryDailyRevenue = 400;
    notes.push("prosperity");
  }
  if (/\bunwell\b|\bsick\b|\bdisease\b|\bepidemic\b/.test(t)) {
    goal = "Protect residents' health.";
    notes.push("health crisis");
  }
  if (/\bunemployed\b|\bjobless\b|\bno jobs\b/.test(t)) {
    notes.push("high unemployment (job mix unchanged)");
  }

  const m = t.match(/(\d+)\s*(?:people|persons|residents|population|inhabitants)/);
  if (m) {
    population = Math.max(2, Math.min(2000, parseInt(m[1], 10)));
    notes.push(`${population} people`);
  } else if (/\bcity\b|\bmegacity\b|\bcrowded\b|\bthousands?\b/.test(t)) {
    population = 500;
    notes.push("500 people");
  }

  const config: SimulationConfig = { seed: `nl-${hashString(text)}` };
  if (population !== undefined) config.population = population;
  if (factoryFilter !== undefined) config.factoryFilter = factoryFilter;
  if (Object.keys(overrides).length > 0) config.overrides = overrides;

  return {
    config,
    goal,
    note: notes.length ? notes.join("; ") : "parsed from text (no specific conditions matched)",
  };
}

/** Compact, non-sensitive character summary sent to a remote adapter. */
function characterSummary(c: Character) {
  return {
    id: c.id,
    name: c.name,
    role: c.role,
    education: c.education,
    needs: { ...c.needs },
    cash: c.household.cashMinor,
    attitude: c.attitude.supportEmissionControls,
    action: c.currentAction.type,
    emotion: c.emotion,
    noticesBadAir: c.beliefs.perceivesBadAir,
    recentMemories: c.memories.slice(-3).map((m) => m.text),
  };
}

/**
 * Calls a server-side endpoint (`/api/dialogue` and `/api/scenario`). The
 * server holds any API key; the client only ever sends compact, non-sensitive
 * data. Any error (network, timeout, non-200, bad payload) falls back to the
 * deterministic adapter, so the simulation is never blocked on the network.
 */
export class RemoteLlmAdapter implements AiAdapter {
  readonly name = "remote";
  readonly available = true;
  private cache = new Map<string, Promise<string>>();

  constructor(private baseUrl: string, private timeoutMs = 15000) {}

  private async post(path: string, body: unknown): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.baseUrl.replace(/\/$/, "") + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async dialogue(req: AiDialogueRequest): Promise<string> {
    const c = req.character;
    const summary = characterSummary(c);
    const key = JSON.stringify({ summary, context: req.context ?? "" });
    const cached = this.cache.get(key);
    if (cached) return cached;

    const fallback = new TemplateDialogueAdapter();
    const promise = this.post("/api/dialogue", { character: summary, context: req.context ?? "", maxTokens: req.maxTokens ?? 80 })
      .then((data) => {
        const text = (data as { text?: string }).text;
        if (typeof text !== "string" || text.length === 0) throw new Error("bad payload");
        return text.trim();
      })
      .catch(() => fallback.dialogue(req));
    this.cache.set(key, promise);
    if (this.cache.size > 500) {
      const first = this.cache.keys().next().value;
      if (first) this.cache.delete(first);
    }
    return promise;
  }

  async scenario(text: string): Promise<ScenarioBuildResult> {
    const fallback = parseScenarioFromText(text);
    try {
      const data = (await this.post("/api/scenario", { text })) as {
        config?: SimulationConfig;
        goal?: string;
        note?: string;
      };
      if (data && data.config && typeof data.config.seed === "string") {
        return {
          config: data.config,
          goal: data.goal ?? fallback.goal,
          note: data.note ?? "generated by the model",
        };
      }
      return fallback;
    } catch {
      return fallback;
    }
  }
}

const fallbackAdapter = new TemplateDialogueAdapter();

/** Active adapter. Swap via configureRemoteAdapter() when a server URL is set. */
export let dialogueAdapter: AiAdapter = fallbackAdapter;

/** Point the dialogue adapter at a server-side endpoint, or reset to the offline fallback. */
export function configureRemoteAdapter(baseUrl: string | null): void {
  dialogueAdapter = baseUrl ? new RemoteLlmAdapter(baseUrl) : fallbackAdapter;
}

/** Build a scenario from a natural-language description. */
export function buildScenarioFromText(text: string): Promise<ScenarioBuildResult> {
  return dialogueAdapter.scenario(text);
}
