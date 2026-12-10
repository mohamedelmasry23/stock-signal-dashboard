import { routeHash } from '../hooks/useHashRoute'
import { cn } from './ui'

/**
 * A ticker symbol that opens its detail chart.
 *
 * A real link (`#/ticker/GLD`), so Cmd-click, middle-click and "open in new
 * tab" work and the destination shows on hover — comparing two charts side
 * by side needs that. A plain click is intercepted and goes through the
 * app's router instead, which keeps back and Esc returning to the same place.
 *
 * Renders a plain span when no handler is given. `data-ticker` is how the
 * dashboard puts focus back on the link that opened a chart.
 *
 * Typography is passed in rather than owned here; this component owns only
 * the interaction and the focus treatment.
 *
 * Note what is deliberately *not* clickable: the row. Holdings rows contain
 * an amount editor and buttons, so a clickable row would nest interactive
 * controls.
 */
export function TickerLink({
  ticker,
  onSelect,
  className,
  ...rest
}: {
  ticker: string
  onSelect?: (ticker: string) => void
  className?: string
  /** Hook for keyboard navigation (j/k steps through `data-nav="candidate"`). */
  'data-nav'?: string
}) {
  if (!onSelect) return <span className={className}>{ticker}</span>

  return (
    <a
      {...rest}
      href={routeHash({ view: 'ticker', ticker })}
      data-ticker={ticker}
      onClick={(e) => {
        // New-tab and new-window clicks are the browser's.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        onSelect(ticker)
      }}
      aria-label={`${ticker}: open chart`}
      className={cn(
        'rounded-sm cursor-pointer hover:underline underline-offset-2 decoration-muted-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'focus-visible:ring-offset-1 focus-visible:ring-offset-background',
        className,
      )}
    >
      {ticker}
    </a>
  )
}
