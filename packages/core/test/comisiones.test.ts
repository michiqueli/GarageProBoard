import { describe, expect, it } from 'vitest'
import {
  comisionDe,
  type ReglaComision,
  reglaQueAplica,
  totalesPorMoneda,
} from '../src/comisiones.ts'

const regla = (r: Partial<ReglaComision>): ReglaComision => ({
  vendedorId: null,
  condicion: null,
  base: 'precio',
  valor: '1',
  moneda: 'ARS',
  ...r,
})

describe('la regla que aplica', () => {
  const reglas = [
    regla({ valor: '1' }),
    regla({ condicion: 'usado', valor: '2' }),
    regla({ vendedorId: 'ana', valor: '3' }),
    regla({ vendedorId: 'ana', condicion: 'usado', valor: '4' }),
    regla({ vendedorId: 'luis', condicion: '0km', valor: '5' }),
  ]

  it('gana la más específica: vendedor y condición, vendedor, condición, general', () => {
    expect(reglaQueAplica(reglas, 'ana', 'usado')?.valor).toBe('4')
    expect(reglaQueAplica(reglas, 'ana', '0km')?.valor).toBe('3')
    expect(reglaQueAplica(reglas, 'pedro', 'usado')?.valor).toBe('2')
    expect(reglaQueAplica(reglas, 'pedro', '0km')?.valor).toBe('1')
    expect(reglaQueAplica(reglas, 'luis', 'usado')?.valor).toBe('2')
  })

  it('sin reglas no hay comisión', () => {
    expect(reglaQueAplica([], 'ana', '0km')).toBeNull()
    expect(reglaQueAplica([regla({ vendedorId: 'luis' })], 'ana', '0km')).toBeNull()
  })
})

describe('la comisión', () => {
  const venta = { precioNeto: '950000', margen: '120000', moneda: 'ARS' as const }

  it('fija, del precio o del margen', () => {
    expect(comisionDe(regla({ base: 'fijo', valor: '50000' }), venta)).toMatchObject({
      importe: '50000.00',
      base: 'Fijo por unidad',
    })
    expect(comisionDe(regla({ base: 'precio', valor: '1.5' }), venta)).toMatchObject({
      importe: '14250.00',
      base: '1.5 % del precio',
    })
    expect(comisionDe(regla({ base: 'margen', valor: '10' }), venta).importe).toBe('12000.00')
  })

  it('sin costo de la unidad, o con pérdida, queda en cero y dice por qué', () => {
    expect(comisionDe(regla({ base: 'margen' }), { ...venta, margen: null })).toMatchObject({
      importe: '0.00',
      aviso: expect.stringMatching(/costo de la unidad/),
    })
    expect(comisionDe(regla({ base: 'margen' }), { ...venta, margen: '-5000' })).toMatchObject({
      importe: '0.00',
      aviso: 'La venta dio pérdida: sin comisión',
    })
  })

  it('los totales no mezclan monedas, y los pesos van primero', () => {
    expect(
      totalesPorMoneda([
        { importe: '100', moneda: 'USD' },
        { importe: '1000', moneda: 'ARS' },
        { importe: '-250.5', moneda: 'ARS' },
      ]),
    ).toEqual([
      { moneda: 'ARS', importe: '749.50' },
      { moneda: 'USD', importe: '100.00' },
    ])
  })
})
