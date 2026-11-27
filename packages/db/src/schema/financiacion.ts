import { sql } from 'drizzle-orm'
import {
  bigint,
  check,
  date,
  index,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { actualizadoEn, creadoEn, pk, tenantId } from './_comunes.ts'
import { usuario } from './acceso.ts'
import { entidadComercial } from './comercial.ts'
import { sucursal } from './organizacion.ts'
import { tenant } from './tenant.ts'
import { venta } from './ventas.ts'

/**
 * La financiación propia: lo que el cliente le paga en cuotas a la concesionaria. Ver
 * `docs/tecnicos/ventas-de-unidades.md`, paso 3 b. Las listas de los `check` van escritas a
 * mano: drizzle-kit no resuelve `@gpb/core`.
 */

/** Cómo financia cada concesionaria. Sin fila, `CONFIG_FINANCIACION_POR_OMISION`. */
export const financiacionConfig = pgTable(
  'financiacion_config',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    sistema: text().notNull(),
    tasaAnual: numeric({ precision: 7, scale: 4 }),
    cuotasMaximas: smallint().notNull(),
    frecuencia: text().notNull(),
    anticipoMinimo: numeric({ precision: 5, scale: 2 }),
    punitorioDiario: numeric({ precision: 7, scale: 4 }),
    diasGracia: smallint().notNull(),
    documento: text().notNull(),
    actualizadoEn: actualizadoEn(),
    actualizadoPor: uuid().references(() => usuario.id),
  },
  (t) => [
    unique('financiacion_config_tenant_uq').on(t.tenantId),
    check(
      'financiacion_config_sistema_valido',
      sql`${t.sistema} in ('frances', 'directo', 'cuota_fija', 'sin_interes')`,
    ),
    check(
      'financiacion_config_frecuencia_valida',
      sql`${t.frecuencia} in ('mensual', 'quincenal', 'semanal')`,
    ),
    check(
      'financiacion_config_documento_valido',
      sql`${t.documento} in ('ninguno', 'pagare', 'prenda')`,
    ),
    check('financiacion_config_cuotas_validas', sql`${t.cuotasMaximas} between 1 and 120`),
    check(
      'financiacion_config_numeros_validos',
      sql`(${t.tasaAnual} is null or ${t.tasaAnual} >= 0)
        and (${t.anticipoMinimo} is null or ${t.anticipoMinimo} between 0 and 100)
        and (${t.punitorioDiario} is null or ${t.punitorioDiario} > 0)
        and ${t.diasGracia} >= 0`,
    ),
  ],
)

/**
 * El plan de cuotas de una venta. En el borrador se reemplaza con ella; al confirmar se le
 * copian las condiciones de la mora y se generan las cuotas, y ya no cambia.
 */
export const ventaPlan = pgTable(
  'venta_plan',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    ventaId: uuid()
      .notNull()
      .references(() => venta.id),
    /** Lo que se financia, en la moneda de la venta. */
    capital: numeric({ precision: 18, scale: 2 }).notNull(),
    sistema: text().notNull(),
    tasaAnual: numeric({ precision: 7, scale: 4 }),
    importeCuota: numeric({ precision: 18, scale: 2 }),
    cuotas: smallint().notNull(),
    frecuencia: text().notNull(),
    primerVencimiento: date().notNull(),
    documento: text().notNull(),
    /** Lo pactado para la mora: se copia de la configuración al confirmar. */
    punitorioDiario: numeric({ precision: 7, scale: 4 }),
    diasGracia: smallint().notNull().default(0),
    creadoEn: creadoEn(),
  },
  (t) => [
    unique('venta_plan_venta_uq').on(t.ventaId),
    check(
      'venta_plan_sistema_valido',
      sql`${t.sistema} in ('frances', 'directo', 'cuota_fija', 'sin_interes')`,
    ),
    check(
      'venta_plan_frecuencia_valida',
      sql`${t.frecuencia} in ('mensual', 'quincenal', 'semanal')`,
    ),
    check('venta_plan_documento_valido', sql`${t.documento} in ('ninguno', 'pagare', 'prenda')`),
    check('venta_plan_capital_positivo', sql`${t.capital} > 0`),
    check('venta_plan_cuotas_validas', sql`${t.cuotas} between 1 and 120`),
  ],
)

/** Las cuotas de una venta confirmada. Lo que se pactó: no se modifican. */
export const ventaCuota = pgTable(
  'venta_cuota',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    ventaId: uuid()
      .notNull()
      .references(() => venta.id),
    numero: smallint().notNull(),
    vencimiento: date().notNull(),
    capital: numeric({ precision: 18, scale: 2 }).notNull(),
    interes: numeric({ precision: 18, scale: 2 }).notNull(),
    importe: numeric({ precision: 18, scale: 2 }).notNull(),
    creadoEn: creadoEn(),
  },
  (t) => [
    unique('venta_cuota_numero_uq').on(t.ventaId, t.numero),
    index('venta_cuota_vencimiento_idx').on(t.tenantId, t.vencimiento),
    check('venta_cuota_importe_positivo', sql`${t.importe} > 0 and ${t.capital} >= 0`),
  ],
)

export const cobroSecuencia = pgTable(
  'cobro_secuencia',
  {
    tenantId: tenantId().references(() => tenant.id),
    ultimo: bigint({ mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId] })],
)

/**
 * Un recibo: lo que el cliente pagó de su crédito. No es un comprobante fiscal: la venta se
 * factura entera. Se anula con motivo, del último para atrás.
 */
export const cobro = pgTable(
  'cobro',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    numero: bigint({ mode: 'number' }).notNull(),
    ventaId: uuid()
      .notNull()
      .references(() => venta.id),
    clienteId: uuid()
      .notNull()
      .references(() => entidadComercial.id),
    sucursalId: uuid()
      .notNull()
      .references(() => sucursal.id),
    fecha: date().notNull(),
    importe: numeric({ precision: 18, scale: 2 }).notNull(),
    moneda: text().notNull(),
    medio: text().notNull(),
    detalle: text(),
    estado: text().notNull().default('vigente'),
    anulacionMotivo: text(),
    anuladoEn: timestamp({ withTimezone: true }),
    anuladoPor: uuid().references(() => usuario.id),
    creadoPor: uuid()
      .notNull()
      .references(() => usuario.id),
    creadoEn: creadoEn(),
  },
  (t) => [
    unique('cobro_numero_uq').on(t.tenantId, t.numero),
    index('cobro_venta_idx').on(t.ventaId, t.numero),
    index('cobro_fecha_idx').on(t.tenantId, t.fecha),
    check('cobro_estado_valido', sql`${t.estado} in ('vigente', 'anulado')`),
    check('cobro_moneda_valida', sql`${t.moneda} in ('ARS', 'USD')`),
    check(
      'cobro_medio_valido',
      sql`${t.medio} in ('efectivo', 'transferencia', 'cheque', 'tarjeta', 'otro')`,
    ),
    check('cobro_importe_positivo', sql`${t.importe} > 0`),
  ],
)

/** A qué cuotas fue cada recibo, tal como salió impreso. */
export const cobroImputacion = pgTable(
  'cobro_imputacion',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    cobroId: uuid()
      .notNull()
      .references(() => cobro.id),
    cuotaId: uuid()
      .notNull()
      .references(() => ventaCuota.id),
    punitorio: numeric({ precision: 18, scale: 2 }).notNull(),
    cuota: numeric({ precision: 18, scale: 2 }).notNull(),
  },
  (t) => [
    index('cobro_imputacion_cobro_idx').on(t.cobroId),
    check('cobro_imputacion_no_negativa', sql`${t.punitorio} >= 0 and ${t.cuota} >= 0`),
  ],
)
