import { Activity } from 'lucide-react'
import type { Watch, WatchItem } from '../lib/api'
import { formatPrice, relativeTime } from '../lib/format'
import { DayChange } from './DayChange'
import { TickerLink } from './TickerLink'
import { Badge, Card, CardHeader, Disclosure, EmptyState, InfoTip, LiveBadge, PanelError, Skeleton } from './ui'

/**
 * What is trading above its 55-day high right now — and nothing more.
 *
 * This panel is deliberately harder to act on than the orders above it. It
 * has no Add button and no suggested size, so it is structurally incapable
 * of starting a trade: the only affordance is a ticker that opens a chart.
 * That matters more than the prose, because it works on a reader who never
 * reads the prose.
 *
 * The reason is measured, not stylistic. Across 52,087 breakouts, 77.3%
 * crossed their level during the session rather than gapping through it,
 * and for those, entering at that day's close instead of the next open was
 * worth +0.04% — less than one side of costs. There is no measured edge in
 * acting early, so this reports and the pipeline decides.
 *
 * After the bell — when the dashboard is actually read — the list is mostly
 * the same names as tonight's buys, so it collapses to one line.
 */

function WatchRow({ item, onSelectTicker }: { item: WatchItem; onSelectTicker: (t: string) => void }) {
  const above = item.atrs_above
  return (
    <tr className="border-b border-border last:border-b-0">
      <td className="py-2 pl-5">
        <span className="flex flex-wrap items-center gap-1.5">
          <TickerLink
            ticker={item.ticker}
            onSelect={onSelectTicker}
            className="font-mono text-sm font-semibold tracking-tight"
          />
          {/* Outline, never tone="entry" — blue means a measured signal. */}
          {item.gap_open && <Badge tone="outline">gapped</Badge>}
          {item.held && <Badge tone="muted">held</Badge>}
          {item.already_flagged && <Badge tone="muted">in buys</Badge>}
        </span>
      </td>
      <td className="py-2 text-right">{formatPrice(item.price)}</td>
      <td className="py-2 pl-4 text-right hidden sm:table-cell">
        <DayChange pct={item.change_percent} live />
      </td>
      <td className="py-2 pl-4 text-right text-muted-foreground hidden sm:table-cell">
        {formatPrice(item.level)}
      </td>
      <td className="py-2 pl-4 pr-5 text-right">{above == null ? '—' : `${above.toFixed(2)} ATR`}</td>
    </tr>
  )
}

function WatchTable({ items, onSelectTicker }: { items: WatchItem[]; onSelectTicker: (t: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] tnum">
        <caption className="sr-only">Tickers above their 55-day high at the last intraday scan</caption>
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pl-5 font-normal text-left">Ticker</th>
            <th scope="col" className="py-2 font-normal text-right">Price</th>
            <th scope="col" className="py-2 pl-4 font-normal text-right hidden sm:table-cell">Today</th>
            <th scope="col" className="py-2 pl-4 font-normal text-right hidden sm:table-cell">55-day high</th>
            <th scope="col" className="py-2 pl-4 pr-5 font-normal text-right">Above it</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <WatchRow key={item.ticker} item={item} onSelectTicker={onSelectTicker} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

const WHY_NOT_A_SIGNAL = (aboveCount: number) => (
  <>
    These names are trading above the level a close would have to beat. That is all it means: a name
    can appear at 11:00, fade, close below and never be flagged, which is correct, not a miss.{' '}
    <span className="text-foreground">
      Nothing here is backtested. Across 52,087 breakouts, 77% crossed their level during the session,
      and for those, entering at that day's close instead of the next open was worth +0.04%, less
      than one side of costs.
    </span>{' '}
    So there is no measured edge in acting early; the pipeline decides after the bell.
    {aboveCount > 100 && (
      <>
        {' '}
        {aboveCount} names above their 55-day high is a reading of the tape, not {aboveCount}{' '}
        opportunities.
      </>
    )}
  </>
)

export function IntradayWatch({
  watch,
  loading,
  error,
  signalsAsOf,
  onSelectTicker,
  onRetry,
}: {
  watch: Watch | null
  loading: boolean
  error: string | null
  /** Session the stored signals describe — tells us whether tonight's run
   *  has already judged the names on this list. */
  signalsAsOf: string | null
  onSelectTicker: (ticker: string) => void
  onRetry: () => void
}) {
  const title = 'Above the 55-day high, intraday'

  if (loading && !watch) {
    return (
      <Card>
        <CardHeader title={title} />
        <div className="px-5 py-4 space-y-3">
          <Skeleton className="h-4 w-64" />
        </div>
      </Card>
    )
  }
  if (error) {
    return (
      <Card>
        <CardHeader title={title} />
        <PanelError message={error} onRetry={onRetry} />
      </Card>
    )
  }
  if (!watch) return null

  // Never present a scan from a previous session as if it were today's —
  // not even dimmed.
  const noScanToday = watch.scanned_at == null || !watch.current_session
  const closed = !watch.market_open
  // Market times are given in New York time, the exchange's clock, and
  // labelled as such: a scan "at 3:45 PM" means nothing without its zone.
  const scanTime = watch.scanned_at
    ? `${new Date(watch.scanned_at).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'America/New_York',
      })} ET`
    : null

  const info = (
    <InfoTip label="the intraday list" align="end">
      Live prices from a scan that runs four times during the US session. Not a signal: nothing here
      is backtested, and the panel has no Add button on purpose.
    </InfoTip>
  )

  if (noScanToday) {
    return (
      <Card>
        <CardHeader title={title} action={info} />
        <EmptyState
          icon={<Activity size={24} strokeWidth={1.5} />}
          title="No scan yet today"
          hint="The scan runs four times during the US session, from about 9:45 AM to 3:45 PM ET. Until the first one this stays empty rather than showing an earlier day's list."
        />
      </Card>
    )
  }

  const flagged = watch.items.filter((i) => i.already_flagged).length
  const judged = signalsAsOf != null && watch.session_date != null && signalsAsOf >= watch.session_date

  const subtitle = [
    `As of ${scanTime} · ${relativeTime(watch.scanned_at)}`,
    watch.truncated ? `showing ${watch.items.length} of ${watch.above_count}` : null,
    watch.fetched < watch.universe_size * 0.9 && watch.universe_size > 0
      ? `only ${watch.fetched} of ${watch.universe_size} tickers fetched`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')

  // After the close: one line. The full list is a click away.
  if (closed) {
    const summary =
      watch.items.length === 0
        ? `${scanTime} scan: nothing above its 55-day high.`
        : `${scanTime} scan: ${watch.above_count} above the 55-day high` +
          (judged
            ? ` · ${flagged} closed above it and ${flagged === 1 ? 'is' : 'are'} in tonight's buys.`
            : ' · the pipeline decides after the close.')
    // After the bell this is a footnote to tonight's orders, so it's one
    // line rather than a full card ending the page on its least useful part.
    return (
      <section aria-labelledby="intraday-heading" className="rounded-lg border border-border bg-card px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tnum">
          <h2 id="intraday-heading" className="font-medium">
            Intraday
          </h2>
          <span className="text-muted-foreground">{summary}</span>
          <span className="ml-auto flex items-center gap-2">
            <Badge tone="muted">Market closed</Badge>
            {info}
          </span>
        </div>
        {watch.items.length > 0 && (
          <Disclosure
            summary={`Show the ${watch.items.length}`}
            className="mt-1"
            bodyClassName="-mx-5 mt-2 border-t border-border"
          >
            <WatchTable items={watch.items} onSelectTicker={onSelectTicker} />
          </Disclosure>
        )}
      </section>
    )
  }

  return (
    <Card>
      <CardHeader
        title={title}
        subtitle={subtitle}
        action={
          <>
            {watch.stale ? <Badge tone="muted">Scan over 45 min old</Badge> : <LiveBadge live label="Live · not a signal" />}
            {info}
          </>
        }
      />
      {watch.items.length === 0 ? (
        <EmptyState
          icon={<Activity size={24} strokeWidth={1.5} />}
          title="Nothing above its 55-day high"
          hint="Not unusual: a median session has about 24 across the whole universe, and many have none."
        />
      ) : (
        <>
          <WatchTable items={watch.items} onSelectTicker={onSelectTicker} />
          <div className="px-5 py-3 border-t border-border">
            <Disclosure summary="Why this isn't a signal">{WHY_NOT_A_SIGNAL(watch.above_count)}</Disclosure>
          </div>
        </>
      )}
    </Card>
  )
}
