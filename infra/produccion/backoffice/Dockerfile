# El back-office: su API y su web, compiladas desde el monorepo. Se construye con la raíz del repo
# como contexto. Quedan las dependencias de desarrollo: las migraciones y el alta de operadores
# corren con tsx desde esta misma imagen.
FROM node:24-bookworm-slim

WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@gpb/backoffice-api... --filter=@gpb/backoffice-web...

WORKDIR /app/apps/backoffice/api
ENV NODE_ENV=production
ENV BACKOFFICE_HOST=0.0.0.0
ENV BACKOFFICE_PORT=3090
CMD ["node", "dist/main.js"]
