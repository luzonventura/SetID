// Vista general del set, como la forma de onda resumida de un CDJ: un bloque por track,
// los ID – ID rayados y, mientras se analiza, el cabezal avanzando.
//
// Con el reproductor del set, también sirve para moverse por él: pulsar un bloque hace sonar
// su track, pulsar en cualquier otro punto salta ahí, y el cabezal sigue lo que suena.

import type { Entry } from '../api/types'
import { confidenceLevel, formatTime } from '../lib/format'
import { usePlaybackClock } from '../lib/setPlayer'

const FILL = { high: 'bg-signal', medium: 'bg-signal/65', low: 'bg-signal/35' }

function ticks(duration: number): number[] {
  const step = duration > 2 * 3600 ? 1800 : duration > 3600 ? 900 : duration > 1200 ? 600 : 300
  const out: number[] = []
  for (let t = step; t < duration; t += step) out.push(t)
  return out
}

/** Cabezal del reproductor: se mueve a cada fotograma (sin volver a pintar los bloques). */
function Playhead({ duration }: { duration: number }) {
  const time = usePlaybackClock()
  const pct = Math.min(100, Math.max(0, (time / duration) * 100))
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0 left-0 z-10 w-full will-change-transform"
      style={{ transform: `translateX(${pct}%)` }}
    >
      <span className="absolute inset-y-0 left-0 w-0.5 -translate-x-1/2 bg-paper shadow-[0_0_10px_rgb(236_232_224/0.6)]" />
      <span className="absolute -top-px left-0 size-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-paper" />
    </div>
  )
}

export function SetTimeline({
  duration,
  entries,
  scannedS,
  onSelect,
  onSeek,
  started = false,
}: {
  duration: number
  entries: Entry[]
  /** Hasta dónde se ha analizado (solo mientras el trabajo está en curso). */
  scannedS: number | null
  onSelect(position: number): void
  /** Si se pasa, hay reproductor: pulsar en un punto hace sonar el set desde ahí. */
  onSeek?: (seconds: number) => void
  /** El reproductor ya ha sonado: se ve su cabezal. */
  started?: boolean
}) {
  if (duration <= 0) return null
  const pct = (s: number) => `${Math.min(100, Math.max(0, (s / duration) * 100))}%`

  return (
    <div className="select-none">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <p className="label">Vista general</p>
        <p className="label text-right">
          {onSeek ? 'Pulsa un bloque para escuchar su track' : 'Pulsa un bloque para ir a su track'}
        </p>
      </div>
      <div className="relative h-16 overflow-hidden border-y border-line-strong">
        {/* Fondo pulsable: salta a ese punto del set. Con teclado se usa la barra de posición
            del reproductor, así que este no entra en el orden de tabulación. */}
        {onSeek && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Escuchar el set desde este punto"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              onSeek(((e.clientX - box.left) / box.width) * duration)
            }}
            className="absolute inset-0 cursor-pointer"
          />
        )}
        {/* Zona aún sin analizar */}
        {scannedS !== null && (
          <div
            className="hatch absolute inset-y-0 right-0 bg-ink/70"
            style={{ left: pct(scannedS) }}
            aria-hidden
          />
        )}
        {entries.map((e) => {
          const unknown = e.source === 'unknown'
          const name = unknown ? 'ID – ID' : `${e.artist} – ${e.title}`
          return (
            <button
              key={e.position}
              type="button"
              onClick={() => onSelect(e.position)}
              title={`${formatTime(e.start_s)}  ${name}`}
              aria-label={`${onSeek ? 'Escuchar' : 'Ir al'} ${e.position}: ${name}, ${formatTime(e.start_s)}`}
              className={`absolute inset-y-2.5 origin-bottom transition-[transform,background-color] duration-300 ease-[var(--ease-out-expo)] hover:scale-y-[1.3] hover:!bg-paper focus-visible:z-10 ${
                unknown ? 'hatch bg-deck' : FILL[confidenceLevel(e.confidence)]
              }`}
              style={{
                left: `calc(${pct(e.start_s)} + 1px)`,
                width: `max(3px, calc(${pct(e.end_s - e.start_s)} - 3px))`,
              }}
            />
          )
        })}
        {scannedS !== null && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-full transition-transform duration-700 ease-linear will-change-transform"
            style={{ transform: `translateX(${pct(scannedS)})` }}
          >
            <span className="absolute inset-y-0 left-0 w-px bg-paper" />
            <span className="absolute -left-[3px] top-0 size-[7px] bg-paper" />
          </div>
        )}
        {onSeek && started && <Playhead duration={duration} />}
      </div>
      <div className="ruler h-1.5 opacity-60" aria-hidden />
      <div className="relative mt-1.5 h-4" aria-hidden>
        <span className="timecode absolute left-0 text-[10px] text-fog">0:00</span>
        {ticks(duration).map((t) => (
          <span
            key={t}
            className="timecode absolute -translate-x-1/2 text-[10px] text-fog/70"
            style={{ left: pct(t) }}
          >
            {formatTime(t)}
          </span>
        ))}
        <span className="timecode absolute right-0 text-[10px] text-fog">
          {formatTime(duration)}
        </span>
      </div>
    </div>
  )
}
