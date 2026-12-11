import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2 } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import type { Account, EntryCandidate, Holding } from '../lib/api'
import { formatAmount, formatMoney, formatPrice, formatSize } from '../lib/format'
import { exitDistance } from '../lib/holdings'
import { cost, fundableCount } from '../lib/orders'
import { buyPriceHint, nextSession, openHasPassed, salePriceHint, shortDay, weekdayDay } from '../lib/market'
import { RecordBuyForm, RecordSaleForm } from './TradeForms'
import { TickerLink } from './TickerLink'
import { Badge, Button, Card, CardHeader, InfoTip, PanelError, Skeleton, cn } from './ui'

/**
 * Tomorrow's orders: what the last close says to sell and to buy at the
 * next open, how much, what it costs, and whether the cash is there.
 *
 * This is the page's reason to exist, so it's one panel rather than an exit
 * banner, an entry list and an account card you had to add up in your head.
 * The fill rule is the backtest's: signals from a completed close, filled at
 * the next session's open.
 */

type SortKey = 'strength' | 'cost' | 'ticker'
type SortDir = 'asc' | 'desc'

/** The direction a column sorts in on its first click. */
const FIRST_DIR: Record<SortKey, SortDir> = { ticker: 'asc', strength: 'desc', cost: 'desc' }



function SellLines({
  holdings,
  busyTicker,
  passed,
  cashSet,
  onSetCash,
  onSell,
  onSelectTicker,
}: {
  holdings: Holding[]
  /** The open these exits were for has happened. */
  passed: boolean
  cashSet: boolean
  onSetCash: () => void
  busyTicker: string | null
  onSell: (ticker: string, price: number | null, toCash: boolean, amount: number | null) => void
  onSelectTicker: (ticker: string) => void
}) {
  const [selling, setSelling] = useState<string | null>(null)
  const exits = holdings.filter((h) => h.signal?.exit_signal)

  if (holdings.length === 0) {
    return (
      <p className="px-5 py-4 text-[13px] text-muted-foreground">
        Nothing held, so nothing to sell. Add what you own under Holdings to have its exit watched.
      </p>
    )
  }

  if (exits.length === 0) {
    // The quiet day is the common one, and it deserves a sentence of its own
    // rather than the absence of a banner: relief should be stated, not
    // inferred.
    // Closest in ATRs, the unit the exit is measured against; percentage
    // only for a holding with no ATR yet.
    const closest = holdings
      .map((h) => ({ h, d: exitDistance(h.signal) }))
      .filter((x): x is { h: Holding; d: NonNullable<ReturnType<typeof exitDistance>> } => x.d != null)
      .sort((a, b) => (a.d.atr ?? a.d.pct) - (b.d.atr ?? b.d.pct))[0]
    return (
      <div className="flex items-start gap-2.5 px-5 py-4 text-[13px]">
        <CheckCircle2 size={16} className="text-positive mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-medium">No sells.</span>{' '}
          <span className="text-muted-foreground">
            All {holdings.length} holding{holdings.length === 1 ? '' : 's'} closed above their 20-day
            low.
            {closest && (
              <>
                {' '}
                Closest to its exit level:{' '}
                <TickerLink
                  ticker={closest.h.ticker}
                  onSelect={onSelectTicker}
                  className="font-mono font-medium text-foreground"
                />{' '}
                <span className="tnum">
                  {closest.d.atr != null
                    ? `${closest.d.atr.toFixed(1)} ATR (${closest.d.pct.toFixed(1)}%) above it`
                    : `${closest.d.pct.toFixed(1)}% above it`}
                  {/* The price that matters tomorrow evening. */}
                  {closest.h.signal?.donchian_low != null &&
                    `; it exits on a close below ${formatMoney(closest.h.signal.donchian_low, 2)}`}
                  .
                </span>
              </>
            )}
          </span>
        </p>
      </div>
    )
  }

  return (
    // A status, not an alert: an alert is re-announced on every reload,
    // which trains a screen-reader user to tune it out.
    <div role="status" className="bg-destructive/[0.06] border-b border-destructive/25">
      <p className="px-5 pt-4 text-[13px] font-medium text-destructive">
        Sell {exits.length} position{exits.length === 1 ? '' : 's'}
        {passed ? '' : ' at the open'}
      </p>
      <ul className="px-5 pb-4 pt-2 space-y-2">
        {exits.map((h) => {
          const s = h.signal!
          return (
            <li key={h.ticker} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tnum">
              <Badge tone="destructive">Sell</Badge>
              <TickerLink
                ticker={h.ticker}
                onSelect={onSelectTicker}
                className="font-mono text-sm font-semibold"
              />
              <span className="font-medium">
                {h.shares != null ? formatAmount(h.shares, h.ticker) : 'all (amount not recorded)'}
              </span>
              {h.market_value != null && (
                <span className="text-muted-foreground">~{formatMoney(h.market_value)}</span>
              )}
              <span className="text-muted-foreground basis-full sm:basis-auto">
                closed {formatMoney(s.close, 2)}, below its exit level {formatMoney(s.donchian_low, 2)}
                {s.as_of_date ? ` on ${shortDay(s.as_of_date)}` : ''}
              </span>
              {selling !== h.ticker && (
                <Button
                  variant="secondary"
                  onClick={() => setSelling(h.ticker)}
                  disabled={busyTicker === h.ticker}
                  className="sm:ml-auto"
                >
                  Record sale
                </Button>
              )}
              {selling === h.ticker && (
                <RecordSaleForm
                  ticker={h.ticker}
                  amount={h.shares}
                  price={h.quote?.price ?? s.close}
                  priceHint={salePriceHint(h.quote?.price != null, s.as_of_date)}
                  cashSet={cashSet}
                  onSetCash={onSetCash}
                  busy={busyTicker === h.ticker}
                  onCancel={() => setSelling(null)}
                  onConfirm={(price, toCash, amount) => {
                    setSelling(null)
                    onSell(h.ticker, price, toCash, amount)
                  }}
                  className="basis-full mt-1 rounded-md bg-card/70 px-3 py-3"
                />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function SortHeader({
  label,
  sortKey,
  sort,
  dir,
  onSort,
  className,
  info,
}: {
  label: string
  sortKey: SortKey
  sort: SortKey
  dir: SortDir
  onSort: (key: SortKey) => void
  className?: string
  /** An explanation behind an (i) beside the header. */
  info?: React.ReactNode
}) {
  const active = sort === sortKey
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn('py-2 font-normal', className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          'inline-flex items-center gap-1 rounded-sm cursor-pointer hover:text-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active && 'text-foreground font-medium',
        )}
      >
        {label}
        {!active ? (
          // A faint cue that the column sorts, before it's used.
          <ArrowUpDown size={11} aria-hidden="true" className="opacity-50" />
        ) : dir === 'asc' ? (
          <ArrowUp size={11} aria-hidden="true" />
        ) : (
          <ArrowDown size={11} aria-hidden="true" />
        )}
      </button>
      {info && (
        <span className="ml-1 inline-flex align-middle">
          <InfoTip label={label.toLowerCase()}>{info}</InfoTip>
        </span>
      )}
    </th>
  )
}

function StrengthBar({ strength, max }: { strength: number; max: number }) {
  // Scaled against the strongest candidate on screen: breakout strength has
  // no natural ceiling, so a fixed scale would leave every bar stubby on a
  // quiet day.
  const pct = max > 0 ? Math.max(6, (strength / max) * 100) : 6
  return (
    <span className="block h-1 w-14 rounded-full bg-muted overflow-hidden" aria-hidden="true">
      <span
        className="block h-full rounded-full bg-[var(--chart-1)] transition-[width] duration-500 motion-reduce:transition-none"
        style={{ width: `${pct}%` }}
      />
    </span>
  )
}

function BuyTable({
  cashSet,
  onSetCash,
  priceHint,
  equity,
  candidates,
  held,
  cash,
  busyTicker,
  onAdd,
  onSelectTicker,
}: {
  candidates: EntryCandidate[]
  held: Set<string>
  cash: number | null
  busyTicker: string | null
  onAdd: (ticker: string, amount: number | null, paidFromCash: number | null) => Promise<void>
  onSelectTicker: (ticker: string) => void
  equity: number | null
  priceHint: string
  onSetCash: () => void
  cashSet: boolean
}) {
  const [sort, setSortKey] = useState<SortKey>('strength')
  const [dir, setDir] = useState<SortDir>('desc')
  // A second click on the same column reverses it; a new column starts in
  // its natural direction.
  const setSort = (key: SortKey) => {
    if (key === sort) setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setDir(FIRST_DIR[key])
    }
  }
  const [adding, setAdding] = useState<string | null>(null)
  const [rowError, setRowError] = useState<{ ticker: string; message: string } | null>(null)

  const max = candidates.reduce((m, c) => Math.max(m, c.breakout_strength ?? 0), 0)

  // Affordability runs down the list in *strength* order whatever the table
  // is sorted by — the strongest breakout is the one you'd fund first, so
  // sorting by ticker mustn't change which rows are flagged.
  const overCash = useMemo(() => {
    const flagged = new Set<string>()
    if (cash == null) return flagged
    let running = 0
    for (const c of [...candidates].sort((a, b) => (b.breakout_strength ?? 0) - (a.breakout_strength ?? 0))) {
      if (held.has(c.ticker)) continue
      running += cost(c) ?? 0
      if (running > cash + 0.005) flagged.add(c.ticker)
    }
    return flagged
  }, [candidates, cash, held])

  const rows = useMemo(() => {
    const out = [...candidates]
    if (sort === 'strength') out.sort((a, b) => (a.breakout_strength ?? 0) - (b.breakout_strength ?? 0))
    if (sort === 'cost') out.sort((a, b) => (cost(a) ?? 0) - (cost(b) ?? 0))
    if (sort === 'ticker') out.sort((a, b) => a.ticker.localeCompare(b.ticker))
    return dir === 'desc' ? out.reverse() : out
  }, [candidates, sort, dir])

  const buyable = candidates.filter((c) => !held.has(c.ticker))
  const total = buyable.reduce((sum, c) => sum + (cost(c) ?? 0), 0)
  // Where the money runs out, in strength order: drawn as a line across the
  // table, but only when some rows are fundable and some aren't — with none
  // fundable, the notice above the table already says so.
  const cutoffBefore =
    sort === 'strength' && dir === 'desc' && overCash.size > 0 && overCash.size < buyable.length
      ? (rows.find((c) => overCash.has(c.ticker))?.ticker ?? null)
      : null
  const fundable = buyable.length - overCash.size

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] tnum">
          <caption className="sr-only">
            Breakouts from the last close, with the suggested size and its cost
          </caption>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <SortHeader label="Ticker" sortKey="ticker" sort={sort} dir={dir} onSort={setSort} className="pl-5 text-left" />
              <th scope="col" className="py-2 font-normal text-right hidden sm:table-cell">
                Close
              </th>
              <th scope="col" className="py-2 font-normal text-right hidden md:table-cell">
                55-day high
              </th>
              <SortHeader
                label="Strength"
                sortKey="strength"
                sort={sort}
                dir={dir}
                onSort={setSort}
                className="text-left pl-4"
                info={
                  <>
                    How far the close cleared its 55-day high, in ATRs (one day's typical move for
                    that ticker). A bigger number is a cleaner break; the list is ranked by it.
                  </>
                }
              />
              <th scope="col" className="py-2 font-normal text-right">
                <span className="inline-flex items-center gap-1">
                  Size
                  <InfoTip label="suggested size" align="end">
                    The amount to buy so that a fall of one stop distance (2 × ATR) costs your risk
                    budget, at the equity shown above. Shares for stocks and ETFs, troy ounces for
                    gold futures. If your broker won't take fractional orders at the open, round
                    down. Arithmetic, not a recommendation.
                  </InfoTip>
                </span>
              </th>
              <SortHeader label="Cost" sortKey="cost" sort={sort} dir={dir} onSort={setSort} className="text-right pl-4" />
              <th scope="col" className="py-2 pr-5 font-normal text-right">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const strength = c.breakout_strength ?? 0
              const isHeld = held.has(c.ticker)
              const over = overCash.has(c.ticker)
              const busy = busyTicker === c.ticker
              return (
                <Fragment key={c.ticker}>
                {cutoffBefore === c.ticker && (
                  <tr aria-hidden="true">
                    <td colSpan={7} className="px-5 py-1.5 border-b border-dashed border-muted-foreground/50">
                      <span className="text-xs text-muted-foreground">
                        Cash runs out here: {formatMoney(cash)} covers the {fundable === 1 ? 'row' : `${fundable} rows`} above
                      </span>
                    </td>
                  </tr>
                )}
                <tr className={cn('border-b border-border last:border-b-0 align-middle', adding === c.ticker && 'bg-muted/40 border-b-0')}>
                  <td className="py-2.5 pl-5">
                    <TickerLink
                      ticker={c.ticker}
                      onSelect={onSelectTicker}
                      className="font-mono text-sm font-semibold tracking-tight"
                      data-nav="candidate"
                    />
                  </td>
                  <td className="py-2.5 text-right hidden sm:table-cell">{formatPrice(c.close)}</td>
                  <td className="py-2.5 text-right text-muted-foreground hidden md:table-cell">
                    {formatPrice(c.donchian_high)}
                  </td>
                  <td className="py-2.5 pl-4">
                    <span className="flex items-center gap-2">
                      <span className="w-14 text-right sm:text-left">{strength.toFixed(2)} ATR</span>
                      <span className="hidden sm:block">
                        <StrengthBar strength={strength} max={max} />
                      </span>
                    </span>
                  </td>
                  <td className="py-2.5 text-right">{formatSize(c.suggested_shares, c.ticker)}</td>
                  <td className={cn('py-2.5 pl-4 text-right', over && !isHeld && 'text-muted-foreground')}>
                    {formatMoney(cost(c))}
                    {over && !isHeld && <span className="sr-only"> (more than your cash covers)</span>}
                  </td>
                  <td className="py-2 pr-5 pl-3 text-right">
                    {isHeld ? (
                      <span className="text-xs text-muted-foreground">Held</span>
                    ) : adding === c.ticker ? null : (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setRowError(null)
                          setAdding(c.ticker)
                        }}
                        disabled={busy}
                        aria-label={`Record buy: ${c.ticker}`}
                        className="whitespace-nowrap"
                      >
                        Record buy
                      </Button>
                    )}
                  </td>
                </tr>
                {adding === c.ticker && (
                  // Opens under the row it belongs to, not below the whole table.
                  <tr className="border-b border-border bg-muted/40">
                    <td colSpan={7} className="px-5 pb-4 pt-1">
                      <RecordBuyForm
                        ticker={c.ticker}
                        suggested={c.suggested_shares}
                        price={c.close}
                        cash={cash}
                        cashSet={cashSet}
                        priceHint={priceHint}
                        onSetCash={onSetCash}
                        busy={busy}
                        onCancel={() => setAdding(null)}
                        onSave={(amount, paid) => {
                          const ticker = c.ticker
                          onAdd(ticker, amount, paid)
                            .then(() => setAdding(null))
                            .catch((e: unknown) =>
                              setRowError({ ticker, message: e instanceof Error ? e.message : 'Could not record it.' }),
                            )
                        }}
                      />
                      {rowError?.ticker === c.ticker && (
                        <p role="alert" className="mt-2 text-xs text-destructive">
                          {rowError.message}
                        </p>
                      )}
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="px-5 py-3 border-t border-border text-xs text-muted-foreground tnum">
        All {buyable.length} would cost <span className="font-medium text-foreground">{formatMoney(total)}</span>
        {equity != null && equity > 0 && <>, {Math.round((total / equity) * 100)}% of your {formatMoney(equity)} equity</>}.
      </p>
    </>
  )
}

/**
 * The one fact that decides whether any buy is possible tonight, said above
 * the table at full weight. It used to be a muted footer line under seven
 * rows that all looked actionable.
 */
function CashNotice({
  account,
  total,
  fundable,
  buyable,
  onSetCash,
}: {
  account: Account
  total: number
  fundable: number
  buyable: number
  onSetCash: () => void
}) {
  // A full-width band like the sell band above, not a box in the card.
  const box = 'mb-0 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-border bg-muted/50 px-5 py-3 text-[13px] tnum'
  const setCash = (
    <Button variant="secondary" onClick={onSetCash} className="shrink-0">
      Set cash
    </Button>
  )
  if (account.equity_source === 'default') {
    return (
      <div role="status" className={box}>
        <p className="flex-1 min-w-60">
          <span className="font-medium">These sizes use a {formatMoney(account.equity)} placeholder.</span>{' '}
          <span className="text-muted-foreground">
            Set your cash, or record what you hold, to size against your real account.
          </span>
        </p>
        {setCash}
      </div>
    )
  }
  if (buyable > 0 && !account.cash_set) {
    return (
      <div role="status" className={box}>
        <p className="flex-1 min-w-60">
          <span className="font-medium">Cash isn't set, so these checks assume $0.</span>{' '}
          <span className="text-muted-foreground">Enter your balance to see what it covers.</span>
        </p>
        {setCash}
      </div>
    )
  }
  if (buyable === 0 || total <= account.cash_balance + 0.005) return null
  return (
    <div role="status" className={box}>
      <p className="flex-1 min-w-60">
        {fundable === 0 ? (
          <>
            <span className="font-medium">{formatMoney(account.cash_balance)} in cash covers none of these.</span>{' '}
            <span className="text-muted-foreground">Buying one means selling something or adding cash first.</span>
          </>
        ) : (
          <>
            <span className="font-medium">
              {formatMoney(account.cash_balance)} in cash covers the strongest {fundable} of {buyable}.
            </span>{' '}
            <span className="text-muted-foreground">The dashed line in the table marks where it runs out.</span>
          </>
        )}
      </p>
      {setCash}
    </div>
  )
}

export function OrderTicket({
  holdings,
  candidates,
  account,
  asOf,
  holdingsLoading,
  candidatesLoading,
  holdingsError,
  candidatesError,
  busyTicker,
  onAdd,
  onSell,
  onSelectTicker,
  onRetry,
  onSetCash,
  breakoutsTotal,
}: {
  holdings: Holding[]
  candidates: EntryCandidate[]
  account: Account | null
  asOf: string | null
  /** Separate flags: the live-quote holdings request is the slow one, and
   *  Buys shouldn't sit on skeletons waiting for it. */
  holdingsLoading: boolean
  candidatesLoading: boolean
  holdingsError: string | null
  candidatesError: string | null
  busyTicker: string | null
  onAdd: (ticker: string, amount: number | null, paidFromCash: number | null) => Promise<void>
  onSell: (ticker: string, price: number | null, toCash: boolean, amount: number | null) => void
  onSelectTicker: (ticker: string) => void
  onRetry: () => void
  /** Opens the account editor with the cash field focused. */
  onSetCash: () => void
  /** All unheld breakouts; the list shows at most 10 of them. */
  breakoutsTotal: number | null
}) {
  const held = new Set(holdings.map((h) => h.ticker))
  const buyable = candidates.filter((c) => !held.has(c.ticker))
  const total = buyable.reduce((sum, c) => sum + (cost(c) ?? 0), 0)
  const session = asOf ? nextSession(asOf) : null
  const openDay = session ? weekdayDay(session) : null
  // Between that open and tonight's run, the list describes an open that
  // has already happened. Say so rather than presenting it as still ahead.
  const passed = session != null && openHasPassed(session)

  return (
    <Card className="mb-6" aria-labelledby="orders-heading">
      <CardHeader
        id="orders-heading"
        title={
          !openDay
            ? 'Orders for the next open'
            : passed
              ? `Orders from the ${shortDay(asOf!)} close`
              : `Orders for ${openDay} open`
        }
        subtitle={
          !asOf
            ? 'Waiting for the first pipeline run.'
            : passed
              ? `These were for ${openDay}'s open, which has passed. Tonight's run sets the next list.`
              : `From the ${shortDay(asOf)} close. Filled at the next open, the way the backtest assumes.`
        }
        action={
          // Only when there are buys to check it against; otherwise the
          // account line above already says it.
          account &&
          candidates.length > 0 && (
            <span className="text-xs text-muted-foreground tnum">
              Cash available{' '}
              <span className="font-semibold text-foreground text-[13px]">
                {account.cash_set ? formatMoney(account.cash_balance) : 'not set'}
              </span>
            </span>
          )
        }
      />

      <section aria-label="Sells">
        <h3 className="sr-only">Sells</h3>
        {holdingsLoading && holdings.length === 0 ? (
          <div className="px-5 py-4">
            <Skeleton className="h-4 w-72" />
          </div>
        ) : holdingsError ? (
          <PanelError message={holdingsError} onRetry={onRetry} />
        ) : (
          <SellLines
            holdings={holdings}
            busyTicker={busyTicker}
            passed={passed}
            cashSet={account?.cash_set ?? true}
            onSetCash={onSetCash}
            onSell={onSell}
            onSelectTicker={onSelectTicker}
          />
        )}
      </section>

      <section aria-labelledby="buys-heading" className="border-t border-border">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-4 pb-2">
          <h3 id="buys-heading" className="text-[15px] font-semibold tracking-tight">
            Buys
          </h3>
          {!candidatesLoading && candidates.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {/* The list is capped at 10; on a cluster day say so instead of
                  presenting the top ten as the whole set. */}
              {breakoutsTotal != null && breakoutsTotal > candidates.length
                ? `The ${candidates.length} strongest of ${breakoutsTotal} breakouts above the 55-day high`
                : `${candidates.length} breakout${candidates.length === 1 ? '' : 's'} above the 55-day high, strongest first`}
            </p>
          )}
        </div>
        {candidatesLoading && candidates.length === 0 ? (
          <div className="px-5 pb-4 space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        ) : candidatesError ? (
          <PanelError message={candidatesError} onRetry={onRetry} />
        ) : candidates.length === 0 ? (
          // One line, in the same pattern as "No sells" above it, rather than
          // a large centred block announcing that nothing happened.
          <div className="flex items-start gap-2.5 px-5 pb-4 text-[13px]">
            <CheckCircle2 size={16} className="text-muted-foreground mt-0.5 shrink-0" aria-hidden="true" />
            <p>
              <span className="font-medium">No buys.</span>{' '}
              <span className="text-muted-foreground">
                Nothing in the scan universe closed above its 55-day high. Quiet days are the majority;
                breakouts cluster.
              </span>
            </p>
          </div>
        ) : (
          <>
          {account && (
            <CashNotice
              account={account}
              total={total}
              buyable={buyable.length}
              fundable={fundableCount(candidates, held, account.cash_balance)}
              onSetCash={onSetCash}
            />
          )}
          <BuyTable
            priceHint={buyPriceHint(asOf)}
            equity={account?.equity ?? null}
            candidates={candidates}
            held={held}
            cash={account?.cash_balance ?? null}
            busyTicker={busyTicker}
            onAdd={onAdd}
            onSelectTicker={onSelectTicker}
            onSetCash={onSetCash}
            cashSet={account?.cash_set ?? true}
          />
          </>
        )}
      </section>
    </Card>
  )
}

