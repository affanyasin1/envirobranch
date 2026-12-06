// Central tunable parameters for the MVP simulation.
// Every number here is an illustrative, configurable assumption unless the
// model documentation says otherwise. None of these are real-world units;
// they are abstract scales designed to produce observable, bounded behavior.

import type { ModelParams } from "./types";

export const DEFAULT_PARAMS: ModelParams = {
  tickMinutes: 1,
  moveSpeed: 3, // grid cells per simulated minute
  decisionIntervalMinutes: 30,
  factoryBaseEmission: 8, // abstract AQ units emitted per minute at the source
  filterEmissionFactor: 0.15, // filter removes 85% of emissions
  filterInstallCost: 800, // integer credits, paid once by the factory account
  filterOperatingCost: 40, // integer credits per day, paid by the factory account
  pollutionDiffusion: 0.12,
  pollutionDecay: 0.02,
  indoorExposureFactor: 0.25, // being indoors cuts exposure to 25%
  noiseDiffusion: 0.1,
  noiseDecay: 0.03,
  noiseIndoorFactor: 0.5, // being indoors halves noise exposure
  factoryNoise: 6, // abstract noise units emitted per minute at the factory
  wageDaily: 90, // credits paid to a full-time worker per workday
  foodCost: 6, // credits per meal eaten
  careCost: 25, // credits per clinic visit
  dailyEssentialExpense: 8, // credits per day per household (baseline needs)
  rentDaily: 6, // credits per day per household (housing cost)
  shopIncomePerCustomer: 5, // credits the shopkeeper earns per customer purchase
  factoryDailyRevenue: 260, // credits the factory earns from external sales per day
  hoursPerDay: 24,
};

/** Bounds used to clamp state so a single event cannot cause runaway collapse. */
export const BOUNDS = {
  needs: { min: 0, max: 100 },
  attitude: { min: -1, max: 1 },
  relationship: { min: 0, max: 1 },
  concentration: { min: 0 },
  cash: { min: 0 }, // no debt in the MVP: see docs/model.md
  memory: { maxEntries: 40, maxPerDecision: 6 },
  socialCooldownMinutes: 60,
};

export const HOUR = 60; // simulated minutes
export const DAY = 24 * HOUR;
