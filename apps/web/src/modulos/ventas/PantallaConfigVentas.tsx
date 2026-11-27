import { accesoDeRuta, contrato } from '@gpb/contracts'
import type { ConfigFinanciacion, ConfigVentas } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { useAtajo, useCambiosSinGuardar, useVolver } from '../../teclado/index.ts'
import { ALICUOTAS } from '../caja/comprobantes.ts'
import { DOCUMENTO_CREDITO, FRECUENCIA_CUOTAS, SISTEMA_CUOTAS } from './BloquePlan.tsx'
import { opcionesDe } from './ventas.ts'

/** Cada concesionaria trabaja distinto: lo que varía en las ventas se elige acá. */
export function PantallaConfigVentas() {
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  const consulta = useQuery({
    queryKey: ['ventas', tenantId, 'config'],
    queryFn: () => api.ventas.config(),
  })
  const financia = usePuedeUsar(contrato.ventas.guardarConfigFinanciacion)
  const fin = useQuery({
    queryKey: ['ventas', tenantId, 'config-financiacion'],
    queryFn: () => api.ventas.configFinanciacion(),
    enabled: financia,
  })
  const listo = consulta.data && (!financia || fin.data)

  return (
    <Shell titulo="Configuración de ventas" requiere={accesoDeRuta(contrato.ventas.guardarConfig)}>
      <Link to="/ventas" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todas las ventas
      </Link>
      {!listo && !consulta.isError && (
        <div className="h-32 animate-pulse rounded-base bg-superficie" />
      )}
      {consulta.isError && (
        <p role="alert" className="text-dato text-critico">
          {mensajeGeneral(consulta.error)}
        </p>
      )}
      {listo && consulta.data && (
        <Formulario inicial={consulta.data} financiacion={financia ? (fin.data ?? null) : null} />
      )}
    </Shell>
  )
}

/** Un porcentaje o una cantidad escrita: vacío es null; lo que no es número, NaN. */
const leer = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : null)
const fuera = (t: string, desde: number, hasta: number, entero = false) => {
  const n = leer(t)
  return (
    n !== null && (Number.isNaN(n) || n < desde || n > hasta || (entero && !Number.isInteger(n)))
  )
}
const texto = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

function Formulario({
  inicial,
  financiacion,
}: {
  inicial: ConfigVentas
  financiacion: ConfigFinanciacion | null
}) {
  const navegar = useNavigate()
  const cache = useQueryClient()
  const conGestoria = usePuedeUsar(contrato.gestoria.listar)
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  useVolver(() => void navegar({ to: '/ventas' }))
  const [descuento, setDescuento] = useState(inicial.descuentoMaximo?.toString() ?? '')
  const [exigeSaldoCero, setExige] = useState(inicial.exigeSaldoCero)
  const [o, setO] = useState({
    gastosEnFactura: inicial.gastosEnFactura,
    alicuota0km: inicial.alicuota0km,
    alicuotaUsado: inicial.alicuotaUsado,
    alicuotaGastos: inicial.alicuotaGastos,
    entregaExigeFactura: inicial.entregaExigeFactura,
    entregaExigeSaldo: inicial.entregaExigeSaldo,
    entregaExigePreparacion: inicial.entregaExigePreparacion,
    entregaExigePatente: inicial.entregaExigePatente,
    tareas: inicial.tareasPreparacion.join('\n'),
  })
  const opcion = (parcial: Partial<typeof o>) => {
    setCambios(true)
    setO((x) => ({ ...x, ...parcial }))
  }
  const tareas = o.tareas
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
  const tareasMal =
    tareas.length > 20
      ? 'Hasta 20 tareas.'
      : tareas.some((t) => t.length > 80)
        ? 'Cada tarea, hasta 80 letras.'
        : null
  const [cambios, setCambios] = useState(false)
  useCambiosSinGuardar(cambios)
  const [f, setF] = useState(() =>
    financiacion
      ? {
          sistema: financiacion.sistema,
          tasaAnual: texto(financiacion.tasaAnual),
          cuotasMaximas: String(financiacion.cuotasMaximas),
          frecuencia: financiacion.frecuencia,
          anticipoMinimo: texto(financiacion.anticipoMinimo),
          punitorioDiario: texto(financiacion.punitorioDiario),
          diasGracia: String(financiacion.diasGracia),
          documento: financiacion.documento,
        }
      : null,
  )
  const cambiar = (parcial: Partial<NonNullable<typeof f>>) => {
    setCambios(true)
    setF((x) => (x ? { ...x, ...parcial } : x))
  }

  const valor = Number(descuento.replace(',', '.'))
  const descuentoMalo = descuento.trim() !== '' && (Number.isNaN(valor) || valor < 0 || valor > 100)
  const errorFin = !f
    ? null
    : fuera(f.tasaAnual, 0, 999)
      ? 'La tasa es un porcentaje anual, de 0 a 999.'
      : !f.cuotasMaximas.trim() || fuera(f.cuotasMaximas, 1, 120, true)
        ? 'Las cuotas máximas van de 1 a 120.'
        : fuera(f.anticipoMinimo, 0, 100)
          ? 'El anticipo mínimo es un porcentaje, de 0 a 100.'
          : fuera(f.punitorioDiario, 0.0001, 99)
            ? 'El punitorio es un porcentaje diario mayor a cero.'
            : !f.diasGracia.trim() || fuera(f.diasGracia, 0, 365, true)
              ? 'Los días de gracia van de 0 a 365.'
              : null

  const guardar = useMutation({
    mutationFn: async () => {
      await api.ventas.guardarConfig({
        descuentoMaximo: descuento.trim() ? valor : null,
        exigeSaldoCero,
        gastosEnFactura: o.gastosEnFactura,
        alicuota0km: o.alicuota0km,
        alicuotaUsado: o.alicuotaUsado,
        alicuotaGastos: o.alicuotaGastos,
        entregaExigeFactura: o.entregaExigeFactura,
        entregaExigeSaldo: o.entregaExigeSaldo,
        entregaExigePreparacion: o.entregaExigePreparacion,
        entregaExigePatente: o.entregaExigePatente,
        tareasPreparacion: tareas,
      })
      if (f) {
        await api.ventas.guardarConfigFinanciacion({
          sistema: f.sistema,
          tasaAnual: leer(f.tasaAnual),
          cuotasMaximas: Number(f.cuotasMaximas),
          frecuencia: f.frecuencia,
          anticipoMinimo: leer(f.anticipoMinimo),
          punitorioDiario: leer(f.punitorioDiario),
          diasGracia: Number(f.diasGracia),
          documento: f.documento,
        })
      }
    },
    onSuccess: async () => {
      setCambios(false)
      await cache.invalidateQueries({ queryKey: ['ventas', tenantId] })
    },
    meta: { exito: 'Configuración guardada', error: mensajeGeneral },
  })
  const guardable = cambios && !descuentoMalo && !errorFin && !tareasMal && !guardar.isPending
  useAtajo('global.guardar', () => guardable && guardar.mutate(), cambios)

  return (
    <section
      aria-label="Opciones"
      className="grid max-w-2xl gap-4 rounded-base border border-borde bg-superficie p-3"
    >
      <Campo
        etiqueta="Descuento máximo sin autorización (%)"
        ayuda="Vacío: sin límite. Pasarlo pide a alguien con permiso de autorizar ventas"
        inputMode="decimal"
        value={descuento}
        onChange={(e) => {
          setCambios(true)
          setDescuento(e.target.value)
        }}
      />
      {descuentoMalo && <p className="text-etiqueta text-critico">Es un porcentaje, de 0 a 100.</p>}
      <label className="inline-flex items-center gap-2 text-dato">
        <input
          type="checkbox"
          checked={exigeSaldoCero}
          onChange={(e) => {
            setCambios(true)
            setExige(e.target.checked)
          }}
        />
        Confirmar una venta sólo con todo pagado
      </label>
      <fieldset className="grid gap-3 border-t border-borde pt-3 md:grid-cols-3">
        <legend className="font-display text-dato font-semibold">La factura</legend>
        <Selector
          etiqueta="IVA de un 0km"
          valor={o.alicuota0km}
          opciones={[...ALICUOTAS]}
          onChange={(v) => v && opcion({ alicuota0km: v })}
        />
        <Selector
          etiqueta="IVA de un usado"
          valor={o.alicuotaUsado}
          opciones={[...ALICUOTAS]}
          onChange={(v) => v && opcion({ alicuotaUsado: v })}
        />
        <Selector
          etiqueta="IVA de los gastos"
          valor={o.alicuotaGastos}
          opciones={[...ALICUOTAS]}
          onChange={(v) => v && opcion({ alicuotaGastos: v })}
        />
        <label className="inline-flex items-center gap-2 text-dato md:col-span-3">
          <input
            type="checkbox"
            checked={o.gastosEnFactura}
            onChange={(e) => opcion({ gastosEnFactura: e.target.checked })}
          />
          Los gastos que paga el cliente van en la factura (sin tildar: se cobran por cuenta y
          orden)
        </label>
      </fieldset>
      <fieldset className="grid gap-3 border-t border-borde pt-3">
        <legend className="font-display text-dato font-semibold">La entrega</legend>
        <p className="text-etiqueta text-texto-suave">
          Lo que falte de lo tildado pide autorización para entregar, con el motivo.
        </p>
        {(
          [
            ['entregaExigeFactura', 'Exigir la factura'],
            ['entregaExigeSaldo', 'Exigir todo cobrado (lo que va en cuotas propias no cuenta)'],
            ['entregaExigePreparacion', 'Exigir la preparación terminada'],
            ...(conGestoria
              ? ([
                  [
                    'entregaExigePatente',
                    'Exigir la patente inscripta (o la transferencia del usado)',
                  ],
                ] as const)
              : []),
          ] as const
        ).map(([clave, texto]) => (
          <label key={clave} className="inline-flex items-center gap-2 text-dato">
            <input
              type="checkbox"
              checked={o[clave]}
              onChange={(e) => opcion({ [clave]: e.target.checked })}
            />
            {texto}
          </label>
        ))}
        <AreaTexto
          etiqueta="Tareas de preparación"
          ayuda={tareasMal ?? 'Una por renglón, en el orden en que se hacen'}
          invalido={Boolean(tareasMal)}
          valor={o.tareas}
          onChange={(t) => opcion({ tareas: t })}
        />
      </fieldset>
      {f && (
        <fieldset className="grid gap-3 border-t border-borde pt-3 md:grid-cols-2">
          <legend className="font-display text-dato font-semibold">Financiación propia</legend>
          <p className="text-etiqueta text-texto-suave md:col-span-2">
            Con esto arranca cada plan de cuotas, y en cada venta se cambia, menos las cuotas
            máximas. Lo de la mora queda fijo en el crédito al confirmar la venta.
          </p>
          <Selector
            etiqueta="Sistema"
            valor={f.sistema}
            opciones={opcionesDe(SISTEMA_CUOTAS)}
            onChange={(v) => v && cambiar({ sistema: v })}
          />
          <Campo
            etiqueta="Tasa nominal anual (%)"
            ayuda="Vacía: se escribe en cada plan"
            inputMode="decimal"
            value={f.tasaAnual}
            onChange={(e) => cambiar({ tasaAnual: e.target.value })}
          />
          <Campo
            etiqueta="Cuotas máximas"
            inputMode="numeric"
            value={f.cuotasMaximas}
            onChange={(e) => cambiar({ cuotasMaximas: e.target.value })}
          />
          <Selector
            etiqueta="Frecuencia"
            valor={f.frecuencia}
            opciones={opcionesDe(FRECUENCIA_CUOTAS)}
            onChange={(v) => v && cambiar({ frecuencia: v })}
          />
          <Campo
            etiqueta="Anticipo mínimo (% del total)"
            ayuda="Vacío: sin mínimo. Por debajo, pide autorización"
            inputMode="decimal"
            value={f.anticipoMinimo}
            onChange={(e) => cambiar({ anticipoMinimo: e.target.value })}
          />
          <Selector
            etiqueta="Qué firma el cliente"
            valor={f.documento}
            opciones={opcionesDe(DOCUMENTO_CREDITO)}
            onChange={(v) => v && cambiar({ documento: v })}
          />
          <Campo
            etiqueta="Punitorio (% diario sobre lo vencido)"
            ayuda="Vacío: no cobra punitorios"
            inputMode="decimal"
            value={f.punitorioDiario}
            onChange={(e) => cambiar({ punitorioDiario: e.target.value })}
          />
          <Campo
            etiqueta="Días de gracia"
            ayuda="Pasados, el punitorio corre desde el vencimiento"
            inputMode="numeric"
            value={f.diasGracia}
            onChange={(e) => cambiar({ diasGracia: e.target.value })}
          />
          {errorFin && <p className="text-etiqueta text-critico md:col-span-2">{errorFin}</p>}
        </fieldset>
      )}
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

function AreaTexto({
  etiqueta,
  ayuda,
  invalido,
  valor,
  onChange,
}: {
  etiqueta: string
  ayuda: string
  invalido: boolean
  valor: string
  onChange: (t: string) => void
}) {
  const id = useId()
  return (
    <div className="grid content-start gap-1">
      <label htmlFor={id} className="text-etiqueta font-medium text-texto-suave">
        {etiqueta}
      </label>
      <textarea
        id={id}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        aria-invalid={invalido}
        aria-describedby={`${id}-ayuda`}
        className="rounded-base border border-borde bg-superficie-2 px-2.5 py-1.5 text-dato text-texto outline-none focus-visible:border-marca aria-invalid:border-critico"
      />
      <span
        id={`${id}-ayuda`}
        className={`text-etiqueta ${invalido ? 'text-critico' : 'text-texto-tenue'}`}
      >
        {ayuda}
      </span>
    </div>
  )
}
