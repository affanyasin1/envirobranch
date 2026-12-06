// The Simulation class: a fixed-step, deterministic orchestrator that owns
// world, characters, pollution, economy, relationships, events and the clock.
// It is fully headless — no rendering or DOM — so it can run in tests, batch
// runs, and the browser alike.

import { BOUNDS, DAY, DEFAULT_PARAMS, HOUR } from "./constants";
import { createCharacters, emotionFromState, resolveSpecs, updateNeeds } from "./characters";
import { decideAction } from "./decisions";
import { credit, debit, initFactoryAccount, shopSale } from "./economy";
import { pushEvent } from "./events";
import { concentrationAt, initNoise, initPollution, noiseAt, stepNoise, stepPollution } from "./pollution";
import { appraiseEmotion, shareAttitudes, updateSocialModel } from "./cognition";
import { applyVoteNorms, clinicTurn, runShiftAuction, scoreFilterVote } from "./coordination";
import { SeededRng, hashString } from "./rng";
import { recordFilterInstalled, recordFirstBadAir, stepAttitude } from "./attitudes";
import { stepWellbeing } from "./wellbeing";
import {
  buildSettlementWorld,
  buildLargeWorld,
  cellOf,
  findObject,
  findPath,
  inBounds,
  isWalkable,
  objectAt,
} from "./world";
import type {
  Character,
  Clock,
  FactoryAccount,
  ModelParams,
  ObjectKind,
  PollutionState,
  SimContext,
  SimEvent,
  SimulationConfig,
  Vec2,
  Weather,
  World,
  WorldObject,
} from "./types";

function weatherFor(seed: string, day: number): Weather {
  const h = hashString(`${seed}:weather:${day}`);
  const conditions: Weather["condition"][] = ["clear", "clear", "clear", "rain", "heatwave", "cold"];
  const condition = conditions[h % conditions.length];
  let temperature = 20;
  if (condition === "heatwave") temperature = 33 + (h % 6);
  else if (condition === "cold") temperature = 1 + (h % 7);
  else if (condition === "rain") temperature = 15 + (h % 7);
  else temperature = 19 + (h % 9);
  return { condition, temperature };
}

type PlainSim = ReturnType<Simulation["toPlain"]>;

export class Simulation implements SimContext {
  readonly seed: string;
  readonly initialConfig: SimulationConfig;
  readonly params: ModelParams;
  readonly world: World;
  readonly characters: Character[];
  readonly clock: Clock;
  readonly factory: FactoryAccount;
  readonly pollution: PollutionState;
  readonly noise: PollutionState;
  weather: Weather;
  readonly events: SimEvent[];
  /** FIFO queue of character ids waiting for clinic care. */
  clinicQueue: string[];
  readonly rng: SeededRng;

  private lastHour: number;
  private readonly order: string[];

  constructor(config: SimulationConfig) {
    this.seed = config.seed;
    this.initialConfig = JSON.parse(JSON.stringify(config));
    this.params = { ...DEFAULT_PARAMS, ...(config.overrides ?? {}) };
    this.rng = new SeededRng(hashString(config.seed));

    const specs = resolveSpecs(config, this.rng);
    const large = specs.length > 8;
    const size = large
      ? specs.length > 2000 ? 128 : specs.length > 500 ? 96 : 64
      : (config.size ?? 20);
    this.world = large
      ? buildLargeWorld(this.rng, size, specs.length)
      : buildSettlementWorld(this.rng, size, specs.length);
    this.characters = createCharacters(this.world, specs, this.rng, this.params);
    // Start the demo at 08:00 on day 1 so characters head into their shifts.
    this.clock = { totalMinutes: 8 * 60, day: 1, hour: 8, minute: 0 };
    this.factory = initFactoryAccount(this, config.factoryFilter ?? false);
    if (this.factory.filterInstalled && config.filterOperating === false) {
      this.factory.filterOperating = false;
      this.factory.currentEmissionPerMinute = this.params.factoryBaseEmission;
    }
    this.syncFactorySource();
    this.pollution = initPollution(this);
    this.noise = initNoise(this);
    this.weather = weatherFor(this.seed, this.clock.day);
    this.events = [];
    this.clinicQueue = [];
    this.lastHour = 8;
    this.order = [...this.characters].map((c) => c.id).sort();

    // Make the very first plan so characters start with a goal.
    for (const id of this.order) {
      const c = this.byId(id)!;
      this.replan(c, true);
    }
  }

  // --- Lookup helpers ----------------------------------------------------
  byId(id: string): Character | null {
    return this.characters.find((c) => c.id === id) ?? null;
  }

  private ordered(): Character[] {
    return this.order.map((id) => this.byId(id)!).filter(Boolean);
  }

  get factorySource(): WorldObject | null {
    return this.world.objects.find((o) => o.kind === "pollution-source") ?? null;
  }

  /** Keep the smokestack's emission in sync with the factory account's filter. */
  private syncFactorySource(): void {
    const src = this.factorySource;
    if (src?.emission) {
      src.emission.perMinute = this.factory.currentEmissionPerMinute;
      src.emission.filterInstalled = this.factory.filterInstalled;
    }
  }

  // --- Clock -------------------------------------------------------------
  private advanceClock(): void {
    this.clock.totalMinutes++;
    const t = this.clock.totalMinutes;
    this.clock.day = Math.floor(t / DAY) + 1;
    this.clock.hour = Math.floor((t % DAY) / HOUR);
    this.clock.minute = t % HOUR;
  }

  // --- One simulated minute ---------------------------------------------
  step(): void {
    this.advanceClock();

    // Environment first so exposure reflects this minute's concentrations.
    stepPollution(this, 1);
    stepNoise(this, 1);

    for (const id of this.order) {
      const char = this.byId(id)!;
      this.stepCharacter(char);
    }

    this.runHourlyHooks();
  }

  advance(minutes: number): void {
    for (let i = 0; i < minutes; i++) this.step();
  }

  private stepCharacter(char: Character): void {
    // 1. Perception + exposure.
    const cell = cellOf(char.pos);
    const indoor = inBounds(this.world, cell.x, cell.z) && this.world.cells[cell.x][cell.z].indoor;
    char.exposure.indoorFactor = indoor ? this.params.indoorExposureFactor : 1;
    char.exposure.currentConcentration = concentrationAt(this, char.pos.x, char.pos.z);
    char.exposure.accumulatedExposure +=
      char.exposure.currentConcentration * char.exposure.indoorFactor;
    char.exposure.noiseLevel = noiseAt(this, char.pos.x, char.pos.z) * (indoor ? this.params.noiseIndoorFactor : 1);

    if (char.exposure.currentConcentration > 1.5 && recordFirstBadAir(this, char)) {
      pushEvent(this, "attitude", `${char.name} notices the air is hazy and worries.`, {
        actorId: char.id,
        data: { concentration: char.exposure.currentConcentration },
      });
      appraiseEmotion(this, char, { kind: "object_disliked", cause: "the air here is hazy" });
    }

    // 2. Needs.
    updateNeeds(char, 1);

    // Noise exposure adds a small, single, documented stress pathway.
    if (char.exposure.noiseLevel > 2) {
      char.needs.stress = Math.min(100, char.needs.stress + 0.02);
    }

    // 3. Move along the current path.
    this.moveChar(char);

    // 4. Make sure the character is where its action requires; execute when there.
    this.runAction(char);

    // 5. Re-plan when the plan is stale or broken.
    const stale = this.clock.totalMinutes - char.lastDecisionMinute >= this.params.decisionIntervalMinutes;
    const invalid = this.actionInvalid(char);
    if (stale || invalid) this.replan(char, false);

    // Track how each minute is spent (for time-allocation analytics).
    char.stats.minutesByAction[char.currentAction.type] += 1;

    // Reflect emotion: keep an appraised (OCC) emotion until it expires, then
    // fall back to the state-derived baseline.
    if (char.emotionReason && this.clock.totalMinutes > char.emotionExpiresAt) {
      char.emotionReason = null;
    }
    if (!char.emotionReason) {
      const emo = emotionFromState(char);
      char.emotion = emo.emotion;
      char.emotionIntensity = emo.intensity;
    }
  }

  private moveChar(char: Character): void {
    if (char.path.length === 0) return;
    // If the next step became blocked (e.g. world edited while paused), drop it.
    const next = char.path[0];
    if (!isWalkable(this.world, next.x, next.z)) {
      char.path = [];
      this.replan(char, true);
      return;
    }
    let remaining = this.params.moveSpeed; // cells this minute
    while (remaining > 0 && char.path.length > 0) {
      const t = char.path[0];
      const dx = t.x - char.pos.x;
      const dz = t.z - char.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= remaining) {
        char.pos.x = t.x;
        char.pos.z = t.z;
        char.path.shift();
        remaining -= dist;
      } else {
        char.pos.x += (dx / dist) * remaining;
        char.pos.z += (dz / dist) * remaining;
        remaining = 0;
      }
    }
  }

  private setPath(char: Character, target: Vec2): boolean {
    const path = findPath(this.world, char.pos, target);
    if (!path || path.length === 0) return false;
    char.path = path.slice(1);
    return true;
  }

  private actionInvalid(char: Character): boolean {
    const a = char.currentAction;
    if (a.type === "travel") {
      // A removed target or a now-unwalkable destination invalidates travel.
      if (a.targetObjectId && !findObject(this.world, a.targetObjectId)) return true;
      if (!a.targetCell) return true;
      return !isWalkable(this.world, a.targetCell.x, a.targetCell.z);
    }
    if (a.targetObjectId && !findObject(this.world, a.targetObjectId)) return true;
    if (a.type === "socialize") {
      const partner = a.partnerId ? this.byId(a.partnerId) : null;
      if (!partner) return true;
      const until = char.socialCooldowns[partner.id] ?? -Infinity;
      if (this.clock.totalMinutes < until) return true;
    }
    return false;
  }

  private runAction(char: Character): void {
    const a = char.currentAction;
    const atTarget = a.targetCell
      ? cellOf(char.pos).x === a.targetCell.x && cellOf(char.pos).z === a.targetCell.z
      : false;

    // A pure travel action moves toward its destination; on arrival it
    // re-plans into the goal action (work/eat/rest/...).
    if (a.type === "travel") {
      if (a.targetCell && !atTarget) {
        if (char.path.length === 0 && !this.setPath(char, a.targetCell)) this.replan(char, true);
      } else {
        this.replan(char, true);
      }
      return;
    }

    // Actions with a fixed location: travel there first.
    const locationActions: Set<string> = new Set(["work", "eat", "rest", "seek_care", "recover"]);
    if (locationActions.has(a.type) && a.targetCell && !atTarget) {
      if (char.path.length === 0 && !this.setPath(char, a.targetCell)) this.replan(char, true);
      return;
    }
    if (a.type === "socialize" && a.partnerId) {
      const partner = this.byId(a.partnerId);
      if (partner && (cellOf(partner.pos).x !== cellOf(char.pos).x || cellOf(partner.pos).z !== cellOf(char.pos).z)) {
        if (char.path.length === 0 && !this.setPath(char, cellOf(partner.pos))) this.replan(char, true);
        return;
      }
    }

    // At the target: carry out the action effect.
    switch (a.type) {
      case "work":
        this.doWork(char);
        break;
      case "eat":
        this.doEat(char);
        break;
      case "rest":
        this.doRest(char);
        break;
      case "recover":
        this.doRecover(char);
        break;
      case "seek_care":
        this.doSeekCare(char);
        break;
      case "socialize":
        this.doSocialize(char);
        break;
      default:
        break; // idle / travel already handled
    }
  }

  // --- Action effects -----------------------------------------------------
  private doWork(char: Character): void {
    const ws = findObject(this.world, char.currentAction.targetObjectId ?? "");
    if (!ws) {
      this.replan(char, true);
      return;
    }
    if (!ws.occupants.includes(char.id)) ws.occupants.push(char.id);
    const [start, end] = char.workHours;
    // Only count work during the shift; arriving early means waiting at the post.
    if (this.clock.hour >= start) char.stats.workMinutes += 1;
    if (this.clock.hour >= end) {
      ws.occupants = ws.occupants.filter((id) => id !== char.id);
      pushEvent(this, "decision", `${char.name} finished the shift.`, { actorId: char.id });
      char.intention = null;
      appraiseEmotion(this, char, { kind: "goal_achieved", cause: "the shift ended" });
      this.replan(char, true);
    }
  }

  private doEat(char: Character): void {
    const food = findObject(this.world, char.currentAction.targetObjectId ?? "");
    if (!food || food.amount <= 0) {
      char.intention = null;
      this.replan(char, true);
      return;
    }
    food.amount -= 1;
    char.needs.hunger = Math.min(100, char.needs.hunger + 55);
    char.needs.mood = Math.min(100, char.needs.mood + 5);
    char.stats.mealsEaten += 1;

    if (food.costPerUse > 0) {
      const shopkeeper = this.byId("tomas");
      const sale = shopkeeper
        ? shopSale(this, char.household, shopkeeper.household, this.params.foodCost, `Meal at ${food.label}`)
        : { paid: 0, affordable: false };
      if (sale.affordable) {
        pushEvent(this, "transaction", `${char.name} bought a meal for ${sale.paid} credits.`, {
          actorId: char.id,
          objectId: food.id,
        });
        char.intention = null;
        appraiseEmotion(this, char, { kind: "goal_achieved", cause: "bought and ate a meal" });
      } else {
        pushEvent(this, "transaction", `${char.name} could not afford a meal.`, { actorId: char.id });
        char.intention = null;
        appraiseEmotion(this, char, { kind: "goal_blocked", cause: "could not afford a meal" });
      }
    } else {
      pushEvent(this, "decision", `${char.name} ate at home.`, { actorId: char.id, objectId: food.id });
      char.intention = null;
      appraiseEmotion(this, char, { kind: "goal_achieved", cause: "had a meal at home" });
    }
    this.replan(char, true);
  }

  private doRest(char: Character): void {
    const spot = findObject(this.world, char.currentAction.targetObjectId ?? "");
    if (!spot) {
      this.replan(char, true);
      return;
    }
    if (!spot.occupants.includes(char.id)) spot.occupants.push(char.id);
    if (char.needs.energy >= 95) {
      spot.occupants = spot.occupants.filter((id) => id !== char.id);
      pushEvent(this, "decision", `${char.name} is well rested.`, { actorId: char.id });
      char.intention = null;
      appraiseEmotion(this, char, { kind: "goal_achieved", cause: "well rested" });
      this.replan(char, true);
    }
  }

  private doRecover(char: Character): void {
    const bed = findObject(this.world, char.currentAction.targetObjectId ?? "");
    if (!bed) {
      this.replan(char, true);
      return;
    }
    if (!bed.occupants.includes(char.id)) bed.occupants.push(char.id);
    if (char.needs.physicalWellbeing >= 60) {
      bed.occupants = bed.occupants.filter((id) => id !== char.id);
      pushEvent(this, "health", `${char.name} feels better after recovering.`, { actorId: char.id });
      char.intention = null;
      appraiseEmotion(this, char, { kind: "goal_achieved", cause: "recovered at home" });
      this.replan(char, true);
    }
  }

  private doSeekCare(char: Character): void {
    const clinic = findObject(this.world, char.currentAction.targetObjectId ?? "");
    if (!clinic) {
      this.clinicQueue = this.clinicQueue.filter((id) => id !== char.id);
      this.replan(char, true);
      return;
    }
    if (!this.clinicQueue.includes(char.id)) this.clinicQueue.push(char.id);
    const deskCount = Math.max(1, this.world.objects.filter((o) => o.kind === "service").length);
    const turn = clinicTurn(this.clinicQueue, char.id, deskCount);
    if (turn === "waiting") {
      char.currentGoal = `Waiting for care (position ${this.clinicQueue.indexOf(char.id) + 1})`;
      return;
    }
    // Being served.
    const paid = debit(
      char.household,
      this.params.careCost,
      "expense",
      "clinic",
      "Care visit",
      this.clock.totalMinutes,
    );
    if (paid <= 0) {
      this.clinicQueue = this.clinicQueue.filter((id) => id !== char.id);
      pushEvent(this, "transaction", `${char.name} cannot afford care.`, { actorId: char.id });
      char.intention = null;
      appraiseEmotion(this, char, { kind: "goal_blocked", cause: "could not afford care" });
      this.replan(char, true);
      return;
    }
    this.clinicQueue = this.clinicQueue.filter((id) => id !== char.id);
    char.stats.careVisits += 1;
    char.needs.physicalWellbeing = Math.min(100, char.needs.physicalWellbeing + 20);
    char.needs.stress = Math.max(0, char.needs.stress - 30);
    char.beliefs.informedAboutHealth = true;
    pushEvent(this, "health", `${char.name} received care and feels better.`, {
      actorId: char.id,
      objectId: clinic.id,
    });
    char.intention = null;
    appraiseEmotion(this, char, { kind: "goal_achieved", cause: "received care" });
    this.replan(char, true);
  }

  private doSocialize(char: Character): void {
    const partner = char.currentAction.partnerId ? this.byId(char.currentAction.partnerId) : null;
    if (!partner) {
      this.replan(char, true);
      return;
    }
    if (cellOf(partner.pos).x !== cellOf(char.pos).x || cellOf(partner.pos).z !== cellOf(char.pos).z) {
      if (char.path.length === 0) this.setPath(char, cellOf(partner.pos));
      return;
    }

    const rel = char.relationships[partner.id] ?? { familiarity: 0, trust: 0.3, recentTension: 0 };
    const partnerRel = partner.relationships[char.id] ?? { familiarity: 0, trust: 0.3, recentTension: 0 };

    // A small interaction set: greeting, compliment, help, apology, refusal.
    let kind = "greeting";
    if (rel.recentTension > 0.5) kind = "apology";
    else if (rel.familiarity > 0.5) kind = "compliment";
    else if (char.needs.hunger < 30 && partner.needs.hunger > 60) kind = "help";
    else if (this.rng.next() < 0.05) kind = "refusal";

    rel.familiarity = Math.min(1, rel.familiarity + 0.05);
    rel.trust = Math.min(1, rel.trust + (kind === "apology" ? 0.1 : 0.02));
    rel.recentTension = Math.max(0, rel.recentTension - (kind === "apology" ? 0.4 : 0.1));
    partnerRel.familiarity = Math.min(1, partnerRel.familiarity + 0.05);
    partnerRel.trust = Math.min(1, partnerRel.trust + 0.02);
    char.relationships[partner.id] = rel;
    partner.relationships[char.id] = partnerRel;

    char.needs.socialComfort = Math.min(100, char.needs.socialComfort + 15);
    char.needs.mood = Math.min(100, char.needs.mood + 6);
    partner.needs.socialComfort = Math.min(100, partner.needs.socialComfort + 12);
    char.stats.socialInteractions += 1;
    char.socialCooldowns[partner.id] = this.clock.totalMinutes + BOUNDS.socialCooldownMinutes;
    partner.socialCooldowns[char.id] = this.clock.totalMinutes + BOUNDS.socialCooldownMinutes;

    // Theory of mind: share stances and update perceived trustworthiness.
    shareAttitudes(this, char, partner);
    updateSocialModel(char, partner.id, "trustworthiness", kind === "refusal" ? 0.2 : 0.7, 0.3);
    updateSocialModel(partner, char.id, "trustworthiness", 0.7, 0.3);
    char.intention = null;
    if (kind === "refusal") {
      appraiseEmotion(this, char, { kind: "blameworthy", cause: `${partner.name} refused` });
    } else {
      appraiseEmotion(this, char, { kind: "goal_achieved", cause: `socialized with ${partner.name}` });
    }

    pushEvent(this, "social", `${char.name} ${kind}s ${partner.name}.`, {
      actorId: char.id,
      data: { kind },
    });
    this.replan(char, true);
  }

  // --- Decision -----------------------------------------------------------
  private replan(char: Character, silent: boolean): void {
    const prevType = char.currentAction.type;
    const prevTarget = char.currentAction.targetObjectId;
    const choice = decideAction(this, char);
    for (const obj of this.world.objects) {
      if (obj.id !== choice.action.targetObjectId) obj.occupants = obj.occupants.filter((id) => id !== char.id);
    }
    char.currentAction = choice.action;
    char.actionReasons = choice.reasons;
    char.currentGoal = this.goalLabel(char);
    char.lastDecisionMinute = this.clock.totalMinutes;

    // BDI: commit to a goal action (or drop the intention when idling).
    const goalTypes = new Set(["work", "eat", "rest", "seek_care", "recover", "socialize"]);
    if (goalTypes.has(choice.action.type)) {
      char.intention = {
        goal: this.goalLabel(char),
        targetObjectId: choice.action.targetObjectId,
        partnerId: choice.action.partnerId,
        since: this.clock.totalMinutes,
      };
    } else if (choice.action.type === "idle") {
      char.intention = null;
    }
    // Leave the clinic queue if no longer seeking care.
    if (choice.action.type !== "seek_care") {
      this.clinicQueue = this.clinicQueue.filter((id) => id !== char.id);
    }

    const changed =
      choice.action.type !== prevType || choice.action.targetObjectId !== prevTarget;
    if (!silent && changed) {
      pushEvent(this, "decision", `${char.name}: ${this.goalLabel(char)}`, {
        actorId: char.id,
        data: { reasons: choice.reasons.join(" ") },
      });
    }
  }

  private goalLabel(char: Character): string {
    const a = char.currentAction;
    switch (a.type) {
      case "work":
        return char.role === "Factory worker" ? "Working the factory shift"
          : char.role === "Shopkeeper" ? "Working the shop shift"
          : char.role === "Caregiver" ? "Working the clinic shift"
          : char.role === "Student" ? "Studying at the assigned seat" : "Working the assigned shift";
      case "eat":
        return "Going to eat";
      case "rest":
        return "Going to rest";
      case "travel":
        return a.targetCell ? "Traveling" : "On the move";
      case "socialize":
        return `Socializing with ${a.partnerId ? this.byId(a.partnerId)?.name ?? "" : "someone"}`;
      case "seek_care":
        return "Seeking care";
      case "recover":
        return "Recovering at home";
      default:
        return "Idle";
    }
  }

  // --- Hourly hooks and economy -------------------------------------------
  private runHourlyHooks(): void {
    if (this.clock.hour === this.lastHour) return;
    this.lastHour = this.clock.hour;

    for (const id of this.order) {
      const char = this.byId(id)!;
      // Record the trailing hour's average exposure for delayed effects.
      char.exposure.exposureHistory.push(char.exposure.currentConcentration);
      if (char.exposure.exposureHistory.length > 48) char.exposure.exposureHistory.shift();

      const wbDelta = stepWellbeing(this, char);
      if (wbDelta < -0.3) {
        pushEvent(this, "health", `${char.name}'s wellbeing slipped this hour.`, {
          actorId: char.id,
          data: { delta: wbDelta },
        });
      }
      stepAttitude(this, char);
    }

    if (this.clock.hour === 6) this.runDailyExpenses();
    if (this.clock.hour === 18) this.runDailyIncome();
  }

  private runDailyExpenses(): void {
    // Daily weather update + a small illustrative effect on the population.
    this.weather = weatherFor(this.seed, this.clock.day);
    const w = this.weather;
    for (const id of this.order) {
      const char = this.byId(id)!;
      if (w.condition === "heatwave") {
        char.needs.stress = Math.min(100, char.needs.stress + 6);
        char.needs.physicalWellbeing = Math.max(0, char.needs.physicalWellbeing - 1);
      } else if (w.condition === "cold") {
        char.needs.physicalWellbeing = Math.max(0, char.needs.physicalWellbeing - 0.5);
      } else if (w.condition === "rain") {
        char.needs.mood = Math.max(0, char.needs.mood - 3);
      } else {
        char.needs.mood = Math.min(100, char.needs.mood + 2);
      }
    }
    pushEvent(this, "info", `Weather: ${w.condition}, ${w.temperature}°C.`);

    // Daily job matching: allocate scarce work slots by auction.
    runShiftAuction(this);

    for (const id of this.order) {
      const char = this.byId(id)!;
      const paid = debit(
        char.household,
        this.params.dailyEssentialExpense,
        "expense",
        "living costs",
        "Daily essentials",
        this.clock.totalMinutes,
      );
      if (paid < this.params.dailyEssentialExpense) {
        pushEvent(this, "transaction", `${char.name} could not cover all daily essentials.`, { actorId: char.id });
      }
      const rentPaid = debit(char.household, this.params.rentDaily, "expense", "housing", "Rent", this.clock.totalMinutes);
      if (rentPaid < this.params.rentDaily) {
        pushEvent(this, "transaction", `${char.name} could not cover rent.`, { actorId: char.id });
      }
    }
    if (this.factory.filterInstalled && this.factory.filterOperating) {
      if (this.factory.cashMinor < this.params.filterOperatingCost) {
        this.setFilterOperating(false);
        pushEvent(this, "intervention", "The filter stopped: full daily operating cost is unavailable.");
        return;
      }
      const paid = debit(
        this.factory,
        this.params.filterOperatingCost,
        "intervention_operating",
        "filter upkeep",
        "Pollution filter operating cost",
        this.clock.totalMinutes,
      );
      if (paid <= 0) {
        pushEvent(this, "intervention", "The factory can no longer run the pollution filter.", {
          data: { note: "Operating cost not paid" },
        });
        this.setFilterOperating(false);
      }
    }
  }

  private runDailyIncome(): void {
    // Factory revenue from external sales.
    credit(this.factory, this.params.factoryDailyRevenue, "income", "external sales", "Factory revenue", this.clock.totalMinutes);

    for (const id of this.order) {
      const char = this.byId(id)!;
      const inc = char.income;
      if (inc.kind === "wage" && inc.amountPerDay > 0) {
        if (inc.payer === "factory") {
          const paid = debit(this.factory, inc.amountPerDay, "wage", char.id, `${char.role} wage`, this.clock.totalMinutes);
          credit(char.household, paid, "income", "factory", `${char.role} wage`, this.clock.totalMinutes);
          if (paid <= 0) {
            pushEvent(this, "transaction", `The factory cannot pay ${char.name}'s wage today.`, { data: { note: "Factory cash short" } });
          }
        } else {
          credit(char.household, inc.amountPerDay, "income", "external", `${char.role} wage`, this.clock.totalMinutes);
        }
      } else if (inc.kind === "allowance" && inc.amountPerDay > 0) {
        credit(char.household, inc.amountPerDay, "income", "support", "Allowance", this.clock.totalMinutes);
      }
    }
  }

  // --- Collective decision-making -----------------------------------------
  holdVote(): { support: number; oppose: number; passed: boolean } {
    const votes = this.characters.map((c) => ({ id: c.id, name: c.name, ...scoreFilterVote(this, c) }));
    const support = votes.filter((v) => v.support).length;
    const oppose = votes.length - support;
    const passed = support > oppose;
    pushEvent(this, "intervention", `Town vote on the filter: ${support} for, ${oppose} against — ${passed ? "passed" : "rejected"}.`, {
      data: { support, oppose, passed },
    });
    if (passed && !this.factory.filterInstalled) this.installFilter();
    applyVoteNorms(this, votes, passed);
    return { support, oppose, passed };
  }

  /** Inject a burst of pollution at the factory source (visible immediately). */
  injectPollution(amount: number): void {
    const src = this.factorySource;
    if (!src || amount <= 0) return;
    this.pollution.grid[src.cell.x][src.cell.z] += amount;
    pushEvent(this, "info", `Added ${amount} AQ of pollution at the factory.`);
  }

  /** Inject a burst of noise at the factory source (visible immediately). */
  injectNoise(amount: number): void {
    const src = this.factorySource;
    if (!src || amount <= 0) return;
    this.noise.grid[src.cell.x][src.cell.z] += amount;
    pushEvent(this, "info", `Added ${amount} units of noise at the factory.`);
  }

  // --- Intervention -------------------------------------------------------
  installFilter(): boolean {
    if (this.factory.filterInstalled) return false;
    if (this.factory.cashMinor < this.params.filterInstallCost) {
      pushEvent(this, "intervention", "The factory cannot afford the pollution filter.", {
        data: { needed: this.params.filterInstallCost, available: this.factory.cashMinor },
      });
      return false;
    }
    const paid = debit(
      this.factory,
      this.params.filterInstallCost,
      "intervention_install",
      "filter supplier",
      "Pollution filter installation",
      this.clock.totalMinutes,
    );
    if (paid < this.params.filterInstallCost) {
      pushEvent(this, "intervention", "The factory cannot afford the pollution filter.", {
        data: { needed: this.params.filterInstallCost, available: this.factory.cashMinor },
      });
      return false;
    }
    this.factory.filterInstalled = true;
    this.factory.filterOperating = true;
    this.factory.currentEmissionPerMinute =
      this.params.factoryBaseEmission * this.params.filterEmissionFactor;
    this.syncFactorySource();
    pushEvent(this, "intervention", "A pollution filter was installed on the factory smokestack.", {
      data: { installCost: this.params.filterInstallCost },
    });
    for (const id of this.order) {
      const char = this.byId(id)!;
      if (recordFilterInstalled(this, char)) {
        pushEvent(this, "attitude", `${char.name} learned a filter was installed.`, { actorId: char.id });
      }
    }
    return true;
  }

  setFilterOperating(on: boolean): void {
    if (!this.factory.filterInstalled) return;
    this.factory.filterOperating = on;
    this.factory.currentEmissionPerMinute = on
      ? this.params.factoryBaseEmission * this.params.filterEmissionFactor
      : this.params.factoryBaseEmission;
    this.syncFactorySource();
    pushEvent(this, "intervention", `The pollution filter was turned ${on ? "on" : "off"}.`, {
      data: { operating: on },
    });
  }

  // --- World editing (paused) ----------------------------------------------
  addObject(kind: ObjectKind, cell: Vec2): WorldObject | null {
    if (!inBounds(this.world, cell.x, cell.z)) return null;
    if (!isWalkable(this.world, cell.x, cell.z)) return null;
    if (objectAt(this.world, cell.x, cell.z)) return null; // one object per cell
    const id = `obj-edit-${this.clock.totalMinutes}-${this.world.objects.length}`;
    const defaults: Record<ObjectKind, Partial<WorldObject>> = {
      bed: { capacity: 1, benefit: "A place to rest." },
      food: { amount: 6, benefit: "A meal." },
      seat: { capacity: 1, benefit: "A place to sit." },
      service: { capacity: 1, costPerUse: 0, benefit: "A service." },
      workstation: { capacity: 1, benefit: "A place to work." },
      "pollution-source": { emission: { perMinute: 3, filterInstalled: false }, benefit: "Emits air pollution." },
      decor: { benefit: "Decoration." },
    };
    const obj: WorldObject = {
      id,
      kind,
      label: `Placed ${kind}`,
      cell,
      ownerId: null,
      capacity: 1,
      occupants: [],
      amount: 0,
      costPerUse: 0,
      benefit: "",
      ...defaults[kind],
    };
    this.world.objects.push(obj);
    pushEvent(this, "info", `A ${kind} was placed.`, { objectId: id, data: { cell: `${cell.x},${cell.z}` } });
    return obj;
  }

  removeObject(id: string): boolean {
    const idx = this.world.objects.findIndex((o) => o.id === id);
    if (idx < 0) return false;
    const [removed] = this.world.objects.splice(idx, 1);
    for (const c of this.characters) {
      if (c.currentAction.targetObjectId === id) this.replan(c, true);
    }
    pushEvent(this, "info", `${removed.label} was removed.`, { objectId: id });
    return true;
  }

  moveObject(id: string, cell: Vec2): boolean {
    const obj = findObject(this.world, id);
    if (!obj) return false;
    if (!inBounds(this.world, cell.x, cell.z) || !isWalkable(this.world, cell.x, cell.z)) return false;
    if (objectAt(this.world, cell.x, cell.z)) return false;
    obj.cell = cell;
    for (const c of this.characters) {
      if (c.currentAction.targetObjectId === id) this.replan(c, true);
    }
    pushEvent(this, "info", `${obj.label} was moved.`, { objectId: id, data: { cell: `${cell.x},${cell.z}` } });
    return true;
  }

  // --- Persistence ---------------------------------------------------------
  toPlain() {
    return {
      version: 1,
      seed: this.seed,
      initialConfig: this.initialConfig,
      params: this.params,
      rng: this.rng.getState(),
      clock: { ...this.clock },
      lastHour: this.lastHour,
      world: this.world,
      characters: this.characters,
      factory: this.factory,
      pollution: this.pollution,
      noise: this.noise,
      weather: this.weather,
      events: this.events,
      clinicQueue: this.clinicQueue.slice(),
    };
  }

  static fromPlain(plain: PlainSim): Simulation {
    const sim = Object.create(Simulation.prototype) as Simulation;
    (sim as any).seed = plain.seed;
    (sim as any).initialConfig = plain.initialConfig ?? {
      seed: plain.seed, size: plain.world.width, population: plain.characters.length,
      overrides: { ...plain.params }, factoryFilter: plain.factory.filterInstalled, filterOperating: plain.factory.filterOperating,
      characters: plain.characters.map((c) => ({
        id: c.id, name: c.name, role: c.role, education: c.education,
        personality: { ...c.personality }, cashMinor: c.household.cashMinor,
        physicalWellbeing: c.needs.physicalWellbeing, stress: c.needs.stress,
        color: c.color, accessory: c.accessory, backstory: c.backstory,
        attitude: c.attitude.supportEmissionControls,
      })),
    };
    (sim as any).params = plain.params;
    (sim as any).world = plain.world;
    (sim as any).characters = plain.characters;
    (sim as any).clock = plain.clock;
    (sim as any).factory = plain.factory;
    (sim as any).pollution = plain.pollution;
    (sim as any).noise = plain.noise;
    (sim as any).weather = plain.weather;
    (sim as any).events = plain.events;
    (sim as any).clinicQueue = plain.clinicQueue ?? [];
    (sim as any).lastHour = plain.lastHour;
    (sim as any).order = [...plain.characters].map((c) => c.id).sort();
    const rng = new SeededRng(hashString(plain.seed));
    rng.setState(plain.rng);
    (sim as any).rng = rng;
    return sim;
  }

  clone(): Simulation {
    return Simulation.fromPlain(JSON.parse(JSON.stringify(this.toPlain())));
  }
}
