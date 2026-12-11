import { Pencil } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Account, AccountPatch, EquitySource } from '../lib/api'
import { formatMoney } from '../lib/format'
import { Button, InfoTip, Input, Skeleton, cn } from './ui'

const sourceLabel: Record<EquitySource, string> = {
  derived: 'holdings + cash',
  override: 'set by hand',
  default: 'placeholder',
}

const sourceHint: Record<EquitySource, string> = {
  derived:
    'Market value of your holdings plus your cash balance. Updates as soon as you add or change a holding — no pipeline run needed.',
  override:
    'You set this figure explicitly. Clear the override to go back to deriving equity from holdings + cash.',
  default:
    'No holdings valued and no cash set, so sizing falls back to a $100k placeholder. Add holdings or a cash balance to size against your real account.',
}

type Field = 'cash' | 'risk' | 'override'

/**
 * The account as one line: equity, cash, and the risk budget every size on
 * the page is computed from. Settings you change a few times a year used to
 * take the first full-width slot and the two biggest numbers on the page;
 * they now sit behind Edit.
 */
export function AccountPanel({
  account,
  loading,
  onUpdate,
  editCashRequest = 0,
}: {
  account: Account | null
  loading: boolean
  onUpdate: (patch: AccountPatch) => Promise<void>
  /** Bumped by "Set cash" elsewhere on the page: opens the editor and puts
   *  the cursor in the cash field. */
  editCashRequest?: number
}) {
  const [editing, setEditing] = useState(false)
  const [cashDraft, setCashDraft] = useState('')
  const [riskDraft, setRiskDraft] = useState('')
  const [overrideDraft, setOverrideDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  // A risk this far from the backtest's 1% is far more often a typo ("10"
  // for 1.0) than a decision, so it takes a second Save to keep.
  const [riskWarned, setRiskWarned] = useState<number | null>(null)
  // The values a save replaced, so it can be taken back.
  const [undo, setUndo] = useState<{ patch: AccountPatch; label: string } | null>(null)
  const formId = useId()
  const section = useRef<HTMLElement>(null)

  const focusCash = useRef(false)

  useEffect(() => {
    if (editCashRequest === 0) return
    focusCash.current = true
    setEditing(true)
  }, [editCashRequest])

  // Runs once the editor is actually in the DOM — focusing from the effect
  // above would reach for an input that hasn't rendered yet.
  useEffect(() => {
    if (!editing || !focusCash.current) return
    focusCash.current = false
    section.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    const input = document.getElementById(`${formId}-cash`) as HTMLInputElement | null
    input?.focus()
    input?.select()
  }, [editing, editCashRequest, formId])

  const serverDrafts = (a: Account | null): Record<Field, string> => ({
    cash: a?.cash_balance ? String(a.cash_balance) : '',
    risk: a ? String(+(a.risk_fraction * 100).toFixed(4)) : '',
    override: a?.equity_override != null ? String(a.equity_override) : '',
  })

  // Re-sync drafts whenever the server figure changes, so an edit made
  // elsewhere doesn't leave stale text in the inputs.
  useEffect(() => {
    if (!account) return
    const d = serverDrafts(account)
    setCashDraft(d.cash)
    setRiskDraft(d.risk)
    setOverrideDraft(d.override)
  }, [account])

  useEffect(() => {
    if (!undo) return
    const t = window.setTimeout(() => setUndo(null), 10_000)
    return () => window.clearTimeout(t)
  }, [undo])

  const drafts: Record<Field, string> = { cash: cashDraft, risk: riskDraft, override: overrideDraft }
  const current = serverDrafts(account)
  const dirty = (f: Field) => drafts[f].trim() !== current[f]
  const anyDirty = dirty('cash') || dirty('risk') || dirty('override')

  function revert() {
    setCashDraft(current.cash)
    setRiskDraft(current.risk)
    setOverrideDraft(current.override)
    setErrors({})
    setRiskWarned(null)
  }

  /**
   * Saves only on Enter or Save — never on blur, where tabbing past a
   * half-typed figure used to re-size every order on the page.
   */
  async function saveAll() {
    if (!account || !anyDirty) return
    const next: Partial<Record<Field, string>> = {}
    const patch: AccountPatch = {}
    const previous: AccountPatch = {}

    if (dirty('cash')) {
      const raw = cashDraft.trim().replace(/[$,]/g, '')
      const v = raw === '' ? 0 : Number(raw)
      if (Number.isNaN(v)) next.cash = 'Enter a dollar amount, like 2500.'
      else if (v < 0) next.cash = "Cash can't be negative."
      else {
        patch.cash_balance = v
        previous.cash_balance = account.cash_balance
      }
    }
    if (dirty('risk')) {
      const pct = Number(riskDraft.trim().replace('%', ''))
      if (Number.isNaN(pct) || pct <= 0 || pct > 100) next.risk = 'Risk must be more than 0% and at most 100%.'
      else if (pct > 5 && riskWarned !== pct) {
        setRiskWarned(pct)
        next.risk = `${pct}% per position is ${Math.round(pct)} times the backtest's 1%. Press Save again to keep it.`
      } else {
        patch.risk_fraction = pct / 100
        previous.risk_fraction = account.risk_fraction
      }
    }
    if (dirty('override')) {
      const raw = overrideDraft.trim().replace(/[$,]/g, '')
      if (raw === '') {
        // Empty clears the override: an explicit null is the only way
        // back to the derived figure.
        patch.equity_override = null
        previous.equity_override = account.equity_override
      } else {
        const v = Number(raw)
        if (Number.isNaN(v) || v <= 0) next.override = 'Enter a positive dollar amount, or leave it empty.'
        else {
          patch.equity_override = v
          previous.equity_override = account.equity_override
        }
      }
    }

    setErrors(next)
    if (Object.keys(next).length > 0 || Object.keys(patch).length === 0) return

    setSaving(true)
    try {
      await onUpdate(patch)
      setRiskWarned(null)
      const label = [
        patch.cash_balance !== undefined && 'cash',
        patch.risk_fraction !== undefined && 'risk',
        patch.equity_override !== undefined && 'equity override',
      ]
        .filter(Boolean)
        .join(', ')
      setUndo({ patch: previous, label })
    } catch (e) {
      setErrors({ cash: e instanceof Error ? e.message : 'Could not save.' })
    } finally {
      setSaving(false)
    }
  }

  async function takeBack() {
    if (!undo) return
    const { patch } = undo
    setUndo(null)
    setSaving(true)
    try {
      await onUpdate(patch)
    } catch (e) {
      setErrors({ cash: e instanceof Error ? e.message : 'Could not undo.' })
    } finally {
      setSaving(false)
    }
  }

  if (loading && !account) {
    return <Skeleton className="h-11 w-full mb-6" />
  }
  if (!account) return null

  const field = (
    name: Field,
    label: string,
    value: string,
    set: (v: string) => void,
    extra: { placeholder?: string; width: string; hint?: string },
  ) => {
    const errorId = `${formId}-${name}-error`
    return (
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">{label}</span>
          <Input
            id={`${formId}-${name}`}
            value={value}
            onChange={(e) => {
              set(e.target.value)
              setErrors((prev) => ({ ...prev, [name]: undefined }))
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveAll()
              if (e.key === 'Escape') {
                e.stopPropagation()
                revert()
              }
            }}
            disabled={saving}
            inputMode="decimal"
            placeholder={extra.placeholder}
            // A question (the risk check) isn't an invalid value.
            aria-invalid={errors[name] && !(name === 'risk' && riskWarned != null) ? true : undefined}
            aria-describedby={errors[name] ? errorId : undefined}
            className={cn(extra.width, 'tnum')}
          />
        </label>
        {errors[name] ? (
          <span
            id={errorId}
            role="alert"
            // The risk check is a question, not a failure.
            className={cn('text-xs', name === 'risk' && riskWarned != null ? 'text-foreground' : 'text-destructive')}
          >
            {errors[name]}
          </span>
        ) : extra.hint ? (
          <span className="text-xs text-muted-foreground">{extra.hint}</span>
        ) : null}
      </div>
    )
  }

  return (
    <section ref={section} aria-label="Account" className="mb-6 scroll-mt-4 rounded-lg border border-border bg-card px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] tnum">
        <span className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Equity</span>
          <span
            className={cn(
              'font-semibold',
              account.equity_source === 'default' && 'text-muted-foreground',
            )}
          >
            {formatMoney(account.equity)}
          </span>
          {/* "holdings + cash" with no cash entered claimed an input that
              isn't there; say what the figure actually is. */}
          <span className="text-xs text-muted-foreground">
            ({account.equity_source === 'derived' && !account.cash_set
              ? "holdings only; cash not set"
              : sourceLabel[account.equity_source]})
          </span>
          <InfoTip label="equity">
            {account.equity_source === 'derived' && !account.cash_set
              ? 'Market value of your holdings only: no cash balance has been entered, so none is counted. Sizes and the risk per position grow once you set your cash.'
              : sourceHint[account.equity_source]}
          </InfoTip>
        </span>
        <span>
          <span className="text-muted-foreground">Cash </span>
          {account.cash_set ? (
            <span className="font-semibold">{formatMoney(account.cash_balance)}</span>
          ) : (
            // Nobody has entered a balance: say so instead of a confident
            // $0 that every size and cash check would quietly rely on.
            <button
              type="button"
              onClick={() => {
                focusCash.current = true
                setEditing(true)
              }}
              className="rounded-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              not set
            </button>
          )}
        </span>
        <span>
          <span className="text-muted-foreground">Risk </span>
          <span className="font-semibold">{+(account.risk_fraction * 100).toFixed(2)}%</span>
          <span className="text-muted-foreground"> = </span>
          <span className="font-semibold">{formatMoney(account.risk_dollars)}</span>
          <span className="text-muted-foreground"> per position</span>
        </span>
        {account.unvalued_holdings > 0 && (
          <span className="text-xs text-destructive">
            {account.unvalued_holdings} holding{account.unvalued_holdings === 1 ? ' has' : 's have'} no
            amount and {account.unvalued_holdings === 1 ? "isn't" : "aren't"} counted
          </span>
        )}
        {undo && (
          <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
            Saved {undo.label}.
            <Button variant="ghost" onClick={() => void takeBack()} disabled={saving} className="px-2">
              Undo
            </Button>
          </span>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            // Closing with unsaved edits discards them rather than leaving
            // invisible drafts behind.
            if (editing && anyDirty) revert()
            setEditing((e) => !e)
          }}
          aria-expanded={editing}
          aria-controls={formId}
          className="ml-auto px-2"
        >
          <Pencil size={12} aria-hidden="true" />
          {!editing ? 'Edit' : anyDirty ? 'Cancel' : 'Done'}
        </Button>
      </div>

      {editing && (
        <div
          id={formId}
          className="flex flex-wrap items-start gap-x-6 gap-y-3 mt-3 pt-3 border-t border-border"
        >
          {field('cash', 'Cash', cashDraft, setCashDraft, { placeholder: '0', width: 'w-28' })}
          {field('risk', 'Risk % per position', riskDraft, setRiskDraft, { width: 'w-20' })}
          {field('override', 'Equity override', overrideDraft, setOverrideDraft, {
            placeholder: 'from holdings',
            width: 'w-32',
            hint: 'Leave empty to use holdings + cash.',
          })}
          {anyDirty && (
            <div className="flex items-center gap-2 self-start">
              <Button onClick={() => void saveAll()} disabled={saving}>
                Save
              </Button>
              <span className="text-xs text-muted-foreground">Enter saves · Esc reverts</span>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
