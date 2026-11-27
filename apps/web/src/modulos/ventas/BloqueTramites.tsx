import { contrato } from '@gpb/contracts'
import type { TipoTramite } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Boton } from '../../componentes/Boton.tsx'
import { IconoAgregar } from '../../componentes/iconos.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { EstadoTramite, nombreTramite, TIPO_TRAMITE } from '../gestoria/gestoria.tsx'
import type { Venta } from './ventas.ts'

/**
 * Los trámites de la venta, con el módulo de gestoría: el patentamiento o la transferencia, y la
 * prenda si la venta se financió. Se inician desde acá con todo cargado.
 */
export function BloqueTramites({ venta: v }: { venta: Venta }) {
  const navegar = useNavigate()
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const puedeCrear = usePuedeUsar(contrato.gestoria.crear)
  const consulta = useQuery({
    queryKey: ['gestoria', tenantId, 'de-venta', v.id],
    queryFn: () =>
      api.gestoria.listar({ pagina: 1, porPagina: 20, estado: 'todos', ventaId: v.id }),
  })
  const iniciar = useMutation({
    mutationFn: (tipo: TipoTramite) =>
      api.gestoria.crear({ tipo, ventaId: v.id, observaciones: null }),
    onSuccess: async (t) => {
      await cache.invalidateQueries({ queryKey: ['gestoria', tenantId] })
      void navegar({ to: '/gestoria/$id', params: { id: t.id } })
    },
    meta: { exito: 'Trámite iniciado', error: mensajeGeneral },
  })
  const tramites = consulta.data?.datos ?? []
  const vivos = new Set(tramites.filter((t) => t.estado !== 'anulado').map((t) => t.tipo))
  const financiada = Boolean(v.plan) || v.pagos.some((p) => p.medio === 'financiacion')
  // El 0km se patenta; el usado se transfiere. Se ofrecen los dos: la venta no dice cuál es.
  const ofrecer: TipoTramite[] = (
    [
      'inscripcion_inicial',
      'transferencia',
      ...(financiada ? (['prenda'] as const) : []),
    ] as TipoTramite[]
  ).filter((t) => !vivos.has(t))
  const yaTiene = vivos.has('inscripcion_inicial') || vivos.has('transferencia')

  return (
    <section
      aria-label="Trámites"
      className="overflow-hidden rounded-base border border-borde bg-superficie"
    >
      <header className="flex items-center justify-between gap-2 border-b border-borde px-3 py-2">
        <h2 className="font-display text-dato font-semibold">Trámites</h2>
      </header>
      {consulta.data && tramites.length === 0 && (
        <p className="px-3 py-2.5 text-dato text-texto-suave">
          Todavía no se inició ningún trámite.
        </p>
      )}
      <ul className="divide-y divide-borde-suave">
        {tramites.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-dato">
            <Link
              to="/gestoria/$id"
              params={{ id: t.id }}
              className="text-marca hover:underline focus-visible:underline"
            >
              {TIPO_TRAMITE[t.tipo]}
            </Link>
            <span className="font-mono text-etiqueta text-texto-suave">
              {nombreTramite(t.numero)}
            </span>
            {t.gestor && <span className="text-etiqueta text-texto-suave">{t.gestor.nombre}</span>}
            <span className="ml-auto">
              <EstadoTramite estado={t.estado} />
            </span>
          </li>
        ))}
      </ul>
      {puedeCrear && ofrecer.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-borde-suave px-3 py-2">
          {ofrecer
            .filter((t) => !(yaTiene && (t === 'inscripcion_inicial' || t === 'transferencia')))
            .map((t) => (
              <Boton
                key={t}
                tamano="chico"
                icono={<IconoAgregar />}
                deshabilitado={iniciar.isPending}
                onClick={() => iniciar.mutate(t)}
              >
                {TIPO_TRAMITE[t]}
              </Boton>
            ))}
        </div>
      )}
    </section>
  )
}
