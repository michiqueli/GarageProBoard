import 'reflect-metadata'
import { and, eq } from '@gpb/db'
import { cliente, entidadComercial, tenantModulo, vehiculo } from '@gpb/db/schema'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type ApiDePrueba, CLAVE, levantarApi, sembrarConcesionaria } from './fixture.ts'

/**
 * La gestoría: gestores y su cuenta, trámites con sus estados, el dominio que asigna el
 * Registro, la prenda que sale de la venta y los formularios numerados. Ver
 * `docs/tecnicos/gestoria.md`.
 */

let api: ApiDePrueba
let app: NestFastifyApplication
let gerente: string
let vendedor: string
let tenantId: string
let comprador: string
const autos: string[] = []

beforeAll(async () => {
  api = await levantarApi()
  app = api.app
  const semilla = await sembrarConcesionaria(api.pg.dbDuenio, {
    slug: 'gestoria',
    email: 'gerente@gestoria.test',
    otros: [{ email: 'vendedor@gestoria.test', rol: 'Vendedor' }],
    vehiculos: Array.from({ length: 12 }, (_, i) => ({
      chasis: `9BWZZZ377VT0088${String(i).padStart(2, '0')}`,
      // Los 0km llegan sin patente: el dominio lo pone el Registro.
      dominio: null,
    })),
  })
  tenantId = semilla.tenant.id
  gerente = await entrar('gerente@gestoria.test')
  vendedor = await entrar('vendedor@gestoria.test')
  const lista = (await pedir('GET', '/vehiculos?porPagina=50')).json()
  autos.push(...lista.datos.map((v: { id: string }) => v.id))
  const db = api.pg.dbDuenio
  const [e] = await db
    .insert(entidadComercial)
    .values({
      tenantId,
      tipoDocumento: 96,
      numeroDocumento: '30555666',
      tipoPersona: 'fisica',
      razonSocial: 'Luna, Carla',
      condicionIva: 5,
    })
    .returning()
  await db.insert(cliente).values({ id: e?.id as string, tenantId })
  comprador = e?.id as string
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
/** Una venta confirmada de un 0km sin patente; con `plan`, financiada con prenda. */
async function ventaConfirmada(plan = false) {
  const u = await pedir('POST', '/stock', {
    vehiculoId: autos[siguiente++],
    condicion: '0km',
    tenencia: 'propia',
    origen: 'fabrica',
    precio: '1000000',
    moneda: 'ARS',
  })
  expect(u.statusCode, u.body).toBe(201)
  const v = (await pedir('POST', '/ventas', { unidadId: u.json().id, clienteId: comprador })).json()
  const primerVencimiento = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const g = await pedir('PUT', `/ventas/${v.id}`, {
    clienteId: comprador,
    precio: '1000000',
    moneda: 'ARS',
    conceptos: [],
    pagos: [{ medio: 'efectivo', importe: plan ? '400000' : '1000000', moneda: 'ARS' }],
    plan: plan
      ? {
          capital: '600000',
          sistema: 'sin_interes',
          cuotas: 6,
          frecuencia: 'mensual',
          primerVencimiento,
          documento: 'prenda',
        }
      : null,
  })
  expect(g.statusCode, g.body).toBe(200)
  expect((await pedir('POST', `/ventas/${v.id}/confirmar`, {})).statusCode).toBe(200)
  return v as { id: string; unidad: { id: string } }
}

async function nuevoGestor(nombre: string, interno = false) {
  const r = await pedir('POST', '/gestoria/gestores', { nombre, interno })
  expect(r.statusCode, r.body).toBe(201)
  return r.json() as { id: string }
}

describe('el patentamiento', () => {
  it('del borrador a la entrega de los papeles, y el dominio queda en el vehículo', async () => {
    const g = await nuevoGestor('Gestoría Ruta 34')
    const v = await ventaConfirmada()
    const c = await pedir(
      'POST',
      '/gestoria/tramites',
      { tipo: 'inscripcion_inicial', ventaId: v.id, gestorId: g.id },
      vendedor,
    )
    expect(c.statusCode, c.body).toBe(201)
    const t = c.json()
    expect(t).toMatchObject({
      estado: 'pendiente',
      titular: { id: comprador, nombre: 'Luna, Carla' },
      gestor: { nombre: 'Gestoría Ruta 34' },
      siguientes: ['presentado', 'anulado'],
    })

    const repetido = await pedir('POST', '/gestoria/tramites', {
      tipo: 'inscripcion_inicial',
      ventaId: v.id,
    })
    expect(repetido.json().data.motivo).toMatch(/ya tiene su inscripción inicial/)

    const avanzar = (cuerpo: object) => pedir('POST', `/gestoria/tramites/${t.id}/estado`, cuerpo)
    expect((await avanzar({ estado: 'inscripto', dominio: 'AH123BC' })).json()).toMatchObject({
      code: 'NO_PASA',
      data: { desde: 'pendiente' },
    })
    expect((await avanzar({ estado: 'presentado', registro: 'Rafaela N° 2' })).statusCode).toBe(200)
    const obs = await avanzar({ estado: 'observado' })
    expect(obs.json().data.motivo).toBe('Decí qué observó el Registro')
    expect(
      (await avanzar({ estado: 'observado', observacion: 'Falta la firma certificada' })).json()
        .observacion,
    ).toBe('Falta la firma certificada')
    expect((await avanzar({ estado: 'presentado' })).statusCode).toBe(200)
    expect((await avanzar({ estado: 'inscripto' })).json().data.motivo).toBe(
      'Falta el dominio que asignó el Registro',
    )
    const ins = await avanzar({ estado: 'inscripto', dominio: 'AH123BC' })
    expect(ins.statusCode, ins.body).toBe(200)
    expect(ins.json()).toMatchObject({ estado: 'inscripto', dominioAsignado: 'AH123BC' })
    const [veh] = await api.pg.dbDuenio
      .select({ dominio: vehiculo.dominio })
      .from(vehiculo)
      .where(eq(vehiculo.id, t.vehiculo.id))
    expect(veh?.dominio).toBe('AH123BC')

    expect(
      (await pedir('POST', `/gestoria/tramites/${t.id}/anular`, { motivo: 'Me equivoqué' }))
        .statusCode,
    ).toBe(409)
    const ent = await avanzar({ estado: 'entregado', entregadoA: 'Carla Luna' })
    expect(ent.json()).toMatchObject({ estado: 'entregado', siguientes: [] })
  })

  it('un dominio que ya tiene otro vehículo no se asigna', async () => {
    const v = await ventaConfirmada()
    const t = (
      await pedir('POST', '/gestoria/tramites', { tipo: 'inscripcion_inicial', ventaId: v.id })
    ).json()
    await pedir('POST', `/gestoria/tramites/${t.id}/estado`, { estado: 'presentado' })
    const r = await pedir('POST', `/gestoria/tramites/${t.id}/estado`, {
      estado: 'inscripto',
      dominio: 'AH123BC',
    })
    expect(r.json().data.motivo).toBe('El dominio AH123BC ya lo tiene otro vehículo')
  })

  it('la entrega de la unidad puede exigir la patente', async () => {
    const config = (await pedir('GET', '/ventas/configuracion')).json()
    await pedir('PUT', '/ventas/configuracion', {
      ...config,
      entregaExigeFactura: false,
      entregaExigeSaldo: false,
      entregaExigePreparacion: false,
      entregaExigePatente: true,
    })
    const v = await ventaConfirmada()
    expect((await pedir('GET', `/ventas/${v.id}`)).json().entrega.faltan).toEqual(['La patente'])

    const t = (
      await pedir('POST', '/gestoria/tramites', { tipo: 'inscripcion_inicial', ventaId: v.id })
    ).json()
    await pedir('POST', `/gestoria/tramites/${t.id}/estado`, { estado: 'presentado' })
    await pedir('POST', `/gestoria/tramites/${t.id}/estado`, {
      estado: 'inscripto',
      dominio: 'AH777BC',
    })
    expect((await pedir('GET', `/ventas/${v.id}`)).json().entrega.faltan).toEqual([])
    await pedir('PUT', '/ventas/configuracion', { ...config, entregaExigePatente: false })
  })
})

describe('la prenda', () => {
  it('de la financiación propia sale a favor de la concesionaria, por lo financiado', async () => {
    const v = await ventaConfirmada(true)
    const r = await pedir('POST', '/gestoria/tramites', { tipo: 'prenda', ventaId: v.id })
    expect(r.statusCode, r.body).toBe(201)
    expect(r.json()).toMatchObject({
      prendaMonto: '600000.00',
      prendaMoneda: 'ARS',
    })
    expect(r.json().prendaAcreedor).toBeTruthy()
  })
})

describe('los gastos y la cuenta del gestor', () => {
  it('lo que se le adelanta menos lo que gastó es lo que tiene sin rendir', async () => {
    const g = await nuevoGestor('Gestoría Centro')
    const v = await ventaConfirmada()
    const t = (
      await pedir('POST', '/gestoria/tramites', {
        tipo: 'inscripcion_inicial',
        ventaId: v.id,
        gestorId: g.id,
      })
    ).json()
    const guardado = await pedir('PUT', `/gestoria/tramites/${t.id}`, {
      gestorId: g.id,
      registro: 'Rafaela N° 1',
      observaciones: null,
      gastos: [
        { concepto: 'Arancel de inscripción', importe: '45000', cargo: 'cliente' },
        { concepto: 'Honorarios', importe: '20000', cargo: 'concesionaria' },
      ],
    })
    expect(guardado.statusCode, guardado.body).toBe(200)
    expect(guardado.json()).toMatchObject({
      totalCliente: '45000.00',
      totalConcesionaria: '20000.00',
    })

    const m = await pedir('POST', `/gestoria/gestores/${g.id}/movimientos`, {
      tipo: 'anticipo',
      importe: '100000',
    })
    expect(m.statusCode, m.body).toBe(201)
    expect(m.json().saldo).toBe('35000.00')
    const d = await pedir('POST', `/gestoria/gestores/${g.id}/movimientos`, {
      tipo: 'devolucion',
      importe: '35000',
    })
    expect(d.json().saldo).toBe('0.00')
    expect(d.json().movimientos).toHaveLength(4)

    const interno = await nuevoGestor('Juan de administración', true)
    const r = await pedir('POST', `/gestoria/gestores/${interno.id}/movimientos`, {
      tipo: 'anticipo',
      importe: '1000',
    })
    expect(r.json()).toMatchObject({ code: 'INTERNO' })
  })

  it('el vendedor inicia trámites, pero no da de alta gestores', async () => {
    const r = await pedir(
      'POST',
      '/gestoria/gestores',
      { nombre: 'Otro', interno: false },
      vendedor,
    )
    expect(r.statusCode).toBe(403)
  })
})

describe('los formularios', () => {
  it('se cargan por rango, se usan una vez, y al anular el trámite se anulan', async () => {
    const r = await pedir('POST', '/gestoria/formularios', { tipo: '01', desde: 1500, hasta: 1504 })
    expect(r.statusCode, r.body).toBe(201)
    expect(r.json().cargados).toBe(5)
    const repetidos = await pedir('POST', '/gestoria/formularios', {
      tipo: '01',
      desde: 1504,
      hasta: 1506,
    })
    expect(repetidos.json()).toMatchObject({ code: 'REPETIDOS', data: { numeros: ['00001504'] } })

    const lista = (await pedir('GET', '/gestoria/formularios?tipo=01')).json()
    expect(lista.disponibles).toEqual([{ tipo: '01', cantidad: 5 }])

    const v = await ventaConfirmada()
    const t = (
      await pedir('POST', '/gestoria/tramites', { tipo: 'inscripcion_inicial', ventaId: v.id })
    ).json()
    const f = lista.datos[0]
    const usado = await pedir('POST', `/gestoria/tramites/${t.id}/formularios`, {
      formularioId: f.id,
    })
    expect(usado.json().formularios).toEqual([{ id: f.id, tipo: '01', numero: '00001500' }])
    const otraVez = await pedir('POST', `/gestoria/tramites/${t.id}/formularios`, {
      formularioId: f.id,
    })
    expect(otraVez.json()).toMatchObject({ code: 'NO_DISPONIBLE' })

    await pedir('POST', `/gestoria/tramites/${t.id}/anular`, { motivo: 'El cliente se arrepintió' })
    const anulados = (await pedir('GET', '/gestoria/formularios?estado=anulado')).json()
    expect(anulados.datos[0]).toMatchObject({ numero: '00001500', estado: 'anulado' })
  })
})

describe('el módulo', () => {
  it('apagado, la gestoría no existe', async () => {
    const db = api.pg.dbDuenio
    const donde = and(eq(tenantModulo.tenantId, tenantId), eq(tenantModulo.modulo, 'gestoria'))
    await db.update(tenantModulo).set({ activo: false }).where(donde)
    try {
      expect((await pedir('GET', '/gestoria/tramites')).statusCode).toBe(403)
    } finally {
      await db.update(tenantModulo).set({ activo: true }).where(donde)
    }
  })
})
