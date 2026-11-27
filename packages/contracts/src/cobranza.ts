import { MAXIMO_MOTIVO_CARTERA, MINIMO_MOTIVO_CARTERA, MONEDAS_UNIDAD } from '@gpb/core'
import { z } from 'zod'
import { conPermiso } from './acceso.ts'
import { importe, paginado } from './comunes.ts'

const TAG = 'Cobranza'
const moneda = z.enum(MONEDAS_UNIDAD)
const conId = z.object({ id: z.uuid() })

export const MEDIOS_COBRO = ['efectivo', 'transferencia', 'cheque', 'tarjeta', 'otro'] as const
export const SITUACIONES_CREDITO = ['al_dia', 'atrasado', 'cancelado'] as const

/** Un crédito es una venta confirmada con plan propio: se nombra por la venta. */
export const creditoResumen = z.object({
  ventaId: z.uuid(),
  numero: z.number().int(),
  cliente: z.object({ id: z.uuid(), nombre: z.string() }),
  unidad: z.string(),
  moneda,
  capital: z.string(),
  /** Lo que falta de las cuotas, sin punitorios. */
  saldo: z.string(),
  /** Lo vencido con sus punitorios: lo que hay que cobrar para que quede al día. */
  vencido: z.string(),
  deudaTotal: z.string(),
  cuotas: z.number().int(),
  cuotasPagadas: z.number().int(),
  cuotasVencidas: z.number().int(),
  diasAtraso: z.number().int(),
  proximoVencimiento: z.iso.date().nullable(),
  situacion: z.enum(SITUACIONES_CREDITO),
})

const imputacion = z.object({ cuota: z.number().int(), punitorio: z.string(), aCuota: z.string() })

export const reciboCobro = z.object({
  id: z.uuid(),
  numero: z.number().int(),
  fecha: z.iso.date(),
  importe: z.string(),
  moneda,
  medio: z.enum(MEDIOS_COBRO),
  detalle: z.string().nullable(),
  estado: z.enum(['vigente', 'anulado']),
  anulacionMotivo: z.string().nullable(),
  cobradoPor: z.string(),
  imputaciones: z.array(imputacion),
})

export const creditoFicha = creditoResumen.extend({
  /** El correo del cliente, para proponerlo en el aviso. */
  emailCliente: z.string().nullable(),
  sistema: z.string(),
  tasaAnual: z.string().nullable(),
  frecuencia: z.string(),
  documento: z.string(),
  punitorioDiario: z.string().nullable(),
  diasGracia: z.number().int(),
  cuotasDetalle: z.array(
    z.object({
      numero: z.number().int(),
      vencimiento: z.iso.date(),
      importe: z.string(),
      pagado: z.string(),
      pendiente: z.string(),
      punitorioCobrado: z.string(),
      punitorioPendiente: z.string(),
      diasAtraso: z.number().int(),
      estado: z.enum(['pagada', 'vencida', 'a_vencer']),
    }),
  ),
  recibos: z.array(reciboCobro),
})

const NO_ENCONTRADO = {
  NO_ENCONTRADO: { status: 404, message: 'Esa venta no tiene un plan de cuotas confirmado' },
} as const

/**
 * La cobranza de la financiación propia: los créditos, su cuenta corriente y los recibos. Ver
 * `docs/tecnicos/ventas-de-unidades.md`, paso 3 b.
 */
export const contratoCobranza = {
  listar: conPermiso('financiacion', 'ver', 'Cobro')
    .route({
      method: 'GET',
      path: '/cobranza/creditos',
      tags: [TAG],
      operationId: 'listarCreditos',
      summary: 'Los créditos de la financiación propia, los más atrasados primero',
      description: 'Por omisión, los que tienen algo que cobrar: al día y atrasados.',
    })
    .input(
      paginado.extend({
        situacion: z.enum([...SITUACIONES_CREDITO, 'vivos', 'todos']).default('vivos'),
        clienteId: z.uuid().optional(),
        buscar: z.string().trim().max(60).optional(),
      }),
    )
    .output(z.object({ datos: z.array(creditoResumen), total: z.number().int() })),

  ficha: conPermiso('financiacion', 'ver', 'Cobro')
    .route({
      method: 'GET',
      path: '/cobranza/creditos/{id}',
      tags: [TAG],
      operationId: 'fichaCredito',
      summary: 'La cuenta corriente de un crédito: cuota por cuota, y sus recibos',
    })
    .input(conId)
    .errors(NO_ENCONTRADO)
    .output(creditoFicha),

  cobrar: conPermiso('financiacion', 'crear', 'Cobro')
    .route({
      method: 'POST',
      path: '/cobranza/creditos/{id}/cobros',
      tags: [TAG],
      operationId: 'cobrarCuotas',
      summary: 'Cobrar: un recibo que se imputa a las cuotas más viejas',
      successStatus: 201,
      description:
        'Cada cobro paga primero el punitorio de la cuota más vieja y después la cuota. Lo que ' +
        'sobra va a las que siguen. No se cobra más de lo que se debe hoy.',
    })
    .input(
      conId.extend({
        importe: importe.refine((v) => Number(v) > 0, 'Tiene que ser mayor a cero'),
        medio: z.enum(MEDIOS_COBRO),
        detalle: z
          .string()
          .trim()
          .max(200)
          .nullish()
          .transform((v) => v || null),
      }),
    )
    .errors({
      ...NO_ENCONTRADO,
      MAS_DE_LO_QUE_DEBE: {
        status: 422,
        message: 'Es más de lo que debe hoy',
        data: z.object({ deudaTotal: z.string() }),
      },
    })
    .output(creditoFicha),

  avisar: conPermiso('financiacion', 'ver', 'Cobro')
    .route({
      method: 'POST',
      path: '/cobranza/creditos/{id}/aviso',
      tags: [TAG],
      operationId: 'avisarMora',
      summary: 'Mandarle al cliente por mail lo que tiene vencido',
      description: 'Queda en la auditoría de la venta a quién se mandó y cuándo.',
    })
    .input(conId.extend({ email: z.email('Ese correo no es válido') }))
    .errors({
      ...NO_ENCONTRADO,
      AL_DIA: { status: 409, message: 'No tiene nada vencido: no hay de qué avisarle' },
      CORREO_NO_CONFIGURADO: {
        status: 503,
        message: 'El servidor no tiene configurado el correo saliente. Avisale a soporte',
      },
      CORREO_NO_ENVIADO: {
        status: 502,
        message: 'El servidor de correo no aceptó el mensaje. Probá de nuevo en un rato',
      },
    })
    .output(z.object({ enviadoA: z.string() })),

  reciboPdf: conPermiso('financiacion', 'ver', 'Cobro')
    .route({
      method: 'GET',
      path: '/cobranza/cobros/{id}/pdf',
      tags: [TAG],
      operationId: 'pdfRecibo',
      summary: 'El recibo impreso: original y duplicado en una hoja',
      description: 'Un recibo anulado también se imprime, marcado como anulado.',
    })
    .input(conId)
    .errors({ NO_ENCONTRADO: { status: 404, message: 'Ese recibo no existe' } })
    .output(z.file()),

  pagares: conPermiso('financiacion', 'ver', 'Cobro')
    .route({
      method: 'GET',
      path: '/cobranza/creditos/{id}/pagares',
      tags: [TAG],
      operationId: 'pagaresCredito',
      summary: 'Los pagarés del crédito, uno por cuota, para que firme el cliente',
    })
    .input(conId)
    .errors({
      ...NO_ENCONTRADO,
      SIN_PAGARES: {
        status: 409,
        message: 'Este crédito no se documentó con pagarés: lo dice su plan',
      },
    })
    .output(z.file()),

  anularCobro: conPermiso('financiacion', 'anular', 'Cobro')
    .route({
      method: 'POST',
      path: '/cobranza/cobros/{id}/anular',
      tags: [TAG],
      operationId: 'anularCobro',
      summary: 'Anular un recibo, con motivo',
      description:
        'Del último para atrás: anular uno del medio cambiaría a qué cuotas fueron los que ' +
        'vinieron después, que ya están impresos.',
    })
    .input(
      conId.extend({
        motivo: z
          .string()
          .trim()
          .min(MINIMO_MOTIVO_CARTERA, 'Decí por qué: queda escrito')
          .max(MAXIMO_MOTIVO_CARTERA),
      }),
    )
    .errors({
      NO_ENCONTRADO: { status: 404, message: 'Ese recibo no existe o ya está anulado' },
      NO_ES_EL_ULTIMO: {
        status: 409,
        message: 'Se anula del último para atrás: primero el recibo más nuevo de este crédito',
        data: z.object({ numero: z.number().int() }),
      },
    })
    .output(creditoFicha),
}
