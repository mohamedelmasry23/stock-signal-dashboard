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

const UNDO_MS = 8000

function message(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback
}

/** The API answered nothing at all — every panel would fail the same way,
 *  so one explanation beats six identical errors. */
function unreachable(e: unknown): boolean {
  return e instanceof ApiError && [0, 502, 503, 504].includes(e.status)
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
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [busyTicker, setBusyTicker] = useState<string | null>(null)

  // A removal waits UNDO_MS before it's sent, so the trash button can be
  // taken back. Closing the tab inside that window keeps the holding — the
  // safe direction to fail in.
  const [undo, setUndo] = useState<{ ticker: string; timer: number } | null>(null)
  const undoRef = useRef(undo)
  useEffect(() => {
    undoRef.current = undo
  }, [undo])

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
        track('holdings', api.holdings(live), setHoldings, 'Could not load holdings.'),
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

  const openTicker = useCallback((ticker: string) => navigate({ view: 'ticker', ticker }), [navigate])
  const goTo = useCallback((view: 'dashboard' | 'research') => navigate({ view, ticker: null }), [navigate])

  const refresh = useCallback(() => {
    void load(true)
    if (route.view === 'ticker') void loadDetail()
    if (route.view === 'research') void loadBacktest()
  }, [load, loadDetail, loadBacktest, route.view])

  const addHolding = useCallback(
    async (ticker: string, shares: number | null) => {
      setBusyTicker(ticker)
      try {
        await api.addHolding(ticker, shares)
        await Promise.all([loadHoldingsAndAccount(true), track('candidates', api.entryCandidates(10), setCandidates, 'Could not load breakouts.')])
        if (route.ticker === ticker) void loadDetail()
      } finally {
        setBusyTicker(null)
      }
    },
    [loadHoldingsAndAccount, track, route.ticker, loadDetail],
  )

  const addFromForm = useCallback(
    async (ticker: string, shares: number | null) => {
      setAddError(null)
      try {
        await addHolding(ticker, shares)
      } catch (e) {
        setAddError(message(e, 'Could not add that ticker.'))
        throw e // tells the form not to clear its fields
      }
    },
    [addHolding],
  )

  const commitRemoval = useCallback(
    async (ticker: string) => {
      setBusyTicker(ticker)
      try {
        await api.removeHolding(ticker)
        setRowErrors((e) => {
          const next = { ...e }
          delete next[ticker]
          return next
        })
      } catch (e) {
        setRowErrors((prev) => ({ ...prev, [ticker]: message(e, 'Could not remove it.') }))
      } finally {
        setBusyTicker(null)
        await loadHoldingsAndAccount(true)
        if (route.ticker === ticker) void loadDetail()
      }
    },
    [loadHoldingsAndAccount, route.ticker, loadDetail],
  )

  const removeHolding = useCallback(
    (ticker: string) => {
      // One pending removal at a time: a second one sends the first now.
      const prev = undoRef.current
      if (prev) {
        window.clearTimeout(prev.timer)
        void commitRemoval(prev.ticker)
      }
      const timer = window.setTimeout(() => {
        setUndo(null)
        void commitRemoval(ticker)
      }, UNDO_MS)
      setUndo({ ticker, timer })
    },
    [commitRemoval],
  )

  const cancelRemoval = useCallback(() => {
    const prev = undoRef.current
    if (!prev) return
    window.clearTimeout(prev.timer)
    setUndo(null)
  }, [])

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
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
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
  }, [refresh, route.view, goTo])

  const visibleHoldings = undo ? holdings.filter((h) => h.ticker !== undo.ticker) : holdings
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
              onAdd={addHolding}
              onRemove={removeHolding}
              busy={busyTicker === route.ticker}
            />
          ) : route.view === 'research' ? (
            <>
              <div className="mb-6">
                <h1 className="text-2xl font-semibold tracking-tight">Research</h1>
                <p className="text-[13px] text-muted-foreground mt-1 max-w-prose">
                  How the strategy behind tonight's orders has done over a decade of history, and what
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
                breakouts={candidates.length}
                loading={firstLoad('status') || firstLoad('candidates')}
              />
              <AccountPanel account={account} loading={firstLoad('account')} onUpdate={updateAccount} />
              <OrderTicket
                holdings={visibleHoldings}
                candidates={candidates}
                account={account}
                asOf={status?.signals_as_of ?? null}
                loading={firstLoad('holdings') || firstLoad('candidates')}
                holdingsError={errors.holdings ?? null}
                candidatesError={errors.candidates ?? null}
                busyTicker={busyTicker}
                onAdd={addHolding}
                onSelectTicker={openTicker}
                onRetry={refresh}
              />
              <HoldingsPanel
                holdings={visibleHoldings}
                loading={firstLoad('holdings')}
                error={errors.holdings ?? null}
                busyTicker={busyTicker}
                rowErrors={rowErrors}
                addError={addError}
                onAdd={addFromForm}
                onRemove={removeHolding}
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
          <p className="hidden pointer-fine:flex flex-wrap items-center gap-x-3 gap-y-1">
            <span><Kbd>r</Kbd> refresh</span>
            <span><Kbd>/</Kbd> add a holding</span>
            <span><Kbd>j</Kbd> <Kbd>k</Kbd> step through buys</span>
            <span><Kbd>Esc</Kbd> back</span>
          </p>
        </footer>
      </div>

      <div aria-live="polite" className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pointer-events-none">
        {undo && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-border bg-popover px-4 py-2.5 text-[13px] shadow-[0_8px_24px_-8px_rgb(0_0_0_/_0.35)]">
            <span>
              Removed <span className="font-mono font-medium">{undo.ticker}</span>
            </span>
            <Button variant="secondary" onClick={cancelRemoval}>
              Undo
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
