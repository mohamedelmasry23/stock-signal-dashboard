import { useEffect, useId, useRef, useState } from 'react'
import { formatAmount, formatMoney, unitFor } from '../lib/format'
import { Button, Input, cn } from './ui'

/*
 * Recording a trade, in the two directions it happens.
 *
 * Both forms move cash in the same step as the holding, because equity is
 * holdings + cash: a buy recorded without spending cash inflated equity by
 * the whole purchase, a sale recorded as a deletion lost the proceeds, and
 * every suggested size downstream was computed from the wrong number.
 */

function parsePositive(raw: string): number | null | 'invalid' {
  const t = raw.trim().replace(/[$,]/g, '')
  if (t === '') return null
  const v = Number(t)
  return Number.isNaN(v) || v < 0 ? 'invalid' : v
}

function decimals(v: number): string {
  return String(+v.toFixed(v < 1 ? 4 : 2))
}

/**
 * Amount and price for a buy, pre-filled with the suggested size and the last
 * close, and whether to pay for it from cash. Paying is on by default when
 * cash covers it and unavailable when it doesn't — the form says which.
 */
export function RecordBuyForm({
  ticker,
  suggested,
  price,
  cash,
  cashSet = true,
  priceHint,
  onSetCash,
  busy,
  onSave,
  onCancel,
  className,
}: {
  ticker: string
  suggested: number | null
  /** Last close: a placeholder for the fill, which is the next open. */
  price: number | null
  cash: number | null
  /** False when nobody has entered a balance: $0 then means "unknown". */
  cashSet?: boolean
  /** Says where the pre-filled price came from and what to enter instead;
   *  depends on whether the open it was meant for has happened yet. */
  priceHint: string
  /** Opens the cash editor without losing this form, for a buy cash can't
   *  cover yet. Omitted where there's no account editor on screen. */
  onSetCash?: () => void
  busy: boolean
  onSave: (amount: number | null, paidFromCash: number | null) => void
  onCancel: () => void
  className?: string
}) {
  const [amountDraft, setAmountDraft] = useState(suggested == null ? '' : decimals(suggested))
  const [priceDraft, setPriceDraft] = useState(price == null ? '' : decimals(price))
  const [payTouched, setPayTouched] = useState(false)
  const [pay, setPay] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const first = useRef<HTMLInputElement>(null)
  const id = useId()
  const unit = unitFor(ticker)

  useEffect(() => {
    first.current?.select()
  }, [])

  const amount = parsePositive(amountDraft)
  const fill = parsePositive(priceDraft)
  const cost = typeof amount === 'number' && typeof fill === 'number' ? amount * fill : null
  const affordable = cost != null && cash != null && cost <= cash + 0.005
  // Default the checkbox from affordability until the user touches it.
  const paying = affordable && (payTouched ? pay : true)

  function submit() {
    if (amount === 'invalid') return setError('Enter an amount of 0 or more, or leave it empty.')
    if (fill === 'invalid') return setError('Enter a price above 0.')
    if (paying && cost == null) return setError('Enter the amount and the price to pay from cash.')
    onSave(amount, paying && cost != null ? Math.round(cost * 100) / 100 : null)
  }

  return (
    <form
      aria-label={`Record buy: ${ticker}`}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
      className={cn('flex flex-wrap items-end gap-x-4 gap-y-3 text-xs', className)}
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">Amount{unit ? ` (${unit === 'oz' ? 'troy oz' : 'shares'})` : ''}</span>
        <Input
          ref={first}
          value={amountDraft}
          onChange={(e) => {
            setAmountDraft(e.target.value)
            setError(null)
          }}
          inputMode="decimal"
          aria-invalid={amount === 'invalid' ? true : undefined}
          className="w-28 text-right tnum"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">Price paid</span>
        <Input
          value={priceDraft}
          onChange={(e) => {
            setPriceDraft(e.target.value)
            setError(null)
          }}
          inputMode="decimal"
          aria-describedby={`${id}-price-hint`}
          aria-invalid={fill === 'invalid' ? true : undefined}
          className="w-28 text-right tnum"
        />
      </label>
      <div className="flex flex-col gap-1 min-w-48">
        <span className="text-muted-foreground tnum">
          Cost <span className="font-semibold text-foreground text-[13px]">{formatMoney(cost, 2)}</span>
        </span>
        <label
          className={cn(
            'flex items-center gap-2 tnum pointer-coarse:min-h-11',
            affordable ? 'cursor-pointer' : 'text-muted-foreground',
          )}
        >
          <input
            type="checkbox"
            checked={paying}
            disabled={!affordable}
            onChange={(e) => {
              setPayTouched(true)
              setPay(e.target.checked)
            }}
            className="size-3.5"
          />
          {affordable
            ? `Pay from cash (${formatMoney(cash)} available)`
            : cash == null
              ? 'Cash unknown'
              : !cashSet
                ? "Cash isn't set; cash won't change"
                : `Cash ${formatMoney(cash)} can't cover it; cash won't change`}
        </label>
        {!affordable && cost != null && onSetCash && (
          // Recording an unaffordable buy without touching cash inflates
          // equity by the whole purchase; offer the fix in place.
          <Button variant="ghost" onClick={onSetCash} className="self-start px-2 py-1">
            {cashSet ? 'Add cash first' : 'Set cash first'}
          </Button>
        )}
      </div>
      <div className="flex items-center gap-1.5 ml-auto">
        <Button type="submit" disabled={busy}>
          Record buy
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p id={`${id}-price-hint`} className="basis-full text-muted-foreground">
        {priceHint}
      </p>
      {error && (
        <p role="alert" className="basis-full text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

/**
 * A sale: the fill price, the proceeds, and whether they go to cash.
 * Distinct from deleting a holding, which is for removing a mistake.
 */
export function RecordSaleForm({
  ticker,
  amount,
  price,
  priceHint,
  cashSet = true,
  onSetCash,
  busy,
  onConfirm,
  onCancel,
  className,
}: {
  ticker: string
  amount: number | null
  /** Live price if there is one, else the last close. */
  price: number | null
  /** False when nobody has entered a balance. Proceeds then default to NOT
   *  going to cash: they'd silently become the whole cash record. */
  cashSet?: boolean
  onSetCash?: () => void
  /** Where the pre-filled price came from (see salePriceHint). */
  priceHint: string
  busy: boolean
  /** `amount` is null when the whole position was sold. */
  onConfirm: (price: number | null, toCash: boolean, amount: number | null) => void
  onCancel: () => void
  className?: string
}) {
  const [priceDraft, setPriceDraft] = useState(price == null ? '' : decimals(price))
  // Defaults to the whole position; less records a partial sale.
  const [amountDraft, setAmountDraft] = useState(amount == null ? '' : String(amount))
  const [toCash, setToCash] = useState(amount != null && cashSet)
  const [error, setError] = useState<string | null>(null)
  const first = useRef<HTMLInputElement>(null)
  const unit = unitFor(ticker)

  useEffect(() => {
    first.current?.select()
  }, [])

  const fill = parsePositive(priceDraft)
  const sold = amount == null ? null : parsePositive(amountDraft)
  const proceeds = typeof sold === 'number' && typeof fill === 'number' ? sold * fill : null
  const partial = amount != null && typeof sold === 'number' && sold < amount - 1e-9

  function submit() {
    if (fill === 'invalid' || fill === 0) return setError('Enter the price you sold at, above 0.')
    if (amount != null && (sold === 'invalid' || sold == null || sold === 0)) {
      return setError('Enter how much you sold, more than 0.')
    }
    if (amount != null && typeof sold === 'number' && sold > amount + 1e-9) {
      return setError(`That's more than the ${formatAmount(amount, ticker)} recorded as held.`)
    }
    if (toCash && fill == null) return setError('Enter the sale price to add the proceeds to cash.')
    onConfirm(typeof fill === 'number' ? fill : null, toCash, partial ? (sold as number) : null)
  }

  return (
    <form
      aria-label={`Record sale: ${ticker}`}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
      className={cn('flex flex-wrap items-end gap-x-4 gap-y-3 text-xs', className)}
    >
      {amount == null ? (
        <span className="flex flex-col gap-1">
          <span className="text-muted-foreground">Sold</span>
          <span className="h-8 pointer-coarse:h-11 inline-flex items-center text-[13px] font-medium tnum">
            the whole position (amount not recorded)
          </span>
        </span>
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">
            Sold{unit ? ` (${unit === 'oz' ? 'troy oz' : 'shares'})` : ''}, of {formatAmount(amount, ticker)}
          </span>
          <Input
            value={amountDraft}
            onChange={(e) => {
              setAmountDraft(e.target.value)
              setError(null)
            }}
            inputMode="decimal"
            aria-invalid={sold === 'invalid' ? true : undefined}
            className="w-28 text-right tnum"
          />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">At</span>
        <Input
          ref={first}
          value={priceDraft}
          onChange={(e) => {
            setPriceDraft(e.target.value)
            setError(null)
          }}
          inputMode="decimal"
          aria-invalid={fill === 'invalid' ? true : undefined}
          className="w-28 text-right tnum"
        />
      </label>
      <div className="flex flex-col gap-1 min-w-48">
        <span className="text-muted-foreground tnum">
          Proceeds <span className="font-semibold text-foreground text-[13px]">{formatMoney(proceeds, 2)}</span>
        </span>
        <label
          className={cn(
            'flex items-center gap-2 pointer-coarse:min-h-11',
            amount != null ? 'cursor-pointer' : 'text-muted-foreground',
          )}
        >
          <input
            type="checkbox"
            checked={toCash}
            disabled={amount == null}
            onChange={(e) => setToCash(e.target.checked)}
            className="size-3.5"
          />
          {amount == null
            ? "No amount recorded, so cash won't change"
            : cashSet
              ? 'Add the proceeds to cash'
              : `Cash isn't set; this would start it at ${formatMoney(proceeds, 2)}`}
        </label>
        {amount != null && !cashSet && onSetCash && (
          <Button variant="ghost" onClick={onSetCash} className="self-start px-2 py-1">
            Set cash first
          </Button>
        )}
      </div>
      <div className="flex items-center gap-1.5 ml-auto">
        <Button type="submit" disabled={busy}>
          Record sale
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="basis-full text-muted-foreground">{priceHint}</p>
      {error && (
        <p role="alert" className="basis-full text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
