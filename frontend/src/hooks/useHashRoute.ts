import { useCallback, useEffect, useState } from 'react'

/**
 * Where in the app we are: today's dashboard, the research view, or a
 * ticker's detail view.
 *
 * A hash router in a few dozen lines rather than a routing dependency:
 * there are three pages and one parameter, no nested routes and no loaders.
 * The hash also means a built bundle needs no server rewrite rule to
 * survive a refresh on `/ticker/GLD` — the deploy story here is a static
 * bundle plus the API, and `vite.config.ts`'s proxy is dev-only.
 */

export type View = 'dashboard' | 'research' | 'ticker'

export interface Route {
  view: View
  /** Set only when view is 'ticker'. */
  ticker: string | null
}

const DASHBOARD: Route = { view: 'dashboard', ticker: null }

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, '')
  const [head, ...rest] = path.split('/')

  if (head === 'research') return { view: 'research', ticker: null }

  if (head === 'ticker' && rest.length > 0 && rest[0]) {
    try {
      // A hand-typed or truncated hash can hold a malformed escape
      // (`#/ticker/%`); decodeURIComponent throws on it, and this runs in
      // useState's initializer, where a throw white-screens the app.
      return { view: 'ticker', ticker: decodeURIComponent(rest.join('/')).toUpperCase() }
    } catch {
      return DASHBOARD
    }
  }

  // Anything else, including links to pages that no longer exist, lands on
  // the dashboard.
  return DASHBOARD
}

export function routeHash(route: Route): string {
  if (route.view === 'research') return '#/research'
  if (route.view === 'ticker' && route.ticker) return `#/ticker/${encodeURIComponent(route.ticker)}`
  return '#/'
}

/** History entries this app pushed carry the view they were pushed *from*,
 *  so "back to the dashboard" can be a real history step. */
interface EntryState {
  from: View
}

export function useHashRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))

  useEffect(() => {
    // Both: `popstate` for back/forward through pushState entries,
    // `hashchange` for a hash typed into the address bar.
    const onChange = () =>
      setRoute((prev) => {
        const next = parseHash(window.location.hash)
        return prev.view === next.view && prev.ticker === next.ticker ? prev : next
      })
    window.addEventListener('popstate', onChange)
    window.addEventListener('hashchange', onChange)
    return () => {
      window.removeEventListener('popstate', onChange)
      window.removeEventListener('hashchange', onChange)
    }
  }, [])

  const navigate = useCallback(
    (next: Route) => {
      const state = window.history.state as EntryState | null
      // Going back to the dashboard from a page opened from it is a history
      // step, not a new entry. The browser then restores the scroll
      // position, so Esc after j/k → Enter lands on the same row instead
      // of at the top of the page.
      if (next.view === 'dashboard' && state?.from === 'dashboard') {
        window.history.back()
        return
      }
      const entry: EntryState = { from: route.view }
      window.history.pushState(entry, '', routeHash(next))
      setRoute(next)
      // A new page starts at the top. Back never comes through here, so the
      // browser's own scroll restoration is left alone.
      window.scrollTo({ top: 0 })
    },
    [route.view],
  )

  return [route, navigate]
}
