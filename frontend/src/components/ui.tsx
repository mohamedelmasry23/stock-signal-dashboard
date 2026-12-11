import { ChevronDown, Info } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type HTMLAttributes,
  type ReactNode,
} from 'react'

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/*
 * Type scale. Each step is at least 1.25x the one below so a heading reads
 * as a heading by size, not only by weight:
 *   page h1 24px · section h2 19px · sub-section h3 15px · prose 13px ·
 *   labels and metadata 12px. 11px is reserved for chart legends and badges.
 */

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'bg-card text-card-foreground border border-border rounded-lg',
        'shadow-[0_1px_2px_0_rgb(0_0_0_/_0.18)]',
        className,
      )}
      {...props}
    />
  )
}

export function CardHeader({
  title,
  subtitle,
  action,
  id,
}: {
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  /** Lets the section be labelled by its heading. */
  id?: string
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 pb-4 border-b border-border">
      <div className="min-w-0">
        <h2 id={id} className="text-[19px] leading-tight font-semibold tracking-tight">
          {title}
        </h2>
        {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
      </div>
      {action && <div className="flex items-center gap-2">{action}</div>}
    </div>
  )
}

type BadgeTone = 'default' | 'muted' | 'destructive' | 'entry' | 'outline'

const badgeTones: Record<BadgeTone, string> = {
  default: 'bg-primary text-primary-foreground border-transparent',
  muted: 'bg-muted text-muted-foreground border-transparent',
  destructive: 'bg-destructive text-destructive-foreground border-transparent',
  // Blue means one thing on this dashboard: a measured entry signal. It is
  // not used for "live", for "beat SPY", or for the benchmark line — when it
  // meant all four it meant nothing. Blue/red rather than green/red stays
  // legible for red-green colour vision deficiency.
  entry: 'bg-[var(--chart-2)] text-white border-transparent',
  outline: 'bg-transparent text-foreground border-border',
}

export function Badge({
  tone = 'default',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5',
        'text-[11px] font-medium leading-none whitespace-nowrap',
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  )
}

/** "Live" vs "At last close", as an outline badge with a status dot rather
 *  than a coloured fill — liveness is a property of the data, not a signal. */
export function LiveBadge({ live, label }: { live: boolean; label?: string }) {
  return (
    <Badge tone="outline" className={cn(!live && 'text-muted-foreground')}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-block size-1.5 rounded-full',
          // Not green: green means a gain, and a live loss sat beside it.
          live ? 'bg-foreground/70' : 'bg-muted-foreground/60',
        )}
      />
      {label ?? (live ? 'Live' : 'At last close')}
    </Badge>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructiveGhost'

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:opacity-90',
  secondary: 'bg-secondary text-secondary-foreground hover:bg-accent',
  ghost: 'bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground',
  destructiveGhost: 'bg-transparent text-muted-foreground hover:bg-destructive hover:text-destructive-foreground',
}

export function Button({
  variant = 'primary',
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: ButtonVariant }) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-md',
        'px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
        // A finger needs ~44px; a mouse doesn't. Sized by pointer, not by
        // viewport, so a touch laptop gets the bigger target too.
        'pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        'focus-visible:ring-offset-background disabled:opacity-50 disabled:cursor-not-allowed',
        buttonVariants[variant],
        className,
      )}
      {...props}
    />
  )
}

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-8 rounded-md border border-input bg-background px-2.5 text-xs',
        // iOS Safari zooms the page into any input under 16px; on touch the
        // field is also a tap target, so it gets the full 44px.
        'pointer-coarse:h-11 pointer-coarse:text-base',
        'placeholder:text-muted-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        'focus-visible:ring-offset-background',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/40',
        className,
      )}
      {...props}
    />
  )
}

/**
 * An explanation behind a small (i) button, opened by click, tap or keyboard.
 *
 * Replaces `title=` tooltips for anything that matters: a hover tooltip
 * can't be reached by touch or keyboard at all, and on a phone that left
 * "Suggested", "already flagged" and "Live" unexplained.
 */
export function InfoTip({
  label,
  children,
  align = 'start',
}: {
  /** What the explanation is about — read out as "About {label}". */
  label: string
  children: ReactNode
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const wrap = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  return (
    <span ref={wrap} className="relative inline-flex align-middle">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`About ${label}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'inline-flex items-center justify-center rounded-full text-muted-foreground',
          'size-5 pointer-coarse:size-9 -m-0.5 cursor-pointer hover:text-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          open && 'text-foreground',
        )}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {open && (
        <span
          id={id}
          role="note"
          className={cn(
            'absolute top-full mt-1.5 z-30 w-64 max-w-[calc(100vw-2rem)]',
            'rounded-md border border-border bg-popover text-popover-foreground',
            'px-3 py-2 text-xs font-normal leading-relaxed normal-case tracking-normal text-left',
            'shadow-[0_4px_16px_-4px_rgb(0_0_0_/_0.25)]',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {children}
        </span>
      )}
    </span>
  )
}

/**
 * A one-line summary that expands to the long explanation. The daily visit
 * needs the conclusion; the reasoning is there when it's wanted, not printed
 * in full every evening.
 */
export function Disclosure({
  summary,
  children,
  className,
  bodyClassName = 'max-w-prose text-[13px] leading-relaxed text-muted-foreground',
}: {
  summary: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <details className={cn('group', className)}>
      <summary
        className={cn(
          'inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground',
          'hover:text-foreground pointer-coarse:min-h-11',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <ChevronDown
          size={13}
          aria-hidden="true"
          className="transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
        {summary}
      </summary>
      <div className={cn('mt-2', bodyClassName)}>{children}</div>
    </details>
  )
}

export function EmptyState({ icon, title, hint }: { icon?: ReactNode; title: string; hint?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {icon && <div className="text-muted-foreground opacity-60">{icon}</div>}
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="text-[13px] text-muted-foreground max-w-sm leading-relaxed">{hint}</p>}
    </div>
  )
}

/** An error that belongs to one panel, shown in that panel — one failed
 *  request no longer blanks the whole dashboard. */
export function PanelError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[13px]">
      <span className="text-destructive font-medium">Couldn't load this.</span>
      <span className="text-muted-foreground">{message}</span>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} />
}

/** One headline number with its label, and optionally a smaller line of
 *  context beneath. Shared by the research view and the ticker detail page
 *  so a figure looks the same wherever it's shown. */
export function StatTile({
  label,
  value,
  sub,
  tone,
  info,
}: {
  label: string
  value: string
  sub?: ReactNode
  tone?: string
  /** Explanation behind an (i) next to the label. */
  info?: ReactNode
}) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1 text-xs text-muted-foreground mb-0.5">
        {label}
        {info && <InfoTip label={label}>{info}</InfoTip>}
      </p>
      <p className={cn('text-xl font-semibold tracking-tight tnum', tone)}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5 tnum">{sub}</p>}
    </div>
  )
}
