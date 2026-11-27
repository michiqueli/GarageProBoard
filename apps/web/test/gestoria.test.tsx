import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usarSesion } from '../src/sesion/almacen.ts'
import { montarApp, SESION } from './montar.tsx'

const gestoria = {
  gestores: vi.fn(),
  crearGestor: vi.fn(),
  editarGestor: vi.fn(),
  cuenta: vi.fn(),
  moverCuenta: vi.fn(),
  listar: vi.fn(),
  ficha: vi.fn(),
  crear: vi.fn(),
  guardar: vi.fn(),
  avanzar: vi.fn(),
  anular: vi.fn(),
  formularios: vi.fn(),
  cargarFormularios: vi.fn(),
  usarFormulario: vi.fn(),
  anularFormulario: vi.fn(),
}
const renovar = vi.fn()

vi.mock('../src/sesion/cliente.ts', () => ({
  api: {
    auth: { iniciar: vi.fn(), cerrar: vi.fn().mockResolvedValue({}), cambiarSucursal: vi.fn() },
    gestoria: Object.fromEntries(
      Object.keys(gestoria).map((n) => [
        n,
        (x: unknown) => (gestoria as Record<string, (x: unknown) => unknown>)[n]?.(x),
      ]),
    ),
  },
  renovar: () => renovar(),
}))

const ID = '8b1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const RESUMEN = {
  id: ID,
  numero: 4,
  tipo: 'inscripcion_inicial' as const,
  estado: 'presentado' as const,
  vehiculo: { id: 'v1', nombre: 'Fiat Cronos 2026', dominio: null, chasis: '9BD358A1NTY000001' },
  titular: { id: 'c1', nombre: 'Luna, Carla' },
  gestor: { id: 'g1', nombre: 'Gestoría Ruta 34' },
  venta: { id: 'vt1', numero: 31 },
  registro: 'Rafaela N° 2',
  desde: '2026-11-20',
}
const FICHA = {
  ...RESUMEN,
  presentadoEn: '2026-11-20',
  observacion: null,
  inscriptoEn: null,
  dominioAsignado: null,
  entregadoEn: null,
  entregadoA: null,
  prendaAcreedor: null,
  prendaMonto: null,
  prendaMoneda: null,
  observaciones: null,
  anulacionMotivo: null,
  gastos: [{ concepto: 'Arancel', importe: '45000.00', cargo: 'cliente' as const }],
  totalCliente: '45000.00',
  totalConcesionaria: '0.00',
  formularios: [],
  siguientes: ['observado', 'inscripto', 'anulado'] as const,
}

beforeEach(() => {
  for (const f of [...Object.values(gestoria), renovar]) f.mockReset()
  usarSesion.getState().limpiar()
  gestoria.listar.mockResolvedValue({ datos: [RESUMEN], total: 1 })
  gestoria.ficha.mockResolvedValue(FICHA)
  gestoria.gestores.mockResolvedValue([
    {
      id: 'g1',
      nombre: 'Gestoría Ruta 34',
      cuit: null,
      telefono: null,
      email: null,
      interno: false,
      activo: true,
      saldo: '35000.00',
      tramitesVivos: 1,
    },
  ])
  gestoria.formularios.mockResolvedValue({ datos: [], total: 0, disponibles: [] })
  renovar.mockImplementation(async () => {
    usarSesion.getState().establecer(SESION)
    return true
  })
})

afterEach(cleanup)

describe('los trámites', () => {
  it('lista los sin terminar, con quién lo tiene y desde cuándo', async () => {
    await montarApp('/gestoria')
    expect(await screen.findByRole('link', { name: 'Trámite 000004' })).toBeDefined()
    expect(screen.getByText('Patentamiento')).toBeDefined()
    expect(screen.getByText('Gestoría Ruta 34')).toBeDefined()
    expect(screen.getByText('Presentado')).toBeDefined()
    expect(gestoria.listar).toHaveBeenCalledWith(expect.objectContaining({ estado: 'vivos' }))
  })

  it('inscribir un patentamiento pide el dominio', async () => {
    gestoria.avanzar.mockResolvedValue({ ...FICHA, estado: 'inscripto', siguientes: ['entregado'] })
    await montarApp(`/gestoria/${ID}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Se inscribió' }))
    const dialogo = await screen.findByRole('alertdialog')
    await userEvent.type(within(dialogo).getByLabelText('Dominio'), 'ah 123 bc')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Inscripto' }))
    await waitFor(() =>
      expect(gestoria.avanzar).toHaveBeenCalledWith({
        id: ID,
        estado: 'inscripto',
        dominio: 'AH123BC',
      }),
    )
  })

  it('los gastos se guardan con F2, con quién los paga', async () => {
    gestoria.guardar.mockResolvedValue(FICHA)
    await montarApp(`/gestoria/${ID}`)

    const gastos = await screen.findByRole('region', { name: 'Gastos' })
    await userEvent.click(within(gastos).getByRole('button', { name: /Agregar/ }))
    const nuevo = within(gastos).getByRole('listitem', { name: 'Gasto 2' })
    await userEvent.type(within(nuevo).getByLabelText('Concepto'), 'Honorarios')
    await userEvent.type(within(nuevo).getByLabelText('Importe'), '20.000')
    await userEvent.keyboard('{F2}')

    await waitFor(() =>
      expect(gestoria.guardar).toHaveBeenCalledWith(
        expect.objectContaining({
          id: ID,
          gestorId: 'g1',
          gastos: [
            { concepto: 'Arancel', importe: '45000', cargo: 'cliente' },
            { concepto: 'Honorarios', importe: '20000', cargo: 'cliente' },
          ],
        }),
      ),
    )
  })
})

describe('los formularios', () => {
  it('se cargan por rango, conservando los ceros del talonario', async () => {
    gestoria.cargarFormularios.mockResolvedValue({ cargados: 3 })
    await montarApp('/gestoria/formularios')

    const cargar = await screen.findByRole('region', { name: 'Cargar formularios' })
    await userEvent.type(within(cargar).getByLabelText('Formulario'), '08')
    await userEvent.type(within(cargar).getByLabelText('Desde el número'), '00012340')
    await userEvent.type(within(cargar).getByLabelText('Hasta el número'), '00012342')
    expect(within(cargar).getByText('3 formularios, del 00012340 al 00012342.')).toBeDefined()
    await userEvent.click(within(cargar).getByRole('button', { name: /Cargar/ }))

    await waitFor(() =>
      expect(gestoria.cargarFormularios).toHaveBeenCalledWith({
        tipo: '08',
        desde: 12340,
        hasta: 12342,
        digitos: 8,
        gestorId: null,
      }),
    )
  })
})

describe('los gestores', () => {
  it('elegir uno muestra lo que tiene sin rendir', async () => {
    gestoria.cuenta.mockResolvedValue({
      gestor: {
        id: 'g1',
        nombre: 'Gestoría Ruta 34',
        cuit: null,
        telefono: null,
        email: null,
        interno: false,
        activo: true,
        saldo: '35000.00',
        tramitesVivos: 1,
      },
      movimientos: [
        {
          fecha: '2026-11-20',
          detalle: 'Anticipo',
          tipo: 'anticipo',
          importe: '80000.00',
          tramiteId: null,
        },
        {
          fecha: '2026-11-21',
          detalle: 'Trámite 000004 · Arancel',
          tipo: 'gasto',
          importe: '-45000.00',
          tramiteId: ID,
        },
      ],
      saldo: '35000.00',
    })
    await montarApp('/gestoria/gestores')

    await userEvent.click(await screen.findByRole('button', { name: /Gestoría Ruta 34/ }))
    const cuenta = await screen.findByRole('region', { name: 'Cuenta' })
    expect(within(cuenta).getByText('Tiene sin rendir $ 35.000,00')).toBeDefined()
    expect(within(cuenta).getByText('Trámite 000004 · Arancel')).toBeDefined()
  })
})
