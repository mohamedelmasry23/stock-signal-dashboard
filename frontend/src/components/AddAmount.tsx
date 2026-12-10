import { useEffect, useRef, useState } from 'react'
import { unitFor } from '../lib/format'
import { Button, Input, cn } from './ui'

/**
 * The amount to record for a new holding, pre-filled with the suggested
 * size and editable before it's saved.
 *
 * Adding from a candidate used to save the ticker with no amount at all, so
 * every buy left a "not valued" row that dropped out of equity until it was
 * fixed by hand. The size is almost always the suggested one; now it's one
 * confirm instead of two edits.
 */
export function AddAmount({
  ticker,
  suggested,
  busy,
  onSave,
  onCancel,
  className,
}: {
  ticker: string
  suggested: number | null
  busy: boolean
  onSave: (amount: number | null) => void
  onCancel: () => void
  className?: string
}) {
  const [draft, setDraft] = useState(
    suggested == null ? '' : String(+suggested.toFixed(suggested < 1 ? 4 : 2)),
  )
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const unit = unitFor(ticker)

  useEffect(() => {
    input.current?.select()
  }, [])

  function submit() {
    const raw = draft.trim()
    const amount = raw === '' ? null : Number(raw)
    if (amount !== null && (Number.isNaN(amount) || amount < 0)) {
      setError('Enter an amount of 0 or more, or leave it empty.')
      return
    }
    onSave(amount)
  }

  return (
    <form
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
      className={cn('flex flex-wrap items-center justify-end gap-1.5', className)}
    >
      <label className="flex items-center gap-1.5 text-xs">
        <span className="sr-only">Amount of {ticker} to record</span>
        <Input
          ref={input}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setError(null)
          }}
          inputMode="decimal"
          aria-invalid={error ? true : undefined}
          className="w-24 text-right tnum"
        />
        {unit && <span className="text-muted-foreground">{unit}</span>}
      </label>
      <Button type="submit" disabled={busy}>
        Save
      </Button>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      {error && (
        <span role="alert" className="basis-full text-right text-xs text-destructive">
          {error}
        </span>
      )}
    </form>
  )
}
