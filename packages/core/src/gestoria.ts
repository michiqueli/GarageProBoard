/**
 * La gestoría: los trámites ante el Registro del automotor, quién los hace y lo que cuestan. Ver
 * `docs/tecnicos/gestoria.md`.
 */

export const TIPOS_TRAMITE = [
  'inscripcion_inicial',
  'transferencia',
  'prenda',
  'cancelacion_prenda',
  'duplicado',
  'otro',
] as const
export type TipoTramite = (typeof TIPOS_TRAMITE)[number]

export const ESTADOS_TRAMITE = [
  'pendiente',
  'presentado',
  'observado',
  'inscripto',
  'entregado',
  'anulado',
] as const
export type EstadoTramite = (typeof ESTADOS_TRAMITE)[number]

/**
 * A dónde puede pasar cada estado. Un trámite observado se vuelve a presentar; inscripto, sólo le
 * falta que los papeles lleguen al cliente. Anular se puede mientras no esté inscripto: después,
 * lo que se inscribió en el Registro no se deshace desde acá.
 */
export const TRANSICIONES_TRAMITE: Readonly<Record<EstadoTramite, readonly EstadoTramite[]>> = {
  pendiente: ['presentado', 'anulado'],
  presentado: ['observado', 'inscripto', 'anulado'],
  observado: ['presentado', 'anulado'],
  inscripto: ['entregado'],
  entregado: [],
  anulado: [],
}

export function puedePasar(desde: EstadoTramite, hacia: EstadoTramite): boolean {
  return TRANSICIONES_TRAMITE[desde].includes(hacia)
}

/** Los que todavía no terminaron: los que la gestoría tiene que seguir. */
export const TRAMITE_VIVO: readonly EstadoTramite[] = ['pendiente', 'presentado', 'observado']

/** Los que ya hicieron lo suyo en el Registro. */
export const TRAMITE_HECHO: readonly EstadoTramite[] = ['inscripto', 'entregado']

/** Quién paga un gasto del trámite: se le cobra al cliente, o lo pone la concesionaria. */
export const CARGOS_GASTO = ['cliente', 'concesionaria'] as const
export type CargoGasto = (typeof CARGOS_GASTO)[number]

/**
 * En la cuenta del gestor, lo que es plata que se le dio y lo que él rinde. `anticipo` y `pago`
 * son plata que sale de la concesionaria hacia el gestor; los gastos y honorarios de sus trámites
 * son lo que él puso o cobra.
 */
export const MOVIMIENTOS_GESTOR = ['anticipo', 'pago', 'devolucion'] as const
export type MovimientoGestor = (typeof MOVIMIENTOS_GESTOR)[number]
