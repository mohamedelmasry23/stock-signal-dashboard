import { AlertCircle, AlertTriangle, ArrowLeft, Plus, Trash2, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { CHART_RANGES, type ChartRange, type TickerDetail as TickerDetailData } from '../lib/api'
import { formatMoney } from '../lib/format'
import { buyPriceHint, instrumentType, salePriceHint, shortDay } from '../lib/market'
import { dayChangePct, isLive } from '../lib/holdings'
import { RecordBuyForm, RecordSaleForm } from './TradeForms'
import { DayChange } from './DayChange'
import { PriceChart } from './PriceChart'
import { TickerStats } from './TickerStats'
import { Badge, Button, Card, CardHeader, EmptyState, LiveBadge, Skeleton } from './ui'

const RANGE_LABELS: Record<ChartRange, string> = {
  '6M': 'the last six months',
  '1Y': 'the last year',
  '2Y': 'the last two years',
  '5Y': 'the last five years',
  MAX: 'the full history',
}

function RangeButtons({ range, onChange }: { range: ChartRange; onChange: (range: ChartRange) => void }) {
  return (
    <div role="group" aria-label="Chart range" className="flex items-center justify-end flex-wrap gap-0.5 mb-2">
      {CHART_RANGES.map((r) => (
        <Button
          key={r}
          variant={r === range ? 'secondary' : 'ghost'}
          onClick={() => onChange(r)}
          aria-pressed={r === range}
          className="px-2.5"
        >
          {r}
        </Button>
      ))}
    </div>
  )
}

/**
 * One ticker's price history with the Donchian levels over it — the
 * evidence for the verdict the dashboard states, which is why the chart is
 * the largest thing here and the stats sit underneath.
 */
export function TickerDetail({
  ticker,
  detail,
  loading,
  error,
  range,
  onRangeChange,
  onBack,
  cash,
  cashSet,
  queued,
  onAdd,
  onSell,
  onDelete,
  onUndo,
  busy,
}: {
  ticker: string
  detail: TickerDetailData | null
  loading: boolean
  error: string | null
  range: ChartRange
  onRangeChange: (range: ChartRange) => void
  onBack: () => void
  cash: number | null
  /** False when nobody has entered a balance. */
  cashSet: boolean
  /** This ticker's sale or deletion is waiting out its undo window. */
  queued: boolean
  onAdd: (ticker: string, amount: number | null, paidFromCash: number | null) => Promise<void>
  onSell: (ticker: string, price: number | null, toCash: boolean, amount: number | null) => void
  onDelete: (ticker: string) => void
  onUndo: () => void
  busy: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [selling, setSelling] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  const back = (
    <a
      href="#/"
      onClick={(e) => {
        e.preventDefault()
        onBack()
      }}
      aria-keyshortcuts="Escape"
      className="mb-5 inline-flex items-center gap-1.5 rounded-sm text-[13px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
    >
      <ArrowLeft size={14} aria-hidden="true" />
      Today
    </a>
  )

  if (error) {
    return (
      <>
        {back}
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/[0.08] px-4 py-3"
        >
          <AlertCircle size={16} className="text-destructive mt-0.5 shrink-0" />
          <div className="text-sm">
            <h1 className="font-medium">Couldn't load {ticker}</h1>
            <p className="text-muted-foreground text-[13px] mt-0.5">{error}</p>
          </div>
        </div>
      </>
    )
  }

  if (loading || !detail) {
    return (
      <>
        {back}
        {/* So focus has somewhere to land while the chart loads. */}
        <h1 className="sr-only">{ticker}, loading</h1>
        <Skeleton className="h-8 w-40 mb-2" />
        <Skeleton className="h-6 w-28 mb-6" />
        {/* Sized like the page that replaces it, so nothing jumps when the
            chart arrives. */}
        <Card>
          <div className="px-5 pt-5 pb-4 border-b border-border space-y-2">
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-3 w-80" />
          </div>
          <div className="px-5 py-4">
            <Skeleton className="h-[440px] w-full" />
          </div>
        </Card>
        <Card className="mt-6">
          <div className="px-5 py-5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        </Card>
      </>
    )
  }

  const s = detail.stats
  // Same helper the holdings rows use, so the number can't disagree between
  // the two views.
  const priced = { quote: detail.quote, signal: { close: s.close, prev_close: s.prev_close } }
  const price = detail.quote?.price ?? s.close
  const openNow = detail.quote?.market_state === 'REGULAR'
  const signalDay = s.as_of_date ? shortDay(s.as_of_date) : null
  // The chart comes from Yahoo's per-ticker history, which can publish a
  // session's bar hours after the scan had it. Say so rather than draw
  // yesterday's last candle under today's date.
  const lastBar = detail.bars.dates.at(-1) ?? null
  const chartBehind =
    detail.history_available && !detail.partial_last_bar && lastBar != null && s.as_of_date != null && lastBar < s.as_of_date
  // A breakout from the last few sessions, for "bought it this morning from
  // yesterday's list": the page used to say only "No breakout at the latest
  // close" and hide the one that put it on the list.
  const lastEntry = detail.bars.entry_index.at(-1)
  const lastEntryDate = lastEntry != null ? detail.bars.dates[lastEntry] ?? null : null
  const recentBreakout =
    !s.entry_signal &&
    lastEntryDate != null &&
    s.as_of_date != null &&
    lastEntryDate < s.as_of_date &&
    (Date.parse(s.as_of_date) - Date.parse(lastEntryDate)) / 86_400_000 <= 7
      ? lastEntryDate
      : null
  // Live context, never a signal: say when the price has crossed back over
  // the level the close's signal was about.
  const live = openNow ? detail.quote?.price ?? null : null
  const liveNote =
    live == null
      ? null
      : s.entry_signal && s.donchian_high != null && live < s.donchian_high
        ? 'Now back below its 55-day high (live, not a signal)'
        : s.exit_signal && s.donchian_low != null && live > s.donchian_low
          ? 'Now back above its exit level (live, not a signal)'
          : null

  return (
    <>
      {back}

      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">{detail.ticker}</h1>
            <Badge tone="outline">{instrumentType(detail.ticker, s.long_name)}</Badge>
            {/* Each signal names the close it came from: next to a live
                price that has since moved, an undated badge reads as a
                contradiction. */}
            {s.exit_signal && (
              <Badge tone="destructive">
                <AlertTriangle size={10} aria-hidden="true" />
                Exit{signalDay ? ` · ${signalDay} close` : ''}
              </Badge>
            )}
            {s.entry_signal && (
              <Badge tone="entry">
                <TrendingUp size={10} aria-hidden="true" />
                Breakout{signalDay ? ` · ${signalDay} close` : ''}
              </Badge>
            )}
          </div>
          {s.long_name && <p className="text-[13px] text-muted-foreground mt-1">{s.long_name}</p>}
          {/* A page with Record buy and a size reads like a tip unless it
              says plainly that the system isn't signalling this one. */}
          {!detail.held && !s.entry_signal && !s.exit_signal && signalDay && s.donchian_high != null && (
            <p className="text-[13px] text-muted-foreground mt-1">
              No breakout at the {signalDay} close: it needs a close above {formatMoney(s.donchian_high, 2)}.
              {recentBreakout && (
                <>
                  {' '}
                  <span className="text-foreground">Last breakout: {shortDay(recentBreakout)} close.</span>
                </>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <div className="text-right">
            <p className="text-2xl font-semibold tracking-tight tnum">{formatMoney(price, 2)}</p>
            <p className="text-xs mt-0.5">
              <DayChange pct={dayChangePct(priced)} live={isLive(priced)} />
            </p>
            {liveNote && <p className="text-xs text-muted-foreground mt-0.5">{liveNote}</p>}
          </div>
          {detail.quote && <LiveBadge live={openNow} />}
          {detail.held && queued ? (
            <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
              Recorded; sending in a few seconds
              <Button variant="secondary" onClick={onUndo}>
                Undo
              </Button>
            </span>
          ) : detail.held ? (
            !selling && (
              <span className="flex items-center gap-1">
                {/* Only as prominent as a buy when the strategy says sell;
                    otherwise a quiet control, as it is on Today. */}
                <Button
                  variant={s.exit_signal ? 'secondary' : 'ghost'}
                  onClick={() => setSelling(true)}
                  disabled={busy}
                >
                  Record sale
                </Button>
                <Button
                  variant="destructiveGhost"
                  onClick={() => onDelete(detail.ticker)}
                  disabled={busy}
                  aria-label={`Delete ${detail.ticker}: for a mistake, not a sale`}
                  title="Delete (for a mistake, not a sale)"
                  className="px-2"
                >
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </span>
            )
          ) : (
            !adding && (
              <Button variant="secondary" onClick={() => setAdding(true)} disabled={busy}>
                <Plus size={14} aria-hidden="true" />
                Record buy
              </Button>
            )
          )}
        </div>

        {selling && detail.held && !queued && (
          <div className="basis-full rounded-lg border border-border bg-card px-4 py-3">
            <RecordSaleForm
              ticker={detail.ticker}
              amount={detail.shares}
              price={price}
              priceHint={salePriceHint(detail.quote?.price != null, s.as_of_date)}
              cashSet={cashSet}
              busy={busy}
              onCancel={() => setSelling(false)}
              onConfirm={(p, toCash, amount) => {
                setSelling(false)
                onSell(detail.ticker, p, toCash, amount)
              }}
            />
          </div>
        )}

        {adding && !detail.held && (
          <div className="basis-full rounded-lg border border-border bg-card px-4 py-3">
            <RecordBuyForm
              ticker={detail.ticker}
              suggested={s.suggested_shares}
              price={s.close}
              cash={cash}
              cashSet={cashSet}
              priceHint={buyPriceHint(s.as_of_date, new Date(), recentBreakout)}
              busy={busy}
              onCancel={() => setAdding(false)}
              onSave={(amount, paid) => {
                setAddError(null)
                onAdd(detail.ticker, amount, paid)
                  .then(() => setAdding(false))
                  .catch((e: unknown) => setAddError(e instanceof Error ? e.message : 'Could not add it.'))
              }}
            />
            {addError && (
              <p role="alert" className="mt-1.5 text-right text-xs text-destructive">
                {addError}
              </p>
            )}
          </div>
        )}
      </div>

      <Card>
        <CardHeader
          title="Price and Donchian levels"
          subtitle={
            detail.partial_last_bar
              ? "Today's bar is still trading: it's drawn dimmed and carries no signal marker"
              : chartBehind && lastBar && signalDay
                ? `Chart through ${shortDay(lastBar)}: Yahoo hasn't published the ${signalDay} bar for it yet. The levels below are from the ${signalDay} close.`
                : 'Daily bars from Yahoo, with the levels each close is compared against'
          }
        />
        <div className="px-5 py-4">
          <RangeButtons range={range} onChange={onRangeChange} />
          {detail.history_available ? (
            <PriceChart
              bars={detail.bars}
              partialLastBar={detail.partial_last_bar}
              ticker={detail.ticker}
              rangeLabel={RANGE_LABELS[range]}
            />
          ) : (
            <EmptyState
              icon={<AlertCircle size={24} strokeWidth={1.5} />}
              title="No price history available"
              hint="Yahoo returned nothing for this ticker just now. The levels below are the stored ones from the last pipeline run, so they still hold; it's the chart that's missing."
            />
          )}
        </div>
      </Card>

      <TickerStats detail={detail} />

      <p className="mt-6 max-w-prose text-[13px] text-muted-foreground leading-relaxed">
        Levels and signals come from completed daily closes, the same figures the dashboard shows. A
        live price changes what the position is worth, never when it exits.
      </p>
    </>
  )
}
