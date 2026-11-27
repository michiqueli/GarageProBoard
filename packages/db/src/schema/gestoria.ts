import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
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
import { vehiculo } from './vehiculo.ts'
import { venta } from './ventas.ts'

/**
 * La gestoría: trámites ante el Registro del automotor, quién los hace, los formularios y lo que
 * cuestan. Ver `docs/tecnicos/gestoria.md`. Las listas de los `check` van a mano: drizzle-kit no
 * resuelve `@gpb/core`.
 */

/** Quién hace los trámites: alguien de la casa, o una gestoría de afuera con su cuenta. */
export const gestor = pgTable(
  'gestor',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    nombre: text().notNull(),
    cuit: text(),
    telefono: text(),
    email: text(),
    /** De la casa: no lleva cuenta corriente, porque no se le adelanta plata. */
    interno: boolean().notNull().default(false),
    activo: boolean().notNull().default(true),
    creadoEn: creadoEn(),
  },
  (t) => [unique('gestor_nombre_uq').on(t.tenantId, t.nombre)],
)

export const tramiteSecuencia = pgTable(
  'tramite_secuencia',
  {
    tenantId: tenantId().references(() => tenant.id),
    ultimo: bigint({ mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId] })],
)

/** Un trámite ante el Registro, de un vehículo y a nombre de su titular. */
export const tramite = pgTable(
  'tramite',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    numero: bigint({ mode: 'number' }).notNull(),
    tipo: text().notNull(),
    estado: text().notNull().default('pendiente'),
    vehiculoId: uuid()
      .notNull()
      .references(() => vehiculo.id),
    titularId: uuid()
      .notNull()
      .references(() => entidadComercial.id),
    /** La venta de la que sale, si sale de una. */
    ventaId: uuid().references(() => venta.id),
    gestorId: uuid().references(() => gestor.id),
    sucursalId: uuid()
      .notNull()
      .references(() => sucursal.id),
    /** El registro seccional donde se presenta. */
    registro: text(),
    presentadoEn: date(),
    observacion: text(),
    inscriptoEn: date(),
    /** En una inscripción inicial: el dominio que asignó el Registro. */
    dominioAsignado: text(),
    entregadoEn: date(),
    entregadoA: text(),
    /** En una prenda: a favor de quién y por cuánto. */
    prendaAcreedor: text(),
    prendaMonto: numeric({ precision: 18, scale: 2 }),
    prendaMoneda: text(),
    observaciones: text(),
    anulacionMotivo: text(),
    creadoPor: uuid()
      .notNull()
      .references(() => usuario.id),
    creadoEn: creadoEn(),
    actualizadoEn: actualizadoEn(),
  },
  (t) => [
    unique('tramite_numero_uq').on(t.tenantId, t.numero),
    index('tramite_estado_idx').on(t.tenantId, t.estado),
    index('tramite_venta_idx').on(t.ventaId),
    index('tramite_gestor_idx').on(t.gestorId),
    check(
      'tramite_tipo_valido',
      sql`${t.tipo} in ('inscripcion_inicial', 'transferencia', 'prenda', 'cancelacion_prenda', 'duplicado', 'otro')`,
    ),
    check(
      'tramite_estado_valido',
      sql`${t.estado} in ('pendiente', 'presentado', 'observado', 'inscripto', 'entregado', 'anulado')`,
    ),
    check(
      'tramite_prenda_moneda_valida',
      sql`${t.prendaMoneda} is null or ${t.prendaMoneda} in ('ARS', 'USD')`,
    ),
  ],
)

/** Lo que cuesta el trámite, renglón por renglón, y quién lo paga. Se reemplaza entero. */
export const tramiteGasto = pgTable(
  'tramite_gasto',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    tramiteId: uuid()
      .notNull()
      .references(() => tramite.id),
    orden: smallint().notNull(),
    concepto: text().notNull(),
    importe: numeric({ precision: 18, scale: 2 }).notNull(),
    cargo: text().notNull(),
    creadoEn: creadoEn(),
  },
  (t) => [
    index('tramite_gasto_tramite_idx').on(t.tramiteId, t.orden),
    check('tramite_gasto_importe_positivo', sql`${t.importe} > 0`),
    check('tramite_gasto_cargo_valido', sql`${t.cargo} in ('cliente', 'concesionaria')`),
  ],
)

/**
 * Los formularios numerados del Registro. Cada uno tiene su número de control y se usa una vez:
 * se cargan por rango, se le dan a un gestor y quedan en el trámite que los usó.
 */
export const formulario = pgTable(
  'formulario',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    /** El número de formulario: «01», «08», «12». */
    tipo: text().notNull(),
    numero: text().notNull(),
    estado: text().notNull().default('disponible'),
    gestorId: uuid().references(() => gestor.id),
    tramiteId: uuid().references(() => tramite.id),
    anulacionMotivo: text(),
    creadoEn: creadoEn(),
    usadoEn: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('formulario_numero_uq').on(t.tenantId, t.tipo, t.numero),
    index('formulario_estado_idx').on(t.tenantId, t.tipo, t.estado),
    check('formulario_estado_valido', sql`${t.estado} in ('disponible', 'usado', 'anulado')`),
    check(
      'formulario_usado_con_tramite',
      sql`${t.estado} <> 'usado' or ${t.tramiteId} is not null`,
    ),
  ],
)

/** La plata que va y viene con un gestor de afuera. Los gastos de sus trámites, aparte. */
export const gestorMovimiento = pgTable(
  'gestor_movimiento',
  {
    id: pk(),
    tenantId: tenantId().references(() => tenant.id),
    gestorId: uuid()
      .notNull()
      .references(() => gestor.id),
    fecha: date().notNull(),
    tipo: text().notNull(),
    importe: numeric({ precision: 18, scale: 2 }).notNull(),
    detalle: text(),
    creadoPor: uuid()
      .notNull()
      .references(() => usuario.id),
    creadoEn: creadoEn(),
  },
  (t) => [
    index('gestor_movimiento_gestor_idx').on(t.gestorId, t.fecha),
    check('gestor_movimiento_tipo_valido', sql`${t.tipo} in ('anticipo', 'pago', 'devolucion')`),
    check('gestor_movimiento_importe_positivo', sql`${t.importe} > 0`),
  ],
)
