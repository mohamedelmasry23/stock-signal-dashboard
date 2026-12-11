import { AlertTriangle, FlaskConical } from 'lucide-react'
import { useState } from 'react'
import type { Backtest, BacktestRun, BacktestSummary } from '../lib/api'
import { formatPoints } from '../lib/format'
import { shortDay } from '../lib/market'
import { EquityChart, type Overlay } from './EquityChart'
import { Card, CardHeader, Disclosure, EmptyState, PanelError, Skeleton, StatTile } from './ui'

function num(summary: BacktestSummary | null | undefined, key: string): number | null {
  const value = summary?.[key]
  return typeof value === 'number' ? value : null
}

function pct(value: number | null, digits = 1): string {
  // A true minus, as formatPoints uses: a hyphen beside "−189 pts" read
  // as two different signs.
  return value === null ? '—' : `${(value * 100).toFixed(digits).replace('-', '\u2212')}%`
}

function fixed(value: number | null, digits = 2): string {
  return value === null ? '—' : value.toFixed(digits)
}

/** Strategy minus benchmark, in percentage points. */
function gapPts(strategy: number | null, benchmark: number | null): string {
  return strategy === null || benchmark === null ? '—' : formatPoints((strategy - benchmark) * 100)
}

/**
 * The universe a run traded, in words. The CLI stores it as a token list
 * (`sp500_constituents,etfs`), which leaked onto the page verbatim.
 */
function universeLabel(universe: string): string {
  const parts = universe
    .replace(/^constituents:[^,]*/, 'sp500_constituents')
    .split(',')
    .map((token) => {
      const t = token.trim()
      if (t === 'sp500_constituents') return 'S&P 500 members at the time'
      if (t === 'sp500') return "today's S&P 500"
      const snap = t.match(/^sp500_(\d{4})$/)
      if (snap) return `the S&P 500 as of ${snap[1]}`
      if (t === 'etfs') return 'ETFs'
      if (t === 'commodities') return 'commodities'
      return t
    })
  const text = parts.join(' + ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function monthsBetween(fromIso: string, to = new Date()): number {
  const from = new Date(`${fromIso}T12:00:00Z`)
  return (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth())
}

function ComparisonTable({ run }: { run: BacktestRun }) {
  const s = run.summary
  const b = run.benchmark_summary

  // Values in plain ink. Red/green here used to mean "worse/better than
  // SPY", so a +163.6% return printed red and a drawdown printed green —
  // the opposite of what those colours mean everywhere else. The verdict is
  // the difference column, stated as a number.
  // The sign of a difference means "better" on some rows and "worse" on
  // others (a drawdown 5 points smaller is +5 and better; volatility 1
  // point lower is -1 and also better), so each row says which in words.
  const rows: [string, number | null, number | null, 'pct' | 'num', 'higher' | 'lower'][] = [
    ['Total return', num(s, 'total_return'), num(b, 'total_return'), 'pct', 'higher'],
    ['Annual return (CAGR)', num(s, 'cagr'), num(b, 'cagr'), 'pct', 'higher'],
    ['Max drawdown', num(s, 'max_drawdown'), num(b, 'max_drawdown'), 'pct', 'higher'],
    ['Volatility', num(s, 'volatility'), num(b, 'volatility'), 'pct', 'lower'],
    ['Sharpe ratio', num(s, 'sharpe'), num(b, 'sharpe'), 'num', 'higher'],
    ['Sortino ratio', num(s, 'sortino'), num(b, 'sortino'), 'num', 'higher'],
  ]
  const verdict = (strat: number | null, bench: number | null, better: 'higher' | 'lower') => {
    if (strat === null || bench === null || Math.abs(strat - bench) < 1e-9) return ''
    const won = better === 'higher' ? strat > bench : strat < bench
    return won ? ' · better' : ' · worse'
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] tnum">
        <thead>
          <tr className="text-muted-foreground text-xs">
            <th scope="col" className="text-left font-normal py-2">Metric</th>
            <th scope="col" className="text-right font-normal py-2">Strategy</th>
            <th scope="col" className="text-right font-normal py-2 pl-3">SPY</th>
            <th scope="col" className="text-right font-normal py-2 pl-3">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, strat, bench, fmt, better]) => (
            <tr key={label} className="border-t border-border">
              <th scope="row" className="py-2 text-left font-normal text-muted-foreground">{label}</th>
              <td className="py-2 text-right font-medium">{fmt === 'pct' ? pct(strat) : fixed(strat)}</td>
              <td className="py-2 pl-3 text-right text-muted-foreground">{fmt === 'pct' ? pct(bench) : fixed(bench)}</td>
              <td className="py-2 pl-3 text-right text-muted-foreground">
                {fmt === 'pct'
                  ? gapPts(strat, bench)
                  : strat === null || bench === null
                    ? '—'
                    : `${strat - bench >= 0 ? '+' : '−'}${Math.abs(strat - bench).toFixed(2)}`}
                {verdict(strat, bench, better)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface Variant {
  label: string
  run: BacktestRun
}

function VariantComparison({ variants }: { variants: Variant[] }) {
  const rows: [string, (run: BacktestRun) => string][] = [
    ['Total return', (r) => pct(num(r.summary, 'total_return'))],
    ['Max drawdown', (r) => pct(num(r.summary, 'max_drawdown'))],
    ['Sharpe ratio', (r) => fixed(num(r.summary, 'sharpe'))],
    ['Losses bigger than the risk sized for', (r) => pct(num(r.summary, 'pct_losses_worse_than_1r'))],
    ['Trades', (r) => String(num(r.summary, 'n_trades') ?? '—')],
  ]

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] tnum">
        <thead>
          <tr className="text-muted-foreground text-xs">
            <th scope="col" className="text-left font-normal py-2">Metric</th>
            {variants.map((v) => (
              <th scope="col" key={v.label} className="text-right font-normal py-2 pl-3">
                {v.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label} className="border-t border-border">
              <th scope="row" className="py-2 text-left font-normal text-muted-foreground">{label}</th>
              {variants.map((v) => (
                <td key={v.label} className="py-2 pl-3 text-right font-medium">
                  {cell(v.run)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function snapshotYear(run: BacktestRun): string {
  return run.universe.match(/sp500_(\d{4})/)?.[1] ?? run.start_date.slice(0, 4)
}

function Figure({ children }: { children: string }) {
  return <span className="text-foreground font-medium tnum">{children}</span>
}

/** The long explanation of the comparison lines, folded behind a summary.
 *  Figures are read from the runs, never written into the text. */
function ChartNote({
  run,
  pointInTime,
  currentList,
}: {
  run: BacktestRun
  pointInTime: BacktestRun | null
  currentList: BacktestRun | null
}) {
  const strategy = pct(num(run.summary, 'total_return'), 0)
  const benchmark = pct(num(run.benchmark_summary, 'total_return'), 0)

  if (!currentList && !pointInTime) {
    return (
      <p className="mt-3 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
        The strategy ended at <Figure>{strategy}</Figure> against <Figure>{benchmark}</Figure> for buy
        &amp; hold. Steepness is return and depth is drawdown; the long flat stretches are what holding
        this system through a bad year feels like.
      </p>
    )
  }

  return (
    <Disclosure summary="Why the comparison lines differ" className="mt-3">
      {currentList ? (
        <>
          The gold lines are all the <em>same</em> strategy; the only difference is which companies it
          was allowed to buy. The solid line, the one the figures above describe, trades each company
          only while it was actually in the S&amp;P 500, the only one a person could really have
          traded. It ended at <Figure>{strategy}</Figure> against buy &amp; hold's{' '}
          <Figure>{benchmark}</Figure>. The dashed line uses today's list for the whole decade (
          <Figure>{pct(num(currentList.summary, 'total_return'), 0)}</Figure>). S&amp;P adds companies
          after they have already soared, so that line could buy future members before they joined;
          most of its gain is that head start.{' '}
          {pointInTime && (
            <>
              The dotted line freezes the list as it stood in {snapshotYear(pointInTime)} (
              <Figure>{pct(num(pointInTime.summary, 'total_return'), 0)}</Figure>), so it kept trading
              companies after S&amp;P dropped them
              {pointInTime.start_date < '2021-01-01'
                ? "; the spike in early 2021 is GameStop's squeeze, years after it left the index"
                : ''}
              .{' '}
            </>
          )}
          Even the solid line leans optimistic: free price data is missing for many companies that were
          later removed, and those were disproportionately the failures.
        </>
      ) : (
        pointInTime && (
          <>
            The solid and dashed lines are the <em>same</em> strategy over two universes: today's index
            membership (<Figure>{strategy}</Figure>) and the S&amp;P 500 frozen as it stood in{' '}
            {snapshotYear(pointInTime)} (<Figure>{pct(num(pointInTime.summary, 'total_return'), 0)}</Figure>).
            Neither is the list a person could have traded at the time, so the gap shows how much the
            choice of list matters, not where the truth lies. Buy &amp; hold returned{' '}
            <Figure>{benchmark}</Figure>.
          </>
        )
      )}
    </Disclosure>
  )
}

export function BacktestPanel({
  backtest,
  loading,
  error,
  onRetry,
}: {
  backtest: Backtest | null
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  const [showComparison, setShowComparison] = useState(false)

  if (loading && !backtest) {
    return (
      <Card>
        <CardHeader title="Backtest" />
        <div className="px-5 py-4 space-y-3">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-56 w-full" />
        </div>
      </Card>
    )
  }

  if (error) {
    return (
      <Card>
        <CardHeader title="Backtest" />
        <PanelError message={error} onRetry={onRetry} />
      </Card>
    )
  }

  const run = backtest?.faithful ?? backtest?.atr_stop ?? null

  const variants: Variant[] = [
    { label: 'As built (no stop)', run: backtest?.faithful },
    { label: 'With 2×ATR stop', run: backtest?.atr_stop },
  ].filter((v): v is Variant => v.run != null)

  if (!run) {
    return (
      <Card>
        <CardHeader title="Backtest" subtitle="Has this strategy ever actually worked?" />
        <EmptyState
          icon={<FlaskConical size={24} strokeWidth={1.5} />}
          title="No backtest has been run"
          hint={
            <>
              Run{' '}
              <code className="font-mono text-xs">
                python3 -m app.backtest --universe constituents:data/universes/sp500_constituents.csv,etfs
                --both-variants --save
              </code>{' '}
              from the backend folder to simulate this strategy over historical prices.
            </>
          }
        />
      </Card>
    )
  }

  // The other-universe curves are only worth drawing beside a run they
  // differ from in exactly one way — the universe.
  const comparable = run === backtest?.faithful && run.universe.includes('sp500')
  const pointInTime = comparable ? (backtest?.point_in_time ?? null) : null
  const currentList = comparable ? (backtest?.current_list ?? null) : null
  const hasComparison = currentList != null || pointInTime != null

  // The survivorship lines are the ones that couldn't have been traded, and
  // the dashed one runs away late and sets the whole scale. Off by default.
  const overlays: Overlay[] = showComparison
    ? [
        ...(currentList
          ? [{ label: "Today's list", points: currentList.equity, width: 1.5, opacity: 0.75, dash: '5 3' }]
          : []),
        ...(pointInTime
          ? [
              {
                label: `${snapshotYear(pointInTime)} list`,
                points: pointInTime.equity,
                ...(currentList ? { dash: '1.5 3', opacity: 0.75 } : {}),
              },
            ]
          : []),
      ]
    : []

  const s = run.summary
  const b = run.benchmark_summary
  const totalReturn = num(s, 'total_return')
  const benchReturn = num(b, 'total_return')
  const beat = totalReturn !== null && benchReturn !== null && totalReturn > benchReturn
  const worstLoss = num(s, 'worst_loss_r')
  const age = monthsBetween(run.end_date)

  return (
    <Card>
      <CardHeader
        title="Backtest"
        subtitle={
          <>
            {universeLabel(run.universe)} · {shortDay(run.start_date)}, {run.start_date.slice(0, 4)} to{' '}
            {shortDay(run.end_date)}, {run.end_date.slice(0, 4)}
            {age >= 1 && (
              <span className={age >= 3 ? 'text-destructive' : undefined}>
                {' '}
                · data ends {age} month{age === 1 ? '' : 's'} ago
              </span>
            )}
          </>
        }
        action={
          totalReturn !== null && benchReturn !== null && (
            // A sentence, so it reads as text rather than an 11px badge.
            <span className="text-[13px] text-muted-foreground tnum">
              Total return{' '}
              <span className="font-medium text-foreground">
                {formatPoints(Math.abs(totalReturn - benchReturn) * 100).replace(/^[+−]/, '')}{' '}
                {beat ? 'ahead of' : 'behind'}
              </span>{' '}
              SPY
            </span>
          )
        }
      />

      <div className="px-5 py-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-5 mb-6">
          <StatTile
            label="Total return"
            value={pct(totalReturn)}
            sub={`SPY ${pct(benchReturn)} · ${gapPts(totalReturn, benchReturn)}`}
          />
          <StatTile
            label="Annual return"
            value={pct(num(s, 'cagr'))}
            sub={`SPY ${pct(num(b, 'cagr'))}`}
          />
          <StatTile
            label="Max drawdown"
            value={pct(num(s, 'max_drawdown'))}
            sub={`${num(s, 'longest_underwater_days') ?? '—'} days underwater`}
            info="The worst peak-to-trough fall, and how long it took to get back. The second number is what actually makes people abandon a system."
          />
          <StatTile
            label="Sharpe ratio"
            value={fixed(num(s, 'sharpe'))}
            sub={`SPY ${fixed(num(b, 'sharpe'))}`}
            info="Return per unit of volatility, compared with SPY over the same years. Higher is better."
          />
          <StatTile
            label="Win rate"
            value={pct(num(s, 'win_rate'))}
            sub={`${num(s, 'n_trades') ?? 0} trades · profit factor ${fixed(num(s, 'profit_factor'))}`}
            info="Trend systems win less than half the time by design. Profit factor (gross wins ÷ gross losses) is what matters: above 1 makes money."
          />
          <StatTile
            label="Time in market"
            value={pct(num(s, 'time_in_market'))}
            sub={`average exposure ${pct(num(s, 'avg_gross_exposure'))}`}
            info="Time in market: the share of days with any position open. Average exposure: how much of the account those positions used, on average."
          />
        </div>

        {hasComparison && (
          <label className="mb-3 flex items-center gap-2 text-xs text-muted-foreground cursor-pointer w-fit pointer-coarse:min-h-11">
            <input
              type="checkbox"
              checked={showComparison}
              onChange={(e) => setShowComparison(e.target.checked)}
              className="size-3.5"
            />
            Also draw the survivorship-biased versions (lists nobody could have traded at the time)
          </label>
        )}

        <EquityChart
          points={run.equity}
          strategyLabel={currentList ? 'Members at the time' : pointInTime ? "Today's list" : 'Strategy'}
          strategyStyle={currentList ? { width: 2.5 } : {}}
          overlays={overlays}
        />
        <ChartNote run={run} pointInTime={pointInTime} currentList={currentList} />

        <div className="grid gap-8 lg:grid-cols-2 mt-8">
          <section>
            <h3 className="text-[15px] font-semibold tracking-tight mb-1">Against buy &amp; hold</h3>
            <ComparisonTable run={run} />
          </section>
          {variants.length >= 2 && (
            <section>
              <h3 className="text-[15px] font-semibold tracking-tight mb-1">What the missing stop-loss costs</h3>
              <VariantComparison variants={variants} />
            </section>
          )}
        </div>

        <section className="mt-8">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
            <AlertTriangle size={14} className="text-destructive" aria-hidden="true" />
            Risk model reality check
          </h3>
          <p className="max-w-[56ch] text-[13px] text-muted-foreground mt-1.5 leading-relaxed">
            <Figure>{pct(num(s, 'pct_losses_worse_than_1r'))}</Figure> of losing trades lost more than the{' '}
            {pct(num(s, 'risk_fraction') ?? 0.01, 0)} they were sized to risk; the worst lost{' '}
            <Figure>{`${fixed(worstLoss === null ? null : Math.abs(worstLoss))}×`}</Figure> its intended risk. Position sizing
            assumes a stop the strategy doesn't place: the only exit is the Donchian breakdown, so a gap
            through it costs whatever it costs.
          </p>
        </section>

        {backtest && backtest.caveats.length > 0 && (
          <Disclosure summary={`Caveats (${backtest.caveats.length})`} className="mt-6">
            <ul className="space-y-1.5 list-disc pl-4">
              {backtest.caveats.map((caveat) => (
                <li key={caveat}>{caveat}</li>
              ))}
            </ul>
          </Disclosure>
        )}
      </div>
    </Card>
  )
}
