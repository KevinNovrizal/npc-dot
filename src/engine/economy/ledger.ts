import type { Account, WorldState } from '../types';

/** Creates an account. Only worldgen may seed balances; every later movement goes through transfer(). */
export function createAccount(state: WorldState, name: string, kind: Account['kind'], balance = 0): number {
  const id = state.accounts.length;
  state.accounts.push({ id, name, kind, balance });
  return id;
}

export function balance(state: WorldState, account: number): number {
  return state.accounts[account].balance;
}

/**
 * The only way money moves. Refuses overdrafts except for the Outside Economy account,
 * which represents trade with the world beyond the map (its balance can be negative = net exports).
 */
export function transfer(state: WorldState, from: number, to: number, amount: number, _reason: string): boolean {
  if (!(amount > 0) || from === to) return false;
  const a = state.accounts[from];
  const b = state.accounts[to];
  if (a.kind !== 'outside' && a.balance < amount - 1e-9) return false;
  amount = Math.round(amount * 100) / 100;
  a.balance = Math.round((a.balance - amount) * 100) / 100;
  b.balance = Math.round((b.balance + amount) * 100) / 100;
  state.counters.transactionsToday++;
  state.counters.moneyFlowToday += amount;
  return true;
}

export function totalMoney(state: WorldState): number {
  let s = 0;
  for (const a of state.accounts) s += a.balance;
  return Math.round(s * 100) / 100;
}
