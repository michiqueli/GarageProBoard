import {
  type configComisiones,
  contrato,
  type liquidacionFicha,
  type liquidacionResumen,
} from '@gpb/contracts'
import {
  type BaseComision,
  comisionDe,
  type DevengoComision,
  type EstadoLiquidacion,
  type MonedaUnidad,
  type ReglaComision,
  reglaQueAplica,
  type TipoConceptoVenta,
  totalesDeUnidad,
  totalesDeVenta,
  totalesPorMoneda,
} from '@gpb/core'
import { and, asc, type Db, desc, eq, inArray, isNull, ne, sql } from '@gpb/db'
import {
  comisionesConfig,
  comisionRegla,
  liquidacion,
  liquidacionRenglon,
  liquidacionSecuencia,
  marca,
  modelo,
  unidad,
  unidadConcepto,
  usuario,
  vehiculo,
  venta,
  ventaConcepto,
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

type Config = z.infer<typeof configComisiones>
type Ficha = z.infer<typeof liquidacionFicha>
type Resumen = z.infer<typeof liquidacionResumen>

class ErrorComisiones extends Error {
  constructor(
    readonly codigo: string,
    readonly datos?: Record<string, unknown>,
  ) {
    super(codigo)
  }
}

const DEVENGO_POR_OMISION: DevengoComision = 'entregada'
const ZONA = 'America/Argentina/Buenos_Aires'

const nombreDe = (v: { marca: string | null; modelo: string | null; anio: number | null }) =>
  [v.marca, v.modelo, v.anio].filter(Boolean).join(' ') || 'Sin marca cargada'

/**
 * El día en que la venta le da comisión al vendedor, como SQL: confirmada, facturada (la factura
 * que vale, sin nota de crédito) o entregada.
 */
function diaDeDevengo(devengo: DevengoComision) {
  if (devengo === 'confirmada')
    return sql<string>`(${venta.confirmadaEn} at time zone ${ZONA})::date`
  if (devengo === 'entregada') return sql<string>`(${venta.entregadaEn} at time zone ${ZONA})::date`
  return sql<string>`(
    select min(f.fecha) from comprobante f
    where f.venta_id = ${venta.id}
      and f.estado in ('emitiendo', 'autorizado', 'incierto')
      and f.comprobante_asociado_id is null
      and not exists (
        select 1 from comprobante nc
        where nc.comprobante_asociado_id = f.id
          and nc.estado in ('emitiendo', 'autorizado', 'incierto')
      )
  )`
}

/** Las ventas que ya están en una liquidación que vale. */
const yaLiquidada = sql`exists (
  select 1 from liquidacion_renglon r
  join liquidacion l on l.id = r.liquidacion_id
  where r.venta_id = ${venta.id} and r.tipo = 'venta' and l.estado <> 'anulada'
)`

/**
 * Las comisiones de los vendedores. La liquidación se arma con lo devengado que todavía no se
 * liquidó; cerrada, guarda cómo salió cada importe. Ver `docs/tecnicos/comisiones.md`.
 */
@Injectable()
export class ServicioComisiones {
  constructor(@Inject(DatosDelTenant) private readonly datos: DatosDelTenant) {}

  config() {
    return this.datos.transaccion((tx) => this.leerConfig(tx))
  }

  guardarConfig(c: Config, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const valores = {
        devengaAl: c.devengaAl,
        actualizadoEn: new Date(),
        actualizadoPor: sesion.usuarioId,
      }
      const [fila] = await tx
        .insert(comisionesConfig)
        .values({ tenantId: sesion.tenantId, ...valores })
        .onConflictDoUpdate({ target: comisionesConfig.tenantId, set: valores })
        .returning({ id: comisionesConfig.id })
      await tx.delete(comisionRegla)
      if (c.reglas.length) {
        await tx.insert(comisionRegla).values(
          c.reglas.map((r, n) => ({
            tenantId: sesion.tenantId,
            orden: n + 1,
            vendedorId: r.vendedorId,
            condicion: r.condicion,
            base: r.base,
            valor: r.valor,
            moneda: r.moneda,
          })),
        )
      }
      await auditar(tx, sesion, {
        tabla: 'comisiones_config',
        registroId: fila?.id as string,
        accion: 'modificacion',
        despues: { texto: `Cambió cómo comisiona: ${c.reglas.length} reglas` },
        ip,
      })
      return this.leerConfig(tx)
    })
  }

  /** Quién vendió, con lo que tiene por liquidar hasta la fecha. */
  vendedores(hasta?: string) {
    return this.datos.transaccion(async (tx) => {
      const dia = hasta ?? hoyEnArgentina()
      const conVentas = await tx
        .selectDistinct({
          id: usuario.id,
          nombre: sql<string>`${usuario.nombre} || ' ' || ${usuario.apellido}`,
        })
        .from(venta)
        .innerJoin(usuario, eq(usuario.id, venta.vendedorId))
        .where(eq(venta.estado, 'confirmada'))
      const borradores = await tx
        .select({ id: liquidacion.id, vendedorId: liquidacion.vendedorId })
        .from(liquidacion)
        .where(eq(liquidacion.estado, 'borrador'))
      const lista = []
      for (const v of conVentas.sort((a, b) => a.nombre.localeCompare(b.nombre))) {
        const renglones = await this.calcular(tx, v.id, dia)
        lista.push({
          ...v,
          pendientes: renglones.filter((r) => r.tipo === 'venta').length,
          totales: totalesPorMoneda(renglones),
          borrador: borradores.find((b) => b.vendedorId === v.id)?.id ?? null,
        })
      }
      return lista
    })
  }

  listar(f: {
    pagina: number
    porPagina: number
    estado: EstadoLiquidacion | 'vivas' | 'todas'
    vendedorId?: string | undefined
  }) {
    return this.datos.transaccion(async (tx) => {
      const filas = await tx
        .select({ id: liquidacion.id })
        .from(liquidacion)
        .where(
          and(
            f.estado === 'todas'
              ? undefined
              : f.estado === 'vivas'
                ? ne(liquidacion.estado, 'anulada')
                : eq(liquidacion.estado, f.estado),
            f.vendedorId ? eq(liquidacion.vendedorId, f.vendedorId) : undefined,
          ),
        )
        .orderBy(desc(liquidacion.numero))
      const desde = (f.pagina - 1) * f.porPagina
      const datos: Resumen[] = []
      for (const x of filas.slice(desde, desde + f.porPagina)) {
        datos.push((await this.armar(tx, x.id)).resumen)
      }
      return { total: filas.length, datos }
    })
  }

  ficha(id: string) {
    return this.datos.transaccion(async (tx) => (await this.armar(tx, id)).ficha)
  }

  preparar(d: { vendedorId: string; hasta: string }, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [borrador] = await tx
        .select({ id: liquidacion.id })
        .from(liquidacion)
        .where(and(eq(liquidacion.vendedorId, d.vendedorId), eq(liquidacion.estado, 'borrador')))
      if (borrador) throw new ErrorComisiones('YA_HAY_BORRADOR', { id: borrador.id })
      const renglones = await this.calcular(tx, d.vendedorId, d.hasta)
      if (!renglones.length) throw new ErrorComisiones('NADA_QUE_LIQUIDAR')
      const [sec] = await tx
        .insert(liquidacionSecuencia)
        .values({ tenantId: sesion.tenantId, ultimo: 1 })
        .onConflictDoUpdate({
          target: liquidacionSecuencia.tenantId,
          set: { ultimo: sql`${liquidacionSecuencia.ultimo} + 1` },
        })
        .returning({ numero: liquidacionSecuencia.ultimo })
      const [l] = await tx
        .insert(liquidacion)
        .values({
          tenantId: sesion.tenantId,
          numero: sec?.numero as number,
          vendedorId: d.vendedorId,
          hasta: d.hasta,
          creadoPor: sesion.usuarioId,
        })
        .returning({ id: liquidacion.id, numero: liquidacion.numero })
      const id = l?.id as string
      await this.insertar(tx, sesion, id, renglones)
      await this.auditar(tx, sesion, id, 'alta', `Preparó la liquidación ${l?.numero}`, ip)
      return (await this.armar(tx, id)).ficha
    })
  }

  recalcular(id: string, ip?: string) {
    return this.enBorrador(id, async (tx, sesion, l) => {
      // Se rehacen las ventas y los reversos; los ajustes a mano se quedan.
      await tx
        .delete(liquidacionRenglon)
        .where(and(eq(liquidacionRenglon.liquidacionId, id), ne(liquidacionRenglon.tipo, 'ajuste')))
      await this.insertar(tx, sesion, id, await this.calcular(tx, l.vendedorId, l.hasta))
      await this.auditar(tx, sesion, id, 'modificacion', `Recalculó la liquidación ${l.numero}`, ip)
    })
  }

  ajustar(id: string, d: { concepto: string; importe: string; moneda: MonedaUnidad }, ip?: string) {
    return this.enBorrador(id, async (tx, sesion, l) => {
      await tx.insert(liquidacionRenglon).values({
        tenantId: sesion.tenantId,
        liquidacionId: id,
        tipo: 'ajuste',
        concepto: d.concepto,
        importe: new Decimal(d.importe).toFixed(2),
        moneda: d.moneda,
        creadoPor: sesion.usuarioId,
      })
      await this.auditar(
        tx,
        sesion,
        id,
        'modificacion',
        `Ajustó la liquidación ${l.numero} en ${d.importe}: ${d.concepto}`,
        ip,
      )
    })
  }

  quitarAjuste(id: string, renglonId: string, ip?: string) {
    return this.enBorrador(id, async (tx, sesion, l) => {
      const [r] = await tx
        .delete(liquidacionRenglon)
        .where(
          and(
            eq(liquidacionRenglon.id, renglonId),
            eq(liquidacionRenglon.liquidacionId, id),
            eq(liquidacionRenglon.tipo, 'ajuste'),
          ),
        )
        .returning({ concepto: liquidacionRenglon.concepto })
      if (!r) throw new ErrorComisiones('NO_ENCONTRADA')
      await this.auditar(
        tx,
        sesion,
        id,
        'modificacion',
        `Quitó un ajuste de la liquidación ${l.numero}: ${r.concepto}`,
        ip,
      )
    })
  }

  cerrar(id: string, observaciones: string | null | undefined, ip?: string) {
    return this.enBorrador(id, async (tx, sesion, l) => {
      await tx
        .update(liquidacion)
        .set({
          estado: 'cerrada',
          observaciones: observaciones || null,
          cerradaEn: new Date(),
          cerradaPor: sesion.usuarioId,
          actualizadoEn: new Date(),
        })
        .where(eq(liquidacion.id, id))
      await this.auditar(tx, sesion, id, 'modificacion', `Cerró la liquidación ${l.numero}`, ip)
    })
  }

  pagar(id: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const l = await this.bloquear(tx, id)
      if (l.estado !== 'cerrada') throw new ErrorComisiones('NO_CERRADA')
      await tx
        .update(liquidacion)
        .set({
          estado: 'pagada',
          pagadaEn: new Date(),
          pagadaPor: sesion.usuarioId,
          actualizadoEn: new Date(),
        })
        .where(eq(liquidacion.id, id))
      await this.auditar(tx, sesion, id, 'modificacion', `Pagó la liquidación ${l.numero}`, ip)
      return (await this.armar(tx, id)).ficha
    })
  }

  anular(id: string, motivo: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const l = await this.bloquear(tx, id)
      if (l.estado === 'pagada') throw new ErrorComisiones('PAGADA')
      if (l.estado === 'anulada') throw new ErrorComisiones('NO_ENCONTRADA')
      await tx
        .update(liquidacion)
        .set({ estado: 'anulada', anulacionMotivo: motivo, actualizadoEn: new Date() })
        .where(eq(liquidacion.id, id))
      await this.auditar(tx, sesion, id, 'baja', `Anuló la liquidación ${l.numero}: ${motivo}`, ip)
      return (await this.armar(tx, id)).ficha
    })
  }

  // ── el cálculo ──────────────────────────────────────────────────────────────

  /**
   * Lo que le corresponde al vendedor hasta la fecha: la comisión de cada venta devengada que
   * todavía no se liquidó, y el reverso de lo liquidado que después se anuló.
   */
  private async calcular(tx: Db, vendedorId: string, hasta: string): Promise<RenglonNuevo[]> {
    const config = await this.leerConfig(tx)
    const dia = diaDeDevengo(config.devengaAl)
    const ventas = await tx
      .select({
        v: venta,
        condicion: unidad.condicion,
        unidadMoneda: unidad.moneda,
        anio: vehiculo.anio,
        marca: marca.nombre,
        modelo: modelo.nombre,
        dominio: vehiculo.dominio,
      })
      .from(venta)
      .innerJoin(unidad, eq(unidad.id, venta.unidadId))
      .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
      .leftJoin(modelo, eq(modelo.id, vehiculo.modeloId))
      .leftJoin(marca, eq(marca.id, modelo.marcaId))
      .where(
        and(
          eq(venta.vendedorId, vendedorId),
          eq(venta.estado, 'confirmada'),
          sql`${dia} <= ${hasta}`,
          sql`not ${yaLiquidada}`,
        ),
      )
      .orderBy(asc(venta.numero))

    const renglones: RenglonNuevo[] = []
    for (const f of ventas) {
      const concepto = `Venta ${String(f.v.numero).padStart(6, '0')} · ${nombreDe(f)}${f.dominio ? ` · ${f.dominio}` : ''}`
      const regla = reglaQueAplica(config.reglas, vendedorId, f.condicion as '0km' | 'usado')
      if (!regla) {
        renglones.push({
          tipo: 'venta',
          ventaId: f.v.id,
          concepto,
          base: null,
          aviso: 'Ninguna regla de comisión le corresponde: revisá la configuración',
          importe: '0.00',
          moneda: f.v.moneda as MonedaUnidad,
        })
        continue
      }
      const r = await this.resultado(tx, f.v, f.unidadMoneda as MonedaUnidad, regla.base)
      const c = comisionDe(regla, { ...r, moneda: f.v.moneda as MonedaUnidad })
      renglones.push({
        tipo: 'venta',
        ventaId: f.v.id,
        concepto,
        base: c.base,
        aviso: c.aviso,
        importe: c.importe,
        moneda: c.moneda,
      })
    }

    // Lo liquidado de una venta que después se anuló vuelve, en negativo.
    const anuladas = await tx
      .select({
        ventaId: liquidacionRenglon.ventaId,
        numero: venta.numero,
        moneda: liquidacionRenglon.moneda,
        importe: sql<string>`sum(${liquidacionRenglon.importe})`,
      })
      .from(liquidacionRenglon)
      .innerJoin(liquidacion, eq(liquidacion.id, liquidacionRenglon.liquidacionId))
      .innerJoin(venta, eq(venta.id, liquidacionRenglon.ventaId))
      .where(
        and(
          eq(liquidacion.vendedorId, vendedorId),
          inArray(liquidacion.estado, ['cerrada', 'pagada']),
          eq(liquidacionRenglon.tipo, 'venta'),
          eq(venta.estado, 'anulada'),
          sql`not exists (
            select 1 from liquidacion_renglon rr
            join liquidacion ll on ll.id = rr.liquidacion_id
            where rr.venta_id = ${liquidacionRenglon.ventaId} and rr.tipo = 'reverso'
              and ll.estado <> 'anulada'
          )`,
        ),
      )
      .groupBy(liquidacionRenglon.ventaId, venta.numero, liquidacionRenglon.moneda)
    for (const a of anuladas) {
      if (!Number(a.importe)) continue
      renglones.push({
        tipo: 'reverso',
        ventaId: a.ventaId as string,
        concepto: `Venta ${String(a.numero).padStart(6, '0')}, anulada después de liquidada`,
        base: null,
        aviso: null,
        importe: new Decimal(a.importe).negated().toFixed(2),
        moneda: a.moneda as MonedaUnidad,
      })
    }
    return renglones
  }

  /** El precio con los descuentos, y lo que deja la venta si se sabe lo que costó la unidad. */
  private async resultado(
    tx: Db,
    v: typeof venta.$inferSelect,
    monedaUnidad: MonedaUnidad,
    base: BaseComision,
  ): Promise<{ precioNeto: string; margen: string | null }> {
    const conceptos = await tx.select().from(ventaConcepto).where(eq(ventaConcepto.ventaId, v.id))
    const pagos = await tx.select().from(ventaPago).where(eq(ventaPago.ventaId, v.id))
    const [plan] = await tx
      .select({ capital: ventaPlan.capital })
      .from(ventaPlan)
      .where(eq(ventaPlan.ventaId, v.id))
    let costoUnidad: string | null = null
    if (base === 'margen' && monedaUnidad === v.moneda) {
      const costos = await tx
        .select()
        .from(unidadConcepto)
        .where(and(eq(unidadConcepto.unidadId, v.unidadId), isNull(unidadConcepto.anuladoEn)))
      if (costos.length) {
        costoUnidad = totalesDeUnidad(
          costos.map((c) => ({
            tipo: c.tipo as 'compra' | 'gasto' | 'bonificacion',
            importe: c.importe,
            moneda: c.moneda as MonedaUnidad,
            cotizacion: c.cotizacion,
          })),
          monedaUnidad,
          null,
        ).costo
      }
    }
    const t = totalesDeVenta({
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
      costoUnidad,
      financiado: plan?.capital ?? null,
    })
    return {
      precioNeto: new Decimal(t.precio).minus(t.descuentos).toFixed(2),
      margen: t.rentabilidad?.margen ?? null,
    }
  }

  // ── lo de adentro ───────────────────────────────────────────────────────────

  private async insertar(tx: Db, sesion: Sesion, id: string, renglones: RenglonNuevo[]) {
    if (!renglones.length) return
    await tx
      .insert(liquidacionRenglon)
      .values(renglones.map((r) => ({ tenantId: sesion.tenantId, liquidacionId: id, ...r })))
  }

  private async leerConfig(
    tx: Db,
  ): Promise<Config & { reglas: Array<ReglaComision & { vendedorId: string | null }> }> {
    const [c] = await tx.select().from(comisionesConfig)
    const reglas = await tx.select().from(comisionRegla).orderBy(asc(comisionRegla.orden))
    return {
      devengaAl: (c?.devengaAl as DevengoComision | undefined) ?? DEVENGO_POR_OMISION,
      reglas: reglas.map((r) => ({
        vendedorId: r.vendedorId,
        condicion: r.condicion as '0km' | 'usado' | null,
        base: r.base as BaseComision,
        valor: new Decimal(r.valor).toString(),
        moneda: r.moneda as MonedaUnidad,
      })),
    }
  }

  private async bloquear(tx: Db, id: string) {
    const [l] = await tx.select().from(liquidacion).where(eq(liquidacion.id, id)).for('update')
    if (!l) throw new ErrorComisiones('NO_ENCONTRADA')
    return l
  }

  private enBorrador(
    id: string,
    hacer: (tx: Db, sesion: Sesion, l: typeof liquidacion.$inferSelect) => Promise<void>,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      const l = await this.bloquear(tx, id)
      if (l.estado !== 'borrador') throw new ErrorComisiones('NO_BORRADOR')
      await hacer(tx, sesion, l)
      await tx.update(liquidacion).set({ actualizadoEn: new Date() }).where(eq(liquidacion.id, id))
      return (await this.armar(tx, id)).ficha
    })
  }

  private async armar(tx: Db, id: string): Promise<{ resumen: Resumen; ficha: Ficha }> {
    const [f] = await tx
      .select({
        l: liquidacion,
        vendedor: sql<string>`${usuario.nombre} || ' ' || ${usuario.apellido}`,
      })
      .from(liquidacion)
      .innerJoin(usuario, eq(usuario.id, liquidacion.vendedorId))
      .where(eq(liquidacion.id, id))
    if (!f) throw new ErrorComisiones('NO_ENCONTRADA')
    const renglones = await tx
      .select({ r: liquidacionRenglon, ventaNumero: venta.numero })
      .from(liquidacionRenglon)
      .leftJoin(venta, eq(venta.id, liquidacionRenglon.ventaId))
      .where(eq(liquidacionRenglon.liquidacionId, id))
      .orderBy(
        sql`case ${liquidacionRenglon.tipo} when 'venta' then 0 when 'reverso' then 1 else 2 end`,
        asc(venta.numero),
        asc(liquidacionRenglon.creadoEn),
      )
    const { l } = f
    const resumen: Resumen = {
      id: l.id,
      numero: l.numero,
      vendedor: { id: l.vendedorId, nombre: f.vendedor },
      hasta: l.hasta,
      estado: l.estado as EstadoLiquidacion,
      ventas: renglones.filter((x) => x.r.tipo === 'venta').length,
      totales: totalesPorMoneda(
        renglones.map((x) => ({ importe: x.r.importe, moneda: x.r.moneda as MonedaUnidad })),
      ),
      creadaEn: l.creadoEn.toISOString(),
    }
    return {
      resumen,
      ficha: {
        ...resumen,
        observaciones: l.observaciones,
        anulacionMotivo: l.anulacionMotivo,
        cerradaEn: l.cerradaEn?.toISOString() ?? null,
        pagadaEn: l.pagadaEn?.toISOString() ?? null,
        renglones: renglones.map(({ r, ventaNumero }) => ({
          id: r.id,
          tipo: r.tipo as 'venta' | 'reverso' | 'ajuste',
          venta: r.ventaId && ventaNumero ? { id: r.ventaId, numero: ventaNumero } : null,
          concepto: r.concepto,
          base: r.base,
          aviso: r.aviso,
          importe: r.importe,
          moneda: r.moneda as MonedaUnidad,
        })),
      },
    }
  }

  private auditar(
    tx: Db,
    sesion: Sesion,
    id: string,
    accion: 'alta' | 'modificacion' | 'baja',
    texto: string,
    ip?: string,
  ) {
    return auditar(tx, sesion, {
      tabla: 'liquidacion',
      registroId: id,
      accion,
      despues: { texto },
      ip,
    })
  }
}

interface RenglonNuevo {
  tipo: 'venta' | 'reverso'
  ventaId: string
  concepto: string
  base: string | null
  aviso: string | null
  importe: string
  moneda: MonedaUnidad
}

const c = contrato.comisiones

function traducir(e: unknown, errors: object): never {
  if (e instanceof ErrorComisiones) {
    const crear = (errors as Record<string, ((o?: object) => Error) | undefined>)[e.codigo]
    if (crear) throw crear(e.datos ? { data: e.datos } : undefined)
  }
  throw e
}

@Controller()
export class ControladorComisiones {
  constructor(@Inject(ServicioComisiones) private readonly servicio: ServicioComisiones) {}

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

  @Operacion(c.vendedores)
  vendedores() {
    return implement(c.vendedores).handler(({ input }) => this.servicio.vendedores(input.hasta))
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

  @Operacion(c.preparar)
  preparar(@Req() pedido: FastifyRequest) {
    return implement(c.preparar).handler(({ input, errors }) =>
      this.servicio.preparar(input, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.recalcular)
  recalcular(@Req() pedido: FastifyRequest) {
    return implement(c.recalcular).handler(({ input, errors }) =>
      this.servicio.recalcular(input.id, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.ajustar)
  ajustar(@Req() pedido: FastifyRequest) {
    return implement(c.ajustar).handler(({ input: { id, ...d }, errors }) =>
      this.servicio.ajustar(id, d, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.quitarAjuste)
  quitarAjuste(@Req() pedido: FastifyRequest) {
    return implement(c.quitarAjuste).handler(({ input, errors }) =>
      this.servicio
        .quitarAjuste(input.id, input.renglonId, pedido.ip)
        .catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.cerrar)
  cerrar(@Req() pedido: FastifyRequest) {
    return implement(c.cerrar).handler(({ input, errors }) =>
      this.servicio
        .cerrar(input.id, input.observaciones, pedido.ip)
        .catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.pagar)
  pagar(@Req() pedido: FastifyRequest) {
    return implement(c.pagar).handler(({ input, errors }) =>
      this.servicio.pagar(input.id, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.anular)
  anular(@Req() pedido: FastifyRequest) {
    return implement(c.anular).handler(({ input, errors }) =>
      this.servicio.anular(input.id, input.motivo, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }
}
