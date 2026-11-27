import { accesoDeRuta, contrato } from '@gpb/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { clicEnFila, FILA_CLICABLE } from '../../componentes/filas.ts'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { ES_ESCRITORIO, useMedia } from '../../ganchos/useMedia.ts'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { useFilasConTeclado } from '../../teclado/index.ts'
import { fechaCorta, importeUnidad } from '../stock/stock.tsx'
import { nombreVenta } from '../ventas/ventas.ts'
import { SituacionCredito } from './cobranza.tsx'

const SITUACIONES = [
  { valor: 'vivos' as const, texto: 'Con algo por cobrar' },
  { valor: 'atrasado' as const, texto: 'Atrasados' },
  { valor: 'al_dia' as const, texto: 'Al día' },
  { valor: 'cancelado' as const, texto: 'Cancelados' },
  { valor: 'todos' as const, texto: 'Todos' },
]
type Situacion = (typeof SITUACIONES)[number]['valor']

/**
 * Los créditos de la financiación propia, los más atrasados primero: es la lista de a quién hay
 * que llamar. Cada uno se abre en su cuenta corriente, donde se cobra.
 */
export function PantallaCobranza() {
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const esEscritorio = useMedia(ES_ESCRITORIO)
  const navegar = useNavigate()
  const [situacion, setSituacion] = useState<Situacion>('vivos')
  const [buscar, setBuscar] = useState('')

  const consulta = useQuery({
    queryKey: ['cobranza', tenantId, situacion, buscar.trim()],
    queryFn: () =>
      api.cobranza.listar({
        pagina: 1,
        porPagina: 200,
        situacion,
        ...(buscar.trim() ? { buscar: buscar.trim() } : {}),
      }),
  })
  const datos = consulta.data?.datos ?? []
  const abrir = (id: string) => void navegar({ to: '/cobranza/$id', params: { id } })
  const { propsFila } = useFilasConTeclado(datos, (c) => abrir(c.ventaId))
  const atrasados = datos.filter((c) => c.situacion === 'atrasado').length

  return (
    <Shell titulo="Cobranza de cuotas" requiere={accesoDeRuta(contrato.cobranza.listar)}>
      <section className="overflow-hidden rounded-base border border-borde bg-superficie">
        <header className="flex flex-wrap items-end gap-3 border-b border-borde px-3 py-2">
          <div className="w-48">
            <Selector
              etiqueta="Cuáles"
              valor={situacion}
              opciones={SITUACIONES}
              onChange={(s) => s && setSituacion(s)}
            />
          </div>
          {situacion === 'vivos' && atrasados > 0 && (
            <p className="text-etiqueta text-critico">
              {atrasados === 1 ? 'Uno atrasado' : `${atrasados} atrasados`}, arriba de todo.
            </p>
          )}
          <input
            type="search"
            aria-label="Buscar créditos"
            data-lista
            placeholder="Venta, cliente, patente o chasis"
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
              ? `Ningún crédito coincide con «${buscar}».`
              : situacion === 'atrasado'
                ? 'Nadie está atrasado.'
                : 'No hay créditos acá. Nacen al confirmar una venta con plan de cuotas.'}
          </p>
        )}

        {datos.length > 0 && esEscritorio && (
          <table className="w-full text-dato">
            <thead>
              <tr className="text-left text-etiqueta text-texto-tenue">
                {[
                  'Venta',
                  'Cliente',
                  'Unidad',
                  'Cuotas',
                  'Próximo vencimiento',
                  'Situación',
                  'Vencido',
                  'Saldo',
                ].map((c) => (
                  <th
                    key={c}
                    className={`border-b border-borde px-3 py-1.5 font-medium ${c === 'Vencido' || c === 'Saldo' ? 'text-right' : ''}`}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {datos.map((c, i) => (
                <tr
                  key={c.ventaId}
                  {...propsFila(i)}
                  className={FILA_CLICABLE}
                  onClick={clicEnFila(() => abrir(c.ventaId))}
                >
                  <td className="h-fila border-b border-borde-suave px-3 font-mono">
                    <Link
                      to="/cobranza/$id"
                      params={{ id: c.ventaId }}
                      className="text-marca hover:underline focus-visible:underline"
                    >
                      {nombreVenta(c.numero)}
                    </Link>
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3">{c.cliente.nombre}</td>
                  <td className="h-fila border-b border-borde-suave px-3 text-texto-suave">
                    {c.unidad}
                  </td>
                  <td className="tabular h-fila border-b border-borde-suave px-3 font-mono text-etiqueta">
                    {c.cuotasPagadas} de {c.cuotas}
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3 font-mono text-etiqueta">
                    {c.proximoVencimiento ? fechaCorta(c.proximoVencimiento) : '—'}
                  </td>
                  <td className="h-fila border-b border-borde-suave px-3">
                    <SituacionCredito situacion={c.situacion} />
                    {c.diasAtraso > 0 && (
                      <span className="ml-2 text-etiqueta text-critico">{c.diasAtraso} días</span>
                    )}
                  </td>
                  <td
                    className={`tabular h-fila border-b border-borde-suave px-3 text-right font-mono ${Number(c.vencido) > 0 ? 'text-critico' : ''}`}
                  >
                    {importeUnidad(c.vencido, c.moneda)}
                  </td>
                  <td className="tabular h-fila border-b border-borde-suave px-3 text-right font-mono">
                    {importeUnidad(c.saldo, c.moneda)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {datos.length > 0 && !esEscritorio && (
          <ul className="divide-y divide-borde-suave">
            {datos.map((c, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: con teclado se entra por el enlace de la fila
              <li
                key={c.ventaId}
                {...propsFila(i)}
                className={`grid gap-1 px-3 py-2.5 ${FILA_CLICABLE}`}
                onClick={clicEnFila(() => abrir(c.ventaId))}
              >
                <div className="flex items-center gap-2">
                  <Link
                    to="/cobranza/$id"
                    params={{ id: c.ventaId }}
                    className="text-dato text-marca"
                  >
                    {c.cliente.nombre}
                  </Link>
                  <span className="ml-auto">
                    <SituacionCredito situacion={c.situacion} />
                  </span>
                </div>
                <span className="text-etiqueta text-texto-suave">
                  {nombreVenta(c.numero)} · {c.cuotasPagadas} de {c.cuotas} cuotas
                  {c.proximoVencimiento ? ` · vence ${fechaCorta(c.proximoVencimiento)}` : ''}
                </span>
                <span className="tabular font-mono text-dato">
                  {importeUnidad(c.saldo, c.moneda)}
                  {Number(c.vencido) > 0 && (
                    <span className="ml-2 text-etiqueta text-critico">
                      vencido {importeUnidad(c.vencido, c.moneda)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  )
}
