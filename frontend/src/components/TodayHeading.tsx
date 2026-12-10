import { greetingText, useGreeting } from '../hooks/useGreeting'
import type { Status } from '../lib/api'
import { shortDay } from '../lib/market'
import { Skeleton } from './ui'

// Who the greeting addresses. Comes from VITE_USER_NAME (set it in
// .env.local) rather than being hardcoded, so a fork or a deploy doesn't
// need a source edit. Unset means no name at all.
const USER_NAME = import.meta.env.VITE_USER_NAME?.trim() || null

/**
 * The page's one headline: what the last close decided. The greeting used
 * to be the h1 and the brightest thing on the page; it's now a quiet line
 * above the verdict, which is what you open the dashboard to read.
 */
export function TodayHeading({
  status,
  exits,
  breakouts,
  loading,
}: {
  status: Status | null
  exits: number
  breakouts: number
  loading: boolean
}) {
  const timeOfDay = useGreeting()

  // Two independent guards on showing the name: only once `status` has come
  // back AND says this isn't a demo instance. Checking `status?.demo_mode`
  // alone would render the name while status is still null and then remove
  // it, flashing the owner's name on a public demo before the first response.
  const named = USER_NAME !== null && status !== null && !status.demo_mode

  // The greeting strings carry their own trailing punctuation, so the name
  // slots in ahead of any (sentence case, no exclamation: it sits above a
  // trading verdict, so it stays quiet).
  const base = greetingText[timeOfDay]
  const trailing = base.match(/[!.?]+$/)?.[0] ?? ''
  const stem = trailing ? base.slice(0, -trailing.length) : base
  const greeting = named ? `${stem}, ${USER_NAME}${trailing}` : base

  const asOf = status?.signals_as_of ?? null

  return (
    <div className="mb-6">
      <p className="text-[13px] text-muted-foreground">{greeting}</p>
      {loading && !asOf ? (
        <Skeleton className="h-8 w-80 mt-1.5" />
      ) : (
        <h1 className="text-2xl font-semibold tracking-tight mt-0.5 tnum text-balance">
          {asOf ? `${shortDay(asOf)} close: ` : 'No close computed yet: '}
          {/* Actions, in the same words as the orders panel below: an exit
              signal is a sell, a breakout is a buy. */}
          <span className={exits > 0 ? 'text-destructive' : undefined}>
            {exits === 0 ? 'no sells' : `${exits} to sell`}
          </span>
          {', '}
          {breakouts === 0 ? 'no buys' : `${breakouts} to buy`}
        </h1>
      )}
    </div>
  )
}
