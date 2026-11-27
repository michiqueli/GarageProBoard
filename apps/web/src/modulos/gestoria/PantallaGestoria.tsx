import { accesoDeRuta, contrato } from '@gpb/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { clicEnFila, FILA_CLICABLE } from '../../componentes/filas.ts'
import { IconoAgregar } from '../../componentes/iconos.tsx'
import { Patente } from '../../componentes/Patente.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { ES_ESCRITORIO, useMedia } from '../../ganchos/useMedia.ts'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useFilasConTeclado } from '../../teclado/index.ts'
import { fechaCorta } from '../stock/stock.tsx'
import { diasDesde, EstadoTramite, nombreTramite, TIPO_TRAMITE } from './gestoria.tsx'

const CUALES = [
  { valor: 'vivos' as const, texto: 'Sin terminar' },
  { valor: 'pendiente' as const, texto: 'Pendientes' },
  { valor: 'presentado' as const, texto: 'Presentados' },
  { valor: 'observado' as const, texto: 'Observados' },
  { valor: 'inscripto' as const, texto: 'Inscriptos' },
  { valor: 'entregado' as const, texto: 'Entregados' },
  { valor: 'anulado' as const, texto: 'Anulados' },
  { valor: 'todos' as const, texto: 'Todos' },
]
type Cuales = (typeof CUALES)[number]['valor']

/**
 * Los trámites de la gestoría. Sin terminar, los más viejos arriba: es la lista de lo que hay que
 * ir a reclamar al Registro.
 */
export function PantallaGestoria() {
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const esEscritorio = useMedia(ES_ESCRITORIO)
  const navegar = useNavigate()
  const puedeCrear = usePuedeUsar(contrato.gestoria.crear)
  const [cuales, setCuales] = useState<Cuales>('vivos')
  const [buscar, setBuscar] = useState('')

  const consulta = useQuery({
    queryKey: ['gestoria', tenantId, cuales, buscar.trim()],
    queryFn: () =>
      api.gestoria.listar({
        pagina: 1,
        porPagina: 200,
        estado: cuales,
        ...(buscar.trim() ? { buscar: buscar.trim() } : {}),
      }),
  })
  const datos = consulta.data?.datos ?? []
  const abrir = (id: string) => void navegar({ to: '/gestoria/$id', params: { id } })
  const { propsFila } = useFilasConTeclado(datos, (t) => abrir(t.id))

  return (
    <Shell
      titulo="Gestoría"
      requiere={accesoDeRuta(contrato.gestoria.listar)}
      acciones={
        <>
          <Link to="/gestoria/formularios" className={clasesBoton()}>
            Formularios
          </Link>
          <Link to="/gestoria/gestores" className={clasesBoton()}>
            Gestores
          </Link>
          {puedeCrear && (
            <Boton
              accion="global.nuevo"
              variante="principal"
              icono={<IconoAgregar />}
              onClick={() => void navegar({ to: '/gestoria/nuevo' })}
            >
              Nuevo trámite
            </Boton>
          )}
        </>
      }
    >
      <section className="overflow-hidden rounded-base border border-borde bg-superficie">
        <header className="flex flex-wrap items-end gap-3 border-b border-borde px-3 py-2">
          <div className="w-48">
            <Selector
              etiqueta="Cuáles"
              valor={cuales}
              opciones={CUALES}
              onChange={(c) => c && setCuales(c)}
            />
          </div>
          <input
            type="search"
            aria-label="Buscar trámites"
            data-lista
            placeholder="Número, patente, chasis o titular"
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            className="ml-auto h-7 w-64 rounded-base border border-borde bg-superficie-2 px-2 text-dato outline-none placeholder:text-texto-tenue focus-visible:border-marca"
          />
        </header>

        {consulta.isPending && (
          <div className="m-3 h-24 animate-pulse rounded-base bg-superficie-2" />
        )}
        {consulta.isError && (
          <p role="alert" className="px-3 py-3 text-dato text-critico">
            {mensajeGeneral(consulta.error)}
          </p>
        )}
        {consulta.data && datos.length === 0 && (
          <p className="px-3 py-4 text-dato text-texto-suave">
            {buscar
              ? `Ningún trámite coincide con «${buscar}».`
              : cuales === 'vivos'
                ? 'No hay trámites sin terminar. Se inician desde la venta, o con el botón de arriba.'
                : 'No hay trámites acá.'}
          </p>
        )}

        {datos.length > 0 && esEscritorio && (
          <table className="w-full text-dato">
            <thead>
              <tr className="text-left text-etiqueta text-texto-tenue">
                {['Trámite', 'Qué', 'Vehículo', 'Titular', 'Gestor', 'Estado', 'Desde'].map((c) => (
                  <th key={c} className="border-b border-borde px-3 py-1.5 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {datos.map((t, i) => (
                <tr
                  key={t.id}
                  {...propsFila(i)}
                  className={FILA_CLICABLE}
                  onClick={clicEnFila(() => abrir(t.id))}
                >
                  <td className="h-fila border-b border-borde-suave px-3 font-mono">
                    <Link
                      to="/gestoria/$id"
                      params={{ id: t.id }}
                      className="text-marca hover:underline focus-visible:underline"
                    >
                      {nombreTramite(t.numero)}
                    </Link>
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3">
                    {TIPO_TRAMITE[t.tipo]}
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3">
                    {t.vehiculo.nombre}
                    <span className="ml-2">
                      {t.vehiculo.dominio ? (
                        <Patente dominio={t.vehiculo.dominio} />
                      ) : (
                        <span className="font-mono text-etiqueta text-texto-suave">
                          {t.vehiculo.chasis}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3">{t.titular.nombre}</td>
                  <td className="h-fila border-b border-borde-suave px-3 text-texto-suave">
                    {t.gestor?.nombre ?? '—'}
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3">
                    <EstadoTramite estado={t.estado} />
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3 font-mono text-etiqueta">
                    {fechaCorta(t.desde)}
                    {cuales === 'vivos' && (
                      <span className="ml-2 text-texto-suave">{diasDesde(t.desde)} días</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {datos.length > 0 && !esEscritorio && (
          <ul className="divide-y divide-borde-suave">
            {datos.map((t, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: con teclado se entra por el enlace de la fila
              <li
                key={t.id}
                {...propsFila(i)}
                className={`grid gap-1 px-3 py-2.5 ${FILA_CLICABLE}`}
                onClick={clicEnFila(() => abrir(t.id))}
              >
                <div className="flex items-center gap-2">
                  <Link to="/gestoria/$id" params={{ id: t.id }} className="text-dato text-marca">
                    {TIPO_TRAMITE[t.tipo]} · {t.titular.nombre}
                  </Link>
                  <span className="ml-auto">
                    <EstadoTramite estado={t.estado} />
                  </span>
                </div>
                <span className="text-etiqueta text-texto-suave">
                  {nombreTramite(t.numero)} · {t.vehiculo.nombre} ·{' '}
                  {t.vehiculo.dominio ?? t.vehiculo.chasis} · desde {fechaCorta(t.desde)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  )
}
