import { accesoDeRuta, contrato, type MEDIOS_COBRO } from '@gpb/contracts'
import { MINIMO_MOTIVO_CARTERA, numeroDeHoja } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { confirmar, preguntar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoAnular, IconoImprimir, IconoMail, IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { ES_ESCRITORIO, useMedia } from '../../ganchos/useMedia.ts'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useAtajo, useVolver } from '../../teclado/index.ts'
import { fechaCorta, importeUnidad } from '../stock/stock.tsx'
import { FRECUENCIA_CUOTAS, SISTEMA_CUOTAS } from '../ventas/BloquePlan.tsx'
import { nombreVenta, opcionesDe } from '../ventas/ventas.ts'
import {
  abrirPdf,
  type Credito,
  EstadoCuota,
  MEDIO_COBRO,
  nombreRecibo,
  SituacionCredito,
} from './cobranza.tsx'

type Medio = (typeof MEDIOS_COBRO)[number]

const sinCeros = (t: string) => (t.includes('.') ? t.replace(/\.?0+$/, '') : t)
const validarMotivo = (v: string) =>
  v.trim().length < MINIMO_MOTIVO_CARTERA ? 'Decí por qué: queda escrito' : null

/** Lo que conviene cobrar: lo vencido, o si está al día, la próxima cuota. */
function sugerido(c: Credito): string {
  if (Number(c.vencido) > 0) return c.vencido
  const proxima = c.cuotasDetalle.find((q) => q.estado !== 'pagada')
  if (!proxima) return '0'
  return (Number(proxima.pendiente) + Number(proxima.punitorioPendiente)).toFixed(2)
}

export function PantallaCredito() {
  const { id } = getRouteApi('/con-sesion/cobranza/$id').useParams()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const navegar = useNavigate()
  useVolver(() => void navegar({ to: '/cobranza' }))
  const consulta = useQuery({
    queryKey: ['cobranza', tenantId, 'ficha', id],
    queryFn: () => api.cobranza.ficha({ id }),
  })
  const c = consulta.data

  return (
    <Shell
      titulo={c ? `Cuotas de ${c.cliente.nombre}` : 'Cuenta corriente'}
      requiere={accesoDeRuta(contrato.cobranza.ficha)}
    >
      <Link to="/cobranza" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Toda la cobranza
      </Link>
      {consulta.isPending && <div className="h-48 animate-pulse rounded-base bg-superficie" />}
      {consulta.isError && (
        <p role="alert" className="text-dato text-critico">
          {mensajeGeneral(consulta.error)}
        </p>
      )}
      {c && <Ficha key={`${c.ventaId}-${c.recibos.length}`} credito={c} />}
    </Shell>
  )
}

function Ficha({ credito: c }: { credito: Credito }) {
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const puedeCobrar = usePuedeUsar(contrato.cobranza.cobrar) && Number(c.deudaTotal) > 0
  const puedeAnular = usePuedeUsar(contrato.cobranza.anularCobro)
  const puedeAvisar = usePuedeUsar(contrato.cobranza.avisar) && c.cuotasVencidas > 0
  const [importe, setImporte] = useState(() => sinCeros(sugerido(c)))
  const [medio, setMedio] = useState<Medio>('efectivo')
  const [detalle, setDetalle] = useState('')

  const valor = numeroDeHoja(importe)
  const problema =
    valor === null || Number(valor) <= 0
      ? 'Escribí cuánto se cobra'
      : Number(valor) > Number(c.deudaTotal)
        ? `Es más de lo que debe hoy: ${importeUnidad(c.deudaTotal, c.moneda)}`
        : null

  const poner = async (f: Credito) => {
    cache.setQueryData(['cobranza', tenantId, 'ficha', c.ventaId], f)
    await cache.invalidateQueries({ queryKey: ['cobranza', tenantId] })
    await cache.invalidateQueries({ queryKey: ['ventas', tenantId] })
  }
  const cobrar = useMutation({
    mutationFn: () =>
      api.cobranza.cobrar({
        id: c.ventaId,
        importe: valor as string,
        medio,
        detalle: detalle.trim() || null,
      }),
    onSuccess: poner,
    meta: { exito: 'Cobro registrado', error: mensajeGeneral },
  })
  const anular = useMutation({
    mutationFn: (d: { id: string; motivo: string }) => api.cobranza.anularCobro(d),
    onSuccess: poner,
    meta: { exito: 'Recibo anulado', error: mensajeGeneral },
  })

  async function pedirCobrar() {
    if (!puedeCobrar || problema || cobrar.isPending) return
    const si = await confirmar({
      titulo: `¿Cobrarle ${importeUnidad(valor as string, c.moneda)} a ${c.cliente.nombre}?`,
      texto: `En ${MEDIO_COBRO[medio].toLowerCase()}. Se imputa a las cuotas más viejas, primero sus punitorios.`,
      confirmar: 'Cobrar',
    })
    if (si) cobrar.mutate()
  }
  useAtajo('cobranza.cobrar', () => void pedirCobrar(), puedeCobrar)

  const avisar = useMutation({
    mutationFn: (email: string) => api.cobranza.avisar({ id: c.ventaId, email }),
    meta: {
      exito: (r) => `Aviso enviado a ${(r as { enviadoA: string }).enviadoA}`,
      error: mensajeGeneral,
    },
  })
  async function pedirAviso() {
    const email = await preguntar({
      titulo: 'Avisarle por mail lo que tiene vencido',
      texto: `Le llega el detalle de las cuotas vencidas y lo que debe hoy: ${importeUnidad(c.vencido, c.moneda)}.`,
      confirmar: 'Mandar el aviso',
      campo: {
        etiqueta: 'Correo',
        valor: c.emailCliente ?? '',
        validar: (v) =>
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'Ese correo no es válido',
      },
    })
    if (email) avisar.mutate(email.trim())
  }

  const ultimo = c.recibos.find((r) => r.estado === 'vigente')
  async function pedirAnular(r: Credito['recibos'][number]) {
    const motivo = await preguntar({
      titulo: `¿Anular el ${nombreRecibo(r.numero).toLowerCase()}?`,
      texto: `Lo que se cobró, ${importeUnidad(r.importe, r.moneda)}, vuelve a deberse.`,
      confirmar: 'Anular el recibo',
      peligro: true,
      campo: { etiqueta: 'Por qué', valor: '', validar: validarMotivo },
    })
    if (motivo) anular.mutate({ id: r.id, motivo: motivo.trim() })
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_20rem]">
      <div className="grid content-start gap-3">
        <Bloque
          titulo="El crédito"
          accion={
            <span className="flex items-center gap-2">
              {c.documento === 'pagare' && (
                <Boton
                  tamano="chico"
                  icono={<IconoImprimir />}
                  onClick={() => void abrirPdf(() => api.cobranza.pagares({ id: c.ventaId }))}
                >
                  Pagarés
                </Boton>
              )}
              <SituacionCredito situacion={c.situacion} />
            </span>
          }
        >
          <div className="grid gap-1 px-3 py-2.5 text-dato">
            <p>
              <Link
                to="/ventas/$id"
                params={{ id: c.ventaId }}
                className="font-mono text-marca hover:underline focus-visible:underline"
              >
                {nombreVenta(c.numero)}
              </Link>{' '}
              · {c.unidad}
            </p>
            <p className="text-etiqueta text-texto-suave">
              {`${importeUnidad(c.capital, c.moneda)} en ${c.cuotas} cuotas ${(
                FRECUENCIA_CUOTAS[c.frecuencia as keyof typeof FRECUENCIA_CUOTAS] ?? ''
              ).toLowerCase()}es · ${SISTEMA_CUOTAS[c.sistema as keyof typeof SISTEMA_CUOTAS] ?? ''}`}
              {c.tasaAnual && Number(c.tasaAnual) > 0
                ? ` al ${sinCeros(c.tasaAnual).replace('.', ',')} % nominal anual`
                : ''}
              {' · Punitorio: '}
              {c.punitorioDiario
                ? `${sinCeros(c.punitorioDiario).replace('.', ',')} % diario${c.diasGracia ? `, ${c.diasGracia} días de gracia` : ''}`
                : 'no cobra'}
            </p>
          </div>
        </Bloque>

        <Bloque titulo="Cuotas">
          <Cuotas credito={c} />
        </Bloque>

        <Bloque titulo="Recibos">
          {c.recibos.length === 0 && (
            <p className="px-3 py-3 text-dato text-texto-suave">Todavía no se cobró nada.</p>
          )}
          <ul className="divide-y divide-borde-suave">
            {c.recibos.map((r) => (
              <li
                key={r.id}
                aria-label={nombreRecibo(r.numero)}
                className={`grid gap-1 px-3 py-2 text-dato ${r.estado === 'anulado' ? 'text-texto-tenue' : ''}`}
              >
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono">{nombreRecibo(r.numero)}</span>
                  <span className="font-mono text-etiqueta">{fechaCorta(r.fecha)}</span>
                  <span className="text-etiqueta text-texto-suave">
                    {MEDIO_COBRO[r.medio]}
                    {r.detalle ? ` · ${r.detalle}` : ''} · {r.cobradoPor}
                  </span>
                  <span
                    className={`tabular ml-auto font-mono ${r.estado === 'anulado' ? 'line-through' : ''}`}
                  >
                    {importeUnidad(r.importe, r.moneda)}
                  </span>
                  <Boton
                    tamano="chico"
                    variante="sutil"
                    icono={<IconoImprimir />}
                    onClick={() => void abrirPdf(() => api.cobranza.reciboPdf({ id: r.id }))}
                  >
                    Imprimir
                  </Boton>
                  {puedeAnular && r.id === ultimo?.id && (
                    <Boton
                      tamano="chico"
                      variante="sutil"
                      icono={<IconoAnular />}
                      deshabilitado={anular.isPending}
                      onClick={() => void pedirAnular(r)}
                    >
                      Anular
                    </Boton>
                  )}
                </div>
                <span className="text-etiqueta text-texto-suave">
                  {r.estado === 'anulado'
                    ? `Anulado: ${r.anulacionMotivo ?? ''}`
                    : r.imputaciones
                        .map(
                          (i) =>
                            `Cuota ${i.cuota}: ${importeUnidad(i.aCuota, r.moneda)}${Number(i.punitorio) > 0 ? ` y ${importeUnidad(i.punitorio, r.moneda)} de punitorio` : ''}`,
                        )
                        .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </Bloque>
      </div>

      <aside className="grid content-start gap-3">
        <Bloque titulo="Cuenta">
          <dl className="grid gap-1.5 px-3 py-2.5 text-dato">
            <Total nombre="Saldo de las cuotas" valor={importeUnidad(c.saldo, c.moneda)} />
            <Total
              nombre={
                c.cuotasVencidas
                  ? `Vencido (${c.cuotasVencidas} ${c.cuotasVencidas === 1 ? 'cuota' : 'cuotas'}, ${c.diasAtraso} días)`
                  : 'Vencido'
              }
              valor={importeUnidad(c.vencido, c.moneda)}
              critico={Number(c.vencido) > 0}
            />
            <Total nombre="Debe hoy" valor={importeUnidad(c.deudaTotal, c.moneda)} fuerte />
          </dl>
          {puedeAvisar && (
            <div className="border-t border-borde-suave px-3 py-2">
              <Boton
                tamano="chico"
                icono={<IconoMail />}
                deshabilitado={avisar.isPending}
                onClick={() => void pedirAviso()}
              >
                Avisarle por mail
              </Boton>
            </div>
          )}
        </Bloque>

        {puedeCobrar && (
          <Bloque titulo="Cobrar">
            <div className="grid gap-2 px-3 py-2.5">
              <Campo
                etiqueta="Importe"
                inputMode="decimal"
                value={importe}
                onChange={(e) => setImporte(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {Number(c.vencido) > 0 && (
                  <Boton tamano="chico" onClick={() => setImporte(sinCeros(c.vencido))}>
                    Lo vencido
                  </Boton>
                )}
                <Boton tamano="chico" onClick={() => setImporte(sinCeros(c.deudaTotal))}>
                  Cancelar todo
                </Boton>
              </div>
              <Selector
                etiqueta="Medio"
                valor={medio}
                opciones={opcionesDe(MEDIO_COBRO)}
                onChange={(m) => m && setMedio(m)}
              />
              <Campo
                etiqueta="Detalle"
                value={detalle}
                maxLength={200}
                onChange={(e) => setDetalle(e.target.value)}
              />
              {problema && <p className="text-etiqueta text-critico">{problema}</p>}
              <Boton
                accion="cobranza.cobrar"
                variante="principal"
                deshabilitado={Boolean(problema) || cobrar.isPending}
                onClick={() => void pedirCobrar()}
              >
                Cobrar
              </Boton>
            </div>
          </Bloque>
        )}
      </aside>
    </div>
  )
}

function Cuotas({ credito: c }: { credito: Credito }) {
  const esEscritorio = useMedia(ES_ESCRITORIO)
  if (!esEscritorio) {
    return (
      <ul className="divide-y divide-borde-suave">
        {c.cuotasDetalle.map((q) => (
          <li key={q.numero} className="grid gap-0.5 px-3 py-2 text-dato">
            <div className="flex items-center gap-2">
              <span className="font-mono">Cuota {q.numero}</span>
              <span className="font-mono text-etiqueta">{fechaCorta(q.vencimiento)}</span>
              <span className="ml-auto">
                <EstadoCuota estado={q.estado} />
              </span>
            </div>
            <span className="tabular font-mono text-etiqueta">
              {importeUnidad(q.importe, c.moneda)}
              {q.estado !== 'pagada' && ` · falta ${importeUnidad(q.pendiente, c.moneda)}`}
              {Number(q.punitorioPendiente) > 0 &&
                ` · punitorio ${importeUnidad(q.punitorioPendiente, c.moneda)}`}
            </span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <table className="w-full text-dato">
      <thead>
        <tr className="text-left text-etiqueta text-texto-tenue">
          {['Cuota', 'Vence', 'Estado', 'Importe', 'Pagado', 'Punitorio', 'Falta'].map((t, i) => (
            <th
              key={t}
              className={`border-b border-borde px-3 py-1.5 font-medium ${i >= 3 ? 'text-right' : ''}`}
            >
              {t}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {c.cuotasDetalle.map((q) => (
          <tr key={q.numero} className={q.estado === 'pagada' ? 'text-texto-suave' : ''}>
            <td className="h-fila border-b border-borde-suave px-3 font-mono">{q.numero}</td>
            <td className="h-fila border-b border-borde-suave px-3 font-mono text-etiqueta">
              {fechaCorta(q.vencimiento)}
            </td>
            <td className="h-fila border-b border-borde-suave px-3">
              <EstadoCuota estado={q.estado} />
              {q.diasAtraso > 0 && (
                <span className="ml-2 text-etiqueta text-critico">{q.diasAtraso} días</span>
              )}
            </td>
            <Importe>{importeUnidad(q.importe, c.moneda)}</Importe>
            <Importe>{importeUnidad(q.pagado, c.moneda)}</Importe>
            <Importe>
              {Number(q.punitorioPendiente) > 0
                ? importeUnidad(q.punitorioPendiente, c.moneda)
                : Number(q.punitorioCobrado) > 0
                  ? `cobrado ${importeUnidad(q.punitorioCobrado, c.moneda)}`
                  : '—'}
            </Importe>
            <Importe fuerte={q.estado !== 'pagada'}>{importeUnidad(q.pendiente, c.moneda)}</Importe>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Importe({ children, fuerte = false }: { children: ReactNode; fuerte?: boolean }) {
  return (
    <td
      className={`tabular h-fila border-b border-borde-suave px-3 text-right font-mono ${fuerte ? 'font-semibold' : ''}`}
    >
      {children}
    </td>
  )
}

function Bloque({
  titulo,
  accion,
  children,
}: {
  titulo: string
  accion?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      aria-label={titulo}
      className="overflow-hidden rounded-base border border-borde bg-superficie"
    >
      <header className="flex items-center justify-between gap-2 border-b border-borde px-3 py-2">
        <h2 className="font-display text-dato font-semibold">{titulo}</h2>
        {accion}
      </header>
      {children}
    </section>
  )
}

function Total({
  nombre,
  valor,
  fuerte = false,
  critico = false,
}: {
  nombre: string
  valor: string
  fuerte?: boolean
  critico?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-etiqueta text-texto-suave">{nombre}</dt>
      <dd
        className={`tabular font-mono ${fuerte ? 'font-semibold' : ''} ${critico ? 'text-critico' : ''}`}
      >
        {valor}
      </dd>
    </div>
  )
}
