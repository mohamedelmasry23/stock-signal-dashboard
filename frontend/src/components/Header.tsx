import { Moon, RefreshCw, Sun } from 'lucide-react'
import type { View } from '../hooks/useHashRoute'
import { useTheme } from '../hooks/useTheme'
import type { Status } from '../lib/api'
import { absoluteTime, relativeTime } from '../lib/format'
import { expectedSession, shortDay, signalsBehind } from '../lib/market'
import { Badge, Button, InfoTip, Skeleton, cn } from './ui'

/**
 * The mark: a Donchian channel — a 55-day high stepping up, a 20-day low
 * beneath it — with the close breaking out through the top. Drawn rather
 * than borrowed from an icon set, because it is the one picture of what
 * this tool does.
 */
function Mark() {
  return (
    <svg width={22} height={22} viewBox="0 0 22 22" aria-hidden="true" className="shrink-0">
      <path d="M2 9 H8 V7 H14 V5 H20" fill="none" stroke="var(--chart-2)" strokeWidth={1.75} />
      <path
        d="M2 17 H7 V18 H13 V16 H20"
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth={1.5}
        strokeDasharray="2.5 2"
      />
      <path
        d="M2 14 L6 12.5 L9 13.5 L13 10 L16 6 L20 2.5"
        fill="none"
        stroke="var(--foreground)"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function NavLink({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: string
}) {
  return (
    <a
      href={children === 'Research' ? '#/research' : '#/'}
      onClick={(e) => {
        e.preventDefault()
        onClick()
      }}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors',
        'pointer-coarse:py-3',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'text-foreground bg-secondary' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </a>
  )
}

export function Header({
  status,
  loading,
  view,
  onNavigate,
  onRefresh,
  refreshing,
  pricesAt,
}: {
  status: Status | null
  loading: boolean
  view: View
  onNavigate: (view: 'dashboard' | 'research') => void
  onRefresh: () => void
  refreshing: boolean
  /** When live prices last arrived (ms since epoch). */
  pricesAt: number | null
}) {
  const { theme, toggle } = useTheme()

  const asOf = status?.signals_as_of ?? null
  const behind = status ? signalsBehind(asOf) : false
  const scanned = status?.scanned_last_run ?? null
  const universe = status?.scan_universe ?? 0
  // Below 95% the run is partial enough that tonight's lists are missing
  // names — say so in the header, not only in a log file.
  const partialRun = scanned != null && universe > 0 && scanned < universe * 0.95

  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-8">
      <div className="flex items-center gap-4 min-w-0">
        <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <Mark />
          Donchian
        </span>
        <nav aria-label="Pages" className="flex items-center gap-0.5">
          <NavLink active={view === 'dashboard'} onClick={() => onNavigate('dashboard')}>
            Today
          </NavLink>
          <NavLink active={view === 'research'} onClick={() => onNavigate('research')}>
            Research
          </NavLink>
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {loading && !status ? (
          <Skeleton className="h-3 w-40" />
        ) : status ? (
          // Each segment stays on one line; the line wraps between them. The
          // "·" is drawn before every segment and the row is pulled left by
          // its width under a clip, so whichever segment starts a line loses
          // its dot instead of leading with an orphaned one.
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="overflow-x-clip min-w-0">
              <span
                className={cn(
                  'flex flex-wrap items-center gap-y-0.5 -ml-4 text-xs text-muted-foreground tnum',
                  "[&>span]:whitespace-nowrap [&>span]:before:content-['·'] [&>span]:before:inline-block [&>span]:before:w-4 [&>span]:before:text-center",
                )}
              >
                <span>{asOf ? `${shortDay(asOf)} close` : 'No signals yet'}</span>
                <span>
                  {'ran '}
                  <time dateTime={status.signals_last_updated ?? undefined}>
                    {relativeTime(status.signals_last_updated)}
                  </time>
                </span>
                {scanned != null && universe > 0 && (
                  <span className={cn(partialRun && 'text-destructive font-medium')}>
                    {scanned.toLocaleString()}/{universe.toLocaleString()} scanned
                  </span>
                )}
                {pricesAt != null && (
                  <span>
                    prices{' '}
                    {/* New York time, like every other time on the page: the
                        machine's own zone isn't the market's. */}
                    {new Date(pricesAt).toLocaleTimeString('en-US', {
                      hour: 'numeric',
                      minute: '2-digit',
                      timeZone: 'America/New_York',
                    })}{' '}
                    ET
                  </span>
                )}
              </span>
            </span>
            {/* Outside the clip, so its popup isn't cut off; beside the
                whole block, so a wrap never leaves it alone on a line. */}
            <InfoTip label="the last pipeline run" align="end">
              Signals are computed once a day after the US close, most recently at{' '}
              {absoluteTime(status.signals_last_updated)}. "Scanned" counts the tickers that run
              reached; below 95% of the universe, tonight's lists are missing names. Reload fetches
              current prices and the latest stored signals; it doesn't re-run the scan.
            </InfoTip>
          </span>
        ) : null}

        {status?.demo_mode && <Badge tone="outline">Demo data</Badge>}
        {!loading && behind && (
          // Judged against the trading calendar, not a flat 24 hours, so a
          // weekend or a holiday never raises it — only a missed run does.
          <Badge tone="destructive">No {shortDay(expectedSession())} run yet</Badge>
        )}

        <Button
          variant="secondary"
          onClick={onRefresh}
          disabled={refreshing}
          aria-keyshortcuts="r"
          aria-label="Reload prices and signals"
          title="Reload prices and the latest stored signals (r)"
        >
          <RefreshCw
            size={13}
            aria-hidden="true"
            className={cn(refreshing && 'animate-spin motion-reduce:animate-none')}
          />
          Reload
        </Button>
        <Button
          variant="ghost"
          onClick={toggle}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="px-2"
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </Button>
      </div>
    </header>
  )
}
