export function formatPrice(v: number | null | undefined): string {
  if (v == null) return '—'
  return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatMoney(v: number | null | undefined, decimals = 0): string {
  if (v == null) return '—'
  return v.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function formatShares(v: number | null | undefined): string {
  if (v == null) return '—'
  // Fractional amounts are normal (fractional shares, or ounces of
  // bullion), but a whole number shouldn't render as "12.00". Small
  // fractions keep four places: 0.0450 oz of gold is a plausible holding,
  // and rounding it to "0.05" would misstate it by 11%.
  if (Number.isInteger(v)) return v.toLocaleString()
  const digits = Math.abs(v) < 1 ? 4 : 2
  return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: digits })
}

/**
 * The unit an amount of this ticker is counted in. Holdings legitimately mix
 * them — shares for GLD, troy ounces for GC=F — so a bare number is
 * ambiguous and a hardcoded "shares" is wrong for bullion.
 */
export function unitFor(ticker: string): string {
  if (ticker === 'GC=F' || ticker === 'SI=F' || ticker === 'PL=F') return 'oz'
  // Other futures are quoted per contract unit that varies by market;
  // better no unit than the wrong one.
  if (ticker.endsWith('=F')) return ''
  return 'sh'
}

/** A suggested size, at a fixed two decimals so a column of them lines up:
 *  "0.12 sh", "3.60 sh", "131.81 sh". A suggestion doesn't need the four
 *  places a recorded holding does; the Record buy form keeps them. */
export function formatSize(v: number | null | undefined, ticker: string): string {
  if (v == null) return '—'
  const unit = unitFor(ticker)
  const n = v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return unit ? `${n} ${unit}` : n
}

/** "12.50 sh", "0.0450 oz" */
export function formatAmount(v: number | null | undefined, ticker: string): string {
  if (v == null) return '—'
  const unit = unitFor(ticker)
  return unit ? `${formatShares(v)} ${unit}` : formatShares(v)
}

/** Signed percentage points: "+12 pts", "−189 pts". U+2212 for the minus,
 *  which lines up with the plus in tabular figures where a hyphen doesn't. */
export function formatPoints(v: number | null): string {
  if (v == null) return '—'
  const rounded = Math.round(v)
  if (rounded === 0) return '±0 pts'
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)} pts`
}

/**
 * The backend serializes naive-UTC timestamps with an explicit +00:00
 * offset (see UtcDateTime in backend/app/schemas.py). That matters here:
 * without the offset, `new Date()` would read them as local time and this
 * whole staleness calculation would be silently wrong by the UTC offset.
 */
export function parseTimestamp(iso: string | null): Date | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export function relativeTime(iso: string | null): string {
  const d = parseTimestamp(iso)
  if (!d) return 'never'

  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days}d ago`
}

export function absoluteTime(iso: string | null): string {
  const d = parseTimestamp(iso)
  if (!d) return 'no signals computed yet'
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
