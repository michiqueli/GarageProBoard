import {
  DOCUMENTOS_CREDITO,
  ESTADOS_VENTA,
  FRECUENCIAS_CUOTAS,
  MAXIMO_CUOTAS,
  MAXIMO_MOTIVO_CARTERA,
  MEDIOS_PAGO_VENTA,
  MINIMO_MOTIVO_CARTERA,
  MONEDAS_UNIDAD,
  SISTEMAS_CUOTAS,
  TIPOS_CONCEPTO_VENTA,
} from '@gpb/core'
import { z } from 'zod'
import { conPermiso } from './acceso.ts'
import { importe, paginado } from './comunes.ts'

const TAG = 'Ventas'
const moneda = z.enum(MONEDAS_UNIDAD)
const persona = z.object({ id: z.uuid(), nombre: z.string() })
const conId = z.object({ id: z.uuid() })
const positivo = importe.refine((v) => Number(v) > 0, 'Tiene que ser mayor a cero')
const motivo = z
  .string()
  .trim()
  .min(MINIMO_MOTIVO_CARTERA, 'Decí por qué: queda escrito')
  .max(MAXIMO_MOTIVO_CARTERA)
const texto = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo)
    .nullish()
    .transform((v) => v || null)

/** Los códigos de alícuota de IVA de AFIP que puede llevar un renglón. */
const alicuota = z
  .number()
  .int()
  .refine((n) => [3, 4, 5, 6, 8, 9].includes(n), 'Esa alícuota no existe')

export const configVentas = z.object({
  descuentoMaximo: z.number().min(0).max(100).nullable(),
  exigeSaldoCero: z.boolean(),
  gastosEnFactura: z.boolean(),
  alicuota0km: alicuota,
  alicuotaUsado: alicuota,
  alicuotaGastos: alicuota,
  entregaExigeFactura: z.boolean(),
  entregaExigeSaldo: z.boolean(),
  entregaExigePreparacion: z.boolean(),
  entregaExigePatente: z.boolean(),
  tareasPreparacion: z
    .array(z.string().trim().min(1, 'Una tarea sin nombre no sirve').max(80))
    .max(20),
})

/** Dónde está la venta confirmada: le falta la factura, la entrega, o ya terminó. */
export const ETAPAS_VENTA = ['por_facturar', 'por_entregar', 'entregada'] as const

/** Cómo financia la concesionaria. Ver `docs/tecnicos/ventas-de-unidades.md`, paso 3 b. */
export const configFinanciacion = z.object({
  sistema: z.enum(SISTEMAS_CUOTAS),
  tasaAnual: z.number().min(0).max(999).nullable(),
  cuotasMaximas: z.number().int().min(1).max(MAXIMO_CUOTAS),
  frecuencia: z.enum(FRECUENCIAS_CUOTAS),
  anticipoMinimo: z.number().min(0).max(100).nullable(),
  punitorioDiario: z.number().gt(0).max(99).nullable(),
  diasGracia: z.number().int().min(0).max(365),
  documento: z.enum(DOCUMENTOS_CREDITO),
})

const cuotaDelPlan = z.object({
  numero: z.number().int(),
  vencimiento: z.iso.date(),
  capital: z.string(),
  interes: z.string(),
  importe: z.string(),
})

/** El plan de cuotas propio de una venta, con las cuotas que salen de él. */
export const planVenta = z.object({
  capital: z.string(),
  sistema: z.enum(SISTEMAS_CUOTAS),
  tasaAnual: z.string().nullable(),
  importeCuota: z.string().nullable(),
  cuotas: z.number().int(),
  frecuencia: z.enum(FRECUENCIAS_CUOTAS),
  primerVencimiento: z.iso.date(),
  documento: z.enum(DOCUMENTOS_CREDITO),
  /** Lo pactado para la mora; en el borrador, lo que dice hoy la configuración. */
  punitorioDiario: z.string().nullable(),
  diasGracia: z.number().int(),
  detalle: z.array(cuotaDelPlan),
  interesTotal: z.string(),
  totalCuotas: z.string(),
  tasaEfectivaAnual: z.string().nullable(),
})

export const ventaResumen = z.object({
  id: z.uuid(),
  numero: z.number().int(),
  estado: z.enum(ESTADOS_VENTA),
  unidad: z.object({
    id: z.uuid(),
    nombre: z.string(),
    dominio: z.string().nullable(),
    chasis: z.string(),
  }),
  cliente: persona,
  vendedor: z.string().nullable(),
  sucursal: z.string(),
  fecha: z.iso.date(),
  moneda,
  total: z.string(),
  saldo: z.string(),
  /** Sólo de las confirmadas. */
  etapa: z.enum(ETAPAS_VENTA).nullable(),
  entregaProgramada: z.iso.datetime().nullable(),
})

const concepto = z.object({
  tipo: z.enum(TIPOS_CONCEPTO_VENTA),
  descripcion: z.string(),
  importe: z.string(),
  moneda,
  cotizacion: z.string().nullable(),
  /** Si es un porcentaje del precio; el importe ya viene calculado. */
  porcentaje: z.string().nullable(),
})

const pago = z.object({
  medio: z.enum(MEDIOS_PAGO_VENTA),
  importe: z.string(),
  moneda,
  cotizacion: z.string().nullable(),
  detalle: z.string().nullable(),
  entidad: z.string().nullable(),
  cuotas: z.number().int().nullable(),
  unidadUsada: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  reservaId: z.uuid().nullable(),
})

export const ventaFicha = ventaResumen.extend({
  precio: z.string(),
  observaciones: z.string().nullable(),
  conceptos: z.array(concepto),
  pagos: z.array(pago),
  totales: z.object({
    precio: z.string(),
    gastosCliente: z.string(),
    descuentos: z.string(),
    total: z.string(),
    pagado: z.string(),
    financiado: z.string(),
    saldo: z.string(),
    descuentoPorcentaje: z.string(),
    sinConvertir: z.number().int(),
    /** Sólo para quien puede ver lo que costó la unidad. */
    rentabilidad: z
      .object({
        costoUnidad: z.string(),
        costosVenta: z.string(),
        margen: z.string(),
        margenPorcentaje: z.string().nullable(),
      })
      .nullable(),
  }),
  /** Si se financia en cuotas con la concesionaria. */
  plan: planVenta.nullable(),
  /** Si para confirmarla hace falta autorización, por el descuento o por el anticipo. */
  requiereAutorizacion: z.boolean(),
  autorizacionMotivo: z.string().nullable(),
  anulacionMotivo: z.string().nullable(),
  /** La factura vigente de la venta: la que no se anuló con nota de crédito. */
  factura: z
    .object({ id: z.uuid(), nombre: z.string(), numero: z.string(), fecha: z.iso.date() })
    .nullable(),
  entrega: z.object({
    programada: z.iso.datetime().nullable(),
    entregadaEn: z.iso.datetime().nullable(),
    recibio: z.string().nullable(),
    observaciones: z.string().nullable(),
    autorizacion: z.string().nullable(),
    preparacion: z.array(
      z.object({
        orden: z.number().int(),
        tarea: z.string(),
        hechaEn: z.iso.datetime().nullable(),
        hechaPor: z.string().nullable(),
      }),
    ),
    /** Lo que falta para entregarla, dicho para quien la entrega. Vacío: se puede. */
    faltan: z.array(z.string()),
  }),
})

/** Un importe fijo, o un porcentaje del precio: con porcentaje, el importe lo calcula la API. */
const conceptoEntrada = z
  .object({
    tipo: z.enum(TIPOS_CONCEPTO_VENTA),
    descripcion: z.string().trim().min(1, 'Falta la descripción').max(200),
    importe: positivo.nullish(),
    porcentaje: positivo.refine((v) => Number(v) <= 100, 'Es un porcentaje: hasta 100').nullish(),
    moneda,
    cotizacion: positivo.nullish(),
  })
  .refine((c) => Boolean(c.importe) !== Boolean(c.porcentaje), {
    path: ['importe'],
    message: 'Va el importe o el porcentaje del precio, uno de los dos',
  })

const pagoEntrada = z
  .object({
    medio: z.enum(MEDIOS_PAGO_VENTA),
    importe: positivo,
    moneda,
    cotizacion: positivo.nullish(),
    detalle: texto(200),
    entidad: texto(100),
    cuotas: z.number().int().min(1).max(120).nullish(),
    unidadUsadaId: z.uuid().nullish(),
    reservaId: z.uuid().nullish(),
  })
  .refine((p) => p.medio !== 'usado' || p.unidadUsadaId, {
    path: ['unidadUsadaId'],
    message: 'Elegí el usado que entra en parte de pago',
  })

/** El plan de cuotas, como se arma en el borrador. Las cuotas las calcula la API. */
const planEntrada = z.object({
  capital: positivo,
  sistema: z.enum(SISTEMAS_CUOTAS),
  tasaAnual: importe.refine((v) => Number(v) >= 0, 'La tasa no puede ser negativa').nullish(),
  importeCuota: positivo.nullish(),
  cuotas: z.number().int().min(1).max(MAXIMO_CUOTAS),
  frecuencia: z.enum(FRECUENCIAS_CUOTAS),
  primerVencimiento: z.iso.date(),
  documento: z.enum(DOCUMENTOS_CREDITO),
})

const PLAN_INVALIDO = {
  PLAN_INVALIDO: {
    status: 422,
    message: 'El plan de cuotas no se puede armar así',
    data: z.object({ motivo: z.string() }),
  },
} as const

const NO_ENCONTRADA = { NO_ENCONTRADA: { status: 404, message: 'Esa venta no existe' } } as const
const ESTADO_INVALIDO = {
  ESTADO_INVALIDO: { status: 409, message: 'Confirmada ya no se modifica: anulala y hacé otra' },
} as const
const DATO_INVALIDO = {
  DATO_INVALIDO: {
    status: 422,
    message: 'El cliente, el usado o la reserva no existen, o el usado no está en stock',
  },
} as const

/** La operación de venta. Ver `docs/tecnicos/ventas-de-unidades.md`, paso 3. */
export const contratoVentas = {
  config: conPermiso('ventas', 'ver', 'Venta')
    .route({
      method: 'GET',
      path: '/ventas/configuracion',
      tags: [TAG],
      operationId: 'configuracionDeVentas',
      summary: 'Cómo trabaja las ventas esta concesionaria',
    })
    .output(configVentas),

  guardarConfig: conPermiso('ventas', 'configurar', 'Venta')
    .route({
      method: 'PUT',
      path: '/ventas/configuracion',
      tags: [TAG],
      operationId: 'guardarConfiguracionDeVentas',
      summary: 'Elegir cómo trabaja las ventas',
    })
    .input(configVentas)
    .output(configVentas),

  configFinanciacion: conPermiso('financiacion', 'ver', 'Venta')
    .route({
      method: 'GET',
      path: '/ventas/financiacion/configuracion',
      tags: [TAG],
      operationId: 'configuracionDeFinanciacion',
      summary: 'Cómo financia esta concesionaria',
    })
    .output(configFinanciacion),

  guardarConfigFinanciacion: conPermiso('financiacion', 'configurar', 'Venta')
    .route({
      method: 'PUT',
      path: '/ventas/financiacion/configuracion',
      tags: [TAG],
      operationId: 'guardarConfiguracionDeFinanciacion',
      summary: 'Elegir cómo financia',
    })
    .input(configFinanciacion)
    .output(configFinanciacion),

  listar: conPermiso('ventas', 'ver', 'Venta')
    .route({
      method: 'GET',
      path: '/ventas',
      tags: [TAG],
      operationId: 'listarVentas',
      summary: 'Las ventas, las más nuevas primero',
      description: 'Por omisión, las vivas: en borrador y confirmadas.',
    })
    .input(
      paginado.extend({
        estado: z.enum([...ESTADOS_VENTA, ...ETAPAS_VENTA, 'vivas', 'todas']).default('vivas'),
        buscar: z.string().trim().max(60).optional(),
      }),
    )
    .output(z.object({ datos: z.array(ventaResumen), total: z.number().int() })),

  ficha: conPermiso('ventas', 'ver', 'Venta')
    .route({
      method: 'GET',
      path: '/ventas/{id}',
      tags: [TAG],
      operationId: 'fichaVenta',
      summary: 'Una venta, con sus conceptos, sus pagos y lo que deja',
    })
    .input(conId)
    .errors(NO_ENCONTRADA)
    .output(ventaFicha),

  crear: conPermiso('ventas', 'crear', 'Venta')
    .route({
      method: 'POST',
      path: '/ventas',
      tags: [TAG],
      operationId: 'crearVenta',
      summary: 'Empezar la venta de una unidad, en borrador',
      successStatus: 201,
      description:
        'Arranca con el precio de la unidad y, si el comprador la tenía reservada con seña, ' +
        'con esa seña como primer pago.',
    })
    .input(z.object({ unidadId: z.uuid(), clienteId: z.uuid() }))
    .errors({
      ...DATO_INVALIDO,
      UNIDAD_NO_DISPONIBLE: {
        status: 409,
        message: 'Esa unidad no está en stock o ya tiene una venta en curso',
      },
    })
    .output(ventaFicha),

  guardar: conPermiso('ventas', 'editar', 'Venta')
    .route({
      method: 'PUT',
      path: '/ventas/{id}',
      tags: [TAG],
      operationId: 'guardarVenta',
      summary: 'Guardar el borrador entero: precio, conceptos y pagos',
    })
    .input(
      conId.extend({
        clienteId: z.uuid(),
        precio: importe.refine((v) => Number(v) >= 0, 'El precio no puede ser negativo'),
        moneda,
        observaciones: texto(1000),
        conceptos: z.array(conceptoEntrada).max(50),
        pagos: z.array(pagoEntrada).max(50),
        /** El resto en cuotas con la concesionaria. Pide el módulo de financiación propia. */
        plan: planEntrada.nullish(),
      }),
    )
    .errors({ ...NO_ENCONTRADA, ...ESTADO_INVALIDO, ...DATO_INVALIDO, ...PLAN_INVALIDO })
    .output(ventaFicha),

  confirmar: conPermiso('ventas', 'editar', 'Venta')
    .route({
      method: 'POST',
      path: '/ventas/{id}/confirmar',
      tags: [TAG],
      operationId: 'confirmarVenta',
      summary: 'Confirmar la venta: la unidad queda vendida',
      description:
        'Las reservas de la unidad se cierran: la del comprador queda cumplida, las demás ' +
        'liberadas. Pasar el descuento máximo pide la acción `autorizar` y un motivo.',
    })
    .input(conId.extend({ autorizacion: motivo.nullish() }))
    .errors({
      ...NO_ENCONTRADA,
      ...ESTADO_INVALIDO,
      SALDO_PENDIENTE: {
        status: 409,
        message: 'Esta concesionaria confirma sólo con todo pagado',
        data: z.object({ saldo: z.string() }),
      },
      REQUIERE_AUTORIZACION: {
        status: 409,
        message: 'El descuento pasa el máximo: hace falta autorización',
        data: z.object({ descuento: z.string(), maximo: z.number() }),
      },
      ANTICIPO_BAJO: {
        status: 409,
        message: 'El anticipo no llega al mínimo: hace falta autorización',
        data: z.object({ anticipo: z.string(), minimo: z.number() }),
      },
      ...PLAN_INVALIDO,
      SIN_AUTORIZACION: {
        status: 403,
        message: 'Autorizar un descuento mayor lo hace quien tenga ese permiso',
      },
      RESERVADA_PARA_OTRO: {
        status: 409,
        message: 'La unidad está reservada para otro cliente',
        data: z.object({ cliente: z.string() }),
      },
      UNIDAD_NO_DISPONIBLE: { status: 409, message: 'La unidad ya no está en stock' },
    })
    .output(ventaFicha),

  paraFacturar: conPermiso('ventas', 'ver', 'Venta')
    .route({
      method: 'GET',
      path: '/ventas/{id}/para-facturar',
      tags: [TAG],
      operationId: 'ventaParaFacturar',
      summary: 'Lo que lleva la factura de la venta, para cargarlo en la caja',
      description:
        'La unidad al precio con el descuento aplicado, y los gastos del cliente si la ' +
        'concesionaria los factura. Una venta en dólares se factura en pesos: pide la cotización.',
    })
    .input(
      conId.extend({
        cotizacion: positivo.optional(),
      }),
    )
    .errors({
      ...NO_ENCONTRADA,
      NO_FACTURABLE: {
        status: 409,
        message: 'Sólo se factura una venta confirmada que todavía no tiene factura',
      },
      FALTA_COTIZACION: {
        status: 422,
        message: 'La venta es en dólares: escribí la cotización para facturarla en pesos',
      },
    })
    .output(
      z.object({
        cliente: z.object({ id: z.uuid(), razonSocial: z.string() }),
        condicionVenta: z.string(),
        renglones: z.array(
          z.object({
            descripcion: z.string(),
            precioUnitario: z.string(),
            codigoAlicuota: z.number().int(),
          }),
        ),
      }),
    ),

  programarEntrega: conPermiso('ventas', 'editar', 'Venta')
    .route({
      method: 'PUT',
      path: '/ventas/{id}/entrega',
      tags: [TAG],
      operationId: 'programarEntrega',
      summary: 'Cuándo se le entrega la unidad al cliente',
    })
    .input(conId.extend({ programada: z.iso.datetime({ offset: true }).nullable() }))
    .errors({ ...NO_ENCONTRADA, ...ESTADO_INVALIDO })
    .output(ventaFicha),

  marcarTarea: conPermiso('ventas', 'editar', 'Venta')
    .route({
      method: 'PUT',
      path: '/ventas/{id}/preparacion/{orden}',
      tags: [TAG],
      operationId: 'marcarTareaDePreparacion',
      summary: 'Tildar o destildar una tarea de la preparación',
    })
    .input(conId.extend({ orden: z.coerce.number().int().min(1), hecha: z.boolean() }))
    .errors({ ...NO_ENCONTRADA, ...ESTADO_INVALIDO })
    .output(ventaFicha),

  entregar: conPermiso('ventas', 'editar', 'Venta')
    .route({
      method: 'POST',
      path: '/ventas/{id}/entregar',
      tags: [TAG],
      operationId: 'entregarUnidad',
      summary: 'Entregarle la unidad al cliente',
      description:
        'Lo que la concesionaria exige y falte —la factura, el saldo, la preparación— pide la ' +
        'acción `autorizar` y un motivo.',
    })
    .input(
      conId.extend({
        recibio: z.string().trim().min(3, 'Decí quién la retira').max(120),
        observaciones: texto(1000),
        autorizacion: motivo.nullish(),
      }),
    )
    .errors({
      ...NO_ENCONTRADA,
      ...ESTADO_INVALIDO,
      FALTAN_REQUISITOS: {
        status: 409,
        message: 'Para entregarla falta algo de lo que pide la concesionaria',
        data: z.object({ faltan: z.array(z.string()) }),
      },
      SIN_AUTORIZACION: {
        status: 403,
        message: 'Entregar sin todo lo que se pide lo autoriza quien tenga ese permiso',
      },
    })
    .output(ventaFicha),

  anular: conPermiso('ventas', 'anular', 'Venta')
    .route({
      method: 'POST',
      path: '/ventas/{id}/anular',
      tags: [TAG],
      operationId: 'anularVenta',
      summary: 'Anular una venta, con motivo',
      description: 'Si estaba confirmada, la unidad vuelve a estar disponible.',
    })
    .input(conId.extend({ motivo }))
    .errors({
      ...NO_ENCONTRADA,
      ...ESTADO_INVALIDO,
      FACTURADA: {
        status: 409,
        message: 'Está facturada: anulá la factura con una nota de crédito primero',
      },
      ENTREGADA: { status: 409, message: 'La unidad ya se entregó: una entrega no se anula' },
      CON_COBROS: {
        status: 409,
        message: 'Tiene cuotas cobradas: anulá sus recibos primero',
      },
    })
    .output(ventaFicha),
}
