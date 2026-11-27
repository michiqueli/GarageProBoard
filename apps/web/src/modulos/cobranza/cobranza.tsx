import type { api } from '../../sesion/cliente.ts'

export type Credito = Awaited<ReturnType<typeof api.cobranza.ficha>>
export type CreditoResumen = Awaited<ReturnType<typeof api.cobranza.listar>>['datos'][number]

export const MEDIO_COBRO = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  tarjeta: 'Tarjeta',
  otro: 'Otro',
} as const

export const nombreRecibo = (numero: number) => `Recibo ${String(numero).padStart(6, '0')}`

/**
 * Forma además de color: el atrasado pide que alguien haga algo (llena), el que está al día
 * sigue su curso (contorneada) y el cancelado terminó (sin píldora).
 */
export function SituacionCredito({ situacion }: { situacion: CreditoResumen['situacion'] }) {
  if (situacion === 'atrasado') {
    return (
      <span className="rounded-full bg-critico-suave px-2 text-etiqueta font-semibold text-critico">
        Atrasado
      </span>
    )
  }
  if (situacion === 'al_dia') {
    return <span className="rounded-full border border-ok px-2 text-etiqueta text-ok">Al día</span>
  }
  return <span className="text-etiqueta text-texto-tenue">Cancelado</span>
}

export function EstadoCuota({ estado }: { estado: Credito['cuotasDetalle'][number]['estado'] }) {
  if (estado === 'vencida') {
    return (
      <span className="rounded-full bg-critico-suave px-2 text-etiqueta font-semibold text-critico">
        Vencida
      </span>
    )
  }
  if (estado === 'a_vencer') {
    return <span className="rounded-full border border-borde px-2 text-etiqueta">A vencer</span>
  }
  return <span className="text-etiqueta text-texto-tenue">Pagada</span>
}
