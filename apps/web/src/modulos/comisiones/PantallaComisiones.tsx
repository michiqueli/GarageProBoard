import { accesoDeRuta, contrato } from '@gpb/contracts'
import { ORPCError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { notificar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { clicEnFila, FILA_CLICABLE } from '../../componentes/filas.ts'
import { IconoEditar } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useFilasConTeclado } from '../../teclado/index.ts'
import { fechaCorta } from '../stock/stock.tsx'
import { EstadoLiquidacion, nombreLiquidacion, Totales } from './comisiones.tsx'

const CUALES = [
  { valor: 'vivas' as const, texto: 'Sin anular' },
  { valor: 'borrador' as const, texto: 'Borradores' },
  { valor: 'cerrada' as const, texto: 'Por pagar' },
  { valor: 'pagada' as const, texto: 'Pagadas' },
  { valor: 'todas' as const, texto: 'Todas' },
]
type Cuales = (typeof CUALES)[number]['valor']

const hoyAca = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
    new Date(),
  )

/**
 * Las comisiones: arriba, lo que cada vendedor tiene por liquidar hasta una fecha; abajo, las
 * liquidaciones. Preparar la de un vendedor la abre en borrador.
 */
export function PantallaComisiones() {
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const navegar = useNavigate()
  const cache = useQueryClient()
  const puedePreparar = usePuedeUsar(contrato.comisiones.preparar)
  const puedeConfigurar = usePuedeUsar(contrato.comisiones.guardarConfig)
  const [hasta, setHasta] = useState(hoyAca())
  const [cuales, setCuales] = useState<Cuales>('vivas')

  const vendedores = useQuery({
    queryKey: ['comisiones', tenantId, 'vendedores', hasta],
    queryFn: () => api.comisiones.vendedores({ hasta }),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(hasta),
  })
  const liquidaciones = useQuery({
    queryKey: ['comisiones', tenantId, 'liquidaciones', cuales],
    queryFn: () => api.comisiones.listar({ pagina: 1, porPagina: 200, estado: cuales }),
  })
  const abrir = (id: string) => void navegar({ to: '/comisiones/$id', params: { id } })
  const preparar = useMutation({
    mutationFn: (vendedorId: string) => api.comisiones.preparar({ vendedorId, hasta }),
    onSuccess: async (l) => {
      await cache.invalidateQueries({ queryKey: ['comisiones', tenantId] })
      abrir(l.id)
    },
    onError: (error) => {
      if (error instanceof ORPCError && error.code === 'YA_HAY_BORRADOR') {
        abrir((error.data as { id: string }).id)
        return
      }
      notificar.error(mensajeGeneral(error))
    },
    meta: { exito: 'Liquidación preparada', error: false },
  })

  const datos = liquidaciones.data?.datos ?? []
  const { propsFila } = useFilasConTeclado(datos, (l) => abrir(l.id))

  return (
    <Shell
      titulo="Comisiones"
      requiere={accesoDeRuta(contrato.comisiones.listar)}
      acciones={
        puedeConfigurar && (
          <Link to="/comisiones/configuracion" className={clasesBoton()}>
            <IconoEditar />
            Reglas
          </Link>
        )
      }
    >
      <section
        aria-label="Por liquidar"
        className="overflow-hidden rounded-base border border-borde bg-superficie"
      >
        <header className="flex flex-wrap items-end gap-3 border-b border-borde px-3 py-2">
          <h2 className="font-display text-dato font-semibold">Por liquidar</h2>
          <div className="ml-auto w-44">
            <Campo
              etiqueta="Devengado hasta el"
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
            />
          </div>
        </header>
        {vendedores.isPending && (
          <div className="m-3 h-16 animate-pulse rounded-base bg-superficie-2" />
        )}
        {vendedores.data?.length === 0 && (
          <p className="px-3 py-3 text-dato text-texto-suave">Nadie vendió todavía.</p>
        )}
        <ul className="divide-y divide-borde-suave">
          {vendedores.data?.map((v) => (
            <li
              key={v.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-dato"
            >
              <b>{v.nombre}</b>
              <span className="text-etiqueta text-texto-suave">
                {v.pendientes === 0
                  ? 'Nada por liquidar'
                  : v.pendientes === 1
                    ? 'Una venta por liquidar'
                    : `${v.pendientes} ventas por liquidar`}
              </span>
              <span className="ml-auto flex items-center gap-3">
                {v.pendientes > 0 && <Totales totales={v.totales} />}
                {v.borrador ? (
                  <Boton tamano="chico" onClick={() => abrir(v.borrador as string)}>
                    Abrir el borrador
                  </Boton>
                ) : (
                  puedePreparar &&
                  v.totales.length > 0 && (
                    <Boton
                      tamano="chico"
                      variante="principal"
                      deshabilitado={preparar.isPending}
                      onClick={() => preparar.mutate(v.id)}
                    >
                      Liquidar
                    </Boton>
                  )
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-label="Liquidaciones"
        className="overflow-hidden rounded-base border border-borde bg-superficie"
      >
        <header className="flex flex-wrap items-end gap-3 border-b border-borde px-3 py-2">
          <h2 className="font-display text-dato font-semibold">Liquidaciones</h2>
          <div className="ml-auto w-44">
            <Selector
              etiqueta="Cuáles"
              valor={cuales}
              opciones={CUALES}
              onChange={(c) => c && setCuales(c)}
            />
          </div>
        </header>
        {liquidaciones.isError && (
          <p role="alert" className="px-3 py-3 text-dato text-critico">
            {mensajeGeneral(liquidaciones.error)}
          </p>
        )}
        {liquidaciones.data && datos.length === 0 && (
          <p className="px-3 py-3 text-dato text-texto-suave">Todavía no hay liquidaciones.</p>
        )}
        <ul className="divide-y divide-borde-suave">
          {datos.map((l, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: con teclado se entra por el enlace de la fila
            <li
              key={l.id}
              {...propsFila(i)}
              className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-dato ${FILA_CLICABLE}`}
              onClick={clicEnFila(() => abrir(l.id))}
            >
              <Link
                to="/comisiones/$id"
                params={{ id: l.id }}
                className="font-mono text-marca hover:underline focus-visible:underline"
              >
                {nombreLiquidacion(l.numero)}
              </Link>
              <span>{l.vendedor.nombre}</span>
              <span className="text-etiqueta text-texto-suave">
                hasta el {fechaCorta(l.hasta)} · {l.ventas} {l.ventas === 1 ? 'venta' : 'ventas'}
              </span>
              <span className="ml-auto flex items-center gap-3">
                <Totales totales={l.totales} />
                <EstadoLiquidacion estado={l.estado} />
              </span>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  )
}
