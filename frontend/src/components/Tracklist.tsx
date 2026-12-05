import { useState } from 'react'

import { api } from '../api/bridge'
import type { Entry } from '../api/types'
import { safePreviewUrl } from '../lib/cover'
import { confidenceLevel, formatTime } from '../lib/format'
import { Suggestions } from './Community'
import { PreviewCover } from './PreviewCover'
import { ExternalLink } from './ui'

const LEVEL_TEXT = { high: 'alta', medium: 'media', low: 'baja' }
const LEVEL_COLOR = { high: 'bg-signal', medium: 'bg-signal/60', low: 'bg-warn/80' }

function ConfidenceMeter({ value, detections }: { value: number | null; detections: number }) {
  if (value === null) return null
  const level = confidenceLevel(value)
  const filled = Math.max(1, Math.round(value * 5))
  return (
    <span
      className="inline-flex items-end gap-[3px]"
      role="img"
      aria-label={`Confianza ${LEVEL_TEXT[level]} (${value.toFixed(2)}), ${detections} segmentos`}
      title={`Confianza ${value.toFixed(2)} · ${detections} segmentos`}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className={`w-[3px] ${i < filled ? LEVEL_COLOR[level] : 'bg-line-strong'}`}
          style={{ height: `${6 + i * 3}px` }}
        />
      ))}
    </span>
  )
}

function Timestamp({
  entry,
  withHours,
  onListen,
}: {
  entry: Entry
  withHours: boolean
  onListen?: (entry: Entry) => void
}) {
  const text = formatTime(entry.start_s, withHours)
  const base = 'timecode text-sm'
  // Con el reproductor del set, la hora hace sonar el set desde ahí (dentro de la app).
  if (onListen) {
    return (
      <button
        type="button"
        onClick={() => onListen(entry)}
        aria-label={`Escuchar el set desde ${text}`}
        title="Escuchar desde aquí"
        className={`${base} group/ts flex w-fit items-center gap-1.5 text-chalk transition-colors hover:text-signal`}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="-ml-4 size-2.5 opacity-0 transition-opacity duration-200 group-hover:opacity-60 group-hover/ts:!opacity-100"
        >
          <path d="M7 4.5v15l13-7.5z" fill="currentColor" />
        </svg>
        <span className="link">{text}</span>
      </button>
    )
  }
  if (!entry.timestamp_url) return <span className={`${base} text-fog`}>{text}</span>
  return (
    <ExternalLink
      url={entry.timestamp_url}
      label={`Abrir el set en ${text}`}
      className={`${base} link w-fit text-chalk transition-colors hover:text-signal`}
    >
      {text}
    </ExternalLink>
  )
}

function SearchLinks({ entry }: { entry: Entry }) {
  if (!entry.search) return null
  const name = `${entry.artist} – ${entry.title}`
  const search = entry.search
  const links: [keyof typeof search, string, string][] = [
    ['beatport', 'BP', 'Beatport'],
    ['spotify', 'SP', 'Spotify'],
    ['youtube', 'YT', 'YouTube'],
  ]
  return (
    <span className="flex gap-px opacity-60 transition-opacity duration-300 group-hover:opacity-100">
      {links.map(([key, short, site]) => (
        <ExternalLink
          key={key}
          url={search[key]}
          label={`Buscar ${name} en ${site}`}
          className="timecode grid size-8 place-items-center border border-line-strong text-[0.62rem] tracking-[0.08em] text-fog transition-colors duration-200 hover:border-paper hover:bg-paper hover:text-ink"
        >
          {short}
        </ExternalLink>
      ))}
    </span>
  )
}

/** Marca de «visto»: vale para ese track en todos los sets. */
function SeenToggle({ entry }: { entry: Entry }) {
  const [busy, setBusy] = useState(false)
  const seen = Boolean(entry.seen)
  const name = `${entry.artist} – ${entry.title}`
  const toggle = async () => {
    setBusy(true)
    try {
      await api.setSeen(entry.artist, entry.title, !seen)
    } catch (err) {
      console.error('Wave: no se pudo marcar el track', err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={seen}
      aria-label={seen ? `Quitar la marca de visto a ${name}` : `Marcar ${name} como visto`}
      title={seen ? 'Visto · pulsa para desmarcar' : 'Marcar como visto'}
      className={`grid size-8 place-items-center border transition-colors duration-200 disabled:opacity-50 ${
        seen
          ? 'border-signal bg-signal text-ink hover:border-paper hover:bg-paper'
          : 'border-line-strong text-fog/60 hover:border-paper hover:text-chalk'
      }`}
    >
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
        <path
          d="M5 12.5l4.5 4.5L19 7.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="square"
        />
      </svg>
    </button>
  )
}

/** Marca del track que suena en el reproductor del set. */
function NowBars({ moving }: { moving: boolean }) {
  return (
    <span aria-hidden className="flex h-[18px] items-end gap-[3px] text-signal">
      {[0, 260, 130, 390].map((delay) => (
        <span
          key={delay}
          className={`h-full w-[3px] origin-bottom bg-current ${moving ? 'animate-eq' : 'scale-y-50'}`}
          style={{ animationDelay: `-${delay}ms` }}
        />
      ))}
    </span>
  )
}

export function Tracklist({
  entries,
  live,
  highlight,
  onListen,
  nowPlaying = null,
  sounding = false,
}: {
  entries: Entry[]
  live: boolean
  highlight: number | null
  /** Si se pasa, la hora de cada track lo hace sonar en el reproductor del set. */
  onListen?: (entry: Entry) => void
  /** Track que suena en el reproductor del set (posición) y si suena o está en pausa. */
  nowPlaying?: number | null
  sounding?: boolean
}) {
  const withHours = entries.some((e) => e.start_s >= 3600)
  const [hideSeen, setHideSeen] = useState(false)
  const identified = entries.filter((e) => e.source !== 'unknown')
  const seenCount = identified.filter((e) => e.seen).length
  const playable = identified.filter((e) => safePreviewUrl(e.preview_url)).length
  // El track elegido desde el disco se muestra aunque esté visto y oculto.
  const shown = hideSeen ? entries.filter((e) => !e.seen || e.position === highlight) : entries

  if (entries.length === 0) {
    return (
      <p className="hatch border-b border-line px-5 py-14 text-center text-fog">
        {live
          ? 'Los tracks aparecerán aquí según se vayan identificando.'
          : 'No se ha identificado ningún track en este set.'}
      </p>
    )
  }

  return (
    <>
      {identified.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <p className="label flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <span className="timecode text-chalk">{seenCount}</span> de {identified.length} vistos
            </span>
            <span aria-hidden className="h-3 w-px bg-line-strong" />
            <span className="flex items-center gap-2">
              <span
                aria-hidden
                className="grid size-4 place-items-center rounded-full bg-ink text-paper ring-1 ring-white/20"
              >
                <svg viewBox="0 0 24 24" className="size-[7px] translate-x-[0.5px]">
                  <path d="M6 3.5v17l15-8.5z" fill="currentColor" />
                </svg>
              </span>
              {playable > 0 ? `${playable} con preescucha` : 'Sin preescuchas todavía'}
            </span>
          </p>
          <label className="label flex cursor-pointer items-center gap-2.5 hover:text-chalk">
            <input
              type="checkbox"
              checked={hideSeen}
              onChange={(e) => setHideSeen(e.target.checked)}
              className="size-3.5 accent-[var(--color-signal)]"
            />
            Ocultar vistos
          </label>
        </div>
      )}
      {hideSeen && shown.length === 0 && (
        <p className="hatch border-y border-line px-5 py-10 text-center text-fog">
          Ya has visto todos los tracks de este set.
        </p>
      )}
      <ol aria-label="Tracklist" aria-live={live ? 'polite' : undefined}>
        {shown.map((e, i) => {
          const unknown = e.source === 'unknown'
          const active = highlight === e.position
          const playing = nowPlaying === e.position
          return (
            <li
              key={`${e.position}-${e.start_s}`}
              id={`track-${e.position}`}
              style={live ? undefined : { animationDelay: `${Math.min(i, 14) * 35}ms` }}
              className={`group relative grid animate-rise scroll-mt-24 grid-cols-[2.75rem_4rem_1fr] items-center gap-x-5 gap-y-2 border-b border-line px-2 py-3.5 transition-colors duration-300 sm:grid-cols-[3.5rem_4.5rem_1fr_auto_auto] ${
                unknown ? 'hatch' : 'hover:bg-booth'
              } ${active ? '!bg-signal/[0.08]' : playing ? 'bg-signal/[0.04]' : ''}`}
              aria-current={playing ? 'true' : undefined}
            >
              {/* Filete que se dibuja en el borde al pasar o al seleccionar desde el disco. */}
              <span
                aria-hidden
                className={`absolute inset-y-0 left-0 w-0.5 origin-top bg-signal transition-transform duration-500 ease-[var(--ease-out-expo)] ${
                  active || playing ? 'scale-y-100' : 'scale-y-0 group-hover:scale-y-100'
                }`}
              />
              {playing ? (
                <span className="flex items-center" title={sounding ? 'Sonando' : 'En pausa'}>
                  <NowBars moving={sounding} />
                  <span className="sr-only">{sounding ? 'Sonando ahora' : 'En pausa'}</span>
                </span>
              ) : (
                <span
                  className={`display text-[1.9rem] transition-colors duration-300 ${
                    active ? 'text-signal' : 'text-chalk/20 group-hover:text-chalk/60'
                  }`}
                >
                  {String(e.position).padStart(2, '0')}
                </span>
              )}
              <Timestamp entry={e} withHours={withHours} onListen={onListen} />
              {unknown ? (
                <span className="flex min-w-0 items-center gap-4">
                  <span
                    aria-hidden
                    className="voice grid size-12 shrink-0 place-items-center border border-dashed border-line-strong text-2xl text-fog/70"
                  >
                    ?
                  </span>
                  <span className="min-w-0">
                    <span className="display text-xl text-fog">ID – ID</span>
                    <span className="ml-3 text-xs text-fog/80">
                      sin identificar · {formatTime(e.end_s - e.start_s)}
                    </span>
                  </span>
                </span>
              ) : (
                <span
                  className={`flex min-w-0 items-center gap-4 transition-opacity duration-300 ${
                    e.seen ? 'opacity-45 group-hover:opacity-90' : ''
                  }`}
                >
                  <PreviewCover
                    url={e.cover_url}
                    previewUrl={e.preview_url}
                    artist={e.artist}
                    title={e.title}
                    size={48}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[1.02rem] font-medium text-chalk">
                      {e.artist}
                    </span>
                    <span className="flex min-w-0 items-baseline gap-3">
                      <span className="truncate text-sm text-chalk/65">{e.title}</span>
                      {e.label && (
                        <span className="label hidden shrink-0 !text-[0.6rem] md:inline">
                          {e.label}
                        </span>
                      )}
                    </span>
                  </span>
                </span>
              )}
              <span className="col-start-3 sm:col-start-auto">
                {!unknown && <ConfidenceMeter value={e.confidence} detections={e.detections} />}
              </span>
              <span className="col-start-3 flex items-center gap-3 sm:col-start-auto">
                {!unknown && <SeenToggle entry={e} />}
                <SearchLinks entry={e} />
              </span>
              {unknown && <Suggestions hints={e.suggestions ?? []} />}
            </li>
          )
        })}
      </ol>
    </>
  )
}
