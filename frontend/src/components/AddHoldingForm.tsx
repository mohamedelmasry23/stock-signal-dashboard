import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Button, Input } from './ui'

/**
 * Track something you already own. `id="add-ticker"` is what the `/`
 * shortcut focuses.
 */
export function AddHoldingForm({
  onAdd,
  error,
}: {
  onAdd: (ticker: string, shares: number | null) => Promise<void>
  error: string | null
}) {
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
    setInvalid(null)

    setSubmitting(true)
    try {
      await onAdd(t, parsed)
      // Only clear on success, so a rejected ticker (duplicate, typo) stays
      // in the field to be corrected rather than vanishing.
      setTicker('')
      setAmount('')
    } catch {
      // onAdd rethrows purely to skip the clear above; the message is already
      // on screen via the `error` prop.
    } finally {
      setSubmitting(false)
    }
  }

  const message = invalid ?? error

  return (
    <div className="px-5 py-3 border-t border-border">
      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2" aria-label="Add a holding">
        <Input
          id="add-ticker"
          value={ticker}
          onChange={(e) => setTicker(e.target.value)}
          placeholder="Ticker, e.g. GLD"
          aria-label="Ticker symbol"
          aria-keyshortcuts="/"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          // uppercase the typed value, but not the placeholder
          className="w-36 font-mono uppercase placeholder:normal-case placeholder:font-sans"
        />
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
        {message && (
          <span role="alert" className="text-xs text-destructive">
            {message}
          </span>
        )}
      </form>
    </div>
  )
}
