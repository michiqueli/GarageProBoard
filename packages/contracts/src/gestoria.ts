import {
  CARGOS_GASTO,
  ESTADOS_TRAMITE,
  MAXIMO_MOTIVO_CARTERA,
  MINIMO_MOTIVO_CARTERA,
  MONEDAS_UNIDAD,
  MOVIMIENTOS_GESTOR,
  TIPOS_TRAMITE,
} from '@gpb/core'
import { z } from 'zod'
import { conPermiso } from './acceso.ts'
import { dominio, importe, paginado } from './comunes.ts'

const TAG = 'Gestoría'
const conId = z.object({ id: z.uuid() })
const positivo = importe.refine((v) => Number(v) > 0, 'Tiene que ser mayor a cero')
const fecha = z.iso.date()
const texto = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo)
    .nullish()
    .transform((v) => v || null)
const motivo = z
  .string()
  .trim()
  .min(MINIMO_MOTIVO_CARTERA, 'Decí por qué: queda escrito')
  .max(MAXIMO_MOTIVO_CARTERA)

export const gestorDatos = z.object({
  id: z.uuid(),
  nombre: z.string(),
  cuit: z.string().nullable(),
  telefono: z.string().nullable(),
  email: z.string().nullable(),
  interno: z.boolean(),
  activo: z.boolean(),
  /** Lo que el gestor tiene de la concesionaria sin rendir; negativo, lo que se le debe. */
  saldo: z.string(),
  tramitesVivos: z.number().int(),
})

const gestorEntrada = z.object({
  nombre: z.string().trim().min(2, 'Falta el nombre').max(120),
  cuit: texto(13),
  telefono: texto(40),
  email: z
    .email('Ese correo no es válido')
    .nullish()
    .or(z.literal(''))
    .transform((v) => v || null),
  interno: z.boolean(),
  activo: z.boolean().default(true),
})

export const tramiteResumen = z.object({
  id: z.uuid(),
  numero: z.number().int(),
  tipo: z.enum(TIPOS_TRAMITE),
  estado: z.enum(ESTADOS_TRAMITE),
  vehiculo: z.object({
    id: z.uuid(),
    nombre: z.string(),
    dominio: z.string().nullable(),
    chasis: z.string(),
  }),
  titular: z.object({ id: z.uuid(), nombre: z.string() }),
  gestor: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  venta: z.object({ id: z.uuid(), numero: z.number().int() }).nullable(),
  registro: z.string().nullable(),
  /** Desde cuándo está en el estado que está: lo que la gestoría mira para reclamar. */
  desde: z.iso.date(),
})

const gasto = z.object({
  concepto: z.string(),
  importe: z.string(),
  cargo: z.enum(CARGOS_GASTO),
})

export const tramiteFicha = tramiteResumen.extend({
  presentadoEn: fecha.nullable(),
  observacion: z.string().nullable(),
  inscriptoEn: fecha.nullable(),
  dominioAsignado: z.string().nullable(),
  entregadoEn: fecha.nullable(),
  entregadoA: z.string().nullable(),
  prendaAcreedor: z.string().nullable(),
  prendaMonto: z.string().nullable(),
  prendaMoneda: z.enum(MONEDAS_UNIDAD).nullable(),
  observaciones: z.string().nullable(),
  anulacionMotivo: z.string().nullable(),
  gastos: z.array(gasto),
  totalCliente: z.string(),
  totalConcesionaria: z.string(),
  formularios: z.array(z.object({ id: z.uuid(), tipo: z.string(), numero: z.string() })),
  /** A qué estados puede pasar ahora. */
  siguientes: z.array(z.enum(ESTADOS_TRAMITE)),
})

const datosTramite = z.object({
  gestorId: z.uuid().nullable(),
  registro: texto(120),
  prendaAcreedor: texto(160),
  prendaMonto: positivo.nullish().transform((v) => v ?? null),
  prendaMoneda: z
    .enum(MONEDAS_UNIDAD)
    .nullish()
    .transform((v) => v ?? null),
  observaciones: texto(1000),
  gastos: z
    .array(
      z.object({
        concepto: z.string().trim().min(1, 'Falta el concepto').max(120),
        importe: positivo,
        cargo: z.enum(CARGOS_GASTO),
      }),
    )
    .max(30),
})

export const formularioDatos = z.object({
  id: z.uuid(),
  tipo: z.string(),
  numero: z.string(),
  estado: z.enum(['disponible', 'usado', 'anulado']),
  gestor: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  tramite: z.object({ id: z.uuid(), numero: z.number().int() }).nullable(),
  anulacionMotivo: z.string().nullable(),
})

export const cuentaGestor = z.object({
  gestor: gestorDatos,
  movimientos: z.array(
    z.object({
      fecha: fecha,
      /** Lo que dice el renglón: «Anticipo», «Trámite 000012 · Arancel». */
      detalle: z.string(),
      tipo: z.enum([...MOVIMIENTOS_GESTOR, 'gasto']),
      /** Positivo: plata que el gestor recibió. Negativo: lo que gastó o cobra. */
      importe: z.string(),
      tramiteId: z.uuid().nullable(),
    }),
  ),
  saldo: z.string(),
})

const NO_ENCONTRADO = {
  NO_ENCONTRADO: { status: 404, message: 'Ese trámite no existe' },
} as const
const DATO_INVALIDO = {
  DATO_INVALIDO: {
    status: 422,
    message: 'El dato no va',
    data: z.object({ motivo: z.string() }),
  },
} as const

/** La gestoría. Ver `docs/tecnicos/gestoria.md`. */
export const contratoGestoria = {
  gestores: conPermiso('gestoria', 'ver', 'Tramite')
    .route({
      method: 'GET',
      path: '/gestoria/gestores',
      tags: [TAG],
      operationId: 'listarGestores',
      summary: 'Quién hace los trámites, con lo que cada uno tiene sin rendir',
    })
    .input(z.object({ todos: z.coerce.boolean().default(false) }))
    .output(z.array(gestorDatos)),

  crearGestor: conPermiso('gestoria', 'configurar', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/gestores',
      tags: [TAG],
      operationId: 'crearGestor',
      summary: 'Dar de alta un gestor',
      successStatus: 201,
    })
    .input(gestorEntrada)
    .errors({ REPETIDO: { status: 409, message: 'Ya hay un gestor con ese nombre' } })
    .output(gestorDatos),

  editarGestor: conPermiso('gestoria', 'configurar', 'Tramite')
    .route({
      method: 'PUT',
      path: '/gestoria/gestores/{id}',
      tags: [TAG],
      operationId: 'editarGestor',
      summary: 'Modificar un gestor, o darlo de baja',
    })
    .input(conId.merge(gestorEntrada))
    .errors({
      NO_ENCONTRADO: { status: 404, message: 'Ese gestor no existe' },
      REPETIDO: { status: 409, message: 'Ya hay un gestor con ese nombre' },
    })
    .output(gestorDatos),

  cuenta: conPermiso('gestoria', 'ver', 'Tramite')
    .route({
      method: 'GET',
      path: '/gestoria/gestores/{id}/cuenta',
      tags: [TAG],
      operationId: 'cuentaGestor',
      summary: 'La cuenta corriente del gestor: lo que se le dio contra lo que rindió',
    })
    .input(conId)
    .errors({ NO_ENCONTRADO: { status: 404, message: 'Ese gestor no existe' } })
    .output(cuentaGestor),

  moverCuenta: conPermiso('gestoria', 'editar', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/gestores/{id}/movimientos',
      tags: [TAG],
      operationId: 'moverCuentaGestor',
      summary: 'Anotar plata que se le dio al gestor, o que devolvió',
      successStatus: 201,
    })
    .input(
      conId.extend({
        tipo: z.enum(MOVIMIENTOS_GESTOR),
        importe: positivo,
        fecha: fecha.optional(),
        detalle: texto(200),
      }),
    )
    .errors({
      NO_ENCONTRADO: { status: 404, message: 'Ese gestor no existe' },
      INTERNO: { status: 409, message: 'Un gestor de la casa no lleva cuenta corriente' },
    })
    .output(cuentaGestor),

  listar: conPermiso('gestoria', 'ver', 'Tramite')
    .route({
      method: 'GET',
      path: '/gestoria/tramites',
      tags: [TAG],
      operationId: 'listarTramites',
      summary: 'Los trámites, los más viejos sin terminar primero',
      description: 'Por omisión, los vivos: pendientes, presentados y observados.',
    })
    .input(
      paginado.extend({
        estado: z.enum([...ESTADOS_TRAMITE, 'vivos', 'todos']).default('vivos'),
        gestorId: z.uuid().optional(),
        ventaId: z.uuid().optional(),
        buscar: z.string().trim().max(60).optional(),
      }),
    )
    .output(z.object({ datos: z.array(tramiteResumen), total: z.number().int() })),

  ficha: conPermiso('gestoria', 'ver', 'Tramite')
    .route({
      method: 'GET',
      path: '/gestoria/tramites/{id}',
      tags: [TAG],
      operationId: 'fichaTramite',
      summary: 'Un trámite, con sus gastos y sus formularios',
    })
    .input(conId)
    .errors(NO_ENCONTRADO)
    .output(tramiteFicha),

  crear: conPermiso('gestoria', 'crear', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/tramites',
      tags: [TAG],
      operationId: 'crearTramite',
      summary: 'Iniciar un trámite',
      successStatus: 201,
      description:
        'Desde una venta, el vehículo y el titular salen de ella; una prenda de la financiación ' +
        'propia sale con la concesionaria como acreedora y el capital financiado.',
    })
    .input(
      z
        .object({
          tipo: z.enum(TIPOS_TRAMITE),
          ventaId: z.uuid().nullish(),
          vehiculoId: z.uuid().nullish(),
          titularId: z.uuid().nullish(),
          gestorId: z.uuid().nullish(),
          observaciones: texto(1000),
        })
        .refine((d) => d.ventaId || (d.vehiculoId && d.titularId), {
          path: ['vehiculoId'],
          message: 'Va la venta, o el vehículo y el titular',
        }),
    )
    .errors({ ...DATO_INVALIDO })
    .output(tramiteFicha),

  guardar: conPermiso('gestoria', 'editar', 'Tramite')
    .route({
      method: 'PUT',
      path: '/gestoria/tramites/{id}',
      tags: [TAG],
      operationId: 'guardarTramite',
      summary: 'Guardar el gestor, el registro, la prenda y los gastos',
    })
    .input(conId.merge(datosTramite))
    .errors({
      ...NO_ENCONTRADO,
      ...DATO_INVALIDO,
      CERRADO: { status: 409, message: 'Un trámite entregado o anulado ya no se modifica' },
    })
    .output(tramiteFicha),

  avanzar: conPermiso('gestoria', 'editar', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/tramites/{id}/estado',
      tags: [TAG],
      operationId: 'avanzarTramite',
      summary: 'Pasar el trámite a su siguiente estado',
      description:
        'Presentarlo pide la fecha; observarlo, lo que dijo el Registro; inscribir una ' +
        'inscripción inicial, el dominio, que queda en la ficha del vehículo; entregarlo, a quién.',
    })
    .input(
      conId.extend({
        estado: z.enum(['presentado', 'observado', 'inscripto', 'entregado']),
        fecha: fecha.optional(),
        registro: texto(120),
        observacion: texto(500),
        dominio: dominio.nullish(),
        entregadoA: texto(120),
      }),
    )
    .errors({
      ...NO_ENCONTRADO,
      ...DATO_INVALIDO,
      NO_PASA: {
        status: 409,
        message: 'Desde el estado en que está, no pasa a ese',
        data: z.object({ desde: z.enum(ESTADOS_TRAMITE) }),
      },
    })
    .output(tramiteFicha),

  anular: conPermiso('gestoria', 'anular', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/tramites/{id}/anular',
      tags: [TAG],
      operationId: 'anularTramite',
      summary: 'Anular un trámite que todavía no se inscribió, con motivo',
      description: 'Sus formularios quedan anulados: un formulario usado no se reusa.',
    })
    .input(conId.extend({ motivo }))
    .errors({
      ...NO_ENCONTRADO,
      NO_PASA: {
        status: 409,
        message: 'Inscripto ya no se anula desde acá',
        data: z.object({ desde: z.enum(ESTADOS_TRAMITE) }),
      },
    })
    .output(tramiteFicha),

  formularios: conPermiso('gestoria', 'ver', 'Tramite')
    .route({
      method: 'GET',
      path: '/gestoria/formularios',
      tags: [TAG],
      operationId: 'listarFormularios',
      summary: 'Los formularios del Registro, con cuántos quedan de cada uno',
    })
    .input(
      paginado.extend({
        tipo: z.string().trim().max(10).optional(),
        estado: z.enum(['disponible', 'usado', 'anulado', 'todos']).default('disponible'),
        gestorId: z.uuid().optional(),
      }),
    )
    .output(
      z.object({
        datos: z.array(formularioDatos),
        total: z.number().int(),
        disponibles: z.array(z.object({ tipo: z.string(), cantidad: z.number().int() })),
      }),
    ),

  cargarFormularios: conPermiso('gestoria', 'editar', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/formularios',
      tags: [TAG],
      operationId: 'cargarFormularios',
      summary: 'Cargar formularios por rango de números de control',
      successStatus: 201,
    })
    .input(
      z
        .object({
          tipo: z
            .string()
            .trim()
            .regex(/^[0-9A-Z]{1,6}$/, 'El formulario es su número: 01, 08, 12'),
          desde: z.coerce.number().int().min(0),
          hasta: z.coerce.number().int().min(0),
          /** Ceros a la izquierda del número de control, como viene impreso. */
          digitos: z.coerce.number().int().min(1).max(12).default(8),
          gestorId: z.uuid().nullish(),
        })
        .refine((d) => d.hasta >= d.desde, {
          path: ['hasta'],
          message: 'El último no puede ser menor que el primero',
        })
        .refine((d) => d.hasta - d.desde < 500, {
          path: ['hasta'],
          message: 'Hasta 500 por vez',
        }),
    )
    .errors({
      REPETIDOS: {
        status: 409,
        message: 'Algunos de esos formularios ya están cargados',
        data: z.object({ numeros: z.array(z.string()) }),
      },
      NO_ENCONTRADO: { status: 404, message: 'Ese gestor no existe' },
    })
    .output(z.object({ cargados: z.number().int() })),

  usarFormulario: conPermiso('gestoria', 'editar', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/tramites/{id}/formularios',
      tags: [TAG],
      operationId: 'usarFormulario',
      summary: 'Anotar un formulario en el trámite',
    })
    .input(conId.extend({ formularioId: z.uuid() }))
    .errors({
      ...NO_ENCONTRADO,
      NO_DISPONIBLE: { status: 409, message: 'Ese formulario ya se usó o se anuló' },
    })
    .output(tramiteFicha),

  anularFormulario: conPermiso('gestoria', 'anular', 'Tramite')
    .route({
      method: 'POST',
      path: '/gestoria/formularios/{id}/anular',
      tags: [TAG],
      operationId: 'anularFormulario',
      summary: 'Anular un formulario: mal llenado, roto, perdido',
    })
    .input(conId.extend({ motivo }))
    .errors({ NO_ENCONTRADO: { status: 404, message: 'Ese formulario no existe o ya se anuló' } })
    .output(formularioDatos),
}
