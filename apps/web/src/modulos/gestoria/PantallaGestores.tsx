import { accesoDeRuta, contrato } from '@gpb/contracts'
import { numeroDeHoja } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { confirmar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useFilasConTeclado, useVolver } from '../../teclado/index.ts'
import { fechaCorta, importeUnidad } from '../stock/stock.tsx'
import type { Gestor } from './gestoria.tsx'

const MOVIMIENTOS = [
  { valor: 'anticipo' as const, texto: 'Anticipo: le damos plata' },
  { valor: 'pago' as const, texto: 'Pago de honorarios' },
  { valor: 'devolucion' as const, texto: 'Devolución: nos devuelve' },
]

/**
 * Quién hace los trámites. Los de afuera llevan cuenta: lo que se les dio contra lo que rindieron.
 * Elegir uno muestra su cuenta.
 */
export function PantallaGestores() {
  const navegar = useNavigate()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  useVolver(() => void navegar({ to: '/gestoria' }))
  const puedeConfigurar = usePuedeUsar(contrato.gestoria.crearGestor)
  const [elegido, setElegido] = useState<string | null>(null)
  const consulta = useQuery({
    queryKey: ['gestoria', tenantId, 'gestores', 'todos'],
    queryFn: () => api.gestoria.gestores({ todos: true }),
  })
  const lista = consulta.data ?? []
  const { propsFila } = useFilasConTeclado(lista, (g) => setElegido(g.id))

  return (
    <Shell titulo="Gestores" requiere={accesoDeRuta(contrato.gestoria.gestores)}>
      <Link to="/gestoria" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todos los trámites
      </Link>
      <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
        <section
          aria-label="Gestores"
          className="overflow-hidden rounded-base border border-borde bg-superficie"
        >
          {puedeConfigurar && elegido && (
            <header className="flex justify-end border-b border-borde px-3 py-2">
              <Boton tamano="chico" onClick={() => setElegido(null)}>
                Nuevo gestor
              </Boton>
            </header>
          )}
          {consulta.isPending && (
            <div className="m-3 h-24 animate-pulse rounded-base bg-superficie-2" />
          )}
          {consulta.data && lista.length === 0 && (
            <p className="px-3 py-4 text-dato text-texto-suave">
              Todavía no hay gestores. Sin gestor, los trámites los hace la casa.
            </p>
          )}
          <ul className="divide-y divide-borde-suave">
            {lista.map((g, i) => (
              <li key={g.id} {...propsFila(i)}>
                <button
                  type="button"
                  aria-pressed={elegido === g.id}
                  onClick={() => setElegido(g.id)}
                  className={`grid w-full gap-0.5 px-3 py-2 text-left text-dato hover:bg-superficie-2 focus-visible:bg-superficie-2 ${elegido === g.id ? 'bg-superficie-2' : ''} ${g.activo ? '' : 'text-texto-tenue'}`}
                >
                  <span className="flex items-baseline gap-2">
                    <b>{g.nombre}</b>
                    <span className="text-etiqueta text-texto-suave">
                      {g.interno ? 'de la casa' : 'de afuera'}
                      {g.activo ? '' : ' · dado de baja'}
                    </span>
                    {!g.interno && (
                      <span
                        className={`tabular ml-auto font-mono ${Number(g.saldo) < 0 ? 'text-atencion' : ''}`}
                      >
                        {importeUnidad(g.saldo, 'ARS')}
                      </span>
                    )}
                  </span>
                  <span className="text-etiqueta text-texto-suave">
                    {g.tramitesVivos === 1
                      ? 'Un trámite sin terminar'
                      : `${g.tramitesVivos} trámites sin terminar`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid content-start gap-3">
          {elegido && <Cuenta key={elegido} id={elegido} />}
          {puedeConfigurar && (
            <DatosGestor
              key={elegido ?? 'nuevo'}
              gestor={lista.find((g) => g.id === elegido) ?? null}
              alCrear={(id) => setElegido(id)}
            />
          )}
        </div>
      </div>
    </Shell>
  )
}

function Cuenta({ id }: { id: string }) {
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const puedeMover = usePuedeUsar(contrato.gestoria.moverCuenta)
  const consulta = useQuery({
    queryKey: ['gestoria', tenantId, 'cuenta', id],
    queryFn: () => api.gestoria.cuenta({ id }),
  })
  const [tipo, setTipo] = useState<(typeof MOVIMIENTOS)[number]['valor']>('anticipo')
  const [importe, setImporte] = useState('')
  const [detalle, setDetalle] = useState('')
  const valor = numeroDeHoja(importe)
  const mover = useMutation({
    mutationFn: () =>
      api.gestoria.moverCuenta({
        id,
        tipo,
        importe: valor as string,
        detalle: detalle.trim() || null,
      }),
    onSuccess: async (c) => {
      setImporte('')
      setDetalle('')
      cache.setQueryData(['gestoria', tenantId, 'cuenta', id], c)
      await cache.invalidateQueries({ queryKey: ['gestoria', tenantId, 'gestores'] })
    },
    meta: { exito: 'Anotado en la cuenta', error: mensajeGeneral },
  })
  const c = consulta.data
  if (!c) return <div className="h-32 animate-pulse rounded-base bg-superficie" />
  if (c.gestor.interno) {
    return (
      <p className="rounded-base border border-borde bg-superficie px-3 py-2.5 text-dato text-texto-suave">
        {c.gestor.nombre} es de la casa: no lleva cuenta corriente.
      </p>
    )
  }
  return (
    <section
      aria-label="Cuenta"
      className="overflow-hidden rounded-base border border-borde bg-superficie"
    >
      <header className="flex items-baseline justify-between gap-2 border-b border-borde px-3 py-2">
        <h2 className="font-display text-dato font-semibold">Cuenta de {c.gestor.nombre}</h2>
        <span className={`tabular font-mono ${Number(c.saldo) < 0 ? 'text-atencion' : ''}`}>
          {Number(c.saldo) < 0
            ? `Se le debe ${importeUnidad(c.saldo.replace('-', ''), 'ARS')}`
            : `Tiene sin rendir ${importeUnidad(c.saldo, 'ARS')}`}
        </span>
      </header>
      {c.movimientos.length === 0 && (
        <p className="px-3 py-3 text-dato text-texto-suave">Sin movimientos todavía.</p>
      )}
      <ul className="divide-y divide-borde-suave">
        {c.movimientos.map((m, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: los renglones no tienen id y llegan siempre en el mismo orden
          <li key={`${m.fecha}-${i}`} className="flex flex-wrap gap-x-3 px-3 py-1.5 text-dato">
            <span className="font-mono text-etiqueta">{fechaCorta(m.fecha)}</span>
            <span>{m.detalle}</span>
            <span
              className={`tabular ml-auto font-mono ${Number(m.importe) < 0 ? 'text-texto-suave' : ''}`}
            >
              {Number(m.importe) < 0 ? '− ' : ''}
              {importeUnidad(m.importe.replace('-', ''), 'ARS')}
            </span>
          </li>
        ))}
      </ul>
      {puedeMover && (
        <div className="grid items-end gap-2 border-t border-borde px-3 py-2.5 md:grid-cols-[1fr_8rem]">
          <Selector
            etiqueta="Qué"
            valor={tipo}
            opciones={MOVIMIENTOS}
            onChange={(t) => t && setTipo(t)}
          />
          <Campo
            etiqueta="Importe"
            inputMode="decimal"
            value={importe}
            onChange={(e) => setImporte(e.target.value)}
          />
          <Campo
            etiqueta="Detalle"
            value={detalle}
            maxLength={200}
            onChange={(e) => setDetalle(e.target.value)}
          />
          <Boton
            tamano="chico"
            deshabilitado={!(Number(valor) > 0) || mover.isPending}
            onClick={() => mover.mutate()}
          >
            Anotar
          </Boton>
        </div>
      )}
    </section>
  )
}

function DatosGestor({
  gestor: g,
  alCrear,
}: {
  gestor: Gestor | null
  alCrear: (id: string) => void
}) {
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const [nombre, setNombre] = useState(g?.nombre ?? '')
  const [cuit, setCuit] = useState(g?.cuit ?? '')
  const [telefono, setTelefono] = useState(g?.telefono ?? '')
  const [email, setEmail] = useState(g?.email ?? '')
  const [interno, setInterno] = useState(g?.interno ?? false)
  const datos = (activo: boolean) => ({
    nombre: nombre.trim(),
    cuit: cuit.trim() || null,
    telefono: telefono.trim() || null,
    email: email.trim() || null,
    interno,
    activo,
  })
  const guardar = useMutation({
    mutationFn: (activo: boolean) =>
      g
        ? api.gestoria.editarGestor({ id: g.id, ...datos(activo) })
        : api.gestoria.crearGestor(datos(true)),
    onSuccess: async (r) => {
      await cache.invalidateQueries({ queryKey: ['gestoria', tenantId] })
      if (!g) alCrear(r.id)
    },
    meta: { exito: g ? 'Gestor guardado' : 'Gestor dado de alta', error: mensajeGeneral },
  })

  async function cambiarAlta() {
    if (!g) return
    if (g.activo) {
      const si = await confirmar({
        titulo: `¿Dar de baja a ${g.nombre}?`,
        texto: 'No se le asignan trámites nuevos. Lo que ya tiene y su cuenta siguen a la vista.',
        confirmar: 'Dar de baja',
        peligro: true,
      })
      if (!si) return
    }
    guardar.mutate(!g.activo)
  }

  return (
    <section
      aria-label={g ? `Datos de ${g.nombre}` : 'Nuevo gestor'}
      className="grid gap-2 rounded-base border border-borde bg-superficie p-3"
    >
      <h2 className="font-display text-dato font-semibold">{g ? 'Sus datos' : 'Nuevo gestor'}</h2>
      <Campo
        etiqueta="Nombre"
        value={nombre}
        maxLength={120}
        onChange={(e) => setNombre(e.target.value)}
      />
      <div className="grid gap-2 md:grid-cols-3">
        <Campo
          etiqueta="CUIT"
          value={cuit}
          maxLength={13}
          onChange={(e) => setCuit(e.target.value)}
        />
        <Campo
          etiqueta="Teléfono"
          value={telefono}
          maxLength={40}
          onChange={(e) => setTelefono(e.target.value)}
        />
        <Campo etiqueta="Correo" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <label className="inline-flex items-center gap-2 text-dato">
        <input type="checkbox" checked={interno} onChange={(e) => setInterno(e.target.checked)} />
        Es de la casa (no lleva cuenta corriente)
      </label>
      <div className="flex gap-2">
        <Boton
          variante="principal"
          deshabilitado={nombre.trim().length < 2 || guardar.isPending}
          onClick={() => guardar.mutate(g?.activo ?? true)}
        >
          {g ? 'Guardar' : 'Dar de alta'}
        </Boton>
        {g && (
          <Boton variante={g.activo ? 'peligro' : 'normal'} onClick={() => void cambiarAlta()}>
            {g.activo ? 'Dar de baja' : 'Volver a dar de alta'}
          </Boton>
        )}
      </div>
    </section>
  )
}
