# Ventas de unidades

El Hito 8, escrito antes de construirlo. Desde el 08/11/2026.

## El principio

Michi lo dijo así: «deben trabajar todos distintos, por lo tanto debemos contemplar todo pero a la
vez hacerlo configurable y opcional». Vamos por todas las concesionarias, así que **ninguna regla de
negocio que varíe queda fija**: se contemplan las variantes, cada una es una opción por
concesionaria con un valor por omisión razonable, y lo optativo no le estorba a quien no lo usa.

Los valores por omisión son supuestos, sin observar una concesionaria real: se revisan con el piloto.

Son dos módulos, ya separados en [el mapa](modulos-del-sistema.md): **cartera** es el stock y
**ventas** es la operación y el plan de ahorro. Se pueden contratar por separado.

## Los pasos

| Paso | Qué | Módulo |
| --- | --- | --- |
| ✅ 1 | Stock de unidades: 0km, usados, consignación, traslados y reservas | cartera |
| ✅ 2 | Compra de la unidad, y gastos y bonificaciones pegados a ella | cartera |
| ✅ 3 | La operación de venta, con financiación de terceros, y su rentabilidad | ventas |
| ✅ 3 b | Financiación propia: anticipo, plan de cuotas, cobranza y mora | financiacion |
| ✅ 4 | Factura, preparación y entrega, con autorización | ventas |
| ✅ 5 | Gestoría, patentamiento y prenda: ver [gestoría](gestoria.md) | gestoria |
| ✅ 6 | Comisiones de los vendedores: ver [comisiones](comisiones.md) | comisiones |
| 7 | Plan de ahorro | ventas |
| 8 | Unidades en producción, por interfaz con la fábrica | cartera |

## Paso 1: el stock

Una **unidad** es el paso de un vehículo por el stock. El vehículo es el de siempre, con su chasis y
su historia: un auto que se vendió y vuelve como usado es la misma ficha y una unidad nueva.

| Dato | Valores |
| --- | --- |
| Condición | 0km, usado |
| Tenencia | Propia, o en consignación con su consignante |
| Origen | Fábrica, compra, parte de pago, consignación, otro |
| Estado | Disponible, reservada, vendida, retirada |
| Dueña | La razón social, en las propias. Por omisión, la de la sucursal donde entra |
| Ubicación | La sucursal donde está |
| Precio | Opcional, en pesos o en dólares: los usados suelen publicarse en dólares |

El stock se ve entre sucursales: al que vende le sirve saber qué hay en la otra.

### Las opciones

En Stock → Configuración, con la acción `configurar Unidad`.

| Opción | Variantes | Por omisión |
| --- | --- | --- |
| **Traslado entre razones sociales** | Sólo cambia dónde está, o cambia la dueña y pide el comprobante | Sólo cambia dónde está |
| **Si una reserva traba** | La unidad queda bloqueada, o se avisa y se puede reservar igual | Bloquea |
| **Vencimiento de la reserva** | Una cantidad de días, o nunca | 7 días |
| **Seña** | Obligatoria u optativa | Optativa |
| **Tenencia de un usado** | Con cuál arranca el alta: propia o consignación | Propia |
| **Moneda** | Con cuál arranca el precio | Pesos |

La tenencia se elige **unidad por unidad**: la opción sólo pone el valor inicial. En una misma
concesionaria un usado entra propio y otro en consignación.

Con una reserva que bloquea, **pasarla por encima** es una excepción: pide la acción
`autorizar Unidad` y un motivo, y la reserva anterior queda como desplazada, a la vista.

Las reservas vencen solas al consultarlas, con la fecha de Argentina: un trabajo programado tendría
que recorrer todas las concesionarias, que es lo que RLS le impide al rol de la aplicación.

## Paso 2: lo que costó

Cada unidad junta su compra, sus gastos y sus bonificaciones, renglón por renglón. Si el flete y la
patente vivieran en otro lado, el margen sería un número inventado.

- **Es optativo.** Quien no carga nada no ve números.
- **Es un permiso aparte**, `CostoUnidad`: el que vende no tiene por qué saber cuánto se pagó. El
  gerente lo tiene; a los demás se lo da cada concesionaria en Roles.
- **Las categorías de gasto** se apagan y se suman en Stock → Configuración.
- **Cada renglón tiene su moneda.** Si no es la de la unidad, lleva cotización en pesos por dólar;
  sin ella no entra en la suma, y la ficha lo dice. Un total inventado es peor que uno incompleto.
- **No se modifica ni se borra**: se anula con motivo, y sigue a la vista.
- **La factura de compra se carga al ingresar la unidad**: número, fecha e importe, y queda como el
  renglón de compra. En un 0km es la de la fábrica.
- **La unidad se ingresa con sus datos**, no buscándola en Vehículos: chasis, motor, color, marca,
  modelo y año; patente y kilómetros sólo si es usada. Por abajo es la misma ficha de vehículo que
  usa el taller, identificada por el chasis: si ya existe (un usado que se atendió acá) se usa esa
  y se le completa lo que falte, sin pisar nada. Así el 0km que se vende hoy llega al taller con
  su historia.

## Paso 3: la venta

Se empieza desde la unidad (**Vender**, en su ficha) o desde Ventas. Nace en **borrador** con el
precio de la unidad y, si el comprador la tenía reservada, con la seña como primer pago.

- **El borrador se guarda entero**: comprador, precio y moneda, y los renglones. Hasta confirmar se
  cambia todo; después, sólo se anula con motivo.
- **Tres clases de concepto**: gastos que paga el cliente (patentamiento, flete) suman al total;
  descuentos restan; **costos de la venta** (una comisión externa, un regalo) no los ve el cliente
  pero restan del margen.
- **Cada concepto va como importe fijo o como porcentaje del precio**: patentamiento, sellos y
  formularios se cobran así. Se guarda el porcentaje y el importe se recalcula con el precio cada vez
  que se guarda el borrador. Un gasto nuevo arranca en porcentaje.
- **Los pagos** dicen el medio: efectivo, transferencia, cheque, tarjeta, financiación (entidad y
  cuotas), seña, otro, o un **usado en parte de pago**, que tiene que estar ingresado en el stock.
- **Cada renglón tiene su moneda**, con cotización si no es la de la venta; sin ella no suma, como
  en los costos.
- **Confirmar** deja la unidad vendida: la reserva del comprador queda «se vendió» y las de otros se
  liberan, con el motivo. Venderla estando reservada para otro pide motivo y el permiso de
  autorizar sobre unidades.
- **La rentabilidad** —precio menos descuentos, menos lo que costó la unidad (paso 2), menos los
  costos de la venta— sólo la ve quien ve los costos, y si la venta está en la moneda de la unidad.
- **Anular** una confirmada devuelve la unidad al stock y lo deja en su historia.
- Numeración propia por concesionaria; la venta queda en la sucursal y con el vendedor de quien la
  empezó.

### Las opciones

En Ventas → Configuración.

| Opción | Por omisión | Qué cambia |
| --- | --- | --- |
| Descuento máximo sin autorización | Sin límite | Pasarlo pide motivo y el permiso `autorizar Venta` |
| Confirmar sólo con todo pagado | No | Con saldo, no confirma |

El rol Vendedor ve, empieza y completa ventas; anular, autorizar y configurar quedan para el gerente
o quien cada concesionaria elija en Roles.

## Paso 3 b: la financiación propia

Hoy «Financiación» es un pago: un banco o la financiera de la marca le paga a la concesionaria.
Muchas financian ellas mismas: el cliente entrega un anticipo y el resto lo paga en cuotas. Eso es
un crédito, no un renglón:

- **El plan**: anticipo, cantidad de cuotas, tasa o cuota fija, primer vencimiento y frecuencia.
- **La cuenta corriente del cliente**, cuota por cuota, con su vencimiento.
- **La cobranza en Caja**, con su recibo, y la imputación a las cuotas.
- **La mora**: punitorios, avisos y el listado de atrasados.
- **Los papeles**: pagarés o prenda a favor de la concesionaria.

Configurable y opcional: tasa por omisión, cuotas máximas, punitorios sí o no, prenda exigida o
no. El plan de ahorro es otra cosa (paso 7): lo cobra la administradora, y una adjudicación
termina en una venta de estas.

**Es un módulo aparte**, `financiacion`, que depende de ventas y se prende desde el back-office.
La que no financia no lo tiene y no ve nada de esto.

### El cálculo

En `packages/core/src/financiacion.ts`, puro y con sus tests.

| Sistema | Cómo sale la cuota |
| --- | --- |
| Francés | Cuota fija; el interés va sobre el saldo, así que al principio se paga más interés |
| Directo | El interés se calcula una vez sobre todo el capital y se reparte igual: «el 3 % mensual directo» |
| Cuota fija | Se pacta el importe de la cuota; el interés es lo que pasa del capital |
| Sin interés | El capital en partes iguales |

- La tasa es **nominal anual**; la del período es la anual dividida por 12, 24 o 52. Se muestra
  también la **efectiva anual**, que es la que permite comparar sistemas.
- **Vencimientos** mensuales, quincenales o semanales. Las mensuales conservan el día del primero
  y en un mes más corto caen el último día.
- Los centavos que no se dividen van **a la última cuota**: la suma de los capitales es exacta.
- **El estado del crédito no se guarda, se calcula**: se repasan los cobros en orden y cada uno
  se imputa a la cuota más vieja, primero su punitorio y después la cuota. Lo pagado de más va a
  las que siguen. No se cobra más de lo que se debe.
- **El punitorio** es un porcentaje diario sobre lo que falta de la cuota. Los días de gracia lo
  postergan, no lo perdonan: pasados, corre desde el vencimiento. Lo que se pactó para la mora
  queda en el crédito; cambiar la configuración no toca los créditos que ya existen.

### Las opciones

En Ventas → Configuración, con el módulo prendido.

| Opción | Por omisión |
| --- | --- |
| Sistema | Francés |
| Tasa nominal anual | Sin tasa: se escribe en cada plan |
| Cuotas máximas | 36 |
| Frecuencia | Mensual |
| Anticipo mínimo | Sin mínimo |
| Punitorio diario | No cobra |
| Días de gracia | 0 |
| Documento que se firma | Ninguno; o pagarés, o prenda |

### Los pasos

1. ✅ El cálculo: sistemas, vencimientos, tasa efectiva, punitorios e imputación.
2. ✅ La venta con plan: el resto en cuotas en el borrador; confirmar genera las cuotas y les
   copia la mora que dice la configuración. Lo financiado no es pagado, pero deja de ser saldo.
   Un anticipo bajo el mínimo pide autorización, como el descuento. Con recibos, la venta no se
   anula: primero los recibos.
3. ✅ El plan en la pantalla de la venta, con las cuotas a la vista mientras se escribe, y sus
   opciones en Ventas → Configuración.
4. ✅ La cobranza: **Cobranza de cuotas**, en el menú, con los atrasados arriba. Recibo numerado
   por concesionaria, que no es comprobante fiscal: la venta se factura entera. Se imputa solo,
   con el punitorio del día; `F4` pide confirmar y recién ahí cobra. El recibo se anula con
   motivo, del último para atrás: anular uno del medio cambiaría lo ya impreso en los siguientes.
5. ✅ La cuenta corriente de cada crédito, cuota por cuota; sus créditos en la ficha del
   cliente; y el aviso de lo vencido por mail, que queda en la auditoría de la venta.
6. ✅ Los papeles: el recibo impreso (original y duplicado, y el anulado marcado) y los pagarés,
   uno por cuota y tres por hoja, con el importe en letras y lo que pide el Decreto-Ley 5.965/63.
   La prenda se inscribe con la [gestoría](gestoria.md): el trámite sale de la venta con la
   concesionaria como acreedora y el capital financiado.

Permiso aparte para cobrar, `Cobro`: ver, crear y anular. El cajero cobra; anular un recibo
queda para el administrativo y el gerente.

## Paso 4: facturar y entregar

### La factura

La venta confirmada aparece en **Caja**, junto a las órdenes y los pedidos de mostrador. Elegirla
carga la factura con lo que dice la venta, y se emite como cualquier otra:

- **La unidad**, con marca, modelo, color, chasis, motor y dominio, al precio **con el descuento
  ya aplicado**: un renglón con bonificación en porcentaje no da el centavo.
- **Los gastos del cliente**, cada uno en su renglón, o ninguno si la concesionaria los cobra por
  cuenta y orden.
- **Una venta en dólares se factura en pesos**: la caja escribe la cotización del día.
- Con plan de cuotas propio, la condición de venta es cuenta corriente.
- **La factura queda atada a la venta.** Si se anula con una nota de crédito, la venta vuelve a
  caja sola: no se marca, se calcula. Facturada, la venta no se anula: primero la nota de crédito.

### La entrega

- **La preparación**: las tareas de la concesionaria se copian a la venta al confirmarla, y se
  tildan una por una, con quién y cuándo.
- **El día de la entrega** se agenda; *Ventas → Para entregar* es la agenda, por fecha.
- **Entregar** pide quién la retira. Lo que la concesionaria exige y falte —factura, saldo,
  preparación— pide el permiso `autorizar Venta` y un motivo, que queda en la venta.
- **Una entrega no se deshace**, y la venta entregada no se anula.

### Las opciones

En Ventas → Configuración.

| Opción | Por omisión |
| --- | --- |
| IVA de un 0km, de un usado y de los gastos | 21 % |
| Los gastos del cliente van en la factura | Sí |
| Para entregar: factura, saldo cobrado, preparación terminada | Las tres |
| Tareas de preparación | Lavado y preparación, control de pre-entrega, papeles listos |

## Lo que todavía no está

- Generar el comprobante del traslado: por ahora se anota su número.
- El régimen de IVA de bienes usados (IVA sobre la diferencia): hoy el usado lleva la alícuota
  que se elija, sobre el precio entero.
- El interés de las cuotas propias, que se factura con cada cuota.
- El boleto de compraventa impreso.
