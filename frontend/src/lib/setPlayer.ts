// Reproductor del set dentro de la app.
//
// Un único reproductor a la vez, guardado fuera de React (como las preescuchas) para que el
// panel, el mini reproductor, el tracklist, la línea de tiempo y el plato lean el mismo
// estado. Tres motores con la misma interfaz:
//
// * YouTube: reproductor oficial incrustado (youtube-nocookie), controlado con mensajes
//   (postMessage). No se carga ningún script de YouTube en la app.
// * SoundCloud: su widget oficial, también por mensajes.
// * Archivo propio: un <audio> que lee el archivo del disco a través del servidor local.

import { useEffect, useState, useSyncExternalStore } from 'react'

import type { Entry, PlayerSource } from '../api/types'
import { claimAudio, registerPauser } from './audioFocus'

export type PlayerStatus =
  'idle' | 'loading' | 'ready' | 'playing' | 'buffering' | 'paused' | 'ended' | 'error'

export interface SetPlayerState {
  jobId: number | null
  kind: PlayerSource['kind'] | null
  status: PlayerStatus
  /** Último tiempo conocido (s) y cuándo se supo (performance.now()). */
  time: number
  at: number
  duration: number | null
  error: string | null
  /** Ha sonado alguna vez (para mostrar el mini reproductor). */
  started: boolean
}

interface Engine {
  play(): void
  pause(): void
  seek(seconds: number): void
  destroy(): void
}

interface Report {
  time(seconds: number): void
  duration(seconds: number): void
  status(status: PlayerStatus): void
  error(message: string): void
}

const IDLE: SetPlayerState = {
  jobId: null,
  kind: null,
  status: 'idle',
  time: 0,
  at: 0,
  duration: null,
  error: null,
  started: false,
}

let state: SetPlayerState = IDLE
let engine: Engine | null = null
const listeners = new Set<() => void>()

function set(next: Partial<SetPlayerState>): void {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

const now = () => performance.now()

/** Tiempo actual, interpolado entre los avisos del reproductor (que llegan a ~4 Hz). */
export function currentTime(s: SetPlayerState = state): number {
  const t = s.status === 'playing' ? s.time + (now() - s.at) / 1000 : s.time
  return s.duration ? Math.min(t, s.duration) : t
}

const isSounding = (status: PlayerStatus) => status === 'playing' || status === 'buffering'

function reporter(jobId: number): Report {
  const live = () => state.jobId === jobId
  return {
    time: (seconds) => {
      if (live() && Number.isFinite(seconds)) set({ time: Math.max(0, seconds), at: now() })
    },
    duration: (seconds) => {
      if (live() && Number.isFinite(seconds) && seconds > 0) set({ duration: seconds })
    },
    status: (status) => {
      if (!live() || status === state.status) return
      // Al cambiar de estado se congela el tiempo interpolado hasta el siguiente aviso.
      const time = currentTime()
      if (status === 'playing') claimAudio('set')
      set({
        status,
        time,
        at: now(),
        started: state.started || isSounding(status),
        error: status === 'error' ? state.error : null,
      })
    },
    error: (message) => {
      if (live()) set({ status: 'error', error: message })
    },
  }
}

// --- Motores --------------------------------------------------------------------------------

function frame(src: string, title: string, allow: string): HTMLIFrameElement {
  const iframe = document.createElement('iframe')
  iframe.src = src
  iframe.title = title
  iframe.allow = allow
  iframe.referrerPolicy = 'strict-origin-when-cross-origin'
  // Aislado: puede ejecutar su reproductor, pero no navegar la ventana de la app (que tiene
  // el puente con Python) ni abrir ventanas nuevas.
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation')
  iframe.className = 'block size-full border-0'
  return iframe
}

function parse(data: unknown): Record<string, unknown> | null {
  try {
    const value = typeof data === 'string' ? JSON.parse(data) : data
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const YT_ORIGIN = 'https://www.youtube-nocookie.com'
// Estados del reproductor de YouTube: -1 sin empezar, 0 terminado, 1 sonando, 2 en pausa,
// 3 cargando, 5 preparado.
const YT_STATES: Record<number, PlayerStatus> = {
  [-1]: 'ready',
  0: 'ended',
  1: 'playing',
  2: 'paused',
  3: 'buffering',
  5: 'ready',
}

function youtubeError(code: unknown): string {
  switch (code) {
    case 100:
      return 'El vídeo ya no existe o es privado.'
    case 101:
    case 150:
      return 'Quien subió el vídeo no permite reproducirlo fuera de YouTube.'
    case 153:
      return 'YouTube no ha aceptado el reproductor en esta ventana.'
    default:
      return `YouTube no ha podido reproducir el vídeo (código ${String(code)}).`
  }
}

function youtubeEngine(videoId: string, container: HTMLElement, report: Report): Engine {
  const params = new URLSearchParams({
    enablejsapi: '1',
    playsinline: '1',
    rel: '0',
    iv_load_policy: '3',
    origin: location.origin,
  })
  const iframe = frame(
    `${YT_ORIGIN}/embed/${encodeURIComponent(videoId)}?${params}`,
    'Reproductor de YouTube',
    'autoplay; encrypted-media; picture-in-picture; fullscreen',
  )
  container.appendChild(iframe)

  let ready = false
  const queue: string[] = []
  const post = (message: string) => iframe.contentWindow?.postMessage(message, YT_ORIGIN)
  const command = (func: string, args: unknown[] = []) => {
    const message = JSON.stringify({ event: 'command', func, args, id: 'wave', channel: 'widget' })
    if (ready) post(message)
    else queue.push(message)
  }
  // Apretón de manos: se repite hasta que el reproductor contesta.
  const listening = JSON.stringify({ event: 'listening', id: 'wave', channel: 'widget' })
  let handshake: ReturnType<typeof setInterval> | undefined
  const onLoad = () => {
    post(listening)
    clearInterval(handshake)
    handshake = setInterval(() => post(listening), 250)
    setTimeout(() => clearInterval(handshake), 20000)
  }
  iframe.addEventListener('load', onLoad)

  const onMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow || event.origin !== YT_ORIGIN) return
    const data = parse(event.data)
    if (!data) return
    if (!ready) {
      ready = true
      clearInterval(handshake)
      for (const message of queue.splice(0)) post(message)
    }
    if (data.event === 'infoDelivery' || data.event === 'initialDelivery') {
      const info = (data.info ?? {}) as Record<string, unknown>
      if (typeof info.duration === 'number') report.duration(info.duration)
      if (typeof info.currentTime === 'number') report.time(info.currentTime)
      if (typeof info.playerState === 'number' && info.playerState in YT_STATES) {
        report.status(YT_STATES[info.playerState])
      }
    } else if (data.event === 'onReady') {
      report.status('ready')
    } else if (data.event === 'onStateChange' && typeof data.info === 'number') {
      if (data.info in YT_STATES) report.status(YT_STATES[data.info])
    } else if (data.event === 'onError') {
      report.error(youtubeError(data.info))
    }
  }
  window.addEventListener('message', onMessage)

  return {
    play: () => command('playVideo'),
    pause: () => command('pauseVideo'),
    seek: (seconds) => command('seekTo', [seconds, true]),
    destroy: () => {
      window.removeEventListener('message', onMessage)
      iframe.removeEventListener('load', onLoad)
      clearInterval(handshake)
      iframe.remove()
    },
  }
}

const SC_ORIGIN = 'https://w.soundcloud.com'
const SC_EVENTS = ['ready', 'play', 'pause', 'finish', 'playProgress', 'error']

function soundcloudEngine(url: string, container: HTMLElement, report: Report): Engine {
  const params = new URLSearchParams({
    url,
    auto_play: 'false',
    hide_related: 'true',
    show_comments: 'false',
    show_reposts: 'false',
    show_teaser: 'false',
    buying: 'false',
    sharing: 'false',
    download: 'false',
    // Versión «visual»: la carátula ocupa todo el recuadro, con el mismo encuadre 16:9 que
    // el vídeo de YouTube.
    visual: 'true',
    color: '#7dd3fc',
  })
  const iframe = frame(`${SC_ORIGIN}/player/?${params}`, 'Reproductor de SoundCloud', 'autoplay')
  container.appendChild(iframe)

  let ready = false
  const queue: string[] = []
  const post = (message: string) => iframe.contentWindow?.postMessage(message, SC_ORIGIN)
  const send = (method: string, value?: unknown) => {
    const message = JSON.stringify(value === undefined ? { method } : { method, value })
    if (ready) post(message)
    else queue.push(message)
  }
  const subscribe = () => {
    for (const event of SC_EVENTS)
      post(JSON.stringify({ method: 'addEventListener', value: event }))
  }
  let handshake: ReturnType<typeof setInterval> | undefined
  const onLoad = () => {
    subscribe()
    clearInterval(handshake)
    handshake = setInterval(subscribe, 400)
    setTimeout(() => clearInterval(handshake), 20000)
  }
  iframe.addEventListener('load', onLoad)

  const onMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow || event.origin !== SC_ORIGIN) return
    const data = parse(event.data)
    if (!data) return
    const value = data.value as Record<string, unknown> | number | undefined
    switch (data.method) {
      case 'ready':
        if (!ready) {
          ready = true
          clearInterval(handshake)
          for (const message of queue.splice(0)) post(message)
          post(JSON.stringify({ method: 'getDuration' }))
          report.status('ready')
        }
        break
      case 'getDuration':
        if (typeof value === 'number') report.duration(value / 1000)
        break
      case 'playProgress':
        if (value && typeof value === 'object' && typeof value.currentPosition === 'number') {
          report.time(value.currentPosition / 1000)
        }
        break
      case 'play':
        report.status('playing')
        break
      case 'pause':
        report.status('paused')
        break
      case 'finish':
        report.status('ended')
        break
      case 'error':
        report.error('SoundCloud no ha podido reproducir el track.')
        break
    }
  }
  window.addEventListener('message', onMessage)

  return {
    play: () => send('play'),
    pause: () => send('pause'),
    seek: (seconds) => send('seekTo', Math.round(seconds * 1000)),
    destroy: () => {
      window.removeEventListener('message', onMessage)
      iframe.removeEventListener('load', onLoad)
      clearInterval(handshake)
      iframe.remove()
    },
  }
}

function fileEngine(url: string, report: Report): Engine {
  const audio = new Audio()
  audio.preload = 'metadata'
  audio.src = url
  let pendingSeek: number | null = null
  const on = (name: string, handler: () => void) => audio.addEventListener(name, handler)
  on('loadedmetadata', () => {
    report.duration(audio.duration)
    if (pendingSeek !== null) {
      audio.currentTime = pendingSeek
      pendingSeek = null
    }
    report.status('ready')
  })
  on('timeupdate', () => report.time(audio.currentTime))
  on('playing', () => report.status('playing'))
  on('waiting', () => report.status('buffering'))
  on('pause', () => {
    if (!audio.ended) report.status('paused')
  })
  on('ended', () => report.status('ended'))
  on('error', () => {
    const code = audio.error?.code
    report.error(
      code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE
        ? 'Este archivo no se puede reproducir dentro de la app.'
        : 'No se ha podido leer el archivo.',
    )
  })
  return {
    play: () => {
      try {
        const started = audio.play() as Promise<void> | undefined
        started?.catch(() => report.status('paused'))
      } catch {
        report.status('paused')
      }
    },
    pause: () => audio.pause(),
    seek: (seconds) => {
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) audio.currentTime = seconds
      else pendingSeek = seconds
    },
    destroy: () => {
      audio.pause()
      audio.removeAttribute('src')
      try {
        audio.load()
      } catch {
        // jsdom no implementa load(); en la app no falla.
      }
    },
  }
}

// --- API ------------------------------------------------------------------------------------

/**
 * Prepara el reproductor del set ``jobId``. Los reproductores incrustados se meten en
 * ``container`` (que tiene que quedarse en la página). Devuelve la función que lo desmonta.
 */
export function attachPlayer(
  jobId: number,
  source: PlayerSource,
  container: HTMLElement | null,
): () => void {
  detachPlayer()
  if (source.kind === 'none') {
    set({ ...IDLE, jobId, kind: 'none', status: 'error', error: source.reason ?? null })
    return () => {
      if (state.jobId === jobId) detachPlayer()
    }
  }
  set({ ...IDLE, jobId, kind: source.kind, status: 'loading' })
  const report = reporter(jobId)
  if (source.kind === 'youtube' && source.video_id && container) {
    engine = youtubeEngine(source.video_id, container, report)
  } else if (source.kind === 'soundcloud' && source.url && container) {
    engine = soundcloudEngine(source.url, container, report)
  } else if (source.kind === 'file' && source.url) {
    engine = fileEngine(source.url, report)
  } else {
    set({ status: 'error', error: 'No se puede reproducir este set.' })
  }
  const mine = engine
  return () => {
    if (engine === mine) detachPlayer()
  }
}

function detachPlayer(): void {
  engine?.destroy()
  engine = null
  if (state !== IDLE) {
    state = IDLE
    for (const listener of listeners) listener()
  }
}

/** Reproduce el set desde ``seconds``. */
export function playFrom(seconds: number): void {
  if (!engine) return
  claimAudio('set')
  set({ time: Math.max(0, seconds), at: now() })
  engine.seek(Math.max(0, seconds))
  engine.play()
}

export function seekTo(seconds: number): void {
  if (!engine) return
  set({ time: Math.max(0, seconds), at: now() })
  engine.seek(Math.max(0, seconds))
}

export function togglePlay(): void {
  if (!engine) return
  if (isSounding(state.status)) {
    engine.pause()
    return
  }
  claimAudio('set')
  if (state.status === 'ended') engine.seek(0)
  engine.play()
}

export function canPlay(s: SetPlayerState = state): boolean {
  return engine !== null && s.status !== 'error'
}

// Si empieza una preescucha, el set se pausa.
registerPauser('set', () => {
  if (engine && isSounding(state.status)) engine.pause()
})

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Avisa de cada cambio del reproductor (para reaccionar a él, no para pintarlo). */
export function watchPlayer(listener: (s: SetPlayerState) => void): () => void {
  return subscribe(() => listener(state))
}

/** Estado del reproductor, o una parte (si ``select`` devuelve un valor simple, el
 * componente solo se vuelve a pintar cuando ese valor cambia). */
export function useSetPlayer(): SetPlayerState
export function useSetPlayer<T>(select: (s: SetPlayerState) => T): T
export function useSetPlayer<T>(select?: (s: SetPlayerState) => T): T | SetPlayerState {
  return useSyncExternalStore(subscribe, () => (select ? select(state) : state))
}

/** Tiempo actual a cada fotograma mientras suena (para cabezales y barras sin saltos). */
export function usePlaybackClock(): number {
  // Se vuelve a pintar con cada aviso del reproductor y, mientras suena, a cada fotograma;
  // el tiempo se calcula al pintar (interpolado desde el último aviso).
  const [, setFrame] = useState(0)
  const playing = useSetPlayer((s) => s.status === 'playing')
  useSetPlayer((s) => s.time)
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      setFrame((n) => n + 1)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])
  return currentTime()
}

// --- Tracks y tiempo ------------------------------------------------------------------------

/** El track que suena en ``seconds``: el último que ha empezado, si no ha pasado de largo. */
export function trackAt(entries: readonly Entry[], seconds: number): Entry | null {
  let found: Entry | null = null
  for (const e of entries) {
    if (e.start_s <= seconds + 0.25) found = e
    else break
  }
  // Pasado el final del track (más un margen por la transición) es un tramo sin nada.
  return found && seconds <= found.end_s + 20 ? found : null
}

/** Inicio del track siguiente o anterior (como en un reproductor de CD: «anterior» vuelve
 * al principio del actual si ya lleva unos segundos). */
export function skipTarget(entries: readonly Entry[], seconds: number, dir: 1 | -1): number | null {
  const starts = entries.map((e) => e.start_s).sort((a, b) => a - b)
  if (dir === 1) return starts.find((s) => s > seconds + 0.5) ?? null
  const previous = starts.filter((s) => s <= seconds + 0.25)
  const current = previous.at(-1)
  if (current === undefined) return 0
  if (seconds - current > 3) return current
  return previous.at(-2) ?? 0
}
