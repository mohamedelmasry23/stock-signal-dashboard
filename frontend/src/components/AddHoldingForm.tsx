import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { formatMoney } from '../lib/format'
import { Button, Input, cn } from './ui'

/**
 * Add a holding: either something already owned (cash untouched), or a buy
 * just made (paid from cash, like Record buy). `id="add-ticker"` is what the
 * `/` shortcut focuses.
 *
 * The "bought it" mode exists because Record buy only lives on tonight's
 * breakout rows and on ticker pages; on a night with no breakouts, this
 * morning's fill from yesterday's list had nowhere to be recorded with cash
 * moving.
 */
export function AddHoldingForm({
  onAdd,
  error,
  universe,
  cash,
  cashSet = true,
  onSetCash,
}: {
  onAdd: (ticker: string, shares: number | null, paidFromCash?: number | null) => Promise<void>
  error: string | null
  universe: string[]
  cash: number | null
  /** False when nobody has entered a balance: $0 then means "unknown". */
  cashSet?: boolean
  /** Opens the cash editor in the Account strip. */
  onSetCash?: () => void
}) {
  const listId = useId()
  // Set when the typed ticker isn't in the scan list: the next submit of
  // the same ticker means "yes, add it anyway".
  const [unknownOk, setUnknownOk] = useState<string | null>(null)
  const [ticker, setTicker] = useState('')
  const [amount, setAmount] = useState('')
  const [bought, setBought] = useState(false)
  const [price, setPrice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [invalid, setInvalid] = useState<string | null>(null)

  const amountNum = amount.trim() === '' ? null : Number(amount)
  const priceNum = price.trim() === '' ? null : Number(price.replace(/[$,]/g, ''))
  const cost =
    bought && amountNum != null && priceNum != null && !Number.isNaN(amountNum) && !Number.isNaN(priceNum)
      ? amountNum * priceNum
      : null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const t = ticker.trim().toUpperCase()
    if (!t || submitting) return

    if (amountNum !== null && (Number.isNaN(amountNum) || amountNum < 0)) {
      setInvalid('Enter an amount of 0 or more, or leave it empty.')
      return
    }
    if (bought) {
      if (amountNum == null || amountNum <= 0) return setInvalid('Enter how much you bought.')
      if (priceNum == null || Number.isNaN(priceNum) || priceNum <= 0) {
        return setInvalid('Enter the price you paid, above 0.')
      }
      if (cash != null && cost != null && cost > cash + 0.005) {
        return setInvalid(
          cashSet
            ? `That's ${formatMoney(cost, 2)} but cash is ${formatMoney(cash, 2)}. Add cash first, or untick "I just bought it" to record it without touching cash.`
            : `That's ${formatMoney(cost, 2)}, and cash isn't set yet. Set your cash first, or untick "I just bought it" to record it without touching cash.`,
        )
      }
    }
    // A typo used to become a permanent "no signal yet" row. Ask once.
    if (universe.length > 0 && !universe.includes(t) && unknownOk !== t) {
      setUnknownOk(t)
      setInvalid(null)
      return
    }
    setInvalid(null)

    setSubmitting(true)
    try {
      await onAdd(t, amountNum, bought && cost != null ? Math.round(cost * 100) / 100 : null)
      // Only clear on success, so a rejected ticker (duplicate, typo) stays
      // in the field to be corrected rather than vanishing.
      setTicker('')
      setAmount('')
      setPrice('')
      setUnknownOk(null)
    } catch {
      // onAdd rethrows purely to skip the clear above; the message is already
      // on screen via the `error` prop.
    } finally {
      setSubmitting(false)
    }
  }

  const message = invalid ?? error
  // A question, not an error: shown in the normal text colour.
  const unknownTicker = !message && unknownOk != null && unknownOk === ticker.trim().toUpperCase()

  return (
    <div className="px-5 py-3 border-t border-border">
      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap items-center gap-2"
        aria-label={bought ? 'Record a buy you just made' : 'Add something you already own'}
      >
        {/* The mode comes first: it decides which fields follow and what the
            button does, so it shouldn't sit after the button it changes. */}
        <label
          className={cn(
            'flex items-center gap-2 text-xs cursor-pointer pointer-coarse:min-h-11',
            !bought && 'text-muted-foreground',
          )}
        >
          <input
            type="checkbox"
            checked={bought}
            onChange={(e) => {
              setBought(e.target.checked)
              setInvalid(null)
            }}
            className="size-3.5"
          />
          I just bought it: pay from cash
        </label>
        <Input
          id="add-ticker"
          value={ticker}
          onChange={(e) => {
            setTicker(e.target.value)
            setInvalid(null)
          }}
          list={universe.length > 0 ? listId : undefined}
          placeholder="Ticker, e.g. GLD"
          aria-label="Ticker symbol"
          aria-keyshortcuts="/"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          // uppercase the typed value, but not the placeholder
          className="w-36 font-mono uppercase placeholder:normal-case placeholder:font-sans"
        />
        {universe.length > 0 && (
          <datalist id={listId}>
            {universe.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        )}
        <Input
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            setInvalid(null)
          }}
          placeholder="Amount (shares or oz)"
          aria-label="Amount, in shares or troy ounces"
          inputMode="decimal"
          className="w-44 tnum"
        />
        {bought && (
          <Input
            value={price}
            onChange={(e) => {
              setPrice(e.target.value)
              setInvalid(null)
            }}
            placeholder="Price paid"
            aria-label="Price paid per share or ounce"
            inputMode="decimal"
            className="w-28 tnum"
          />
        )}
        <Button type="submit" variant="secondary" disabled={!ticker.trim() || submitting}>
          <Plus size={13} aria-hidden="true" />
          {bought ? 'Record buy' : 'Add to holdings'}
        </Button>
        {unknownTicker && (
          <span role="status" className="basis-full text-xs">
            <span className="font-medium">{unknownOk} isn't in the scan list.</span>{' '}
            <span className="text-muted-foreground">
              Check the spelling. If it's a real Yahoo symbol it still gets a signal on the next run;
              press the button again to add it.
            </span>
          </span>
        )}
        {!message && !unknownTicker && (
          // Says which kind of add this is before it moves (or doesn't move)
          // cash.
          <span className="basis-full text-xs text-muted-foreground tnum">
            {bought
              ? cost != null
                ? `Takes ${formatMoney(cost, 2)} out of cash${
                    !cashSet ? " (cash isn't set yet)" : cash != null ? ` (${formatMoney(cash, 2)} now)` : ''
                  }.`
                : 'Enter the amount and price; the cost comes out of cash.'
              : "For something you already own; cash doesn't change."}
          </span>
        )}
        {message && (
          <span role="alert" className="basis-full text-xs text-destructive">
            {message}
          </span>
        )}
        {invalid && bought && cost != null && cash != null && cost > cash + 0.005 && onSetCash && (
          <Button variant="ghost" onClick={onSetCash} className="px-2 py-1 -mt-1">
            {cashSet ? 'Add cash' : 'Set cash'}
          </Button>
        )}
      </form>
    </div>
  )
}
