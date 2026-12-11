import { AlertTriangle, ArrowUp, ArrowUpDown, Briefcase, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { QueuedAction } from '../lib/trades'
import type { Holding } from '../lib/api'
import { formatMoney, formatShares, unitFor } from '../lib/format'
import { RecordSaleForm } from './TradeForms'
import { salePriceHint } from '../lib/market'
import { dayChangePct, exitDistance, isLive, isTrading } from '../lib/holdings'
import { AddHoldingForm } from './AddHoldingForm'
import { DayChange } from './DayChange'
import { TickerLink } from './TickerLink'
import { Badge, Button, Card, CardHeader, EmptyState, InfoTip, Input, LiveBadge, PanelError, Skeleton, cn } from './ui'


/**
 * The amount held, shown as plain text with an explicit edit control.
 *
 * It used to be an input that displayed the dollar value and turned into the
 * share count on focus — a field that changed meaning, and on a touchscreen
 * the amount was never visible at all.
 */
function AmountCell({
  holding,
  busy,
  onSave,
  onDelete,
}: {
  holding: Holding
  busy: boolean
  onSave: (amount: number | null) => void
  /** Delete lives here, behind Edit, rather than beside Record sale on
   *  every row: it's for a holding recorded by mistake, which is a
   *  correction to the record, not a trade. */
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const unit = unitFor(holding.ticker)

  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])

  function start() {
    setDraft(holding.shares?.toString() ?? '')
    setError(null)
    setEditing(true)
  }

  function commit() {
    const raw = draft.trim()
    const parsed = raw === '' ? null : Number(raw)
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 0)) {
      setError('Enter 0 or more, or leave it empty.')
      return
    }
    setEditing(false)
    if (parsed !== holding.shares) onSave(parsed)
  }

  if (editing) {
    return (
      <span className="inline-flex flex-col items-end gap-1">
        <span className="inline-flex items-center gap-1.5">
          <Input
            ref={input}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setError(null)
            }}
            // Same rule as the account fields: Enter or Save commits, Esc
            // reverts, and leaving the field does nothing — tabbing past a
            // half-typed amount used to save it.
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
              if (e.key === 'Escape') {
                e.stopPropagation()
                setEditing(false)
              }
            }}
            inputMode="decimal"
            aria-label={`Amount of ${holding.ticker} held${unit ? ` (${unit === 'oz' ? 'troy ounces' : 'shares'})` : ''}`}
            aria-invalid={error ? true : undefined}
            className="w-24 h-7 text-right tnum"
          />
          {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
          <Button variant="secondary" onClick={commit} className="px-2 py-1">
            Save
          </Button>
          <Button variant="ghost" onClick={() => setEditing(false)} className="px-2 py-1">
            Cancel
          </Button>
        </span>
        {error && (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
        <Button
          variant="destructiveGhost"
          onClick={() => {
            setEditing(false)
            onDelete()
          }}
          disabled={busy}
          aria-label={`Remove ${holding.ticker}: recorded by mistake, not sold`}
          className="px-2 py-1 text-xs"
        >
          <Trash2 size={12} aria-hidden="true" />
          Remove (recorded by mistake)
        </Button>
      </span>
    )
  }

  return (
    <span className="inline-flex items-center justify-end gap-1">
      {holding.shares == null ? (
        <span className="text-destructive text-xs">not set</span>
      ) : (
        <span className="whitespace-nowrap">
          {formatShares(holding.shares)}
          {unit && <span className="text-muted-foreground"> {unit}</span>}
        </span>
      )}
      <Button
        variant="ghost"
        onClick={start}
        disabled={busy}
        aria-label={`Edit the amount of ${holding.ticker} held`}
        className="px-1.5 py-1"
      >
        <Pencil size={12} aria-hidden="true" />
      </Button>
    </span>
  )
}

function QueuedRow({ holding, action, onUndo }: { holding: Holding; action: QueuedAction; onUndo: () => void }) {
  // Stays where it was, struck through, with its own Undo — the row
  // vanishing was the confirmation before, and it took the focus with it.
  return (
    <tr className="border-b border-border bg-muted/40">
      <td colSpan={6} className="py-2.5 px-5">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tnum">
          <span className="font-mono font-semibold line-through text-muted-foreground">{holding.ticker}</span>
          <span className="text-muted-foreground">
            {action.kind === 'sell'
              ? `${action.whole || action.amount == null ? 'Sale' : `Sale of ${formatShares(action.amount)}`} recorded${
                  action.proceeds != null ? ` · ${formatMoney(action.proceeds, 2)} to cash` : ''
                }`
              : `Deleted${action.refund != null ? ` · ${formatMoney(action.refund, 2)} back to cash` : ''}`}
            {' · sending in a few seconds'}
          </span>
          <Button variant="ghost" onClick={onUndo} className="ml-auto">
            Undo
          </Button>
        </span>
      </td>
    </tr>
  )
}

function HoldingRow({
  holding,
  busy,
  error,
  onSell,
  onDelete,
  onUpdateShares,
  onSelectTicker,
  cashSet,
  onSetCash,
}: {
  holding: Holding
  busy: boolean
  error: string | null
  cashSet: boolean
  onSetCash: () => void
  onSell: (ticker: string, price: number | null, toCash: boolean, amount: number | null) => void
  onDelete: (ticker: string) => void
  onUpdateShares: (ticker: string, shares: number | null) => void
  onSelectTicker: (ticker: string) => void
}) {
  const [selling, setSelling] = useState(false)
  const sig = holding.signal
  const isExit = sig?.exit_signal ?? false
  const distance = exitDistance(sig)
  const trading = isTrading(holding)

  return (
    <>
      <tr className={cn('border-b border-border align-middle', isExit && 'bg-destructive/[0.06]')}>
        <td className="py-2.5 pl-5">
          <span className="flex items-center gap-2">
            <TickerLink
              ticker={holding.ticker}
              onSelect={onSelectTicker}
              className="font-mono text-sm font-semibold tracking-tight"
            />
            {isExit && (
              <Badge tone="destructive">
                <AlertTriangle size={10} aria-hidden="true" />
                Exit
              </Badge>
            )}
          </span>
        </td>
        <td className="py-2.5 text-right hidden sm:table-cell">
          <AmountCell
            holding={holding}
            busy={busy}
            onSave={(amount) => onUpdateShares(holding.ticker, amount)}
            onDelete={() => onDelete(holding.ticker)}
          />
        </td>
        <td className="py-2.5 pl-2 sm:pl-4 text-right">
          {formatMoney(holding.market_value, 2)}
          {/* The amount, and its edit control, move under the value on a
              phone, where the amount column is hidden. */}
          <span className="block sm:hidden text-xs text-muted-foreground">
            <AmountCell
              holding={holding}
              busy={busy}
              onSave={(amount) => onUpdateShares(holding.ticker, amount)}
              onDelete={() => onDelete(holding.ticker)}
            />
          </span>
          {/* Today's move, too, where its column is hidden. */}
          {sig && (
            <span className="block md:hidden text-xs">
              <DayChange pct={dayChangePct(holding)} live={isLive(holding)} />
            </span>
          )}
        </td>
        <td className="py-2.5 pl-4 text-right hidden md:table-cell">
          <span className="inline-flex items-center gap-1.5 justify-end">
            {trading && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-foreground/70" />
                <span className="sr-only">live</span>
              </span>
            )}
            {sig ? <DayChange pct={dayChangePct(holding)} live={isLive(holding)} /> : '—'}
          </span>
        </td>
        <td className="py-2.5 pl-2 sm:pl-4 text-right">
          {sig == null ? (
            <span className="text-xs text-muted-foreground">no signal yet</span>
          ) : distance === null ? (
            '—'
          ) : isExit ? (
            <span className="text-destructive font-medium">below it</span>
          ) : (
            <>
              <span className="whitespace-nowrap">
                {distance.atr != null ? `${distance.atr.toFixed(1)} ATR` : `${distance.pct.toFixed(1)}%`}
              </span>
              {distance.atr != null && (
                <span className="block text-xs text-muted-foreground">{distance.pct.toFixed(1)}%</span>
              )}
            </>
          )}
        </td>
        {/* Narrower on a phone, with the label free to wrap, so the table
            fits instead of scrolling sideways. */}
        <td className="py-2 pr-2 pl-2 sm:pr-5 sm:pl-3 text-right sm:whitespace-nowrap">
          {/* A sale moves money to cash. Deleting a holding recorded by
              mistake is a different act; it lives behind the amount's Edit. */}
          <Button
            variant="ghost"
            onClick={() => setSelling((v) => !v)}
            disabled={busy}
            aria-expanded={selling}
            // The visible words lead the name, so voice control can say
            // what it sees (WCAG 2.5.3).
            aria-label={`Record sale: ${holding.ticker}`}
            className="px-1.5 sm:px-2 leading-tight sm:whitespace-nowrap"
          >
            Record sale
          </Button>
        </td>
      </tr>
      {selling && (
        <tr className="border-b border-border bg-muted/40">
          <td colSpan={6} className="px-5 pb-4 pt-2">
            <RecordSaleForm
              ticker={holding.ticker}
              amount={holding.shares}
              price={holding.quote?.price ?? sig?.close ?? null}
              priceHint={salePriceHint(holding.quote?.price != null, sig?.as_of_date ?? null)}
              cashSet={cashSet}
              onSetCash={onSetCash}
              busy={busy}
              onCancel={() => setSelling(false)}
              onConfirm={(price, toCash, amount) => {
                setSelling(false)
                onSell(holding.ticker, price, toCash, amount)
              }}
            />
          </td>
        </tr>
      )}
      {error && (
        <tr className="border-b border-border">
          <td colSpan={6} className="px-5 pb-2.5 -mt-1 text-xs text-destructive" role="alert">
            {holding.ticker}: {error}
          </td>
        </tr>
      )}
    </>
  )
}

export function HoldingsPanel({
  holdings,
  queued,
  loading,
  error,
  busyTicker,
  rowErrors,
  addError,
  universe,
  cash,
  cashSet,
  onSetCash,
  positionsValue,
  onAdd,
  onSell,
  onDelete,
  onUndo,
  onUpdateShares,
  onSelectTicker,
  onRetry,
}: {
  holdings: Holding[]
  /** A sale or deletion in its undo window; its row stays, marked. */
  queued: QueuedAction | null
  loading: boolean
  error: string | null
  busyTicker: string | null
  rowErrors: Record<string, string>
  addError: string | null
  /** Scanned tickers, for suggestions and the typo check. */
  universe: string[]
  cash: number | null
  cashSet: boolean
  onSetCash: () => void
  /** The Account strip's figure, so the two totals on the page can't
   *  disagree while live prices arrive from separate requests. */
  positionsValue: number | null
  onAdd: (ticker: string, shares: number | null, paidFromCash?: number | null) => Promise<void>
  onSell: (ticker: string, price: number | null, toCash: boolean, amount: number | null) => void
  onDelete: (ticker: string) => void
  onUndo: () => void
  onUpdateShares: (ticker: string, shares: number | null) => void
  onSelectTicker: (ticker: string) => void
  onRetry: () => void
}) {
  // Exit-flagged holdings first, then alphabetical so rows don't shuffle
  // on refresh.
  // Default: exits first, then alphabetical so rows don't shuffle on reload.
  // "To exit" sorts closest-first instead — the holding nearest its exit is
  // the one worth watching, and alphabetical order can bury it last.
  const [byExit, setByExit] = useState(false)
  const atrToExit = (h: Holding) => exitDistance(h.signal)?.atr ?? Number.POSITIVE_INFINITY
  const sorted = [...holdings].sort((a, b) => {
    if (byExit) return atrToExit(a) - atrToExit(b) || a.ticker.localeCompare(b.ticker)
    const ax = a.signal?.exit_signal ? 0 : 1
    const bx = b.signal?.exit_signal ? 0 : 1
    return ax - bx || a.ticker.localeCompare(b.ticker)
  })

  const live = queued ? holdings.filter((h) => h.ticker !== queued.ticker) : holdings
  const quoted = live.filter((h) => h.quote?.price != null)
  const trading = quoted.filter(isTrading)
  const total = positionsValue ?? live.reduce((sum, h) => sum + (h.market_value ?? 0), 0)

  // One holding in session used to mark the whole panel "Live" — gold
  // futures at 21:00 ET made five closed equities read as moving. Live is
  // per row now; the header only summarises.
  const liveSummary =
    quoted.length === 0 ? null : trading.length === 0 ? (
      <LiveBadge live={false} />
    ) : trading.length === quoted.length ? (
      <LiveBadge live />
    ) : (
      <LiveBadge live label={`Live: ${trading.map((h) => h.ticker).join(', ')}`} />
    )

  return (
    <Card className="mb-6" aria-labelledby="holdings-heading">
      <CardHeader
        id="holdings-heading"
        title="Holdings"
        subtitle={
          loading && holdings.length === 0
            ? undefined
            : holdings.length === 0
              ? 'Nothing tracked yet'
              : `${live.length} position${live.length === 1 ? '' : 's'} · ${formatMoney(total)}`
        }
        action={
          liveSummary && (
            <>
              {liveSummary}
              <InfoTip label="live prices" align="end">
                Values and day changes come from Yahoo when you refresh. A dot marks a ticker
                whose market is in its regular session right now; the rest show their last close.
                Live prices change what a position is worth, never when it exits.
              </InfoTip>
            </>
          )
        }
      />

      {loading && holdings.length === 0 ? (
        <div className="px-5 py-4 space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-7 w-full" />
          ))}
        </div>
      ) : error ? (
        <PanelError message={error} onRetry={onRetry} />
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={<Briefcase size={24} strokeWidth={1.5} />}
          title="No holdings yet"
          hint="Add what you own below to have its exit watched. Shares for a stock or ETF, troy ounces for GC=F."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] tnum">
            <caption className="sr-only">Your holdings, exits first</caption>
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="py-2 pl-5 font-normal text-left">Ticker</th>
                <th scope="col" className="py-2 font-normal text-right hidden sm:table-cell">Amount</th>
                <th scope="col" className="py-2 pl-2 sm:pl-4 font-normal text-right">Value</th>
                <th scope="col" className="py-2 pl-4 font-normal text-right hidden md:table-cell">Today</th>
                <th
                  scope="col"
                  aria-sort={byExit ? 'ascending' : undefined}
                  className="py-2 pl-2 sm:pl-4 font-normal text-right"
                >
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setByExit((v) => !v)}
                      aria-label={byExit ? 'To exit, sorted closest first. Sort exits first instead' : 'To exit: sort closest first'}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-sm cursor-pointer hover:text-foreground',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        byExit && 'text-foreground font-medium',
                      )}
                    >
                      <span className="whitespace-nowrap">To exit</span>
                      {byExit ? (
                        <ArrowUp size={11} aria-hidden="true" />
                      ) : (
                        // A faint cue that the column sorts, before it's used.
                        <ArrowUpDown size={11} aria-hidden="true" className="opacity-50" />
                      )}
                    </button>
                    <InfoTip label="distance to exit" align="end">
                      How far the last close sits above the 20-day low, in ATRs (one day's typical
                      move), with the percentage beneath. A close below that level is an exit
                      signal: sell at the next open.
                    </InfoTip>
                  </span>
                </th>
                <th scope="col" className="py-2 pr-2 sm:pr-5 font-normal">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((h) =>
                queued?.ticker === h.ticker ? (
                  <QueuedRow key={h.ticker} holding={h} action={queued} onUndo={onUndo} />
                ) : (
                  <HoldingRow
                    key={h.ticker}
                    holding={h}
                    busy={busyTicker === h.ticker}
                    error={rowErrors[h.ticker] ?? null}
                    onSell={onSell}
                    onDelete={onDelete}
                    onUpdateShares={onUpdateShares}
                    onSelectTicker={onSelectTicker}
                    cashSet={cashSet}
                    onSetCash={onSetCash}
                  />
                ),
              )}
            </tbody>
          </table>
        </div>
      )}

      <AddHoldingForm
        onAdd={onAdd}
        error={addError}
        universe={universe}
        cash={cash}
        cashSet={cashSet}
        onSetCash={onSetCash}
      />
    </Card>
  )
}
