// Forma de onda del set: tres bandas (graves, medios, agudos) de 0 a 255 por columna.

import type { WaveformData } from '../api/types'

export interface Waveform {
  buckets: number
  low: Uint8Array
  mid: Uint8Array
  high: Uint8Array
}

export function decodeWaveform(data: WaveformData): Waveform | null {
  try {
    const raw = atob(data.bands)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    const n = data.buckets
    if (n <= 0 || bytes.length !== n * 3) return null
    return {
      buckets: n,
      low: bytes.subarray(0, n),
      mid: bytes.subarray(n, 2 * n),
      high: bytes.subarray(2 * n),
    }
  } catch {
    return null
  }
}

/**
 * Altura (0-1) de cada barra, como en SoundCloud: una barra por cada pocos píxeles, con la
 * energía del tramo (la banda más fuerte, con algo menos de peso en los agudos).
 */
export function barHeights(wave: Waveform, bars: number): Float32Array {
  const heights = new Float32Array(bars)
  for (let b = 0; b < bars; b++) {
    const from = Math.floor((b * wave.buckets) / bars)
    const to = Math.max(from + 1, Math.floor(((b + 1) * wave.buckets) / bars))
    let sum = 0
    for (let i = from; i < to; i++) {
      sum += Math.max(wave.low[i], wave.mid[i] * 0.95, wave.high[i] * 0.85)
    }
    heights[b] = sum / (to - from) / 255
  }
  // Se estira entre lo más flojo y lo más fuerte del set con una curva suave, para que se
  // noten los cortes y las subidas aunque el set venga muy comprimido (como en SoundCloud).
  const sorted = Float32Array.from(heights).sort()
  const low = sorted[Math.floor(sorted.length * 0.03)] ?? 0
  const top = sorted[sorted.length - 1] ?? 0
  const range = top - low
  for (let b = 0; b < bars; b++) {
    const t = range > 0 ? Math.max(0, (heights[b] - low) / range) : 1
    heights[b] = 0.12 + 0.88 * Math.pow(t, 1.4)
  }
  return heights
}

export interface BarStyle {
  /** Ancho de barra y hueco, en píxeles reales. */
  bar: number
  gap: number
  played: string
  preview: string
  rest: string
}

/**
 * Dibuja las barras: hasta ``playedX`` en el color de lo sonado, hasta ``hoverX`` (si va por
 * delante) en el de la vista previa y el resto en gris.
 */
export function drawBars(
  ctx: CanvasRenderingContext2D,
  heights: Float32Array,
  width: number,
  height: number,
  style: BarStyle,
  playedX: number,
  hoverX: number | null,
): void {
  ctx.clearRect(0, 0, width, height)
  const step = style.bar + style.gap
  for (let b = 0; b < heights.length; b++) {
    const x = b * step
    const h = Math.max(1, Math.round(heights[b] * height))
    const middle = x + style.bar / 2
    ctx.fillStyle =
      middle <= playedX
        ? style.played
        : hoverX !== null && middle <= hoverX
          ? style.preview
          : style.rest
    ctx.fillRect(x, height - h, style.bar, h)
  }
}
