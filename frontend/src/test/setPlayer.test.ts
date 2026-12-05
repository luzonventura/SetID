import { describe, expect, it } from 'vitest'

import type { Entry } from '../api/types'
import { skipTarget, trackAt } from '../lib/setPlayer'

const entry = (position: number, start_s: number, end_s: number, unknown = false): Entry => ({
  position,
  start_s,
  end_s,
  artist: unknown ? 'ID' : `A${position}`,
  title: unknown ? 'ID' : `T${position}`,
  label: null,
  isrc: null,
  confidence: 0.9,
  detections: 3,
  source: unknown ? 'unknown' : 'fingerprint',
  timestamp_url: null,
  search: null,
  suggestions: [],
})

// 0:00 intro sin nada · 1:00 track 1 · 4:00 ID – ID · 6:00 track 3 hasta 9:00 · luego nada.
const set = [entry(1, 60, 230), entry(2, 240, 350, true), entry(3, 360, 540)]

describe('trackAt', () => {
  it('devuelve el track que suena en cada momento', () => {
    expect(trackAt(set, 0)).toBeNull() // intro antes del primer track
    expect(trackAt(set, 60)?.position).toBe(1)
    expect(trackAt(set, 200)?.position).toBe(1)
    expect(trackAt(set, 245)?.position).toBe(2) // ID – ID también cuenta
    expect(trackAt(set, 400)?.position).toBe(3)
  })

  it('no alarga un track más allá de su final (con margen para la transición)', () => {
    expect(trackAt(set, 550)?.position).toBe(3)
    expect(trackAt(set, 700)).toBeNull()
  })
})

describe('skipTarget', () => {
  it('siguiente: el inicio del próximo track', () => {
    expect(skipTarget(set, 0, 1)).toBe(60)
    expect(skipTarget(set, 100, 1)).toBe(240)
    expect(skipTarget(set, 400, 1)).toBeNull() // no hay más
  })

  it('anterior: al principio del actual, o al anterior si acaba de empezar', () => {
    expect(skipTarget(set, 300, -1)).toBe(240) // lleva un rato: vuelve al principio
    expect(skipTarget(set, 241, -1)).toBe(60) // acaba de empezar: el anterior
    expect(skipTarget(set, 30, -1)).toBe(0) // antes del primero: al principio del set
  })
})
