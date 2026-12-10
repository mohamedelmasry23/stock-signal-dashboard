import { useEffect, useRef, useState } from 'react'

/**
 * The rendered width of an element, kept current as it resizes.
 *
 * The charts draw in real pixels rather than in a fixed viewBox that the
 * browser scales: a 900-unit viewBox shrunk to a 390px phone scaled 10px
 * axis labels down to about 4px. Drawing at the measured width keeps text
 * at its real size at every width.
 */
export function useElementWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(fallback)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const w = Math.round(el.getBoundingClientRect().width)
      if (w > 0) setWidth((prev) => (prev === w ? prev : w))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return [ref, width] as const
}
