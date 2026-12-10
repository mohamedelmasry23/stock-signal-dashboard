import { Check, Pencil } from 'lucide-react'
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
  const [saved, setSaved] = useState<Field | null>(null)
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

  // Re-sync drafts whenever the server figure changes, so an edit made
  // elsewhere doesn't leave stale text in the inputs.
  useEffect(() => {
    if (!account) return
    setCashDraft(account.cash_balance ? String(account.cash_balance) : '')
    setRiskDraft(String(+(account.risk_fraction * 100).toFixed(4)))
    setOverrideDraft(account.equity_override != null ? String(account.equity_override) : '')
  }, [account])

  useEffect(() => {
    if (!saved) return
    const t = window.setTimeout(() => setSaved(null), 2500)
    return () => window.clearTimeout(t)
  }, [saved])

  async function save(field: Field, patch: AccountPatch) {
    setSaving(true)
    setErrors((e) => ({ ...e, [field]: undefined }))
    try {
      await onUpdate(patch)
      setSaved(field)
    } catch (e) {
      setErrors((prev) => ({ ...prev, [field]: e instanceof Error ? e.message : 'Could not save.' }))
    } finally {
      setSaving(false)
    }
  }

  function fail(field: Field, message: string) {
    setErrors((e) => ({ ...e, [field]: message }))
  }

  function commitCash() {
    const raw = cashDraft.trim().replace(/[$,]/g, '')
    const v = raw === '' ? 0 : Number(raw)
    if (Number.isNaN(v)) return fail('cash', 'Enter a dollar amount, like 2500.')
    if (v < 0) return fail('cash', "Cash can't be negative.")
    setErrors((e) => ({ ...e, cash: undefined }))
    if (v !== account?.cash_balance) void save('cash', { cash_balance: v })
  }

  function commitRisk() {
    const pct = Number(riskDraft.trim().replace('%', ''))
    if (Number.isNaN(pct) || pct <= 0 || pct > 100) {
      return fail('risk', 'Risk must be more than 0% and at most 100%.')
    }
    setErrors((e) => ({ ...e, risk: undefined }))
    const frac = pct / 100
    if (Math.abs(frac - (account?.risk_fraction ?? 0)) > 1e-9) void save('risk', { risk_fraction: frac })
  }

  function commitOverride() {
    const raw = overrideDraft.trim().replace(/[$,]/g, '')
    // Empty clears the override — sent as an explicit null, which is the
    // only way to return equity to the derived figure.
    if (raw === '') {
      setErrors((e) => ({ ...e, override: undefined }))
      if (account?.equity_override != null) void save('override', { equity_override: null })
      return
    }
    const v = Number(raw)
    if (Number.isNaN(v) || v <= 0) return fail('override', 'Enter a positive dollar amount, or leave it empty.')
    setErrors((e) => ({ ...e, override: undefined }))
    if (v !== account?.equity_override) void save('override', { equity_override: v })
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
    commit: () => void,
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
            onChange={(e) => set(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            disabled={saving}
            inputMode="decimal"
            placeholder={extra.placeholder}
            aria-invalid={errors[name] ? true : undefined}
            aria-describedby={errors[name] ? errorId : undefined}
            className={cn(extra.width, 'tnum')}
          />
          <span aria-live="polite" className="inline-flex w-4">
            {saved === name && <Check size={14} className="text-positive" aria-label="Saved" />}
          </span>
        </label>
        {errors[name] ? (
          <span id={errorId} role="alert" className="text-xs text-destructive">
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
          <span className="text-xs text-muted-foreground">({sourceLabel[account.equity_source]})</span>
          <InfoTip label="equity">{sourceHint[account.equity_source]}</InfoTip>
        </span>
        <span>
          <span className="text-muted-foreground">Cash </span>
          <span className="font-semibold">{formatMoney(account.cash_balance)}</span>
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
        <Button
          variant="ghost"
          onClick={() => setEditing((e) => !e)}
          aria-expanded={editing}
          aria-controls={formId}
          className="ml-auto px-2"
        >
          <Pencil size={12} aria-hidden="true" />
          {editing ? 'Done' : 'Edit'}
        </Button>
      </div>

      {editing && (
        <div
          id={formId}
          className="flex flex-wrap items-start gap-x-6 gap-y-3 mt-3 pt-3 border-t border-border"
        >
          {field('cash', 'Cash', cashDraft, setCashDraft, commitCash, { placeholder: '0', width: 'w-28' })}
          {field('risk', 'Risk % per position', riskDraft, setRiskDraft, commitRisk, { width: 'w-20' })}
          {field('override', 'Equity override', overrideDraft, setOverrideDraft, commitOverride, {
            placeholder: 'from holdings',
            width: 'w-32',
            hint: 'Leave empty to use holdings + cash.',
          })}
        </div>
      )}
    </section>
  )
}
