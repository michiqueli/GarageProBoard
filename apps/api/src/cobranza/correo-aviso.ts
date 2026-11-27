export interface DatosAvisoMora {
  cliente: string
  /** El nombre con el que la conoce el cliente: el de fantasía o, si no tiene, la razón social. */
  empresa: string
  sucursal: string
  razonSocial: string
  /** «Venta 000031 · Fiat Cronos 2026». */
  credito: string
  cuotas: ReadonlyArray<{
    numero: number
    vencimiento: string
    pendiente: string
    punitorio: string
  }>
  vencido: string
  /** `AAAA-MM-DD`: a qué día está calculado el punitorio. */
  hoy: string
}

const escapar = (t: string) =>
  t.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

const importe = (t: string) =>
  `$ ${Number(t).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const fechaLarga = (iso: string) => iso.split('-').reverse().join('/')

/**
 * El aviso de cuotas vencidas. Dice cuánto y de qué, sin amenazar: es un recordatorio, y el
 * cliente lo va a mostrar en la caja. Los colores van escritos acá por la misma razón que en el
 * mail del comprobante: un correo no lee hojas de estilo.
 */
export function armarAvisoMora(d: DatosAvisoMora) {
  const empresa = escapar(d.empresa)
  const filas = d.cuotas
    .map(
      (q) =>
        `<tr><td style="padding:6px 0;color:#61706b;font-size:13px">Cuota ${q.numero}, vencida el ${escapar(fechaLarga(q.vencimiento))}</td><td align="right" style="padding:6px 0;color:#151d1a;font-size:13px;font-weight:600">${escapar(importe(q.pendiente))}${Number(q.punitorio) > 0 ? `<br><span style="font-weight:400;color:#61706b">más ${escapar(importe(q.punitorio))} de punitorio</span>` : ''}</td></tr>`,
    )
    .join('\n')

  const html = `<!doctype html>
<html lang="es-AR">
<body style="margin:0;padding:0;background:#eef1ef">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1ef;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:8px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
<tr><td style="background:#0e1412;border-bottom:4px solid #f0a621;padding:20px 24px">
<div style="color:#ffffff;font-size:20px;font-weight:700">${empresa}</div>
<div style="color:#f0a621;font-size:13px;margin-top:4px">${escapar(d.sucursal)}</div>
</td></tr>
<tr><td style="padding:24px 24px 8px;color:#151d1a;font-size:15px;line-height:1.5">
Hola, <b>${escapar(d.cliente)}</b>:<br>te recordamos que tenés cuotas vencidas de ${escapar(d.credito)}.
</td></tr>
<tr><td style="padding:12px 24px 4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fdf6e7;border-radius:6px">
<tr><td style="padding:16px;color:#61706b;font-size:13px">Para quedar al día, al ${escapar(fechaLarga(d.hoy))}
<div style="color:#151d1a;font-size:28px;font-weight:700;margin-top:2px">${escapar(importe(d.vencido))}</div>
</td></tr></table>
</td></tr>
<tr><td style="padding:8px 24px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${filas}
</table>
</td></tr>
<tr><td style="padding:0 24px 20px;color:#61706b;font-size:13px;line-height:1.5">
Si ya pagaste, no tengas en cuenta este mensaje.
</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #e3e8e5;color:#61706b;font-size:12px;line-height:1.5">
${escapar(d.razonSocial)}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  const texto = [
    `Hola, ${d.cliente}:`,
    '',
    `Te recordamos que tenés cuotas vencidas de ${d.credito}.`,
    `Para quedar al día, al ${fechaLarga(d.hoy)}: ${importe(d.vencido)}.`,
    '',
    ...d.cuotas.map(
      (q) =>
        `- Cuota ${q.numero}, vencida el ${fechaLarga(q.vencimiento)}: ${importe(q.pendiente)}${Number(q.punitorio) > 0 ? `, más ${importe(q.punitorio)} de punitorio` : ''}`,
    ),
    '',
    'Si ya pagaste, no tengas en cuenta este mensaje.',
    '',
    `${d.empresa} · ${d.sucursal}`,
  ].join('\n')

  return { asunto: `Cuotas vencidas · ${d.empresa} (${d.sucursal})`, texto, html }
}
