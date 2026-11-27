import { accesoDeRuta, contrato } from '@gpb/contracts'
import { MINIMO_MOTIVO_CARTERA } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { preguntar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoAnular, IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useAtajo, useVolver } from '../../teclado/index.ts'
import { nombreTramite } from './gestoria.tsx'

const ESTADOS = [
  { valor: 'disponible' as const, texto: 'Disponibles' },
  { valor: 'usado' as const, texto: 'Usados' },
  { valor: 'anulado' as const, texto: 'Anulados' },
  { valor: 'todos' as const, texto: 'Todos' },
]
type Estado = (typeof ESTADOS)[number]['valor']
const validarMotivo = (v: string) =>
  v.trim().length < MINIMO_MOTIVO_CARTERA ? 'Decí por qué: queda escrito' : null

/** Los formularios numerados del Registro: cuántos quedan, cargar un rango, anular uno. */
export function PantallaFormularios() {
  const navegar = useNavigate()
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  useVolver(() => void navegar({ to: '/gestoria' }))
  const puedeCargar = usePuedeUsar(contrato.gestoria.cargarFormularios)
  const puedeAnular = usePuedeUsar(contrato.gestoria.anularFormulario)
  const [estado, setEstado] = useState<Estado>('disponible')
  const [tipoFiltro, setTipoFiltro] = useState('')

  const consulta = useQuery({
    queryKey: ['gestoria', tenantId, 'formularios', estado, tipoFiltro.trim()],
    queryFn: () =>
      api.gestoria.formularios({
        pagina: 1,
        porPagina: 200,
        estado,
        ...(tipoFiltro.trim() ? { tipo: tipoFiltro.trim() } : {}),
      }),
  })
  const anular = useMutation({
    mutationFn: (d: { id: string; motivo: string }) => api.gestoria.anularFormulario(d),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['gestoria', tenantId, 'formularios'] }),
    meta: { exito: 'Formulario anulado', error: mensajeGeneral },
  })

  async function pedirAnular(f: { id: string; tipo: string; numero: string }) {
    const motivo = await preguntar({
      titulo: `¿Anular el formulario ${f.tipo} ${f.numero}?`,
      texto: 'Un formulario anulado no se usa más.',
      confirmar: 'Anular',
      peligro: true,
      campo: { etiqueta: 'Por qué', valor: '', validar: validarMotivo },
    })
    if (motivo) anular.mutate({ id: f.id, motivo: motivo.trim() })
  }

  const datos = consulta.data?.datos ?? []
  return (
    <Shell titulo="Formularios del Registro" requiere={accesoDeRuta(contrato.gestoria.formularios)}>
      <Link to="/gestoria" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todos los trámites
      </Link>

      {consulta.data && (
        <section aria-label="Quedan" className="flex flex-wrap gap-2">
          {consulta.data.disponibles.length === 0 ? (
            <p className="text-dato text-texto-suave">No queda ningún formulario disponible.</p>
          ) : (
            consulta.data.disponibles.map((d) => (
              <span
                key={d.tipo}
                className="rounded-base border border-borde bg-superficie px-3 py-1.5 text-dato"
              >
                Formulario <b className="font-mono">{d.tipo}</b>: {d.cantidad}{' '}
                {d.cantidad === 1 ? 'disponible' : 'disponibles'}
              </span>
            ))
          )}
        </section>
      )}

      {puedeCargar && <Cargar />}

      <section className="overflow-hidden rounded-base border border-borde bg-superficie">
        <header className="flex flex-wrap items-end gap-3 border-b border-borde px-3 py-2">
          <div className="w-44">
            <Selector
              etiqueta="Cuáles"
              valor={estado}
              opciones={ESTADOS}
              onChange={(e) => e && setEstado(e)}
            />
          </div>
          <div className="w-32">
            <Campo
              etiqueta="Formulario"
              value={tipoFiltro}
              placeholder="01, 08…"
              onChange={(e) => setTipoFiltro(e.target.value)}
            />
          </div>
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
          <p className="px-3 py-4 text-dato text-texto-suave">No hay formularios acá.</p>
        )}
        <ul className="divide-y divide-borde-suave">
          {datos.map((f) => (
            <li
              key={f.id}
              aria-label={`Formulario ${f.tipo} ${f.numero}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-dato"
            >
              <span className="font-mono">
                {f.tipo} · {f.numero}
              </span>
              <span className="text-etiqueta text-texto-suave">
                {[
                  f.gestor ? `Lo tiene ${f.gestor.nombre}` : null,
                  f.tramite ? `Usado en el ${nombreTramite(f.tramite.numero).toLowerCase()}` : null,
                  f.anulacionMotivo ? `Anulado: ${f.anulacionMotivo}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {puedeAnular && f.estado !== 'anulado' && (
                <span className="ml-auto">
                  <Boton
                    tamano="chico"
                    variante="sutil"
                    icono={<IconoAnular />}
                    onClick={() => void pedirAnular(f)}
                  >
                    Anular
                  </Boton>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  )
}

/** Cargar un rango de formularios, como vienen en el talonario. */
function Cargar() {
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const [tipo, setTipo] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [gestorId, setGestorId] = useState<string | null>(null)
  const gestores = useQuery({
    queryKey: ['gestoria', tenantId, 'gestores'],
    queryFn: () => api.gestoria.gestores({ todos: false }),
  })
  const d = Number(desde)
  const h = Number(hasta || desde)
  const digitos = Math.max(desde.trim().length, 1)
  const problema = !/^[0-9A-Za-z]{1,6}$/.test(tipo.trim())
    ? 'Escribí qué formulario es: 01, 08, 12'
    : !/^\d+$/.test(desde.trim()) || (hasta.trim() && !/^\d+$/.test(hasta.trim()))
      ? 'Los números de control son números'
      : h < d
        ? 'El último no puede ser menor que el primero'
        : h - d >= 500
          ? 'Hasta 500 por vez'
          : null
  const cargar = useMutation({
    mutationFn: () =>
      api.gestoria.cargarFormularios({
        tipo: tipo.trim().toUpperCase(),
        desde: d,
        hasta: h,
        digitos: Math.min(digitos, 12),
        gestorId,
      }),
    onSuccess: async () => {
      setDesde('')
      setHasta('')
      await cache.invalidateQueries({ queryKey: ['gestoria', tenantId, 'formularios'] })
    },
    meta: {
      exito: (r) => `Se cargaron ${(r as { cargados: number }).cargados} formularios`,
      error: mensajeGeneral,
    },
  })
  const listo = !problema && !cargar.isPending
  useAtajo('global.guardar', () => listo && cargar.mutate(), Boolean(desde))

  return (
    <section
      aria-label="Cargar formularios"
      className="grid gap-3 rounded-base border border-borde bg-superficie p-3 md:grid-cols-[7rem_10rem_10rem_1fr_auto] md:items-end"
    >
      <Campo
        etiqueta="Formulario"
        value={tipo}
        placeholder="01"
        onChange={(e) => setTipo(e.target.value)}
      />
      <Campo
        etiqueta="Desde el número"
        inputMode="numeric"
        value={desde}
        onChange={(e) => setDesde(e.target.value)}
      />
      <Campo
        etiqueta="Hasta el número"
        inputMode="numeric"
        value={hasta}
        placeholder="Uno solo: vacío"
        onChange={(e) => setHasta(e.target.value)}
      />
      <Selector
        etiqueta="Se los damos a"
        valor={gestorId ?? ''}
        opciones={[
          { valor: '', texto: 'Quedan en la casa' },
          ...(gestores.data ?? []).map((g) => ({ valor: g.id, texto: g.nombre })),
        ]}
        onChange={(v) => setGestorId(v || null)}
      />
      <Boton
        accion="global.guardar"
        variante="principal"
        deshabilitado={!listo}
        onClick={() => cargar.mutate()}
      >
        Cargar
      </Boton>
      {desde && problema && <p className="text-etiqueta text-critico md:col-span-5">{problema}</p>}
      {desde && !problema && (
        <p className="text-etiqueta text-texto-suave md:col-span-5">
          {h - d + 1} {h === d ? 'formulario' : 'formularios'}, del{' '}
          {String(d).padStart(digitos, '0')} al {String(h).padStart(digitos, '0')}.
        </p>
      )}
    </section>
  )
}
