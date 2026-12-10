import type { EquityPoint } from '../lib/api'
import { useElementWidth } from '../hooks/useElementWidth'

/**
 * Strategy vs benchmark equity curve, as inline SVG.
 *
 * Hand-rolled rather than pulling in a charting library: this is a few
 * polylines and some gridlines, and the project has deliberately stayed
 * dependency-light.
 *
 * Every series is rebased to 100 at its own first bar: the question is
 * "which grew faster", not "which had more money".
 *
 * **The y axis is logarithmic.** A decade of compounding on a linear scale
 * squashes the early years into the floor and lets whichever line ran away
 * last set the whole scale. On a log scale equal heights are equal
 * percentage moves, so a 30% drawdown in 2018 looks the size of one in 2025.
 *
 * The x axis is time, not array position: each run downsamples its own
 * curve independently (see _downsample in app/backtest/store.py), so
 * plotting by index would draw a divergence that isn't in the data.
 */

const PAD = { top: 12, right: 12, bottom: 26, left: 48 }

/** How a strategy curve is drawn. Every strategy curve shares the strategy
 *  colour — they are the same system measured over different universes —
 *  so line weight and dash carry the difference. */
export interface LineStyle {
  width?: number
  opacity?: number
  /** An SVG dasharray; `'none'` for solid. Overlays default to dashed. */
  dash?: string
}

export interface Overlay extends LineStyle {
  label: string
  points: EquityPoint[]
  lead?: boolean
}

interface Props {
  points: EquityPoint[]
  benchmarkLabel?: string
  strategyLabel?: string
  strategyStyle?: LineStyle
  overlays?: Overlay[]
}

interface Sample {
  t: number
  value: number | null
}

interface Line {
  key: string
  label: string
  samples: Sample[]
  color: string
  width: number
  opacity: number
  dash?: string
}

function rebase(points: EquityPoint[], pick: (p: EquityPoint) => number | null): Sample[] {
  const base = points.map(pick).find((v): v is number => v != null && v > 0)
  if (base == null) return []
  return points.map((p) => {
    const value = pick(p)
    return { t: Date.parse(p.date), value: value == null || value <= 0 ? null : (value / base) * 100 }
  })
}

function toPath(samples: Sample[], xFor: (t: number) => number, yFor: (v: number) => number) {
  let path = ''
  let penDown = false
  samples.forEach(({ t, value }) => {
    if (value == null) {
      penDown = false // a gap breaks the line rather than drawing across it
      return
    }
    path += `${penDown ? 'L' : 'M'}${xFor(t).toFixed(1)},${yFor(value).toFixed(1)} `
    penDown = true
  })
  return path.trim()
}

/** Round values for a log axis: 50, 100, 200, 500, 1,000 … */
function logTicks(min: number, max: number): number[] {
  const out: number[] = []
  const lo = Math.floor(Math.log10(min))
  const hi = Math.ceil(Math.log10(max))
  // 1-2-5 for a wide range; finer steps when the curve barely moved, so a
  // flat decade still gets three gridlines rather than one.
  for (const mantissas of [[1, 2, 5], [1, 1.5, 2, 3, 4, 5, 7]]) {
    out.length = 0
    for (let e = lo; e <= hi; e++) {
      for (const m of mantissas) {
        const v = m * 10 ** e
        if (v >= min && v <= max) out.push(v)
      }
    }
    if (out.length >= 3) break
  }
  return out
}

function year(t: number): string {
  return new Date(t).toISOString().slice(0, 4)
}

export function EquityChart({
  points,
  benchmarkLabel = 'SPY',
  strategyLabel = 'Strategy',
  strategyStyle = {},
  overlays = [],
}: Props) {
  const [wrap, width] = useElementWidth<HTMLDivElement>(800)

  if (points.length < 2) return null

  const overlayLine = (overlay: Overlay): Line => ({
    key: `overlay-${overlay.label}`,
    label: overlay.label,
    samples: rebase(overlay.points, (p) => p.strategy),
    color: 'var(--chart-1)',
    width: overlay.width ?? 1.5,
    opacity: overlay.opacity ?? 0.9,
    dash: overlay.dash ?? '5 3',
  })
  const drawable = overlays.filter((o) => o.points.length > 1)

  const lines: Line[] = [
    ...drawable.filter((o) => o.lead).map(overlayLine),
    {
      key: 'strategy',
      label: strategyLabel,
      samples: rebase(points, (p) => p.strategy),
      color: 'var(--chart-1)',
      width: strategyStyle.width ?? 2,
      opacity: strategyStyle.opacity ?? 1,
      dash: strategyStyle.dash,
    },
    ...drawable.filter((o) => !o.lead).map(overlayLine),
    {
      // Neutral, not blue: blue is the entry signal everywhere else, and
      // the benchmark is the reference the strategy is read against.
      key: 'benchmark',
      label: `${benchmarkLabel} buy & hold`,
      samples: rebase(points, (p) => p.benchmark),
      color: 'var(--muted-foreground)',
      width: 1.5,
      opacity: 0.9,
    },
  ].filter((line) => line.samples.length > 0)

  const values = lines
    .flatMap((line) => line.samples.map((s) => s.value))
    .filter((v): v is number => v != null && v > 0)
  if (values.length === 0) return null

  const min = Math.min(...values, 100) * 0.92
  const max = Math.max(...values, 100) * 1.08
  const lmin = Math.log10(min)
  const lmax = Math.log10(max)

  const times = lines.flatMap((line) => line.samples.map((s) => s.t))
  const t0 = Math.min(...times)
  const t1 = Math.max(...times)

  // Shorter on a phone, but not proportionally — a 390px-wide chart at the
  // desktop aspect ratio would be 130px tall and unreadable.
  const height = width < 520 ? 220 : 280
  const plotW = width - PAD.left - PAD.right
  const plotH = height - PAD.top - PAD.bottom
  const xFor = (t: number) => PAD.left + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * plotW
  const yFor = (v: number) => PAD.top + plotH - ((Math.log10(v) - lmin) / (lmax - lmin)) * plotH

  const ticks = logTicks(min, max)
  // Year labels every N years so they never collide at narrow widths.
  const firstYear = Number(year(t0))
  const lastYear = Number(year(t1))
  const span = Math.max(1, lastYear - firstYear)
  const every = Math.max(1, Math.ceil(span / Math.max(2, Math.floor(plotW / 70))))
  const yearTicks: number[] = []
  for (let y = firstYear + 1; y <= lastYear; y += every) yearTicks.push(Date.UTC(y, 0, 1))

  return (
    <figure className="m-0">
      <div ref={wrap} className="w-full">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block"
          role="img"
          aria-label={
            `Equity curves from ${year(t0)} to ${year(t1)} on a logarithmic scale, each rebased to 100 at the start: ` +
            lines.map((line) => line.label).join(', ') +
            '.'
          }
        >
          {ticks.map((value) => (
            <g key={value}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={yFor(value)}
                y2={yFor(value)}
                stroke="var(--border)"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 8}
                y={yFor(value)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={11}
                fill="var(--muted-foreground)"
                className="tnum"
              >
                {value.toLocaleString()}
              </text>
            </g>
          ))}

          {yearTicks.map((t) => (
            <text
              key={t}
              x={xFor(t)}
              y={height - 8}
              textAnchor="middle"
              fontSize={11}
              fill="var(--muted-foreground)"
              className="tnum"
            >
              {year(t)}
            </text>
          ))}

          {[...lines].reverse().map((line) => (
            <path
              key={line.key}
              d={toPath(line.samples, xFor, yFor)}
              fill="none"
              stroke={line.color}
              strokeWidth={line.width}
              strokeDasharray={line.dash}
              strokeLinejoin="round"
              opacity={line.opacity}
            />
          ))}
        </svg>
      </div>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
        {lines.map((line) => (
          <span key={line.key} className="inline-flex items-center gap-1.5">
            <svg width={16} height={4} aria-hidden="true" className="shrink-0">
              <line
                x1={0}
                y1={2}
                x2={16}
                y2={2}
                stroke={line.color}
                strokeWidth={Math.max(line.width, 2)}
                strokeDasharray={line.dash}
                opacity={line.opacity}
              />
            </svg>
            {line.label}
          </span>
        ))}
        <span>$100 at the start · log scale</span>
      </figcaption>
    </figure>
  )
}
