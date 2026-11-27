import { accesoDeRuta, contrato } from '@gpb/contracts'
import {
  type CargoGasto,
  type EstadoTramite as Estado,
  MINIMO_MOTIVO_CARTERA,
  numeroDeHoja,
} from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { preguntar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoAgregar, IconoBorrar, IconoVolver } from '../../componentes/iconos.tsx'
import { Patente } from '../../componentes/Patente.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useAtajo, useCambiosSinGuardar, useVolver } from '../../teclado/index.ts'
import { fechaCorta, importeUnidad } from '../stock/stock.tsx'
import { nombreVenta } from '../ventas/ventas.ts'
import { EstadoTramite, nombreTramite, TIPO_TRAMITE, type Tramite } from './gestoria.tsx'

const validarMotivo = (v: string) =>
  v.trim().length < MINIMO_MOTIVO_CARTERA ? 'Decí por qué: queda escrito' : null
const sinCeros = (t: string | null) => (t ? (t.includes('.') ? t.replace(/\.?0+$/, '') : t) : '')
const CARGOS = [
  { valor: 'cliente' as const, texto: 'Lo paga el cliente' },
  { valor: 'concesionaria' as const, texto: 'Lo pone la concesionaria' },
]
const MONEDAS = [
  { valor: 'ARS' as const, texto: 'Pesos' },
  { valor: 'USD' as const, texto: 'Dólares' },
]

interface Gasto {
  clave: number
  concepto: string
  importe: string
  cargo: CargoGasto
}
let proxima = 1

export function PantallaTramite() {
  const { id } = getRouteApi('/con-sesion/gestoria/$id').useParams()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const consulta = useQuery({
    queryKey: ['gestoria', tenantId, 'ficha', id],
    queryFn: () => api.gestoria.ficha({ id }),
  })
  const t = consulta.data

  return (
    <Shell
      titulo={t ? `${TIPO_TRAMITE[t.tipo]} · ${nombreTramite(t.numero)}` : 'Trámite'}
      requiere={accesoDeRuta(contrato.gestoria.ficha)}
    >
      <Link to="/gestoria" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todos los trámites
      </Link>
      {consulta.isPending && <div className="h-48 animate-pulse rounded-base bg-superficie" />}
      {consulta.isError && (
        <p role="alert" className="text-dato text-critico">
          {mensajeGeneral(consulta.error)}
        </p>
      )}
      {t && <Ficha key={`${t.id}-${t.estado}`} tramite={t} />}
    </Shell>
  )
}

function Ficha({ tramite: t }: { tramite: Tramite }) {
  const navegar = useNavigate()
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  useVolver(() => void navegar({ to: '/gestoria' }))
  const cerrado = t.estado === 'entregado' || t.estado === 'anulado'
  const puedeEditar = usePuedeUsar(contrato.gestoria.guardar) && !cerrado
  const puedeAnular = usePuedeUsar(contrato.gestoria.anular) && t.siguientes.includes('anulado')
  const esPrenda = t.tipo === 'prenda' || t.tipo === 'cancelacion_prenda'

  const gestores = useQuery({
    queryKey: ['gestoria', tenantId, 'gestores'],
    queryFn: () => api.gestoria.gestores({ todos: false }),
    enabled: puedeEditar,
  })
  const [gestorId, setGestorId] = useState<string | null>(t.gestor?.id ?? null)
  const [registro, setRegistro] = useState(t.registro ?? '')
  const [acreedor, setAcreedor] = useState(t.prendaAcreedor ?? '')
  const [monto, setMonto] = useState(sinCeros(t.prendaMonto))
  const [moneda, setMoneda] = useState<'ARS' | 'USD'>(t.prendaMoneda ?? 'ARS')
  const [observaciones, setObservaciones] = useState(t.observaciones ?? '')
  const [gastos, setGastos] = useState<Gasto[]>(() =>
    t.gastos.map((g) => ({ clave: proxima++, ...g, importe: sinCeros(g.importe) })),
  )
  const [cambios, setCambios] = useState(false)
  useCambiosSinGuardar(cambios)
  const tocar = () => setCambios(true)

  const problema = gastos.some((g) => !g.concepto.trim() || !(Number(numeroDeHoja(g.importe)) > 0))
    ? 'Revisá los gastos: concepto e importe'
    : monto.trim() && !(Number(numeroDeHoja(monto)) > 0)
      ? 'El monto de la prenda es un número'
      : null

  const poner = async (f: Tramite) => {
    cache.setQueryData(['gestoria', tenantId, 'ficha', t.id], f)
    setCambios(false)
    await cache.invalidateQueries({ queryKey: ['gestoria', tenantId] })
    await cache.invalidateQueries({ queryKey: ['ventas', tenantId] })
  }
  const guardar = useMutation({
    mutationFn: () =>
      api.gestoria.guardar({
        id: t.id,
        gestorId,
        registro: registro.trim() || null,
        prendaAcreedor: esPrenda ? acreedor.trim() || null : null,
        prendaMonto: esPrenda && monto.trim() ? numeroDeHoja(monto) : null,
        prendaMoneda: esPrenda && monto.trim() ? moneda : null,
        observaciones: observaciones.trim() || null,
        gastos: gastos.map((g) => ({
          concepto: g.concepto.trim(),
          importe: numeroDeHoja(g.importe) as string,
          cargo: g.cargo,
        })),
      }),
    onSuccess: poner,
    meta: { exito: 'Trámite guardado', error: mensajeGeneral },
  })
  useAtajo(
    'global.guardar',
    () => !problema && !guardar.isPending && guardar.mutate(),
    puedeEditar && cambios,
  )

  const avanzar = useMutation({
    mutationFn: (d: {
      estado: 'presentado' | 'observado' | 'inscripto' | 'entregado'
      registro?: string
      observacion?: string
      dominio?: string
      entregadoA?: string
    }) => api.gestoria.avanzar({ id: t.id, ...d }),
    onSuccess: poner,
    meta: { exito: 'Listo', error: mensajeGeneral },
  })
  const anular = useMutation({
    mutationFn: (motivo: string) => api.gestoria.anular({ id: t.id, motivo }),
    onSuccess: poner,
    meta: { exito: 'Trámite anulado', error: mensajeGeneral },
  })

  async function pasarA(estado: Estado) {
    if (cambios) await guardar.mutateAsync()
    if (estado === 'presentado') {
      const r = await preguntar({
        titulo:
          t.estado === 'observado' ? '¿Se volvió a presentar?' : '¿Se presentó en el Registro?',
        texto: 'Queda con la fecha de hoy.',
        confirmar: 'Presentado',
        campo: { etiqueta: 'Registro seccional', valor: registro, validar: () => null },
      })
      if (r !== null && r !== undefined)
        avanzar.mutate({ estado, ...(r.trim() ? { registro: r.trim() } : {}) })
    }
    if (estado === 'observado') {
      const r = await preguntar({
        titulo: '¿Qué observó el Registro?',
        texto: 'Se corrige y se vuelve a presentar.',
        confirmar: 'Volvió observado',
        campo: {
          etiqueta: 'Observación',
          valor: '',
          validar: (v) => (v.trim().length < 3 ? 'Decí qué observó' : null),
        },
      })
      if (r) avanzar.mutate({ estado, observacion: r.trim() })
    }
    if (estado === 'inscripto') {
      if (t.tipo === 'inscripcion_inicial') {
        const r = await preguntar({
          titulo: '¿Qué dominio asignó el Registro?',
          texto: 'Queda en la ficha del vehículo.',
          confirmar: 'Inscripto',
          campo: {
            etiqueta: 'Dominio',
            valor: '',
            validar: (v) =>
              /^([A-Z]{3}[0-9]{3}|[A-Z]{2}[0-9]{3}[A-Z]{2})$/.test(
                v.trim().toUpperCase().replace(/[\s-]/g, ''),
              )
                ? null
                : 'Es ABC123 o AB123CD',
          },
        })
        if (r) avanzar.mutate({ estado, dominio: r.trim().toUpperCase().replace(/[\s-]/g, '') })
      } else {
        avanzar.mutate({ estado })
      }
    }
    if (estado === 'entregado') {
      const r = await preguntar({
        titulo: '¿A quién se le entregaron los papeles?',
        texto: 'El trámite queda terminado.',
        confirmar: 'Entregados',
        campo: {
          etiqueta: 'Nombre',
          valor: t.titular.nombre,
          validar: (v) => (v.trim().length < 3 ? 'Decí a quién' : null),
        },
      })
      if (r) avanzar.mutate({ estado, entregadoA: r.trim() })
    }
    if (estado === 'anulado') {
      const r = await preguntar({
        titulo: `¿Anular el ${nombreTramite(t.numero).toLowerCase()}?`,
        texto: 'Sus formularios quedan anulados: un formulario usado no se reusa.',
        confirmar: 'Anular',
        peligro: true,
        campo: { etiqueta: 'Por qué', valor: '', validar: validarMotivo },
      })
      if (r) anular.mutate(r.trim())
    }
  }

  const VERBO: Partial<Record<Estado, string>> = {
    presentado: t.estado === 'observado' ? 'Se volvió a presentar' : 'Se presentó',
    observado: 'Volvió observado',
    inscripto: 'Se inscribió',
    entregado: 'Se entregaron los papeles',
  }
  const sinGestor = [{ valor: '', texto: 'Sin gestor: lo hace la casa' }]

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_20rem]">
      <div className="grid content-start gap-3">
        <Bloque titulo="El trámite" accion={<EstadoTramite estado={t.estado} />}>
          <div className="grid gap-1 px-3 py-2.5 text-dato">
            <p className="flex flex-wrap items-center gap-2">
              <b>{t.vehiculo.nombre}</b>
              {t.vehiculo.dominio ? (
                <Patente dominio={t.vehiculo.dominio} />
              ) : (
                <span className="font-mono text-etiqueta text-texto-suave">
                  {t.vehiculo.chasis}
                </span>
              )}
            </p>
            <p>
              Titular: <b>{t.titular.nombre}</b>
              {t.venta && (
                <>
                  {' · '}
                  <Link
                    to="/ventas/$id"
                    params={{ id: t.venta.id }}
                    className="font-mono text-marca hover:underline focus-visible:underline"
                  >
                    {nombreVenta(t.venta.numero)}
                  </Link>
                </>
              )}
            </p>
            <ul className="text-etiqueta text-texto-suave">
              {t.presentadoEn && (
                <li>
                  Presentado el {fechaCorta(t.presentadoEn)}
                  {t.registro ? ` en ${t.registro}` : ''}
                </li>
              )}
              {t.observacion && <li className="text-critico">Observado: {t.observacion}</li>}
              {t.inscriptoEn && (
                <li>
                  Inscripto el {fechaCorta(t.inscriptoEn)}
                  {t.dominioAsignado ? `, dominio ${t.dominioAsignado}` : ''}
                </li>
              )}
              {t.entregadoEn && (
                <li>
                  Papeles entregados el {fechaCorta(t.entregadoEn)} a {t.entregadoA}
                </li>
              )}
              {t.anulacionMotivo && <li>Anulado: {t.anulacionMotivo}</li>}
            </ul>
          </div>
        </Bloque>

        <Bloque titulo="Datos">
          {puedeEditar ? (
            <div className="grid gap-3 p-3 md:grid-cols-2">
              <Selector
                etiqueta="Gestor"
                valor={gestorId ?? ''}
                opciones={[
                  ...sinGestor,
                  ...(gestores.data ?? []).map((g) => ({ valor: g.id, texto: g.nombre })),
                ]}
                onChange={(v) => {
                  tocar()
                  setGestorId(v || null)
                }}
              />
              <Campo
                etiqueta="Registro seccional"
                value={registro}
                maxLength={120}
                onChange={(e) => {
                  tocar()
                  setRegistro(e.target.value)
                }}
              />
              {esPrenda && (
                <>
                  <Campo
                    etiqueta="Acreedor"
                    value={acreedor}
                    maxLength={160}
                    onChange={(e) => {
                      tocar()
                      setAcreedor(e.target.value)
                    }}
                  />
                  <div className="grid grid-cols-[1fr_8rem] gap-2">
                    <Campo
                      etiqueta="Monto"
                      inputMode="decimal"
                      value={monto}
                      onChange={(e) => {
                        tocar()
                        setMonto(e.target.value)
                      }}
                    />
                    <Selector
                      etiqueta="Moneda"
                      valor={moneda}
                      opciones={MONEDAS}
                      onChange={(m) => {
                        tocar()
                        if (m) setMoneda(m)
                      }}
                    />
                  </div>
                </>
              )}
              <div className="md:col-span-2">
                <Campo
                  etiqueta="Observaciones"
                  value={observaciones}
                  maxLength={1000}
                  onChange={(e) => {
                    tocar()
                    setObservaciones(e.target.value)
                  }}
                />
              </div>
            </div>
          ) : (
            <p className="px-3 py-2.5 text-dato">
              Gestor: {t.gestor?.nombre ?? 'de la casa'}
              {esPrenda && t.prendaAcreedor
                ? ` · Prenda a favor de ${t.prendaAcreedor}${t.prendaMonto ? ` por ${importeUnidad(t.prendaMonto, t.prendaMoneda ?? 'ARS')}` : ''}`
                : ''}
              {t.observaciones ? ` · ${t.observaciones}` : ''}
            </p>
          )}
        </Bloque>

        <Bloque
          titulo="Gastos"
          accion={
            puedeEditar && (
              <Boton
                tamano="chico"
                icono={<IconoAgregar />}
                onClick={() => {
                  tocar()
                  setGastos((xs) => [
                    ...xs,
                    { clave: proxima++, concepto: '', importe: '', cargo: 'cliente' },
                  ])
                }}
              >
                Agregar
              </Boton>
            )
          }
        >
          {gastos.length === 0 && (
            <p className="px-3 py-3 text-dato text-texto-suave">
              Sin gastos cargados. Aranceles, sellos y honorarios van acá.
            </p>
          )}
          <ul className="divide-y divide-borde-suave">
            {gastos.map((g, n) =>
              puedeEditar ? (
                <li
                  key={g.clave}
                  aria-label={`Gasto ${n + 1}`}
                  className="grid items-end gap-2 px-3 py-2.5 md:grid-cols-[1fr_9rem_13rem_auto]"
                >
                  <Campo
                    etiqueta="Concepto"
                    value={g.concepto}
                    maxLength={120}
                    onChange={(e) => {
                      tocar()
                      setGastos((xs) =>
                        xs.map((x) =>
                          x.clave === g.clave ? { ...x, concepto: e.target.value } : x,
                        ),
                      )
                    }}
                  />
                  <Campo
                    etiqueta="Importe"
                    inputMode="decimal"
                    value={g.importe}
                    onChange={(e) => {
                      tocar()
                      setGastos((xs) =>
                        xs.map((x) =>
                          x.clave === g.clave ? { ...x, importe: e.target.value } : x,
                        ),
                      )
                    }}
                  />
                  <Selector
                    etiqueta="Quién lo paga"
                    valor={g.cargo}
                    opciones={CARGOS}
                    onChange={(c) => {
                      tocar()
                      if (c)
                        setGastos((xs) =>
                          xs.map((x) => (x.clave === g.clave ? { ...x, cargo: c } : x)),
                        )
                    }}
                  />
                  <Boton
                    tamano="chico"
                    variante="sutil"
                    icono={<IconoBorrar />}
                    onClick={() => {
                      tocar()
                      setGastos((xs) => xs.filter((x) => x.clave !== g.clave))
                    }}
                  >
                    Quitar
                  </Boton>
                </li>
              ) : (
                <li key={g.clave} className="flex flex-wrap gap-x-3 px-3 py-2 text-dato">
                  <span>{g.concepto}</span>
                  <span className="text-etiqueta text-texto-suave">
                    {g.cargo === 'cliente' ? 'lo paga el cliente' : 'lo pone la concesionaria'}
                  </span>
                  <span className="tabular ml-auto font-mono">
                    {importeUnidad(numeroDeHoja(g.importe) ?? '0', 'ARS')}
                  </span>
                </li>
              ),
            )}
          </ul>
          {t.gastos.length > 0 && (
            <dl className="flex flex-wrap gap-x-6 border-t border-borde-suave px-3 py-2 text-etiqueta">
              <div className="flex gap-1.5">
                <dt className="text-texto-suave">Al cliente</dt>
                <dd className="tabular font-mono">{importeUnidad(t.totalCliente, 'ARS')}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="text-texto-suave">La concesionaria</dt>
                <dd className="tabular font-mono">{importeUnidad(t.totalConcesionaria, 'ARS')}</dd>
              </div>
            </dl>
          )}
        </Bloque>

        <Formularios tramite={t} editable={puedeEditar} onCambio={poner} />
      </div>

      <aside className="grid content-start gap-2">
        {problema && puedeEditar && <p className="text-etiqueta text-critico">{problema}</p>}
        {puedeEditar && (
          <Boton
            accion="global.guardar"
            deshabilitado={!cambios || Boolean(problema) || guardar.isPending}
            onClick={() => guardar.mutate()}
          >
            Guardar
          </Boton>
        )}
        {puedeEditar &&
          t.siguientes
            .filter((e) => e !== 'anulado')
            .map((e) => (
              <Boton
                key={e}
                variante={e === 'observado' ? 'normal' : 'principal'}
                deshabilitado={avanzar.isPending || Boolean(problema)}
                onClick={() => void pasarA(e)}
              >
                {VERBO[e]}
              </Boton>
            ))}
        {puedeAnular && (
          <Boton
            variante="peligro"
            deshabilitado={anular.isPending}
            onClick={() => void pasarA('anulado')}
          >
            Anular
          </Boton>
        )}
      </aside>
    </div>
  )
}

function Formularios({
  tramite: t,
  editable,
  onCambio,
}: {
  tramite: Tramite
  editable: boolean
  onCambio: (f: Tramite) => Promise<void>
}) {
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const [elegido, setElegido] = useState<string | null>(null)
  const disponibles = useQuery({
    queryKey: ['gestoria', tenantId, 'formularios', 'disponibles'],
    queryFn: () => api.gestoria.formularios({ pagina: 1, porPagina: 200, estado: 'disponible' }),
    enabled: editable,
  })
  const usar = useMutation({
    mutationFn: (formularioId: string) => api.gestoria.usarFormulario({ id: t.id, formularioId }),
    onSuccess: async (f) => {
      setElegido(null)
      await onCambio(f)
    },
    meta: { exito: 'Formulario anotado', error: mensajeGeneral },
  })
  const opciones = (disponibles.data?.datos ?? []).map((f) => ({
    valor: f.id,
    texto: `${f.tipo} · ${f.numero}${f.gestor ? ` · ${f.gestor.nombre}` : ''}`,
  }))

  return (
    <Bloque titulo="Formularios">
      {t.formularios.length === 0 && !editable && (
        <p className="px-3 py-3 text-dato text-texto-suave">No se anotó ningún formulario.</p>
      )}
      {t.formularios.length > 0 && (
        <ul className="divide-y divide-borde-suave">
          {t.formularios.map((f) => (
            <li key={f.id} className="px-3 py-1.5 font-mono text-dato">
              {f.tipo} · {f.numero}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <div className="grid items-end gap-2 border-t border-borde-suave px-3 py-2.5 md:grid-cols-[1fr_auto]">
          <Selector
            etiqueta="Formulario usado"
            valor={elegido}
            vacio={opciones.length ? 'Elegí el formulario' : 'No hay formularios cargados'}
            opciones={opciones}
            onChange={setElegido}
          />
          <Boton
            tamano="chico"
            deshabilitado={!elegido || usar.isPending}
            onClick={() => elegido && usar.mutate(elegido)}
          >
            Anotar
          </Boton>
        </div>
      )}
    </Bloque>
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
