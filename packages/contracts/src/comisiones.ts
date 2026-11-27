import {
  BASES_COMISION,
  DEVENGOS_COMISION,
  ESTADOS_LIQUIDACION,
  MAXIMO_MOTIVO_CARTERA,
  MINIMO_MOTIVO_CARTERA,
  MONEDAS_UNIDAD,
} from '@gpb/core'
import { z } from 'zod'
import { conPermiso } from './acceso.ts'
import { importe, paginado } from './comunes.ts'

const TAG = 'Comisiones'
const moneda = z.enum(MONEDAS_UNIDAD)
const conId = z.object({ id: z.uuid() })
const motivo = z
  .string()
  .trim()
  .min(MINIMO_MOTIVO_CARTERA, 'Decí por qué: queda escrito')
  .max(MAXIMO_MOTIVO_CARTERA)
const persona = z.object({ id: z.uuid(), nombre: z.string() })
const total = z.object({ moneda, importe: z.string() })

export const configComisiones = z.object({
  devengaAl: z.enum(DEVENGOS_COMISION),
  reglas: z
    .array(
      z
        .object({
          vendedorId: z.uuid().nullable(),
          condicion: z.enum(['0km', 'usado']).nullable(),
          base: z.enum(BASES_COMISION),
          valor: importe.refine((v) => Number(v) > 0, 'Tiene que ser mayor a cero'),
          moneda: moneda.default('ARS'),
        })
        .refine((r) => r.base === 'fijo' || Number(r.valor) <= 100, {
          path: ['valor'],
          message: 'Es un porcentaje: hasta 100',
        }),
    )
    .max(100),
})

export const liquidacionResumen = z.object({
  id: z.uuid(),
  numero: z.number().int(),
  vendedor: persona,
  hasta: z.iso.date(),
  estado: z.enum(ESTADOS_LIQUIDACION),
  ventas: z.number().int(),
  totales: z.array(total),
  creadaEn: z.iso.datetime(),
})

export const liquidacionFicha = liquidacionResumen.extend({
  observaciones: z.string().nullable(),
  anulacionMotivo: z.string().nullable(),
  cerradaEn: z.iso.datetime().nullable(),
  pagadaEn: z.iso.datetime().nullable(),
  renglones: z.array(
    z.object({
      id: z.uuid(),
      tipo: z.enum(['venta', 'reverso', 'ajuste']),
      venta: z.object({ id: z.uuid(), numero: z.number().int() }).nullable(),
      concepto: z.string(),
      base: z.string().nullable(),
      aviso: z.string().nullable(),
      importe: z.string(),
      moneda,
    }),
  ),
})

const NO_ENCONTRADA = {
  NO_ENCONTRADA: { status: 404, message: 'Esa liquidación no existe' },
} as const
const NO_BORRADOR = {
  NO_BORRADOR: { status: 409, message: 'Cerrada ya no cambia: anulala y hacé otra' },
} as const

/** Las comisiones de los vendedores. Ver `docs/tecnicos/comisiones.md`. */
export const contratoComisiones = {
  config: conPermiso('comisiones', 'ver', 'Comision')
    .route({
      method: 'GET',
      path: '/comisiones/configuracion',
      tags: [TAG],
      operationId: 'configuracionDeComisiones',
      summary: 'Cuándo se gana la comisión, y las reglas',
    })
    .output(configComisiones),

  guardarConfig: conPermiso('comisiones', 'configurar', 'Comision')
    .route({
      method: 'PUT',
      path: '/comisiones/configuracion',
      tags: [TAG],
      operationId: 'guardarConfiguracionDeComisiones',
      summary: 'Elegir cuándo se gana la comisión, y las reglas',
      description:
        'Las reglas cambian lo que se calcula de acá en adelante: una liquidación cerrada ' +
        'conserva sus importes.',
    })
    .input(configComisiones)
    .output(configComisiones),

  vendedores: conPermiso('comisiones', 'ver', 'Comision')
    .route({
      method: 'GET',
      path: '/comisiones/vendedores',
      tags: [TAG],
      operationId: 'vendedoresConComisiones',
      summary: 'Quién vendió, con lo que tiene por liquidar',
    })
    .input(z.object({ hasta: z.iso.date().optional() }))
    .output(
      z.array(
        persona.extend({
          pendientes: z.number().int(),
          totales: z.array(total),
          borrador: z.uuid().nullable(),
        }),
      ),
    ),

  listar: conPermiso('comisiones', 'ver', 'Comision')
    .route({
      method: 'GET',
      path: '/comisiones/liquidaciones',
      tags: [TAG],
      operationId: 'listarLiquidaciones',
      summary: 'Las liquidaciones, las más nuevas primero',
    })
    .input(
      paginado.extend({
        estado: z.enum([...ESTADOS_LIQUIDACION, 'vivas', 'todas']).default('vivas'),
        vendedorId: z.uuid().optional(),
      }),
    )
    .output(z.object({ datos: z.array(liquidacionResumen), total: z.number().int() })),

  ficha: conPermiso('comisiones', 'ver', 'Comision')
    .route({
      method: 'GET',
      path: '/comisiones/liquidaciones/{id}',
      tags: [TAG],
      operationId: 'fichaLiquidacion',
      summary: 'Una liquidación, venta por venta',
    })
    .input(conId)
    .errors(NO_ENCONTRADA)
    .output(liquidacionFicha),

  preparar: conPermiso('comisiones', 'crear', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones',
      tags: [TAG],
      operationId: 'prepararLiquidacion',
      summary: 'Preparar la liquidación de un vendedor, en borrador',
      successStatus: 201,
      description:
        'Entra todo lo devengado hasta la fecha que no se liquidó, y el reverso de lo ' +
        'liquidado que después se anuló.',
    })
    .input(z.object({ vendedorId: z.uuid(), hasta: z.iso.date() }))
    .errors({
      YA_HAY_BORRADOR: {
        status: 409,
        message: 'Ese vendedor ya tiene una liquidación en borrador',
        data: z.object({ id: z.uuid() }),
      },
      NADA_QUE_LIQUIDAR: { status: 422, message: 'No hay nada para liquidarle hasta esa fecha' },
    })
    .output(liquidacionFicha),

  recalcular: conPermiso('comisiones', 'editar', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones/{id}/recalcular',
      tags: [TAG],
      operationId: 'recalcularLiquidacion',
      summary: 'Volver a calcular el borrador con las reglas de hoy, conservando los ajustes',
    })
    .input(conId)
    .errors({ ...NO_ENCONTRADA, ...NO_BORRADOR })
    .output(liquidacionFicha),

  ajustar: conPermiso('comisiones', 'editar', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones/{id}/ajustes',
      tags: [TAG],
      operationId: 'ajustarLiquidacion',
      summary: 'Sumar o restar algo a mano, con el motivo',
    })
    .input(
      conId.extend({
        concepto: motivo,
        importe: importe.refine((v) => Number(v) !== 0, 'Un ajuste en cero no cambia nada'),
        moneda,
      }),
    )
    .errors({ ...NO_ENCONTRADA, ...NO_BORRADOR })
    .output(liquidacionFicha),

  quitarAjuste: conPermiso('comisiones', 'editar', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones/{id}/ajustes/{renglonId}/quitar',
      tags: [TAG],
      operationId: 'quitarAjusteDeLiquidacion',
      summary: 'Quitar un ajuste del borrador',
    })
    .input(conId.extend({ renglonId: z.uuid() }))
    .errors({ ...NO_ENCONTRADA, ...NO_BORRADOR })
    .output(liquidacionFicha),

  cerrar: conPermiso('comisiones', 'editar', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones/{id}/cerrar',
      tags: [TAG],
      operationId: 'cerrarLiquidacion',
      summary: 'Cerrar la liquidación: sus importes quedan fijos',
    })
    .input(conId.extend({ observaciones: z.string().trim().max(1000).nullish() }))
    .errors({ ...NO_ENCONTRADA, ...NO_BORRADOR })
    .output(liquidacionFicha),

  pagar: conPermiso('comisiones', 'editar', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones/{id}/pagar',
      tags: [TAG],
      operationId: 'pagarLiquidacion',
      summary: 'Anotar que la liquidación se pagó',
    })
    .input(conId)
    .errors({
      ...NO_ENCONTRADA,
      NO_CERRADA: { status: 409, message: 'Se paga una liquidación cerrada' },
    })
    .output(liquidacionFicha),

  anular: conPermiso('comisiones', 'anular', 'Comision')
    .route({
      method: 'POST',
      path: '/comisiones/liquidaciones/{id}/anular',
      tags: [TAG],
      operationId: 'anularLiquidacion',
      summary: 'Anular una liquidación sin pagar: sus ventas vuelven a la próxima',
    })
    .input(conId.extend({ motivo }))
    .errors({
      ...NO_ENCONTRADA,
      PAGADA: {
        status: 409,
        message: 'Pagada no se anula: lo que haya que corregir, en la próxima',
      },
    })
    .output(liquidacionFicha),
}
