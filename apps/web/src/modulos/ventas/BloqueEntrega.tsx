import { contrato } from '@gpb/contracts'
import { MINIMO_MOTIVO_CARTERA } from '@gpb/core'
import { ORPCError } from '@orpc/client'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { notificar, preguntar } from '../../componentes/avisos.ts'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { Campo } from '../../componentes/Campo.tsx'
import { IconoImprimir } from '../../componentes/iconos.tsx'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { usePuedeUsar } from '../../sesion/permisos.ts'
import { abrirPdf } from '../caja/comprobantes.ts'
import { fechaCorta } from '../stock/stock.tsx'
import type { Venta } from './ventas.ts'

const validarMotivo = (v: string) =>
  v.trim().length < MINIMO_MOTIVO_CARTERA ? 'Decí por qué: queda escrito' : null

/** De ISO a lo que muestra un `datetime-local`, en la hora de quien mira. */
function aLocal(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}`
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })

/**
 * La venta confirmada, de la factura a la entrega: la factura que la acompaña, el día en que se
 * entrega, la preparación tarea por tarea, y la entrega con quién la retiró.
 */
export function BloqueEntrega({
  venta: v,
  onCambio,
}: {
  venta: Venta
  onCambio: (f: Venta) => Promise<void>
}) {
  const puedeEditar = usePuedeUsar(contrato.ventas.entregar) && !v.entrega.entregadaEn
  const puedeIrACaja = usePuedeUsar(contrato.comprobantes.emitir)
  const [programada, setProgramada] = useState(aLocal(v.entrega.programada))
  const e = v.entrega

  const programar = useMutation({
    mutationFn: () =>
      api.ventas.programarEntrega({
        id: v.id,
        programada: programada ? new Date(programada).toISOString() : null,
      }),
    onSuccess: onCambio,
    meta: {
      exito: programada ? 'Entrega programada' : 'Sacada de la agenda',
      error: mensajeGeneral,
    },
  })
  const tarea = useMutation({
    mutationFn: (d: { orden: number; hecha: boolean }) =>
      api.ventas.marcarTarea({ id: v.id, ...d }),
    onSuccess: onCambio,
    meta: { error: mensajeGeneral },
  })
  const entregar = useMutation({
    mutationFn: (d: { recibio: string; autorizacion: string | null }) =>
      api.ventas.entregar({
        id: v.id,
        recibio: d.recibio,
        observaciones: null,
        autorizacion: d.autorizacion,
      }),
    onSuccess: onCambio,
    onError: async (error, d) => {
      if (error instanceof ORPCError && error.code === 'FALTAN_REQUISITOS') {
        const faltan = (error.data as { faltan: string[] }).faltan
        const motivo = await preguntar({
          titulo: `Falta: ${faltan.join(', ').toLowerCase()}`,
          texto: 'Entregarla igual queda autorizado a tu nombre, con el motivo.',
          confirmar: 'Autorizar y entregar',
          peligro: true,
          campo: { etiqueta: 'Por qué', valor: '', validar: validarMotivo },
        })
        if (motivo) entregar.mutate({ recibio: d.recibio, autorizacion: motivo.trim() })
        return
      }
      notificar.error(mensajeGeneral(error))
    },
    meta: { exito: 'Unidad entregada', error: false },
  })

  async function pedirEntrega() {
    const recibio = await preguntar({
      titulo: '¿Quién retira la unidad?',
      texto: e.faltan.length
        ? `Ojo: falta ${e.faltan.join(', ').toLowerCase()}. Entregarla pide autorización.`
        : 'Queda escrito quién la retiró y cuándo. Una entrega no se deshace.',
      confirmar: 'Entregar',
      campo: {
        etiqueta: 'Nombre y documento',
        valor: v.cliente.nombre,
        validar: (t) => (t.trim().length < 3 ? 'Decí quién la retira' : null),
      },
    })
    if (recibio) entregar.mutate({ recibio: recibio.trim(), autorizacion: null })
  }

  return (
    <section
      aria-label="La entrega"
      className="overflow-hidden rounded-base border border-borde bg-superficie"
    >
      <header className="flex items-center justify-between gap-2 border-b border-borde px-3 py-2">
        <h2 className="font-display text-dato font-semibold">La entrega</h2>
        {e.entregadaEn ? (
          <span className="text-etiqueta text-texto-tenue">Entregada</span>
        ) : (
          <span className="rounded-full border border-borde px-2 text-etiqueta">Por entregar</span>
        )}
      </header>

      <div className="grid gap-3 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-dato">
          {v.factura ? (
            <>
              <span>
                {v.factura.nombre} <span className="font-mono">{v.factura.numero}</span> del{' '}
                {fechaCorta(v.factura.fecha)}
              </span>
              <Boton
                tamano="chico"
                variante="sutil"
                icono={<IconoImprimir />}
                onClick={() => void abrirPdf(v.factura?.id as string)}
              >
                Factura
              </Boton>
            </>
          ) : (
            <>
              <span className="text-texto-suave">Sin factura: se factura en Caja.</span>
              {puedeIrACaja && (
                <Link to="/caja" className={clasesBoton('normal', 'chico')}>
                  Ir a Caja
                </Link>
              )}
            </>
          )}
        </div>

        {e.entregadaEn ? (
          <p className="text-dato">
            Entregada el {fechaHora(e.entregadaEn)} a <b>{e.recibio}</b>
            {e.observaciones ? ` · ${e.observaciones}` : ''}
            {e.autorizacion ? (
              <span className="block text-etiqueta text-atencion">
                Autorizada: {e.autorizacion}
              </span>
            ) : null}
          </p>
        ) : puedeEditar ? (
          <div className="grid items-end gap-2 md:grid-cols-[14rem_auto]">
            <Campo
              etiqueta="Se entrega el"
              type="datetime-local"
              value={programada}
              onChange={(x) => setProgramada(x.target.value)}
            />
            <div>
              <Boton
                tamano="chico"
                deshabilitado={programada === aLocal(e.programada) || programar.isPending}
                onClick={() => programar.mutate()}
              >
                {programada ? 'Agendar' : 'Sacar de la agenda'}
              </Boton>
            </div>
          </div>
        ) : (
          e.programada && <p className="text-dato">Se entrega el {fechaHora(e.programada)}</p>
        )}

        {e.preparacion.length > 0 && (
          <fieldset className="grid gap-1">
            <legend className="text-etiqueta font-medium text-texto-suave">Preparación</legend>
            {e.preparacion.map((p) => (
              <label key={p.orden} className="inline-flex items-center gap-2 text-dato">
                <input
                  type="checkbox"
                  checked={Boolean(p.hechaEn)}
                  disabled={!puedeEditar || tarea.isPending}
                  onChange={(x) => tarea.mutate({ orden: p.orden, hecha: x.target.checked })}
                />
                {p.tarea}
                {p.hechaEn && (
                  <span className="text-etiqueta text-texto-tenue">
                    {p.hechaPor} · {fechaHora(p.hechaEn)}
                  </span>
                )}
              </label>
            ))}
          </fieldset>
        )}

        {puedeEditar && (
          <div className="grid gap-1">
            {e.faltan.length > 0 && (
              <p className="text-etiqueta text-atencion">
                Para entregarla falta: {e.faltan.join(', ').toLowerCase()}.
              </p>
            )}
            <div>
              <Boton
                variante={e.faltan.length ? 'normal' : 'principal'}
                deshabilitado={entregar.isPending}
                onClick={() => void pedirEntrega()}
              >
                Entregar la unidad
              </Boton>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
