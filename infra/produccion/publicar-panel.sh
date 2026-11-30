#!/bin/bash
# Publica el back-office de producción desde la rama `main`. Corre en la PC: copia lo versionado,
# nada más (ni el `.env` ni `secretos/`), y lo instala en el VPS.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

SSH=(ssh -i "$HOME/.ssh/garageproboard" -o IdentitiesOnly=yes -o BatchMode=yes root@72.62.13.196)

"${SSH[@]}" 'rm -rf /var/www/garageproboard/repo && mkdir -p /var/www/garageproboard/repo'
git archive main | "${SSH[@]}" 'tar x -C /var/www/garageproboard/repo'
"${SSH[@]}" 'bash /var/www/garageproboard/repo/infra/produccion/actualizar-panel.sh'
