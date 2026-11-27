import {
  contrato,
  type cuentaGestor,
  type formularioDatos,
  type gestorDatos,
  type tramiteFicha,
  type tramiteResumen,
} from '@gpb/contracts'
import {
  type CargoGasto,
  type EstadoTramite,
  type MonedaUnidad,
  type MovimientoGestor,
  puedePasar,
  type TipoTramite,
  TRAMITE_VIVO,
  TRANSICIONES_TRAMITE,
} from '@gpb/core'
import { and, asc, count, type Db, desc, eq, ilike, inArray, ne, or, sql } from '@gpb/db'
import {
  empresa,
  entidadComercial,
  formulario,
  gestor,
  gestorMovimiento,
  marca,
  modelo,
  sucursal,
  tramite,
  tramiteGasto,
  tramiteSecuencia,
  unidad,
  vehiculo,
  venta,
  ventaPago,
  ventaPlan,
} from '@gpb/db/schema'
import { Controller, Inject, Injectable, Req } from '@nestjs/common'
import { implement } from '@orpc/nest'
import { Decimal } from 'decimal.js'
import type { FastifyRequest } from 'fastify'
import type { z } from 'zod'
import { hoyEnArgentina } from '../comprobantes/comprobantes.service.ts'
import { auditar } from '../comun/auditoria.ts'
import type { Sesion } from '../comun/contexto.ts'
import { DatosDelTenant } from '../comun/datos.ts'
import { Operacion } from '../comun/operacion.ts'

type Ficha = z.infer<typeof tramiteFicha>
type Resumen = z.infer<typeof tramiteResumen>
type Gestor = z.infer<typeof gestorDatos>
type Cuenta = z.infer<typeof cuentaGestor>
type Formulario = z.infer<typeof formularioDatos>

class ErrorGestoria extends Error {
  constructor(
    readonly codigo: string,
    readonly datos?: Record<string, unknown>,
  ) {
    super(codigo)
  }
}
const invalido = (motivo: string) => new ErrorGestoria('DATO_INVALIDO', { motivo })

const nombreDe = (v: { marca: string | null; modelo: string | null; anio: number | null }) =>
  [v.marca, v.modelo, v.anio].filter(Boolean).join(' ') || 'Sin marca cargada'

const NOMBRE_TIPO: Record<TipoTramite, string> = {
  inscripcion_inicial: 'Inscripción inicial',
  transferencia: 'Transferencia',
  prenda: 'Prenda',
  cancelacion_prenda: 'Cancelación de prenda',
  duplicado: 'Duplicado',
  otro: 'Trámite',
}

/** Desde cuándo está en su estado: la fecha que mira la gestoría para reclamar. */
function desdeDe(t: typeof tramite.$inferSelect): string {
  const dia = (d: Date) => d.toISOString().slice(0, 10)
  switch (t.estado as EstadoTramite) {
    case 'presentado':
      return t.presentadoEn ?? dia(t.actualizadoEn)
    case 'inscripto':
      return t.inscriptoEn ?? dia(t.actualizadoEn)
    case 'entregado':
      return t.entregadoEn ?? dia(t.actualizadoEn)
    case 'pendiente':
      return dia(t.creadoEn)
    default:
      return dia(t.actualizadoEn)
  }
}

/**
 * La gestoría: los trámites ante el Registro, los gestores y su cuenta, y los formularios. Ver
 * `docs/tecnicos/gestoria.md`.
 */
@Injectable()
export class ServicioGestoria {
  constructor(@Inject(DatosDelTenant) private readonly datos: DatosDelTenant) {}

  // ── gestores ────────────────────────────────────────────────────────────────

  gestores(todos: boolean) {
    return this.datos.transaccion(async (tx) => {
      const filas = await tx
        .select()
        .from(gestor)
        .where(todos ? undefined : eq(gestor.activo, true))
        .orderBy(asc(gestor.nombre))
      const lista: Gestor[] = []
      for (const g of filas) lista.push(await this.gestorDe(tx, g))
      return lista
    })
  }

  crearGestor(d: GestorEntrada, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      await this.nombreLibre(tx, d.nombre, null)
      const [g] = await tx
        .insert(gestor)
        .values({ tenantId: sesion.tenantId, ...d })
        .returning()
      const nuevo = g as typeof gestor.$inferSelect
      await this.auditar(
        tx,
        sesion,
        'gestor',
        nuevo.id,
        'alta',
        `Dio de alta al gestor ${d.nombre}`,
        ip,
      )
      return this.gestorDe(tx, nuevo)
    })
  }

  editarGestor(id: string, d: GestorEntrada, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      await this.nombreLibre(tx, d.nombre, id)
      const [g] = await tx.update(gestor).set(d).where(eq(gestor.id, id)).returning()
      if (!g) throw new ErrorGestoria('NO_ENCONTRADO')
      await this.auditar(
        tx,
        sesion,
        'gestor',
        id,
        'modificacion',
        `Modificó al gestor ${d.nombre}`,
        ip,
      )
      return this.gestorDe(tx, g)
    })
  }

  cuenta(id: string) {
    return this.datos.transaccion((tx) => this.cuentaDe(tx, id))
  }

  moverCuenta(
    id: string,
    d: {
      tipo: MovimientoGestor
      importe: string
      fecha?: string | undefined
      detalle: string | null
    },
    ip?: string,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [g] = await tx.select().from(gestor).where(eq(gestor.id, id))
      if (!g) throw new ErrorGestoria('NO_ENCONTRADO')
      if (g.interno) throw new ErrorGestoria('INTERNO')
      const [m] = await tx
        .insert(gestorMovimiento)
        .values({
          tenantId: sesion.tenantId,
          gestorId: id,
          fecha: d.fecha ?? hoyEnArgentina(),
          tipo: d.tipo,
          importe: d.importe,
          detalle: d.detalle,
          creadoPor: sesion.usuarioId,
        })
        .returning({ id: gestorMovimiento.id })
      await this.auditar(
        tx,
        sesion,
        'gestor_movimiento',
        m?.id as string,
        'alta',
        `Anotó ${d.tipo === 'devolucion' ? 'una devolución' : d.tipo === 'pago' ? 'un pago' : 'un anticipo'} de ${d.importe} con ${g.nombre}`,
        ip,
      )
      return this.cuentaDe(tx, id)
    })
  }

  // ── trámites ────────────────────────────────────────────────────────────────

  listar(f: {
    pagina: number
    porPagina: number
    estado: EstadoTramite | 'vivos' | 'todos'
    gestorId?: string | undefined
    ventaId?: string | undefined
    buscar?: string | undefined
  }) {
    return this.datos.transaccion(async (tx) => {
      const texto = f.buscar?.trim()
      const compacto = texto?.toUpperCase().replace(/[\s-]/g, '')
      const donde = and(
        f.estado === 'todos'
          ? undefined
          : f.estado === 'vivos'
            ? inArray(tramite.estado, [...TRAMITE_VIVO])
            : eq(tramite.estado, f.estado),
        f.gestorId ? eq(tramite.gestorId, f.gestorId) : undefined,
        f.ventaId ? eq(tramite.ventaId, f.ventaId) : undefined,
        texto
          ? or(
              sql`${tramite.numero}::text = ${texto.replace(/^0+/, '')}`,
              ilike(vehiculo.dominio, `%${compacto}%`),
              ilike(vehiculo.chasis, `%${compacto}%`),
              ilike(tramite.dominioAsignado, `%${compacto}%`),
              ilike(entidadComercial.razonSocial, `%${texto}%`),
            )
          : undefined,
      )
      const filas = await tx
        .select({ id: tramite.id })
        .from(tramite)
        .innerJoin(vehiculo, eq(vehiculo.id, tramite.vehiculoId))
        .innerJoin(entidadComercial, eq(entidadComercial.id, tramite.titularId))
        .where(donde)
        .orderBy(desc(tramite.numero))
      const todos: Resumen[] = []
      for (const x of filas) todos.push((await this.armar(tx, x.id)).resumen)
      // Los vivos, los más viejos primero: son los que hay que ir a reclamar.
      if (f.estado === 'vivos') todos.sort((a, b) => a.desde.localeCompare(b.desde))
      const desde = (f.pagina - 1) * f.porPagina
      return { total: todos.length, datos: todos.slice(desde, desde + f.porPagina) }
    })
  }

  ficha(id: string) {
    return this.datos.transaccion(async (tx) => (await this.armar(tx, id)).ficha)
  }

  crear(
    d: {
      tipo: TipoTramite
      ventaId?: string | null | undefined
      vehiculoId?: string | null | undefined
      titularId?: string | null | undefined
      gestorId?: string | null | undefined
      observaciones: string | null
    },
    ip?: string,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      let vehiculoId = d.vehiculoId ?? null
      let titularId = d.titularId ?? null
      const prenda: { acreedor: string | null; monto: string | null; moneda: string | null } = {
        acreedor: null,
        monto: null,
        moneda: null,
      }
      if (d.ventaId) {
        const [v] = await tx
          .select({ v: venta, vehiculoId: unidad.vehiculoId, empresa: empresa.razonSocial })
          .from(venta)
          .innerJoin(unidad, eq(unidad.id, venta.unidadId))
          .innerJoin(sucursal, eq(sucursal.id, venta.sucursalId))
          .innerJoin(empresa, eq(empresa.id, sucursal.empresaId))
          .where(eq(venta.id, d.ventaId))
        if (v?.v.estado !== 'confirmada') throw invalido('Se tramita una venta confirmada')
        vehiculoId = v.vehiculoId
        titularId = v.v.clienteId
        const [repetido] = await tx
          .select({ numero: tramite.numero })
          .from(tramite)
          .where(
            and(
              eq(tramite.ventaId, d.ventaId),
              eq(tramite.tipo, d.tipo),
              ne(tramite.estado, 'anulado'),
            ),
          )
        if (repetido) {
          throw invalido(
            `Esa venta ya tiene su ${NOMBRE_TIPO[d.tipo].toLowerCase()}: el trámite ${String(repetido.numero).padStart(6, '0')}`,
          )
        }
        // La prenda sale de cómo se financió: la propia, a favor de la concesionaria; la de un
        // banco o una financiera, a su favor.
        if (d.tipo === 'prenda') {
          const [plan] = await tx.select().from(ventaPlan).where(eq(ventaPlan.ventaId, d.ventaId))
          if (plan) {
            prenda.acreedor = v.empresa
            prenda.monto = plan.capital
            prenda.moneda = v.v.moneda
          } else {
            const [fin] = await tx
              .select()
              .from(ventaPago)
              .where(and(eq(ventaPago.ventaId, d.ventaId), eq(ventaPago.medio, 'financiacion')))
            if (fin) {
              prenda.acreedor = fin.entidad
              prenda.monto = fin.importe
              prenda.moneda = fin.moneda
            }
          }
        }
      }
      const [veh] = vehiculoId
        ? await tx.select({ id: vehiculo.id }).from(vehiculo).where(eq(vehiculo.id, vehiculoId))
        : []
      const [tit] = titularId
        ? await tx
            .select({ id: entidadComercial.id })
            .from(entidadComercial)
            .where(eq(entidadComercial.id, titularId))
        : []
      if (!veh || !tit) throw invalido('El vehículo o el titular no existen')
      if (d.gestorId) await this.gestorActivo(tx, d.gestorId)

      const [sec] = await tx
        .insert(tramiteSecuencia)
        .values({ tenantId: sesion.tenantId, ultimo: 1 })
        .onConflictDoUpdate({
          target: tramiteSecuencia.tenantId,
          set: { ultimo: sql`${tramiteSecuencia.ultimo} + 1` },
        })
        .returning({ numero: tramiteSecuencia.ultimo })
      const [t] = await tx
        .insert(tramite)
        .values({
          tenantId: sesion.tenantId,
          numero: sec?.numero as number,
          tipo: d.tipo,
          vehiculoId: veh.id,
          titularId: tit.id,
          ventaId: d.ventaId ?? null,
          gestorId: d.gestorId ?? null,
          sucursalId: sesion.sucursalId,
          prendaAcreedor: prenda.acreedor,
          prendaMonto: prenda.monto,
          prendaMoneda: prenda.moneda,
          observaciones: d.observaciones,
          creadoPor: sesion.usuarioId,
        })
        .returning({ id: tramite.id, numero: tramite.numero })
      const id = t?.id as string
      await this.auditar(
        tx,
        sesion,
        'tramite',
        id,
        'alta',
        `Inició el trámite ${t?.numero}: ${NOMBRE_TIPO[d.tipo].toLowerCase()}`,
        ip,
      )
      return (await this.armar(tx, id)).ficha
    })
  }

  guardar(
    id: string,
    d: {
      gestorId: string | null
      registro: string | null
      prendaAcreedor: string | null
      prendaMonto: string | null
      prendaMoneda: MonedaUnidad | null
      observaciones: string | null
      gastos: Array<{ concepto: string; importe: string; cargo: CargoGasto }>
    },
    ip?: string,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      const t = await this.bloquear(tx, id)
      if (t.estado === 'entregado' || t.estado === 'anulado') throw new ErrorGestoria('CERRADO')
      if (d.gestorId && d.gestorId !== t.gestorId) await this.gestorActivo(tx, d.gestorId)
      await tx
        .update(tramite)
        .set({
          gestorId: d.gestorId,
          registro: d.registro,
          prendaAcreedor: d.prendaAcreedor,
          prendaMonto: d.prendaMonto,
          prendaMoneda: d.prendaMonto ? (d.prendaMoneda ?? 'ARS') : null,
          observaciones: d.observaciones,
          actualizadoEn: new Date(),
        })
        .where(eq(tramite.id, id))
      await tx.delete(tramiteGasto).where(eq(tramiteGasto.tramiteId, id))
      if (d.gastos.length) {
        await tx.insert(tramiteGasto).values(
          d.gastos.map((g, n) => ({
            tenantId: sesion.tenantId,
            tramiteId: id,
            orden: n + 1,
            ...g,
          })),
        )
      }
      await this.auditar(
        tx,
        sesion,
        'tramite',
        id,
        'modificacion',
        `Guardó el trámite ${t.numero}`,
        ip,
      )
      return (await this.armar(tx, id)).ficha
    })
  }

  avanzar(
    id: string,
    d: {
      estado: 'presentado' | 'observado' | 'inscripto' | 'entregado'
      fecha?: string | undefined
      registro?: string | null | undefined
      observacion?: string | null | undefined
      dominio?: string | null | undefined
      entregadoA?: string | null | undefined
    },
    ip?: string,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      const t = await this.bloquear(tx, id)
      if (!puedePasar(t.estado as EstadoTramite, d.estado)) {
        throw new ErrorGestoria('NO_PASA', { desde: t.estado })
      }
      const fecha = d.fecha ?? hoyEnArgentina()
      if (fecha > hoyEnArgentina()) throw invalido('La fecha no puede ser futura')
      const cambios: Partial<typeof tramite.$inferInsert> = {
        estado: d.estado,
        actualizadoEn: new Date(),
      }
      let detalle = ''
      if (d.estado === 'presentado') {
        cambios.presentadoEn = fecha
        cambios.observacion = null
        if (d.registro) cambios.registro = d.registro
        detalle = `Presentó el trámite ${t.numero}`
      }
      if (d.estado === 'observado') {
        if (!d.observacion) throw invalido('Decí qué observó el Registro')
        cambios.observacion = d.observacion
        detalle = `El trámite ${t.numero} volvió observado: ${d.observacion}`
      }
      if (d.estado === 'inscripto') {
        cambios.inscriptoEn = fecha
        detalle = `Se inscribió el trámite ${t.numero}`
        if (t.tipo === 'inscripcion_inicial') {
          if (!d.dominio) throw invalido('Falta el dominio que asignó el Registro')
          const [veh] = await tx.select().from(vehiculo).where(eq(vehiculo.id, t.vehiculoId))
          if (veh?.dominio && veh.dominio !== d.dominio) {
            throw invalido(`El vehículo ya tiene el dominio ${veh.dominio}`)
          }
          const [otro] = await tx
            .select({ id: vehiculo.id })
            .from(vehiculo)
            .where(and(eq(vehiculo.dominio, d.dominio), ne(vehiculo.id, t.vehiculoId)))
          if (otro) throw invalido(`El dominio ${d.dominio} ya lo tiene otro vehículo`)
          // El dominio queda en la ficha del vehículo: el taller lo ve con su patente.
          await tx.update(vehiculo).set({ dominio: d.dominio }).where(eq(vehiculo.id, t.vehiculoId))
          cambios.dominioAsignado = d.dominio
          detalle += `, dominio ${d.dominio}`
        }
      }
      if (d.estado === 'entregado') {
        if (!d.entregadoA) throw invalido('Decí a quién se le entregaron los papeles')
        cambios.entregadoEn = fecha
        cambios.entregadoA = d.entregadoA
        detalle = `Entregó los papeles del trámite ${t.numero} a ${d.entregadoA}`
      }
      await tx.update(tramite).set(cambios).where(eq(tramite.id, id))
      await this.auditar(tx, sesion, 'tramite', id, 'modificacion', detalle, ip)
      return (await this.armar(tx, id)).ficha
    })
  }

  anular(id: string, motivo: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const t = await this.bloquear(tx, id)
      if (!puedePasar(t.estado as EstadoTramite, 'anulado')) {
        throw new ErrorGestoria('NO_PASA', { desde: t.estado })
      }
      await tx
        .update(tramite)
        .set({ estado: 'anulado', anulacionMotivo: motivo, actualizadoEn: new Date() })
        .where(eq(tramite.id, id))
      // Un formulario usado no se reusa: queda anulado, con el trámite donde se usó.
      await tx
        .update(formulario)
        .set({ estado: 'anulado', anulacionMotivo: `Trámite ${t.numero} anulado: ${motivo}` })
        .where(and(eq(formulario.tramiteId, id), eq(formulario.estado, 'usado')))
      await this.auditar(
        tx,
        sesion,
        'tramite',
        id,
        'baja',
        `Anuló el trámite ${t.numero}: ${motivo}`,
        ip,
      )
      return (await this.armar(tx, id)).ficha
    })
  }

  // ── formularios ─────────────────────────────────────────────────────────────

  formularios(f: {
    pagina: number
    porPagina: number
    tipo?: string | undefined
    estado: 'disponible' | 'usado' | 'anulado' | 'todos'
    gestorId?: string | undefined
  }) {
    return this.datos.transaccion(async (tx) => {
      const donde = and(
        f.tipo ? eq(formulario.tipo, f.tipo.toUpperCase()) : undefined,
        f.estado === 'todos' ? undefined : eq(formulario.estado, f.estado),
        f.gestorId ? eq(formulario.gestorId, f.gestorId) : undefined,
      )
      const [total] = await tx.select({ n: count() }).from(formulario).where(donde)
      const filas = await tx
        .select({
          f: formulario,
          gestor: gestor.nombre,
          tramiteNumero: tramite.numero,
        })
        .from(formulario)
        .leftJoin(gestor, eq(gestor.id, formulario.gestorId))
        .leftJoin(tramite, eq(tramite.id, formulario.tramiteId))
        .where(donde)
        .orderBy(asc(formulario.tipo), asc(formulario.numero))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina)
      const disponibles = await tx
        .select({ tipo: formulario.tipo, cantidad: count() })
        .from(formulario)
        .where(eq(formulario.estado, 'disponible'))
        .groupBy(formulario.tipo)
        .orderBy(asc(formulario.tipo))
      return {
        total: total?.n ?? 0,
        datos: filas.map((x) => this.formularioDe(x.f, x.gestor, x.tramiteNumero)),
        disponibles,
      }
    })
  }

  cargarFormularios(
    d: {
      tipo: string
      desde: number
      hasta: number
      digitos: number
      gestorId?: string | null | undefined
    },
    ip?: string,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      if (d.gestorId) {
        const [g] = await tx.select({ id: gestor.id }).from(gestor).where(eq(gestor.id, d.gestorId))
        if (!g) throw new ErrorGestoria('NO_ENCONTRADO')
      }
      const tipo = d.tipo.toUpperCase()
      const numeros = Array.from({ length: d.hasta - d.desde + 1 }, (_, i) =>
        String(d.desde + i).padStart(d.digitos, '0'),
      )
      const ya = await tx
        .select({ numero: formulario.numero })
        .from(formulario)
        .where(and(eq(formulario.tipo, tipo), inArray(formulario.numero, numeros)))
      if (ya.length) {
        throw new ErrorGestoria('REPETIDOS', { numeros: ya.map((x) => x.numero).slice(0, 20) })
      }
      const cargados = await tx
        .insert(formulario)
        .values(
          numeros.map((numero) => ({
            tenantId: sesion.tenantId,
            tipo,
            numero,
            gestorId: d.gestorId ?? null,
          })),
        )
        .returning({ id: formulario.id })
      await auditar(tx, sesion, {
        tabla: 'formulario',
        registroId: cargados[0]?.id as string,
        accion: 'alta',
        despues: {
          texto: `Cargó ${numeros.length} formularios ${tipo}, del ${numeros[0]} al ${numeros.at(-1)}`,
        },
        ip,
      })
      return { cargados: numeros.length }
    })
  }

  usarFormulario(id: string, formularioId: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const t = await this.bloquear(tx, id)
      if (t.estado === 'entregado' || t.estado === 'anulado') {
        throw new ErrorGestoria('NO_DISPONIBLE')
      }
      const [f] = await tx
        .update(formulario)
        .set({ estado: 'usado', tramiteId: id, usadoEn: new Date() })
        .where(and(eq(formulario.id, formularioId), eq(formulario.estado, 'disponible')))
        .returning()
      if (!f) throw new ErrorGestoria('NO_DISPONIBLE')
      await this.auditar(
        tx,
        sesion,
        'formulario',
        f.id,
        'modificacion',
        `Usó el formulario ${f.tipo} ${f.numero} en el trámite ${t.numero}`,
        ip,
      )
      return (await this.armar(tx, id)).ficha
    })
  }

  anularFormulario(id: string, motivo: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [f] = await tx
        .update(formulario)
        .set({ estado: 'anulado', anulacionMotivo: motivo })
        .where(and(eq(formulario.id, id), ne(formulario.estado, 'anulado')))
        .returning()
      if (!f) throw new ErrorGestoria('NO_ENCONTRADO')
      await this.auditar(
        tx,
        sesion,
        'formulario',
        id,
        'baja',
        `Anuló el formulario ${f.tipo} ${f.numero}: ${motivo}`,
        ip,
      )
      const [g] = f.gestorId
        ? await tx.select({ nombre: gestor.nombre }).from(gestor).where(eq(gestor.id, f.gestorId))
        : []
      const [t] = f.tramiteId
        ? await tx
            .select({ numero: tramite.numero })
            .from(tramite)
            .where(eq(tramite.id, f.tramiteId))
        : []
      return this.formularioDe(f, g?.nombre ?? null, t?.numero ?? null)
    })
  }

  // ── lo de adentro ───────────────────────────────────────────────────────────

  private formularioDe(
    f: typeof formulario.$inferSelect,
    gestorNombre: string | null,
    tramiteNumero: number | null,
  ): Formulario {
    return {
      id: f.id,
      tipo: f.tipo,
      numero: f.numero,
      estado: f.estado as Formulario['estado'],
      gestor: f.gestorId && gestorNombre ? { id: f.gestorId, nombre: gestorNombre } : null,
      tramite: f.tramiteId && tramiteNumero ? { id: f.tramiteId, numero: tramiteNumero } : null,
      anulacionMotivo: f.anulacionMotivo,
    }
  }

  private async bloquear(tx: Db, id: string) {
    const [t] = await tx.select().from(tramite).where(eq(tramite.id, id)).for('update')
    if (!t) throw new ErrorGestoria('NO_ENCONTRADO')
    return t
  }

  private async gestorActivo(tx: Db, id: string) {
    const [g] = await tx.select({ activo: gestor.activo }).from(gestor).where(eq(gestor.id, id))
    if (!g?.activo) throw invalido('Ese gestor no existe o está dado de baja')
  }

  private async nombreLibre(tx: Db, nombre: string, salvo: string | null) {
    const [otro] = await tx
      .select({ id: gestor.id })
      .from(gestor)
      .where(and(ilike(gestor.nombre, nombre), salvo ? ne(gestor.id, salvo) : undefined))
    if (otro) throw new ErrorGestoria('REPETIDO')
  }

  /**
   * La cuenta del gestor. Lo que se le dio suma; lo que gastó en sus trámites y lo que devolvió,
   * resta. El saldo es lo que tiene de la concesionaria sin rendir: negativo, se le debe.
   */
  private async cuentaDe(tx: Db, id: string): Promise<Cuenta> {
    const [g] = await tx.select().from(gestor).where(eq(gestor.id, id))
    if (!g) throw new ErrorGestoria('NO_ENCONTRADO')
    const movimientos = await tx
      .select()
      .from(gestorMovimiento)
      .where(eq(gestorMovimiento.gestorId, id))
    const gastos = await tx
      .select({ gasto: tramiteGasto, numero: tramite.numero })
      .from(tramiteGasto)
      .innerJoin(tramite, eq(tramite.id, tramiteGasto.tramiteId))
      .where(eq(tramite.gestorId, id))
    const renglones: Cuenta['movimientos'] = [
      ...movimientos.map((m) => ({
        fecha: m.fecha,
        detalle:
          (m.tipo === 'anticipo' ? 'Anticipo' : m.tipo === 'pago' ? 'Pago' : 'Devolución') +
          (m.detalle ? ` · ${m.detalle}` : ''),
        tipo: m.tipo as MovimientoGestor,
        importe: (m.tipo === 'devolucion'
          ? new Decimal(m.importe).negated()
          : new Decimal(m.importe)
        ).toFixed(2),
        tramiteId: null,
      })),
      ...gastos.map(({ gasto: x, numero }) => ({
        fecha: x.creadoEn.toISOString().slice(0, 10),
        detalle: `Trámite ${String(numero).padStart(6, '0')} · ${x.concepto}`,
        tipo: 'gasto' as const,
        importe: new Decimal(x.importe).negated().toFixed(2),
        tramiteId: x.tramiteId,
      })),
    ].sort((a, b) => a.fecha.localeCompare(b.fecha))
    const saldo = renglones.reduce((s, r) => s.plus(r.importe), new Decimal(0))
    return {
      gestor: await this.gestorDe(tx, g, g.interno ? '0.00' : saldo.toFixed(2)),
      movimientos: g.interno ? [] : renglones,
      saldo: g.interno ? '0.00' : saldo.toFixed(2),
    }
  }

  private async gestorDe(tx: Db, g: typeof gestor.$inferSelect, saldo?: string): Promise<Gestor> {
    const [vivos] = await tx
      .select({ n: count() })
      .from(tramite)
      .where(and(eq(tramite.gestorId, g.id), inArray(tramite.estado, [...TRAMITE_VIVO])))
    return {
      id: g.id,
      nombre: g.nombre,
      cuit: g.cuit,
      telefono: g.telefono,
      email: g.email,
      interno: g.interno,
      activo: g.activo,
      saldo: saldo ?? (g.interno ? '0.00' : (await this.cuentaDe(tx, g.id)).saldo),
      tramitesVivos: vivos?.n ?? 0,
    }
  }

  private async armar(tx: Db, id: string): Promise<{ resumen: Resumen; ficha: Ficha }> {
    const [f] = await tx
      .select({
        t: tramite,
        dominio: vehiculo.dominio,
        chasis: vehiculo.chasis,
        anio: vehiculo.anio,
        marca: marca.nombre,
        modelo: modelo.nombre,
        titular: entidadComercial.razonSocial,
        gestor: gestor.nombre,
        ventaNumero: venta.numero,
      })
      .from(tramite)
      .innerJoin(vehiculo, eq(vehiculo.id, tramite.vehiculoId))
      .innerJoin(entidadComercial, eq(entidadComercial.id, tramite.titularId))
      .leftJoin(modelo, eq(modelo.id, vehiculo.modeloId))
      .leftJoin(marca, eq(marca.id, modelo.marcaId))
      .leftJoin(gestor, eq(gestor.id, tramite.gestorId))
      .leftJoin(venta, eq(venta.id, tramite.ventaId))
      .where(eq(tramite.id, id))
    if (!f) throw new ErrorGestoria('NO_ENCONTRADO')
    const { t } = f
    const resumen: Resumen = {
      id: t.id,
      numero: t.numero,
      tipo: t.tipo as TipoTramite,
      estado: t.estado as EstadoTramite,
      vehiculo: { id: t.vehiculoId, nombre: nombreDe(f), dominio: f.dominio, chasis: f.chasis },
      titular: { id: t.titularId, nombre: f.titular },
      gestor: t.gestorId && f.gestor ? { id: t.gestorId, nombre: f.gestor } : null,
      venta: t.ventaId && f.ventaNumero ? { id: t.ventaId, numero: f.ventaNumero } : null,
      registro: t.registro,
      desde: desdeDe(t),
    }
    const gastos = await tx
      .select()
      .from(tramiteGasto)
      .where(eq(tramiteGasto.tramiteId, id))
      .orderBy(asc(tramiteGasto.orden))
    const formularios = await tx
      .select({ id: formulario.id, tipo: formulario.tipo, numero: formulario.numero })
      .from(formulario)
      .where(and(eq(formulario.tramiteId, id), eq(formulario.estado, 'usado')))
      .orderBy(asc(formulario.tipo), asc(formulario.numero))
    const total = (cargo: CargoGasto) =>
      gastos
        .filter((g) => g.cargo === cargo)
        .reduce((s, g) => s.plus(g.importe), new Decimal(0))
        .toFixed(2)
    const ficha: Ficha = {
      ...resumen,
      presentadoEn: t.presentadoEn,
      observacion: t.observacion,
      inscriptoEn: t.inscriptoEn,
      dominioAsignado: t.dominioAsignado,
      entregadoEn: t.entregadoEn,
      entregadoA: t.entregadoA,
      prendaAcreedor: t.prendaAcreedor,
      prendaMonto: t.prendaMonto,
      prendaMoneda: t.prendaMoneda as MonedaUnidad | null,
      observaciones: t.observaciones,
      anulacionMotivo: t.anulacionMotivo,
      gastos: gastos.map((g) => ({
        concepto: g.concepto,
        importe: g.importe,
        cargo: g.cargo as CargoGasto,
      })),
      totalCliente: total('cliente'),
      totalConcesionaria: total('concesionaria'),
      formularios,
      siguientes: [...TRANSICIONES_TRAMITE[t.estado as EstadoTramite]],
    }
    return { resumen, ficha }
  }

  private auditar(
    tx: Db,
    sesion: Sesion,
    tabla: 'tramite' | 'gestor' | 'formulario' | 'gestor_movimiento',
    id: string,
    accion: 'alta' | 'modificacion' | 'baja',
    texto: string,
    ip?: string,
  ) {
    return auditar(tx, sesion, { tabla, registroId: id, accion, despues: { texto }, ip })
  }
}

interface GestorEntrada {
  nombre: string
  cuit: string | null
  telefono: string | null
  email: string | null
  interno: boolean
  activo: boolean
}

const c = contrato.gestoria

function traducir(e: unknown, errors: object): never {
  if (e instanceof ErrorGestoria) {
    const crear = (errors as Record<string, ((o?: object) => Error) | undefined>)[e.codigo]
    if (crear) throw crear(e.datos ? { data: e.datos } : undefined)
  }
  throw e
}

@Controller()
export class ControladorGestoria {
  constructor(@Inject(ServicioGestoria) private readonly servicio: ServicioGestoria) {}

  @Operacion(c.gestores)
  gestores() {
    return implement(c.gestores).handler(({ input }) => this.servicio.gestores(input.todos))
  }

  @Operacion(c.crearGestor)
  crearGestor(@Req() pedido: FastifyRequest) {
    return implement(c.crearGestor).handler(({ input, errors }) =>
      this.servicio.crearGestor(input, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.editarGestor)
  editarGestor(@Req() pedido: FastifyRequest) {
    return implement(c.editarGestor).handler(({ input: { id, ...d }, errors }) =>
      this.servicio.editarGestor(id, d, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.cuenta)
  cuenta() {
    return implement(c.cuenta).handler(({ input, errors }) =>
      this.servicio.cuenta(input.id).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.moverCuenta)
  moverCuenta(@Req() pedido: FastifyRequest) {
    return implement(c.moverCuenta).handler(({ input: { id, ...d }, errors }) =>
      this.servicio.moverCuenta(id, d, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.listar)
  listar() {
    return implement(c.listar).handler(({ input }) => this.servicio.listar(input))
  }

  @Operacion(c.ficha)
  ficha() {
    return implement(c.ficha).handler(({ input, errors }) =>
      this.servicio.ficha(input.id).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.crear)
  crear(@Req() pedido: FastifyRequest) {
    return implement(c.crear).handler(({ input, errors }) =>
      this.servicio.crear(input, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.guardar)
  guardar(@Req() pedido: FastifyRequest) {
    return implement(c.guardar).handler(({ input: { id, ...d }, errors }) =>
      this.servicio.guardar(id, d, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.avanzar)
  avanzar(@Req() pedido: FastifyRequest) {
    return implement(c.avanzar).handler(({ input: { id, ...d }, errors }) =>
      this.servicio.avanzar(id, d, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.anular)
  anular(@Req() pedido: FastifyRequest) {
    return implement(c.anular).handler(({ input, errors }) =>
      this.servicio.anular(input.id, input.motivo, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.formularios)
  formularios() {
    return implement(c.formularios).handler(({ input }) => this.servicio.formularios(input))
  }

  @Operacion(c.cargarFormularios)
  cargarFormularios(@Req() pedido: FastifyRequest) {
    return implement(c.cargarFormularios).handler(({ input, errors }) =>
      this.servicio.cargarFormularios(input, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.usarFormulario)
  usarFormulario(@Req() pedido: FastifyRequest) {
    return implement(c.usarFormulario).handler(({ input, errors }) =>
      this.servicio
        .usarFormulario(input.id, input.formularioId, pedido.ip)
        .catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.anularFormulario)
  anularFormulario(@Req() pedido: FastifyRequest) {
    return implement(c.anularFormulario).handler(({ input, errors }) =>
      this.servicio
        .anularFormulario(input.id, input.motivo, pedido.ip)
        .catch((e) => traducir(e, errors)),
    )
  }
}
