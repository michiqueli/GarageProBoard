#!/bin/bash
# Da de alta un operador del back-office, en demo o en producción. Corre en la PC de quien va a ser
# operador: la contraseña se genera en el VPS y aparece una sola vez, en esta terminal.
#
#     bash infra/produccion/crear-operador.sh demo correo@ejemplo.com "Nombre Apellido"
#     bash infra/produccion/crear-operador.sh produccion correo@ejemplo.com "Nombre Apellido"
set -euo pipefail

copia="${1:-}"
correo="${2:-}"
nombre="${3:-}"
if [[ "$copia" != demo && "$copia" != produccion ]] || [[ -z "$correo" || -z "$nombre" ]]; then
  echo 'Uso: bash infra/produccion/crear-operador.sh demo|produccion correo@ejemplo.com "Nombre"'
  exit 1
fi

if [[ "$copia" == demo ]]; then
  contenedor=gpb-demo-backoffice
  env=/var/www/garageproboard-demo/.env.demo
else
  contenedor=gpb-prod-backoffice
  env=/var/www/garageproboard/infra/produccion/.env
fi

# La URL del dueño del esquema se arma adentro del contenedor: no queda en ninguna línea de comandos.
ssh -i "$HOME/.ssh/garageproboard" -o IdentitiesOnly=yes root@72.62.13.196 \
  "set -a; . $env; set +a; docker exec -e POSTGRES_PASSWORD -w /app/packages/db $contenedor \
   sh -c 'DATABASE_URL=postgres://gpb:\$POSTGRES_PASSWORD@postgres:5432/gpb ./node_modules/.bin/tsx scripts/operador.ts \"\$0\" \"\$1\"' \
   $(printf '%q' "$correo") $(printf '%q' "$nombre")"
