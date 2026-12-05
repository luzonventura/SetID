// Escuchar el set dentro de la app: la sección desplegable del reproductor (pantalla, lo que
// suena, los controles y la forma de onda) y el mini reproductor que aparece abajo al bajar
// por el tracklist.
//
// Del reproductor al tracklist: «Ir al track» lleva a la fila del track que suena.
// Del tracklist al reproductor: la pantalla del set hace sonar el track que se pulsa.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { api, BridgeError } from '../api/bridge'
import type { Entry, Job, PlayerSource } from '../api/types'
import { formatTime } from '../lib/format'
import {
  attachPlayer,
  currentTime,
  playFrom,
  seekTo,
  skipTarget,
  togglePlay,
  trackAt,
  usePlaybackClock,
  useSetPlayer,
  watchPlayer,
  type SetPlayerState,
} from '../lib/setPlayer'
import type { Waveform } from '../lib/waveform'
import { Cover } from './Cover'
import { ExternalLink, Notice } from './ui'
import { WaveScrubber } from './WaveScrubber'

const SOURCE_NAME = { youtube: 'YouTube', soundcloud: 'SoundCloud', file: 'Archivo', none: '' }

// --- Iconos -----------------------------------------------------------------------------

function Icon({ children, className = 'size-4' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {children}
    </svg>
  )
}
const PlayIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <path d="M7 4.5v15l13-7.5z" fill="currentColor" />
  </Icon>
)
const PauseIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <rect x="6" y="4.5" width="4.2" height="15" fill="currentColor" />
    <rect x="13.8" y="4.5" width="4.2" height="15" fill="currentColor" />
  </Icon>
)
const SkipIcon = ({ dir }: { dir: 1 | -1 }) => (
  <Icon className={`size-3.5 ${dir === -1 ? '-scale-x-100' : ''}`}>
    <path d="M5 5v14l10-7z" fill="currentColor" />
    <rect x="16" y="5" width="3" height="14" fill="currentColor" />
  </Icon>
)

// --- Piezas comunes ---------------------------------------------------------------------

const sounding = (s: SetPlayerState) => s.status === 'playing' || s.status === 'buffering'

function PlayButton({ big = false }: { big?: boolean }) {
  const status = useSetPlayer((s) => s.status)
  const on = status === 'playing' || status === 'buffering'
  const loading = status === 'loading' || status === 'buffering'
  return (
    <button
      type="button"
      onClick={togglePlay}
      aria-label={on ? 'Pausar el set' : 'Escuchar el set'}
      title={on ? 'Pausar (espacio)' : 'Escuchar (espacio)'}
      className={`relative grid shrink-0 place-items-center bg-paper text-ink transition-[background-color,scale] duration-200 hover:bg-signal active:scale-95 ${
        big ? 'size-12' : 'size-10'
      }`}
    >
      {on ? (
        <PauseIcon className={big ? 'size-5' : 'size-4'} />
      ) : (
        <PlayIcon className={`${big ? 'size-5' : 'size-4'} translate-x-px`} />
      )}
      {loading && (
        <span
          aria-hidden
          className="absolute inset-0 animate-spin border-2 border-transparent border-t-signal"
        />
      )}
    </button>
  )
}

function SkipButton({ entries, dir }: { entries: Entry[]; dir: 1 | -1 }) {
  const disabled = useSetPlayer((s) => skipTarget(entries, s.time, dir) === null)
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        const target = skipTarget(entries, currentTime(), dir)
        if (target !== null) playFrom(target)
      }}
      aria-label={dir === 1 ? 'Track siguiente' : 'Track anterior'}
      title={dir === 1 ? 'Track siguiente' : 'Track anterior'}
      className="grid size-10 shrink-0 place-items-center border border-line-strong text-chalk transition-colors duration-200 hover:border-paper hover:bg-paper hover:text-ink disabled:pointer-events-none disabled:opacity-30"
    >
      <SkipIcon dir={dir} />
    </button>
  )
}

function Clock({ duration, withHours }: { duration: number; withHours: boolean }) {
  const time = useSetPlayer((s) => Math.floor(s.time))
  return (
    <span className="timecode text-sm whitespace-nowrap text-chalk">
      {formatTime(time, withHours)}
      <span className="text-fog"> / {formatTime(duration, withHours)}</span>
    </span>
  )
}

/** Barra de progreso del set: muestra la posición y se puede pulsar para saltar. */
function Scrubber({ duration, className = '' }: { duration: number; className?: string }) {
  const time = usePlaybackClock()
  const pct = duration > 0 ? Math.min(100, (time / duration) * 100) : 0
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Posición en el set"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={formatTime(time)}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        seekTo(((e.clientX - box.left) / box.width) * duration)
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 60 : 10
        if (e.key === 'ArrowRight') seekTo(Math.min(duration, currentTime() + step))
        else if (e.key === 'ArrowLeft') seekTo(Math.max(0, currentTime() - step))
        else return
        e.preventDefault()
      }}
      className={`group relative h-4 cursor-pointer ${className}`}
    >
      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line-strong" />
      <span
        className="absolute top-1/2 left-0 h-[3px] -translate-y-1/2 bg-signal"
        style={{ width: `${pct}%` }}
      />
      <span
        aria-hidden
        className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 bg-paper transition-transform duration-150 group-hover:scale-125"
        style={{ left: `${pct}%` }}
      />
    </div>
  )
}

/** Lo que suena ahora, con el acceso a su fila del tracklist. */
function Playing({
  entries,
  onGoTo,
  compact = false,
}: {
  entries: Entry[]
  onGoTo(position: number): void
  compact?: boolean
}) {
  const position = useSetPlayer((s) => trackAt(entries, s.time)?.position ?? null)
  const on = useSetPlayer(sounding)
  const entry = entries.find((e) => e.position === position) ?? null
  const unknown = entry?.source === 'unknown'
  const name = entry && !unknown ? `${entry.artist} – ${entry.title}` : null

  const body = (
    <>
      {entry && !unknown ? (
        <Cover
          url={entry.cover_url}
          artist={entry.artist}
          title={entry.title}
          size={compact ? 40 : 56}
        />
      ) : (
        <span
          aria-hidden
          className={`voice grid shrink-0 place-items-center border border-dashed border-line-strong text-fog/70 ${
            compact ? 'size-10 text-lg' : 'size-14 text-2xl'
          }`}
        >
          ?
        </span>
      )}
      <span className="min-w-0 flex-1 text-left">
        <span className="label flex items-center gap-2 !text-signal">
          {on && <span className="size-1.5 animate-pulse-dot rounded-full bg-signal" />}
          {on ? 'Sonando' : 'En pausa'}
          {entry && (
            <span className="timecode text-fog">{String(entry.position).padStart(2, '0')}</span>
          )}
        </span>
        <span
          className={`block truncate ${compact ? 'text-sm font-medium' : 'display mt-1 text-2xl'}`}
        >
          {name ? entry?.artist : unknown ? 'ID – ID' : 'Sin identificar en este tramo'}
        </span>
        {name && (
          <span
            className={`block truncate ${compact ? 'text-xs text-chalk/65' : 'voice text-lg leading-tight text-fog'}`}
          >
            {entry?.title}
          </span>
        )}
      </span>
    </>
  )

  if (!entry) return <div className="flex min-w-0 items-center gap-3">{body}</div>
  return (
    <button
      type="button"
      onClick={() => onGoTo(entry.position)}
      title="Ir a este track en el tracklist"
      aria-label={`Ir en el tracklist a ${name ?? 'este tramo sin identificar'}`}
      className="group/go flex min-w-0 flex-1 items-center gap-3"
    >
      {body}
      <span
        aria-hidden
        className={`label shrink-0 transition-colors group-hover/go:!text-chalk ${compact ? 'hidden sm:block' : ''}`}
      >
        Ir al track →
      </span>
    </button>
  )
}

// --- Sección del reproductor --------------------------------------------------------------

export interface WaveformState {
  building: boolean
  error: string | null
  /** Se puede dibujar (el set está analizado y aún no tiene onda). */
  canBuild: boolean
  onBuild(): void
}

/** Carátula grande del track que suena (pantalla para los archivos propios). */
function NowCover({ entries }: { entries: Entry[] }) {
  const position = useSetPlayer((s) => trackAt(entries, s.time)?.position ?? null)
  const entry = entries.find((e) => e.position === position && e.source !== 'unknown')
  return entry ? (
    <Cover
      url={entry.cover_url}
      artist={entry.artist}
      title={entry.title}
      size="fill"
      rounded=""
      className="aspect-square w-full max-w-64"
    />
  ) : (
    <span
      aria-hidden
      className="voice grid aspect-square w-full max-w-64 place-items-center border border-dashed border-line-strong text-6xl text-fog/50"
    >
      ?
    </span>
  )
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`size-3.5 transition-transform duration-500 ease-[var(--ease-out-expo)] ${open ? 'rotate-180' : ''}`}
    >
      <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

/**
 * Escuchar el set: una sección desplegable antes del tracklist. Plegada es una línea con el
 * play, lo que suena y el tiempo; abierta muestra el reproductor (vídeo de YouTube, widget de
 * SoundCloud o la carátula, para los archivos), los controles y la forma de onda para
 * moverse por el set. El reproductor no se desmonta al plegarla: sigue sonando.
 */
export function SetDeck({
  job,
  entries,
  onGoTo,
  sectionRef,
  waveform,
  waveState,
}: {
  job: Job
  entries: Entry[]
  onGoTo(position: number): void
  /** Para saber si la sección está a la vista (si no, se muestra el mini reproductor). */
  sectionRef?: (el: HTMLElement | null) => void
  waveform: Waveform | null
  waveState: WaveformState
}) {
  const [source, setSource] = useState<PlayerSource | null>(null)
  // Plegada al entrar en cada set; se abre sola al darle al play (y luego manda el usuario).
  const [openJob, setOpenJob] = useState<number | null>(null)
  const open = openJob === job.id
  // Abierta sin animación: cuando se abre fuera de la vista, para compensar el scroll de golpe.
  const [instant, setInstant] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const section = useRef<HTMLElement | null>(null)
  // Borde inferior de la sección antes de abrirla sola estando por encima de la vista.
  const anchor = useRef<number | null>(null)
  const ownRef = useCallback(
    (el: HTMLElement | null) => {
      section.current = el
      sectionRef?.(el)
    },
    [sectionRef],
  )
  const status = useSetPlayer((s) => (s.jobId === job.id ? s.status : 'idle'))
  const error = useSetPlayer((s) => (s.jobId === job.id ? s.error : null))
  const started = useSetPlayer((s) => s.jobId === job.id && s.started)
  const duration = useSetPlayer((s) => s.duration) ?? job.duration_s ?? 0
  const withHours = duration >= 3600

  useEffect(() => {
    let alive = true
    api.openPlayer(job.id).then(
      (s) => alive && setSource(s),
      (e) =>
        alive &&
        setSource({
          kind: 'none',
          reason: e instanceof BridgeError ? e.message : 'No se ha podido preparar el reproductor.',
        }),
    )
    return () => {
      alive = false
    }
  }, [job.id])

  useEffect(() => {
    if (!source) return
    return attachPlayer(job.id, source, screen.current)
  }, [job.id, source])

  // Al empezar a sonar este set (desde el play, la onda, un bloque o la hora de un track), se
  // abre. Si la sección queda por encima de la vista (estás en el tracklist), se abre de golpe
  // y se compensa el scroll para que la página no salte.
  useEffect(() => {
    let playing = false
    return watchPlayer((s) => {
      const now = s.jobId === job.id && s.started
      if (now && !playing) {
        const box = section.current?.getBoundingClientRect()
        anchor.current = box && box.top < 0 ? box.bottom : null
        setInstant(anchor.current !== null)
        setOpenJob(job.id)
      }
      playing = now
    })
  }, [job.id])

  useLayoutEffect(() => {
    const before = anchor.current
    const box = section.current?.getBoundingClientRect()
    anchor.current = null
    // Si el navegador ya ha anclado el scroll, la diferencia es 0.
    if (open && before !== null && box) window.scrollBy(0, box.bottom - before)
  }, [open])

  const toggle = () => {
    setInstant(false)
    setOpenJob(open ? null : job.id)
  }

  const kind = source?.kind
  const embedded = kind === 'youtube' || kind === 'soundcloud'
  const usable = kind !== undefined && kind !== 'none' && status !== 'error'
  const openOriginal =
    kind === 'youtube'
      ? `https://www.youtube.com/watch?v=${source?.video_id}&t=${Math.floor(currentTime())}s`
      : kind === 'soundcloud'
        ? `${source?.url}#t=${Math.floor(currentTime())}`
        : null

  return (
    <section ref={ownRef} aria-labelledby="player-title" className="border-y border-line">
      {/* Cabecera: siempre a la vista, también con la sección plegada. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4">
        {usable && <PlayButton big />}
        <div className="min-w-0 flex-1">
          {started && !open ? (
            <Playing entries={entries} onGoTo={onGoTo} compact />
          ) : (
            <>
              <h2 id="player-title" className="display text-[clamp(1.8rem,3vw,2.6rem)]">
                Escuchar el set
              </h2>
              <p className="label mt-1">
                {!source
                  ? 'Preparando el reproductor…'
                  : usable
                    ? `${SOURCE_NAME[kind as 'youtube' | 'soundcloud' | 'file']} · sincronizado con el tracklist`
                    : 'No disponible'}
              </p>
            </>
          )}
          {started && !open && (
            <span id="player-title" className="sr-only">
              Escuchar el set
            </span>
          )}
        </div>
        {usable && started && <Clock duration={duration} withHours={withHours} />}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="player-body"
          className="label flex items-center gap-2 !text-chalk transition-colors hover:!text-signal"
        >
          {open ? 'Plegar' : 'Abrir el reproductor'}
          <Chevron open={open} />
        </button>
      </div>

      {/* Cuerpo desplegable (se anima la altura con grid; el contenido sigue montado). */}
      <div
        id="player-body"
        inert={!open}
        className={`grid ${instant ? '' : 'transition-[grid-template-rows,opacity] duration-500 ease-[var(--ease-out-expo)]'} ${
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="grid gap-8 pt-2 pb-8 lg:grid-cols-12 lg:gap-10">
            {/* Pantalla: el reproductor oficial tiene que verse (lo piden YouTube y SoundCloud). */}
            <div className="lg:col-span-5">
              {embedded ? (
                // YouTube y SoundCloud con el mismo recuadro 16:9: los dos sets se ven igual.
                <div
                  ref={screen}
                  className="aspect-video overflow-hidden border border-line bg-black"
                />
              ) : kind === 'file' ? (
                <NowCover entries={entries} />
              ) : null}
              {(kind === 'none' || status === 'error') && (
                <Notice tone={kind === 'none' ? 'info' : 'warn'}>
                  {error ?? source?.reason ?? 'No se puede reproducir este set.'}
                  {openOriginal && (
                    <>
                      {' '}
                      <ExternalLink
                        url={openOriginal}
                        className="link whitespace-nowrap text-chalk"
                      >
                        Abrir en {SOURCE_NAME[kind as 'youtube' | 'soundcloud']} ↗
                      </ExternalLink>
                    </>
                  )}
                </Notice>
              )}
            </div>

            {usable && (
              <div className="flex min-w-0 flex-col justify-center gap-6 lg:col-span-7 lg:justify-between">
                {started ? (
                  <Playing entries={entries} onGoTo={onGoTo} />
                ) : (
                  <p className="max-w-md text-sm leading-relaxed text-fog">
                    Dale al play, pulsa en la onda o en la hora de cualquier track para escucharlo
                    desde ahí. Desde lo que suena, «Ir al track» te lleva a su fila del tracklist.
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <SkipButton entries={entries} dir={-1} />
                  <PlayButton big />
                  <SkipButton entries={entries} dir={1} />
                  <span className="ml-auto">
                    <Clock duration={duration} withHours={withHours} />
                  </span>
                </div>
                {duration > 0 &&
                  (waveform ? (
                    <WaveScrubber
                      wave={waveform}
                      duration={duration}
                      entries={entries}
                      started={started}
                      onSeek={playFrom}
                    />
                  ) : (
                    <div className="space-y-4">
                      <Scrubber duration={duration} />
                      <WaveformNote state={waveState} />
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

/** Sin onda todavía: se dibuja sola (archivos) o con un botón (enlaces, descarga el audio). */
function WaveformNote({ state }: { state: WaveformState }) {
  if (state.building) {
    return (
      <p role="status" className="label flex items-center gap-3 !text-signal">
        <span className="relative h-px w-16 overflow-hidden bg-line-strong">
          <span className="absolute inset-y-0 w-1/3 animate-scan bg-signal" />
        </span>
        Dibujando la onda del set…
      </p>
    )
  }
  if (!state.canBuild && !state.error) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <button type="button" className="btn-ghost" onClick={state.onBuild}>
        {state.error ? 'Reintentar' : 'Dibujar la onda'}
      </button>
      <p className={`max-w-md text-xs leading-relaxed ${state.error ? 'text-warn' : 'text-fog'}`}>
        {state.error ??
          'Este set se analizó antes de que existiera la onda. Para dibujarla se descarga el audio un momento (sin gastar consultas) y se borra.'}
      </p>
    </div>
  )
}

// --- Mini reproductor -------------------------------------------------------------------

export function MiniPlayer({
  entries,
  duration,
  onGoTo,
}: {
  entries: Entry[]
  duration: number
  onGoTo(position: number): void
}) {
  const withHours = duration >= 3600
  return (
    <div
      role="region"
      aria-label="Mini reproductor del set"
      className="fixed inset-x-0 bottom-0 z-30 animate-rise border-t border-line-strong bg-ink/95 [animation-duration:0.4s]"
    >
      <Scrubber duration={duration} className="-mt-2" />
      <div className="mx-auto flex max-w-[1400px] items-center gap-4 px-5 pb-3 sm:px-10">
        <div className="flex items-center gap-1.5">
          <SkipButton entries={entries} dir={-1} />
          <PlayButton />
          <SkipButton entries={entries} dir={1} />
        </div>
        <Playing entries={entries} onGoTo={onGoTo} compact />
        <span className="hidden md:block">
          <Clock duration={duration} withHours={withHours} />
        </span>
      </div>
    </div>
  )
}
