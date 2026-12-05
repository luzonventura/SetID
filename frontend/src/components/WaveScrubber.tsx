// Barra de progreso del reproductor con la forma del set en barras, como en SoundCloud.
//
// Lo que ya ha sonado va en azul hielo y el resto en gris; al pasar el ratón se ilumina hasta
// el cursor y se ve qué suena en ese punto. Pulsar hace sonar el set desde ahí. Con teclado se
// mueve con las flechas (10 s, o 1 min con mayúsculas).

import { useEffect, useMemo, useRef, useState } from 'react'

import type { Entry } from '../api/types'
import { formatTime } from '../lib/format'
import { currentTime, trackAt, usePlaybackClock } from '../lib/setPlayer'
import { barHeights, drawBars, type Waveform } from '../lib/waveform'

// Barras de 2 px con 1 px de hueco (en píxeles CSS), como las de SoundCloud.
const BAR = 2
const GAP = 1
const COLORS = {
  played: '#7dd3fc',
  preview: 'rgba(125, 211, 252, 0.45)',
  rest: 'rgba(236, 232, 224, 0.28)',
}

export function WaveScrubber({
  wave,
  duration,
  entries,
  started,
  onSeek,
}: {
  wave: Waveform
  duration: number
  entries: Entry[]
  /** Ya ha sonado: lo sonado se pinta en azul. */
  started: boolean
  onSeek(seconds: number): void
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 })
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null)
  const time = usePlaybackClock()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () =>
      setSize({ w: el.clientWidth, h: el.clientHeight, dpr: window.devicePixelRatio || 1 })
    measure()
    if (!('ResizeObserver' in window)) return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const bars = useMemo(
    () => (size.w > 0 ? barHeights(wave, Math.floor((size.w + GAP) / (BAR + GAP))) : null),
    [wave, size.w],
  )
  // Ancho que ocupan de verdad las barras (para que el tiempo y el dibujo coincidan).
  const span = bars ? bars.length * (BAR + GAP) - GAP : size.w

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !bars) return
    const { dpr } = size
    const width = Math.round(size.w * dpr)
    const height = Math.round(size.h * dpr)
    const toPx = (seconds: number) => (seconds / duration) * span * dpr
    drawBars(
      ctx,
      bars,
      width,
      height,
      { bar: BAR * dpr, gap: GAP * dpr, ...COLORS },
      started && duration > 0 ? toPx(time) : -1,
      hover ? hover.x * dpr : null,
    )
  }, [bars, size, span, time, started, duration, hover])

  const at = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0
    const x = Math.min(span, Math.max(0, clientX - left))
    return { x, time: span > 0 ? (x / span) * duration : 0 }
  }
  const hovered = hover ? trackAt(entries, hover.time) : null

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label="Posición en el set"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={formatTime(time)}
      onMouseMove={(e) => setHover(at(e.clientX))}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => onSeek(at(e.clientX).time)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 60 : 10
        if (e.key === 'ArrowRight') onSeek(Math.min(duration, currentTime() + step))
        else if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime() - step))
        else return
        e.preventDefault()
      }}
      className="relative h-16 cursor-pointer"
    >
      <canvas
        ref={canvas}
        aria-hidden
        width={Math.round(size.w * size.dpr)}
        height={Math.round(size.h * size.dpr)}
        className="block size-full"
      />
      {hover && (
        <span
          aria-hidden
          className="pointer-events-none absolute -top-8 z-10 max-w-72 truncate border border-line-strong bg-ink/95 px-2 py-1 text-xs"
          style={hover.x > size.w - 260 ? { right: size.w - hover.x } : { left: hover.x }}
        >
          <span className="timecode text-signal">{formatTime(hover.time)}</span>
          <span className="ml-2 text-chalk">
            {hovered
              ? hovered.source === 'unknown'
                ? 'ID – ID'
                : `${hovered.artist} – ${hovered.title}`
              : 'Sin identificar'}
          </span>
        </span>
      )}
    </div>
  )
}
