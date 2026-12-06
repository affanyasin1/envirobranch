// Deterministic utility-based decision system.
//
// Decision loop (per the model): perceive -> update needs/beliefs -> retrieve
// memories -> enumerate valid actions -> score -> select -> execute -> record.
// Scoring is a small, explicit utility function (not a neural model) whose
// contributing reasons are recorded so the UI can explain every choice.

import { BOUNDS } from "./constants";
import { availabilityWeight, lossAverse } from "./cognition";
import { concentrationAt } from "./pollution";
import { cellOf, isWalkable } from "./world";
import type { Action, ActionType, Character, SimContext, Vec2, WorldObject } from "./types";

export type Candidate = {
  action: Action;
  utility: number;
  reasons: string[];
};

const HYSTERESIS_BONUS = 2;
const INTENTION_BONUS = 4;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Loss aversion: a need shortfall below a threshold weighs ~1.8x. */
function deficitUrgency(value: number, threshold: number): number {
  const shortfall = Math.max(0, (threshold - value) / threshold);
  return lossAverse(-shortfall) * -1;
}

function atCell(char: Character, cell: Vec2): boolean {
  const c = cellOf(char.pos);
  return c.x === cell.x && c.z === cell.z;
}

function distCells(a: Vec2, b: Vec2): number {
  return Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
}

function structureCells(sim: SimContext, cell: Vec2): Vec2[] {
  const s = sim.world.cells[cell.x]?.[cell.z]?.structure;
  if (!s) return [];
  return sim.world.structures.find((st) => st.kind === s && st.cells.some((c) => c.x === cell.x && c.z === cell.z))?.cells ?? [];
}

function homeStructureCells(sim: SimContext, char: Character): Vec2[] {
  return structureCells(sim, char.homeCell);
}

function findInHome(sim: SimContext, char: Character, kind: WorldObject["kind"]): WorldObject | null {
  const cells = homeStructureCells(sim, char);
  const ids = new Set(cells.map((c) => `${c.x},${c.z}`));
  return sim.world.objects.find((o) => o.kind === kind && ids.has(`${o.cell.x},${o.cell.z}`)) ?? null;
}

function findShopFood(sim: SimContext): WorldObject | null {
  return sim.world.objects.find((o) => o.kind === "food" && o.costPerUse > 0 && o.amount > 0) ?? null;
}

function findClinicService(sim: SimContext): WorldObject | null {
  return sim.world.objects.find((o) => o.kind === "service") ?? null;
}

function findWorkObject(sim: SimContext, char: Character): WorldObject | null {
  if (!char.workCell) return null;
  return (
    sim.world.objects.find(
      (o) =>
        (o.kind === "workstation" || o.kind === "service" || o.kind === "food" || o.kind === "seat") &&
        o.cell.x === char.workCell!.x &&
        o.cell.z === char.workCell!.z,
    ) ?? null
  );
}

function findFreeSeat(sim: SimContext, char: Character): WorldObject | null {
  return sim.world.objects.find(
    (o) => o.kind === "seat" && o.occupants.length < o.capacity && !o.occupants.includes(char.id),
  ) ?? null;
}

function findSocialPartner(sim: SimContext, char: Character): Character | null {
  // Prefer someone currently co-located, then someone familiar.
  const others = sim.characters.filter((c) => c.id !== char.id);
  const here = others.find((c) => atCell(c, cellOf(char.pos)));
  if (here) return here;
  const byFamiliarity = [...others].sort((a, b) => {
    const fa = char.relationships[a.id]?.familiarity ?? 0;
    const fb = char.relationships[b.id]?.familiarity ?? 0;
    return fb - fa;
  });
  return byFamiliarity[0] ?? null;
}

function minutesUntilShift(char: Character, hour: number): number {
  const [start] = char.workHours;
  if (start < 0 || hour > start) return Infinity;
  return start * 60 - hour * 60; // coarse: uses current hour, minute ignored
}

/** Build a candidate: the goal action if already there, else travel toward it. */
function buildCandidate(
  sim: SimContext,
  char: Character,
  doType: ActionType,
  targetCell: Vec2,
  targetObjectId: string | null,
  partnerId: string | null,
  utility: number,
  reasons: string[],
): Candidate | null {
  const start = cellOf(char.pos);
  if (start.x === targetCell.x && start.z === targetCell.z) {
    return {
      action: {
        type: doType,
        targetObjectId,
        targetCell,
        partnerId,
        startedAt: sim.clock.totalMinutes,
        progressMinutes: 0,
      },
      utility,
      reasons,
    };
  }
  // Cheap reachability estimate: score by Manhattan distance and only require
  // the target cell to be walkable. Real pathfinding happens once on travel
  // start, so the decision loop stays O(agents * candidates) without A*.
  if (!isWalkable(sim.world, targetCell.x, targetCell.z)) {
    return null;
  }
  const dist = Math.abs(start.x - targetCell.x) + Math.abs(start.z - targetCell.z);
  return {
    action: {
      type: "travel",
      targetObjectId,
      targetCell,
      partnerId,
      startedAt: sim.clock.totalMinutes,
      progressMinutes: 0,
    },
    utility: utility - dist * 0.02,
    reasons: [...reasons, `Travel ~${dist} cells to reach it.`],
  };
}

export function decideAction(sim: SimContext, char: Character): Candidate {
  const n = char.needs;
  const hour = sim.clock.hour;
  const clock = sim.clock;
  const candidates: Candidate[] = [];
  const unreachable: string[] = [];

  // --- Idle (always available fallback) -------------------------------
  candidates.push({
    action: {
      type: "idle",
      targetObjectId: null,
      targetCell: null,
      partnerId: null,
      startedAt: clock.totalMinutes,
      progressMinutes: 0,
    },
    utility: 2,
    reasons: ["Nothing urgent to do."],
  });

  // --- Work ------------------------------------------------------------
  if (char.workCell && char.workHours[0] >= 0) {
    const [start, end] = char.workHours;
    const inShift = hour >= start && hour < end;
    const upcoming = hour < start && minutesUntilShift(char, hour) <= 60;
    const workstation = findWorkObject(sim, char);
    const occupied = workstation
      ? !(workstation.occupants.includes(char.id) || workstation.occupants.length < workstation.capacity)
      : false;
    if ((inShift || upcoming) && workstation && !occupied) {
      let util = 0;
      const reasons: string[] = [];
      if (inShift) {
        util += 7;
        reasons.push(`It is ${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")} — during the ${start}:00–${end}:00 shift.`);
      } else {
        util += 5;
        reasons.push(`The ${start}:00 shift starts soon.`);
      }
      // Financial pressure raises the value of earning.
      if (char.household.cashMinor < sim.params.dailyEssentialExpense * 3) {
        util += 2;
        reasons.push("Money is tight, so wages matter more.");
      }
      if (n.energy < 20) {
        util -= 3;
        reasons.push("Too tired to work well.");
      }
      const c = buildCandidate(sim, char, "work", char.workCell, workstation.id, null, util, reasons);
      if (c) candidates.push(c);
      else unreachable.push("work");
    }
  }

  // --- Eat -------------------------------------------------------------
  const homeFood = findInHome(sim, char, "food");
  const shopFood = findShopFood(sim);
  if (n.hunger < 45) {
    const hungerUrgency = deficitUrgency(n.hunger, 45);
    if ((!homeFood || homeFood.amount <= 0) && !shopFood) unreachable.push("no food in household storage or stocked shops");
    if (homeFood && homeFood.amount > 0) {
      const util = 4 + hungerUrgency * 6;
      const reasons = [
        `Satiety is low (${Math.round(n.hunger)}).`,
        `There is food at home (${homeFood.label}).`,
      ];
      const c = buildCandidate(sim, char, "eat", homeFood.cell, homeFood.id, null, util, reasons);
      if (c) candidates.push(c);
      else unreachable.push("home food");
    } else if (shopFood) {
      const affordable = char.household.cashMinor >= sim.params.foodCost;
      if (affordable) {
        const util = 3.5 + hungerUrgency * 6;
        const reasons = [
          `Satiety is low (${Math.round(n.hunger)}) and no food at home.`,
          `The shop has meals for ${sim.params.foodCost} credits.`,
        ];
        const c = buildCandidate(sim, char, "eat", shopFood.cell, shopFood.id, null, util, reasons);
        if (c) candidates.push(c);
        else unreachable.push("shop");
      } else {
        unreachable.push(`too poor to buy food (has ${char.household.cashMinor}, needs ${sim.params.foodCost})`);
      }
    }
  }

  // --- Rest ------------------------------------------------------------
  const homeBed = findInHome(sim, char, "bed");
  const seat = findFreeSeat(sim, char);
  if (n.energy < 40) {
    const restUrgency = deficitUrgency(n.energy, 40);
    if (homeBed && (homeBed.occupants.includes(char.id) || homeBed.occupants.length < homeBed.capacity)) {
      const util = 4.5 + restUrgency * 6;
      const reasons = [`Energy is low (${Math.round(n.energy)}).`, "My own bed is available."];
      const c = buildCandidate(sim, char, "rest", homeBed.cell, homeBed.id, null, util, reasons);
      if (c) candidates.push(c);
      else unreachable.push("bed");
    } else if (seat) {
      const util = 3 + restUrgency * 5;
      const reasons = [`Energy is low (${Math.round(n.energy)}).`, "A seat is free to rest on."];
      const c = buildCandidate(sim, char, "rest", seat.cell, seat.id, null, util, reasons);
      if (c) candidates.push(c);
      else unreachable.push("seat");
    }
  }

  // --- Socialize --------------------------------------------------------
  if (n.socialComfort < 45) {
    const socialUrgency = deficitUrgency(n.socialComfort, 45);
    const partner = findSocialPartner(sim, char);
    const cooldownUntil = char.socialCooldowns[partner?.id ?? ""] ?? -Infinity;
    if (partner && clock.totalMinutes >= cooldownUntil) {
      const familiar = char.relationships[partner.id]?.familiarity ?? 0;
      const sociability = char.personality.sociability;
      // Availability heuristic: recent memories with this partner weigh more.
      const recency = availabilityWeight(char.memories, partner.id, clock.totalMinutes);
      const util = (2 + socialUrgency * 5) * (0.5 + sociability) + familiar * 2 + recency * 1.5;
      const reasons = [
        `Social comfort is low (${Math.round(n.socialComfort)}).`,
        `${partner.name} is around${familiar > 0.3 ? " and familiar" : ""}.`,
      ];
      const targetCell = cellOf(partner.pos);
      const c = buildCandidate(sim, char, "socialize", targetCell, null, partner.id, util, reasons);
      if (c) candidates.push(c);
      else unreachable.push("socialize");
    }
  }

  // --- Seek care --------------------------------------------------------
  const clinic = findClinicService(sim);
  if (clinic) {
    const unwell = n.physicalWellbeing < 50;
    const highStress = n.stress > 60;
    if (unwell || highStress) {
      const affordable = char.household.cashMinor >= sim.params.careCost;
      const caution = char.personality.caution;
      const careUrgency = Math.max(
        unwell ? deficitUrgency(n.physicalWellbeing, 50) : 0,
        highStress ? (n.stress - 60) / 40 : 0,
      );
      if (affordable) {
        const util = (2 + careUrgency * 6) * (0.5 + caution);
        const reasons: string[] = [];
        if (unwell) reasons.push(`Physical wellbeing is low (${Math.round(n.physicalWellbeing)}).`);
        if (highStress) reasons.push(`Stress is high (${Math.round(n.stress)}).`);
        reasons.push(`The clinic costs ${sim.params.careCost} credits and I can afford it.`);
        const c = buildCandidate(sim, char, "seek_care", clinic.cell, clinic.id, null, util, reasons);
        if (c) candidates.push(c);
        else unreachable.push("clinic");
      } else {
        unreachable.push(`cannot afford care (has ${char.household.cashMinor}, needs ${sim.params.careCost})`);
      }
    }
  }

  // --- Recover (rest-based, when unwell but cannot/needn't pay) --------
  if (n.physicalWellbeing < 40 && (clinic === null || char.household.cashMinor < sim.params.careCost)) {
    if (homeBed && (homeBed.occupants.includes(char.id) || homeBed.occupants.length < homeBed.capacity)) {
      const util = 3.5 + ((40 - n.physicalWellbeing) / 40) * 4;
      const reasons = [
        `Physical wellbeing is low (${Math.round(n.physicalWellbeing)}) and care is not an option.`,
        "Recovering at home.",
      ];
      const c = buildCandidate(sim, char, "recover", homeBed.cell, homeBed.id, null, util, reasons);
      if (c) candidates.push(c);
      else unreachable.push("recover");
    }
  }

  // --- Choose the best candidate ----------------------------------------
  let best = candidates[0];
  for (const c of candidates) {
    // Hysteresis: staying on the current plan is cheaper than switching.
    // Idle is a fallback, not a plan, so it never gets this stickiness.
    let util = c.utility;
    if (
      c.action.type !== "idle" &&
      char.currentAction.type === c.action.type &&
      (char.currentAction.targetCell === c.action.targetCell ||
        (char.currentAction.targetCell && c.action.targetCell &&
          char.currentAction.targetCell.x === c.action.targetCell.x &&
          char.currentAction.targetCell.z === c.action.targetCell.z)) &&
      char.currentAction.partnerId === c.action.partnerId
    ) {
      util += HYSTERESIS_BONUS;
    }
    // BDI: an active intention is a strong, named commitment — the character
    // keeps pursuing that goal until it is achieved or blocked.
    if (char.intention && char.intention.targetObjectId && c.action.targetObjectId === char.intention.targetObjectId) {
      util += INTENTION_BONUS;
    }
    if (util > best.utility + HYSTERESIS_BONUS * 0.1) {
      best = { ...c, utility: util };
    }
  }

  if (unreachable.length > 0 && best.action.type === "idle") {
    best.reasons = ["No feasible action is currently available.", `Alternatives unavailable: ${unreachable.join(", ")}.`];
  }

  // Fresh concentration informs whether they notice bad air (perception).
  const conc = concentrationAt(sim, char.pos.x, char.pos.z);
  if (conc > 1.5) {
    best.reasons.push(`The air here is visibly hazy (${conc.toFixed(1)} AQ).`);
  }

  return best;
}

export function actionLabel(char: Character): string {
  const a = char.currentAction;
  switch (a.type) {
    case "work":
      return "Working";
    case "eat":
      return "Eating";
    case "rest":
      return "Resting";
    case "travel":
      return "Traveling";
    case "socialize":
      return "Socializing";
    case "seek_care":
      return "Seeking care";
    case "recover":
      return "Recovering";
    default:
      return "Idle";
  }
}
