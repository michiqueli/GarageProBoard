# Gestoría

Los trámites ante el Registro del automotor: patentar un 0km, transferir un usado, inscribir y
cancelar prendas, sacar duplicados. Quién los hace, lo que cuestan y los formularios que usan.
Paso 5 del hito 8. Desde el 27/11/2026.

**Es un módulo aparte**, `gestoria`, que depende sólo del núcleo y se prende desde el back-office:
una concesionaria puede tramitar sin vender con el sistema, y otra puede tercerizarlo todo y no
usarlo. Lo que varía entre concesionarias se configura; los valores por omisión son supuestos, a
revisar con el piloto.

## Los gestores

- **De la casa o de afuera.** Uno de la casa no lleva cuenta: no se le adelanta plata. Uno de afuera
  sí.
- **La cuenta corriente** del de afuera: lo que se le adelanta y se le paga suma; lo que gastó en
  sus trámites y lo que devolvió, resta. El saldo es lo que tiene de la concesionaria sin rendir;
  negativo, lo que se le debe.
- Darlos de alta y de baja es configurar la gestoría: el gerente, o quien cada concesionaria elija.

## Los trámites

| Tipo | Qué es |
| --- | --- |
| Inscripción inicial | El patentamiento del 0km |
| Transferencia | El usado que cambia de titular |
| Prenda | La inscripción de la prenda |
| Cancelación de prenda | Cuando se terminó de pagar |
| Duplicado | Título, cédula u otro papel |
| Otro | Lo que no entra en los anteriores |

Cada trámite es de **un vehículo y un titular**. Desde una venta salen solos, y una venta no tiene
dos trámites vivos del mismo tipo.

```
pendiente → presentado → inscripto → entregado
               ↓   ↑
            observado
(anulado, mientras no esté inscripto)
```

- **Presentado**, con la fecha y el registro seccional.
- **Observado**, con lo que dijo el Registro; se vuelve a presentar.
- **Inscripto**. En una inscripción inicial pide el **dominio**, que queda en la ficha del vehículo:
  el taller lo ve con su patente. No se asigna un dominio que ya tiene otro vehículo.
- **Entregado**: los papeles llegaron al cliente, y a quién se le dieron.
- **Anulado**, con motivo. Lo inscripto ya no se anula desde acá.

La lista muestra primero los vivos más viejos: son los que hay que ir a reclamar.

### La prenda

Una prenda iniciada desde una venta sale con su acreedor y su monto: con financiación propia, la
razón social de la concesionaria y el capital financiado; con financiación de un banco o una
financiera, esa entidad y lo que financió. Se puede corregir hasta que se entregue.

### Los gastos

Renglón por renglón —arancel, sellos, honorarios—, cada uno con **quién lo paga**: el cliente o la
concesionaria. Los de un trámite con gestor de afuera van a su cuenta.

## Los formularios

Los formularios del Registro son numerados y se pagan. Se **cargan por rango** de número de control,
se le pueden dar a un gestor, y se anotan en el trámite que los usa. Un formulario se usa una vez:
si el trámite se anula, sus formularios quedan anulados, con el motivo.

## Con ventas

Una opción nueva en Ventas → Configuración: **exigir la patente para entregar** —la inscripción
inicial del 0km, o la transferencia del usado, inscripta—. Por omisión, no. Sin el módulo de
gestoría, no se mira.

## Lo que todavía no está

- Llenar e imprimir los formularios: se usan los preimpresos del Registro.
- Los aranceles del Registro por tabla: se escriben a mano.
- Cobrarle al cliente los gastos a su cargo: van en la venta como gastos del cliente.
