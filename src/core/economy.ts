// Minimal integer-currency accounting.
// Currency is an abstract integer unit ("credits"); there are no fractional
// amounts and no debt in the MVP: a payment is capped at available cash.
// Every transfer posts a ledger entry with the resulting balance.

import type {
  FactoryAccount,
  Household,
  LedgerEntry,
  SimContext,
} from "./types";

type Account = { cashMinor: number; ledger: LedgerEntry[] };

function post(acc: Account, entry: Omit<LedgerEntry, "time" | "balanceAfter">, time: number): void {
  acc.ledger.push({ ...entry, time, balanceAfter: acc.cashMinor });
}

/** Credit an account (amount must be >= 0). */
export function credit(
  acc: Account,
  amount: number,
  type: LedgerEntry["type"],
  counterparty: string,
  note: string,
  time: number,
): void {
  if (amount <= 0) return;
  acc.cashMinor += amount;
  post(acc, { type, amount, counterparty, note }, time);
}

/** Debit an account, capped at available cash (no debt). Returns the amount paid. */
export function debit(
  acc: Account,
  amount: number,
  type: LedgerEntry["type"],
  counterparty: string,
  note: string,
  time: number,
): number {
  if (amount <= 0) return 0;
  const paid = Math.min(amount, acc.cashMinor);
  if (paid <= 0) return 0;
  acc.cashMinor -= paid;
  post(acc, { type, amount: -paid, counterparty, note }, time);
  return paid;
}

export function initFactoryAccount(sim: SimContext, filterInstalled: boolean): FactoryAccount {
  return {
    cashMinor: 1000,
    ledger: [],
    filterInstalled,
    filterOperating: filterInstalled,
    baseEmissionPerMinute: sim.params.factoryBaseEmission,
    currentEmissionPerMinute: filterInstalled
      ? sim.params.factoryBaseEmission * sim.params.filterEmissionFactor
      : sim.params.factoryBaseEmission,
  };
}

/** A customer buys a meal: money flows customer -> shopkeeper, then goods cost exits. */
export function shopSale(
  sim: SimContext,
  customer: Household,
  shopkeeper: Household,
  price: number,
  note: string,
): { paid: number; affordable: boolean } {
  const time = sim.clock.totalMinutes;
  const affordable = customer.cashMinor >= price;
  if (!affordable) return { paid: 0, affordable: false };
  const paid = debit(customer, price, "expense", "shopkeeper", note, time);
  credit(shopkeeper, paid, "income", "customer", note, time);
  // Cost of goods sold: the shopkeeper keeps the margin, the rest leaves to the
  // outside world as an explicit sink.
  const goodsCost = Math.max(0, paid - sim.params.shopIncomePerCustomer);
  debit(shopkeeper, goodsCost, "expense", "supplier", "Cost of goods sold", time);
  return { paid, affordable: true };
}
