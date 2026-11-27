# Comisiones de los vendedores

Paso 6 del hito 8. Desde el 27/11/2026.

**Es un módulo aparte**, `comisiones`, que depende de ventas y se prende desde el back-office. Lo
que varía entre concesionarias se configura; los valores por omisión son supuestos, a revisar con
el piloto.

## Las reglas

Cada regla dice **sobre qué** y **cuánto**:

| Base | Cuánto |
| --- | --- |
| Fijo | Un importe por unidad vendida, en pesos o en dólares |
| Precio | Un porcentaje del precio, con los descuentos ya restados |
| Margen | Un porcentaje de lo que deja la venta |

Y **para quién**: general, para los 0km o los usados, para un vendedor, o para un vendedor y una
condición. **Gana la más específica**: la del vendedor y la condición, después la del vendedor,
después la de la condición, después la general. Una venta sin regla queda en cero, con el aviso.

- **Sobre el margen** hace falta lo que costó la unidad (paso 2). Sin eso, o si la venta está en
  otra moneda que la unidad, la comisión queda en cero y lo dice. Una venta con pérdida no le
  descuenta nada al vendedor.
- La comisión va **en la moneda de la venta**, y el importe fijo en la suya: una liquidación no
  mezcla pesos con dólares, los suma por separado.

## Cuándo se gana

Al confirmar la venta, al facturarla o al entregarla. **Por omisión, al entregar.** Si se elige
facturar, cuenta la factura que vale: anulada con nota de crédito, la venta deja de estar
devengada.

## La liquidación

Se prepara **por vendedor, hasta una fecha**, y entra **todo lo devengado hasta ese día que no se
liquidó**: no hay períodos que se pisen ni ventas que se pierdan entre un mes y otro.

- **En borrador** se recalcula con las reglas de hoy y se le suman o restan **ajustes a mano**,
  con su motivo: un premio por objetivo, un adelanto. Los ajustes sobreviven al recálculo. Un
  vendedor tiene un borrador por vez.
- **Cerrada**, sus importes quedan fijos, con cómo salió cada uno («1 % del precio»): cambiar las
  reglas después no la toca.
- **Pagada**, terminó.
- **Anulada**, con motivo, mientras no esté pagada: sus ventas vuelven a la próxima.
- **Una venta anulada después de liquidada** entra en la próxima liquidación en negativo.

El vendedor no ve las comisiones: las liquida el administrativo o el gerente, o quien cada
concesionaria elija en Roles.

## Lo que todavía no está

- Que cada vendedor vea las suyas.
- Objetivos y escalas por cantidad vendida.
- Comisiones por la financiación colocada, los seguros o el plan de ahorro.
- El recibo de la liquidación impreso.
