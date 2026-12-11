/** A sale or a deletion waiting out its undo window before it's sent. */
export interface QueuedAction {
  kind: 'sell' | 'delete'
  ticker: string
  price: number | null
  toCash: boolean
  /** amount x price when the proceeds go to cash, for the toast and equity. */
  proceeds: number | null
  /** How much is sold; null sells the whole position. */
  amount: number | null
  /** Whether that is the whole position, so the row can say which. */
  whole: boolean
  /** For a delete: return the cash the holding's buy paid. */
  refund: number | null
}
