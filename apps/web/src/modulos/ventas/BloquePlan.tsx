import {
  type CuotaCalculada,
  calcularCuotas,
  type DocumentoCredito,
  type FrecuenciaCuotas,
  numeroDeHoja,
  type PlanCuotas,
  problemaDelPlan,
  type SistemaCuotas,
  tasaEfectivaAnual,
  vencimientoDeCuota,
} from '@gpb/core'
import type { ReactNode } from 'react'
import { Boton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoBorrar } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { ES_ESCRITORIO, useMedia } from '../../ganchos/useMedia.ts'
import type { api } from '../../sesion/cliente.ts'
import { fechaCorta, importeUnidad } from '../stock/stock.tsx'
import { opcionesDe, type Venta } from './ventas.ts'

type ConfigFinanciacion = Awaited<ReturnType<typeof api.ventas.configFinanciacion>>
type Moneda = Venta['moneda']

export const SISTEMA_CUOTAS: Record<SistemaCuotas, string> = {
  frances: 'Francés',
  directo: 'Interés directo',
  cuota_fija: 'Cuota fija',
  sin_interes: 'Sin interés',
}

export const FRECUENCIA_CUOTAS: Record<FrecuenciaCuotas, string> = {
  mensual: 'Mensual',
  quincenal: 'Quincenal',
  semanal: 'Semanal',
}

export const DOCUMENTO_CREDITO: Record<DocumentoCredito, string> = {
  ninguno: 'Ninguno',
  pagare: 'Pagarés',
  prenda: 'Prenda',
}

/** El plan como se escribe: todo texto, como en el resto del formulario. */
export interface PlanForm {
  capital: string
  sistema: SistemaCuotas
  tasaAnual: string
  importeCuota: string
  cuotas: string
  frecuencia: FrecuenciaCuotas
  primerVencimiento: string
  documento: DocumentoCredito
}

const sinCeros = (t: string | null) => (t ? (t.includes('.') ? t.replace(/\.?0+$/, '') : t) : '')

/** El plan que arranca con lo que eligió la concesionaria: el resto, en un mes. */
export function planNuevo(config: ConfigFinanciacion, resto: string, hoy: string): PlanForm {
  return {
    capital: Number(resto) > 0 ? sinCeros(resto) : '',
    sistema: config.sistema,
    tasaAnual: config.tasaAnual === null ? '' : String(config.tasaAnual),
    importeCuota: '',
    cuotas: String(Math.min(12, config.cuotasMaximas)),
    frecuencia: config.frecuencia,
    primerVencimiento: vencimientoDeCuota(hoy, 'mensual', 2),
    documento: config.documento,
  }
}

export function planDeVenta(p: NonNullable<Venta['plan']>): PlanForm {
  return {
    capital: sinCeros(p.capital),
    sistema: p.sistema,
    tasaAnual: sinCeros(p.tasaAnual),
    importeCuota: sinCeros(p.importeCuota),
    cuotas: String(p.cuotas),
    frecuencia: p.frecuencia,
    primerVencimiento: p.primerVencimiento,
    documento: p.documento,
  }
}

const usaTasa = (s: SistemaCuotas) => s === 'frances' || s === 'directo'

/** El plan para calcular y para mandar, o el motivo por el que todavía no se puede. */
export function leerPlan(
  f: PlanForm,
  cuotasMaximas: number | null,
): { plan: PlanCuotas } | { problema: string } {
  const capital = numeroDeHoja(f.capital)
  if (capital === null) return { problema: 'Escribí cuánto se financia' }
  const cuotas = Number(f.cuotas)
  if (!/^\d+$/.test(f.cuotas.trim())) return { problema: 'Las cuotas son un número entero' }
  if (cuotasMaximas !== null && cuotas > cuotasMaximas) {
    return { problema: `Esta concesionaria financia hasta ${cuotasMaximas} cuotas` }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.primerVencimiento)) {
    return { problema: 'Falta el primer vencimiento' }
  }
  const tasa = usaTasa(f.sistema) ? numeroDeHoja(f.tasaAnual) : null
  if (usaTasa(f.sistema) && f.tasaAnual.trim() && tasa === null) {
    return { problema: 'La tasa tiene que ser un número' }
  }
  const plan: PlanCuotas = {
    capital,
    sistema: f.sistema,
    tasaAnual: tasa,
    importeCuota: f.sistema === 'cuota_fija' ? numeroDeHoja(f.importeCuota) : null,
    cuotas,
    frecuencia: f.frecuencia,
    primerVencimiento: f.primerVencimiento,
  }
  const problema = problemaDelPlan(plan)
  return problema ? { problema } : { plan }
}

/**
 * El resto en cuotas con la concesionaria. Editable en el borrador, con las cuotas a la vista
 * mientras se escribe; confirmada, lo que se pactó.
 */
export function BloquePlan({
  venta,
  plan,
  editable,
  moneda,
  resto,
  cuotasMaximas,
  onCambiar,
  onQuitar,
}: {
  venta: Venta
  plan: PlanForm
  editable: boolean
  moneda: Moneda
  /** Lo que falta pagar sin contar el plan: el botón «El resto» lo usa. */
  resto: string
  cuotasMaximas: number | null
  onCambiar: (parcial: Partial<PlanForm>) => void
  onQuitar: () => void
}) {
  const leido = leerPlan(plan, editable ? cuotasMaximas : null)
  const detalle: readonly CuotaCalculada[] = editable
    ? 'plan' in leido
      ? calcularCuotas(leido.plan)
      : []
    : (venta.plan?.detalle ?? [])
  const total = detalle.reduce((s, q) => s + Math.round(Number(q.importe) * 100), 0) / 100
  const interes = detalle.reduce((s, q) => s + Math.round(Number(q.interes) * 100), 0) / 100
  const tea =
    'plan' in leido && detalle.length
      ? tasaEfectivaAnual(leido.plan.capital, detalle, plan.frecuencia)
      : null
  const mora = venta.plan

  return (
    <section
      aria-label="Plan de cuotas"
      className="overflow-hidden rounded-base border border-borde bg-superficie"
    >
      <header className="flex items-center justify-between gap-2 border-b border-borde px-3 py-2">
        <h2 className="font-display text-dato font-semibold">Plan de cuotas</h2>
        {editable && (
          <Boton tamano="chico" variante="sutil" icono={<IconoBorrar />} onClick={onQuitar}>
            Quitar el plan
          </Boton>
        )}
      </header>

      {editable ? (
        <div className="grid items-end gap-2 p-3 md:grid-cols-4">
          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <Campo
              etiqueta="Se financia"
              inputMode="decimal"
              value={plan.capital}
              onChange={(e) => onCambiar({ capital: e.target.value })}
            />
            <Boton
              tamano="chico"
              deshabilitado={!(Number(resto) > 0)}
              onClick={() => onCambiar({ capital: Number(resto) > 0 ? sinCeros(resto) : '' })}
            >
              El resto
            </Boton>
          </div>
          <Selector
            etiqueta="Sistema"
            valor={plan.sistema}
            opciones={opcionesDe(SISTEMA_CUOTAS)}
            onChange={(s) => s && onCambiar({ sistema: s })}
          />
          {usaTasa(plan.sistema) ? (
            <Campo
              etiqueta="Tasa nominal anual (%)"
              inputMode="decimal"
              value={plan.tasaAnual}
              onChange={(e) => onCambiar({ tasaAnual: e.target.value })}
            />
          ) : plan.sistema === 'cuota_fija' ? (
            <Campo
              etiqueta="Importe de cada cuota"
              inputMode="decimal"
              value={plan.importeCuota}
              onChange={(e) => onCambiar({ importeCuota: e.target.value })}
            />
          ) : (
            <span />
          )}
          <Campo
            etiqueta={cuotasMaximas ? `Cuotas (hasta ${cuotasMaximas})` : 'Cuotas'}
            inputMode="numeric"
            value={plan.cuotas}
            onChange={(e) => onCambiar({ cuotas: e.target.value })}
          />
          <Selector
            etiqueta="Frecuencia"
            valor={plan.frecuencia}
            opciones={opcionesDe(FRECUENCIA_CUOTAS)}
            onChange={(f) => f && onCambiar({ frecuencia: f })}
          />
          <Campo
            etiqueta="Primer vencimiento"
            type="date"
            value={plan.primerVencimiento}
            onChange={(e) => onCambiar({ primerVencimiento: e.target.value })}
          />
          <Selector
            etiqueta="Firma"
            valor={plan.documento}
            opciones={opcionesDe(DOCUMENTO_CREDITO)}
            onChange={(d) => d && onCambiar({ documento: d })}
          />
        </div>
      ) : (
        <p className="px-3 py-2.5 text-dato">
          {importeUnidad(venta.plan?.capital ?? '0', moneda)} en <b>{plan.cuotas}</b> cuotas{' '}
          {FRECUENCIA_CUOTAS[plan.frecuencia].toLowerCase()}es · {SISTEMA_CUOTAS[plan.sistema]}
          {usaTasa(plan.sistema) && plan.tasaAnual ? ` al ${plan.tasaAnual} % nominal anual` : ''}
          {plan.documento !== 'ninguno' ? ` · Firma ${DOCUMENTO_CREDITO[plan.documento]}` : ''}
        </p>
      )}

      {'problema' in leido && editable && (
        <p className="border-t border-borde-suave px-3 py-2 text-etiqueta text-atencion">
          {leido.problema}.
        </p>
      )}

      {detalle.length > 0 && (
        <>
          <dl className="flex flex-wrap gap-x-6 gap-y-1 border-t border-borde-suave px-3 py-2 text-etiqueta">
            <Dato nombre="Total en cuotas">{importeUnidad(total.toFixed(2), moneda)}</Dato>
            <Dato nombre="Interés">{importeUnidad(interes.toFixed(2), moneda)}</Dato>
            {tea && <Dato nombre="Tasa efectiva anual">{tea.replace('.', ',')} %</Dato>}
            <Dato nombre="Punitorio">
              {mora?.punitorioDiario
                ? `${sinCeros(mora.punitorioDiario).replace('.', ',')} % diario${mora.diasGracia ? `, ${mora.diasGracia} días de gracia` : ''}`
                : 'No cobra'}
            </Dato>
          </dl>
          <Cuotas detalle={detalle} moneda={moneda} />
        </>
      )}
    </section>
  )
}

function Dato({ nombre, children }: { nombre: string; children: ReactNode }) {
  return (
    <div className="flex gap-1.5">
      <dt className="text-texto-suave">{nombre}</dt>
      <dd className="tabular font-mono">{children}</dd>
    </div>
  )
}

function Cuotas({ detalle, moneda }: { detalle: readonly CuotaCalculada[]; moneda: Moneda }) {
  const esEscritorio = useMedia(ES_ESCRITORIO)
  if (!esEscritorio) {
    return (
      <ul aria-label="Cuotas" className="divide-y divide-borde-suave border-t border-borde-suave">
        {detalle.map((q) => (
          <li key={q.numero} className="flex items-baseline gap-2 px-3 py-1.5 text-dato">
            <span className="font-mono text-etiqueta text-texto-suave">{q.numero}</span>
            <span className="font-mono text-etiqueta">{fechaCorta(q.vencimiento)}</span>
            <span className="tabular ml-auto font-mono">{importeUnidad(q.importe, moneda)}</span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <table aria-label="Cuotas" className="w-full border-t border-borde-suave text-dato">
      <thead>
        <tr className="text-left text-etiqueta text-texto-tenue">
          {['Cuota', 'Vence', 'Capital', 'Interés', 'Importe'].map((c, i) => (
            <th
              key={c}
              className={`border-b border-borde px-3 py-1.5 font-medium ${i >= 2 ? 'text-right' : ''}`}
            >
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {detalle.map((q) => (
          <tr key={q.numero}>
            <td className="h-fila border-b border-borde-suave px-3 font-mono">{q.numero}</td>
            <td className="h-fila border-b border-borde-suave px-3 font-mono text-etiqueta">
              {fechaCorta(q.vencimiento)}
            </td>
            <td className="tabular h-fila border-b border-borde-suave px-3 text-right font-mono">
              {importeUnidad(q.capital, moneda)}
            </td>
            <td className="tabular h-fila border-b border-borde-suave px-3 text-right font-mono">
              {importeUnidad(q.interes, moneda)}
            </td>
            <td className="tabular h-fila border-b border-borde-suave px-3 text-right font-mono font-semibold">
              {importeUnidad(q.importe, moneda)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Para el plan nuevo: hoy en Argentina, en `AAAA-MM-DD`. */
export function hoyAca(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
    new Date(),
  )
}
