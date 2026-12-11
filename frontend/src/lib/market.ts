/**
 * The New York trading calendar, as far as this dashboard needs it: which
 * session the signals *should* describe right now, and which day the next
 * open is.
 *
 * Staleness used to be a flat 24 hours, which flagged Friday's signals as
 * stale all weekend and on every holiday — a false alarm three days a week
 * teaches you to ignore the badge on the day it's real.
 *
 * The holiday list is the NYSE's published full-day closures. It needs a new
 * year appended each December; a missing year only makes that year's
 * holidays read as "a run was missed", never the reverse.
 */

const NYSE_HOLIDAYS = new Set([
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19',
  '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18',
  '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
])

/** The pipeline runs at 16:30 ET; give it until 18:00 before a session's
 *  absence from the table counts as a missed run. */
const RUN_GRACE_MINUTES_AFTER_MIDNIGHT = 18 * 60

/** Now in New York, as a calendar date plus minutes since midnight. */
function newYorkNow(now = new Date()): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  }
}

/** Date arithmetic on ISO strings at UTC noon, so no timezone can move the day. */
function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function isTradingDay(iso: string): boolean {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return day !== 0 && day !== 6 && !NYSE_HOLIDAYS.has(iso)
}

/** The newest session the pipeline should have written by now. */
export function expectedSession(now = new Date()): string {
  const ny = newYorkNow(now)
  let d = ny.minutes >= RUN_GRACE_MINUTES_AFTER_MIDNIGHT ? ny.date : addDays(ny.date, -1)
  while (!isTradingDay(d)) d = addDays(d, -1)
  return d
}

/** The first trading day after `iso` — when an order placed on that
 *  session's signals would fill. */
export function nextSession(iso: string): string {
  let d = addDays(iso, 1)
  while (!isTradingDay(d)) d = addDays(d, 1)
  return d
}

/** The open is 9:30 ET. True once that session's open has happened, so an
 *  order list "for Thursday's open" stops reading as still ahead at noon
 *  on Thursday. */
export function openHasPassed(sessionIso: string, now = new Date()): boolean {
  const ny = newYorkNow(now)
  return ny.date > sessionIso || (ny.date === sessionIso && ny.minutes >= 9 * 60 + 30)
}

/** True when the table is behind the session it should describe. */
export function signalsBehind(asOf: string | null, now = new Date()): boolean {
  if (!asOf) return true
  return asOf < expectedSession(now)
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 9" — sliced from the ISO string, never through local time. */
export function shortDay(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`
}

/** "Thu Dec 10" */
export function weekdayDay(iso: string): string {
  return `${WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${shortDay(iso)}`
}

/** Where a buy form's pre-filled price comes from, and what to enter
 *  instead — before the open it's a placeholder for the coming fill, after
 *  it the fill has happened and only the real price will do. */
export function buyPriceHint(asOf: string | null, now = new Date(), breakoutOf: string | null = null): string {
  if (!asOf) return 'Pre-filled with the last close; enter what you actually paid.'
  // Recording a fill from an earlier list (yesterday's breakout bought this
  // morning): that open has happened, so don't talk about a future one.
  if (breakoutOf && breakoutOf < asOf) {
    const filled = weekdayDay(nextSession(breakoutOf)).split(' ')[0]
    return `Pre-filled with the ${shortDay(asOf)} close; it broke out at the ${shortDay(breakoutOf)} close, so enter what you paid at ${filled}'s open.`
  }
  const session = nextSession(asOf)
  const day = weekdayDay(session).split(' ')[0]
  return openHasPassed(session, now)
    ? `Pre-filled with the ${shortDay(asOf)} close; enter what you paid at ${day}'s open.`
    : `Pre-filled with the ${shortDay(asOf)} close; the fill is ${day}'s open, so correct it once you know.`
}

/** The instrument, as a trader would name it. The pipeline's own
 *  "equity"/"commodity" classes are strategy groupings — IWM is an ETF in
 *  the equity group, GLD an ETF in the commodity group. */
export function instrumentType(ticker: string, longName: string | null): string {
  if (ticker.endsWith('=F')) return 'Future'
  if (longName && /\b(ETF|Fund|Trust|Shares)\b/i.test(longName)) return 'ETF'
  return 'Stock'
}

/** Where the sale form's pre-filled price comes from, so it isn't taken as
 *  the fill. */
export function salePriceHint(live: boolean, asOf: string | null): string {
  return live
    ? 'Pre-filled with the live price; enter the price you actually sold at.'
    : `Pre-filled with the ${asOf ? `${shortDay(asOf)} ` : 'last '}close; enter the price you actually sold at.`
}
