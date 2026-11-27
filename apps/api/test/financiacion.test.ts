import 'reflect-metadata'
import { and, eq } from '@gpb/db'
import { cliente, entidadComercial, tenantModulo, ventaCuota } from '@gpb/db/schema'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CORREO } from '../src/comun/simbolos.ts'
import { type ApiDePrueba, CLAVE, levantarApi, sembrarConcesionaria } from './fixture.ts'

const enviados: Array<{ para: string; asunto: string; texto: string }> = []

/**
 * La financiación propia: el plan de cuotas en la venta, las reglas de la concesionaria y el
 * crédito que nace al confirmar. Ver `docs/tecnicos/ventas-de-unidades.md`, paso 3 b.
 */

let api: ApiDePrueba
let app: NestFastifyApplication
let gerente: string
let vendedor: string
let cajero: string
let tenantId: string
const autos: string[] = []
let comprador: string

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

async function entrar(email: string) {
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/iniciar',
    payload: { email, password: CLAVE, entrega: 'cuerpo' },
  })
  expect(r.statusCode, `no pudo entrar ${email}`).toBe(200)
  return r.json().access as string
}

/** Dentro de `dias`, en `AAAA-MM-DD`: los vencimientos no pueden estar en el pasado. */
const dentroDe = (dias: number) =>
  new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10)

let siguiente = 0
async function ventaEnBorrador() {
  const u = await pedir('POST', '/stock', {
    vehiculoId: autos[siguiente++],
    condicion: '0km',
    tenencia: 'propia',
    origen: 'fabrica',
    precio: '1000000',
    moneda: 'ARS',
  })
  expect(u.statusCode, u.body).toBe(201)
  const r = await pedir('POST', '/ventas', { unidadId: u.json().id, clienteId: comprador })
  expect(r.statusCode, r.body).toBe(201)
  return r.json() as { id: string }
}

const PLAN = {
  capital: '600000',
  sistema: 'frances',
  tasaAnual: '60',
  cuotas: 12,
  frecuencia: 'mensual',
  primerVencimiento: dentroDe(30),
  documento: 'pagare',
}

/** El borrador con un anticipo de 400.000 y el resto en el plan. */
const guardar = (id: string, plan: object | null = PLAN, anticipo = '400000') =>
  pedir('PUT', `/ventas/${id}`, {
    clienteId: comprador,
    precio: '1000000',
    moneda: 'ARS',
    conceptos: [],
    pagos: [{ medio: 'efectivo', importe: anticipo, moneda: 'ARS' }],
    plan,
  })

const CONFIG = {
  sistema: 'frances',
  tasaAnual: null,
  cuotasMaximas: 36,
  frecuencia: 'mensual',
  anticipoMinimo: null,
  punitorioDiario: null,
  diasGracia: 0,
  documento: 'ninguno',
}
const configurar = (parcial: object) =>
  pedir('PUT', '/ventas/financiacion/configuracion', { ...CONFIG, ...parcial })

beforeAll(async () => {
  api = await levantarApi((m) =>
    m.overrideProvider(CORREO).useValue({
      enviar: async (x: { para: string; asunto: string; texto: string }) => {
        enviados.push(x)
      },
    }),
  )
  app = api.app
  const semilla = await sembrarConcesionaria(api.pg.dbDuenio, {
    slug: 'financia',
    email: 'gerente@financia.test',
    otros: [
      { email: 'vendedor@financia.test', rol: 'Vendedor' },
      { email: 'cajero@financia.test', rol: 'Cajero' },
    ],
    vehiculos: Array.from({ length: 24 }, (_, i) => ({
      chasis: `9BWZZZ377VT0099${String(i).padStart(2, '0')}`,
      dominio: `AG${String(100 + i)}FN`,
    })),
  })
  tenantId = semilla.tenant.id
  gerente = await entrar('gerente@financia.test')
  vendedor = await entrar('vendedor@financia.test')
  cajero = await entrar('cajero@financia.test')
  const lista = (await pedir('GET', '/vehiculos?porPagina=50')).json()
  autos.push(...lista.datos.map((v: { id: string }) => v.id))
  const db = api.pg.dbDuenio
  const [e] = await db
    .insert(entidadComercial)
    .values({
      tenantId,
      tipoDocumento: 96,
      numeroDocumento: '30222333',
      tipoPersona: 'fisica',
      razonSocial: 'Ríos, Marta',
      condicionIva: 5,
    })
    .returning()
  await db.insert(cliente).values({ id: e?.id as string, tenantId })
  comprador = e?.id as string
}, 180_000)

afterAll(async () => {
  await api?.cerrar()
})

beforeEach(async () => {
  await configurar({})
})

describe('la configuración', () => {
  it('sin cargar, la de omisión; guardada, la suya', async () => {
    const r = await pedir('PUT', '/ventas/financiacion/configuracion', {
      ...CONFIG,
      tasaAnual: 48.5,
      punitorioDiario: 0.1,
      diasGracia: 5,
      documento: 'prenda',
    })
    expect(r.statusCode, r.body).toBe(200)
    expect((await pedir('GET', '/ventas/financiacion/configuracion')).json()).toMatchObject({
      tasaAnual: 48.5,
      punitorioDiario: 0.1,
      diasGracia: 5,
      documento: 'prenda',
    })
  })

  it('el vendedor la ve, pero no la cambia', async () => {
    expect(
      (await pedir('GET', '/ventas/financiacion/configuracion', undefined, vendedor)).statusCode,
    ).toBe(200)
    expect(
      (await pedir('PUT', '/ventas/financiacion/configuracion', CONFIG, vendedor)).statusCode,
    ).toBe(403)
  })
})

describe('el plan en el borrador', () => {
  it('lo financiado deja de ser saldo, y las cuotas salen calculadas', async () => {
    const v = await ventaEnBorrador()
    const r = await guardar(v.id)
    expect(r.statusCode, r.body).toBe(200)
    const f = r.json()
    expect(f.totales).toMatchObject({
      total: '1000000.00',
      pagado: '400000.00',
      financiado: '600000.00',
      saldo: '0.00',
    })
    expect(f.plan).toMatchObject({ capital: '600000.00', cuotas: 12, documento: 'pagare' })
    expect(f.plan.detalle).toHaveLength(12)
    // 60 % nominal anual, 5 % mensual: la cuota francesa de 600.000 en 12 es 67.695,25.
    expect(f.plan.detalle[0]).toMatchObject({ importe: '67695.25', interes: '30000.00' })
    expect(Number(f.plan.tasaEfectivaAnual)).toBeCloseTo(79.59, 1)
  })

  it('sin plan, como siempre', async () => {
    const v = await ventaEnBorrador()
    const f = (await guardar(v.id, null)).json()
    expect(f.plan).toBeNull()
    expect(f.totales).toMatchObject({ financiado: '0.00', saldo: '600000.00' })
  })

  it('no financia más de lo que falta pagar', async () => {
    const v = await ventaEnBorrador()
    const r = await guardar(v.id, { ...PLAN, capital: '700000' })
    expect(r.statusCode).toBe(422)
    expect(r.json()).toMatchObject({
      code: 'PLAN_INVALIDO',
      data: { motivo: 'Se financia más de lo que falta pagar: el resto es 600000.00' },
    })
  })

  it('respeta las cuotas máximas de la concesionaria y dice por qué no', async () => {
    await configurar({ cuotasMaximas: 6 })
    const v = await ventaEnBorrador()
    const r = await guardar(v.id)
    expect(r.statusCode).toBe(422)
    expect(r.json().data.motivo).toBe('Esta concesionaria financia hasta 6 cuotas')
    expect(
      (await guardar(v.id, { ...PLAN, sistema: 'directo', tasaAnual: null })).json(),
    ).toMatchObject({
      data: { motivo: 'Falta la tasa' },
    })
  })

  it('un vencimiento en el pasado no', async () => {
    const v = await ventaEnBorrador()
    const r = await guardar(v.id, { ...PLAN, primerVencimiento: '2020-01-10' })
    expect(r.json().data.motivo).toBe('El primer vencimiento ya pasó')
  })

  it('sin el módulo de financiación, no hay plan', async () => {
    const db = api.pg.dbDuenio
    const donde = and(eq(tenantModulo.tenantId, tenantId), eq(tenantModulo.modulo, 'financiacion'))
    await db.update(tenantModulo).set({ activo: false }).where(donde)
    try {
      const v = await ventaEnBorrador()
      const r = await guardar(v.id)
      expect(r.json().data.motivo).toBe('Esta concesionaria no tiene la financiación propia')
      expect((await pedir('GET', '/ventas/financiacion/configuracion')).statusCode).toBe(403)
    } finally {
      await db.update(tenantModulo).set({ activo: true }).where(donde)
    }
  })
})

describe('al confirmar', () => {
  it('nacen las cuotas, con la mora pactada, y cambiar la configuración no las toca', async () => {
    await configurar({ punitorioDiario: 0.2, diasGracia: 3 })
    const v = await ventaEnBorrador()
    await guardar(v.id)
    const r = await pedir('POST', `/ventas/${v.id}/confirmar`, {})
    expect(r.statusCode, r.body).toBe(200)
    expect(r.json().plan).toMatchObject({ punitorioDiario: '0.2000', diasGracia: 3 })
    expect(r.json().plan.detalle).toHaveLength(12)
    expect(r.json().plan.detalle[11].vencimiento > PLAN.primerVencimiento).toBe(true)

    await configurar({ punitorioDiario: 1, diasGracia: 0 })
    const despues = (await pedir('GET', `/ventas/${v.id}`)).json()
    expect(despues.plan).toMatchObject({ punitorioDiario: '0.2000', diasGracia: 3 })
  })

  it('con un anticipo bajo el mínimo pide autorización, y el gerente la da', async () => {
    await configurar({ anticipoMinimo: 50 })
    const v = await ventaEnBorrador()
    const f = (await guardar(v.id)).json()
    expect(f.requiereAutorizacion).toBe(true)

    const sin = await pedir('POST', `/ventas/${v.id}/confirmar`, {})
    expect(sin.statusCode).toBe(409)
    expect(sin.json()).toMatchObject({
      code: 'ANTICIPO_BAJO',
      data: { anticipo: '40.0', minimo: 50 },
    })
    const vendedorAutoriza = await pedir(
      'POST',
      `/ventas/${v.id}/confirmar`,
      { autorizacion: 'Cliente de la casa' },
      vendedor,
    )
    expect(vendedorAutoriza.statusCode).toBe(403)
    const con = await pedir('POST', `/ventas/${v.id}/confirmar`, {
      autorizacion: 'Cliente de la casa',
    })
    expect(con.statusCode, con.body).toBe(200)
  })

  it('la venta financiada se anula mientras no tenga recibos', async () => {
    const v = await ventaEnBorrador()
    await guardar(v.id)
    await pedir('POST', `/ventas/${v.id}/confirmar`, {})
    const r = await pedir('POST', `/ventas/${v.id}/anular`, { motivo: 'Se arrepintió' })
    expect(r.statusCode, r.body).toBe(200)
    expect(r.json().estado).toBe('anulada')
  })
})

/** Hoy en Argentina, corrido `dias`: como cuenta la API. */
const diaArgentino = (dias: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
    new Date(Date.now() + dias * 86_400_000),
  )

describe('la cobranza', () => {
  /** Tres cuotas de 200.000 sin interés, con la primera vencida hace diez días. */
  async function creditoAtrasado() {
    await configurar({ punitorioDiario: 0.1, diasGracia: 0 })
    const v = await ventaEnBorrador()
    await guardar(v.id, { ...PLAN, sistema: 'sin_interes', tasaAnual: null, cuotas: 3 })
    expect((await pedir('POST', `/ventas/${v.id}/confirmar`, {})).statusCode).toBe(200)
    await api.pg.dbDuenio
      .update(ventaCuota)
      .set({ vencimiento: diaArgentino(-10) })
      .where(and(eq(ventaCuota.ventaId, v.id), eq(ventaCuota.numero, 1)))
    return v.id
  }
  const cobrar = (id: string, importe: string, token = gerente) =>
    pedir('POST', `/cobranza/creditos/${id}/cobros`, { importe, medio: 'efectivo' }, token)

  it('la cuota vencida corre punitorio, y el crédito sale entre los atrasados', async () => {
    const id = await creditoAtrasado()
    const f = (await pedir('GET', `/cobranza/creditos/${id}`)).json()
    expect(f).toMatchObject({
      situacion: 'atrasado',
      cuotasVencidas: 1,
      diasAtraso: 10,
      saldo: '600000.00',
      vencido: '202000.00',
      deudaTotal: '602000.00',
      punitorioDiario: '0.1000',
    })
    expect(f.cuotasDetalle[0]).toMatchObject({ estado: 'vencida', punitorioPendiente: '2000.00' })
    const atrasados = (await pedir('GET', '/cobranza/creditos?situacion=atrasado')).json()
    expect(atrasados.datos.map((c: { ventaId: string }) => c.ventaId)).toContain(id)
  })

  it('el cajero cobra: primero el punitorio, después la cuota, y queda al día', async () => {
    const id = await creditoAtrasado()
    const r = await cobrar(id, '202000', cajero)
    expect(r.statusCode, r.body).toBe(201)
    const f = r.json()
    expect(f.situacion).toBe('al_dia')
    expect(f.cuotasPagadas).toBe(1)
    expect(f.recibos[0]).toMatchObject({
      importe: '202000.00',
      medio: 'efectivo',
      estado: 'vigente',
      imputaciones: [{ cuota: 1, punitorio: '2000.00', aCuota: '200000.00' }],
    })
  })

  it('no cobra más de lo que se debe hoy', async () => {
    const id = await creditoAtrasado()
    const r = await cobrar(id, '700000')
    expect(r.statusCode).toBe(422)
    expect(r.json()).toMatchObject({
      code: 'MAS_DE_LO_QUE_DEBE',
      data: { deudaTotal: '602000.00' },
    })
  })

  it('los recibos se anulan del último para atrás, y con recibos la venta no se anula', async () => {
    const id = await creditoAtrasado()
    const primero = (await cobrar(id, '100000')).json().recibos[0]
    const segundo = (await cobrar(id, '50000')).json().recibos[0]

    expect(
      (await pedir('POST', `/ventas/${id}/anular`, { motivo: 'Se arrepintió' })).json(),
    ).toMatchObject({
      code: 'CON_COBROS',
    })
    const delMedio = await pedir('POST', `/cobranza/cobros/${primero.id}/anular`, {
      motivo: 'Se cargó dos veces',
    })
    expect(delMedio.statusCode).toBe(409)
    expect(delMedio.json()).toMatchObject({
      code: 'NO_ES_EL_ULTIMO',
      data: { numero: segundo.numero },
    })

    const anulado = await pedir('POST', `/cobranza/cobros/${segundo.id}/anular`, {
      motivo: 'Se cargó dos veces',
    })
    expect(anulado.statusCode, anulado.body).toBe(200)
    expect(anulado.json().recibos[0]).toMatchObject({
      estado: 'anulado',
      anulacionMotivo: 'Se cargó dos veces',
    })
    // Lo anulado deja de contar: vuelve a deberse.
    expect(anulado.json().cuotasDetalle[0].pagado).toBe('98000.00')
  })

  it('el cajero no anula recibos', async () => {
    const id = await creditoAtrasado()
    const recibo = (await cobrar(id, '1000')).json().recibos[0]
    const r = await pedir(
      'POST',
      `/cobranza/cobros/${recibo.id}/anular`,
      { motivo: 'Me equivoqué' },
      cajero,
    )
    expect(r.statusCode).toBe(403)
  })
})

describe('el aviso de mora', () => {
  it('le manda por mail lo vencido, con el punitorio, y queda en la auditoría', async () => {
    await configurar({ punitorioDiario: 0.1, diasGracia: 0 })
    const v = await ventaEnBorrador()
    await guardar(v.id, { ...PLAN, sistema: 'sin_interes', tasaAnual: null, cuotas: 3 })
    await pedir('POST', `/ventas/${v.id}/confirmar`, {})

    const alDia = await pedir('POST', `/cobranza/creditos/${v.id}/aviso`, {
      email: 'marta@rios.test',
    })
    expect(alDia.json()).toMatchObject({ code: 'AL_DIA' })

    await api.pg.dbDuenio
      .update(ventaCuota)
      .set({ vencimiento: diaArgentino(-10) })
      .where(and(eq(ventaCuota.ventaId, v.id), eq(ventaCuota.numero, 1)))
    enviados.length = 0
    const r = await pedir('POST', `/cobranza/creditos/${v.id}/aviso`, { email: 'marta@rios.test' })
    expect(r.statusCode, r.body).toBe(200)
    expect(enviados).toHaveLength(1)
    expect(enviados[0]?.para).toBe('marta@rios.test')
    expect(enviados[0]?.asunto).toMatch(/^Cuotas vencidas/)
    expect(enviados[0]?.texto).toContain('Hola, Ríos, Marta:')
    expect(enviados[0]?.texto).toContain('$ 202.000,00')
    expect(enviados[0]?.texto).toContain('más $ 2.000,00 de punitorio')
  })
})

describe('los papeles', () => {
  it('el recibo sale en PDF, y los pagarés uno por cuota si el plan se documentó así', async () => {
    const v = await ventaEnBorrador()
    await guardar(v.id, { ...PLAN, sistema: 'sin_interes', tasaAnual: null, cuotas: 3 })
    await pedir('POST', `/ventas/${v.id}/confirmar`, {})
    const f = (
      await pedir('POST', `/cobranza/creditos/${v.id}/cobros`, {
        importe: '1000',
        medio: 'transferencia',
      })
    ).json()

    const recibo = await pedir('GET', `/cobranza/cobros/${f.recibos[0].id}/pdf`)
    expect(recibo.statusCode, recibo.body).toBe(200)
    expect(recibo.headers['content-type']).toContain('application/pdf')
    expect(recibo.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')

    const pagares = await pedir('GET', `/cobranza/creditos/${v.id}/pagares`)
    expect(pagares.statusCode, pagares.body).toBe(200)
    expect(pagares.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('sin pagarés en el plan, no los imprime', async () => {
    const v = await ventaEnBorrador()
    await guardar(v.id, { ...PLAN, documento: 'ninguno' })
    await pedir('POST', `/ventas/${v.id}/confirmar`, {})
    const r = await pedir('GET', `/cobranza/creditos/${v.id}/pagares`)
    expect(r.statusCode).toBe(409)
    expect(r.json()).toMatchObject({ code: 'SIN_PAGARES' })
  })
})
