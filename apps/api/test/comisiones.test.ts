import 'reflect-metadata'
import { cliente, entidadComercial } from '@gpb/db/schema'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type ApiDePrueba, CLAVE, levantarApi, sembrarConcesionaria } from './fixture.ts'

/**
 * Las comisiones de los vendedores: las reglas, cuándo se devengan, la liquidación con sus
 * ajustes y el reverso de lo que se anuló después de liquidado. Ver `docs/tecnicos/comisiones.md`.
 */

let api: ApiDePrueba
let app: NestFastifyApplication
let gerente: string
let vendedor: string
let vendedorId: string
let comprador: string
const autos: string[] = []

beforeAll(async () => {
  api = await levantarApi()
  app = api.app
  const semilla = await sembrarConcesionaria(api.pg.dbDuenio, {
    slug: 'comisiones',
    email: 'gerente@comisiones.test',
    otros: [{ email: 'vendedor@comisiones.test', rol: 'Vendedor' }],
    vehiculos: Array.from({ length: 30 }, (_, i) => ({
      chasis: `9BWZZZ377VT0066${String(i).padStart(2, '0')}`,
      dominio: `AC${String(100 + i)}CM`,
    })),
  })
  gerente = await entrar('gerente@comisiones.test')
  vendedor = await entrar('vendedor@comisiones.test')
  const lista = (await pedir('GET', '/vehiculos?porPagina=50')).json()
  autos.push(...lista.datos.map((v: { id: string }) => v.id))
  const db = api.pg.dbDuenio
  const [e] = await db
    .insert(entidadComercial)
    .values({
      tenantId: semilla.tenant.id,
      tipoDocumento: 96,
      numeroDocumento: '30777888',
      tipoPersona: 'fisica',
      razonSocial: 'Vera, Julio',
      condicionIva: 5,
    })
    .returning()
  await db.insert(cliente).values({ id: e?.id as string, tenantId: semilla.tenant.id })
  comprador = e?.id as string
  // Una venta para saber quién es el vendedor.
  await venta()
  vendedorId = (await pedir('GET', '/comisiones/vendedores')).json()[0].id
}, 180_000)

afterAll(async () => {
  await api?.cerrar()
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
/** Una venta del vendedor, confirmada: 1.000.000 con 50.000 de descuento. */
async function venta(condicion: '0km' | 'usado' = '0km') {
  const u = await pedir('POST', '/stock', {
    vehiculoId: autos[siguiente++],
    condicion,
    tenencia: 'propia',
    origen: condicion === '0km' ? 'fabrica' : 'compra',
    precio: '1000000',
    moneda: 'ARS',
  })
  expect(u.statusCode, u.body).toBe(201)
  const v = (
    await pedir('POST', '/ventas', { unidadId: u.json().id, clienteId: comprador }, vendedor)
  ).json()
  const g = await pedir(
    'PUT',
    `/ventas/${v.id}`,
    {
      clienteId: comprador,
      precio: '1000000',
      moneda: 'ARS',
      conceptos: [{ tipo: 'descuento', descripcion: 'Descuento', importe: '50000', moneda: 'ARS' }],
      pagos: [{ medio: 'efectivo', importe: '950000', moneda: 'ARS' }],
    },
    vendedor,
  )
  expect(g.statusCode, g.body).toBe(200)
  const c = await pedir('POST', `/ventas/${v.id}/confirmar`, {}, vendedor)
  expect(c.statusCode, c.body).toBe(200)
  return v as { id: string; numero: number }
}

const configurar = (c: object) => pedir('PUT', '/comisiones/configuracion', c)
const REGLAS = [
  { vendedorId: null, condicion: null, base: 'precio', valor: '1', moneda: 'ARS' },
  { vendedorId: null, condicion: 'usado', base: 'fijo', valor: '20000', moneda: 'ARS' },
]

/** Liquida todo lo pendiente y la cierra, para que los tests no se pisen. */
async function limpiar() {
  const hoy = new Date().toISOString().slice(0, 10)
  const lista = (await pedir('GET', '/comisiones/liquidaciones?estado=borrador')).json()
  for (const l of lista.datos) {
    await pedir('POST', `/comisiones/liquidaciones/${l.id}/anular`, { motivo: 'Limpieza del test' })
  }
  await configurar({ devengaAl: 'confirmada', reglas: REGLAS })
  const p = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy })
  if (p.statusCode === 201) {
    await pedir('POST', `/comisiones/liquidaciones/${p.json().id}/cerrar`, {})
  }
}

beforeEach(async () => {
  await limpiar()
})

const hoy = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)

describe('la configuración', () => {
  it('guarda cuándo se devenga y las reglas', async () => {
    const r = await configurar({
      devengaAl: 'facturada',
      reglas: [{ vendedorId, condicion: '0km', base: 'margen', valor: '10', moneda: 'ARS' }],
    })
    expect(r.statusCode, r.body).toBe(200)
    expect((await pedir('GET', '/comisiones/configuracion')).json()).toMatchObject({
      devengaAl: 'facturada',
      reglas: [{ vendedorId, condicion: '0km', base: 'margen', valor: '10' }],
    })
  })

  it('un porcentaje pasado de 100 no va', async () => {
    const r = await configurar({
      devengaAl: 'entregada',
      reglas: [{ vendedorId: null, condicion: null, base: 'precio', valor: '150', moneda: 'ARS' }],
    })
    expect(r.statusCode).toBe(400)
  })

  it('el vendedor no ve las comisiones', async () => {
    expect((await pedir('GET', '/comisiones/liquidaciones', undefined, vendedor)).statusCode).toBe(
      403,
    )
  })
})

describe('la liquidación', () => {
  it('toma lo devengado sin liquidar, con la regla que corresponde a cada venta', async () => {
    const a = await venta('0km')
    const b = await venta('usado')
    const pendientes = (await pedir('GET', `/comisiones/vendedores?hasta=${hoy()}`)).json()
    expect(pendientes[0]).toMatchObject({
      pendientes: 2,
      totales: [{ moneda: 'ARS', importe: '29500.00' }],
    })

    const r = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    expect(r.statusCode, r.body).toBe(201)
    expect(r.json()).toMatchObject({
      estado: 'borrador',
      ventas: 2,
      totales: [{ moneda: 'ARS', importe: '29500.00' }],
    })
    expect(r.json().renglones).toEqual([
      expect.objectContaining({
        venta: { id: a.id, numero: a.numero },
        base: '1 % del precio',
        importe: '9500.00',
      }),
      expect.objectContaining({
        venta: { id: b.id, numero: b.numero },
        base: 'Fijo por unidad',
        importe: '20000.00',
      }),
    ])

    const otra = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    expect(otra.json()).toMatchObject({ code: 'YA_HAY_BORRADOR', data: { id: r.json().id } })
  })

  it('si se devenga al entregar, lo confirmado todavía no entra', async () => {
    await configurar({ devengaAl: 'entregada', reglas: REGLAS })
    await venta()
    const r = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    expect(r.json()).toMatchObject({ code: 'NADA_QUE_LIQUIDAR' })
  })

  it('si se devenga al facturar, sin factura todavía no entra', async () => {
    await configurar({ devengaAl: 'facturada', reglas: REGLAS })
    await venta()
    const r = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    expect(r.json()).toMatchObject({ code: 'NADA_QUE_LIQUIDAR' })
  })

  it('sobre el margen, sin el costo de la unidad queda en cero y lo dice', async () => {
    await configurar({
      devengaAl: 'confirmada',
      reglas: [{ vendedorId: null, condicion: null, base: 'margen', valor: '10', moneda: 'ARS' }],
    })
    await venta()
    const r = (
      await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    ).json()
    expect(r.renglones[0]).toMatchObject({
      importe: '0.00',
      aviso: expect.stringMatching(/costo de la unidad/),
    })
  })

  it('los ajustes sobreviven al recálculo; cerrada no cambia, pagada no se anula', async () => {
    await venta()
    const l = (
      await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    ).json()
    const aj = await pedir('POST', `/comisiones/liquidaciones/${l.id}/ajustes`, {
      concepto: 'Premio por objetivo del mes',
      importe: '15000',
      moneda: 'ARS',
    })
    expect(aj.json().totales).toEqual([{ moneda: 'ARS', importe: '24500.00' }])

    await configurar({
      devengaAl: 'confirmada',
      reglas: [{ vendedorId: null, condicion: null, base: 'precio', valor: '2', moneda: 'ARS' }],
    })
    const re = await pedir('POST', `/comisiones/liquidaciones/${l.id}/recalcular`)
    expect(re.json().totales).toEqual([{ moneda: 'ARS', importe: '34000.00' }])

    const cerrada = await pedir('POST', `/comisiones/liquidaciones/${l.id}/cerrar`, {})
    expect(cerrada.json().estado).toBe('cerrada')
    const tarde = await pedir('POST', `/comisiones/liquidaciones/${l.id}/ajustes`, {
      concepto: 'Otro ajuste más',
      importe: '1',
      moneda: 'ARS',
    })
    expect(tarde.json()).toMatchObject({ code: 'NO_BORRADOR' })

    expect((await pedir('POST', `/comisiones/liquidaciones/${l.id}/pagar`)).json().estado).toBe(
      'pagada',
    )
    const anular = await pedir('POST', `/comisiones/liquidaciones/${l.id}/anular`, {
      motivo: 'Me equivoqué',
    })
    expect(anular.json()).toMatchObject({ code: 'PAGADA' })
  })

  it('anulada, sus ventas vuelven a la próxima', async () => {
    await venta()
    const l = (
      await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    ).json()
    await pedir('POST', `/comisiones/liquidaciones/${l.id}/cerrar`, {})
    await pedir('POST', `/comisiones/liquidaciones/${l.id}/anular`, { motivo: 'Mal el período' })
    const otra = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    expect(otra.statusCode, otra.body).toBe(201)
    expect(otra.json().ventas).toBe(1)
  })

  it('una venta anulada después de liquidada se descuenta en la próxima', async () => {
    const v = await venta()
    const l = (
      await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    ).json()
    await pedir('POST', `/comisiones/liquidaciones/${l.id}/cerrar`, {})
    expect(
      (await pedir('POST', `/ventas/${v.id}/anular`, { motivo: 'Se arrepintió' })).statusCode,
    ).toBe(200)

    const p = await pedir('POST', '/comisiones/liquidaciones', { vendedorId, hasta: hoy() })
    expect(p.statusCode, p.body).toBe(201)
    expect(p.json().renglones).toEqual([
      expect.objectContaining({
        tipo: 'reverso',
        importe: '-9500.00',
        venta: { id: v.id, numero: v.numero },
      }),
    ])
  })
})
