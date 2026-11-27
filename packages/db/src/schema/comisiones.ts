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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { actualizadoEn, creadoEn, pk, tenantId } from './_comunes.ts'
import { usuario } from './acceso.ts'
import { tenant } from './tenant.ts'
import { venta } from './ventas.ts'

/**
 * Las comisiones de los vendedores. Ver `docs/tecnicos/comisiones.md`. Las listas de los `check`
 * van a mano: drizzle-kit no resuelve `@gpb/core`.
 */

/** Cómo comisiona cada concesionaria. Sin fila, se devenga al entregar. */
export const comisionesConfig = pgTable(
  'comisiones_config',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    devengaAl: text().notNull(),
    actualizadoEn: actualizadoEn(),
    actualizadoPor: uuid().references(() => usuario.id),
  },
  (t) => [
    unique('comisiones_config_tenant_uq').on(t.tenantId),
    check(
      'comisiones_config_devengo_valido',
      sql`${t.devengaAl} in ('confirmada', 'facturada', 'entregada')`,
    ),
  ],
)

/** Las reglas de comisión: general, por condición, por vendedor. Se reemplazan enteras. */
export const comisionRegla = pgTable(
  'comision_regla',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    orden: smallint().notNull(),
    vendedorId: uuid().references(() => usuario.id),
    condicion: text(),
    base: text().notNull(),
    valor: numeric({ precision: 18, scale: 4 }).notNull(),
    moneda: text().notNull().default('ARS'),
    creadoEn: creadoEn(),
  },
  (t) => [
    check('comision_regla_base_valida', sql`${t.base} in ('fijo', 'precio', 'margen')`),
    check(
      'comision_regla_condicion_valida',
      sql`${t.condicion} is null or ${t.condicion} in ('0km', 'usado')`,
    ),
    check('comision_regla_valor_positivo', sql`${t.valor} > 0`),
    check('comision_regla_porcentaje', sql`${t.base} = 'fijo' or ${t.valor} <= 100`),
    check('comision_regla_moneda_valida', sql`${t.moneda} in ('ARS', 'USD')`),
  ],
)

export const liquidacionSecuencia = pgTable(
  'liquidacion_secuencia',
  {
    tenantId: tenantId().references(() => tenant.id),
    ultimo: bigint({ mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId] })],
)

/**
 * La liquidación de comisiones de un vendedor. En borrador se recalcula y se ajusta; cerrada, sus
 * importes quedan fijos; pagada, terminó. Anularla devuelve sus ventas a la próxima.
 */
export const liquidacion = pgTable(
  'liquidacion',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    numero: bigint({ mode: 'number' }).notNull(),
    vendedorId: uuid()
      .notNull()
      .references(() => usuario.id),
    /** Entra lo devengado hasta este día que todavía no se liquidó. */
    hasta: date().notNull(),
    estado: text().notNull().default('borrador'),
    observaciones: text(),
    cerradaEn: timestamp({ withTimezone: true }),
    cerradaPor: uuid().references(() => usuario.id),
    pagadaEn: timestamp({ withTimezone: true }),
    pagadaPor: uuid().references(() => usuario.id),
    anulacionMotivo: text(),
    creadoPor: uuid()
      .notNull()
      .references(() => usuario.id),
    creadoEn: creadoEn(),
    actualizadoEn: actualizadoEn(),
  },
  (t) => [
    unique('liquidacion_numero_uq').on(t.tenantId, t.numero),
    index('liquidacion_vendedor_idx').on(t.tenantId, t.vendedorId),
    // Un borrador por vendedor a la vez: dos borradores se pelearían las mismas ventas.
    uniqueIndex('liquidacion_borrador_uq')
      .on(t.tenantId, t.vendedorId)
      .where(sql`estado = 'borrador'`),
    check(
      'liquidacion_estado_valido',
      sql`${t.estado} in ('borrador', 'cerrada', 'pagada', 'anulada')`,
    ),
  ],
)

/**
 * Un renglón de la liquidación: la comisión de una venta, su reverso si la venta se anuló después
 * de liquidada, o un ajuste a mano con su motivo.
 */
export const liquidacionRenglon = pgTable(
  'liquidacion_renglon',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    liquidacionId: uuid()
      .notNull()
      .references(() => liquidacion.id),
    tipo: text().notNull(),
    ventaId: uuid().references(() => venta.id),
    concepto: text().notNull(),
    base: text(),
    aviso: text(),
    importe: numeric({ precision: 18, scale: 2 }).notNull(),
    moneda: text().notNull(),
    creadoPor: uuid().references(() => usuario.id),
    creadoEn: creadoEn(),
  },
  (t) => [
    index('liquidacion_renglon_liquidacion_idx').on(t.liquidacionId),
    index('liquidacion_renglon_venta_idx').on(t.ventaId),
    check('liquidacion_renglon_tipo_valido', sql`${t.tipo} in ('venta', 'reverso', 'ajuste')`),
    check('liquidacion_renglon_moneda_valida', sql`${t.moneda} in ('ARS', 'USD')`),
    check('liquidacion_renglon_con_venta', sql`${t.tipo} = 'ajuste' or ${t.ventaId} is not null`),
  ],
)
