import { Decimal } from 'decimal.js'
import type { MonedaUnidad } from './cartera.ts'

/**
 * Las comisiones de los vendedores. Ver `docs/tecnicos/comisiones.md`.
 */

/**
 * - `fijo`: un importe por unidad vendida.
 * - `precio`: un porcentaje del precio, con los descuentos ya restados.
 * - `margen`: un porcentaje de lo que deja la venta. Sin el costo de la unidad no hay margen, y
 *   la comisión queda en cero con el motivo a la vista.
 */
export const BASES_COMISION = ['fijo', 'precio', 'margen'] as const
export type BaseComision = (typeof BASES_COMISION)[number]

/** Cuándo la venta le da comisión al vendedor. */
export const DEVENGOS_COMISION = ['confirmada', 'facturada', 'entregada'] as const
export type DevengoComision = (typeof DEVENGOS_COMISION)[number]

export const ESTADOS_LIQUIDACION = ['borrador', 'cerrada', 'pagada', 'anulada'] as const
export type EstadoLiquidacion = (typeof ESTADOS_LIQUIDACION)[number]

export interface ReglaComision {
  /** Null: vale para todos los vendedores. */
  vendedorId: string | null
  /** Null: vale para 0km y usados. */
  condicion: '0km' | 'usado' | null
  base: BaseComision
  /** El importe en `fijo`; el porcentaje en `precio` y `margen`. */
  valor: string
  /** La moneda del importe fijo. */
  moneda: MonedaUnidad
}

/**
 * La regla que manda para una venta: la del vendedor y la condición, si no la del vendedor, si no
 * la general de la condición, si no la general. La más específica gana.
 */
export function reglaQueAplica<R extends ReglaComision>(
  reglas: readonly R[],
  vendedorId: string,
  condicion: '0km' | 'usado',
): R | null {
  const puntaje = (r: R) =>
    (r.vendedorId === vendedorId ? 2 : r.vendedorId === null ? 0 : -10) +
    (r.condicion === condicion ? 1 : r.condicion === null ? 0 : -10)
  let mejor: R | null = null
  for (const r of reglas) {
    if (puntaje(r) < 0) continue
    if (!mejor || puntaje(r) > puntaje(mejor)) mejor = r
  }
  return mejor
}

export interface ComisionCalculada {
  importe: string
  moneda: MonedaUnidad
  /** Cómo salió, dicho para quien liquida: «2 % de $ 950.000,00». */
  base: string
  /** Si salió en cero por algo que falta: el motivo. */
  aviso: string | null
}

/**
 * La comisión de una venta según su regla. Va en la moneda de la venta, salvo el importe fijo,
 * que va en la suya.
 */
export function comisionDe(
  regla: ReglaComision,
  venta: { precioNeto: string; margen: string | null; moneda: MonedaUnidad },
): ComisionCalculada {
  const valor = new Decimal(regla.valor)
  if (regla.base === 'fijo') {
    return { importe: valor.toFixed(2), moneda: regla.moneda, base: 'Fijo por unidad', aviso: null }
  }
  const sobre = regla.base === 'precio' ? venta.precioNeto : venta.margen
  if (sobre === null) {
    return {
      importe: '0.00',
      moneda: venta.moneda,
      base: `${valor.toString()} % del margen`,
      aviso: 'Sin el costo de la unidad no hay margen: cargalo en la ficha de la unidad',
    }
  }
  const s = new Decimal(sobre)
  // Un margen negativo no le saca plata al vendedor: la comisión queda en cero.
  const importe = Decimal.max(s.times(valor).div(100), 0).toDecimalPlaces(2)
  return {
    importe: importe.toFixed(2),
    moneda: venta.moneda,
    base: `${valor.toString()} % ${regla.base === 'precio' ? 'del precio' : 'del margen'}`,
    aviso: s.isNegative() ? 'La venta dio pérdida: sin comisión' : null,
  }
}

/** Lo que suma una liquidación, moneda por moneda: no se mezclan pesos con dólares. */
export function totalesPorMoneda(
  renglones: ReadonlyArray<{ importe: string; moneda: MonedaUnidad }>,
): Array<{ moneda: MonedaUnidad; importe: string }> {
  const suma = new Map<MonedaUnidad, Decimal>()
  for (const r of renglones) {
    suma.set(r.moneda, (suma.get(r.moneda) ?? new Decimal(0)).plus(r.importe))
  }
  return [...suma.entries()]
    .sort(([a], [b]) => (a === 'ARS' ? -1 : b === 'ARS' ? 1 : 0))
    .map(([moneda, importe]) => ({ moneda, importe: importe.toFixed(2) }))
}
