// Character creation and per-minute need updates.
// Personality, temporary state (needs), beliefs, and attitudes are kept
// distinct. A character's job, education, finances and starting health are
// user-configurable through CharacterSpec.

import type { SeededRng } from "./rng";
import { BOUNDS } from "./constants";
import type {
  ActionType,
  Character,
  CharacterIncome,
  CharacterSpec,
  ModelParams,
  Personality,
  Vec2,
  World,
  WorldObject,
} from "./types";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const JOB_WORK: Record<string, { kind: "workstation" | "food" | "service" | "seat" | null; hours: [number, number] | null }> = {
  "Factory worker": { kind: "workstation", hours: [8, 16] },
  Shopkeeper: { kind: "food", hours: [9, 18] },
  Caregiver: { kind: "service", hours: [10, 16] },
  Student: { kind: "seat", hours: [9, 13] },
  Resident: { kind: null, hours: null },
  Unemployed: { kind: null, hours: null },
};

export function incomeFor(role: string, params: ModelParams): CharacterIncome {
  switch (role) {
    case "Factory worker":
      return { kind: "wage", amountPerDay: params.wageDaily, payer: "factory" };
    case "Caregiver":
      return { kind: "wage", amountPerDay: Math.round(params.wageDaily * 0.78), payer: "external" };
    case "Shopkeeper":
      return { kind: "sales", amountPerDay: 0, payer: "sales" };
    case "Student":
      return { kind: "allowance", amountPerDay: Math.round(params.wageDaily * 0.35), payer: "external" };
    case "Resident":
      return { kind: "allowance", amountPerDay: Math.round(params.wageDaily * 0.5), payer: "external" };
    case "Unemployed":
      return { kind: "allowance", amountPerDay: Math.round(params.wageDaily * 0.15), payer: "external" };
    default:
      return { kind: "none", amountPerDay: 0, payer: "none" };
  }
}

const DEFAULT_SPECS: CharacterSpec[] = [
  {
    id: "mara",
    name: "Mara",
    role: "Factory worker",
    education: "Vocational",
    backstory:
      "Works the assembly line at Harbor Works. She values the steady wage but coughs on windy days when the smokestack turns toward town.",
    color: "#e07a5f",
    accessory: "goggles",
    personality: { sociability: 0.6, curiosity: 0.4, patience: 0.5, confidence: 0.7, cooperation: 0.6, caution: 0.3, emotionalSensitivity: 0.4 },
    cashMinor: 120,
    physicalWellbeing: 88,
    stress: 15,
    attitude: 0.05,
  },
  {
    id: "fern",
    name: "Fern",
    role: "Resident",
    education: "Basic",
    backstory:
      "Lives in the house closest to the factory. She keeps a tidy garden and worries about the grey haze that settles on her windows.",
    color: "#81b29a",
    accessory: "hat",
    personality: { sociability: 0.4, curiosity: 0.6, patience: 0.7, confidence: 0.4, cooperation: 0.7, caution: 0.8, emotionalSensitivity: 0.8 },
    cashMinor: 90,
    physicalWellbeing: 78,
    stress: 28,
    attitude: 0.3,
  },
  {
    id: "tomas",
    name: "Tomas",
    role: "Shopkeeper",
    education: "Basic",
    backstory:
      "Runs the Corner Shop. His income depends on whether neighbors have money to spend, so he watches the whole town's fortunes.",
    color: "#e0b04f",
    accessory: "apron",
    personality: { sociability: 0.8, curiosity: 0.5, patience: 0.6, confidence: 0.6, cooperation: 0.6, caution: 0.4, emotionalSensitivity: 0.5 },
    cashMinor: 150,
    physicalWellbeing: 86,
    stress: 15,
    attitude: 0.15,
  },
  {
    id: "lena",
    name: "Lena",
    role: "Caregiver",
    education: "Higher",
    backstory:
      "Runs the Clover Clinic. She sees the same tired faces return and wishes people could afford care before they feel unwell.",
    color: "#9a8fbf",
    accessory: "scarf",
    personality: { sociability: 0.7, curiosity: 0.5, patience: 0.8, confidence: 0.5, cooperation: 0.9, caution: 0.5, emotionalSensitivity: 0.6 },
    cashMinor: 130,
    physicalWellbeing: 90,
    stress: 12,
    attitude: 0.25,
  },
];

const EXTRA_NAMES = ["Ivo", "Nia", "Omar", "Pia", "Ravi", "Sara", "Theo", "Ula"];
const EXTRA_ROLES = ["Factory worker", "Shopkeeper", "Caregiver", "Student", "Resident", "Unemployed"];
const EDUCATIONS = ["None", "Basic", "Vocational", "Higher"];
const COLORS = ["#e07a5f", "#81b29a", "#e0b04f", "#9a8fbf", "#5f9ea0", "#c0564a", "#6b9b6b", "#d08a9f"];
const ACCESSORIES = ["hat", "goggles", "apron", "scarf", "none", "hat"];

function randomPersonality(rng: SeededRng): Personality {
  return {
    sociability: rng.range(0.2, 0.9),
    curiosity: rng.range(0.2, 0.9),
    patience: rng.range(0.3, 0.9),
    confidence: rng.range(0.3, 0.9),
    cooperation: rng.range(0.3, 0.9),
    caution: rng.range(0.2, 0.9),
    emotionalSensitivity: rng.range(0.2, 0.9),
  };
}

function generateExtraSpec(index: number, rng: SeededRng): CharacterSpec {
  const i = index - DEFAULT_SPECS.length;
  const role = EXTRA_ROLES[i % EXTRA_ROLES.length];
  const baseName = EXTRA_NAMES[i % EXTRA_NAMES.length];
  const name = i < EXTRA_NAMES.length ? baseName : `${baseName} ${i + 1}`;
  return {
    id: `person-${index}`,
    name,
    role,
    education: EDUCATIONS[(i + 1) % EDUCATIONS.length],
    personality: randomPersonality(rng),
    cashMinor: rng.pick([60, 90, 120, 150, 220, 300]),
    physicalWellbeing: rng.pick([70, 80, 88, 95]),
    stress: rng.pick([12, 20, 32, 45]),
    color: COLORS[i % COLORS.length],
    accessory: ACCESSORIES[i % ACCESSORIES.length],
    backstory: `${name} is a ${role.toLowerCase()} in the settlement.`,
    attitude: rng.range(-0.1, 0.35),
  };
}

/** Resolve the character roster from config (explicit specs, else population/default). */
export function resolveSpecs(
  config: { characters?: CharacterSpec[]; population?: number },
  rng: SeededRng,
): CharacterSpec[] {
  if (config.characters && config.characters.length > 0) return config.characters.map((s) => ({ ...s }));
  const count = clamp(config.population ?? 4, 2, 3000);
  const specs = DEFAULT_SPECS.slice(0, count).map((s) => ({ ...s }));
  for (let i = DEFAULT_SPECS.length; i < count; i++) specs.push(generateExtraSpec(i, rng));
  return specs;
}

function homeBeds(world: World): WorldObject[] {
  return world.structures
    .filter((s) => s.kind === "home")
    .map((h) => {
      const ids = new Set(h.cells.map((c) => `${c.x},${c.z}`));
      return world.objects.find((o) => o.kind === "bed" && ids.has(`${o.cell.x},${o.cell.z}`))!;
    });
}

function workObjects(world: World, kind: "workstation" | "food" | "service" | "seat"): WorldObject[] {
  if (kind === "food") return world.objects.filter((o) => o.kind === "food" && o.costPerUse > 0);
  return world.objects.filter((o) => o.kind === kind);
}

export function createCharacters(
  world: World,
  specs: CharacterSpec[],
  rng: SeededRng,
  params: ModelParams,
): Character[] {
  const beds = homeBeds(world);
  const slotCounts: Record<string, number> = { workstation: 0, food: 0, service: 0, seat: 0 };

  const chars: Character[] = specs.map((s, i) => {
    const bed = beds[i % beds.length];
    bed.ownerId = s.id;

    const job = JOB_WORK[s.role] ?? { kind: null, hours: null };
    let workCell: Vec2 | null = null;
    let workHours: [number, number] = [0, 0];
    if (job.kind) {
      const pool = workObjects(world, job.kind);
      const slot = pool[slotCounts[job.kind] ?? 0];
      if (slot) {
        workCell = slot.cell;
        workHours = job.hours ?? [0, 0];
        slotCounts[job.kind] = (slotCounts[job.kind] ?? 0) + 1;
      }
    }

    const c: Character = {
      id: s.id,
      name: s.name,
      role: s.role,
      education: s.education,
      income: incomeFor(s.role, params),
      backstory: s.backstory,
      color: s.color,
      accessory: s.accessory,
      personality: { ...s.personality },
      needs: {
        energy: rng.range(85, 96),
        hunger: rng.range(62, 78),
        mood: rng.range(66, 78),
        stress: clamp(s.stress, 0, 100),
        socialComfort: rng.range(48, 62),
        physicalWellbeing: clamp(s.physicalWellbeing, 0, 100),
      },
      emotion: "calm",
      emotionIntensity: 0.2,
      currentAction: {
        type: "idle",
        targetObjectId: null,
        targetCell: null,
        partnerId: null,
        startedAt: 0,
        progressMinutes: 0,
      },
      currentGoal: "Settle in",
      actionReasons: ["Starting the day."],
      lastDecisionMinute: 0,
      stats: { workMinutes: 0, mealsEaten: 0, careVisits: 0, socialInteractions: 0, minutesByAction: { idle: 0, travel: 0, work: 0, eat: 0, rest: 0, socialize: 0, seek_care: 0, recover: 0 } },
      pos: { x: bed.cell.x, z: bed.cell.z },
      path: [],
      homeCell: bed.cell,
      workCell,
      workHours,
      attitude: { supportEmissionControls: clamp(s.attitude, -1, 1) },
      beliefs: { perceivesBadAir: false, knowsFilterInstalled: false, informedAboutHealth: false },
      household: { cashMinor: Math.max(0, Math.round(s.cashMinor)), ledger: [] },
      relationships: {},
      memories: [
        {
          id: `${s.id}-m0`,
          time: 0,
          kind: "preference",
          importance: 0.3,
          text: `I live at home${workCell ? " and work at my job" : ""} (education: ${s.education.toLowerCase()}).`,
          source: "world",
          participants: [s.id],
        },
      ],
      exposure: { currentConcentration: 0, accumulatedExposure: 0, indoorFactor: 1, exposureHistory: [], noiseLevel: 0 },
      socialCooldowns: {},
      intention: null,
      emotionReason: null,
      emotionExpiresAt: 0,
      socialModel: {},
    };
    return c;
  });

  // Initial directional relationships: a few known pairs + light random seeding.
  const seedRel = (a: string, b: string, fam: number, trust: number) => {
    const ca = chars.find((c) => c.id === a);
    const cb = chars.find((c) => c.id === b);
    if (!ca || !cb) return;
    ca.relationships[b] = { familiarity: fam, trust, recentTension: 0 };
    cb.relationships[a] = { familiarity: fam * 0.95, trust: trust * 0.9, recentTension: 0 };
  };
  seedRel("mara", "tomas", 0.4, 0.4);
  seedRel("fern", "lena", 0.35, 0.45);
  seedRel("fern", "mara", 0.2, 0.25);
  seedRel("fern", "tomas", 0.4, 0.35);
  seedRel("mara", "lena", 0.2, 0.3);
  seedRel("lena", "tomas", 0.25, 0.3);
  for (let i = 0; i < chars.length; i++) {
    for (let j = i + 1; j < chars.length; j++) {
      const a = chars[i];
      const b = chars[j];
      if (a.relationships[b.id] || b.relationships[a.id]) continue;
      if (rng.chance(0.3)) {
        const fam = rng.range(0, 0.3);
        a.relationships[b.id] = { familiarity: fam, trust: rng.range(0.2, 0.5), recentTension: 0 };
        b.relationships[a.id] = { familiarity: fam * 0.9, trust: rng.range(0.2, 0.5), recentTension: 0 };
      }
    }
  }

  // Seed theory-of-mind: initial beliefs about every other character.
  for (const a of chars) {
    for (const b of chars) {
      if (a.id === b.id) continue;
      const trust = a.relationships[b.id]?.trust ?? 0.3;
      a.socialModel[b.id] = {
        supportsControls: clamp(b.attitude.supportEmissionControls + (rng.next() - 0.5) * 0.3, -1, 1),
        trustworthiness: clamp(trust, 0, 1),
        wealth: clamp(b.household.cashMinor / 300, 0, 1),
      };
    }
  }

  return chars;
}

const NEED_RATES: Record<ActionType, { energy: number; socialComfort: number }> = {
  idle: { energy: -0.004, socialComfort: -0.003 },
  travel: { energy: -0.02, socialComfort: -0.002 },
  work: { energy: -0.035, socialComfort: -0.001 },
  eat: { energy: 0.1, socialComfort: 0.0 },
  rest: { energy: 0.5, socialComfort: -0.001 },
  socialize: { energy: -0.008, socialComfort: 1.2 },
  seek_care: { energy: -0.01, socialComfort: 0.1 },
  recover: { energy: 0.3, socialComfort: 0.0 },
};

export function updateNeeds(char: Character, dtMinutes: number): void {
  const rates = NEED_RATES[char.currentAction.type] ?? NEED_RATES.idle;
  const n = char.needs;

  n.energy = clamp(n.energy + rates.energy * dtMinutes, BOUNDS.needs.min, BOUNDS.needs.max);
  n.hunger = clamp(n.hunger - 0.05 * dtMinutes, BOUNDS.needs.min, BOUNDS.needs.max);
  n.socialComfort = clamp(
    n.socialComfort + rates.socialComfort * dtMinutes,
    BOUNDS.needs.min,
    BOUNDS.needs.max,
  );

  let stressDelta = -0.02 * dtMinutes;
  if (char.currentAction.type === "work") stressDelta += 0.05 * dtMinutes;
  if (char.beliefs.perceivesBadAir && char.exposure.currentConcentration > 1.5) {
    stressDelta += 0.03 * dtMinutes;
  }
  n.stress = clamp(n.stress + stressDelta, BOUNDS.needs.min, BOUNDS.needs.max);

  const moodTarget = 72 - 0.28 * n.stress - 0.32 * (100 - n.hunger) - 0.18 * (100 - n.energy);
  n.mood = clamp(n.mood + (moodTarget - n.mood) * 0.01 * dtMinutes, BOUNDS.needs.min, BOUNDS.needs.max);
}

export function emotionFromState(char: Character): { emotion: string; intensity: number } {
  const n = char.needs;
  if (n.physicalWellbeing < 40) return { emotion: "unwell", intensity: clamp((40 - n.physicalWellbeing) / 40, 0, 1) };
  if (n.stress > 65) return { emotion: "stressed", intensity: clamp((n.stress - 65) / 35, 0, 1) };
  if (n.energy < 25) return { emotion: "tired", intensity: clamp((25 - n.energy) / 25, 0, 1) };
  if (n.hunger < 25) return { emotion: "hungry", intensity: clamp((25 - n.hunger) / 25, 0, 1) };
  if (n.mood > 70) return { emotion: "happy", intensity: clamp((n.mood - 70) / 30, 0, 1) };
  if (n.mood < 35) return { emotion: "worried", intensity: clamp((35 - n.mood) / 35, 0, 1) };
  return { emotion: "calm", intensity: 0.15 };
}
