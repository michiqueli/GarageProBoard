/**
 * Un importe escrito en palabras, como va en un pagaré o en un recibo: «ciento veinte mil con
 * 50/100». Los centavos van en número, que es como se escriben a mano en la Argentina.
 *
 * Trabaja sobre el texto del importe y no sobre un `number`, como el resto de la plata.
 */

const UNIDADES = [
  '',
  'uno',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'trece',
  'catorce',
  'quince',
  'dieciséis',
  'diecisiete',
  'dieciocho',
  'diecinueve',
  'veinte',
  'veintiuno',
  'veintidós',
  'veintitrés',
  'veinticuatro',
  'veinticinco',
  'veintiséis',
  'veintisiete',
  'veintiocho',
  'veintinueve',
]
const DECENAS = [
  '',
  '',
  '',
  'treinta',
  'cuarenta',
  'cincuenta',
  'sesenta',
  'setenta',
  'ochenta',
  'noventa',
]
const CENTENAS = [
  '',
  'ciento',
  'doscientos',
  'trescientos',
  'cuatrocientos',
  'quinientos',
  'seiscientos',
  'setecientos',
  'ochocientos',
  'novecientos',
]

/** «veintiuno» es «veintiún» y «treinta y uno», «treinta y un» delante de «mil» o «millones». */
const apocope = (t: string) =>
  t === 'uno' ? 'un' : t === 'veintiuno' ? 'veintiún' : t.replace(/ y uno$/, ' y un')

/** De 0 a 999. `apocopar`: «un» en lugar de «uno», delante de «mil» o de «millones». */
function hastaMil(n: number, apocopar: boolean): string {
  if (n === 100) return 'cien'
  const c = Math.floor(n / 100)
  const resto = n % 100
  let menor: string
  if (resto < 30) menor = UNIDADES[resto] as string
  else {
    const d = Math.floor(resto / 10)
    const u = resto % 10
    menor = u ? `${DECENAS[d]} y ${UNIDADES[u]}` : (DECENAS[d] as string)
  }
  if (apocopar) menor = apocope(menor)
  return [CENTENAS[c], menor].filter(Boolean).join(' ')
}

/** Un entero en palabras, hasta los billones. */
export function enteroEnLetras(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Va un entero no negativo')
  if (n === 0) return 'cero'
  const millones = Math.floor(n / 1_000_000)
  const miles = Math.floor((n % 1_000_000) / 1000)
  const resto = n % 1000
  const partes: string[] = []
  if (millones) {
    partes.push(
      millones === 1
        ? 'un millón'
        : `${millones < 1000 ? hastaMil(millones, true) : enteroEnLetras(millones)} millones`,
    )
  }
  if (miles) partes.push(miles === 1 ? 'mil' : `${hastaMil(miles, true)} mil`)
  if (resto) partes.push(hastaMil(resto, false))
  return partes.join(' ')
}

/** «ciento veinte mil con 50/100». El importe viene como texto decimal: «120000.50». */
export function importeEnLetras(importe: string): string {
  const [entero = '0', decimales = ''] = importe.trim().split('.')
  const centavos = `${decimales}00`.slice(0, 2)
  return `${enteroEnLetras(Number(entero))} con ${centavos}/100`
}
