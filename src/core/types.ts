// Shared type definitions for the headless simulation core.
// This module must not import from React, Three.js, or the DOM so the core
// can run in Node for tests and batch runs.

import type { SeededRng } from "./rng";

export type Vec2 = { x: number; z: number };

export type CellKind = "grass" | "path" | "road" | "water";
export type StructureKind = "home" | "factory" | "shop" | "social" | "clinic";

export type WorldCell = {
  kind: CellKind;
  /** Which building occupies this cell, if any. */
  structure: StructureKind | null;
  /** Human-readable label for the structure, e.g. "Fern House". */
  structureLabel: string | null;
  /** True when the cell is inside a building (reduces pollution exposure). */
  indoor: boolean;
  walkable: boolean;
  /** Height in voxel units, used only by the renderer. */
  elevation: number;
};

export type ObjectKind =
  | "bed"
  | "food"
  | "seat"
  | "workstation"
  | "service"
  | "pollution-source"
  | "decor";

export type WorldObject = {
  id: string;
  kind: ObjectKind;
  label: string;
  cell: Vec2;
  /** Owner character id, where ownership is meaningful (e.g. beds, homes). */
  ownerId: string | null;
  capacity: number;
  /** Character ids currently occupying/using this object. */
  occupants: string[];
  /** Abstract remaining amount where relevant (food units). */
  amount: number;
  /** Service cost in integer credits per use (0 when free). */
  costPerUse: number;
  /** Short description of the benefit provided. */
  benefit: string;
  /** Only present for pollution sources. */
  emission?: { perMinute: number; filterInstalled: boolean };
};

export type World = {
  width: number;
  height: number;
  cells: WorldCell[][]; // cells[x][z]
  objects: WorldObject[];
  /** Names of buildings plus their cell footprint, for UI and save/load. */
  structures: { kind: StructureKind; label: string; cells: Vec2[] }[];
};

export type Personality = {
  sociability: number; // 0..1
  curiosity: number; // 0..1
  patience: number; // 0..1
  confidence: number; // 0..1
  cooperation: number; // 0..1
  caution: number; // 0..1
  emotionalSensitivity: number; // 0..1
};

export type Needs = {
  energy: number; // 0..100, 100 = fully rested
  hunger: number; // 0..100, 100 = full, 0 = starving
  mood: number; // 0..100
  stress: number; // 0..100
  socialComfort: number; // 0..100
  physicalWellbeing: number; // 0..100, 100 = well
};

export type ActionType =
  | "idle"
  | "travel"
  | "work"
  | "eat"
  | "rest"
  | "socialize"
  | "seek_care"
  | "recover";

export type Action = {
  type: ActionType;
  /** Object being interacted with, if any. */
  targetObjectId: string | null;
  /** Destination cell for travel. */
  targetCell: Vec2 | null;
  /** Partner character id for social actions. */
  partnerId: string | null;
  startedAt: number; // sim minute
  progressMinutes: number;
};

export type Attitude = {
  /** -1 (opposes) .. +1 (supports) emission controls on the factory. */
  supportEmissionControls: number;
};

export type Beliefs = {
  /** The character has personally experienced bad air. */
  perceivesBadAir: boolean;
  /** The character knows a filter exists/was installed. */
  knowsFilterInstalled: boolean;
  /** The character has been told pollution can affect health. */
  informedAboutHealth: boolean;
};

export type LedgerEntry = {
  time: number; // sim minute
  type:
    | "wage"
    | "expense"
    | "income"
    | "transfer"
    | "intervention_install"
    | "intervention_operating";
  amount: number; // signed integer credits
  balanceAfter: number;
  counterparty: string; // character id or account name
  note: string;
};

export type Household = {
  cashMinor: number; // integer credits
  ledger: LedgerEntry[];
};

export type Relationship = {
  familiarity: number; // 0..1
  trust: number; // 0..1
  recentTension: number; // 0..1
};

export type IncomeKind = "wage" | "allowance" | "sales" | "none";
export type IncomePayer = "factory" | "external" | "sales" | "none";
export type CharacterIncome = {
  kind: IncomeKind;
  amountPerDay: number;
  payer: IncomePayer;
};

/** User-facing configuration for one character (job, education, traits, finances, health). */
export type CharacterSpec = {
  id: string;
  name: string;
  role: string; // job label, e.g. "Factory worker"
  education: string;
  personality: Personality;
  cashMinor: number;
  physicalWellbeing: number; // starting value 0..100
  stress: number; // starting value 0..100
  color: string;
  accessory: string;
  backstory: string;
  attitude: number; // starting support for emission controls, -1..1
};

export type Memory = {
  id: string;
  time: number; // sim minute
  kind: "event" | "observation" | "belief" | "preference";
  importance: number; // 0..1
  text: string;
  source: string | null; // character id or "world"
  participants: string[];
};

export type Character = {
  id: string;
  name: string;
  role: string;
  education: string;
  income: CharacterIncome;
  backstory: string;
  color: string;
  accessory: string;
  personality: Personality;
  needs: Needs;
  emotion: string;
  emotionIntensity: number; // 0..1
  currentAction: Action;
  currentGoal: string;
  actionReasons: string[];
  /** Sim minute when the character last re-planned (for decision cadence). */
  lastDecisionMinute: number;
  /** Accumulated counters for charts and inspection (part of sim state). */
  stats: {
    workMinutes: number;
    mealsEaten: number;
    careVisits: number;
    socialInteractions: number;
    /** Minutes spent in each activity, for time-allocation charts. */
    minutesByAction: Record<ActionType, number>;
  };
  pos: Vec2; // continuous grid coordinates
  path: Vec2[];
  homeCell: Vec2;
  workCell: Vec2 | null;
  /** Work shift in sim hours [start, end); -1 means no work today. */
  workHours: [number, number];
  attitude: Attitude;
  beliefs: Beliefs;
  household: Household;
  relationships: Record<string, Relationship>; // keyed by other character id
  memories: Memory[];
  /** Environmental exposure state. */
  exposure: {
    currentConcentration: number;
    accumulatedExposure: number;
    indoorFactor: number;
    exposureHistory: number[]; // rolling hourly average exposure, newest last
    noiseLevel: number; // current noise concentration, abstract units
  };
  /** BDI intention: the currently committed goal (persists until achieved or blocked). */
  intention: {
    goal: string;
    targetObjectId: string | null;
    partnerId: string | null;
    since: number; // sim minute the intention was formed
  } | null;
  /** Plain-language cause of the current (OCC-appraised) emotion, if any. */
  emotionReason: string | null;
  /** Sim minute when the appraised emotion expires (reverts to the state baseline). */
  emotionExpiresAt: number;
  /** Theory of mind: this character's beliefs about each other character. */
  socialModel: Record<string, { supportsControls: number; trustworthiness: number; wealth: number }>;
  /** Cooldowns for social interactions, keyed by partner id. */
  socialCooldowns: Record<string, number>;
};

export type EventType =
  | "decision"
  | "transaction"
  | "attitude"
  | "exposure"
  | "health"
  | "social"
  | "intervention"
  | "info";

export type SimEvent = {
  id: string;
  time: number; // sim minute
  type: EventType;
  actorId: string | null;
  objectId: string | null;
  text: string;
  data?: Record<string, string | number | boolean>;
};

export type Clock = {
  totalMinutes: number;
  day: number; // 1-based
  hour: number; // 0..23
  minute: number; // 0..59
};

export type FactoryAccount = {
  cashMinor: number;
  ledger: LedgerEntry[];
  /** Emission-control filter state. */
  filterInstalled: boolean;
  filterOperating: boolean;
  /** Baseline emissions per minute before any filter. */
  baseEmissionPerMinute: number;
  /** Emission per minute after any filter is applied. */
  currentEmissionPerMinute: number;
};

export type PollutionState = {
  grid: number[][]; // concentration per cell, >= 0, abstract "AQ units"
  /** Diffusion coefficient per minute step. */
  diffusion: number;
  /** Decay fraction per minute step. */
  decay: number;
  /** Indoor exposure multiplier for cells inside buildings. */
  indoorFactor: number;
};

export type Weather = {
  condition: "clear" | "rain" | "heatwave" | "cold";
  temperature: number; // degrees Celsius (illustrative)
};

export type SimulationConfig = {
  seed: string;
  /** Width/height of the settlement grid. */
  size?: number;
  /** Whether the factory pollution filter is installed at start (intervention branch). */
  factoryFilter?: boolean;
  /** Initial on/off state when a filter is already installed. Defaults to on. */
  filterOperating?: boolean;
  /** Explicit character roster; overrides `population`. */
  characters?: CharacterSpec[];
  /** How many characters to generate (2–8) when `characters` is not given. */
  population?: number;
  /** Optional parameter overrides for scenario experiments. */
  overrides?: Partial<ModelParams>;
};

/** Read/write state the decision, economy, wellbeing and attitude modules act on. */
export type SimContext = {
  world: World;
  characters: Character[];
  clock: Clock;
  factory: FactoryAccount;
  pollution: PollutionState;
  noise: PollutionState;
  weather: Weather;
  events: SimEvent[];
  params: ModelParams;
  rng: SeededRng;
};

export type ModelParams = {
  tickMinutes: number;
  moveSpeed: number; // cells per minute
  decisionIntervalMinutes: number;
  factoryBaseEmission: number; // per minute
  filterEmissionFactor: number; // 0..1 fraction remaining after filter
  filterInstallCost: number; // integer credits
  filterOperatingCost: number; // integer credits per day
  pollutionDiffusion: number;
  pollutionDecay: number;
  indoorExposureFactor: number;
  noiseDiffusion: number;
  noiseDecay: number;
  noiseIndoorFactor: number;
  factoryNoise: number; // abstract noise units emitted per minute at the factory
  wageDaily: number; // credits per workday
  foodCost: number; // credits per meal
  careCost: number; // credits per care visit
  dailyEssentialExpense: number; // credits per day baseline
  rentDaily: number; // credits per day household housing cost
  shopIncomePerCustomer: number; // credits the shop earns per customer purchase
  factoryDailyRevenue: number; // credits factory earns from external sales
  hoursPerDay: number;
};
