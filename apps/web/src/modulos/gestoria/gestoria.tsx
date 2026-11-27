import type { EstadoTramite as Estado, TipoTramite } from '@gpb/core'
import type { api } from '../../sesion/cliente.ts'

export type Tramite = Awaited<ReturnType<typeof api.gestoria.ficha>>
export type TramiteResumen = Awaited<ReturnType<typeof api.gestoria.listar>>['datos'][number]
export type Gestor = Awaited<ReturnType<typeof api.gestoria.gestores>>[number]

export const TIPO_TRAMITE: Record<TipoTramite, string> = {
  inscripcion_inicial: 'Patentamiento',
  transferencia: 'Transferencia',
  prenda: 'Prenda',
  cancelacion_prenda: 'Cancelación de prenda',
  duplicado: 'Duplicado',
  otro: 'Otro',
}

export const ESTADO_TRAMITE: Record<Estado, string> = {
  pendiente: 'Pendiente',
  presentado: 'Presentado',
  observado: 'Observado',
  inscripto: 'Inscripto',
  entregado: 'Entregado',
  anulado: 'Anulado',
}

export const nombreTramite = (numero: number) => `Trámite ${String(numero).padStart(6, '0')}`

/**
 * Forma además de color. Llena, alguien tiene que hacer algo: el pendiente hay que presentarlo, el
 * observado hay que corregirlo, el inscripto hay que entregarlo. Contorneada, está en el Registro.
 * Sin píldora, terminó.
 */
export function EstadoTramite({ estado }: { estado: Estado }) {
  if (estado === 'observado') {
    return (
      <span className="rounded-full bg-critico-suave px-2 text-etiqueta font-semibold text-critico">
        Observado
      </span>
    )
  }
  if (estado === 'pendiente' || estado === 'inscripto') {
    return (
      <span className="rounded-full bg-atencion-suave px-2 text-etiqueta font-semibold text-atencion">
        {ESTADO_TRAMITE[estado]}
      </span>
    )
  }
  if (estado === 'presentado') {
    return (
      <span className="rounded-full border border-ok px-2 text-etiqueta text-ok">Presentado</span>
    )
  }
  return <span className="text-etiqueta text-texto-tenue">{ESTADO_TRAMITE[estado]}</span>
}

/** Días desde una fecha `AAAA-MM-DD` hasta hoy. */
export function diasDesde(fecha: string): number {
  const hoy = new Date()
  const [a, m, d] = fecha.split('-').map(Number) as [number, number, number]
  return Math.max(0, Math.floor((hoy.getTime() - new Date(a, m - 1, d).getTime()) / 86_400_000))
}
