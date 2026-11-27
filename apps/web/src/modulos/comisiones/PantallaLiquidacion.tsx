import { accesoDeRuta, contrato } from '@gpb/contracts'
import { MINIMO_MOTIVO_CARTERA, numeroDeHoja } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { confirmar, preguntar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoBorrar, IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useVolver } from '../../teclado/index.ts'
import { fechaCorta, importeUnidad } from '../stock/stock.tsx'
import { EstadoLiquidacion, type Liquidacion, nombreLiquidacion, Totales } from './comisiones.tsx'

const validarMotivo = (v: string) =>
  v.trim().length < MINIMO_MOTIVO_CARTERA ? 'Decí por qué: queda escrito' : null
const MONEDAS = [
  { valor: 'ARS' as const, texto: 'Pesos' },
  { valor: 'USD' as const, texto: 'Dólares' },
]

export function PantallaLiquidacion() {
  const { id } = getRouteApi('/con-sesion/comisiones/$id').useParams()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const navegar = useNavigate()
  useVolver(() => void navegar({ to: '/comisiones' }))
  const consulta = useQuery({
    queryKey: ['comisiones', tenantId, 'ficha', id],
    queryFn: () => api.comisiones.ficha({ id }),
  })
  const l = consulta.data

  return (
    <Shell
      titulo={l ? `${nombreLiquidacion(l.numero)} · ${l.vendedor.nombre}` : 'Liquidación'}
      requiere={accesoDeRuta(contrato.comisiones.ficha)}
    >
      <Link to="/comisiones" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todas las comisiones
      </Link>
      {consulta.isPending && <div className="h-48 animate-pulse rounded-base bg-superficie" />}
      {consulta.isError && (
        <p role="alert" className="text-dato text-critico">
          {mensajeGeneral(consulta.error)}
        </p>
      )}
      {l && <Ficha liquidacion={l} />}
    </Shell>
  )
}

function Ficha({ liquidacion: l }: { liquidacion: Liquidacion }) {
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const puedeEditar = usePuedeUsar(contrato.comisiones.ajustar)
  const puedeAnular = usePuedeUsar(contrato.comisiones.anular)
  const borrador = l.estado === 'borrador' && puedeEditar
  const [concepto, setConcepto] = useState('')
  const [importe, setImporte] = useState('')
  const [moneda, setMoneda] = useState<'ARS' | 'USD'>('ARS')

  const poner = async (f: Liquidacion) => {
    cache.setQueryData(['comisiones', tenantId, 'ficha', l.id], f)
    await cache.invalidateQueries({ queryKey: ['comisiones', tenantId] })
  }
  const recalcular = useMutation({
    mutationFn: () => api.comisiones.recalcular({ id: l.id }),
    onSuccess: poner,
    meta: { exito: 'Recalculada con las reglas de hoy', error: mensajeGeneral },
  })
  // «-15.000» resta: el signo va adelante, y el número se lee como en el resto del sistema.
  const valor = (() => {
    const t = importe.trim()
    const negativo = t.startsWith('-') || t.startsWith('−')
    const n = numeroDeHoja(t.replace(/^[-−]\s*/, ''))
    return n === null || Number(n) === 0 ? null : negativo ? `-${n}` : n
  })()
  const ajustar = useMutation({
    mutationFn: () =>
      api.comisiones.ajustar({
        id: l.id,
        concepto: concepto.trim(),
        importe: valor as string,
        moneda,
      }),
    onSuccess: async (f) => {
      setConcepto('')
      setImporte('')
      await poner(f)
    },
    meta: { exito: 'Ajuste agregado', error: mensajeGeneral },
  })
  const quitar = useMutation({
    mutationFn: (renglonId: string) => api.comisiones.quitarAjuste({ id: l.id, renglonId }),
    onSuccess: poner,
    meta: { exito: 'Ajuste quitado', error: mensajeGeneral },
  })
  const cerrar = useMutation({
    mutationFn: () => api.comisiones.cerrar({ id: l.id }),
    onSuccess: poner,
    meta: { exito: 'Liquidación cerrada', error: mensajeGeneral },
  })
  const pagar = useMutation({
    mutationFn: () => api.comisiones.pagar({ id: l.id }),
    onSuccess: poner,
    meta: { exito: 'Liquidación pagada', error: mensajeGeneral },
  })
  const anular = useMutation({
    mutationFn: (motivo: string) => api.comisiones.anular({ id: l.id, motivo }),
    onSuccess: poner,
    meta: { exito: 'Liquidación anulada', error: mensajeGeneral },
  })

  const totales = l.totales.map((t) => importeUnidad(t.importe, t.moneda)).join(' + ') || '$ 0,00'
  async function pedirCerrar() {
    const si = await confirmar({
      titulo: `¿Cerrar la liquidación de ${l.vendedor.nombre} por ${totales}?`,
      texto: 'Los importes quedan fijos: cambiar las reglas después no la toca.',
      confirmar: 'Cerrar',
    })
    if (si) cerrar.mutate()
  }
  async function pedirPagar() {
    const si = await confirmar({
      titulo: `¿Se le pagaron ${totales} a ${l.vendedor.nombre}?`,
      texto: 'Pagada, la liquidación ya no se anula.',
      confirmar: 'Pagada',
    })
    if (si) pagar.mutate()
  }
  async function pedirAnular() {
    const motivo = await preguntar({
      titulo: `¿Anular la ${nombreLiquidacion(l.numero).toLowerCase()}?`,
      texto: 'Sus ventas vuelven a la próxima liquidación.',
      confirmar: 'Anular',
      peligro: true,
      campo: { etiqueta: 'Por qué', valor: '', validar: validarMotivo },
    })
    if (motivo) anular.mutate(motivo.trim())
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_20rem]">
      <section
        aria-label="Comisiones"
        className="overflow-hidden rounded-base border border-borde bg-superficie"
      >
        <header className="flex items-center justify-between gap-2 border-b border-borde px-3 py-2">
          <h2 className="font-display text-dato font-semibold">
            Lo devengado hasta el {fechaCorta(l.hasta)}
          </h2>
          <EstadoLiquidacion estado={l.estado} />
        </header>
        {l.renglones.length === 0 && (
          <p className="px-3 py-3 text-dato text-texto-suave">
            Quedó vacía: agregá un ajuste o anulala.
          </p>
        )}
        <ul className="divide-y divide-borde-suave">
          {l.renglones.map((r) => (
            <li key={r.id} aria-label={r.concepto} className="grid gap-0.5 px-3 py-2 text-dato">
              <div className="flex flex-wrap items-center gap-x-3">
                {r.venta ? (
                  <Link
                    to="/ventas/$id"
                    params={{ id: r.venta.id }}
                    className="text-marca hover:underline focus-visible:underline"
                  >
                    {r.concepto}
                  </Link>
                ) : (
                  <span>{r.concepto}</span>
                )}
                {r.tipo !== 'venta' && (
                  <span className="text-etiqueta text-texto-suave">
                    {r.tipo === 'reverso' ? 'se descuenta' : 'ajuste'}
                  </span>
                )}
                <span
                  className={`tabular ml-auto font-mono ${Number(r.importe) < 0 ? 'text-critico' : ''}`}
                >
                  {Number(r.importe) < 0 ? '− ' : ''}
                  {importeUnidad(r.importe.replace('-', ''), r.moneda)}
                </span>
                {borrador && r.tipo === 'ajuste' && (
                  <Boton
                    tamano="chico"
                    variante="sutil"
                    icono={<IconoBorrar />}
                    deshabilitado={quitar.isPending}
                    onClick={() => quitar.mutate(r.id)}
                  >
                    Quitar
                  </Boton>
                )}
              </div>
              {(r.base || r.aviso) && (
                <span className="text-etiqueta text-texto-suave">
                  {r.base}
                  {r.aviso && (
                    <span className="text-atencion">
                      {r.base ? ' · ' : ''}
                      {r.aviso}
                    </span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
        {borrador && (
          <div className="grid items-end gap-2 border-t border-borde px-3 py-2.5 md:grid-cols-[1fr_9rem_7rem_auto]">
            <Campo
              etiqueta="Ajuste: por qué"
              value={concepto}
              maxLength={200}
              onChange={(e) => setConcepto(e.target.value)}
            />
            <Campo
              etiqueta="Importe (− resta)"
              inputMode="decimal"
              value={importe}
              onChange={(e) => setImporte(e.target.value)}
            />
            <Selector
              etiqueta="Moneda"
              valor={moneda}
              opciones={MONEDAS}
              onChange={(m) => m && setMoneda(m)}
            />
            <Boton
              tamano="chico"
              deshabilitado={
                concepto.trim().length < MINIMO_MOTIVO_CARTERA ||
                valor === null ||
                ajustar.isPending
              }
              onClick={() => ajustar.mutate()}
            >
              Agregar
            </Boton>
          </div>
        )}
      </section>

      <aside className="grid content-start gap-3">
        <section
          aria-label="Total"
          className="rounded-base border border-borde bg-superficie px-3 py-2.5"
        >
          <p className="text-etiqueta text-texto-suave">A pagarle a {l.vendedor.nombre}</p>
          <p className="text-ui font-semibold">
            <Totales totales={l.totales} />
          </p>
          <ul className="mt-1 text-etiqueta text-texto-suave">
            {l.cerradaEn && <li>Cerrada el {new Date(l.cerradaEn).toLocaleDateString('es-AR')}</li>}
            {l.pagadaEn && <li>Pagada el {new Date(l.pagadaEn).toLocaleDateString('es-AR')}</li>}
            {l.anulacionMotivo && <li>Anulada: {l.anulacionMotivo}</li>}
          </ul>
        </section>
        {borrador && (
          <>
            <Boton deshabilitado={recalcular.isPending} onClick={() => recalcular.mutate()}>
              Recalcular con las reglas de hoy
            </Boton>
            <Boton
              variante="principal"
              deshabilitado={cerrar.isPending}
              onClick={() => void pedirCerrar()}
            >
              Cerrar la liquidación
            </Boton>
          </>
        )}
        {l.estado === 'cerrada' && puedeEditar && (
          <Boton
            variante="principal"
            deshabilitado={pagar.isPending}
            onClick={() => void pedirPagar()}
          >
            Se pagó
          </Boton>
        )}
        {puedeAnular && (l.estado === 'borrador' || l.estado === 'cerrada') && (
          <Boton
            variante="peligro"
            deshabilitado={anular.isPending}
            onClick={() => void pedirAnular()}
          >
            Anular
          </Boton>
        )}
      </aside>
    </div>
  )
}
