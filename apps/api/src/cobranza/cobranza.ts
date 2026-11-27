import { contrato, type creditoFicha, type creditoResumen } from '@gpb/contracts'
import { estadoDelCredito, type MonedaUnidad } from '@gpb/core'
import { and, asc, type Db, eq, ilike, inArray, or, sql } from '@gpb/db'
import {
  cobro,
  cobroImputacion,
  cobroSecuencia,
  empresa,
  entidadComercial,
  marca,
  modelo,
  sucursal,
  unidad,
  usuario,
  vehiculo,
  venta,
  ventaCuota,
  ventaPlan,
} from '@gpb/db/schema'
import { generarPagaresPdf, generarReciboPdf } from '@gpb/pdf'
import { Controller, Inject, Injectable, Req } from '@nestjs/common'
import { implement } from '@orpc/nest'
import type { FastifyRequest } from 'fastify'
import type { z } from 'zod'
import { hoyEnArgentina } from '../comprobantes/comprobantes.service.ts'
import { auditar } from '../comun/auditoria.ts'
import { CorreoNoConfigurado, type ServicioCorreo } from '../comun/correo.ts'
import { DatosDelTenant } from '../comun/datos.ts'
import { Operacion } from '../comun/operacion.ts'
import { CORREO } from '../comun/simbolos.ts'
import { armarAvisoMora } from './correo-aviso.ts'

type Ficha = z.infer<typeof creditoFicha>
type Resumen = z.infer<typeof creditoResumen>
type Situacion = Resumen['situacion']
type Medio = Ficha['recibos'][number]['medio']

class ErrorCobranza extends Error {
  constructor(
    readonly codigo: string,
    readonly datos?: Record<string, unknown>,
  ) {
    super(codigo)
  }
}

const DOCUMENTOS: Record<number, string> = { 80: 'CUIT', 86: 'CUIL', 96: 'DNI' }
const MEDIOS: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  tarjeta: 'Tarjeta',
  otro: 'Otro medio',
}

const nombreDe = (v: { marca: string | null; modelo: string | null; anio: number | null }) =>
  [v.marca, v.modelo, v.anio].filter(Boolean).join(' ') || 'Sin marca cargada'

/**
 * La cobranza de la financiación propia. El estado de cada crédito no se guarda: sale de
 * repasar sus recibos vigentes con `estadoDelCredito`. Ver
 * `docs/tecnicos/ventas-de-unidades.md`, paso 3 b.
 */
@Injectable()
export class ServicioCobranza {
  constructor(
    @Inject(DatosDelTenant) private readonly datos: DatosDelTenant,
    @Inject(CORREO) private readonly correo: ServicioCorreo,
  ) {}

  listar(filtro: {
    pagina: number
    porPagina: number
    situacion: Situacion | 'vivos' | 'todos'
    clienteId?: string | undefined
    buscar?: string | undefined
  }) {
    return this.datos.transaccion(async (tx) => {
      const texto = filtro.buscar?.trim()
      const compacto = texto?.toUpperCase().replace(/[\s-]/g, '')
      const filas = await tx
        .select({ id: venta.id })
        .from(venta)
        .innerJoin(ventaPlan, eq(ventaPlan.ventaId, venta.id))
        .innerJoin(entidadComercial, eq(entidadComercial.id, venta.clienteId))
        .innerJoin(unidad, eq(unidad.id, venta.unidadId))
        .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
        .where(
          and(
            eq(venta.estado, 'confirmada'),
            filtro.clienteId ? eq(venta.clienteId, filtro.clienteId) : undefined,
            texto
              ? or(
                  sql`${venta.numero}::text = ${texto.replace(/^0+/, '')}`,
                  ilike(entidadComercial.razonSocial, `%${texto}%`),
                  ilike(vehiculo.dominio, `%${compacto}%`),
                  ilike(vehiculo.chasis, `%${compacto}%`),
                )
              : undefined,
          ),
        )
      // El estado se calcula: se filtra y se ordena después. Los más atrasados primero.
      const todos: Resumen[] = []
      for (const f of filas) todos.push((await this.armar(tx, f.id)).resumen)
      const elegidos = todos
        .filter((c) =>
          filtro.situacion === 'todos'
            ? true
            : filtro.situacion === 'vivos'
              ? c.situacion !== 'cancelado'
              : c.situacion === filtro.situacion,
        )
        .sort(
          (a, b) =>
            b.diasAtraso - a.diasAtraso ||
            (a.proximoVencimiento ?? '9999').localeCompare(b.proximoVencimiento ?? '9999') ||
            b.numero - a.numero,
        )
      const desde = (filtro.pagina - 1) * filtro.porPagina
      return { total: elegidos.length, datos: elegidos.slice(desde, desde + filtro.porPagina) }
    })
  }

  ficha(ventaId: string) {
    return this.datos.transaccion(async (tx) => (await this.armar(tx, ventaId)).ficha)
  }

  cobrar(
    ventaId: string,
    d: { importe: string; medio: Medio; detalle: string | null },
    ip?: string,
  ) {
    return this.datos.transaccion(async (tx, sesion) => {
      // Un cobro a la vez por crédito: dos cajas cobrando la misma cuota imputarían dos veces.
      const [v] = await tx.select().from(venta).where(eq(venta.id, ventaId)).for('update')
      if (v?.estado !== 'confirmada') throw new ErrorCobranza('NO_ENCONTRADO')
      const hoy = hoyEnArgentina()
      const antes = await this.estado(tx, ventaId, hoy)
      if (Number(d.importe) > Number(antes.estado.deudaTotal)) {
        throw new ErrorCobranza('MAS_DE_LO_QUE_DEBE', { deudaTotal: antes.estado.deudaTotal })
      }
      const [sec] = await tx
        .insert(cobroSecuencia)
        .values({ tenantId: sesion.tenantId, ultimo: 1 })
        .onConflictDoUpdate({
          target: cobroSecuencia.tenantId,
          set: { ultimo: sql`${cobroSecuencia.ultimo} + 1` },
        })
        .returning({ numero: cobroSecuencia.ultimo })
      const [nuevo] = await tx
        .insert(cobro)
        .values({
          tenantId: sesion.tenantId,
          numero: sec?.numero as number,
          ventaId,
          clienteId: v.clienteId,
          sucursalId: sesion.sucursalId,
          fecha: hoy,
          importe: d.importe,
          moneda: v.moneda,
          medio: d.medio,
          detalle: d.detalle,
          creadoPor: sesion.usuarioId,
        })
        .returning({ id: cobro.id, numero: cobro.numero })
      const id = nuevo?.id as string
      // A qué cuotas fue, tal como sale en el recibo.
      const despues = await this.estado(tx, ventaId, hoy)
      const suyas = despues.estado.imputaciones.filter((i) => i.cobroId === id)
      if (suyas.length) {
        await tx.insert(cobroImputacion).values(
          suyas.map((i) => ({
            tenantId: sesion.tenantId,
            cobroId: id,
            cuotaId: i.cuotaId,
            punitorio: i.punitorio,
            cuota: i.cuota,
          })),
        )
      }
      await auditar(tx, sesion, {
        tabla: 'cobro',
        registroId: id,
        accion: 'alta',
        despues: { texto: `Cobró el recibo ${nuevo?.numero} de la venta ${v.numero}` },
        ip,
      })
      return (await this.armar(tx, ventaId)).ficha
    })
  }

  /** Lo vencido, por mail. Se arma con el estado de hoy, y queda escrito en la venta. */
  async avisar(ventaId: string, para: string, ip?: string) {
    const d = await this.datos.transaccion(async (tx) => {
      const { ficha } = await this.armar(tx, ventaId)
      const [s] = await tx
        .select({
          sucursal: sucursal.nombre,
          razonSocial: empresa.razonSocial,
          nombreFantasia: empresa.nombreFantasia,
        })
        .from(venta)
        .innerJoin(sucursal, eq(sucursal.id, venta.sucursalId))
        .innerJoin(empresa, eq(empresa.id, sucursal.empresaId))
        .where(eq(venta.id, ventaId))
      return { ficha, s }
    })
    const { ficha: f, s } = d
    if (f.cuotasVencidas === 0 || !s) throw new ErrorCobranza('AL_DIA')
    try {
      await this.correo.enviar({
        para,
        ...armarAvisoMora({
          cliente: f.cliente.nombre,
          empresa: s.nombreFantasia ?? s.razonSocial,
          sucursal: s.sucursal,
          razonSocial: s.razonSocial,
          credito: `la venta ${String(f.numero).padStart(6, '0')} · ${f.unidad}`,
          cuotas: f.cuotasDetalle
            .filter((q) => q.estado === 'vencida')
            .map((q) => ({
              numero: q.numero,
              vencimiento: q.vencimiento,
              pendiente: q.pendiente,
              punitorio: q.punitorioPendiente,
            })),
          vencido: f.vencido,
          hoy: hoyEnArgentina(),
        }),
        nombreRemitente: `${s.nombreFantasia ?? s.razonSocial} · ${s.sucursal}`,
      })
    } catch (error) {
      if (error instanceof CorreoNoConfigurado) throw new ErrorCobranza('CORREO_NO_CONFIGURADO')
      throw new ErrorCobranza('CORREO_NO_ENVIADO')
    }
    await this.datos.transaccion((tx, sesion) =>
      auditar(tx, sesion, {
        tabla: 'venta',
        registroId: ventaId,
        accion: 'modificacion',
        despues: { texto: `Le mandó el aviso de cuotas vencidas a ${para}` },
        ip,
      }),
    )
    return { enviadoA: para }
  }

  /** El recibo impreso. El saldo es el que quedó al cobrarlo, no el de hoy. */
  async reciboPdf(id: string) {
    return this.datos.transaccion(async (tx) => {
      const [c] = await tx.select().from(cobro).where(eq(cobro.id, id))
      if (!c) throw new ErrorCobranza('NO_ENCONTRADO')
      const papel = await this.papel(tx, c.ventaId)
      const cuotas = await tx.select().from(ventaCuota).where(eq(ventaCuota.ventaId, c.ventaId))
      const imputaciones = await tx
        .select()
        .from(cobroImputacion)
        .where(eq(cobroImputacion.cobroId, id))
      const anteriores = await tx
        .select()
        .from(cobro)
        .where(and(eq(cobro.ventaId, c.ventaId), eq(cobro.estado, 'vigente')))
      const hasta = [...anteriores.filter((x) => x.numero < c.numero), c].sort(
        (a, b) => a.numero - b.numero,
      )
      const [plan] = await tx.select().from(ventaPlan).where(eq(ventaPlan.ventaId, c.ventaId))
      const estado = estadoDelCredito(
        cuotas.map((q) => ({
          id: q.id,
          numero: q.numero,
          vencimiento: q.vencimiento,
          importe: q.importe,
        })),
        hasta.map((x) => ({ id: x.id, fecha: x.fecha, importe: x.importe })),
        { punitorioDiario: plan?.punitorioDiario ?? null, diasGracia: plan?.diasGracia ?? 0 },
        c.fecha,
      )
      const bytes = await generarReciboPdf({
        emisor: papel.emisor,
        numero: c.numero,
        fecha: c.fecha,
        cliente: papel.cliente,
        importe: c.importe,
        moneda: c.moneda as MonedaUnidad,
        medio: MEDIOS[c.medio] ?? c.medio,
        detalle: c.detalle,
        credito: papel.credito,
        imputaciones: imputaciones
          .map((i) => {
            const q = cuotas.find((x) => x.id === i.cuotaId)
            return {
              cuota: q?.numero ?? 0,
              vencimiento: q?.vencimiento ?? c.fecha,
              aCuota: i.cuota,
              punitorio: i.punitorio,
            }
          })
          .sort((a, b) => a.cuota - b.cuota),
        saldo: estado.saldo,
        anulado: c.estado === 'anulado' ? (c.anulacionMotivo ?? 'Anulado') : null,
      })
      return { bytes, nombre: `Recibo-${String(c.numero).padStart(6, '0')}.pdf` }
    })
  }

  /** Un pagaré por cuota, si el plan se documentó así. */
  async pagaresPdf(ventaId: string) {
    return this.datos.transaccion(async (tx) => {
      const [plan] = await tx.select().from(ventaPlan).where(eq(ventaPlan.ventaId, ventaId))
      const cuotas = await tx
        .select()
        .from(ventaCuota)
        .where(eq(ventaCuota.ventaId, ventaId))
        .orderBy(asc(ventaCuota.numero))
      if (!plan || !cuotas.length) throw new ErrorCobranza('NO_ENCONTRADO')
      if (plan.documento !== 'pagare') throw new ErrorCobranza('SIN_PAGARES')
      const papel = await this.papel(tx, ventaId)
      const total = cuotas.length
      const bytes = await generarPagaresPdf({
        beneficiario: papel.emisor.razonSocial,
        cuitBeneficiario: papel.emisor.cuit,
        lugarDePago: papel.lugarDePago,
        lugar: papel.lugar,
        fecha: papel.fechaVenta,
        moneda: papel.moneda,
        firmante: { ...papel.cliente, domicilio: papel.domicilioCliente },
        pagares: cuotas.map((q) => ({
          numero: `${String(papel.numero).padStart(6, '0')}-${q.numero}/${total}`,
          vencimiento: q.vencimiento,
          importe: q.importe,
        })),
      })
      return { bytes, nombre: `Pagares-venta-${String(papel.numero).padStart(6, '0')}.pdf` }
    })
  }

  /** Lo que los papeles dicen de quién emite y de quién firma. */
  private async papel(tx: Db, ventaId: string) {
    const [f] = await tx
      .select({
        v: venta,
        razonSocial: empresa.razonSocial,
        nombreFantasia: empresa.nombreFantasia,
        cuit: empresa.cuit,
        domicilioFiscal: empresa.domicilioFiscal,
        sucursal: sucursal.nombre,
        domicilioSucursal: sucursal.domicilio,
        localidadSucursal: sucursal.localidad,
        cliente: entidadComercial.razonSocial,
        tipoDocumento: entidadComercial.tipoDocumento,
        numeroDocumento: entidadComercial.numeroDocumento,
        domicilioCliente: entidadComercial.domicilio,
        localidadCliente: entidadComercial.localidad,
        anio: vehiculo.anio,
        marca: marca.nombre,
        modelo: modelo.nombre,
      })
      .from(venta)
      .innerJoin(sucursal, eq(sucursal.id, venta.sucursalId))
      .innerJoin(empresa, eq(empresa.id, sucursal.empresaId))
      .innerJoin(entidadComercial, eq(entidadComercial.id, venta.clienteId))
      .innerJoin(unidad, eq(unidad.id, venta.unidadId))
      .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
      .leftJoin(modelo, eq(modelo.id, vehiculo.modeloId))
      .leftJoin(marca, eq(marca.id, modelo.marcaId))
      .where(eq(venta.id, ventaId))
    if (!f) throw new ErrorCobranza('NO_ENCONTRADO')
    const tipo = DOCUMENTOS[f.tipoDocumento] ?? 'Doc.'
    const domicilioSucursal = [f.domicilioSucursal, f.localidadSucursal].filter(Boolean).join(', ')
    return {
      numero: f.v.numero,
      moneda: f.v.moneda as MonedaUnidad,
      fechaVenta: (f.v.confirmadaEn ?? new Date()).toISOString().slice(0, 10),
      emisor: {
        razonSocial: f.razonSocial,
        nombreFantasia: f.nombreFantasia,
        cuit: f.cuit,
        domicilio: domicilioSucursal || f.domicilioFiscal,
        sucursal: f.sucursal,
      },
      cliente: {
        nombre: f.cliente,
        documento: f.tipoDocumento === 99 ? null : `${tipo} ${f.numeroDocumento}`,
      },
      domicilioCliente: [f.domicilioCliente, f.localidadCliente].filter(Boolean).join(', ') || null,
      credito: `la venta ${String(f.v.numero).padStart(6, '0')} · ${nombreDe(f)}`,
      lugar: f.localidadSucursal ?? f.sucursal,
      lugarDePago: domicilioSucursal || f.domicilioFiscal || f.sucursal,
    }
  }

  anularCobro(id: string, motivo: string, ip?: string) {
    return this.datos.transaccion(async (tx, sesion) => {
      const [c] = await tx.select().from(cobro).where(eq(cobro.id, id))
      if (c?.estado !== 'vigente') throw new ErrorCobranza('NO_ENCONTRADO')
      await tx.select({ id: venta.id }).from(venta).where(eq(venta.id, c.ventaId)).for('update')
      const [ultimo] = await tx
        .select({ id: cobro.id, numero: cobro.numero })
        .from(cobro)
        .where(and(eq(cobro.ventaId, c.ventaId), eq(cobro.estado, 'vigente')))
        .orderBy(sql`${cobro.numero} desc`)
        .limit(1)
      if (ultimo && ultimo.id !== id) {
        throw new ErrorCobranza('NO_ES_EL_ULTIMO', { numero: ultimo.numero })
      }
      await tx
        .update(cobro)
        .set({
          estado: 'anulado',
          anulacionMotivo: motivo,
          anuladoEn: new Date(),
          anuladoPor: sesion.usuarioId,
        })
        .where(eq(cobro.id, id))
      await auditar(tx, sesion, {
        tabla: 'cobro',
        registroId: id,
        accion: 'baja',
        despues: { texto: `Anuló el recibo ${c.numero}: ${motivo}` },
        ip,
      })
      return (await this.armar(tx, c.ventaId)).ficha
    })
  }

  /** El crédito a una fecha, repasando sus recibos vigentes en el orden en que se hicieron. */
  private async estado(tx: Db, ventaId: string, hoy: string) {
    const [plan] = await tx.select().from(ventaPlan).where(eq(ventaPlan.ventaId, ventaId))
    if (!plan) throw new ErrorCobranza('NO_ENCONTRADO')
    const cuotas = await tx
      .select()
      .from(ventaCuota)
      .where(eq(ventaCuota.ventaId, ventaId))
      .orderBy(asc(ventaCuota.numero))
    if (!cuotas.length) throw new ErrorCobranza('NO_ENCONTRADO')
    const cobros = await tx
      .select()
      .from(cobro)
      .where(and(eq(cobro.ventaId, ventaId), eq(cobro.estado, 'vigente')))
      .orderBy(asc(cobro.numero))
    const estado = estadoDelCredito(
      cuotas.map((q) => ({
        id: q.id,
        numero: q.numero,
        vencimiento: q.vencimiento,
        importe: q.importe,
      })),
      cobros.map((c) => ({ id: c.id, fecha: c.fecha, importe: c.importe })),
      { punitorioDiario: plan.punitorioDiario, diasGracia: plan.diasGracia },
      hoy,
    )
    return { plan, cuotas, estado }
  }

  private async armar(tx: Db, ventaId: string): Promise<{ resumen: Resumen; ficha: Ficha }> {
    const [f] = await tx
      .select({
        v: venta,
        cliente: entidadComercial.razonSocial,
        email: entidadComercial.email,
        anio: vehiculo.anio,
        marca: marca.nombre,
        modelo: modelo.nombre,
        dominio: vehiculo.dominio,
      })
      .from(venta)
      .innerJoin(entidadComercial, eq(entidadComercial.id, venta.clienteId))
      .innerJoin(unidad, eq(unidad.id, venta.unidadId))
      .innerJoin(vehiculo, eq(vehiculo.id, unidad.vehiculoId))
      .leftJoin(modelo, eq(modelo.id, vehiculo.modeloId))
      .leftJoin(marca, eq(marca.id, modelo.marcaId))
      .where(eq(venta.id, ventaId))
    if (f?.v.estado !== 'confirmada') throw new ErrorCobranza('NO_ENCONTRADO')
    const { plan, cuotas, estado: e } = await this.estado(tx, ventaId, hoyEnArgentina())

    const pagadas = e.cuotas.filter((q) => q.estado === 'pagada').length
    const proxima = e.cuotas.find((q) => q.estado !== 'pagada')
    const resumen: Resumen = {
      ventaId,
      numero: f.v.numero,
      cliente: { id: f.v.clienteId, nombre: f.cliente },
      unidad: `${nombreDe(f)}${f.dominio ? ` · ${f.dominio}` : ''}`,
      moneda: f.v.moneda as MonedaUnidad,
      capital: plan.capital,
      saldo: e.saldo,
      vencido: e.vencido,
      deudaTotal: e.deudaTotal,
      cuotas: cuotas.length,
      cuotasPagadas: pagadas,
      cuotasVencidas: e.cuotasVencidas,
      diasAtraso: e.diasAtraso,
      proximoVencimiento: proxima?.vencimiento ?? null,
      situacion: Number(e.saldo) <= 0 ? 'cancelado' : e.cuotasVencidas > 0 ? 'atrasado' : 'al_dia',
    }

    const recibos = await tx
      .select({
        c: cobro,
        cobradoPor: sql<string>`${usuario.nombre} || ' ' || ${usuario.apellido}`,
      })
      .from(cobro)
      .innerJoin(usuario, eq(usuario.id, cobro.creadoPor))
      .where(eq(cobro.ventaId, ventaId))
      .orderBy(sql`${cobro.numero} desc`)
    const imputaciones = recibos.length
      ? await tx
          .select()
          .from(cobroImputacion)
          .where(
            inArray(
              cobroImputacion.cobroId,
              recibos.map((r) => r.c.id),
            ),
          )
      : []
    const numeroDe = new Map(cuotas.map((q) => [q.id, q.numero]))

    const ficha: Ficha = {
      ...resumen,
      emailCliente: f.email,
      sistema: plan.sistema,
      tasaAnual: plan.tasaAnual,
      frecuencia: plan.frecuencia,
      documento: plan.documento,
      punitorioDiario: plan.punitorioDiario,
      diasGracia: plan.diasGracia,
      cuotasDetalle: e.cuotas.map((q) => ({
        numero: q.numero,
        vencimiento: q.vencimiento,
        importe: q.importe,
        pagado: q.pagado,
        pendiente: q.pendiente,
        punitorioCobrado: q.punitorioCobrado,
        punitorioPendiente: q.punitorioPendiente,
        diasAtraso: q.diasAtraso,
        estado: q.estado,
      })),
      recibos: recibos.map(({ c, cobradoPor }) => ({
        id: c.id,
        numero: c.numero,
        fecha: c.fecha,
        importe: c.importe,
        moneda: c.moneda as MonedaUnidad,
        medio: c.medio as Medio,
        detalle: c.detalle,
        estado: c.estado as 'vigente' | 'anulado',
        anulacionMotivo: c.anulacionMotivo,
        cobradoPor,
        imputaciones: imputaciones
          .filter((i) => i.cobroId === c.id)
          .map((i) => ({
            cuota: numeroDe.get(i.cuotaId) ?? 0,
            punitorio: i.punitorio,
            aCuota: i.cuota,
          }))
          .sort((a, b) => a.cuota - b.cuota),
      })),
    }
    return { resumen, ficha }
  }
}

const c = contrato.cobranza

function traducir(e: unknown, errors: object): never {
  if (e instanceof ErrorCobranza) {
    const crear = (errors as Record<string, ((o?: object) => Error) | undefined>)[e.codigo]
    if (crear) throw crear(e.datos ? { data: e.datos } : undefined)
  }
  throw e
}

@Controller()
export class ControladorCobranza {
  constructor(@Inject(ServicioCobranza) private readonly servicio: ServicioCobranza) {}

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

  @Operacion(c.cobrar)
  cobrar(@Req() pedido: FastifyRequest) {
    return implement(c.cobrar).handler(({ input, errors }) =>
      this.servicio.cobrar(input.id, input, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.avisar)
  avisar(@Req() pedido: FastifyRequest) {
    return implement(c.avisar).handler(({ input, errors }) =>
      this.servicio.avisar(input.id, input.email, pedido.ip).catch((e) => traducir(e, errors)),
    )
  }

  @Operacion(c.reciboPdf)
  reciboPdf() {
    return implement(c.reciboPdf).handler(async ({ input, errors }) => {
      const { bytes, nombre } = await this.servicio
        .reciboPdf(input.id)
        .catch((e) => traducir(e, errors))
      return new File([bytes], nombre, { type: 'application/pdf' })
    })
  }

  @Operacion(c.pagares)
  pagares() {
    return implement(c.pagares).handler(async ({ input, errors }) => {
      const { bytes, nombre } = await this.servicio
        .pagaresPdf(input.id)
        .catch((e) => traducir(e, errors))
      return new File([bytes], nombre, { type: 'application/pdf' })
    })
  }

  @Operacion(c.anularCobro)
  anularCobro(@Req() pedido: FastifyRequest) {
    return implement(c.anularCobro).handler(({ input, errors }) =>
      this.servicio
        .anularCobro(input.id, input.motivo, pedido.ip)
        .catch((e) => traducir(e, errors)),
    )
  }
}
