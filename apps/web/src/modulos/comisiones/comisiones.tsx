import type { EstadoLiquidacion as Estado } from '@gpb/core'
import type { api } from '../../sesion/cliente.ts'
import { importeUnidad } from '../stock/stock.tsx'

export type Liquidacion = Awaited<ReturnType<typeof api.comisiones.ficha>>
export type LiquidacionResumen = Awaited<ReturnType<typeof api.comisiones.listar>>['datos'][number]

export const nombreLiquidacion = (numero: number) =>
  `Liquidación ${String(numero).padStart(6, '0')}`

/**
 * Forma además de color: el borrador pide que alguien lo cierre (llena), la cerrada espera el pago
 * (contorneada), la pagada y la anulada terminaron.
 */
export function EstadoLiquidacion({ estado }: { estado: Estado }) {
  if (estado === 'borrador') {
    return (
      <span className="rounded-full bg-atencion-suave px-2 text-etiqueta font-semibold text-atencion">
        Borrador
      </span>
    )
  }
  if (estado === 'cerrada') {
    return (
      <span className="rounded-full border border-ok px-2 text-etiqueta text-ok">Por pagar</span>
    )
  }
  return (
    <span className="text-etiqueta text-texto-tenue">
      {estado === 'pagada' ? 'Pagada' : 'Anulada'}
    </span>
  )
}

/** Los totales por moneda, uno al lado del otro: no se suman pesos con dólares. */
export function Totales({
  totales,
}: {
  totales: ReadonlyArray<{ moneda: 'ARS' | 'USD'; importe: string }>
}) {
  if (!totales.length) return <span className="tabular font-mono">{importeUnidad('0', 'ARS')}</span>
  return (
    <span className="tabular font-mono">
      {totales.map((t) => importeUnidad(t.importe, t.moneda)).join(' + ')}
    </span>
  )
}
