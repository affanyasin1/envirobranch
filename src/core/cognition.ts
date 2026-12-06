// Cognitive layer: OCC emotion appraisal, BDI intentions, theory of mind, and
// two cognitive biases (loss aversion and availability).
//
// Everything here is an illustrative, configurable assumption — not a claim
// about real human cognition. It is deterministic and runs fully offline.

import { pushEvent } from "./events";
import type { Character, SimContext } from "./types";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clamp11 = (v: number) => Math.min(1, Math.max(-1, v));

export type AppraisalKind =
  | "goal_achieved"
  | "goal_blocked"
  | "praiseworthy"
  | "blameworthy"
  | "object_liked"
  | "object_disliked";

export type Appraisal = {
  kind: AppraisalKind;
  /** Short label of the goal / agent / object the appraisal is about. */
  target?: string;
  /** Why the appraisal happened (recorded verbatim as the emotion reason). */
  cause?: string;
};

const APPRAISAL_EMOTION: Record<AppraisalKind, { emotion: string; base: number }> = {
  goal_achieved: { emotion: "joy", base: 0.7 },
  goal_blocked: { emotion: "distress", base: 0.7 },
  praiseworthy: { emotion: "admiration", base: 0.6 },
  blameworthy: { emotion: "anger", base: 0.6 },
  object_liked: { emotion: "contentment", base: 0.5 },
  object_disliked: { emotion: "disgust", base: 0.5 },
};

/**
 * OCC-style appraisal: an event appraised against goals / standards / liking
 * sets the emotion, intensity, an inspectable reason, and an expiry window.
 */
export function appraiseEmotion(
  sim: SimContext,
  char: Character,
  appraisal: Appraisal,
  durationMinutes = 90,
): void {
  const m = APPRAISAL_EMOTION[appraisal.kind];
  char.emotion = m.emotion;
  char.emotionIntensity = Math.min(1, m.base * (0.5 + char.personality.emotionalSensitivity));
  char.emotionExpiresAt = sim.clock.totalMinutes + durationMinutes;
  char.emotionReason = appraisal.cause ?? (appraisal.target ? `because of ${appraisal.target}` : "");

  pushEvent(sim, "decision", `${char.name} feels ${char.emotion}${char.emotionReason ? " — " + char.emotionReason : ""}`, {
    actorId: char.id,
  });
}

/** Prospect-theory-style loss aversion: losses weigh ~1.8x equivalent gains. */
export function lossAverse(x: number): number {
  return x >= 0 ? x : x * 1.8;
}

/**
 * Availability heuristic: recent memories weigh more (exponential decay with
 * a half-life, in simulated minutes). `partnerId` filters to memories that
 * involve that partner.
 */
export function availabilityWeight(
  memories: { time: number; participants: string[] }[],
  partnerId: string | null,
  now: number,
  halfLifeMinutes = 360,
): number {
  let total = 0;
  for (const m of memories) {
    if (partnerId && !m.participants.includes(partnerId)) continue;
    const age = Math.max(0, now - m.time);
    total += Math.pow(0.5, age / halfLifeMinutes);
  }
  return Math.min(1, total);
}

/** Move a belief toward a new observation by a bounded weight. */
export function updateSocialModel(
  observer: Character,
  otherId: string,
  field: "supportsControls" | "trustworthiness" | "wealth",
  value: number,
  weight: number,
): void {
  const model = observer.socialModel[otherId] ?? { supportsControls: 0, trustworthiness: 0.3, wealth: 0.5 };
  const clampFn = field === "supportsControls" ? clamp11 : clamp01;
  model[field] = clampFn(model[field] + (value - model[field]) * weight);
  observer.socialModel[otherId] = model;
}

/** When two characters socialize, they reveal noisy versions of their stances. */
export function shareAttitudes(sim: SimContext, a: Character, b: Character): void {
  const reveal = (speaker: Character) =>
    clamp11(speaker.attitude.supportEmissionControls + (sim.rng.next() - 0.5) * 0.3);
  updateSocialModel(b, a.id, "supportsControls", reveal(a), 0.3);
  updateSocialModel(a, b.id, "supportsControls", reveal(b), 0.3);
}
