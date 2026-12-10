/** A sale or a deletion waiting out its undo window before it's sent. */
export interface QueuedAction {
  kind: 'sell' | 'delete'
  ticker: string
  price: number | null
  toCash: boolean
  /** amount x price when the proceeds go to cash, for the toast and equity. */
  proceeds: number | null
}
