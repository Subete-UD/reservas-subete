# reservas-crud

API CRUD de reservas (Express + TypeScript + Sequelize). Valida la cabecera interna del gateway en rutas de negocio.

## Validadores (DG04)

- `src/validators/reserva.validators.ts`: esquemas Zod (`.strict()`) para creación, PATCH de estado, id de ruta y consulta de listado. Exporta `transicionPermitida` (tabla 6.1) sin conectarla a endpoints.
- `src/middlewares/validation.middleware.ts`: `validarCuerpo`, `validarParametros`, `validarConsulta`; datos validados en `res.locals.validated` (no en `req.body`/`req.query`).
- Errores 400: `{ codigo: "solicitud_invalida", mensaje, detalle: { origen, errores: [{ campo, motivo }] } }` con `origen` `body|params|query`, sin eco de valores ni stack. Errores no controlados: 500 `error_interno`.

## Listado de reservas (DG05)

- `GET /reservas` pasa por `gatewayMiddleware`, valida la consulta con `validarConsulta(listarReservasQuerySchema)` y lee solo `res.locals.validated.query`.
- Filtros opcionales: `usuarioId` → `pasajero_id`, `rutaId` → `ruta_id` y `estado` con igualdad exacta. Defaults: `page=1`, `limit=10`; `offset = (page - 1) * limit`.
- Respuesta 200: `{ data, pagination: { page, limit, total, totalPages } }`. El contrato no define orden ni cabeceras; se usa `creado_en DESC, id ASC` como desempate.
- El serializador usa `get({ plain: true })`, expone propiedades snake_case, convierte fechas `Date` a ISO y deja `costo`/`penalizacion` como `number`.
- `usuarioId` es opcional en el contrato; los consumidores del CRUD (el MID) deben enviarlo siempre para consultar las reservas de un pasajero.
- No hay índices en `pasajero_id`, `ruta_id` ni `estado`; crearlos queda como tarea aparte.

## Scripts

- `npm run build -w reservas-crud`
- `npm test -w reservas-crud`

## Instalación y base de datos

Desde la raíz del monorepo:

```sh
npm ci
docker compose up -d postgres
docker compose exec reservas-crud npm run migrate:production
docker compose exec reservas-crud npm run migrate:verify:production
```

El CRUD requiere `DATABASE_URL` o las variables `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` y `DB_PASSWORD`. Las rutas de negocio también requieren `GATEWAY_INTERNAL_SECRET`; `/health` permanece público.

Las migraciones se ejecutan en orden por Sequelize. La migración de `conductor_id` es obligatoria y no permite agregar la columna sobre una base con reservas existentes sin una migración de datos explícita. Las semillas deben ejecutarse solo en una base de demostración y después de migrar el esquema; nunca se deben aplicar sobre datos operativos.

Para verificar el contrato y las pruebas sin Docker:

```sh
npm run build
npm test -w reservas-crud -- --runInBand
```

La suite `tests/dg15-simulacion.test.js` comprueba la definición de Compose, PostgreSQL 16, healthchecks, migraciones principales, `conductor_id` obligatorio y el formato común de errores. Esta simulación no sustituye una ejecución contra PostgreSQL real.
