import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usarSesion } from '../src/sesion/almacen.ts'
import { montarApp, SESION } from './montar.tsx'

const cobranza = {
  listar: vi.fn(),
  ficha: vi.fn(),
  cobrar: vi.fn(),
  anularCobro: vi.fn(),
  avisar: vi.fn(),
  reciboPdf: vi.fn(),
  pagares: vi.fn(),
}
const renovar = vi.fn()

vi.mock('../src/sesion/cliente.ts', () => ({
  api: {
    auth: { iniciar: vi.fn(), cerrar: vi.fn().mockResolvedValue({}), cambiarSucursal: vi.fn() },
    cobranza: Object.fromEntries(
      Object.keys(cobranza).map((n) => [
        n,
        (x: unknown) => (cobranza as Record<string, (x: unknown) => unknown>)[n]?.(x),
      ]),
    ),
  },
  renovar: () => renovar(),
}))

const ID = '7a1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const RESUMEN = {
  ventaId: ID,
  numero: 31,
  cliente: { id: 'c1', nombre: 'Ríos, Marta' },
  unidad: 'Fiat Cronos 2026 · AH123BC',
  moneda: 'ARS' as const,
  capital: '600000.00',
  saldo: '600000.00',
  vencido: '202000.00',
  deudaTotal: '602000.00',
  cuotas: 3,
  cuotasPagadas: 0,
  cuotasVencidas: 1,
  diasAtraso: 10,
  proximoVencimiento: '2026-11-17',
  situacion: 'atrasado' as const,
}
const cuota = (numero: number, estado: 'pagada' | 'vencida' | 'a_vencer', extra = {}) => ({
  numero,
  vencimiento: `2026-${String(10 + numero).padStart(2, '0')}-17`,
  importe: '200000.00',
  pagado: estado === 'pagada' ? '200000.00' : '0.00',
  pendiente: estado === 'pagada' ? '0.00' : '200000.00',
  punitorioCobrado: '0.00',
  punitorioPendiente: '0.00',
  diasAtraso: 0,
  estado,
  ...extra,
})
const recibo = (numero: number, importe: string) => ({
  id: `r${numero}`,
  numero,
  fecha: '2026-11-20',
  importe,
  moneda: 'ARS' as const,
  medio: 'efectivo' as const,
  detalle: null,
  estado: 'vigente' as const,
  anulacionMotivo: null,
  cobradoPor: 'Ana Paz',
  imputaciones: [{ cuota: 1, punitorio: '0.00', aCuota: importe }],
})
const FICHA = {
  ...RESUMEN,
  emailCliente: 'marta@rios.test',
  sistema: 'sin_interes',
  tasaAnual: null,
  frecuencia: 'mensual',
  documento: 'pagare',
  punitorioDiario: '0.1000',
  diasGracia: 0,
  cuotasDetalle: [
    cuota(1, 'vencida', { punitorioPendiente: '2000.00', diasAtraso: 10 }),
    cuota(2, 'a_vencer'),
    cuota(3, 'a_vencer'),
  ],
  recibos: [] as ReturnType<typeof recibo>[],
}

beforeEach(() => {
  for (const f of [...Object.values(cobranza), renovar]) f.mockReset()
  usarSesion.getState().limpiar()
  cobranza.listar.mockResolvedValue({ datos: [RESUMEN], total: 1 })
  cobranza.ficha.mockResolvedValue(FICHA)
  renovar.mockImplementation(async () => {
    usarSesion.getState().establecer(SESION)
    return true
  })
})

afterEach(cleanup)

describe('la cobranza', () => {
  it('lista a quién cobrar, con el atraso a la vista', async () => {
    await montarApp('/cobranza')
    expect(await screen.findByRole('link', { name: 'Venta 000031' })).toBeDefined()
    expect(screen.getByText('Atrasado')).toBeDefined()
    expect(screen.getByText('10 días')).toBeDefined()
    expect(screen.getByText('Uno atrasado, arriba de todo.')).toBeDefined()
    expect(cobranza.listar).toHaveBeenCalledWith(expect.objectContaining({ situacion: 'vivos' }))
  })

  it('la cuenta corriente sugiere lo vencido, y F4 cobra después de confirmar', async () => {
    cobranza.cobrar.mockResolvedValue({ ...FICHA, recibos: [recibo(1, '202000.00')] })
    await montarApp(`/cobranza/${ID}`)

    const cobrar = await screen.findByRole('region', { name: 'Cobrar' })
    expect((within(cobrar).getByLabelText('Importe') as HTMLInputElement).value).toBe('202000')
    const cuotas = screen.getByRole('region', { name: 'Cuotas' })
    expect(within(cuotas).getByText('Vencida')).toBeDefined()
    expect(within(cuotas).getByText('$ 2.000,00')).toBeDefined()

    await userEvent.keyboard('{F4}')
    const dialogo = await screen.findByRole('alertdialog')
    expect(within(dialogo).getByText('¿Cobrarle $ 202.000,00 a Ríos, Marta?')).toBeDefined()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cobrar' }))
    await waitFor(() =>
      expect(cobranza.cobrar).toHaveBeenCalledWith({
        id: ID,
        importe: '202000',
        medio: 'efectivo',
        detalle: null,
      }),
    )
  })

  it('no deja cobrar más de lo que debe', async () => {
    await montarApp(`/cobranza/${ID}`)
    const cobrar = await screen.findByRole('region', { name: 'Cobrar' })
    const importe = within(cobrar).getByLabelText('Importe')
    await userEvent.clear(importe)
    await userEvent.type(importe, '700000')
    expect(within(cobrar).getByText('Es más de lo que debe hoy: $ 602.000,00')).toBeDefined()
    expect(
      (within(cobrar).getByRole('button', { name: /^Cobrar/ }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('sólo el último recibo se anula, con motivo', async () => {
    cobranza.ficha.mockResolvedValue({
      ...FICHA,
      recibos: [recibo(2, '50000.00'), recibo(1, '100000.00')],
    })
    cobranza.anularCobro.mockResolvedValue(FICHA)
    await montarApp(`/cobranza/${ID}`)

    const ultimo = await screen.findByRole('listitem', { name: 'Recibo 000002' })
    const anterior = screen.getByRole('listitem', { name: 'Recibo 000001' })
    expect(within(anterior).queryByRole('button', { name: /Anular/ })).toBeNull()
    await userEvent.click(within(ultimo).getByRole('button', { name: /Anular/ }))

    const dialogo = await screen.findByRole('alertdialog')
    await userEvent.type(within(dialogo).getByLabelText('Por qué'), 'Se cargó dos veces')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anular el recibo' }))
    await waitFor(() =>
      expect(cobranza.anularCobro).toHaveBeenCalledWith({ id: 'r2', motivo: 'Se cargó dos veces' }),
    )
  })
})

describe('el aviso de mora', () => {
  it('propone el mail del cliente y lo manda', async () => {
    cobranza.avisar.mockResolvedValue({ enviadoA: 'marta@rios.test' })
    await montarApp(`/cobranza/${ID}`)

    await userEvent.click(await screen.findByRole('button', { name: /Avisarle por mail/ }))
    const dialogo = await screen.findByRole('alertdialog')
    expect((within(dialogo).getByLabelText('Correo') as HTMLInputElement).value).toBe(
      'marta@rios.test',
    )
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Mandar el aviso' }))
    await waitFor(() =>
      expect(cobranza.avisar).toHaveBeenCalledWith({ id: ID, email: 'marta@rios.test' }),
    )
  })

  it('al día, no hay botón de aviso', async () => {
    cobranza.ficha.mockResolvedValue({
      ...FICHA,
      situacion: 'al_dia',
      cuotasVencidas: 0,
      vencido: '0.00',
    })
    await montarApp(`/cobranza/${ID}`)
    await screen.findByRole('region', { name: 'Cuenta' })
    expect(screen.queryByRole('button', { name: /Avisarle por mail/ })).toBeNull()
  })
})

describe('los papeles', () => {
  it('imprime el recibo y los pagarés', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    cobranza.reciboPdf.mockResolvedValue(new Blob(['%PDF-']))
    cobranza.pagares.mockResolvedValue(new Blob(['%PDF-']))
    cobranza.ficha.mockResolvedValue({ ...FICHA, recibos: [recibo(1, '1000.00')] })
    await montarApp(`/cobranza/${ID}`)

    const r = await screen.findByRole('listitem', { name: 'Recibo 000001' })
    await userEvent.click(within(r).getByRole('button', { name: /Imprimir/ }))
    await waitFor(() => expect(cobranza.reciboPdf).toHaveBeenCalledWith({ id: 'r1' }))

    await userEvent.click(screen.getByRole('button', { name: /Pagarés/ }))
    await waitFor(() => expect(cobranza.pagares).toHaveBeenCalledWith({ id: ID }))
    abrir.mockRestore()
  })
})
