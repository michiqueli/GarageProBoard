import { accesoDeRuta, contrato } from '@gpb/contracts'
import { type BaseComision, type DevengoComision, numeroDeHoja } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoAgregar, IconoBorrar, IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { useAtajo, useCambiosSinGuardar, useVolver } from '../../teclado/index.ts'

type Config = Awaited<ReturnType<typeof api.comisiones.config>>

const DEVENGOS: Array<{ valor: DevengoComision; texto: string }> = [
  { valor: 'entregada', texto: 'Al entregar la unidad' },
  { valor: 'facturada', texto: 'Al facturar la venta' },
  { valor: 'confirmada', texto: 'Al confirmar la venta' },
]
const BASES: Array<{ valor: BaseComision; texto: string }> = [
  { valor: 'precio', texto: '% del precio' },
  { valor: 'margen', texto: '% del margen' },
  { valor: 'fijo', texto: 'Fijo por unidad' },
]
const CONDICIONES = [
  { valor: '' as const, texto: '0km y usados' },
  { valor: '0km' as const, texto: 'Sólo 0km' },
  { valor: 'usado' as const, texto: 'Sólo usados' },
]
const MONEDAS = [
  { valor: 'ARS' as const, texto: 'Pesos' },
  { valor: 'USD' as const, texto: 'Dólares' },
]

interface Regla {
  clave: number
  vendedorId: string
  condicion: '' | '0km' | 'usado'
  base: BaseComision
  valor: string
  moneda: 'ARS' | 'USD'
}
let proxima = 1

/**
 * Las reglas de comisión y cuándo se gana. Gana la más específica: la del vendedor y la condición,
 * la del vendedor, la de la condición, la general.
 */
export function PantallaConfigComisiones() {
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const consulta = useQuery({
    queryKey: ['comisiones', tenantId, 'config'],
    queryFn: () => api.comisiones.config(),
  })
  const vendedores = useQuery({
    queryKey: ['comisiones', tenantId, 'vendedores', 'config'],
    queryFn: () => api.comisiones.vendedores({}),
  })
  return (
    <Shell titulo="Reglas de comisión" requiere={accesoDeRuta(contrato.comisiones.guardarConfig)}>
      <Link to="/comisiones" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todas las comisiones
      </Link>
      {(consulta.isPending || vendedores.isPending) && (
        <div className="h-32 animate-pulse rounded-base bg-superficie" />
      )}
      {consulta.isError && (
        <p role="alert" className="text-dato text-critico">
          {mensajeGeneral(consulta.error)}
        </p>
      )}
      {consulta.data && vendedores.data && (
        <Formulario
          inicial={consulta.data}
          vendedores={vendedores.data.map((v) => ({ valor: v.id, texto: v.nombre }))}
        />
      )}
    </Shell>
  )
}

function Formulario({
  inicial,
  vendedores,
}: {
  inicial: Config
  vendedores: Array<{ valor: string; texto: string }>
}) {
  const navegar = useNavigate()
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  useVolver(() => void navegar({ to: '/comisiones' }))
  const [devengaAl, setDevengo] = useState<DevengoComision>(inicial.devengaAl)
  const [reglas, setReglas] = useState<Regla[]>(() =>
    inicial.reglas.map((r) => ({
      clave: proxima++,
      vendedorId: r.vendedorId ?? '',
      condicion: r.condicion ?? '',
      base: r.base,
      valor: r.valor.replace('.', ','),
      moneda: r.moneda,
    })),
  )
  const [cambios, setCambios] = useState(false)
  useCambiosSinGuardar(cambios)
  const cambiar = (clave: number, parcial: Partial<Regla>) => {
    setCambios(true)
    setReglas((xs) => xs.map((x) => (x.clave === clave ? { ...x, ...parcial } : x)))
  }
  const problema = reglas.some((r) => {
    const n = Number(numeroDeHoja(r.valor))
    return !(n > 0) || (r.base !== 'fijo' && n > 100)
  })
    ? 'Revisá los valores: mayores a cero, y un porcentaje hasta 100'
    : null

  const guardar = useMutation({
    mutationFn: () =>
      api.comisiones.guardarConfig({
        devengaAl,
        reglas: reglas.map((r) => ({
          vendedorId: r.vendedorId || null,
          condicion: r.condicion || null,
          base: r.base,
          valor: numeroDeHoja(r.valor) as string,
          moneda: r.moneda,
        })),
      }),
    onSuccess: async () => {
      setCambios(false)
      await cache.invalidateQueries({ queryKey: ['comisiones', tenantId] })
    },
    meta: { exito: 'Reglas guardadas', error: mensajeGeneral },
  })
  const guardable = cambios && !problema && !guardar.isPending
  useAtajo('global.guardar', () => guardable && guardar.mutate(), cambios)
  const opcionesVendedor = [{ valor: '', texto: 'Todos los vendedores' }, ...vendedores]

  return (
    <section
      aria-label="Reglas"
      className="grid max-w-4xl gap-3 rounded-base border border-borde bg-superficie p-3"
    >
      <div className="w-64">
        <Selector
          etiqueta="La comisión se gana"
          valor={devengaAl}
          opciones={DEVENGOS}
          onChange={(d) => {
            if (!d) return
            setCambios(true)
            setDevengo(d)
          }}
        />
      </div>
      <p className="text-etiqueta text-texto-suave">
        Gana la regla más específica: la del vendedor y la condición, después la del vendedor,
        después la de la condición, después la general. Una venta sin regla queda en cero.
      </p>
      {reglas.length === 0 && (
        <p className="text-dato text-texto-suave">Sin reglas, nadie cobra comisión.</p>
      )}
      <ul className="grid gap-2">
        {reglas.map((r, n) => (
          <li
            key={r.clave}
            aria-label={`Regla ${n + 1}`}
            className="grid items-end gap-2 md:grid-cols-[1fr_9rem_9rem_7rem_7rem_auto]"
          >
            <Selector
              etiqueta="Para"
              valor={r.vendedorId}
              opciones={opcionesVendedor}
              onChange={(v) => cambiar(r.clave, { vendedorId: v ?? '' })}
            />
            <Selector
              etiqueta="Qué unidades"
              valor={r.condicion}
              opciones={CONDICIONES}
              onChange={(c) => cambiar(r.clave, { condicion: c ?? '' })}
            />
            <Selector
              etiqueta="Sobre"
              valor={r.base}
              opciones={BASES}
              onChange={(b) => b && cambiar(r.clave, { base: b })}
            />
            <Campo
              etiqueta={r.base === 'fijo' ? 'Importe' : 'Porcentaje'}
              inputMode="decimal"
              value={r.valor}
              onChange={(e) => cambiar(r.clave, { valor: e.target.value })}
            />
            {r.base === 'fijo' ? (
              <Selector
                etiqueta="Moneda"
                valor={r.moneda}
                opciones={MONEDAS}
                onChange={(m) => m && cambiar(r.clave, { moneda: m })}
              />
            ) : (
              <span />
            )}
            <Boton
              tamano="chico"
              variante="sutil"
              icono={<IconoBorrar />}
              onClick={() => {
                setCambios(true)
                setReglas((xs) => xs.filter((x) => x.clave !== r.clave))
              }}
            >
              Quitar
            </Boton>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Boton
          tamano="chico"
          icono={<IconoAgregar />}
          onClick={() => {
            setCambios(true)
            setReglas((xs) => [
              ...xs,
              {
                clave: proxima++,
                vendedorId: '',
                condicion: '',
                base: 'precio',
                valor: '',
                moneda: 'ARS',
              },
            ])
          }}
        >
          Agregar una regla
        </Boton>
      </div>
      {problema && <p className="text-etiqueta text-critico">{problema}</p>}
      <div>
        <Boton
          accion="global.guardar"
          variante="principal"
          deshabilitado={!guardable}
          onClick={() => guardar.mutate()}
        >
          Guardar
        </Boton>
      </div>
    </section>
  )
}
