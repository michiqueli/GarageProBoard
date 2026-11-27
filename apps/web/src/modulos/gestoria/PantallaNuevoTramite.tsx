import { accesoDeRuta, contrato } from '@gpb/contracts'
import type { TipoTramite } from '@gpb/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Boton, clasesBoton } from '../../componentes/Boton.tsx'
import { IconoVolver } from '../../componentes/iconos.tsx'
import { Selector } from '../../componentes/Selector.tsx'
import { type ClienteElegido, SelectorCliente } from '../../componentes/SelectorCliente.tsx'
import { SelectorVehiculo, type VehiculoElegido } from '../../componentes/SelectorVehiculo.tsx'
import { Shell } from '../../componentes/Shell.tsx'
import { usarSesion } from '../../sesion/almacen.ts'
import { api } from '../../sesion/cliente.ts'
import { mensajeGeneral } from '../../sesion/consultas.ts'
import { useAtajo, useVolver } from '../../teclado/index.ts'
import { opcionesDe } from '../ventas/ventas.ts'
import { TIPO_TRAMITE } from './gestoria.tsx'

/**
 * Un trámite que no sale de una venta: el usado que entró y hay que transferir, el duplicado de
 * una cédula. Los de una venta se inician desde la venta, con todo cargado.
 */
export function PantallaNuevoTramite() {
  const navegar = useNavigate()
  const cache = useQueryClient()
  const tenantId = usarSesion((e) => e.datos?.tenant.id)
  useVolver(() => void navegar({ to: '/gestoria' }))
  const [tipo, setTipo] = useState<TipoTramite>('transferencia')
  const [vehiculo, setVehiculo] = useState<VehiculoElegido | null>(null)
  const [titular, setTitular] = useState<ClienteElegido | null>(null)
  const [gestorId, setGestorId] = useState<string | null>(null)
  const gestores = useQuery({
    queryKey: ['gestoria', tenantId, 'gestores'],
    queryFn: () => api.gestoria.gestores({ todos: false }),
  })

  const crear = useMutation({
    mutationFn: () =>
      api.gestoria.crear({
        tipo,
        vehiculoId: vehiculo?.id,
        titularId: titular?.id,
        gestorId,
        observaciones: null,
      }),
    onSuccess: async (t) => {
      await cache.invalidateQueries({ queryKey: ['gestoria', tenantId] })
      void navegar({ to: '/gestoria/$id', params: { id: t.id } })
    },
    meta: { exito: 'Trámite iniciado', error: mensajeGeneral },
  })
  const listo = Boolean(vehiculo && titular) && !crear.isPending
  useAtajo('global.guardar', () => listo && crear.mutate(), listo)

  return (
    <Shell titulo="Nuevo trámite" requiere={accesoDeRuta(contrato.gestoria.crear)}>
      <Link to="/gestoria" className={`w-fit ${clasesBoton('normal', 'chico')}`}>
        <IconoVolver />
        Todos los trámites
      </Link>
      <section
        aria-label="El trámite"
        className="grid max-w-2xl gap-3 rounded-base border border-borde bg-superficie p-3"
      >
        <Selector
          etiqueta="Qué trámite"
          valor={tipo}
          opciones={opcionesDe(TIPO_TRAMITE)}
          onChange={(t) => t && setTipo(t)}
        />
        <SelectorVehiculo etiqueta="Vehículo" valor={vehiculo} onChange={setVehiculo} autoFocus />
        <SelectorCliente etiqueta="Titular" valor={titular} onChange={setTitular} />
        <Selector
          etiqueta="Gestor"
          valor={gestorId ?? ''}
          opciones={[
            { valor: '', texto: 'Sin gestor: lo hace la casa' },
            ...(gestores.data ?? []).map((g) => ({ valor: g.id, texto: g.nombre })),
          ]}
          onChange={(v) => setGestorId(v || null)}
        />
        {!listo && !crear.isPending && (
          <p className="text-etiqueta text-texto-suave">Elegí el vehículo y el titular.</p>
        )}
        <div>
          <Boton
            accion="global.guardar"
            variante="principal"
            deshabilitado={!listo}
            onClick={() => crear.mutate()}
          >
            Iniciar el trámite
          </Boton>
        </div>
      </section>
    </Shell>
  )
}
