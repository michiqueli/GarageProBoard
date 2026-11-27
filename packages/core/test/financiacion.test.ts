import { describe, expect, it } from 'vitest'
import {
  calcularCuotas,
  estadoDelCredito,
  type PlanCuotas,
  problemaDelPlan,
  tasaEfectivaAnual,
  vencimientoDeCuota,
} from '../src/financiacion.ts'

const plan = (p: Partial<PlanCuotas>): PlanCuotas => ({
  capital: '1000',
  sistema: 'sin_interes',
  tasaAnual: null,
  importeCuota: null,
  cuotas: 3,
  frecuencia: 'mensual',
  primerVencimiento: '2026-01-10',
  ...p,
})

const suma = (xs: string[]) => xs.reduce((s, x) => s + Math.round(Number(x) * 100), 0) / 100

describe('el plan de cuotas', () => {
  it('francés: cuota fija, el interés sobre el saldo, y la última cancela el redondeo', () => {
    const cuotas = calcularCuotas(
      plan({ capital: '100000', sistema: 'frances', tasaAnual: '120', cuotas: 3 }),
    )
    expect(cuotas.map((c) => c.importe)).toEqual(['40211.48', '40211.48', '40211.48'])
    expect(cuotas.map((c) => c.interes)).toEqual(['10000.00', '6978.85', '3655.59'])
    expect(suma(cuotas.map((c) => c.capital))).toBe(100000)
  })

  it('directo: el interés sobre todo el capital, en partes iguales', () => {
    const cuotas = calcularCuotas(
      plan({ capital: '120000', sistema: 'directo', tasaAnual: '36', cuotas: 12 }),
    )
    expect(new Set(cuotas.map((c) => c.importe))).toEqual(new Set(['13600.00']))
    expect(cuotas[0]).toMatchObject({ capital: '10000.00', interes: '3600.00' })
  })

  it('cuota fija: se cobra lo pactado, y el interés es lo que pasa del capital', () => {
    const cuotas = calcularCuotas(plan({ sistema: 'cuota_fija', importeCuota: '400' }))
    expect(cuotas.map((c) => c.importe)).toEqual(['400.00', '400.00', '400.00'])
    expect(suma(cuotas.map((c) => c.capital))).toBe(1000)
    expect(suma(cuotas.map((c) => c.interes))).toBe(200)
  })

  it('sin interés: los centavos que no se dividen van a la última', () => {
    const cuotas = calcularCuotas(plan({}))
    expect(cuotas.map((c) => c.importe)).toEqual(['333.33', '333.33', '333.34'])
  })

  it('francés con tasa cero es sin interés', () => {
    const cuotas = calcularCuotas(plan({ sistema: 'frances', tasaAnual: '0' }))
    expect(cuotas.map((c) => c.importe)).toEqual(['333.33', '333.33', '333.34'])
  })

  it('dice por qué un plan no se puede armar', () => {
    expect(problemaDelPlan(plan({ capital: '0' }))).toBe('No queda nada para financiar')
    expect(problemaDelPlan(plan({ sistema: 'frances' }))).toBe('Falta la tasa')
    expect(problemaDelPlan(plan({ cuotas: 0 }))).toMatch(/de 1 a 120/)
    expect(problemaDelPlan(plan({ sistema: 'cuota_fija', importeCuota: '300' }))).toMatch(
      /no llegan/,
    )
    expect(() => calcularCuotas(plan({ sistema: 'directo' }))).toThrow('Falta la tasa')
  })

  it('la tasa efectiva anual: el 10 % mensual es 213,84 % al año', () => {
    const p = plan({ capital: '100000', sistema: 'frances', tasaAnual: '120', cuotas: 12 })
    expect(Number(tasaEfectivaAnual(p.capital, calcularCuotas(p), 'mensual'))).toBeCloseTo(
      213.84,
      0,
    )
    expect(tasaEfectivaAnual('1000', calcularCuotas(plan({})), 'mensual')).toBeNull()
  })
})

describe('los vencimientos', () => {
  it('las mensuales conservan el día, y en un mes corto caen el último', () => {
    const v = (n: number) => vencimientoDeCuota('2026-01-31', 'mensual', n)
    expect([v(1), v(2), v(3), v(13)]).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2027-01-31',
    ])
  })

  it('quincenales y semanales cuentan días', () => {
    expect(vencimientoDeCuota('2026-12-25', 'quincenal', 2)).toBe('2027-01-09')
    expect(vencimientoDeCuota('2026-01-01', 'semanal', 3)).toBe('2026-01-15')
  })
})

describe('el estado del crédito', () => {
  const cuotas = [
    { id: 'c1', numero: 1, vencimiento: '2026-01-10', importe: '1000' },
    { id: 'c2', numero: 2, vencimiento: '2026-02-10', importe: '1000' },
  ]
  const mora = { punitorioDiario: '0.1', diasGracia: 5 }

  it('sin cobros, la primera vencida y la otra a vencer', () => {
    const e = estadoDelCredito(cuotas, [], { punitorioDiario: null, diasGracia: 0 }, '2026-01-20')
    expect(e.cuotas.map((c) => c.estado)).toEqual(['vencida', 'a_vencer'])
    expect(e).toMatchObject({
      saldo: '2000.00',
      vencido: '1000.00',
      deudaTotal: '2000.00',
      cuotasVencidas: 1,
      diasAtraso: 10,
    })
  })

  it('dentro de la gracia no corre el punitorio; pasada, corre desde el vencimiento', () => {
    expect(estadoDelCredito(cuotas, [], mora, '2026-01-15').cuotas[0]?.punitorioPendiente).toBe(
      '0.00',
    )
    expect(estadoDelCredito(cuotas, [], mora, '2026-01-20').cuotas[0]?.punitorioPendiente).toBe(
      '10.00',
    )
  })

  it('un cobro paga primero el punitorio y después la cuota más vieja', () => {
    const e = estadoDelCredito(
      cuotas,
      [{ id: 'r1', fecha: '2026-01-20', importe: '510' }],
      mora,
      '2026-01-30',
    )
    expect(e.imputaciones).toEqual([
      { cobroId: 'r1', cuotaId: 'c1', punitorio: '10.00', cuota: '500.00' },
    ])
    // Lo que queda sigue corriendo, sobre lo que falta y desde el último cobro.
    expect(e.cuotas[0]).toMatchObject({
      pagado: '500.00',
      pendiente: '500.00',
      punitorioCobrado: '10.00',
      punitorioPendiente: '5.00',
      estado: 'vencida',
    })
    expect(e.deudaTotal).toBe('1505.00')
  })

  it('lo que se paga de más va a la cuota que sigue', () => {
    const e = estadoDelCredito(
      cuotas,
      [{ id: 'r1', fecha: '2026-01-10', importe: '1500' }],
      mora,
      '2026-01-10',
    )
    expect(e.imputaciones.map((i) => [i.cuotaId, i.cuota])).toEqual([
      ['c1', '1000.00'],
      ['c2', '500.00'],
    ])
    expect(e.cuotas.map((c) => c.estado)).toEqual(['pagada', 'a_vencer'])
    expect(e.vencido).toBe('0.00')
  })
})
