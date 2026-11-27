import { Decimal } from 'decimal.js'

/**
 * La financiación propia: el cliente entrega un anticipo y el resto se lo financia la
 * concesionaria en cuotas. Ver `docs/tecnicos/ventas-de-unidades.md`, paso 3 b.
 *
 * Todo es puro: el plan da las cuotas, y el estado del crédito sale de repasar los cobros en
 * orden. La base guarda lo que se pactó y lo que se cobró; lo demás se calcula.
 */

/**
 * - `frances`: cuota fija con interés sobre el saldo; al principio se paga más interés.
 * - `directo`: el interés se calcula una vez sobre todo el capital y se reparte en partes
 *   iguales. Es como lo cuentan muchas concesionarias: «el 3 % mensual directo».
 * - `cuota_fija`: se pacta el importe de la cuota; el interés es lo que pasa del capital.
 * - `sin_interes`: el capital en partes iguales.
 */
export const SISTEMAS_CUOTAS = ['frances', 'directo', 'cuota_fija', 'sin_interes'] as const
export type SistemaCuotas = (typeof SISTEMAS_CUOTAS)[number]

export const FRECUENCIAS_CUOTAS = ['mensual', 'quincenal', 'semanal'] as const
export type FrecuenciaCuotas = (typeof FRECUENCIAS_CUOTAS)[number]

/** Lo que firma el cliente a favor de la concesionaria. */
export const DOCUMENTOS_CREDITO = ['ninguno', 'pagare', 'prenda'] as const
export type DocumentoCredito = (typeof DOCUMENTOS_CREDITO)[number]

export const MAXIMO_CUOTAS = 120

const PERIODOS_POR_ANIO: Record<FrecuenciaCuotas, number> = {
  mensual: 12,
  quincenal: 24,
  semanal: 52,
}

/**
 * Cómo financia cada concesionaria. Que financie o no lo dice el módulo `financiacion`, que se
 * prende desde el back-office: la que no financia no ve nada de esto.
 */
export interface ConfigFinanciacion {
  sistema: SistemaCuotas
  /** Tasa nominal anual, en porcentaje, con la que arranca el plan. Null: se escribe cada vez. */
  tasaAnual: number | null
  cuotasMaximas: number
  frecuencia: FrecuenciaCuotas
  /** Porcentaje del total que tiene que entrar como anticipo. Null: sin mínimo. */
  anticipoMinimo: number | null
  /** Porcentaje diario sobre lo vencido. Null: no cobra punitorios. */
  punitorioDiario: number | null
  /** Días después del vencimiento en que todavía no corre el punitorio. */
  diasGracia: number
  documento: DocumentoCredito
}

export const CONFIG_FINANCIACION_POR_OMISION: Readonly<ConfigFinanciacion> = {
  sistema: 'frances',
  tasaAnual: null,
  cuotasMaximas: 36,
  frecuencia: 'mensual',
  anticipoMinimo: null,
  punitorioDiario: null,
  diasGracia: 0,
  documento: 'ninguno',
}

export interface PlanCuotas {
  capital: string
  sistema: SistemaCuotas
  /** Tasa nominal anual en porcentaje. No se usa en `cuota_fija` ni en `sin_interes`. */
  tasaAnual: string | null
  /** En `cuota_fija`, el importe pactado de cada cuota. */
  importeCuota: string | null
  cuotas: number
  frecuencia: FrecuenciaCuotas
  /** `AAAA-MM-DD`. */
  primerVencimiento: string
}

export interface CuotaCalculada {
  numero: number
  vencimiento: string
  capital: string
  interes: string
  importe: string
}

const centavos = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

/** Una fecha `AAAA-MM-DD` corrida, sin pasar por la zona horaria de nadie. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Días de `desde` a `hasta`; negativo si `hasta` es antes. */
export function diasEntre(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T00:00:00Z`)
  const b = Date.parse(`${hasta}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

/**
 * El vencimiento de la cuota `n` (desde 1). Las mensuales conservan el día del primero, y en
 * un mes más corto caen el último día: el 31 de enero sigue el 28 de febrero y el 31 de marzo.
 */
export function vencimientoDeCuota(
  primero: string,
  frecuencia: FrecuenciaCuotas,
  n: number,
): string {
  if (frecuencia === 'quincenal') return sumarDias(primero, 15 * (n - 1))
  if (frecuencia === 'semanal') return sumarDias(primero, 7 * (n - 1))
  const [anio, mes, dia] = primero.split('-').map(Number) as [number, number, number]
  const total = mes - 1 + (n - 1)
  const a = anio + Math.floor(total / 12)
  const m = total % 12
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate()
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`
}

/** Por qué un plan no se puede calcular, dicho para quien lo arma; o null si está bien. */
export function problemaDelPlan(plan: PlanCuotas): string | null {
  const capital = new Decimal(plan.capital)
  if (!capital.greaterThan(0)) return 'No queda nada para financiar'
  if (!Number.isInteger(plan.cuotas) || plan.cuotas < 1 || plan.cuotas > MAXIMO_CUOTAS) {
    return `Las cuotas van de 1 a ${MAXIMO_CUOTAS}`
  }
  if (plan.sistema === 'frances' || plan.sistema === 'directo') {
    if (plan.tasaAnual === null || new Decimal(plan.tasaAnual).isNegative()) {
      return 'Falta la tasa'
    }
  }
  if (plan.sistema === 'cuota_fija') {
    if (!plan.importeCuota || !new Decimal(plan.importeCuota).greaterThan(0)) {
      return 'Falta el importe de la cuota'
    }
    if (new Decimal(plan.importeCuota).times(plan.cuotas).lessThan(capital)) {
      return 'Las cuotas no llegan a cubrir lo que se financia'
    }
  }
  return null
}

/** Reparte un total en `n` partes de centavos iguales; lo que sobra va a la última. */
function enPartesIguales(total: Decimal, n: number): Decimal[] {
  const parte = total.div(n).toDecimalPlaces(2, Decimal.ROUND_DOWN)
  return Array.from({ length: n }, (_, i) =>
    i === n - 1 ? total.minus(parte.times(n - 1)) : parte,
  )
}

/** Las cuotas de un plan. La suma de los capitales es exactamente el capital financiado. */
export function calcularCuotas(plan: PlanCuotas): CuotaCalculada[] {
  const problema = problemaDelPlan(plan)
  if (problema) throw new Error(problema)
  const capital = new Decimal(plan.capital)
  const n = plan.cuotas
  const vence = (k: number) => vencimientoDeCuota(plan.primerVencimiento, plan.frecuencia, k)
  const tasa = new Decimal(plan.tasaAnual ?? 0).div(100).div(PERIODOS_POR_ANIO[plan.frecuencia])

  const armar = (capitales: Decimal[], intereses: Decimal[]) =>
    capitales.map((c, i) => ({
      numero: i + 1,
      vencimiento: vence(i + 1),
      capital: c.toFixed(2),
      interes: (intereses[i] as Decimal).toFixed(2),
      importe: c.plus(intereses[i] as Decimal).toFixed(2),
    }))

  if (plan.sistema === 'frances' && tasa.greaterThan(0)) {
    const cuota = centavos(capital.times(tasa).div(new Decimal(1).minus(tasa.plus(1).pow(-n))))
    let saldo = capital
    const capitales: Decimal[] = []
    const intereses: Decimal[] = []
    for (let k = 1; k <= n; k++) {
      const interes = centavos(saldo.times(tasa))
      // La última cancela lo que quede: el redondeo de las anteriores no se pierde.
      const amortiza = k === n ? saldo : Decimal.min(cuota.minus(interes), saldo)
      capitales.push(amortiza)
      intereses.push(interes)
      saldo = saldo.minus(amortiza)
    }
    return armar(capitales, intereses)
  }

  const capitales = enPartesIguales(capital, n)
  // La cuota pactada es la que se cobra, igual las n veces: el interés es lo que pasa del capital.
  if (plan.sistema === 'cuota_fija') {
    const cuota = new Decimal(plan.importeCuota as string)
    return armar(
      capitales,
      capitales.map((c) => cuota.minus(c)),
    )
  }
  const interesTotal =
    plan.sistema === 'directo' ? centavos(capital.times(tasa).times(n)) : new Decimal(0)
  return armar(capitales, enPartesIguales(interesTotal, n))
}

/**
 * La tasa efectiva anual de un plan, en porcentaje: la que hace que las cuotas valgan hoy lo
 * que se financió. Sirve para comparar sistemas, que con la misma tasa nominal no cuestan lo
 * mismo. Null si no hay interés.
 */
export function tasaEfectivaAnual(
  capital: string,
  cuotas: readonly CuotaCalculada[],
  frecuencia: FrecuenciaCuotas,
): string | null {
  const c = new Decimal(capital)
  const total = cuotas.reduce((s, q) => s.plus(q.importe), new Decimal(0))
  if (!total.greaterThan(c)) return null
  const valorHoy = (i: Decimal) =>
    cuotas.reduce(
      (s, q, k) => s.plus(new Decimal(q.importe).div(i.plus(1).pow(k + 1))),
      new Decimal(0),
    )
  let bajo = new Decimal(0)
  let alto = new Decimal(1)
  for (let vuelta = 0; vuelta < 200; vuelta++) {
    const medio = bajo.plus(alto).div(2)
    if (valorHoy(medio).greaterThan(c)) bajo = medio
    else alto = medio
  }
  return bajo.plus(1).pow(PERIODOS_POR_ANIO[frecuencia]).minus(1).times(100).toFixed(2)
}

/** Lo que se pactó para la mora, guardado en el crédito: cambiar la configuración no lo toca. */
export interface CondicionesMora {
  punitorioDiario: string | null
  diasGracia: number
}

export interface CuotaDelCredito {
  id: string
  numero: number
  vencimiento: string
  importe: string
}

export interface CobroDelCredito {
  id: string
  /** `AAAA-MM-DD`. */
  fecha: string
  importe: string
}

export interface Imputacion {
  cobroId: string
  cuotaId: string
  punitorio: string
  cuota: string
}

export type EstadoCuota = 'pagada' | 'vencida' | 'a_vencer'

export interface EstadoDeCuota {
  id: string
  numero: number
  vencimiento: string
  importe: string
  pagado: string
  pendiente: string
  punitorioCobrado: string
  /** El que corre hasta la fecha de la consulta y todavía no se cobró. */
  punitorioPendiente: string
  diasAtraso: number
  estado: EstadoCuota
}

export interface EstadoDelCredito {
  cuotas: EstadoDeCuota[]
  imputaciones: Imputacion[]
  /** Lo que falta de las cuotas, sin punitorios. */
  saldo: string
  /** Lo vencido y sin pagar, con sus punitorios: lo que hay que cobrar hoy para estar al día. */
  vencido: string
  /** Todo lo que se debe hoy: saldo más punitorios. Lo máximo que se puede cobrar. */
  deudaTotal: string
  cuotasVencidas: number
  diasAtraso: number
}

interface Corriente {
  c: CuotaDelCredito
  pagado: Decimal
  punitorioCobrado: Decimal
  punitorioDevengado: Decimal
  /** Hasta cuándo ya se calculó el punitorio. */
  devengadoHasta: string
}

/**
 * Corre el punitorio de una cuota hasta `fecha`. Se calcula sobre lo que falta de la cuota, día
 * por día desde el vencimiento; los días de gracia no lo perdonan, sólo lo postergan: pasados,
 * corre desde el vencimiento.
 */
function devengar(q: Corriente, fecha: string, mora: CondicionesMora) {
  if (!mora.punitorioDiario) return
  const pendiente = new Decimal(q.c.importe).minus(q.pagado)
  if (!pendiente.greaterThan(0)) return
  if (diasEntre(q.c.vencimiento, fecha) <= mora.diasGracia) return
  const dias = diasEntre(q.devengadoHasta, fecha)
  if (dias <= 0) return
  q.punitorioDevengado = q.punitorioDevengado.plus(
    centavos(pendiente.times(mora.punitorioDiario).div(100).times(dias)),
  )
  q.devengadoHasta = fecha
}

/**
 * El estado de un crédito a una fecha: repasa los cobros en el orden en que se hicieron y le
 * imputa cada uno a la cuota más vieja, primero su punitorio y después la cuota. Lo que se
 * paga por adelantado va a las cuotas que siguen.
 *
 * Un cobro de más no se imputa: lo que sobra queda sin imputar y lo dice la API antes, porque
 * no se cobra más de lo que se debe.
 */
export function estadoDelCredito(
  cuotas: readonly CuotaDelCredito[],
  cobros: readonly CobroDelCredito[],
  mora: CondicionesMora,
  hoy: string,
): EstadoDelCredito {
  const corrientes: Corriente[] = [...cuotas]
    .sort((a, b) => a.numero - b.numero)
    .map((c) => ({
      c,
      pagado: new Decimal(0),
      punitorioCobrado: new Decimal(0),
      punitorioDevengado: new Decimal(0),
      devengadoHasta: c.vencimiento,
    }))
  const imputaciones: Imputacion[] = []

  for (const cobro of cobros) {
    let resta = new Decimal(cobro.importe)
    for (const q of corrientes) {
      if (!resta.greaterThan(0)) break
      devengar(q, cobro.fecha, mora)
      const aPunitorio = Decimal.min(resta, q.punitorioDevengado)
      q.punitorioDevengado = q.punitorioDevengado.minus(aPunitorio)
      q.punitorioCobrado = q.punitorioCobrado.plus(aPunitorio)
      resta = resta.minus(aPunitorio)
      const aCuota = Decimal.min(resta, new Decimal(q.c.importe).minus(q.pagado))
      q.pagado = q.pagado.plus(aCuota)
      resta = resta.minus(aCuota)
      if (aPunitorio.greaterThan(0) || aCuota.greaterThan(0)) {
        imputaciones.push({
          cobroId: cobro.id,
          cuotaId: q.c.id,
          punitorio: aPunitorio.toFixed(2),
          cuota: aCuota.toFixed(2),
        })
      }
    }
  }

  let saldo = new Decimal(0)
  let vencido = new Decimal(0)
  let punitorios = new Decimal(0)
  let cuotasVencidas = 0
  let diasAtraso = 0
  const estados = corrientes.map((q): EstadoDeCuota => {
    devengar(q, hoy, mora)
    const pendiente = new Decimal(q.c.importe).minus(q.pagado)
    const atraso = pendiente.greaterThan(0) ? Math.max(0, diasEntre(q.c.vencimiento, hoy)) : 0
    const estado: EstadoCuota = !pendiente.greaterThan(0)
      ? 'pagada'
      : atraso > 0
        ? 'vencida'
        : 'a_vencer'
    saldo = saldo.plus(pendiente)
    punitorios = punitorios.plus(q.punitorioDevengado)
    if (estado === 'vencida') {
      cuotasVencidas++
      vencido = vencido.plus(pendiente)
      diasAtraso = Math.max(diasAtraso, atraso)
    }
    vencido = vencido.plus(q.punitorioDevengado)
    return {
      id: q.c.id,
      numero: q.c.numero,
      vencimiento: q.c.vencimiento,
      importe: new Decimal(q.c.importe).toFixed(2),
      pagado: q.pagado.toFixed(2),
      pendiente: pendiente.toFixed(2),
      punitorioCobrado: q.punitorioCobrado.toFixed(2),
      punitorioPendiente: q.punitorioDevengado.toFixed(2),
      diasAtraso: atraso,
      estado,
    }
  })

  return {
    cuotas: estados,
    imputaciones,
    saldo: saldo.toFixed(2),
    vencido: vencido.toFixed(2),
    deudaTotal: saldo.plus(punitorios).toFixed(2),
    cuotasVencidas,
    diasAtraso,
  }
}
