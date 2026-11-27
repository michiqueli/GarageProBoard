import { formatearImporte, importeEnLetras } from '@gpb/core'
import PDFDocument from 'pdfkit'
import { ALTO_A4, ANCHO_A4, mm, NEGRITA, NORMAL, recolectar } from './comun.ts'

/**
 * Los papeles de la financiación propia: el recibo de cada cobro y los pagarés que firma el
 * cliente. Ver `docs/tecnicos/ventas-de-unidades.md`, paso 3 b.
 *
 * Ninguno es un comprobante fiscal: la venta se factura entera, y el recibo sólo dice qué se
 * cobró de las cuotas. Por eso no llevan CAE ni el formato de ARCA.
 */

type Doc = PDFKit.PDFDocument
type Moneda = 'ARS' | 'USD'

export interface EmisorPapel {
  razonSocial: string
  nombreFantasia: string | null
  cuit: string
  domicilio: string | null
  sucursal: string
}

export interface ReciboImpreso {
  emisor: EmisorPapel
  numero: number
  /** `AAAA-MM-DD`. */
  fecha: string
  cliente: { nombre: string; documento: string | null }
  importe: string
  moneda: Moneda
  medio: string
  detalle: string | null
  /** «Venta 000031 · Fiat Cronos 2026». */
  credito: string
  imputaciones: ReadonlyArray<{
    cuota: number
    vencimiento: string
    aCuota: string
    punitorio: string
  }>
  /** Lo que queda por pagar después de este recibo. */
  saldo: string
  anulado: string | null
}

export interface PagareImpreso {
  numero: string
  vencimiento: string
  importe: string
}

export interface PagaresImpresos {
  /** A la orden de quién: la razón social de la concesionaria. */
  beneficiario: string
  cuitBeneficiario: string
  lugarDePago: string
  /** Lugar y fecha de emisión. */
  lugar: string
  fecha: string
  moneda: Moneda
  firmante: { nombre: string; documento: string | null; domicilio: string | null }
  pagares: readonly PagareImpreso[]
}

const MARGEN = mm(15)
const ANCHO = ANCHO_A4 - MARGEN * 2

const fechaLarga = (iso: string) => iso.split('-').reverse().join('/')
const cuitConGuiones = (c: string) => `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}`
const plata = (importe: string, moneda: Moneda) =>
  `${moneda === 'USD' ? 'US$' : '$'} ${formatearImporte(importe)}`
const enLetras = (importe: string, moneda: Moneda) =>
  `${moneda === 'USD' ? 'dólares estadounidenses' : 'pesos'} ${importeEnLetras(importe)}`

/** El renglón «nombre: valor», con el nombre en gris. */
function dato(doc: Doc, nombre: string, valor: string, x: number, y: number, ancho: number) {
  doc.font(NORMAL).fontSize(8).fillColor('#666').text(nombre, x, y, { width: ancho })
  doc
    .font(NEGRITA)
    .fontSize(10)
    .fillColor('#000')
    .text(valor, x, y + 10, { width: ancho })
}

/**
 * Un recibo ocupa media hoja: arriba el original y abajo el duplicado, con la línea de corte en
 * el medio. Uno se lo lleva el cliente y el otro queda en la caja.
 */
function recibo(doc: Doc, r: ReciboImpreso, copia: 'ORIGINAL' | 'DUPLICADO', y0: number) {
  const nombre = r.emisor.nombreFantasia ?? r.emisor.razonSocial
  let y = y0 + MARGEN

  doc
    .font(NEGRITA)
    .fontSize(14)
    .fillColor('#000')
    .text(nombre, MARGEN, y, { width: ANCHO / 2 })
  doc
    .font(NORMAL)
    .fontSize(8)
    .fillColor('#444')
    .text(
      [
        r.emisor.razonSocial,
        `CUIT ${cuitConGuiones(r.emisor.cuit)}`,
        r.emisor.domicilio,
        r.emisor.sucursal,
      ]
        .filter(Boolean)
        .join(' · '),
      MARGEN,
      y + 18,
      { width: ANCHO / 2 },
    )
  doc
    .font(NEGRITA)
    .fontSize(14)
    .fillColor('#000')
    .text(`RECIBO N° ${String(r.numero).padStart(6, '0')}`, MARGEN + ANCHO / 2, y, {
      width: ANCHO / 2,
      align: 'right',
    })
  doc
    .font(NORMAL)
    .fontSize(9)
    .text(`Fecha ${fechaLarga(r.fecha)} · ${copia}`, MARGEN + ANCHO / 2, y + 18, {
      width: ANCHO / 2,
      align: 'right',
    })
  doc
    .fontSize(7)
    .fillColor('#666')
    .text('Documento no válido como factura', MARGEN + ANCHO / 2, y + 30, {
      width: ANCHO / 2,
      align: 'right',
    })

  y += mm(20)
  doc
    .moveTo(MARGEN, y)
    .lineTo(MARGEN + ANCHO, y)
    .lineWidth(0.5)
    .strokeColor('#999')
    .stroke()
  y += mm(4)

  const documento = r.cliente.documento ? ` (${r.cliente.documento})` : ''
  doc
    .font(NORMAL)
    .fontSize(10)
    .fillColor('#000')
    .text(
      `Recibimos de ${r.cliente.nombre}${documento} la suma de ${enLetras(r.importe, r.moneda)}, en ${r.medio.toLowerCase()}${r.detalle ? ` (${r.detalle})` : ''}, a cuenta de las cuotas de ${r.credito}.`,
      MARGEN,
      y,
      { width: ANCHO },
    )
  y = doc.y + mm(4)

  // Las imputaciones, como tabla de cuatro columnas.
  const columnas = [mm(20), mm(35), mm(40), mm(40)]
  const encabezado = ['Cuota', 'Vencimiento', 'A la cuota', 'Punitorio']
  let x = MARGEN
  doc.font(NEGRITA).fontSize(8).fillColor('#666')
  encabezado.forEach((t, i) => {
    doc.text(t, x, y, { width: columnas[i] as number, align: i >= 2 ? 'right' : 'left' })
    x += columnas[i] as number
  })
  y += 12
  doc.font(NORMAL).fontSize(9).fillColor('#000')
  for (const i of r.imputaciones) {
    x = MARGEN
    const valores = [
      String(i.cuota),
      fechaLarga(i.vencimiento),
      plata(i.aCuota, r.moneda),
      Number(i.punitorio) > 0 ? plata(i.punitorio, r.moneda) : '—',
    ]
    valores.forEach((t, k) => {
      doc.text(t, x, y, { width: columnas[k] as number, align: k >= 2 ? 'right' : 'left' })
      x += columnas[k] as number
    })
    y += 12
  }

  // El total, grande, a la derecha: es lo que se mira primero.
  const yTotal = y0 + ALTO_A4 / 2 - MARGEN - mm(24)
  dato(doc, 'Total recibido', plata(r.importe, r.moneda), MARGEN + ANCHO - mm(60), yTotal, mm(60))
  dato(
    doc,
    'Queda por pagar',
    plata(r.saldo, r.moneda),
    MARGEN + ANCHO - mm(60),
    yTotal + mm(10),
    mm(60),
  )
  doc
    .moveTo(MARGEN, yTotal + mm(16))
    .lineTo(MARGEN + mm(60), yTotal + mm(16))
    .lineWidth(0.5)
    .strokeColor('#000')
    .stroke()
  doc
    .font(NORMAL)
    .fontSize(8)
    .fillColor('#666')
    .text('Firma y aclaración', MARGEN, yTotal + mm(17))

  if (r.anulado) {
    doc
      .save()
      .rotate(-20, { origin: [ANCHO_A4 / 2, y0 + ALTO_A4 / 4] })
      .font(NEGRITA)
      .fontSize(48)
      .fillColor('#c00')
      .opacity(0.25)
      .text('ANULADO', 0, y0 + ALTO_A4 / 4 - 24, { width: ANCHO_A4, align: 'center' })
      .restore()
  }
}

export async function generarReciboPdf(r: ReciboImpreso): Promise<Uint8Array> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `Recibo ${String(r.numero).padStart(6, '0')}`,
      Author: r.emisor.razonSocial,
      Creator: 'GarageProBoard',
    },
  })
  const fin = recolectar(doc)
  recibo(doc, r, 'ORIGINAL', 0)
  doc
    .save()
    .lineWidth(0.4)
    .strokeColor('#bbb')
    .dash(3, { space: 2 })
    .moveTo(0, ALTO_A4 / 2)
    .lineTo(ANCHO_A4, ALTO_A4 / 2)
    .stroke()
    .undash()
    .restore()
  recibo(doc, r, 'DUPLICADO', ALTO_A4 / 2)
  doc.end()
  return fin
}

const POR_HOJA = 3
const ALTO_PAGARE = (ALTO_A4 - MARGEN * 2) / POR_HOJA

/**
 * Un pagaré con lo que pide el Decreto-Ley 5.965/63 (art. 101): la palabra «pagaré», la promesa
 * de pagar una suma determinada, el vencimiento, el lugar de pago, a la orden de quién, el lugar
 * y la fecha de emisión, y la firma. Va «sin protesto» (art. 50), como se usa.
 */
function pagare(doc: Doc, d: PagaresImpresos, p: PagareImpreso, y0: number) {
  const x = MARGEN
  const y = y0 + mm(4)
  const alto = ALTO_PAGARE - mm(8)
  doc.lineWidth(0.8).strokeColor('#000').rect(x, y, ANCHO, alto).stroke()

  const dentro = x + mm(5)
  const ancho = ANCHO - mm(10)
  doc
    .font(NEGRITA)
    .fontSize(16)
    .fillColor('#000')
    .text('PAGARÉ', dentro, y + mm(5), { width: ancho / 2 })
  doc
    .font(NORMAL)
    .fontSize(9)
    .text(`N° ${p.numero}`, dentro, y + mm(12), { width: ancho / 2 })
  doc
    .font(NEGRITA)
    .fontSize(12)
    .text(plata(p.importe, d.moneda), dentro + ancho / 2, y + mm(5), {
      width: ancho / 2,
      align: 'right',
    })
  doc
    .font(NORMAL)
    .fontSize(9)
    .text(`Vence el ${fechaLarga(p.vencimiento)}`, dentro + ancho / 2, y + mm(12), {
      width: ancho / 2,
      align: 'right',
    })

  doc
    .font(NORMAL)
    .fontSize(10)
    .text(
      `${d.lugar}, ${fechaLarga(d.fecha)}. El ${fechaLarga(p.vencimiento)} PAGARÉ sin protesto (art. 50 del Decreto-Ley 5.965/63) a ${d.beneficiario} (CUIT ${cuitConGuiones(d.cuitBeneficiario)}) o a su orden, la cantidad de ${enLetras(p.importe, d.moneda)}, por igual valor recibido a mi entera satisfacción. Pagadero en ${d.lugarDePago}.`,
      dentro,
      y + mm(20),
      { width: ancho, align: 'justify', lineGap: 2 },
    )

  const yFirma = y + alto - mm(14)
  const datos = [
    `Firmante: ${d.firmante.nombre}`,
    d.firmante.documento ? `Documento: ${d.firmante.documento}` : null,
    d.firmante.domicilio ? `Domicilio: ${d.firmante.domicilio}` : null,
  ].filter(Boolean) as string[]
  doc
    .font(NORMAL)
    .fontSize(8)
    .fillColor('#444')
    .text(datos.join('\n'), dentro, yFirma - mm(4), { width: ancho / 2 })
  doc
    .moveTo(dentro + ancho - mm(60), yFirma + mm(4))
    .lineTo(dentro + ancho, yFirma + mm(4))
    .lineWidth(0.5)
    .strokeColor('#000')
    .stroke()
  doc
    .fontSize(8)
    .fillColor('#666')
    .text('Firma', dentro + ancho - mm(60), yFirma + mm(5), { width: mm(60), align: 'center' })
}

/** Un pagaré por cuota, tres por hoja. */
export async function generarPagaresPdf(d: PagaresImpresos): Promise<Uint8Array> {
  if (d.pagares.length === 0) throw new Error('No hay cuotas para documentar.')
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: 'Pagarés', Author: d.beneficiario, Creator: 'GarageProBoard' },
  })
  const fin = recolectar(doc)
  d.pagares.forEach((p, i) => {
    const lugar = i % POR_HOJA
    if (lugar === 0) doc.addPage()
    pagare(doc, d, p, MARGEN + lugar * ALTO_PAGARE)
  })
  doc.end()
  return fin
}
