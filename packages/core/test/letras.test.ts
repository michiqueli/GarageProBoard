import { describe, expect, it } from 'vitest'
import { enteroEnLetras, importeEnLetras } from '../src/letras.ts'

describe('los importes en letras', () => {
  it('los números como se escriben en un pagaré', () => {
    expect(enteroEnLetras(0)).toBe('cero')
    expect(enteroEnLetras(21)).toBe('veintiuno')
    expect(enteroEnLetras(100)).toBe('cien')
    expect(enteroEnLetras(101)).toBe('ciento uno')
    expect(enteroEnLetras(1000)).toBe('mil')
    expect(enteroEnLetras(21_000)).toBe('veintiún mil')
    expect(enteroEnLetras(31_500)).toBe('treinta y un mil quinientos')
    expect(enteroEnLetras(100_000)).toBe('cien mil')
    expect(enteroEnLetras(1_000_000)).toBe('un millón')
    expect(enteroEnLetras(21_000_000)).toBe('veintiún millones')
    expect(enteroEnLetras(67_695)).toBe('sesenta y siete mil seiscientos noventa y cinco')
    expect(enteroEnLetras(1_234_567)).toBe(
      'un millón doscientos treinta y cuatro mil quinientos sesenta y siete',
    )
  })

  it('los centavos van en número', () => {
    expect(importeEnLetras('67695.25')).toBe(
      'sesenta y siete mil seiscientos noventa y cinco con 25/100',
    )
    expect(importeEnLetras('200000')).toBe('doscientos mil con 00/100')
    expect(importeEnLetras('10.5')).toBe('diez con 50/100')
  })
})
