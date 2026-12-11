import type { TickerDetail } from '../lib/api'
import { formatAmount, formatMoney, formatPrice } from '../lib/format'
import { shortDay } from '../lib/market'
import { Card, StatTile } from './ui'

/**
 * The ticker's numbers in the units the strategy actually uses.
 *
 * Distance to exit is stated in ATRs rather than as a percentage, matching
 * how the stop is sized: 2 ATR of headroom means the same amount of risk
 * whether the ticker moves 0.5% or 5% on a normal day. The holdings table and
 * the orders panel use the same unit, with the percentage as a second line,
 * so the number can't change between views.
 */
export function TickerStats({ detail }: { detail: TickerDetail }) {
  const s = detail.stats
  const flagged = s.exit_signal

  const headroom =
    s.atrs_to_exit == null ? '—' : s.atrs_to_exit < 0 ? 'below' : `${s.atrs_to_exit.toFixed(1)} ATR`

  const sizeCost = s.suggested_shares != null && s.close != null ? s.suggested_shares * s.close : null
  const heldGiveBack =
    detail.held && detail.shares != null && s.close != null && s.donchian_low != null && !flagged
      ? detail.shares * (s.close - s.donchian_low)
      : null

  return (
    <Card className="mt-6">
      <div className="px-5 py-5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
        <StatTile
          label="Last close"
          value={formatPrice(s.close)}
          sub={s.as_of_date ? shortDay(s.as_of_date) : undefined}
          info="The last completed daily close, which is what the signal is computed from."
        />
        <StatTile
          label="55-day high"
          value={formatPrice(s.donchian_high)}
          sub={
            s.breakout_strength != null
              ? `${Math.abs(s.breakout_strength).toFixed(2)} ATR ${s.breakout_strength >= 0 ? 'above' : 'below'}`
              : undefined
          }
          info="A close above this level is an entry signal."
        />
        <StatTile
          label="20-day low (exit)"
          value={formatPrice(s.donchian_low)}
          tone={flagged ? 'text-destructive' : undefined}
          sub={flagged ? 'close is below it' : undefined}
          info="A close below this level is an exit signal."
        />
        <StatTile
          label="Distance to exit"
          value={headroom}
          sub={
            !flagged && s.close && s.donchian_low != null
              ? `${(((s.close - s.donchian_low) / s.close) * 100).toFixed(1)}% of the close`
              : undefined
          }
          tone={flagged ? 'text-destructive' : undefined}
          info="How far the close sits above the 20-day low, in ATRs, the same unit the stop is sized in."
        />
        <StatTile
          label="ATR (20-day)"
          value={formatPrice(s.atr)}
          info="Average true range over 20 days: one day's typical move."
        />
        <StatTile
          label="Stop distance"
          value={formatPrice(s.stop_distance)}
          sub="2 × ATR"
          info="The distance a position is sized against. Not an order that exists."
        />
        {heldGiveBack != null ? (
          // For a position already held, entry sizing answers a question
          // nobody is asking; what matters is how much of it the exit
          // would give back.
          <StatTile
            label="Given back at exit"
            value={formatMoney(heldGiveBack)}
            sub="if it closes at the 20-day low"
            info="Your amount times the gap between the last close and the exit level: roughly what this position loses before the exit signal fires."
          />
        ) : (
          <StatTile
            // Before a breakout this is hypothetical; say so in the label.
            label={s.entry_signal ? 'Suggested size' : 'Size if it breaks out'}
            value={formatAmount(s.suggested_shares, detail.ticker)}
            sub={sizeCost != null ? `${formatMoney(sizeCost)} at the last close` : 'at your current equity'}
            info="Sized so a move of one stop distance costs your risk budget at current equity. Arithmetic, not a recommendation."
          />
        )}
        <StatTile
          label="Signals in view"
          value={`${detail.bars.entry_index.length} / ${detail.bars.exit_index.length}`}
          sub="entries / exits"
          info="How many times each signal fired over the range on screen."
        />
      </div>

      {detail.held && (
        <div className="px-5 py-3 border-t border-border flex flex-wrap items-baseline gap-x-6 gap-y-1 text-[13px] tnum">
          <span className="text-muted-foreground">
            You hold{' '}
            <span className="text-foreground font-medium">{formatAmount(detail.shares, detail.ticker)}</span>
          </span>
          <span className="text-muted-foreground">
            Worth <span className="text-foreground font-medium">{formatMoney(detail.market_value)}</span>
          </span>
        </div>
      )}

      {s.signal_source === 'computed' && (
        <p className="px-5 pb-4 max-w-prose text-[13px] text-muted-foreground leading-relaxed">
          These levels were computed here from Yahoo's history rather than read from a daily pipeline
          run: this ticker isn't in the scan universe, so nothing about it is stored.
        </p>
      )}
    </Card>
  )
}
