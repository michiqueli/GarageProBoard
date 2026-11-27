import { contrato, type ventaFicha, type ventaResumen } from '@gpb/contracts'
import {
  CONFIG_FINANCIACION_POR_OMISION,
  CONFIG_VENTAS_POR_OMISION,
  type ConfigFinanciacion,
  type ConfigVentas,
  calcularCuotas,
  type DocumentoCredito,
  type FrecuenciaCuotas,
  importeDePorcentaje,
  type MedioPagoVenta,
  type MonedaUnidad,
  type PlanCuotas,
  problemaDelPlan,
  type SistemaCuotas,
  type TipoConceptoVenta,
  tasaEfectivaAnual,
  totalesDeUnidad,
  totalesDeVenta,
} from '@gpb/core'
import {
  and,
  asc,
  count,
  type Db,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  modulosVigentes,
  ne,
  or,
  sql,
} from '@gpb/db'
import {
  cliente,
  cobro,
  entidadComercial,
  financiacionConfig,
  marca,
  modelo,
  sucursal,
  unidad,
  unidadConcepto,
  unidadMovimiento,
  unidadReserva,
  usuario,
  vehiculo,
  venta,
  ventaConcepto,
  ventaCuota,
  ventaPago,
  ventaPlan,
  ventaSecuencia,
  ventasConfig,
} from '@gpb/db/schema'
import { Controller, Inject, Injectable, Req } from '@nestjs/common'
import { implement } from '@orpc/nest'
import type { FastifyRequest } from 'fastify'
import type { z } from 'zod'
import { hoyEnArgentina } from '../comprobantes/comprobantes.service.ts'
import { auditar } from '../comun/auditoria.ts'
import { contextoDelPedido, type Sesion } from '../comun/contexto.ts'
import { DatosDelTenant } from '../comun/datos.ts'
import { Operacion } from '../comun/operacion.ts'

type Estado = 'borrador' | 'confirmada' | 'anulada'
type FichaVenta = z.infer<typeof ventaFicha>
type ResumenVenta = z.infer<typeof ventaResumen>

class ErrorVentas extends Error {
  constructor(
    readonly codigo: string,
    readonly datos?: Record<string, unknown>,
  ) {
    super(codigo)
  }
}

interface ConceptoEntrada {
  tipo: TipoConceptoVenta
  descripcion: string
  importe?: string | null | undefined
  porcentaje?: string | null | undefined
  moneda: MonedaUnidad
  cotizacion?: string | null | undefined
}

interface PagoEntrada {
  medio: MedioPagoVenta
  importe: string
  moneda: MonedaUnidad
  cotizacion?: string | null | undefined
  detalle: string | null
  entidad: string | null
  cuotas?: number | null | undefined
  unidadUsadaId?: string | null | undefined
  reservaId?: string | null | undefined
}

interface PlanEntrada {
  capital: string
  sistema: SistemaCuotas
  tasaAnual?: string | null | undefined
  importeCuota?: string | null | undefined
  cuotas: number
  frecuencia: FrecuenciaCuotas
  primerVencimiento: string
  documento: DocumentoCredito
}

const numeroONull = (v: string | null) => (v === null ? null : Number(v))
const textoONull = (v: number | null) => (v === null ? null : String(v))

/** Las cuotas de un plan guardado, para mostrarlas: calculadas en el borrador. */
function planDe(p: typeof ventaPlan.$inferSelect): PlanCuotas {
  return {
    capital: p.capital,
    sistema: p.sistema as SistemaCuotas,
    tasaAnual: p.tasaAnual,
    importeCuota: p.importeCuota,
    cuotas: p.cuotas,
    frecuencia: p.frecuencia as FrecuenciaCuotas,
    primerVencimiento: p.primerVencimiento,
  }
}

/** Qué parte del total entró como anticipo, en porcentaje. */
function anticipoDe(pagado: string, total: string): string {
  return Number(total) > 0 ? ((Number(pagado) / Number(total)) * 100).toFixed(1) : '100.0'
}

const nombreDe = (v: { marca: string | null; modelo: string | null; anio: number | null }) =>
  [v.marca, v.modelo, v.anio].filter(Boolean).join(' ') || 'Sin marca cargada'

/**
 * La venta de una unidad. El borrador se guarda entero; confirmarla deja la unidad vendida y
 * cierra sus reservas. Ver `docs/tecnicos/ventas-de-unidades.md`, paso 3.
 */
@Injectable()
export class ServicioVentas {
  constructor(@Inject(DatosDelTenant) private readonly datos: DatosDelTenant) {}

  config() {
    return this.datos.transaccion((tx) => this.leerConfig(tx))
  }

  guardarConfig(c: ConfigVentas, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const valores = {
        descuentoMaximo: c.descuentoMaximo === null ? null : String(c.descuentoMaximo),
        exigeSaldoCero: c.exigeSaldoCero,
        actualizadoEn: new Date(),
        actualizadoPor: sesion.usuarioId,
      }
      const [fila] = await tx
        .insert(ventasConfig)
        .values({ tenantId: sesion.tenantId, ...valores })
        .onConflictDoUpdate({ target: ventasConfig.tenantId, set: valores })
        .returning({ id: ventasConfig.id })
      await auditar(tx, sesion, {
        tabla: 'ventas_config',
        registroId: fila?.id as string,
        accion: 'modificacion',
        despues: { texto: 'Cambió cómo trabaja las ventas' },
        ip,
      })
      return c
    })
  }

  configFinanciacion() {
    return this.datos.transaccion((tx) => this.leerConfigFinanciacion(tx))
  }

  guardarConfigFinanciacion(c: ConfigFinanciacion, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const valores = {
        sistema: c.sistema,
        tasaAnual: textoONull(c.tasaAnual),
        cuotasMaximas: c.cuotasMaximas,
        frecuencia: c.frecuencia,
        anticipoMinimo: textoONull(c.anticipoMinimo),
        punitorioDiario: textoONull(c.punitorioDiario),
        diasGracia: c.diasGracia,
        documento: c.documento,
        actualizadoEn: new Date(),
        actualizadoPor: sesion.usuarioId,
      }
      const [fila] = await tx
        .insert(financiacionConfig)
        .values({ tenantId: sesion.tenantId, ...valores })
        .onConflictDoUpdate({ target: financiacionConfig.tenantId, set: valores })
        .returning({ id: financiacionConfig.id })
      await auditar(tx, sesion, {
        tabla: 'financiacion_config',
        registroId: fila?.id as string,
        accion: 'modificacion',
        despues: { texto: 'Cambió cómo financia' },
        ip,
      })
      return c
    })
  }

  listar(filtro: {
    pagina: number
    porPagina: number
    estado: Estado | 'vivas' | 'todas'
    buscar?: string | undefined
  }) {
    return this.datos.transaccion(async (tx) => {
      const texto = filtro.buscar?.trim()
      const compacto = texto?.toUpperCase().replace(/[\s-]/g, '')
      const donde = and(
        filtro.estado === 'todas'
          ? undefined
          : filtro.estado === 'vivas'
            ? ne(venta.estado, 'anulada')
            : eq(venta.estado, filtro.estado),
        texto
          ? or(
              sql`${venta.numero}::text = ${texto.replace(/^0+/, '')}`,
              ilike(vehiculo.dominio, `%${compacto}%`),
              ilike(vehiculo.chasis, `%${compacto}%`),
              ilike(entidadComercial.razonSocial, `%${texto}%`),
            )
          : undefined,
      )
      const base = () =>
        tx
          .select({ id: venta.id })
          .from(venta)
          .innerJoin(unidad, eq(unidad.id, venta.unidadId))
          .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
          .innerJoin(entidadComercial, eq(entidadComercial.id, venta.clienteId))
          .where(donde)
      const [total] = await tx.select({ n: count() }).from(base().as('filtradas'))
      const filas = await base()
        .orderBy(desc(venta.numero))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina)
      const datos = []
      for (const f of filas) datos.push(await this.resumen(tx, f.id))
      return { total: total?.n ?? 0, datos }
    })
  }

  ficha(id: string) {
    return this.datos.transaccion((tx) => this.armar(tx, id))
  }

  crear(d: { unidadId: string; clienteId: string }, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [u] = await tx.select().from(unidad).where(eq(unidad.id, d.unidadId)).for('update')
      if (!u || !['disponible', 'reservada'].includes(u.estado)) {
        throw new ErrorVentas('UNIDAD_NO_DISPONIBLE')
      }
      const [viva] = await tx
        .select({ id: venta.id })
        .from(venta)
        .where(and(eq(venta.unidadId, d.unidadId), ne(venta.estado, 'anulada')))
      if (viva) throw new ErrorVentas('UNIDAD_NO_DISPONIBLE')
      await this.controlarCliente(tx, d.clienteId)

      const [sec] = await tx
        .insert(ventaSecuencia)
        .values({ tenantId: sesion.tenantId, ultimo: 1 })
        .onConflictDoUpdate({
          target: ventaSecuencia.tenantId,
          set: { ultimo: sql`${ventaSecuencia.ultimo} + 1` },
        })
        .returning({ numero: ventaSecuencia.ultimo })

      const [creada] = await tx
        .insert(venta)
        .values({
          tenantId: sesion.tenantId,
          numero: sec?.numero as number,
          unidadId: d.unidadId,
          clienteId: d.clienteId,
          vendedorId: sesion.usuarioId,
          sucursalId: sesion.sucursalId,
          precio: u.precio ?? '0',
          moneda: u.moneda,
        })
        .returning({ id: venta.id, numero: venta.numero })
      const id = creada?.id as string

      // La seña de su propia reserva ya está pagada: entra como primer pago.
      const [suReserva] = await tx
        .select()
        .from(unidadReserva)
        .where(
          and(
            eq(unidadReserva.unidadId, d.unidadId),
            eq(unidadReserva.clienteId, d.clienteId),
            eq(unidadReserva.estado, 'activa'),
          ),
        )
      if (suReserva?.sena && Number(suReserva.sena) > 0) {
        await tx.insert(ventaPago).values({
          tenantId: sesion.tenantId,
          ventaId: id,
          orden: 1,
          medio: 'sena',
          importe: suReserva.sena,
          moneda: suReserva.moneda,
          detalle: 'Seña de la reserva',
          reservaId: suReserva.id,
        })
      }
      await this.auditar(tx, sesion, id, 'alta', `Empezó la venta ${creada?.numero}`, ip)
      return this.armar(tx, id)
    })
  }

  guardar(
    id: string,
    d: {
      clienteId: string
      precio: string
      moneda: MonedaUnidad
      observaciones: string | null
      conceptos: ConceptoEntrada[]
      pagos: PagoEntrada[]
      plan?: PlanEntrada | null | undefined
    },
    ip?: string,
  ) {
    return this.enBorrador(id, async (tx, sesion, v) => {
      await this.controlarCliente(tx, d.clienteId)
      if (d.plan) await this.controlarPlan(tx, d.plan)
      const usados = d.pagos.flatMap((p) => (p.unidadUsadaId ? [p.unidadUsadaId] : []))
      if (usados.length) {
        const hallados = await tx
          .select({ id: unidad.id })
          .from(unidad)
          .where(
            and(inArray(unidad.id, usados), inArray(unidad.estado, ['disponible', 'reservada'])),
          )
        if (hallados.length !== new Set(usados).size || usados.includes(v.unidadId)) {
          throw new ErrorVentas('DATO_INVALIDO')
        }
      }
      const reservas = d.pagos.flatMap((p) => (p.reservaId ? [p.reservaId] : []))
      if (reservas.length) {
        const halladas = await tx
          .select({ id: unidadReserva.id })
          .from(unidadReserva)
          .where(and(inArray(unidadReserva.id, reservas), eq(unidadReserva.unidadId, v.unidadId)))
        if (halladas.length !== new Set(reservas).size) throw new ErrorVentas('DATO_INVALIDO')
      }

      await tx
        .update(venta)
        .set({
          clienteId: d.clienteId,
          precio: d.precio,
          moneda: d.moneda,
          observaciones: d.observaciones,
          actualizadoEn: new Date(),
        })
        .where(eq(venta.id, id))
      await tx.delete(ventaConcepto).where(eq(ventaConcepto.ventaId, id))
      await tx.delete(ventaPago).where(eq(ventaPago.ventaId, id))
      await tx.delete(ventaPlan).where(eq(ventaPlan.ventaId, id))
      if (d.conceptos.length) {
        await tx.insert(ventaConcepto).values(
          d.conceptos.map((c, n) => ({
            tenantId: sesion.tenantId,
            ventaId: id,
            orden: n + 1,
            tipo: c.tipo,
            descripcion: c.descripcion,
            // El porcentaje es del precio, y en su moneda.
            ...(c.porcentaje
              ? {
                  importe: importeDePorcentaje(d.precio, c.porcentaje),
                  moneda: d.moneda,
                  cotizacion: null,
                  porcentaje: c.porcentaje,
                }
              : {
                  importe: c.importe as string,
                  moneda: c.moneda,
                  cotizacion: c.cotizacion ?? null,
                }),
          })),
        )
      }
      if (d.pagos.length) {
        await tx.insert(ventaPago).values(
          d.pagos.map((p, n) => ({
            tenantId: sesion.tenantId,
            ventaId: id,
            orden: n + 1,
            medio: p.medio,
            importe: p.importe,
            moneda: p.moneda,
            cotizacion: p.cotizacion ?? null,
            detalle: p.detalle,
            entidad: p.entidad,
            cuotas: p.cuotas ?? null,
            unidadUsadaId: p.unidadUsadaId ?? null,
            reservaId: p.reservaId ?? null,
          })),
        )
      }
      if (d.plan) {
        await tx.insert(ventaPlan).values({
          tenantId: sesion.tenantId,
          ventaId: id,
          capital: d.plan.capital,
          sistema: d.plan.sistema,
          tasaAnual: d.plan.tasaAnual ?? null,
          importeCuota: d.plan.importeCuota ?? null,
          cuotas: d.plan.cuotas,
          frecuencia: d.plan.frecuencia,
          primerVencimiento: d.plan.primerVencimiento,
          documento: d.plan.documento,
        })
        // Con los conceptos y los pagos ya guardados: no se financia más de lo que falta.
        const [guardada] = await tx.select().from(venta).where(eq(venta.id, id))
        const t = await this.totales(tx, guardada as typeof venta.$inferSelect, false)
        if (Number(t.saldo) < 0) {
          throw new ErrorVentas('PLAN_INVALIDO', {
            motivo: `Se financia más de lo que falta pagar: el resto es ${(
              Number(t.saldo) + Number(d.plan.capital)
            ).toFixed(2)}`,
          })
        }
      }
      await this.auditar(tx, sesion, id, 'modificacion', `Guardó la venta ${v.numero}`, ip)
    })
  }

  confirmar(id: string, autorizacion: string | null | undefined, ip?: string) {
    return this.enBorrador(id, async (tx, sesion, v) => {
      const [u] = await tx.select().from(unidad).where(eq(unidad.id, v.unidadId)).for('update')
      if (!u || !['disponible', 'reservada'].includes(u.estado)) {
        throw new ErrorVentas('UNIDAD_NO_DISPONIBLE')
      }
      const ajenas = await tx
        .select({ nombre: entidadComercial.razonSocial })
        .from(unidadReserva)
        .innerJoin(entidadComercial, eq(entidadComercial.id, unidadReserva.clienteId))
        .where(
          and(
            eq(unidadReserva.unidadId, v.unidadId),
            eq(unidadReserva.estado, 'activa'),
            ne(unidadReserva.clienteId, v.clienteId),
          ),
        )

      const config = await this.leerConfig(tx)
      const t = await this.totales(tx, v, false)
      if (config.exigeSaldoCero && Number(t.saldo) > 0) {
        throw new ErrorVentas('SALDO_PENDIENTE', { saldo: t.saldo })
      }
      const pasa =
        config.descuentoMaximo !== null && Number(t.descuentoPorcentaje) > config.descuentoMaximo
      const puedeAutorizar = contextoDelPedido().habilidades.can('autorizar', 'Venta')
      if (pasa && !autorizacion) {
        throw new ErrorVentas('REQUIERE_AUTORIZACION', {
          descuento: t.descuentoPorcentaje,
          maximo: config.descuentoMaximo,
        })
      }
      if (pasa && !puedeAutorizar) throw new ErrorVentas('SIN_AUTORIZACION')
      // El plan se vuelve a mirar: entre el borrador y hoy pudo pasar el vencimiento, o
      // apagarse el módulo.
      const fin = t.plan ? await this.leerConfigFinanciacion(tx) : null
      if (t.plan && fin) {
        await this.controlarPlan(tx, {
          ...planDe(t.plan),
          documento: t.plan.documento as DocumentoCredito,
        })
        const anticipo = anticipoDe(t.pagado, t.total)
        if (fin.anticipoMinimo !== null && Number(anticipo) < fin.anticipoMinimo) {
          if (!autorizacion) {
            throw new ErrorVentas('ANTICIPO_BAJO', { anticipo, minimo: fin.anticipoMinimo })
          }
          if (!puedeAutorizar) throw new ErrorVentas('SIN_AUTORIZACION')
        }
      }
      // Vender una unidad reservada para otro es pasar esa reserva por encima: es lo mismo.
      if (ajenas.length && !autorizacion) {
        throw new ErrorVentas('RESERVADA_PARA_OTRO', { cliente: ajenas[0]?.nombre })
      }
      if (ajenas.length && !contextoDelPedido().habilidades.can('autorizar', 'Unidad')) {
        throw new ErrorVentas('SIN_AUTORIZACION')
      }

      const [comprador] = await tx
        .select({ nombre: entidadComercial.razonSocial })
        .from(entidadComercial)
        .where(eq(entidadComercial.id, v.clienteId))
      const ahora = new Date()
      await tx
        .update(unidadReserva)
        .set({ estado: 'convertida', cerradaEn: ahora, cerradaPor: sesion.usuarioId })
        .where(
          and(
            eq(unidadReserva.unidadId, v.unidadId),
            eq(unidadReserva.estado, 'activa'),
            eq(unidadReserva.clienteId, v.clienteId),
          ),
        )
      await tx
        .update(unidadReserva)
        .set({
          estado: 'liberada',
          cierreMotivo: `Se vendió a ${comprador?.nombre}${autorizacion ? `: ${autorizacion}` : ''}`,
          cerradaEn: ahora,
          cerradaPor: sesion.usuarioId,
        })
        .where(and(eq(unidadReserva.unidadId, v.unidadId), eq(unidadReserva.estado, 'activa')))
      await tx
        .update(unidad)
        .set({ estado: 'vendida', actualizadoEn: ahora })
        .where(eq(unidad.id, v.unidadId))
      if (t.plan && fin) {
        // Lo pactado queda en el crédito: cambiar la configuración mañana no lo toca.
        await tx
          .update(ventaPlan)
          .set({ punitorioDiario: textoONull(fin.punitorioDiario), diasGracia: fin.diasGracia })
          .where(eq(ventaPlan.id, t.plan.id))
        await tx.insert(ventaCuota).values(
          calcularCuotas(planDe(t.plan)).map((q) => ({
            tenantId: sesion.tenantId,
            ventaId: id,
            ...q,
          })),
        )
      }
      await tx
        .update(venta)
        .set({
          estado: 'confirmada',
          confirmadaEn: ahora,
          ...(autorizacion
            ? { autorizacionMotivo: autorizacion, autorizadaPor: sesion.usuarioId }
            : {}),
          actualizadoEn: ahora,
        })
        .where(eq(venta.id, id))
      await this.movimiento(
        tx,
        sesion,
        v.unidadId,
        'venta',
        `Vendida a ${comprador?.nombre}, venta ${v.numero}`,
      )
      await this.auditar(tx, sesion, id, 'modificacion', `Confirmó la venta ${v.numero}`, ip)
    })
  }

  anular(id: string, motivo: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [v] = await tx.select().from(venta).where(eq(venta.id, id)).for('update')
      if (!v) throw new ErrorVentas('NO_ENCONTRADA')
      if (v.estado === 'anulada') throw new ErrorVentas('ESTADO_INVALIDO')
      const [cobrado] = await tx
        .select({ id: cobro.id })
        .from(cobro)
        .where(and(eq(cobro.ventaId, id), eq(cobro.estado, 'vigente')))
        .limit(1)
      if (cobrado) throw new ErrorVentas('CON_COBROS')
      const ahora = new Date()
      if (v.estado === 'confirmada') {
        await tx
          .update(unidad)
          .set({ estado: 'disponible', actualizadoEn: ahora })
          .where(and(eq(unidad.id, v.unidadId), eq(unidad.estado, 'vendida')))
        await this.movimiento(
          tx,
          sesion,
          v.unidadId,
          'venta',
          `Se anuló la venta ${v.numero}: vuelve al stock. ${motivo}`,
        )
      }
      await tx
        .update(venta)
        .set({
          estado: 'anulada',
          anulacionMotivo: motivo,
          anuladaEn: ahora,
          anuladaPor: sesion.usuarioId,
          actualizadoEn: ahora,
        })
        .where(eq(venta.id, id))
      await this.auditar(tx, sesion, id, 'baja', `Anuló la venta ${v.numero}: ${motivo}`, ip)
      return this.armar(tx, id)
    })
  }

  private enBorrador(
    id: string,
    hacer: (tx: Db, sesion: Sesion, v: typeof venta.$inferSelect) => Promise<void>,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [v] = await tx.select().from(venta).where(eq(venta.id, id)).for('update')
      if (!v) throw new ErrorVentas('NO_ENCONTRADA')
      if (v.estado !== 'borrador') throw new ErrorVentas('ESTADO_INVALIDO')
      await hacer(tx, sesion, v)
      return this.armar(tx, id)
    })
  }

  private async controlarCliente(tx: Db, id: string) {
    const [c] = await tx.select({ id: cliente.id }).from(cliente).where(eq(cliente.id, id))
    if (!c) throw new ErrorVentas('DATO_INVALIDO')
  }

  /** Que la concesionaria financie, y que el plan se pueda armar con sus reglas. */
  private async controlarPlan(tx: Db, plan: PlanEntrada) {
    const invalido = (motivo: string) => new ErrorVentas('PLAN_INVALIDO', { motivo })
    if (!(await modulosVigentes(tx)).includes('financiacion')) {
      throw invalido('Esta concesionaria no tiene la financiación propia')
    }
    const config = await this.leerConfigFinanciacion(tx)
    const problema = problemaDelPlan({
      ...plan,
      tasaAnual: plan.tasaAnual ?? null,
      importeCuota: plan.importeCuota ?? null,
    })
    if (problema) throw invalido(problema)
    if (plan.cuotas > config.cuotasMaximas) {
      throw invalido(`Esta concesionaria financia hasta ${config.cuotasMaximas} cuotas`)
    }
    if (plan.primerVencimiento < hoyEnArgentina()) {
      throw invalido('El primer vencimiento ya pasó')
    }
  }

  private async leerConfigFinanciacion(tx: Db): Promise<ConfigFinanciacion> {
    const [c] = await tx.select().from(financiacionConfig)
    return c
      ? {
          sistema: c.sistema as SistemaCuotas,
          tasaAnual: numeroONull(c.tasaAnual),
          cuotasMaximas: c.cuotasMaximas,
          frecuencia: c.frecuencia as FrecuenciaCuotas,
          anticipoMinimo: numeroONull(c.anticipoMinimo),
          punitorioDiario: numeroONull(c.punitorioDiario),
          diasGracia: c.diasGracia,
          documento: c.documento as DocumentoCredito,
        }
      : { ...CONFIG_FINANCIACION_POR_OMISION }
  }

  private async leerConfig(tx: Db): Promise<ConfigVentas> {
    const [c] = await tx.select().from(ventasConfig)
    return c
      ? {
          descuentoMaximo: c.descuentoMaximo === null ? null : Number(c.descuentoMaximo),
          exigeSaldoCero: c.exigeSaldoCero,
        }
      : { ...CONFIG_VENTAS_POR_OMISION }
  }

  private async movimiento(
    tx: Db,
    sesion: Sesion,
    unidadId: string,
    tipo: 'venta',
    detalle: string,
  ) {
    await tx.insert(unidadMovimiento).values({
      tenantId: sesion.tenantId,
      unidadId,
      tipo,
      detalle,
      creadoPor: sesion.usuarioId,
    })
  }

  private auditar(
    tx: Db,
    sesion: Sesion,
    id: string,
    accion: 'alta' | 'modificacion' | 'baja',
    texto: string,
    ip?: string,
  ) {
    return auditar(tx, sesion, { tabla: 'venta', registroId: id, accion, despues: { texto }, ip })
  }

  /** Lo que costó la unidad, para quien puede verlo y si está en la misma moneda. */
  private async costoUnidad(tx: Db, v: typeof venta.$inferSelect): Promise<string | null> {
    if (!contextoDelPedido().habilidades.can('ver', 'CostoUnidad')) return null
    const [u] = await tx
      .select({ moneda: unidad.moneda })
      .from(unidad)
      .where(eq(unidad.id, v.unidadId))
    if (!u || u.moneda !== v.moneda) return null
    const conceptos = await tx
      .select()
      .from(unidadConcepto)
      .where(and(eq(unidadConcepto.unidadId, v.unidadId), isNull(unidadConcepto.anuladoEn)))
    return totalesDeUnidad(
      conceptos.map((c) => ({
        tipo: c.tipo as 'compra' | 'gasto' | 'bonificacion',
        importe: c.importe,
        moneda: c.moneda as MonedaUnidad,
        cotizacion: c.cotizacion,
      })),
      u.moneda as MonedaUnidad,
      null,
    ).costo
  }

  private async totales(tx: Db, v: typeof venta.$inferSelect, conRentabilidad: boolean) {
    const conceptos = await tx
      .select()
      .from(ventaConcepto)
      .where(eq(ventaConcepto.ventaId, v.id))
      .orderBy(asc(ventaConcepto.orden))
    const pagos = await tx
      .select()
      .from(ventaPago)
      .where(eq(ventaPago.ventaId, v.id))
      .orderBy(asc(ventaPago.orden))
    const [plan] = await tx.select().from(ventaPlan).where(eq(ventaPlan.ventaId, v.id))
    return {
      conceptos,
      pagos,
      plan: plan ?? null,
      ...totalesDeVenta({
        precio: v.precio,
        moneda: v.moneda as MonedaUnidad,
        conceptos: conceptos.map((c) => ({
          tipo: c.tipo as TipoConceptoVenta,
          importe: c.importe,
          moneda: c.moneda as MonedaUnidad,
          cotizacion: c.cotizacion,
        })),
        pagos: pagos.map((p) => ({
          importe: p.importe,
          moneda: p.moneda as MonedaUnidad,
          cotizacion: p.cotizacion,
        })),
        costoUnidad: conRentabilidad ? await this.costoUnidad(tx, v) : null,
        financiado: plan?.capital ?? null,
      }),
    }
  }

  /**
   * El plan como se muestra: en el borrador, las cuotas calculadas y la mora que dice hoy la
   * configuración; confirmada, las cuotas generadas y lo que se pactó.
   */
  private async planDeFicha(
    tx: Db,
    v: typeof venta.$inferSelect,
    p: typeof ventaPlan.$inferSelect,
  ): Promise<NonNullable<FichaVenta['plan']>> {
    const borrador = v.estado === 'borrador'
    const guardadas = borrador
      ? []
      : await tx
          .select({
            numero: ventaCuota.numero,
            vencimiento: ventaCuota.vencimiento,
            capital: ventaCuota.capital,
            interes: ventaCuota.interes,
            importe: ventaCuota.importe,
          })
          .from(ventaCuota)
          .where(eq(ventaCuota.ventaId, v.id))
          .orderBy(asc(ventaCuota.numero))
    // Un borrador viejo puede no cerrar con las reglas de hoy: se muestra sin cuotas.
    const detalle = borrador
      ? problemaDelPlan(planDe(p))
        ? []
        : calcularCuotas(planDe(p))
      : guardadas.length
        ? guardadas
        : []
    const mora = borrador ? await this.leerConfigFinanciacion(tx) : null
    const suma = (k: 'interes' | 'importe') =>
      detalle.reduce((acc, q) => acc + Math.round(Number(q[k]) * 100), 0) / 100
    return {
      capital: p.capital,
      sistema: p.sistema as SistemaCuotas,
      tasaAnual: p.tasaAnual,
      importeCuota: p.importeCuota,
      cuotas: p.cuotas,
      frecuencia: p.frecuencia as FrecuenciaCuotas,
      primerVencimiento: p.primerVencimiento,
      documento: p.documento as DocumentoCredito,
      punitorioDiario: mora ? textoONull(mora.punitorioDiario) : p.punitorioDiario,
      diasGracia: mora ? mora.diasGracia : p.diasGracia,
      detalle,
      interesTotal: suma('interes').toFixed(2),
      totalCuotas: suma('importe').toFixed(2),
      tasaEfectivaAnual: detalle.length
        ? tasaEfectivaAnual(p.capital, detalle, p.frecuencia as FrecuenciaCuotas)
        : null,
    }
  }

  private async resumen(tx: Db, id: string): Promise<ResumenVenta> {
    return (await this.armar(tx, id, false)).resumen
  }

  private async armar(tx: Db, id: string): Promise<FichaVenta>
  private async armar(tx: Db, id: string, completa: false): Promise<{ resumen: ResumenVenta }>
  private async armar(
    tx: Db,
    id: string,
    completa = true,
  ): Promise<FichaVenta | { resumen: ResumenVenta }> {
    const [f] = await tx
      .select({
        v: venta,
        dominio: vehiculo.dominio,
        chasis: vehiculo.chasis,
        anio: vehiculo.anio,
        marca: marca.nombre,
        modelo: modelo.nombre,
        cliente: entidadComercial.razonSocial,
        sucursal: sucursal.nombre,
        vendedor: sql<string | null>`${usuario.nombre} || ' ' || ${usuario.apellido}`,
      })
      .from(venta)
      .innerJoin(unidad, eq(unidad.id, venta.unidadId))
      .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
      .innerJoin(entidadComercial, eq(entidadComercial.id, venta.clienteId))
      .innerJoin(sucursal, eq(sucursal.id, venta.sucursalId))
      .leftJoin(modelo, eq(modelo.id, vehiculo.modeloId))
      .leftJoin(marca, eq(marca.id, modelo.marcaId))
      .leftJoin(usuario, eq(usuario.id, venta.vendedorId))
      .where(eq(venta.id, id))
    if (!f) throw new ErrorVentas('NO_ENCONTRADA')
    const { v } = f
    const t = await this.totales(tx, v, completa)
    const resumen: ResumenVenta = {
      id: v.id,
      numero: v.numero,
      estado: v.estado as Estado,
      unidad: {
        id: v.unidadId,
        nombre: nombreDe(f),
        dominio: f.dominio,
        chasis: f.chasis,
      },
      cliente: { id: v.clienteId, nombre: f.cliente },
      vendedor: f.vendedor,
      sucursal: f.sucursal,
      fecha: v.fecha,
      moneda: v.moneda as MonedaUnidad,
      total: t.total,
      saldo: t.saldo,
    }
    if (!completa) return { resumen }

    const usadosIds = t.pagos.flatMap((p) => (p.unidadUsadaId ? [p.unidadUsadaId] : []))
    const usados = usadosIds.length
      ? await tx
          .select({
            id: unidad.id,
            anio: vehiculo.anio,
            marca: marca.nombre,
            modelo: modelo.nombre,
            dominio: vehiculo.dominio,
          })
          .from(unidad)
          .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
          .leftJoin(modelo, eq(modelo.id, vehiculo.modeloId))
          .leftJoin(marca, eq(marca.id, modelo.marcaId))
          .where(inArray(unidad.id, usadosIds))
      : []
    const config = await this.leerConfig(tx)
    const plan = t.plan ? await this.planDeFicha(tx, v, t.plan) : null
    const fin = t.plan && v.estado === 'borrador' ? await this.leerConfigFinanciacion(tx) : null
    const anticipoBajo =
      fin?.anticipoMinimo != null && Number(anticipoDe(t.pagado, t.total)) < fin.anticipoMinimo

    return {
      ...resumen,
      precio: v.precio,
      observaciones: v.observaciones,
      conceptos: t.conceptos.map((c) => ({
        tipo: c.tipo as TipoConceptoVenta,
        descripcion: c.descripcion,
        importe: c.importe,
        moneda: c.moneda as MonedaUnidad,
        cotizacion: c.cotizacion,
        porcentaje: c.porcentaje,
      })),
      pagos: t.pagos.map((p) => {
        const usado = usados.find((x) => x.id === p.unidadUsadaId)
        return {
          medio: p.medio as MedioPagoVenta,
          importe: p.importe,
          moneda: p.moneda as MonedaUnidad,
          cotizacion: p.cotizacion,
          detalle: p.detalle,
          entidad: p.entidad,
          cuotas: p.cuotas,
          unidadUsada: usado
            ? {
                id: usado.id,
                nombre: `${nombreDe(usado)}${usado.dominio ? ` · ${usado.dominio}` : ''}`,
              }
            : null,
          reservaId: p.reservaId,
        }
      }),
      totales: {
        precio: t.precio,
        gastosCliente: t.gastosCliente,
        descuentos: t.descuentos,
        total: t.total,
        pagado: t.pagado,
        financiado: t.financiado,
        saldo: t.saldo,
        descuentoPorcentaje: t.descuentoPorcentaje,
        sinConvertir: t.sinConvertir,
        rentabilidad: t.rentabilidad,
      },
      plan,
      requiereAutorizacion:
        v.estado === 'borrador' &&
        (anticipoBajo ||
          (config.descuentoMaximo !== null &&
            Number(t.descuentoPorcentaje) > config.descuentoMaximo)),
      autorizacionMotivo: v.autorizacionMotivo,
      anulacionMotivo: v.anulacionMotivo,
    }
  }
}

const c = contrato.ventas

function traducir(e: unknown, errors: object): never {
  if (e instanceof ErrorVentas) {
    const crear = (errors as Record<string, ((o?: object) => Error) | undefined>)[e.codigo]
    if (crear) throw crear(e.datos ? { data: e.datos } : undefined)
  }
  throw e
}

@Controller()
export class ControladorVentas {
  constructor(@Inject(ServicioVentas) private readonly servicio: ServicioVentas) {}

  @Operacion(c.config)
  config() {
    return implement(c.config).handler(() => this.servicio.config())
  }

  @Operacion(c.guardarConfig)
  guardarConfig(@Req() pedido: FastifyRequest) {
    return implement(c.guardarConfig).handler(({ input }) =>
      this.servicio.guardarConfig(input, pedido.ip),
    )
  }

  @Operacion(c.configFinanciacion)
  configFinanciacion() {
    return implement(c.configFinanciacion).handler(() => this.servicio.configFinanciacion())
  }

  @Operacion(c.guardarConfigFinanciacion)
  guardarConfigFinanciacion(@Req() pedido: FastifyRequest) {
    return implement(c.guardarConfigFinanciacion).handler(({ input }) =>
      this.servicio.guardarConfigFinanciacion(input, pedido.ip),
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
    return implement(c.guardar).handler(({ input, errors }) =>
      this.servicio.guardar(input.id, input, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.confirmar)
  confirmar(@Req() pedido: FastifyRequest) {
    return implement(c.confirmar).handler(({ input, errors }) =>
      this.servicio
        .confirmar(input.id, input.autorizacion, pedido.ip)
        .catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.anular)
  anular(@Req() pedido: FastifyRequest) {
    return implement(c.anular).handler(({ input, errors }) =>
      this.servicio.anular(input.id, input.motivo, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }
}
