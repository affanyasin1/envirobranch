// Multi-agent coordination: collective decision-making, task allocation via a
// simple auction, and emergent social norms (conformity + sanctioning).
//
// Everything is deterministic and illustrative — not a claim about real
// collective decision-making.

import { pushEvent } from "./events";
import type { Character, SimContext, WorldObject } from "./types";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clamp11 = (v: number) => Math.min(1, Math.max(-1, v));

export type Vote = {
  id: string;
  name: string;
  support: boolean;
  score: number;
  reason: string;
};

/**
 * Score one character's vote on the pollution filter: private interest
 * (attitude + personal exposure) plus social influence (perceived majority
 * support) plus conformity (cooperation).
 */
export function scoreFilterVote(sim: SimContext, char: Character): Omit<Vote, "id" | "name"> {
  const attitude = char.attitude.supportEmissionControls; // -1..1
  const exposurePressure = Math.min(1, char.exposure.accumulatedExposure / 60);
  const others = Object.values(char.socialModel);
  const perceived = others.length
    ? others.reduce((a, m) => a + m.supportsControls, 0) / others.length
    : 0;
  const conformity = char.personality.cooperation * perceived;
  const score = 0.5 * attitude + 0.25 * exposurePressure + 0.15 * perceived + 0.1 * conformity;
  return {
    support: score > 0,
    score,
    reason: `attitude ${attitude.toFixed(2)}, exposure ${exposurePressure.toFixed(2)}, perceived support ${perceived.toFixed(2)}`,
  };
}

/**
 * Emergent social norms after a vote: attitudes drift toward the majority
 * (conformity), and strongly cooperative characters feel tension toward
 * deviants (sanctioning).
 */
export function applyVoteNorms(sim: SimContext, votes: Vote[], passed: boolean): void {
  const norm = passed ? 1 : -1;
  for (const c of sim.characters) {
    const strength = 0.12 * (0.5 + c.personality.cooperation);
    const a = c.attitude.supportEmissionControls;
    c.attitude.supportEmissionControls = clamp11(a + (norm - a) * strength);
  }

  const deviants = votes.filter((v) => (passed ? !v.support : v.support)).map((v) => v.id);
  for (const c of sim.characters) {
    if (c.personality.cooperation <= 0.5) continue;
    for (const dId of deviants) {
      if (dId === c.id) continue;
      const rel = c.relationships[dId] ?? { familiarity: 0, trust: 0.3, recentTension: 0 };
      rel.recentTension = clamp01(rel.recentTension + 0.1);
      rel.trust = clamp01(rel.trust - 0.03);
      c.relationships[dId] = rel;
    }
  }
}

/** FIFO clinic turn: the first `deskCount` queued ids are served. */
export function clinicTurn(queue: string[], id: string, deskCount: number): "served" | "waiting" {
  const idx = queue.indexOf(id);
  if (idx < 0) return "waiting";
  return idx < deskCount ? "served" : "waiting";
}

const WORK_KIND_BY_ROLE: Record<string, "workstation" | "food" | "service" | "seat" | null> = {
  "Factory worker": "workstation",
  Shopkeeper: "food",
  Caregiver: "service",
  Student: "seat",
  Resident: null,
  Unemployed: null,
};

function workObjectsOfKind(
  sim: SimContext,
  kind: "workstation" | "food" | "service" | "seat",
): WorldObject[] {
  if (kind === "food") return sim.world.objects.filter((o) => o.kind === "food" && o.costPerUse > 0);
  return sim.world.objects.filter((o) => o.kind === kind);
}

/**
 * Daily shift auction: when there are more people of a job than work slots,
 * the highest bids (energy + financial need + confidence) win the slot and the
 * rest are left without work that day. No contention = stable assignment.
 */
export function runShiftAuction(sim: SimContext): { assigned: string[]; unassigned: string[] } {
  const assigned: string[] = [];
  const unassigned: string[] = [];
  const kinds: ("workstation" | "food" | "service" | "seat")[] = ["workstation", "food", "service", "seat"];

  for (const kind of kinds) {
    const workers = sim.characters.filter((c) => WORK_KIND_BY_ROLE[c.role] === kind);
    if (workers.length === 0) continue;
    const slots = workObjectsOfKind(sim, kind);

    if (workers.length <= slots.length) {
      workers.forEach((w, i) => {
        w.workCell = slots[i].cell;
        assigned.push(w.id);
      });
    } else {
      const bids = workers.map((w) => {
        const financialNeed = w.household.cashMinor < sim.params.dailyEssentialExpense * 2 ? 20 : 0;
        return { w, bid: w.needs.energy + financialNeed + w.personality.confidence * 5 };
      });
      bids.sort((a, b) => b.bid - a.bid);
      bids.forEach((b, i) => {
        if (i < slots.length) {
          b.w.workCell = slots[i].cell;
          assigned.push(b.w.id);
        } else {
          b.w.workCell = null;
          unassigned.push(b.w.id);
          pushEvent(sim, "info", `${b.w.name} lost the shift auction (no free ${kind} slot).`, {
            actorId: b.w.id,
          });
        }
      });
    }
  }
  return { assigned, unassigned };
}
