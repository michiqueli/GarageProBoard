import { ORPCError } from '@orpc/client'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usarSesion } from '../src/sesion/almacen.ts'
import { montarApp, SESION } from './montar.tsx'

const comisiones = {
  config: vi.fn(),
  guardarConfig: vi.fn(),
  vendedores: vi.fn(),
  listar: vi.fn(),
  ficha: vi.fn(),
  preparar: vi.fn(),
  recalcular: vi.fn(),
  ajustar: vi.fn(),
  quitarAjuste: vi.fn(),
  cerrar: vi.fn(),
  pagar: vi.fn(),
  anular: vi.fn(),
}
const renovar = vi.fn()

vi.mock('../src/sesion/cliente.ts', () => ({
  api: {
    auth: { iniciar: vi.fn(), cerrar: vi.fn().mockResolvedValue({}), cambiarSucursal: vi.fn() },
    comisiones: Object.fromEntries(
      Object.keys(comisiones).map((n) => [
        n,
        (x: unknown) => (comisiones as Record<string, (x: unknown) => unknown>)[n]?.(x),
      ]),
    ),
  },
  renovar: () => renovar(),
}))

const ANA = '6a1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const ID = '9c1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const FICHA = {
  id: ID,
  numero: 3,
  vendedor: { id: ANA, nombre: 'Ana Paz' },
  hasta: '2026-11-30',
  estado: 'borrador' as const,
  ventas: 2,
  totales: [{ moneda: 'ARS' as const, importe: '29500.00' }],
  creadaEn: '2026-11-27T12:00:00.000Z',
  observaciones: null,
  anulacionMotivo: null,
  cerradaEn: null,
  pagadaEn: null,
  renglones: [
    {
      id: 'r1',
      tipo: 'venta' as const,
      venta: { id: 'v1', numero: 12 },
      concepto: 'Venta 000012 · Fiat Cronos 2026',
      base: '1 % del precio',
      aviso: null,
      importe: '9500.00',
      moneda: 'ARS' as const,
    },
    {
      id: 'r2',
      tipo: 'venta' as const,
      venta: { id: 'v2', numero: 13 },
      concepto: 'Venta 000013 · VW Gol 2019',
      base: '10 % del margen',
      aviso: 'Sin el costo de la unidad no hay margen: cargalo en la ficha de la unidad',
      importe: '0.00',
      moneda: 'ARS' as const,
    },
  ],
}

beforeEach(() => {
  for (const f of [...Object.values(comisiones), renovar]) f.mockReset()
  usarSesion.getState().limpiar()
  comisiones.vendedores.mockResolvedValue([
    {
      id: ANA,
      nombre: 'Ana Paz',
      pendientes: 2,
      totales: [{ moneda: 'ARS', importe: '29500.00' }],
      borrador: null,
    },
  ])
  comisiones.listar.mockResolvedValue({ datos: [], total: 0 })
  comisiones.ficha.mockResolvedValue(FICHA)
  renovar.mockImplementation(async () => {
    usarSesion.getState().establecer(SESION)
    return true
  })
})

afterEach(cleanup)

describe('las comisiones', () => {
  it('muestra lo que cada vendedor tiene por liquidar, y prepara la liquidación', async () => {
    comisiones.preparar.mockResolvedValue(FICHA)
    await montarApp('/comisiones')

    const pendientes = await screen.findByRole('region', { name: 'Por liquidar' })
    expect(await within(pendientes).findByText('Ana Paz')).toBeDefined()
    expect(within(pendientes).getByText('2 ventas por liquidar')).toBeDefined()
    expect(within(pendientes).getByText('$ 29.500,00')).toBeDefined()
    await userEvent.click(within(pendientes).getByRole('button', { name: 'Liquidar' }))
    await waitFor(() =>
      expect(comisiones.preparar).toHaveBeenCalledWith(
        expect.objectContaining({ vendedorId: ANA }),
      ),
    )
    expect(await screen.findByText(/^Lo devengado hasta el 30\/11\/(20)?26$/)).toBeDefined()
  })

  it('si ya tiene un borrador, lo abre', async () => {
    comisiones.preparar.mockRejectedValue(
      new ORPCError('YA_HAY_BORRADOR', { status: 409, data: { id: ID } }),
    )
    await montarApp('/comisiones')
    const pendientes = await screen.findByRole('region', { name: 'Por liquidar' })
    await userEvent.click(await within(pendientes).findByRole('button', { name: 'Liquidar' }))
    expect(await screen.findByText(/^Lo devengado hasta el 30\/11\/(20)?26$/)).toBeDefined()
  })
})

describe('la liquidación', () => {
  it('muestra cómo salió cada comisión, y lo que falta para calcularla', async () => {
    await montarApp(`/comisiones/${ID}`)
    expect(await screen.findByText('1 % del precio')).toBeDefined()
    expect(screen.getByText(/Sin el costo de la unidad no hay margen/)).toBeDefined()
    const total = screen.getByRole('region', { name: 'Total' })
    expect(within(total).getByText('$ 29.500,00')).toBeDefined()
  })

  it('un ajuste en negativo resta, y cerrar pide confirmar', async () => {
    comisiones.ajustar.mockResolvedValue(FICHA)
    comisiones.cerrar.mockResolvedValue({ ...FICHA, estado: 'cerrada' })
    await montarApp(`/comisiones/${ID}`)

    await userEvent.type(await screen.findByLabelText('Ajuste: por qué'), 'Adelanto del día 15')
    await userEvent.type(screen.getByLabelText('Importe (− resta)'), '-10.000')
    await userEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(() =>
      expect(comisiones.ajustar).toHaveBeenCalledWith({
        id: ID,
        concepto: 'Adelanto del día 15',
        importe: '-10000',
        moneda: 'ARS',
      }),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar la liquidación' }))
    const dialogo = await screen.findByRole('alertdialog')
    expect(
      within(dialogo).getByText('¿Cerrar la liquidación de Ana Paz por $ 29.500,00?'),
    ).toBeDefined()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }))
    await waitFor(() => expect(comisiones.cerrar).toHaveBeenCalledWith({ id: ID }))
  })
})

describe('las reglas', () => {
  it('se guardan con F2: para quién, sobre qué y cuánto', async () => {
    comisiones.config.mockResolvedValue({ devengaAl: 'entregada', reglas: [] })
    comisiones.guardarConfig.mockResolvedValue({ devengaAl: 'entregada', reglas: [] })
    await montarApp('/comisiones/configuracion')

    await userEvent.click(await screen.findByRole('button', { name: /Agregar una regla/ }))
    const regla = screen.getByRole('listitem', { name: 'Regla 1' })
    await userEvent.type(within(regla).getByLabelText('Porcentaje'), '1,5')
    await userEvent.keyboard('{F2}')
    await waitFor(() =>
      expect(comisiones.guardarConfig).toHaveBeenCalledWith({
        devengaAl: 'entregada',
        reglas: [
          { vendedorId: null, condicion: null, base: 'precio', valor: '1.5', moneda: 'ARS' },
        ],
      }),
    )
  })
})
