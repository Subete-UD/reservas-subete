# Súbete — Grupo C · Reservas

Backend de reservas de viajes compartidos entre estudiantes. El Grupo C mantiene dos APIs independientes.

| Aplicación | Puerto local | Responsabilidad |
| --- | --- | --- |
| `reservas-crud` | 3001 | Persistencia y operaciones sobre reservas en PostgreSQL. |
| `reservas-mid` | 3002 | Orquestación de reservas, cancelaciones e integración con el clúster. |

**Índice**

1. [Arquitectura utilizada y por qué](#1-arquitectura-utilizada-y-por-qué)
2. [Qué va en cada parte](#2-qué-va-en-cada-parte)
3. [Descripción de las APIs](#3-descripción-de-las-apis)
4. [Lenguaje y framework](#4-lenguaje-y-framework)
5. [Dependencias principales](#5-dependencias-principales)
6. [Variables de entorno](#6-variables-de-entorno)
7. [Cómo ejecutar localmente](#7-cómo-ejecutar-localmente)
8. [Cómo correr las pruebas](#8-cómo-correr-las-pruebas)
9. [Flujo del pipeline de GitHub Actions](#9-flujo-del-pipeline-de-github-actions)
10. [Integración con el clúster Súbete](#10-integración-con-el-clúster-súbete)
11. [Ficha del API de tercero](#11-ficha-del-api-de-tercero)
12. [Integrantes](#12-integrantes)

## 1. Arquitectura utilizada y por qué

El CRUD es dueño de los datos y aplica las restricciones de persistencia. El MID decide qué operaciones ejecutar y realiza sus llamadas internas, incluido el acceso al CRUD propio, mediante el gateway. Así el flujo previsto es **MID → Gateway → CRUD → PostgreSQL**, con Rutas y Reputación también detrás del gateway. Open-Meteo se consume directamente desde el MID.

En `main` están integrados la conexión PostgreSQL, el modelo, la migración inicial, el listado CRUD y los clientes de gateway, Rutas, Reputación y clima. Ambos servicios exponen `/health` y protegen las rutas de negocio. En Azure se confirmó la red privada, DNS/TCP/TLS de PostgreSQL y la creación de la base. El primer CD y el flujo funcional por el gateway carecen de evidencia en este registro. [Progreso y evidencias](docs/PROGRESS.md)

### Diagrama de arquitectura

```mermaid
flowchart LR
    U[Usuario / Cliente] -->|OAuth2 Client Credentials| E[Emisor de tokens]
    E -->|JWT| U
    U -->|HTTPS + JWT| G[API Gateway - KrakenD]

    subgraph C[Grupo C - Reservas]
        MID[reservas-mid / Express]
        CRUD[reservas-crud / Express]
        DB[(PostgreSQL)]
        CRUD -->|Sequelize / TLS| DB
    end

    G -->|Cabecera interna| MID
    G -->|Cabecera interna| CRUD
    MID -->|Solicita JWT| E
    MID -->|Llamadas internas con JWT| G
    G --> A[Grupo A - Rutas]
    G --> B[Grupo B - Perfiles y Reputación]
    MID -->|HTTPS| M[Open-Meteo API]
```

## 2. Qué va en cada parte

```text
apps/
  reservas-crud/
    src/          HTTP, validación, modelo y acceso a PostgreSQL
    config/       Configuración de Sequelize CLI
    migrations/   Esquema versionado
    scripts/      Smoke de producción
    tests/        Pruebas CRUD
  reservas-mid/
    src/          HTTP, protección y clientes de integración
    tests/        Pruebas de clientes y protección HTTP
contracts/        Borradores OpenAPI 3.0.3 de ambas APIs
docs/             Requisitos, metodología, guías y evidencias
.github/
  workflows/      CI y CD
  scripts/        Scripts de aprovisionamiento y despliegue
```

La raíz agrupa los workspaces, el lockfile, Docker Compose y el ejemplo de configuración.

## 3. Descripción de las APIs

### CRUD

| Método y ruta | Entrada | Éxito | Scope propuesto |
| --- | --- | --- | --- |
| `GET /reservas` | `usuarioId`, `rutaId`, `estado`, `page`, `limit` opcionales | 200, `{data, pagination}` | `reservas:leer` |
| `GET /reservas/{id}` | `id` | 200, `Reserva` | `reservas:leer` |
| `POST /reservas` | `ruta_id`, `pasajero_id`, `conductor_id`, `cupos`, `abordaje`, `descenso`, `costo` | 201, `Reserva` pendiente | `reservas:escribir` |
| `PATCH /reservas/{id}/estado` | `id` y `{estado}` | 200, `Reserva` actualizada | `reservas:escribir` |
| `DELETE /reservas/{id}` | `id` de reserva pendiente | 204, sin cuerpo | `reservas:escribir` |

`pagination` contiene `page`, `limit`, `total` y `totalPages`. `Reserva` contiene `id`, `ruta_id`, `pasajero_id`, `conductor_id`, `cupos`, `abordaje`, `descenso`, `costo`, `estado`, `penalizacion`, `creado_en` y `actualizado_en`. `conductor_id` es un `string` obligatorio y no nulo desde la creación de toda reserva, pendiente o confirmada. Los estados son `pendiente`, `confirmada`, `cancelada` y `completada`. El PATCH público de v0.2 solo permite pendiente → confirmada y confirmada → completada, con sus validaciones. Toda solicitud por PATCH hacia `cancelada` devuelve 409 con `codigo: "cancelacion_requiere_mid"`. Las reservas pendientes y confirmadas se cancelan mediante el endpoint público del MID y la operación interna atómica. Las demás transiciones inválidas devuelven 409.

### MID

| Método y ruta | Entrada | Éxito | Scope propuesto |
| --- | --- | --- | --- |
| `POST /reservas/reservar-cupo` | `rutaId`, `pasajeroId`, `cupos`, `abordaje`, `descenso` | 201, `{mensaje, reserva, desgloseCosto}` | `reservas:escribir` |
| `POST /reservas/{id}/cancelar` | `id` | 200, `{mensaje, reservaId, estado, penalizacion, cuposLiberados, cancelacionTardia}` | `reservas:escribir` |
| `GET /reservas/{id}/clima` | `id` | 200, pronóstico o resultado degradado | `reservas:leer` |

Ambas APIs ofrecen `GET /health` para diagnóstico sin cabecera interna. Las tablas publican **v0.2 aceptada por el Grupo C**. Los scopes son propuestas pendientes de [N18](https://github.com/Subete-UD/reservas-subete/issues/19).

### Contrato interno CRUD–MID

Los tres endpoints internos pasan por el gateway y quedan restringidos al cliente autorizado del MID. Los nombres definitivos de scopes y el routing se coordinan en [N18](https://github.com/Subete-UD/reservas-subete/issues/19).

| Operación | Entrada | Éxito y errores |
| --- | --- | --- |
| `POST /reservas/confirmadas` | UUID `idOperacion`, `ruta_id`, `pasajero_id`, `conductor_id`, `cupos`, `abordaje`, `descenso` y `costo` calculado por el MID. | 201 con `Reserva` confirmada. Repetición idéntica: 200 con la reserva actual. Reutilización del UUID con otro tipo de operación o datos distintos: 409 `conflicto_idempotencia`. |
| `GET /reservas/operaciones/{idOperacion}` | UUID de la operación. | 200 con el estado actual de `Reserva` asociada a una creación confirmada persistida, aunque luego esté cancelada o completada. 404 si no se encuentra la operación. Es una lectura sin efectos. |
| `POST /reservas/{id}/cancelaciones` | `id` y `{idOperacion, penalizacion}`. | 200 con `Reserva`. Repetición idéntica: 200 sin otra escritura. El CRUD guarda estado y penalización atómicamente. Una reserva ya cancelada con un UUID nuevo devuelve 409. |

- **Activas.** `pendiente` y `confirmada`. El MID consulta antes de descontar con `GET /reservas?usuarioId={id}&rutaId={id}&estado=activa&page=1&limit=1`. `activa` solo es un filtro. PostgreSQL garantiza, incluso bajo concurrencia, máximo una activa por pasajero y ruta.
- **Confirmación y recuperación.** El MID genera el UUID antes de descontar y lo reutiliza. El CRUD garantiza la unicidad y conserva el ID durante la vida de la reserva. Ante timeout, el MID consulta el resultado o reintenta con el mismo ID. Un 404 aislado no acredita un rechazo definitivo. `POST /reservas` sigue creando pendientes y el PATCH mantiene pendiente → confirmada.
- **Comparación de reintentos.** El CRUD compara UUID, tipo de operación y datos de negocio originales validados, independientemente del orden de las propiedades JSON y del estado actual de la reserva. En confirmación compara `ruta_id`, `pasajero_id`, `conductor_id`, `cupos`, `abordaje`, `descenso` y `costo`. En cancelación compara el ID de reserva y `penalizacion`. Compara los importes a dos decimales. Una repetición idéntica no escribe de nuevo y devuelve 200; un UUID reutilizado para otro tipo de operación o datos distintos devuelve 409 con `codigo: "conflicto_idempotencia"`.
- **Compensación.** Tras rechazo definitivo de la escritura, el MID solicita devolver una sola vez los cupos efectivamente descontados. Ante un resultado ambiguo de la escritura, recupera o reintenta antes de compensar. Mientras el resultado de la escritura siga ambiguo, el MID no devuelve cupos. Si sigue sin poder determinarlo, conserva el seguimiento con el UUID original y responde 503 con `{codigo: "operacion_pendiente_conciliacion", mensaje, detalle: {idOperacion}}`. La devolución se intenta como máximo una vez por cupo descontado. Si no se confirman todas, responde 503 `compensacion_fallida` con `{idOperacion, cuposDevueltos, cuposNoDevueltos}` y `resultadoIncierto: true` cuando algún `+1` no pudo confirmarse.
- **Penalización y cancelación.** El MID calcula 50 % de `costo` si faltan menos de `CANCELACION_TARDIA_MIN` minutos para la salida, y cero en el umbral o después. El umbral es configurable y vale 60 por defecto. Los importes usan COP, dos decimales y redondeo decimal `HALF_UP` al centavo. El CRUD persiste el resultado junto con `cancelada`. El MID genera un UUID nuevo por cancelación, conserva el progreso en memoria de la instancia y libera cada cupo confirmado una sola vez; si un cupo queda incierto no lo reintenta automáticamente. La recuperación durable entre reinicios corresponde a DB16. El PATCH público no permite eludir la cancelación interna.
- **Participantes.** Nicolás confirmó que nunca se ha creado una reserva. Toda alta v0.2 requiere `conductor_id` desde el inicio. El MID toma el conductor de Rutas y el CRUD lo persiste. Una reasignación antes de completar exige notificación y actualización mediante el flujo a coordinar. Las lecturas no actualizan el conductor. Solo se completa con conductor efectivo identificado y, al completar, los participantes quedan inmutables. B comprueba los IDs persistidos y el estado `completada` para calificar.
- **Errores internos.** Cuerpo `{codigo, mensaje, detalle?}`. 400 entrada inválida, 404 recurso u operación ausente, 409 duplicado, transición inválida o conflicto de idempotencia, y 503 dependencia indisponible o resultado pendiente de conciliación. El error de conciliación incluye un identificador de seguimiento.

### Matriz de N19

| Criterio | Evidencia y tareas | Estado |
| --- | --- | --- |
| Operaciones y scopes | Tablas CRUD, MID e internas. N20, DG13 y DG16. | Operaciones aceptadas por el Grupo C. Scopes y acceso efectivo pendientes de N18. |
| Confirmación y compensación | Alta separada, UUID, consulta de resultado y devolución condicionada. DG13, DB09, DB10 y DB16. | Aceptado. Implementación pendiente. |
| Penalización | Umbral, COP y HALF_UP, escritura atómica y recuperación. DG10, DG13 y DB13–DB16. | Aceptado. DB13 implementa umbral configurable y cálculo HALF_UP; escritura atómica y recuperación pendientes de DG10, DG13, DB14–DB16. |
| Activas | Filtro especial, estados y unicidad concurrente. DG11, DG13, DB05 y DB19. | Aceptado. Implementación pendiente. |
| Participantes | Conductor obligatorio desde la creación, reasignación notificada e inmutabilidad al completar. DG13, DB02, DB09 y N18. | Aceptado internamente. Falta incorporar el campo al esquema, modelo y OpenAPI, y coordinar las notificaciones con A. |
| Errores | Formato interno y catálogo por tipo de fallo. DG14, DG16, N20 y DB20. | Aceptado, incluidos `conflicto_idempotencia`, `cancelacion_requiere_mid` y el cuerpo de conciliación. OpenAPI MID actualizado en DB20; implementación depende de DG14/DG16. |

La aceptación de Daniel Gómez y Daniel Barrera fue comunicada por Nicolás. La revisión formal del PR se verifica por separado.

**Acuerdo interno completo.** Nicolás comunicó la aceptación de ambos Daniel sobre el 503, la comparación de reintentos, la consulta del estado actual y el comportamiento del PATCH público. N18 mantiene scopes, routing, conectividad, idempotencia de cupos y notificación de reasignaciones con A.

### Errores respaldados y diferencias con los OpenAPI

| Operación | Errores documentados |
| --- | --- |
| CRUD listado | 400 filtros o paginación inválidos, 500 error de consulta, 503 servicio no disponible. El borrador incluye 401 y 403 para autenticación/autorización del gateway o protección interna. |
| CRUD detalle | 404 reserva inexistente. |
| CRUD creación pendiente | 400 entrada inválida. El borrador añade 409 por conflicto, mientras §6.1 enumera 201 y 400. |
| CRUD cambio de estado | 400 entrada inválida, 404 reserva inexistente, 409 transición inválida, incluido `cancelacion_requiere_mid` al solicitar `cancelada` por PATCH en v0.2. |
| CRUD eliminación | 404 reserva inexistente, 409 reserva que no está pendiente. |
| MID reserva | 400 entrada inválida, 403 `usuario_bloqueado`, 404 ruta o recurso inexistente, 409 `ruta_cerrada`, `sin_cupos` o reserva activa duplicada, 503 dependencia indisponible. |
| MID cancelación | 404 reserva inexistente, 409 cancelada o completada, 503 dependencia indisponible. |
| MID clima | 404 recurso inexistente, 503 si falla la consulta previa necesaria de la ruta. Los fallos de Open-Meteo se degradan a 200. |

El cuerpo común de error es `{codigo, mensaje, detalle}`. Los borradores dejan `detalle` opcional. El cliente genérico espera ese objeto para preservar el error de negocio. En el gateway, 401 corresponde a autenticación y 403 a scope insuficiente. En el servicio, la cabecera interna ausente produce 401 y la incorrecta 403. El cliente trata respuestas incompatibles de dependencias como 502 controlado en los clientes específicos que ya validan respuestas.

Los contratos del repositorio incluyen `conductor_id` en la reserva de ambas APIs. El CRUD admite `estado=activa` y conserva `activa=true` para los consumidores existentes. El PATCH público devuelve 409 `cancelacion_requiere_mid` cuando se solicita cancelar. Las tres rutas internas requieren en producción el enrutamiento y la autorización del cliente MID en el gateway. Consulta [las evidencias y condiciones de integración](docs/progress/27-cierre-desarrollo.md).

[OpenAPI CRUD](contracts/reservas-crud.yaml) · [OpenAPI MID](contracts/reservas-mid.yaml) · [Requisitos del clúster, §6](docs/REQUIREMENTS.md#6-grupo-reservas) · [Acuerdos históricos, PR #71](https://github.com/Subete-UD/reservas-subete/pull/71) · [N19](https://github.com/Subete-UD/reservas-subete/issues/20)

## 4. Lenguaje y framework

Ambos servicios usan Node.js 22, TypeScript estricto 5.9.3 y Express 4.22.3. El CRUD usa PostgreSQL 16 en Compose y Sequelize 6.37.8. Las versiones de librerías indicadas corresponden al lockfile. Las imágenes ejecutan JavaScript compilado como usuario sin privilegios.

## 5. Dependencias principales

| Servicio | Dependencias y propósito |
| --- | --- |
| CRUD | Sequelize 6.37.8 y `pg` 8.23.1 para persistencia. Sequelize CLI 6.6.5 para migraciones. Zod 4.6.7 para validación. |
| MID | Axios 1.21.1 para HTTP y Zod 4.6.7 para validación de configuración y respuestas. |
| Ambos | dotenv para configuración local. Jest 29.7.0 y Supertest 7.3.2 para pruebas. |

## 6. Variables de entorno

| Servicio | Variable | Cuándo se requiere | Propósito o ejemplo local |
| --- | --- | --- | --- |
| CRUD | `CRUD_PORT` | Opcional | `3001` |
| CRUD | `DATABASE_URL` | Alternativa a `DB_*` | URL PostgreSQL sin parámetros de consulta. |
| CRUD | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Si falta `DATABASE_URL` | Host local `127.0.0.1`, puerto `5432`, base de desarrollo y contraseña por secreto en Azure. |
| CRUD | `DATABASE_URL_TEST`, `DB_NAME_TEST` | Una alternativa para migraciones en test | Base local aislada y distinta de la operativa, por ejemplo `reservas_test`. |
| CRUD | `DB_DIALECT`, `DB_SSL`, `DB_SSL_CA` | `DB_SSL=true` para Azure. CA opcional. | Dialecto `postgres` y validación del servidor con CA de confianza. |
| CRUD | `DB_POOL_MIN`, `DB_POOL_MAX`, `DB_LOGGING` | Opcionales | `0`, `5`, `false`. |
| PostgreSQL en Compose | `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Para Compose | Base, usuario y contraseña locales. Compose construye la URL interna del CRUD. |
| Ambos | `GATEWAY_INTERNAL_SECRET` | Para rutas protegidas | Valor compartido con el gateway mediante un secreto. |
| MID | `MID_PORT` | Opcional | `3002` |
| MID | `CANCELACION_TARDIA_MIN` | Opcional | `60` minutos; umbral para aplicar la penalización del 50 %. |
| MID | `GATEWAY_URL`, `GATEWAY_CLIENT_ID`, `GATEWAY_CLIENT_SECRET` | Para llamadas al clúster | Origen alcanzable y credenciales de cliente acordadas. |
| MID | `GATEWAY_TOKEN_PATH`, `GATEWAY_TOKEN_FORMAT` | Opcionales, provisionales | `/token` y `form`. |
| MID | `GATEWAY_TIMEOUT_MS`, `GATEWAY_READ_RETRIES` | Opcionales | `3000` ms y `1` reintento adicional de lectura. |
| MID | `OPEN_METEO_BASE_URL`, `OPEN_METEO_TIMEOUT_MS`, `OPEN_METEO_MAX_RETRIES` | Opcionales | `https://api.open-meteo.com`, `3000` ms y `1` reintento. |
| MID | `OPEN_METEO_CACHE_TTL_SECONDS`, `OPEN_METEO_CACHE_MAX_ENTRIES` | Opcionales | `900` segundos y `500` entradas. |

Consulta [.env.example](.env.example). El MID carece de configuración PostgreSQL. En nube, suministra contraseñas y secretos mediante referencias de Container Apps.

## 7. Cómo ejecutar localmente

Usa Node.js 22 y npm para los workspaces, y Docker con Compose v2 para el stack. Copia `.env.example` a `.env` si todavía no existe y configura valores locales propios para PostgreSQL y la cabecera interna.

```sh
npm ci
docker compose config --quiet
docker compose build reservas-crud reservas-mid
docker compose up -d --wait
docker compose exec -T reservas-crud npm run migrate:production
docker compose ps
curl -i http://127.0.0.1:3001/health
curl -i http://127.0.0.1:3002/health
```

Ambos healthchecks deben devolver 200. En PowerShell puedes usar `curl.exe`. Para ejecutar con npm, configura PostgreSQL accesible desde el host y usa `npm run migrate --workspace=apps/reservas-crud`, `npm run dev:crud` y `npm run dev:mid`. PostgreSQL de Compose no publica el puerto al host. `docker compose down` conserva los datos. Consulta la [guía del CRUD](apps/reservas-crud/README.md) y [docker-compose.yml](docker-compose.yml).

### Datos semilla del CRUD

Por defecto, configura `DATABASE_URL_TEST` para una base local desechable cuyo nombre termine en `_test`. Aplica las migraciones y carga 18 reservas con IDs reproducibles, incluidas las 14 referencias de calificaciones del Grupo B:

```sh
npm run migrate:test --workspace=apps/reservas-crud
npm run seed:local --workspace=apps/reservas-crud
```

Una segunda ejecución conserva los registros existentes. Para cargar intencionalmente esos fixtures en la base local `reservas`, ejecuta el script con `--target=development`; solo permite esa base y hosts locales (`localhost`, `127.0.0.1`, `::1` o `postgres`). Con PostgreSQL de Compose, copia el script al contenedor CRUD y ejecútalo allí:

```sh
docker cp apps/reservas-crud/scripts/seed-local.cjs "$(docker compose ps -q reservas-crud):/app/apps/reservas-crud/scripts/seed-local.cjs"
docker compose exec -T reservas-crud node scripts/seed-local.cjs --target=development
```

La opción de desarrollo es explícita; no habilita bases remotas ni cambia el modo de pruebas predeterminado. Los fixtures cubren los cuatro estados. [Alcance y datos de referencia](docs/progress/39-dg12-semillas.md)

## 8. Cómo correr las pruebas

```sh
npm run build
npm test
npx --yes @redocly/cli@2.82.0 lint --extends minimal contracts/reservas-crud.yaml contracts/reservas-mid.yaml
```

Las suites usan Jest y Supertest para validadores, middleware, listado, modelo y migración con dobles, clientes HTTP y comportamiento de clima. Los jobs de CI también prueban Compose y HTTP en contenedores. Las migraciones en `--env test` requieren una base local aislada cuyo nombre termina en `_test`. Usa `npm run migrate:test --workspace=apps/reservas-crud` para esa comprobación explícita.

## 9. Flujo del pipeline de GitHub Actions

[CI](.github/workflows/ci.yml) se dispara al abrir, actualizar, reabrir o marcar como listo un PR hacia `main`. Instala con `npm ci`, compila, prueba y valida OpenAPI. El segundo job construye las imágenes, ejecuta Compose, comprueba salud y protección HTTP, y retira el stack temporal. La protección de `main` exige ambos jobs y una aprobación. Consulta [Actions](https://github.com/Subete-UD/reservas-subete/actions) y la [metodología](docs/METHODOLOGY.md).

[CD](.github/workflows/cd.yml) escucha el cierre de PR dirigidos a `main`. El job solo se ejecuta si el PR fue fusionado y `RESERVAS_CD_ENABLED=true`. El checkout y la publicación usan el SHA de fusión. El script exige que ese SHA coincida con el checkout y con la punta remota de `main`. El Environment `production` admite `main` y `refs/pull/*/merge`; el workflow comprueba la rama base en el evento. Usa OIDC y ACR, comparte el digest CRUD entre migración y revisión, verifica ambos digests y ejecuta el smoke privado. Una migración fallida detiene el despliegue. [Corrección del disparador y evidencia](docs/progress/25-n24-cd.md)

## 10. Integración con el clúster Súbete

El MID solicita un JWT mediante Client Credentials y llama a CRUD propio, Rutas (A) y Reputación (B) mediante el gateway. Rutas expone lectura de ruta y actualización de cupos, con `rutas:leer` y `rutas:escribir` propuestos. Reputación expone puntaje con `perfiles:leer` propuesto. B necesita el detalle y los participantes de la reserva completada para validar una calificación. Los scopes de Reservas y la relación entre participantes se describen en [la sección contractual](#3-descripción-de-las-apis).

El gateway valida token y scope y agrega la cabecera interna provisional `x-gateway-secret`. [N18](https://github.com/Subete-UD/reservas-subete/issues/19) debe confirmar URL, rutas publicadas, scopes, credenciales, nombre de cabecera, formato de errores y conectividad con el ingreso privado. En local, si el gateway corre en el host y el MID en Docker, usa `host.docker.internal` con el puerto real. Si corre en Docker, debe compartir las redes de aplicación necesarias para alcanzarlas. [Guía técnica de integración](docs/INTEGRATION_GUIDE.md)

## 11. Ficha del API de tercero

El MID usa [Open-Meteo Weather Forecast API](https://open-meteo.com/en/docs) para condiciones previstas en la salida. El cliente llama directamente a `GET /v1/forecast` con `latitude`, `longitude`, `hourly`, `forecast_days`, `temperature_unit=celsius`, `timezone=GMT` y `timeformat=unixtime`. Usa las series horarias de temperatura, probabilidad de precipitación y código WMO. Selecciona la hora UTC que contiene la salida, dentro del horizonte de hasta 16 días.

El cliente tiene timeout por intento y plazo total acotado, reintentos transitorios limitados y caché local por instancia con TTL. El endpoint previsto devuelve HTTP 200 con `disponible: false`, `motivo` y `mensaje` ante indisponibilidad del proveedor, datos incompletos o salida fuera del horizonte. Falta conectar el endpoint con la consulta de reservas y rutas. La consulta meteorológica es independiente de reservar o cancelar. El uso académico debe respetar las [condiciones del proveedor](https://open-meteo.com/en/terms) y la [atribución CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## 12. Integrantes

| Integrante | Usuario | Responsabilidad |
| --- | --- | --- |
| Nicolás Ortiz | [@NicoXtreme](https://github.com/NicoXtreme) | Liderazgo del Grupo C, arquitectura, seguridad, integraciones y DevOps. |
| Daniel Gómez | [@xLufero99](https://github.com/xLufero99) | CRUD, PostgreSQL, Sequelize y persistencia. |
| Daniel Barrera | [@Slendeff](https://github.com/Slendeff) | MID, reglas de negocio y orquestación. |
