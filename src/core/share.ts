// Shareable scenario links: encode a SimulationConfig (plus an optional goal)
// into a URL fragment, and decode it back. This is what powers "copy a link
// someone else can open and replay" without any backend.

import type { CharacterSpec, ModelParams, SimulationConfig } from "./types";

export type SharePayload = {
  seed: string;
  population?: number;
  characters?: CharacterSpec[];
  factoryFilter?: boolean;
  overrides?: Partial<ModelParams>;
  scenario?: string;
  goal?: string;
};

/** Encode a payload into a hash fragment body (without the leading '#'). */
export function encodeShare(payload: SharePayload): string {
  return "scenario=" + encodeURIComponent(JSON.stringify(payload));
}

/** Parse a full location hash (e.g. "#scenario=...") back into a payload. */
export function decodeShare(hash: string): SharePayload | null {
  if (!hash || !hash.startsWith("#")) return null;
  const body = hash.slice(1);
  if (!body.startsWith("scenario=")) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(body.slice("scenario=".length)));
    if (!parsed || typeof parsed !== "object" || typeof parsed.seed !== "string") return null;
    return parsed as SharePayload;
  } catch {
    return null;
  }
}

/** Convert a decoded payload into a SimulationConfig (ignoring UI-only fields). */
export function payloadToConfig(p: SharePayload): SimulationConfig {
  const config: SimulationConfig = { seed: p.seed };
  if (p.population !== undefined) config.population = p.population;
  if (p.characters && p.characters.length > 0) config.characters = p.characters;
  if (p.factoryFilter !== undefined) config.factoryFilter = p.factoryFilter;
  if (p.overrides !== undefined) config.overrides = p.overrides;
  return config;
}
