import { describe, expect, it } from 'vitest'
import { generarPagaresPdf, generarReciboPdf, type ReciboImpreso } from '../src/cobranza.ts'

const paginas = (pdf: Uint8Array) =>
  (
    Buffer.from(pdf)
      .toString('latin1')
      .match(/\/Type \/Page\b/g) ?? []
  ).length

const EMISOR = {
  razonSocial: 'Automotores del Litoral SA',
  nombreFantasia: 'Litoral Autos',
  cuit: '30712345671',
  domicilio: 'Bv. Pellegrini 2500, Santa Fe',
  sucursal: 'Casa Central',
}

const RECIBO: ReciboImpreso = {
  emisor: EMISOR,
  numero: 12,
  fecha: '2026-11-27',
  cliente: { nombre: 'Ríos, Marta', documento: 'DNI 30222333' },
  importe: '202000.00',
  moneda: 'ARS',
  medio: 'Efectivo',
  detalle: null,
  credito: 'la venta 000031 · Fiat Cronos 2026',
  imputaciones: [
    { cuota: 1, vencimiento: '2026-11-17', aCuota: '200000.00', punitorio: '2000.00' },
  ],
  saldo: '400000.00',
  anulado: null,
}

describe('el recibo', () => {
  it('original y duplicado en una hoja', async () => {
    const pdf = await generarReciboPdf(RECIBO)
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-')
    expect(paginas(pdf)).toBe(1)
  })

  it('el anulado también se imprime, marcado', async () => {
    const pdf = await generarReciboPdf({ ...RECIBO, anulado: 'Se cargó dos veces' })
    expect(paginas(pdf)).toBe(1)
  })
})

describe('los pagarés', () => {
  const pagares = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      numero: `000031-${i + 1}/${n}`,
      vencimiento: '2026-12-10',
      importe: '67695.25',
    }))
  const datos = (n: number) => ({
    beneficiario: EMISOR.razonSocial,
    cuitBeneficiario: EMISOR.cuit,
    lugarDePago: 'Bv. Pellegrini 2500, Santa Fe',
    lugar: 'Santa Fe',
    fecha: '2026-11-27',
    moneda: 'ARS' as const,
    firmante: { nombre: 'Ríos, Marta', documento: 'DNI 30222333', domicilio: 'San Martín 100' },
    pagares: pagares(n),
  })

  it('tres por hoja: doce cuotas son cuatro hojas', async () => {
    expect(paginas(await generarPagaresPdf(datos(3)))).toBe(1)
    expect(paginas(await generarPagaresPdf(datos(12)))).toBe(4)
  })

  it('sin cuotas no hay pagarés', async () => {
    await expect(generarPagaresPdf(datos(0))).rejects.toThrow('No hay cuotas')
  })
})
