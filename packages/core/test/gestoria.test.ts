import { describe, expect, it } from 'vitest'
import { ESTADOS_TRAMITE, puedePasar, TRANSICIONES_TRAMITE } from '../src/gestoria.ts'

describe('los estados de un trámite', () => {
  it('un observado se vuelve a presentar, y lo inscripto ya no se anula', () => {
    expect(puedePasar('observado', 'presentado')).toBe(true)
    expect(puedePasar('presentado', 'anulado')).toBe(true)
    expect(puedePasar('inscripto', 'anulado')).toBe(false)
    expect(puedePasar('pendiente', 'inscripto')).toBe(false)
  })

  it('entregado y anulado son finales, y todo estado tiene su regla', () => {
    expect(TRANSICIONES_TRAMITE.entregado).toEqual([])
    expect(TRANSICIONES_TRAMITE.anulado).toEqual([])
    for (const e of ESTADOS_TRAMITE) {
      for (const hacia of TRANSICIONES_TRAMITE[e]) expect(ESTADOS_TRAMITE).toContain(hacia)
    }
  })
})
