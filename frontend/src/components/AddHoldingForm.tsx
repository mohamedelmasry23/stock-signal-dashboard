import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { Button, Input } from './ui'

/**
 * Track something you already own. `id="add-ticker"` is what the `/`
 * shortcut focuses.
 */
export function AddHoldingForm({
  onAdd,
  error,
  universe,
}: {
  onAdd: (ticker: string, shares: number | null) => Promise<void>
  error: string | null
  universe: string[]
}) {
  const listId = useId()
  // Set when the typed ticker isn't in the scan list: the next submit of
  // the same ticker means "yes, add it anyway".
  const [unknownOk, setUnknownOk] = useState<string | null>(null)
  const [ticker, setTicker] = useState('')
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [invalid, setInvalid] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const t = ticker.trim().toUpperCase()
    if (!t || submitting) return

    const parsed = amount.trim() === '' ? null : Number(amount)
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 0)) {
      setInvalid('Enter an amount of 0 or more, or leave it empty.')
      return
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
      await onAdd(t, parsed)
      // Only clear on success, so a rejected ticker (duplicate, typo) stays
      // in the field to be corrected rather than vanishing.
      setTicker('')
      setAmount('')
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
      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2" aria-label="Add something you already own">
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
          aria-label="Amount held, in shares or troy ounces"
          inputMode="decimal"
          aria-invalid={invalid ? true : undefined}
          className="w-44 tnum"
        />
        <Button type="submit" variant="secondary" disabled={!ticker.trim() || submitting}>
          <Plus size={13} aria-hidden="true" />
          Add to holdings
        </Button>
        {unknownTicker && (
          <span role="status" className="basis-full text-xs">
            <span className="font-medium">{unknownOk} isn't in the scan list.</span>{' '}
            <span className="text-muted-foreground">
              Check the spelling. If it's a real Yahoo symbol it still gets a signal on the next run;
              press Add to holdings again to add it.
            </span>
          </span>
        )}
        {!message && !unknownTicker && (
          // Two ways to add a position move cash differently; say which
          // this one is before it inflates equity.
          <span className="basis-full text-xs text-muted-foreground">
            For something you already own; cash doesn't change. To record a new purchase, use Record
            buy on its row or chart.
          </span>
        )}
        {message && (
          <span role="alert" className="text-xs text-destructive">
            {message}
          </span>
        )}
      </form>
    </div>
  )
}
