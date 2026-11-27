import 'reflect-metadata'
import type { SolicitudComprobante } from '@gpb/afip'
import { firmarComoAfip } from '@gpb/afip/pruebas'
import { cliente, entidadComercial } from '@gpb/db/schema'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FISCAL } from '../src/comun/simbolos.ts'
import { type ApiDePrueba, CLAVE, levantarApi, sembrarConcesionaria } from './fixture.ts'

/**
 * Facturar y entregar la venta de una unidad. AFIP está simulado, como en los comprobantes. Ver
 * `docs/tecnicos/ventas-de-unidades.md`, paso 4.
 */

let api: ApiDePrueba
let app: NestFastifyApplication
let gerente: string
let vendedor: string
let puntoVentaId: string
let tenantId: string
let comprador: string
const autos: string[] = []

const afip = { ultimo: 0, autorizar: vi.fn() }

beforeAll(async () => {
  api = await levantarApi((m) =>
    m.overrideProvider(FISCAL).useValue(() => ({
      puntosDeVenta: async () => [
        { numero: 5, tipoEmision: 'CAE', bloqueado: false, dadoDeBaja: false },
      ],
      ultimoAutorizado: async () => afip.ultimo,
      autorizar: (_: unknown, s: SolicitudComprobante) => afip.autorizar(s),
      consultarComprobante: async () => null,
    })),
  )
  app = api.app
  const semilla = await sembrarConcesionaria(api.pg.dbDuenio, {
    slug: 'entregas',
    email: 'gerente@entregas.test',
    otros: [{ email: 'vendedor@entregas.test', rol: 'Vendedor' }],
    vehiculos: Array.from({ length: 16 }, (_, i) => ({
      chasis: `9BWZZZ377VT0077${String(i).padStart(2, '0')}`,
      dominio: `AD${String(100 + i)}EN`,
    })),
  })
  tenantId = semilla.tenant.id
  gerente = await entrar('gerente@entregas.test')
  vendedor = await entrar('vendedor@entregas.test')

  const sucursalId = semilla.sucursales[0]?.id as string
  expect(
    (
      await pedir('POST', `/sucursales/${sucursalId}/puntos-venta`, {
        numero: 5,
        uso: 'facturacion',
        modo: 'CAE',
        predeterminado: true,
      })
    ).statusCode,
  ).toBe(201)
  const base = `/empresas/${semilla.empresa.id}/certificado-afip`
  const pedido = (await pedir('POST', `${base}/pedido`, { alias: 'gpb' })).json().pendiente.pedido
  await pedir('PUT', `${base}/pedido/certificado`, { certificado: await firmarComoAfip(pedido) })
  expect((await pedir('POST', `${base}/prueba`)).statusCode).toBe(200)
  puntoVentaId = (await pedir('GET', '/facturacion/opciones')).json().puntosVenta[0].id

  const lista = (await pedir('GET', '/vehiculos?porPagina=50')).json()
  autos.push(...lista.datos.map((v: { id: string }) => v.id))
  const db = api.pg.dbDuenio
  const [e] = await db
    .insert(entidadComercial)
    .values({
      tenantId,
      tipoDocumento: 96,
      numeroDocumento: '30444555',
      tipoPersona: 'fisica',
      razonSocial: 'Sosa, Pedro',
      condicionIva: 5,
    })
    .returning()
  await db.insert(cliente).values({ id: e?.id as string, tenantId })
  comprador = e?.id as string
}, 180_000)

afterAll(async () => {
  await api?.cerrar()
})

const CONFIG = {
  descuentoMaximo: null,
  exigeSaldoCero: false,
  gastosEnFactura: true,
  alicuota0km: 5,
  alicuotaUsado: 5,
  alicuotaGastos: 5,
  entregaExigeFactura: true,
  entregaExigeSaldo: true,
  entregaExigePreparacion: true,
  entregaExigePatente: false,
  tareasPreparacion: ['Lavado', 'Control de pre-entrega'],
}
const configurar = (parcial: object = {}) =>
  pedir('PUT', '/ventas/configuracion', { ...CONFIG, ...parcial })

beforeEach(async () => {
  // El último número no se reinicia: las facturas de un test siguen ahí en el siguiente.
  afip.autorizar.mockReset().mockImplementation(async (s: SolicitudComprobante) => {
    afip.ultimo = s.numero
    return {
      cae: `7${String(s.numero).padStart(13, '0')}`,
      vencimientoCae: '2026-12-30',
      numero: s.numero,
      observaciones: [],
      respuestaCruda: { ok: true },
    }
  })
  expect((await configurar()).statusCode).toBe(200)
})

async function entrar(email: string) {
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/iniciar',
    payload: { email, password: CLAVE, entrega: 'cuerpo' },
  })
  expect(r.statusCode, `no pudo entrar ${email}`).toBe(200)
  return r.json().access as string
}

function pedir(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: object,
  token: string = gerente,
) {
  return app.inject({
    method,
    url: `/api${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  })
}

let siguiente = 0
/**
 * Una venta confirmada de 1.000.000, con 50.000 de descuento y 30.000 de patentamiento: el total
 * es 980.000, y por omisión quedan 80.000 de saldo.
 */
async function ventaConfirmada(pagado = '900000', moneda: 'ARS' | 'USD' = 'ARS') {
  const u = await pedir('POST', '/stock', {
    vehiculoId: autos[siguiente++],
    condicion: '0km',
    tenencia: 'propia',
    origen: 'fabrica',
    precio: '1000000',
    moneda,
  })
  expect(u.statusCode, u.body).toBe(201)
  const v = (await pedir('POST', '/ventas', { unidadId: u.json().id, clienteId: comprador })).json()
  const g = await pedir('PUT', `/ventas/${v.id}`, {
    clienteId: comprador,
    precio: '1000000',
    moneda,
    conceptos: [
      { tipo: 'descuento', descripcion: 'Descuento', importe: '50000', moneda },
      { tipo: 'gasto_cliente', descripcion: 'Patentamiento', importe: '30000', moneda },
    ],
    pagos: [{ medio: 'transferencia', importe: pagado, moneda }],
  })
  expect(g.statusCode, g.body).toBe(200)
  const c = await pedir('POST', `/ventas/${v.id}/confirmar`, {})
  expect(c.statusCode, c.body).toBe(200)
  return c.json() as { id: string; numero: number }
}

async function facturar(id: string, cotizacion?: string) {
  const p = await pedir(
    'GET',
    `/ventas/${id}/para-facturar${cotizacion ? `?cotizacion=${cotizacion}` : ''}`,
  )
  if (p.statusCode !== 200) return p
  const r = await pedir('POST', '/comprobantes', {
    puntoVentaId,
    receptor: { clienteId: comprador },
    concepto: 1,
    condicionVenta: p.json().condicionVenta,
    ventaId: id,
    renglones: p.json().renglones.map((x: object) => ({ ...x, cantidad: '1', unidad: 'unidades' })),
  })
  return r
}

describe('facturar la venta', () => {
  it('la unidad al precio con el descuento, y los gastos aparte', async () => {
    const v = await ventaConfirmada()
    const r = await pedir('GET', `/ventas/${v.id}/para-facturar`)
    expect(r.json()).toMatchObject({
      cliente: { id: comprador, razonSocial: 'Sosa, Pedro' },
      condicionVenta: 'Contado',
      renglones: [
        { precioUnitario: '950000.00', codigoAlicuota: 5 },
        { descripcion: 'Patentamiento', precioUnitario: '30000.00', codigoAlicuota: 5 },
      ],
    })
    expect(r.json().renglones[0].descripcion).toMatch(/0 km · chasis 9BWZZZ377VT0077/)
  })

  it('si los gastos van por cuenta y orden, la factura lleva sólo la unidad', async () => {
    await configurar({ gastosEnFactura: false, alicuota0km: 4 })
    const v = await ventaConfirmada()
    const r = (await pedir('GET', `/ventas/${v.id}/para-facturar`)).json()
    expect(r.renglones).toHaveLength(1)
    expect(r.renglones[0].codigoAlicuota).toBe(4)
  })

  it('una venta en dólares se factura en pesos, con la cotización', async () => {
    const v = await ventaConfirmada('20000', 'USD')
    const sin = await pedir('GET', `/ventas/${v.id}/para-facturar`)
    expect(sin.json()).toMatchObject({ code: 'FALTA_COTIZACION' })
    const con = (await pedir('GET', `/ventas/${v.id}/para-facturar?cotizacion=1200`)).json()
    expect(con.renglones[0].precioUnitario).toBe('1140000000.00')
  })

  it('facturada, sale de caja y no se factura dos veces; con nota de crédito, vuelve', async () => {
    const v = await ventaConfirmada()
    const r = await facturar(v.id)
    expect(r.statusCode, r.body).toBe(201)

    const ficha = (await pedir('GET', `/ventas/${v.id}`)).json()
    expect(ficha.factura).toMatchObject({ id: r.json().id, numero: '00005-00000001' })
    expect(ficha.etapa).toBe('por_entregar')
    const porFacturar = (await pedir('GET', '/ventas?estado=por_facturar')).json()
    expect(porFacturar.datos.map((x: { id: string }) => x.id)).not.toContain(v.id)

    expect((await facturar(v.id)).statusCode).toBe(409)
    expect(
      (await pedir('POST', `/ventas/${v.id}/anular`, { motivo: 'Se arrepintió' })).json(),
    ).toMatchObject({
      code: 'FACTURADA',
    })

    expect((await pedir('POST', `/comprobantes/${r.json().id}/nota-credito`)).statusCode).toBe(201)
    const despues = (await pedir('GET', `/ventas/${v.id}`)).json()
    expect(despues.factura).toBeNull()
    expect(despues.etapa).toBe('por_facturar')
  })
})

describe('entregar la unidad', () => {
  it('nace con la preparación de la concesionaria, y dice lo que falta', async () => {
    const v = await ventaConfirmada()
    const f = (await pedir('GET', `/ventas/${v.id}`)).json()
    expect(f.entrega.preparacion.map((p: { tarea: string }) => p.tarea)).toEqual([
      'Lavado',
      'Control de pre-entrega',
    ])
    expect(f.entrega.faltan).toEqual(['La factura', 'Cobrar el saldo', 'Terminar la preparación'])
  })

  it('con todo en orden se entrega, y queda en la agenda hasta ese día', async () => {
    const v = await ventaConfirmada('980000')
    await facturar(v.id)
    const programada = new Date(Date.now() + 3 * 86_400_000).toISOString()
    const p = await pedir('PUT', `/ventas/${v.id}/entrega`, { programada })
    expect(p.statusCode, p.body).toBe(200)
    const agenda = (await pedir('GET', '/ventas?estado=por_entregar')).json()
    expect(agenda.datos.find((x: { id: string }) => x.id === v.id)?.entregaProgramada).toBe(
      programada,
    )

    for (const orden of [1, 2]) {
      const t = await pedir(
        'PUT',
        `/ventas/${v.id}/preparacion/${orden}`,
        { hecha: true },
        vendedor,
      )
      expect(t.statusCode, t.body).toBe(200)
    }
    const e = await pedir('POST', `/ventas/${v.id}/entregar`, { recibio: 'Pedro Sosa' }, vendedor)
    expect(e.statusCode, e.body).toBe(200)
    expect(e.json()).toMatchObject({
      etapa: 'entregada',
      entrega: { recibio: 'Pedro Sosa', autorizacion: null, faltan: [] },
    })
    expect(e.json().entrega.preparacion[0].hechaPor).toBeTruthy()
    expect(
      (await pedir('POST', `/ventas/${v.id}/anular`, { motivo: 'Se arrepintió' })).json(),
    ).toMatchObject({
      code: 'ENTREGADA',
    })
  })

  it('sin lo que se exige pide autorización: el vendedor no la da, el gerente sí', async () => {
    const v = await ventaConfirmada()
    const sin = await pedir('POST', `/ventas/${v.id}/entregar`, { recibio: 'Pedro Sosa' })
    expect(sin.statusCode).toBe(409)
    expect(sin.json()).toMatchObject({ code: 'FALTAN_REQUISITOS' })

    const delVendedor = await pedir(
      'POST',
      `/ventas/${v.id}/entregar`,
      { recibio: 'Pedro Sosa', autorizacion: 'Lo necesita hoy' },
      vendedor,
    )
    expect(delVendedor.statusCode).toBe(403)

    const r = await pedir('POST', `/ventas/${v.id}/entregar`, {
      recibio: 'Pedro Sosa',
      autorizacion: 'Lo necesita hoy, factura mañana',
    })
    expect(r.statusCode, r.body).toBe(200)
    expect(r.json().entrega.autorizacion).toBe(
      'Sin la factura, cobrar el saldo, terminar la preparación: Lo necesita hoy, factura mañana',
    )
  })

  it('la concesionaria que no exige nada entrega directo', async () => {
    await configurar({
      entregaExigeFactura: false,
      entregaExigeSaldo: false,
      entregaExigePreparacion: false,
    })
    const v = await ventaConfirmada()
    const r = await pedir('POST', `/ventas/${v.id}/entregar`, { recibio: 'Pedro Sosa' })
    expect(r.statusCode, r.body).toBe(200)
  })
})
