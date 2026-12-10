import type { EntryCandidate } from './api'

/** What the suggested size costs at the last close. */
export function cost(c: EntryCandidate): number | null {
  return c.suggested_shares != null ? c.suggested_shares * c.close : null
}

/**
 * How many buys cash covers, funding the strongest first — the order you'd
 * place them in. Held tickers are skipped: they aren't buys.
 */
export function fundableCount(candidates: EntryCandidate[], held: Set<string>, cash: number): number {
  let running = 0
  let n = 0
  for (const c of [...candidates].sort((a, b) => (b.breakout_strength ?? 0) - (a.breakout_strength ?? 0))) {
    if (held.has(c.ticker)) continue
    running += cost(c) ?? 0
    if (running > cash + 0.005) break
    n++
  }
  return n
}
