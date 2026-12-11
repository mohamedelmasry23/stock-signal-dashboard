import { AlertCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountPanel } from './components/AccountPanel'
import { BacktestPanel } from './components/BacktestPanel'
import { Header } from './components/Header'
import { HoldingsPanel } from './components/HoldingsPanel'
import { IntradayWatch } from './components/IntradayWatch'
import { OrderTicket } from './components/OrderTicket'
import { TickerDetail } from './components/TickerDetail'
import { TodayHeading } from './components/TodayHeading'
import { Button } from './components/ui'
import { formatMoney, formatShares } from './lib/format'
import { fundableCount } from './lib/orders'
import type { QueuedAction } from './lib/trades'
import { useHashRoute } from './hooks/useHashRoute'
import {
  ApiError,
  api,
  type Account,
  type AccountPatch,
  type Backtest,
  type ChartRange,
  type EntryCandidate,
  type Holding,
  type Status,
  type Watch,
  type TickerDetail as TickerDetailData,
} from './lib/api'

type Resource = 'status' | 'account' | 'holdings' | 'candidates' | 'watch' | 'backtest'

const UNDO_MS = 10_000


function message(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback
}

/** The API answered nothing at all — every panel would fail the same way,
 *  so one explanation beats six identical errors. */
function unreachable(e: unknown): boolean {
  return e instanceof ApiError && [0, 502, 503, 504].includes(e.status)
}

/**
 * The account as it will be once the queued action is sent, so the Account
 * line doesn't keep counting a holding that has visibly gone, or miss the
 * proceeds of a sale that is only waiting out its undo window.
 */
function withQueued(account: Account | null, holdings: Holding[], q: QueuedAction | null): Account | null {
  if (!account || !q) return account
  const held = holdings.find((h) => h.ticker === q.ticker)
  const full = held?.market_value ?? 0
  // A partial sale takes out only the sold share of the position's value.
  const value =
    q.whole || held?.shares == null || q.amount == null ? full : full * (q.amount / held.shares)
  const cash = account.cash_balance + (q.proceeds ?? 0) + (q.refund ?? 0)
  const positions = account.positions_value - value
  const equity = account.equity_source === 'derived' ? positions + cash : account.equity
  return {
    ...account,
    cash_balance: cash,
    positions_value: positions,
    equity,
    risk_dollars: equity * account.risk_fraction,
  }
}

function UndoToast({
  action,
  onUndo,
  onPause,
  onResume,
}: {
  action: QueuedAction
  onUndo: () => void
  onPause: () => void
  onResume: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  // Focus follows the action: the control that triggered it has gone, and
  // dropping focus to <body> would strand a keyboard user (WCAG 2.4.3).
  useEffect(() => {
    button.current?.focus()
  }, [action])

  return (
    <div
      // Pauses under the pointer, not on focus: focus is moved here on
      // purpose, and pausing on it would hold the action open indefinitely.
      onPointerEnter={onPause}
      onPointerLeave={onResume}
      className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-popover px-4 py-2.5 text-[13px] tnum shadow-[0_8px_24px_-8px_rgb(0_0_0_/_0.35)]"
    >
      {/* Present tense until it's sent: "Sold" before the request leaves
          would claim something that hasn't happened yet. */}
      <span>
        {action.kind === 'sell'
          ? action.whole || action.amount == null
            ? 'Recording the sale of'
            : `Recording the sale of ${formatShares(action.amount)}`
          : 'Deleting'}{' '}
        <span className="font-mono font-medium">{action.ticker}</span>
        {action.proceeds != null && (
          <span className="text-muted-foreground"> · {formatMoney(action.proceeds, 2)} to cash</span>
        )}
        {action.refund != null && (
          <span className="text-muted-foreground"> · {formatMoney(action.refund, 2)} back to cash</span>
        )}
        <span className="text-muted-foreground">…</span>
      </span>
      <Button ref={button} variant="secondary" onClick={onUndo}>
        Undo
      </Button>
    </div>
  )
}

/**
 * After a buy is recorded: what it did, and a way back. A buy commits at
 * once (the holding has to exist for the page to show it), so its undo
 * deletes the holding and returns the cash it paid.
 */
function BuyToast({
  buy,
  onUndo,
  onDismiss,
}: {
  buy: { ticker: string; paid: number | null }
  onUndo: () => void
  onDismiss: () => void
}) {
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused) return
    const t = window.setTimeout(onDismiss, 10_000)
    return () => window.clearTimeout(t)
  }, [paused, onDismiss, buy])

  return (
    <div
      role="status"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-popover px-4 py-2.5 text-[13px] tnum shadow-[0_8px_24px_-8px_rgb(0_0_0_/_0.35)]"
    >
      <span>
        Recorded a buy of <span className="font-mono font-medium">{buy.ticker}</span>
        {buy.paid != null && <span className="text-muted-foreground"> · {formatMoney(buy.paid, 2)} from cash</span>}
      </span>
      <Button variant="secondary" onClick={onUndo}>
        Undo
      </Button>
    </div>
  )
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-border bg-muted px-1 py-px font-mono text-[11px] text-foreground">
      {children}
    </kbd>
  )
}

export default function App() {
  const [route, navigate] = useHashRoute()

  const [status, setStatus] = useState<Status | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [backtest, setBacktest] = useState<Backtest | null>(null)
  const [watch, setWatch] = useState<Watch | null>(null)
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [candidates, setCandidates] = useState<EntryCandidate[]>([])

  // Each panel loads and fails on its own. One Promise.all used to make
  // every panel wait for the slowest call (live Yahoo quotes) and turned any
  // single failure into a blank page.
  const [pending, setPending] = useState<Set<Resource>>(
    () => new Set(['status', 'account', 'holdings', 'candidates', 'watch']),
  )
  const [errors, setErrors] = useState<Partial<Record<Resource, string>>>({})
  const [offline, setOffline] = useState<string | null>(null)

  const [addError, setAddError] = useState<string | null>(null)
  const [editCashRequest, setEditCashRequest] = useState(0)
  // When live quotes last arrived, so the header can say how current the
  // prices are — signals and prices age on different clocks.
  const [pricesAt, setPricesAt] = useState<number | null>(null)
  const [universe, setUniverse] = useState<string[]>([])
  // Single-key shortcuts can be switched off (WCAG 2.1.4): speech-input
  // users trigger them by accident. Remembered per browser.
  const [shortcutsOn, setShortcutsOn] = useState(() => {
    try {
      return localStorage.getItem('stock-dashboard-shortcuts') !== 'off'
    } catch {
      return true
    }
  })
  const toggleShortcuts = () =>
    setShortcutsOn((on) => {
      try {
        localStorage.setItem('stock-dashboard-shortcuts', on ? 'off' : 'on')
      } catch {
        /* private mode: the choice lasts this visit */
      }
      return !on
    })
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [busyTicker, setBusyTicker] = useState<string | null>(null)

  // A sale or deletion waits UNDO_MS before it's sent, so it can be taken
  // back. Closing the tab inside that window keeps the holding — the safe
  // direction to fail in. The timer pauses while the Undo control is
  // hovered (WCAG 2.2.1).
  const [queued, setQueued] = useState<QueuedAction | null>(null)
  // The buy just recorded, while its Undo is on offer.
  const [lastBuy, setLastBuy] = useState<{ ticker: string; paid: number | null } | null>(null)
  const queuedRef = useRef<QueuedAction | null>(null)
  const undoTimer = useRef<{ id: number | null; remaining: number; startedAt: number }>({
    id: null,
    remaining: UNDO_MS,
    startedAt: 0,
  })

  const [detail, setDetail] = useState<TickerDetailData | null>(null)
  const [detailRange, setDetailRange] = useState<ChartRange>('1Y')
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailRefreshing, setDetailRefreshing] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const shownTicker = useRef<string | null>(null)

  const track = useCallback(
    <T,>(key: Resource, request: Promise<T>, apply: (value: T) => void, fallback: string) => {
      setPending((p) => new Set(p).add(key))
      return request
        .then((value) => {
          apply(value)
          setErrors((e) => ({ ...e, [key]: undefined }))
          if (key === 'status') setOffline(null)
        })
        .catch((e: unknown) => {
          if (unreachable(e)) setOffline(message(e, fallback))
          setErrors((prev) => ({ ...prev, [key]: message(e, fallback) }))
        })
        .finally(() =>
          setPending((p) => {
            const next = new Set(p)
            next.delete(key)
            return next
          }),
        )
    },
    [],
  )

  const loadHoldingsAndAccount = useCallback(
    (live: boolean) =>
      Promise.all([
        track(
          'holdings',
          api.holdings(live),
          (h) => {
            setHoldings(h)
            if (live) setPricesAt(Date.now())
          },
          'Could not load holdings.',
        ),
        track('account', api.account(live), setAccount, 'Could not load the account.'),
      ]),
    [track],
  )

  const load = useCallback(
    async (isRefresh = false) => {
      const signals = [
        track('status', api.status(), setStatus, 'Could not load status.'),
        track('candidates', api.entryCandidates(10), setCandidates, 'Could not load breakouts.'),
        track('watch', api.watch(20), setWatch, 'Could not load the intraday scan.'),
      ]
      if (isRefresh) {
        await Promise.all([...signals, loadHoldingsAndAccount(true)])
      } else {
        // First paint from stored closes (milliseconds), then upgrade to
        // live quotes (seconds, from Yahoo) without blocking anything.
        await loadHoldingsAndAccount(false)
        void loadHoldingsAndAccount(true)
        await Promise.all(signals)
      }
    },
    [track, loadHoldingsAndAccount],
  )

  const loadBacktest = useCallback(
    () => track('backtest', api.backtest(), setBacktest, 'Could not load the backtest.'),
    [track],
  )

  useEffect(() => {
    void load()
    // For the add-holding field's suggestions and its typo check. Failing
    // quietly is fine: the field still works, it just can't suggest.
    api.universe().then(setUniverse, () => {})
  }, [load])

  // The backtest is research, not tonight's orders: fetched the first time
  // the Research view is opened, never on the daily page's critical path.
  const backtestRequested = useRef(false)
  useEffect(() => {
    if (route.view === 'research' && !backtestRequested.current) {
      backtestRequested.current = true
      void loadBacktest()
    }
  }, [route.view, loadBacktest])

  useEffect(() => {
    setDetailRange('1Y')
  }, [route.ticker])

  const loadDetail = useCallback(async () => {
    if (!route.ticker) return
    const ticker = route.ticker
    if (shownTicker.current === ticker) setDetailRefreshing(true)
    else setDetailLoading(true)
    shownTicker.current = ticker
    try {
      const next = await api.tickerDetail(ticker, detailRange)
      setDetail(next)
      setDetailError(null)
    } catch (e) {
      setDetailError(message(e, 'Could not load that ticker.'))
    } finally {
      setDetailLoading(false)
      setDetailRefreshing(false)
    }
  }, [route.ticker, detailRange])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])

  // Which link opened the chart, so focus can go back to it — the same
  // ticker can appear more than once on the page, hence the index.
  const opener = useRef<{ ticker: string; index: number } | null>(null)
  const openTicker = useCallback(
    (ticker: string) => {
      const links = [...document.querySelectorAll<HTMLElement>(`[data-ticker="${CSS.escape(ticker)}"]`)]
      opener.current = { ticker, index: Math.max(0, links.indexOf(document.activeElement as HTMLElement)) }
      navigate({ view: 'ticker', ticker })
    },
    [navigate],
  )

  // On every page change: name the tab, and move focus somewhere that
  // belongs to the new page instead of leaving it on a control that just
  // unmounted (WCAG 2.4.3). Returning to the dashboard puts it back on the
  // ticker that opened the chart.
  const firstRoute = useRef(true)
  useEffect(() => {
    document.title =
      route.view === 'ticker' && route.ticker
        ? `${route.ticker} · Donchian`
        : route.view === 'research'
          ? 'Research · Donchian'
          : 'Today · Donchian'
    if (firstRoute.current) {
      firstRoute.current = false
      return
    }
    const frame = requestAnimationFrame(() => {
      if (route.view === 'dashboard' && opener.current) {
        const { ticker, index } = opener.current
        const links = document.querySelectorAll<HTMLElement>(`[data-ticker="${CSS.escape(ticker)}"]`)
        const target = links[index] ?? links[0]
        if (target) {
          target.focus({ preventScroll: true })
          return
        }
      }
      const h1 = document.querySelector<HTMLElement>('main h1')
      if (h1) {
        h1.tabIndex = -1
        h1.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [route.view, route.ticker])

  // The ticker page swaps its loading placeholder for the real page, which
  // takes the focused heading with it. Put focus on the new heading — but
  // only if it fell to <body>, never away from something the user chose.
  useEffect(() => {
    if (route.view !== 'ticker' || detailLoading) return
    const active = document.activeElement
    if (active && active !== document.body) return
    const h1 = document.querySelector<HTMLElement>('main h1')
    if (h1) {
      h1.tabIndex = -1
      h1.focus({ preventScroll: true })
    }
  }, [route.view, detailLoading])
  const goTo = useCallback((view: 'dashboard' | 'research') => navigate({ view, ticker: null }), [navigate])

  const refresh = useCallback(() => {
    void load(true)
    if (route.view === 'ticker') void loadDetail()
    if (route.view === 'research') void loadBacktest()
  }, [load, loadDetail, loadBacktest, route.view])

  const addHolding = useCallback(
    async (ticker: string, shares: number | null, paidFromCash: number | null = null) => {
      // Adding back a ticker whose sale or deletion is still in its undo
      // window means "undo that": the holding was never removed on the
      // server, so a POST would only collide with it (409).
      if (queuedRef.current?.ticker === ticker) {
        cancelQueuedRef.current()
        const held = holdings.find((h) => h.ticker === ticker)
        if (held && shares != null && shares !== held.shares) {
          await api.updateShares(ticker, shares)
          await loadHoldingsAndAccount(true)
        }
        return
      }
      setBusyTicker(ticker)
      try {
        await api.addHolding(ticker, shares, paidFromCash)
        // Every buy can be taken back; one that paid from cash returns it.
        if (paidFromCash != null) setLastBuy({ ticker, paid: paidFromCash })
        await Promise.all([loadHoldingsAndAccount(true), track('candidates', api.entryCandidates(10), setCandidates, 'Could not load breakouts.')])
        if (route.ticker === ticker) void loadDetail()
      } finally {
        setBusyTicker(null)
      }
    },
    [loadHoldingsAndAccount, track, route.ticker, loadDetail, holdings],
  )

  const addFromForm = useCallback(
    async (ticker: string, shares: number | null, paidFromCash: number | null = null) => {
      setAddError(null)
      try {
        await addHolding(ticker, shares, paidFromCash)
      } catch (e) {
        setAddError(message(e, 'Could not add that ticker.'))
        throw e // tells the form not to clear its fields
      }
    },
    [addHolding],
  )

  const commit = useCallback(
    async (action: QueuedAction) => {
      const { ticker } = action
      setBusyTicker(ticker)
      try {
        if (action.kind === 'sell') await api.sellHolding(ticker, action.price, action.toCash, action.amount)
        else await api.removeHolding(ticker, action.refund != null)
        setRowErrors((e) => {
          const next = { ...e }
          delete next[ticker]
          return next
        })
      } catch (e) {
        setRowErrors((prev) => ({
          ...prev,
          [ticker]: message(e, action.kind === 'sell' ? 'Could not record the sale.' : 'Could not delete it.'),
        }))
      } finally {
        setBusyTicker(null)
        // Cash and equity moved, so every suggested size did too.
        await Promise.all([
          loadHoldingsAndAccount(true),
          track('candidates', api.entryCandidates(10), setCandidates, 'Could not load breakouts.'),
        ])
        if (route.ticker === ticker) void loadDetail()
      }
    },
    [loadHoldingsAndAccount, track, route.ticker, loadDetail],
  )

  const clearUndoTimer = () => {
    const t = undoTimer.current
    if (t.id != null) window.clearTimeout(t.id)
    t.id = null
  }

  const startUndoTimer = useCallback(
    (ms: number) => {
      clearUndoTimer()
      const t = undoTimer.current
      t.remaining = ms
      t.startedAt = Date.now()
      t.id = window.setTimeout(() => {
        const action = queuedRef.current
        queuedRef.current = null
        setQueued(null)
        t.id = null
        if (action) void commit(action)
      }, ms)
    },
    [commit],
  )

  const queue = useCallback(
    (action: QueuedAction) => {
      // One queued action at a time: a second one sends the first now.
      const prev = queuedRef.current
      clearUndoTimer()
      if (prev) void commit(prev)
      queuedRef.current = action
      setQueued(action)
      startUndoTimer(UNDO_MS)
    },
    [commit, startUndoTimer],
  )

  const cancelQueued = useCallback(() => {
    clearUndoTimer()
    queuedRef.current = null
    setQueued(null)
  }, [])
  const cancelQueuedRef = useRef(cancelQueued)
  useEffect(() => {
    cancelQueuedRef.current = cancelQueued
  }, [cancelQueued])

  const pauseUndo = useCallback(() => {
    const t = undoTimer.current
    if (t.id == null) return
    clearUndoTimer()
    t.remaining = Math.max(1000, t.remaining - (Date.now() - t.startedAt))
  }, [])

  const resumeUndo = useCallback(() => {
    if (queuedRef.current && undoTimer.current.id == null) startUndoTimer(undoTimer.current.remaining)
  }, [startUndoTimer])

  const deleteHolding = useCallback(
    (ticker: string) =>
      queue({
        kind: 'delete',
        ticker,
        price: null,
        toCash: false,
        proceeds: null,
        amount: null,
        whole: true,
        // A holding recorded as a paid buy gives its cash back when it's
        // deleted as a mistake.
        refund: holdings.find((h) => h.ticker === ticker)?.paid_from_cash ?? null,
      }),
    [queue, holdings],
  )

  const undoBuy = useCallback(async () => {
    const buy = lastBuy
    if (!buy) return
    setLastBuy(null)
    setBusyTicker(buy.ticker)
    try {
      await api.removeHolding(buy.ticker, true)
    } catch (e) {
      setRowErrors((prev) => ({ ...prev, [buy.ticker]: message(e, 'Could not undo the buy.') }))
    } finally {
      setBusyTicker(null)
      await Promise.all([
        loadHoldingsAndAccount(true),
        track('candidates', api.entryCandidates(10), setCandidates, 'Could not load breakouts.'),
      ])
      if (route.ticker === buy.ticker) void loadDetail()
    }
  }, [lastBuy, loadHoldingsAndAccount, track, route.ticker, loadDetail])
  const dismissBuy = useCallback(() => setLastBuy(null), [])

  // Closing the tab inside an undo window used to drop the sale or delete
  // silently while the toast had already announced it. Send it on the way
  // out instead; keepalive lets the request outlive the page.
  useEffect(() => {
    const flush = () => {
      const action = queuedRef.current
      if (!action) return
      queuedRef.current = null
      if (action.kind === 'sell') {
        void api.sellHolding(action.ticker, action.price, action.toCash, action.amount, true).catch(() => {})
      } else {
        void api.removeHolding(action.ticker, action.refund != null, true).catch(() => {})
      }
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  const sellHolding = useCallback(
    (ticker: string, price: number | null, toCash: boolean, amount: number | null) => {
      const held = holdings.find((h) => h.ticker === ticker)
      const sold = amount ?? held?.shares ?? null
      const whole = amount == null || held?.shares == null || amount >= held.shares - 1e-9
      const proceeds = toCash && price != null && sold != null ? sold * price : null
      // A whole-position sale needs no amount on the wire.
      queue({ kind: 'sell', ticker, price, toCash, proceeds, amount: whole ? null : amount, whole, refund: null })
    },
    [queue, holdings],
  )

  const updateAccount = useCallback(
    async (patch: AccountPatch) => {
      // Equity feeds every suggested size, so the candidates go stale the
      // moment this changes.
      const next = await api.updateAccount(patch)
      setAccount(next)
      await Promise.all([
        loadHoldingsAndAccount(true),
        track('candidates', api.entryCandidates(10), setCandidates, 'Could not load breakouts.'),
      ])
    },
    [loadHoldingsAndAccount, track],
  )

  const updateShares = useCallback(
    async (ticker: string, shares: number | null) => {
      setBusyTicker(ticker)
      try {
        await api.updateShares(ticker, shares)
        setRowErrors((e) => {
          const next = { ...e }
          delete next[ticker]
          return next
        })
        await loadHoldingsAndAccount(true)
      } catch (e) {
        setRowErrors((prev) => ({ ...prev, [ticker]: message(e, 'Could not update the amount.') }))
      } finally {
        setBusyTicker(null)
      }
    },
    [loadHoldingsAndAccount],
  )

  // Keyboard: r refresh · / add a holding · j/k step through buys · Esc back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutsOn || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return

      if (e.key === 'r') {
        e.preventDefault()
        refresh()
      } else if (e.key === 'Escape' && route.view !== 'dashboard') {
        goTo('dashboard')
      } else if (e.key === '/' && route.view === 'dashboard') {
        e.preventDefault()
        document.getElementById('add-ticker')?.focus()
      } else if ((e.key === 'j' || e.key === 'k') && route.view === 'dashboard') {
        const links = [...document.querySelectorAll<HTMLElement>('[data-nav="candidate"]')]
        if (links.length === 0) return
        e.preventDefault()
        const at = links.indexOf(document.activeElement as HTMLElement)
        const next = at === -1 ? 0 : Math.min(links.length - 1, Math.max(0, at + (e.key === 'j' ? 1 : -1)))
        links[next].focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refresh, route.view, goTo, shortcutsOn])

  // A whole sale or a delete hides the holding while it waits; a partial
  // sale leaves it held.
  const visibleHoldings =
    queued && queued.whole ? holdings.filter((h) => h.ticker !== queued.ticker) : holdings
  const shownAccount = withQueued(account, holdings, queued)
  const exits = visibleHoldings.filter((h) => h.signal?.exit_signal).length
  const refreshing = pending.size > 0 || detailRefreshing
  const firstLoad = (key: Resource) => pending.has(key)

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
        <Header
          status={status}
          loading={firstLoad('status')}
          view={route.view}
          onNavigate={goTo}
          onRefresh={refresh}
          refreshing={refreshing}
          pricesAt={pricesAt}
        />

        <main>
          {offline ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/[0.08] px-4 py-3"
            >
              <AlertCircle size={16} className="text-destructive mt-0.5 shrink-0" aria-hidden="true" />
              <div className="text-sm">
                <h1 className="font-medium">Can't reach the dashboard's API</h1>
                <p className="text-muted-foreground text-[13px] mt-0.5">{offline}</p>
                <p className="text-muted-foreground text-[13px] mt-2">
                  Start it with{' '}
                  <code className="font-mono text-xs bg-muted px-1 py-0.5 rounded">
                    python3 -m uvicorn app.main:app --port 8000
                  </code>{' '}
                  from the <code className="font-mono text-xs">backend/</code> folder, then press{' '}
                  <Kbd>r</Kbd>.
                </p>
              </div>
            </div>
          ) : route.view === 'ticker' && route.ticker ? (
            <TickerDetail
              ticker={route.ticker}
              detail={detail}
              loading={detailLoading}
              error={detailError}
              range={detailRange}
              onRangeChange={setDetailRange}
              onBack={() => goTo('dashboard')}
              cash={shownAccount?.cash_balance ?? null}
              cashSet={shownAccount?.cash_set ?? true}
              queued={queued?.ticker === route.ticker}
              onAdd={addHolding}
              onSell={sellHolding}
              onDelete={deleteHolding}
              onUndo={cancelQueued}
              busy={busyTicker === route.ticker}
            />
          ) : route.view === 'research' ? (
            <>
              <div className="mb-6">
                <h1 className="text-2xl font-semibold tracking-tight">Research</h1>
                <p className="text-[13px] text-muted-foreground mt-1 max-w-prose">
                  How the strategy behind these orders has done over a decade of history, and what
                  it would have cost to follow.
                </p>
              </div>
              <BacktestPanel
                backtest={backtest}
                loading={firstLoad('backtest') || (!backtest && !errors.backtest)}
                error={errors.backtest ?? null}
                onRetry={() => void loadBacktest()}
              />
            </>
          ) : (
            <>
              <TodayHeading
                status={status}
                exits={exits}
                breakouts={status?.breakouts_total ?? candidates.length}
                fundable={
                  shownAccount && shownAccount.equity_source !== 'default'
                    ? fundableCount(candidates, new Set(visibleHoldings.map((h) => h.ticker)), shownAccount.cash_balance)
                    : null
                }
                shown={candidates.length}
                loading={firstLoad('status') || firstLoad('candidates')}
              />
              <AccountPanel
                account={shownAccount}
                loading={firstLoad('account')}
                onUpdate={updateAccount}
                editCashRequest={editCashRequest}
              />
              <OrderTicket
                holdings={visibleHoldings}
                candidates={candidates}
                account={shownAccount}
                asOf={status?.signals_as_of ?? null}
                breakoutsTotal={status?.breakouts_total ?? null}
                holdingsLoading={firstLoad('holdings')}
                candidatesLoading={firstLoad('candidates')}
                holdingsError={errors.holdings ?? null}
                candidatesError={errors.candidates ?? null}
                busyTicker={busyTicker}
                onAdd={addHolding}
                onSell={sellHolding}
                onSelectTicker={openTicker}
                onRetry={refresh}
                onSetCash={() => setEditCashRequest((n) => n + 1)}
              />
              <HoldingsPanel
                holdings={holdings}
                queued={queued}
                loading={firstLoad('holdings')}
                error={errors.holdings ?? null}
                busyTicker={busyTicker}
                rowErrors={rowErrors}
                addError={addError}
                universe={universe}
                cash={shownAccount?.cash_balance ?? null}
                cashSet={shownAccount?.cash_set ?? true}
                onSetCash={() => setEditCashRequest((n) => n + 1)}
                positionsValue={shownAccount?.positions_value ?? null}
                onAdd={addFromForm}
                onSell={sellHolding}
                onDelete={deleteHolding}
                onUndo={cancelQueued}
                onUpdateShares={(t, s) => void updateShares(t, s)}
                onSelectTicker={openTicker}
                onRetry={refresh}
              />
              <IntradayWatch
                watch={watch}
                loading={firstLoad('watch')}
                error={errors.watch ?? null}
                signalsAsOf={status?.signals_as_of ?? null}
                onSelectTicker={openTicker}
                onRetry={refresh}
              />
            </>
          )}
        </main>

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-muted-foreground">
          <p>Not investment advice.</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {shortcutsOn ? (
              <>
                {/* Only the keys that do something on this page. */}
                <span className="hidden pointer-fine:inline">
                  <Kbd>r</Kbd> reload
                </span>
                {route.view === 'dashboard' ? (
                  <>
                    <span className="hidden pointer-fine:inline">
                      <Kbd>/</Kbd> add a holding
                    </span>
                    {candidates.length > 0 && (
                      <span className="hidden pointer-fine:inline">
                        <Kbd>j</Kbd> <Kbd>k</Kbd> step through buys
                      </span>
                    )}
                  </>
                ) : (
                  <span className="hidden pointer-fine:inline">
                    <Kbd>Esc</Kbd> back to Today
                  </span>
                )}
              </>
            ) : (
              <span>Keyboard shortcuts are off.</span>
            )}
            <button
              type="button"
              onClick={toggleShortcuts}
              aria-pressed={!shortcutsOn}
              className="rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            >
              {shortcutsOn ? 'Turn off shortcuts' : 'Turn on'}
            </button>
          </p>
        </footer>
      </div>

      <div aria-live="polite" className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pointer-events-none">
        <div className="flex flex-col items-center gap-2">
          {lastBuy && <BuyToast buy={lastBuy} onUndo={() => void undoBuy()} onDismiss={dismissBuy} />}
          {queued && (
            <UndoToast action={queued} onUndo={cancelQueued} onPause={pauseUndo} onResume={resumeUndo} />
          )}
        </div>
      </div>
    </div>
  )
}
