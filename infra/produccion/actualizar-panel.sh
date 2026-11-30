#!/bin/bash
# Pone en producción el back-office con lo que haya en /var/www/garageproboard/repo: migra la base,
# habilita los roles, carga los catálogos y levanta el back-office. Lo llama `publicar-panel.sh`, y
# se puede correr todas las veces que haga falta.
#
# No toca Postgres ni Redis: corren con su `.env` de siempre, en /var/www/garageproboard/infra.
set -euo pipefail

BASE=/var/www/garageproboard
ENV="$BASE/infra/produccion/.env"
cd "$BASE/repo/infra/produccion"

# Las contraseñas de los roles de la aplicación y del back-office se generan una sola vez, acá, y
# no pasan por ningún otro lado.
g() { openssl rand -base64 48 | tr -d '\n/+='; }
for clave in APP_DB_PASSWORD BACKOFFICE_DB_PASSWORD; do
  if ! grep -q "^$clave=" "$ENV"; then
    echo "$clave=$(g)" >> "$ENV"
  fi
done
chmod 600 "$ENV"

set -a
# shellcheck disable=SC1090
. "$ENV"
set +a

compose=(docker compose -f docker-compose.yml --env-file "$ENV")
"${compose[@]}" build backoffice

# Con el usuario dueño del esquema. La URL se arma adentro del contenedor: la contraseña no queda
# en la línea de comandos.
db() {
  "${compose[@]}" run --rm --no-deps -e POSTGRES_PASSWORD -e APP_DB_PASSWORD \
    -e BACKOFFICE_DB_PASSWORD -e NODE_ENV=production -w /app/packages/db backoffice \
    sh -c "DATABASE_URL=postgres://gpb:\$POSTGRES_PASSWORD@postgres:5432/gpb ./node_modules/.bin/tsx $1"
}
db scripts/migrate.ts
db scripts/app-role.ts
db scripts/sembrar.ts

# Sólo el back-office: Postgres y Redis siguen como están.
"${compose[@]}" up -d --wait --no-deps --no-build backoffice

# La web son archivos: los sirve el nginx del VPS en panel.garageproboard.com.
rm -rf "$BASE/panel.nuevo"
mkdir -p "$BASE/panel.nuevo"
docker run --rm -v "$BASE/panel.nuevo:/salida" gpb-prod-backoffice sh -c 'cp -r /app/apps/backoffice/web/dist/. /salida/'
rm -rf "$BASE/panel"
mv "$BASE/panel.nuevo" "$BASE/panel"
chown -R www-data:www-data "$BASE/panel"
echo "== PANEL DE PRODUCCIÓN ACTUALIZADO"
