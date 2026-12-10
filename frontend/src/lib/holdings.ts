import type { Quote } from './api'

/**
 * The minimum shape a holding needs for the display logic below: a
 * position's day-change and live-ness come from the quote and the closes.
 */
export interface PricedHolding {
  quote: Quote | null
  signal: { close: number | null; prev_close: number | null } | null
}

/**
 * The day's move.
 *
 * Prefers Yahoo's own `regularMarketChangePercent` when a live quote is
 * present: it's the figure quoted everywhere else, and Yahoo handles
 * halts, splits and odd sessions in ways a naive (last - prev) / prev
 * gets subtly wrong. Falls back to the stored end-of-day closes when
 * there is no quote, so the dashboard still works with Yahoo unreachable.
 *
 * Null rather than 0 when neither source can supply it — a ticker with a
 * single bar of history has an *unknown* move, and a confident "0.00%"
 * would be a claim the data doesn't support.
 */
export function dayChangePct(h: PricedHolding): number | null {
  if (h.quote?.change_percent != null) return h.quote.change_percent

  const s = h.signal
  if (s?.close == null || s.prev_close == null || s.prev_close <= 0) return null
  return ((s.close - s.prev_close) / s.prev_close) * 100
}

/** Whether this row's numbers came from a live quote rather than the last
 *  stored close. Drives the "live" hint so a stale figure is never
 *  mistaken for a current one. */
export function isLive(h: PricedHolding): boolean {
  return h.quote?.price != null
}

/** Whether this ticker's own market is in its regular session right now.
 *  Per ticker, not per panel: GC=F trades nearly around the clock, so at
 *  21:00 ET it is live while every equity beside it is at its last close. */
export function isTrading(h: { quote: Quote | null }): boolean {
  return h.quote?.market_state === 'REGULAR'
}

/**
 * Distance from the close down to the exit level (the 20-day low), in ATRs
 * and as a percentage of the close. ATR is the unit the strategy sizes and
 * ranks in, so it leads everywhere; the percentage is the secondary reading.
 */
export function exitDistance(
  signal: { close: number | null; donchian_low: number | null; atr: number | null } | null,
): { atr: number | null; pct: number } | null {
  if (!signal?.close || signal.donchian_low == null || signal.close <= 0) return null
  const gap = signal.close - signal.donchian_low
  return {
    atr: signal.atr && signal.atr > 0 ? gap / signal.atr : null,
    pct: (gap / signal.close) * 100,
  }
}
