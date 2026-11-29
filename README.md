# Subete - Grupo C: Reservas

Backend encargado de gestionar las reservas de viajes compartidos
entre estudiantes.

## Tecnologías

- Node.js
- Express
- TypeScript
- PostgreSQL
- Sequelize
- JWT
- Zod
- Axios
- OpenAPI
- Docker
- GitHub Actions

## Arquitectura

El proyecto contiene dos aplicaciones:

### Reservas CRUD

Responsable de la persistencia y las operaciones CRUD
sobre las reservas.

### Reservas MID

Responsable de las reglas de negocio, creación y cancelación
de reservas e integración con otros servicios.

## Metodología y colaboración

Los issues, prioridades y responsables se coordinan en el [tablero Scrumban de Reservas](https://github.com/users/NicoXtreme/projects/1/views/1). La [metodología del Grupo C](docs/METHODOLOGY.md) documenta el flujo de PR, las revisiones cruzadas, los límites WIP y el registro de reuniones.

## Desarrollo con Docker Compose

Desde la raíz del repositorio, copia `.env.example` a `.env` si aún no existe. Usa `cp .env.example .env` en Bash o `Copy-Item .env.example .env` en PowerShell. Define una contraseña local para `POSTGRES_PASSWORD` y un valor independiente para `GATEWAY_INTERNAL_SECRET`. Puedes generar cada valor con `node -p "require('node:crypto').randomBytes(24).toString('hex')"`. Mantén esos valores en `.env`.

Compose arma la URL del CRUD con `postgres:5432`, `POSTGRES_DB`, `POSTGRES_USER` y `POSTGRES_PASSWORD`. Usa letras, números o caracteres sin escape en URL para esos tres valores. La inicialización del usuario y de la base solo ocurre con un volumen vacío. Para ejecutar el CRUD en el host con npm, `DATABASE_URL` debe apuntar a una base alcanzable desde el host, como `postgresql://USUARIO:CLAVE@127.0.0.1:5432/BASE` si tienes una instancia local. El nombre `postgres` es propio de la red de Compose. Para inspeccionar la base de Compose desde el host, usa `docker compose exec postgres psql -U reservas -d reservas` y ajusta usuario y base si cambiaste sus valores. PostgreSQL no publica ningún puerto al host.

Los puertos publicados son `127.0.0.1:3001` y `127.0.0.1:3002` por defecto. `CRUD_PORT` y `MID_PORT` cambian los puertos del host en Compose y los puertos de escucha cuando se ejecuta con npm. Dentro de los contenedores se usan siempre 3001 y 3002. La red privada de PostgreSQL se comparte solo con el CRUD. El CRUD y el MID están en redes de aplicación distintas.

### Configuración de PostgreSQL

El CRUD usa Sequelize y necesita una URL completa o un grupo de variables separadas. `DATABASE_URL` tiene prioridad y Compose la arma con el host `postgres:5432`. Cuando el CRUD se ejecuta con npm desde el host y `DATABASE_URL` está vacía, se exigen las variables `DB_*`. El CRUD y el CLI leen una única vez el `.env` de la raíz del repositorio por ruta absoluta; no dependen del directorio actual. `DB_PASSWORD` y las URL se usan sin recortar espacios y las URL no admiten parámetros de consulta; configura TLS con `DB_SSL` y `DB_SSL_CA`.

| Variable | Requerida | Valor inicial | Uso |
| --- | --- | --- | --- |
| `DATABASE_URL` | Una de `DATABASE_URL` o `DB_*` | Vacía | URL `postgresql://...`; la usa Compose. No admite parámetros de consulta. |
| `DATABASE_URL_TEST` | Para `--env test` | Vacía | URL de la base aislada de pruebas. No admite parámetros de consulta. |
| `DB_NAME_TEST` | Si no hay `DATABASE_URL_TEST` | `reservas_test` | Base de pruebas; debe terminar en `_test` y ser distinta de `DB_NAME`. |
| `DB_HOST` | Si no hay URL correspondiente | `127.0.0.1` | Host alcanzable desde el CRUD. En pruebas solo `localhost`, `127.0.0.1`, `::1` o `postgres`. |
| `DB_PORT` | Si no hay `DATABASE_URL` | `5432` | Puerto de PostgreSQL. |
| `DB_NAME` | Si no hay `DATABASE_URL` | `reservas` | Base de datos. |
| `DB_USER` | Si no hay `DATABASE_URL` | `reservas` | Usuario. |
| `DB_PASSWORD` | Si no hay `DATABASE_URL` | Sin valor | Contraseña local; nunca se registra en los logs. |
| `DB_DIALECT` | No | `postgres` | Solo se admite `postgres`. |
| `DB_SSL` | No | `false` | `true` configura `ssl.require` con `rejectUnauthorized: true`; valida el certificado del servidor. |
| `DB_SSL_CA` | No | Vacía | PEM de la CA cuando el almacén del sistema no la incluye; usa `\n` para saltos de línea. |
| `DB_POOL_MAX` | No | `5` | Máximo de conexiones del pool. |
| `DB_POOL_MIN` | No | `0` | Mínimo de conexiones del pool. |
| `DB_LOGGING` | No | `false` | `true` registra el SQL de Sequelize. |

`DB_SSL=true` configura `ssl.require` con `rejectUnauthorized: true`, por lo que valida el certificado del servidor de Azure Database for PostgreSQL. La URL debe omitir parámetros de consulta para que la configuración del driver no sobrescriba TLS. Si el almacén del sistema no incluye la CA de Azure, define `DB_SSL_CA` con el contenido PEM; los `\n` literales se convierten en saltos de línea reales antes de pasar la CA al driver.

Para levantar solo la base con Docker, ejecuta `docker compose up -d postgres`. Ese servicio no publica puertos al host: para ejecutar el CRUD con npm, apunta `DB_HOST` a una instancia local alcanzable en `127.0.0.1:5432` o define `DATABASE_URL`. Si falta una variable obligatoria o un valor no es válido, el CRUD falla antes de escuchar peticiones con un mensaje que identifica la variable. Durante el arranque, `testConnection()` ejecuta `sequelize.authenticate()` y distingue conexión rechazada, credenciales inválidas, base inexistente y timeout sin incluir contraseñas en los mensajes.

### Migraciones

Las migraciones usan `sequelize-cli` con la configuración JavaScript de `apps/reservas-crud/config/config.js`. Ese archivo delega en el módulo compartido compilado en `dist/config/db-common.js`, que también usa `src/config/database.ts`; por eso hay que compilar antes de invocar el CLI directamente. Los scripts npm ejecutan `npm run build` automáticamente mediante sus hooks `premigrate*`. No se usa `NODE_ENV=` en los comandos: el entorno se elige con `--env`.

Las configuraciones `development`, `test` y `production` son independientes. Con `--env test` se exige `DATABASE_URL_TEST` o `DB_NAME_TEST`; si faltan ambos, el comando falla y nunca usa `DB_NAME`. Antes de cualquier migración en ese entorno, incluidas `db:migrate:undo` y `db:migrate:undo:all`, se valida que la base termine en `_test`, que su nombre difiera del destino operativo indicado por `DATABASE_URL` o, si no se usa, por `DB_NAME` y que el host esté en `localhost`, `127.0.0.1`, `::1` o `postgres`. La comprobación forma parte de la configuración de `test`, no depende de los argumentos del proceso.

Desde la raíz del repositorio:

```sh
npm run migrate --workspace=apps/reservas-crud
npm run migrate:test --workspace=apps/reservas-crud
npm run migrate:undo --workspace=apps/reservas-crud
npm run migrate:undo:test --workspace=apps/reservas-crud
npm run migrate:undo:all --workspace=apps/reservas-crud
```

`migrate:undo` y `migrate:undo:test` son alias de la reversión en `--env test`, de modo que ambas pasan la guardia. Los mismos comandos desde `apps/reservas-crud`, después de `npm run build`:

```sh
npx sequelize-cli db:migrate --env development
npx sequelize-cli db:migrate --env test
npx sequelize-cli db:migrate:undo --env test
npx sequelize-cli db:migrate:undo:all --env test
```

La migración `20261126000000-create-reservas.js` crea la tabla `reservas` con los campos y estados de la sección 6.1; `costo` y `penalizacion` usan `DECIMAL(10, 2)`, igual que el modelo de DG02. La reversión elimina en una sola transacción la tabla y después el tipo ENUM `enum_reservas_estado`; no la ejecutes si necesitas conservar los datos. Para consultar el estado de las migraciones, ejecuta `npx sequelize-cli db:migrate:status --env test` desde `apps/reservas-crud` después de compilar.

En esta entrega no se ejecutó el ciclo real `migrate → undo:all → migrate` contra PostgreSQL: no había `.env`, motor Docker ni `psql` disponibles en el entorno de desarrollo. La comprobación automatizada usa `queryInterface` simulado. Los diez datos semilla de la sección 6.1 siguen pendientes y quedan fuera del alcance de DG03.

### Despliegue del CRUD en Azure (N23)

En `ca-reservas-crud` configura las siguientes variables. Usa las mismas opciones de conexión para la ejecución puntual de migraciones, con el usuario autorizado para modificar el esquema.

| Variable | Valor o procedencia |
| --- | --- |
| `CRUD_PORT` | `3001`, igual al puerto interno de destino del ingreso. |
| `DB_HOST` | `subete-reservas-pg.postgres.database.azure.com`. Usa el FQDN para la comprobación del hostname en TLS. |
| `DB_PORT` | `5432`. |
| `DB_NAME` | `<BASE_RESERVAS>`, una vez creada y confirmada. |
| `DB_USER` | `<USUARIO_CRUD>` en la API y `<USUARIO_MIGRACIONES>` en la ejecución puntual. |
| `DB_PASSWORD` | Referencia al secreto correspondiente de Container Apps (`secretref:<NOMBRE_SECRETO>`). |
| `DB_SSL` | `true`. El conector lo exige para el dominio de PostgreSQL Flexible Server de Azure. |
| `DB_SSL_CA` | Opcional. PEM de la CA raíz de confianza si la imagen no confía en ella. Admite saltos de línea literales o `\\n`. |
| `DB_LOGGING` | `false`. |
| `GATEWAY_INTERNAL_SECRET` | Referencia al secreto de la cabecera interna, solo para la API. |

Con esta modalidad, deja `DATABASE_URL` sin definir para evitar que prevalezca sobre `DB_*`. Node y el driver verifican el certificado y el hostname con el FQDN. Mantén la CA raíz de confianza y revisa la rotación de certificados antes de fijar una CA manualmente. [TLS de Azure PostgreSQL](https://learn.microsoft.com/en-us/azure/postgresql/security/security-tls-how-to-connect)

La imagen final del CRUD contiene el CLI fijado en el lockfile y las migraciones existentes. Desde la raíz se construye con `docker build -f apps/reservas-crud/Dockerfile -t reservas-crud:<VERSION> .`. Ejecuta estos comandos **una sola vez por versión**, en una tarea puntual con la misma imagen y conectividad autorizada. Detén la puesta en servicio si alguno falla.

```sh
npm run migrate:production
npm run migrate:verify:production
```

El segundo comando comprueba el registro de todas las migraciones de la imagen y ejecuta una lectura de la tabla con el modelo. Termina con código distinto de cero si falta el esquema. El arranque normal de las réplicas conserva `node dist/server.js` y solo verifica la conexión.

El MID sigue configurando el origen del gateway mediante `GATEWAY_URL` y sus credenciales de cliente correspondientes. El gateway debe poder llegar al ingreso interno del CRUD. El MID no necesita una URL directa al CRUD ni credenciales de PostgreSQL.

Queda pendiente confirmar la base lógica y sus usuarios, y autorizar la salida desde `cae-subete` hacia el puerto 5432 del servidor. Con acceso público y sin reglas de firewall, la conectividad aún no está verificada. La política de red debe permitir únicamente el origen aprobado para el CRUD y la tarea de migración. [Acceso público a Azure PostgreSQL](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-public)

### Despliegue continuo (N24)

Azure Container Apps mantiene las APIs como servicios separados y permite escalar las réplicas a cero. ACR conserva imágenes identificables por el SHA publicado. El [workflow CD](.github/workflows/cd.yml) toma el commit fusionado de un PR hacia `main`, usa el Environment `production` y autentica con OIDC. La elección de Azure y OIDC corresponde al proyecto. El disparador, la publicación y la prueba de humo son requisitos del [enunciado general, §§8–10](docs/GENERAL_REQUIREMENTS.md#9-despliegue-y-pipeline).

El workflow queda deshabilitado mientras la variable de repositorio `RESERVAS_CD_ENABLED` esté ausente o no sea `true`. Después de autorizar el primer despliegue y verificar N23, configura esa variable y fusiona un PR aprobado. La federación existente corresponde a `id-subete-github-cd` y usa `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` y `AZURE_SUBSCRIPTION_ID`. [OIDC de GitHub Actions en Azure](https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect)

Antes de habilitar el workflow, deben existir dos Container Apps Jobs manuales en el mismo entorno que las APIs. Configura sus nombres en `RESERVAS_MIGRATION_JOB` y `RESERVAS_SMOKE_JOB` del Environment `production` o del repositorio. Cada job necesita una identidad de lectura de las imágenes en ACR. El job de migración debe tener paralelismo 1, reintentos de réplica 0 y las variables de la base con el usuario de migraciones. El job de humo solo necesita `SMOKE_CRUD_URL` y `SMOKE_MID_URL` con los orígenes internos reales. La identidad OIDC requiere lectura, inicio y consulta de ejecuciones en sus dos jobs, además de publicar en ACR y actualizar las dos apps. Los permisos de los jobs se definen por recurso después de su aprobación. [Container Apps Jobs](https://learn.microsoft.com/en-us/azure/container-apps/jobs)

El workflow serializa los despliegues y descarta un SHA que ya no encabeza `main` antes de publicar. Ejecuta `npm run migrate:release` con la imagen CRUD, espera su resultado, actualiza las dos revisiones y ejecuta `npm run smoke:production` dentro del entorno. Una migración fallida impide actualizar las APIs. Si falla una revisión o la prueba de humo, el workflow falla y deja en el resumen la fase alcanzada y las revisiones disponibles. La revisión anterior puede seguir atendiendo después de migrar. Por eso cualquier DDL futuro debe ser compatible con la revisión anterior hasta completar el cambio. Si una API ya cambió de revisión, evalúa la compatibilidad del esquema antes de revertir la imagen. El workflow carece de rollback automático del esquema y las correcciones se integran en otro PR.

### Conexión al gateway del clúster

- **Gateway en el host.** Usa `GATEWAY_URL=http://host.docker.internal:PUERTO` en Compose y configura el gateway para escuchar en una interfaz alcanzable desde Docker. El gateway puede llegar a las APIs por los puertos publicados en el host. Si ejecutas el MID con npm desde el host, usa el origen que corresponda, por ejemplo `http://127.0.0.1:PUERTO`.
- **Gateway en otro contenedor.** Conecta únicamente el contenedor del gateway a ambas redes de aplicación del proyecto, por ejemplo con `docker network connect reservas-subete_crud CONTENEDOR_GATEWAY` y `docker network connect reservas-subete_mid CONTENEDOR_GATEWAY`, usando los nombres reales que muestra `docker network ls`. Usa el nombre o alias de ese contenedor y su puerto interno en `GATEWAY_URL`. El gateway puede dirigir tráfico a `http://reservas-crud:3001` y `http://reservas-mid:3002` en sus redes respectivas.
- **Gateway remoto.** Usa el origen HTTPS accesible desde el MID. Para que el gateway remoto pueda enrutar hacia Reservas, necesita direcciones de las APIs alcanzables desde su entorno. Los puertos publicados en loopback solo sirven para el desarrollo local.

Al probar integraciones, configura `GATEWAY_CLIENT_ID`, `GATEWAY_CLIENT_SECRET` y el contrato de tokens acordado. El gateway debe usar el secreto interno que corresponda a las APIs de Reservas.

### Construir, iniciar y verificar

```sh
docker compose config --quiet
docker compose build reservas-crud reservas-mid
docker compose up -d --wait
docker compose ps
docker compose logs --tail=100 reservas-crud reservas-mid postgres
curl -i http://127.0.0.1:3001/health
curl -i http://127.0.0.1:3002/health
curl -i http://127.0.0.1:3001/reservas
curl -i http://127.0.0.1:3002/reservas
docker compose exec -T postgres pg_isready -h 127.0.0.1 -U reservas -d reservas
docker compose exec -T postgres psql -U reservas -d reservas -c "SELECT 1;"
```

Usa `curl.exe` en Windows si PowerShell ya reserva el nombre `curl`. Ajusta los puertos, usuario y base en los comandos si cambiaste sus valores. `/health` debe responder 200. Una solicitud a `/reservas` sin la cabecera interna debe responder 401 porque atraviesa el middleware, incluso mientras la ruta de negocio todavía no está implementada. `pg_isready` y `SELECT 1` comprueban la disponibilidad de PostgreSQL. Los chequeos HTTP comprueban la disponibilidad de Express. El CRUD ejecuta `testConnection()` antes de abrir el puerto: `docker compose logs --tail=100 reservas-crud` debe mostrar `Conexión a PostgreSQL establecida correctamente.` antes del mensaje del puerto. Si la conexión falla, el proceso termina con código 1 y no escucha peticiones. Los seeders siguen pendientes; consulta la sección “Migraciones” para crear la tabla antes de iniciar el CRUD.

### Detener y conservar los datos

- `docker compose stop` detiene los contenedores y permite reiniciarlos con `docker compose start`.
- `docker compose down` retira los contenedores y las redes y conserva el volumen de PostgreSQL. Desconecta primero el contenedor externo del gateway de las redes de este proyecto, si lo conectaste.
- `docker compose down --volumes` elimina también el volumen y sus datos. Úsalo solo si quieres reiniciar la base desde cero.

## Integración continua

El workflow **CI Reservas** se ejecuta al abrir, actualizar, reabrir o marcar como listo un pull request dirigido a `main`. También se puede iniciar manualmente desde **Actions → CI Reservas → Run workflow** cuando el archivo esté publicado en la rama predeterminada. La validación automática se inicia desde el pull request, según la [sección 8 del enunciado general](docs/GENERAL_REQUIREMENTS.md#8-metodología-y-trabajo-en-equipo).

1. **Compilación, pruebas y OpenAPI** instala las dependencias del monorepo con `npm ci`, compila y ejecuta las pruebas con Node.js 22 y revisa los dos contratos con Redocly CLI. El caché de npm usa el lockfile de la raíz.
2. **Docker Compose y pruebas HTTP** empieza cuando el primer job pasa. Construye ambas imágenes, arranca las APIs y PostgreSQL con credenciales desechables, espera los healthchecks y comprueba que ambas APIs responden 200 en `/health` y 401 en `/reservas` sin cabecera interna. El job muestra los logs del stack si falla y retira los contenedores y volúmenes temporales al finalizar.

Consulta cada ejecución desde **Actions → CI Reservas**, o abre **Checks** en el pull request para ver el resultado y desplegar los pasos de cada job.

Para reproducir el primer job desde la raíz con Node.js 22:

```sh
npm ci
npm run build
npm test
npx --yes @redocly/cli@2.82.0 lint --extends minimal contracts/reservas-crud.yaml contracts/reservas-mid.yaml
```

Para reproducir el segundo, sigue [Construir, iniciar y verificar](#construir-iniciar-y-verificar) con credenciales locales de prueba. Puedes asignar un `COMPOSE_PROJECT_NAME` exclusivo, por ejemplo `reservas-ci-local`, durante toda la comprobación. Cuando ese proyecto y sus datos sean desechables, límpialo con `docker compose down --volumes --remove-orphans`.

Después de publicar el workflow y completar una ejecución por pull request, un administrador puede ir a **Settings → Branches**, crear o editar la regla para `main`, habilitar **Require a pull request before merging** con al menos una aprobación y **Require status checks to pass before merging**, y seleccionar los dos jobs de CI por nombre. [Reglas de protección de ramas](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule)

El despliegue continuo queda pendiente. Incluye publicar las imágenes en un registro, configurar el entorno de nube y sus secretos, desplegar al fusionar el pull request y verificar `/health` en la nube.

## API externa de clima

**Open-Meteo Weather Forecast API** permite advertir al pasajero sobre las condiciones previstas en el punto y la hora de salida. Se eligió por su cobertura global, pronóstico horario y acceso gratuito para el uso académico no comercial. El MID consulta directamente `GET /v1/forecast` e identifica la aplicación con el encabezado `User-Agent: reservas-subete/1.0`. El servicio gratuito funciona sin API key. [Documentación de pronósticos](https://open-meteo.com/en/docs) · [Planes de Open-Meteo](https://open-meteo.com/en/pricing)

El cliente envía las coordenadas WGS84 por separado como `longitude` y `latitude`. Solicita `temperature_2m` en °C, `precipitation_probability` en porcentaje y `weather_code` según la tabla WMO. Usa `temperature_unit=celsius`, `timezone=GMT`, `timeformat=unixtime` y los `forecast_days` necesarios para cubrir la fecha solicitada. Lee las series de `hourly` por índice y comprueba sus unidades en `hourly_units`. [Parámetros, respuesta y códigos WMO](https://open-meteo.com/en/docs)

La salida debe indicar `Z` o un offset explícito, como `-05:00` para Colombia. Se selecciona la hora UTC que contiene la salida, redondeando hacia abajo. Una salida a las `06:35-05:00` selecciona las `11:00Z`. La probabilidad de precipitación describe la hora anterior a la marca seleccionada, según la definición del proveedor. El horizonte empieza a las 00:00 UTC del día de consulta y comprende hasta 16 días, contando ese día. Si la serie no contiene la hora exacta o alguna medición requerida, se informa la falta de datos. [Horizonte y definición de variables horarias](https://open-meteo.com/en/docs)

| Variable | Valor inicial | Límite o formato |
| --- | --- | --- |
| `OPEN_METEO_BASE_URL` | `https://api.open-meteo.com` | Origen HTTP(S) sin credenciales |
| `OPEN_METEO_TIMEOUT_MS` | `3000` | 1 a 10 000 ms por intento |
| `OPEN_METEO_MAX_RETRIES` | `1` | 0 a 2 reintentos adicionales |
| `OPEN_METEO_CACHE_TTL_SECONDS` | `900` | 1 a 3600 segundos |
| `OPEN_METEO_CACHE_MAX_ENTRIES` | `500` | 1 a 5000 entradas |

El plazo de la consulta completa es el timeout por intento multiplicado por el máximo de intentos, 6 segundos con los valores iniciales. Se reintentan timeouts, fallos transitorios de conexión y HTTP 408, 500, 502, 503 y 504. Los rechazos permanentes, el límite de cuota HTTP 429 y las respuestas inválidas se manejan sin reintentos.

El caché en memoria es local a cada instancia del MID. Usa longitud, latitud y hora UTC como clave, agrupa solicitudes concurrentes equivalentes y guarda únicamente pronósticos válidos. Al llenarse, desaloja la entrada cuyo acceso fue menos reciente.

Una entrada inválida produce un error de validación. Ante fallos externos, datos incompletos o una salida fuera del horizonte, el cliente devuelve `disponible: false` con un motivo y un mensaje. El contrato de clima prevé HTTP 200 para ese resultado. Las operaciones de reserva y cancelación son independientes de esta consulta.

El plan gratuito admite exclusivamente uso no comercial. Los términos fijan límites de 600 llamadas por minuto, 5000 por hora, 10 000 por día y 300 000 por mes. El proveedor indica que consultas de más de dos semanas pueden computar como más de una llamada. Los datos se ofrecen bajo CC BY 4.0. Al mostrarlos, incluir una atribución como [Datos meteorológicos de Open-Meteo](https://open-meteo.com/) junto al pronóstico, enlazar la licencia e indicar las modificaciones, como la traducción de los códigos a español. [Términos y privacidad](https://open-meteo.com/en/terms) · [Cómputo de llamadas y planes](https://open-meteo.com/en/pricing) · [Licencia CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Estructura

- apps/reservas-crud
- apps/reservas-mid
- contracts
- docs

## Integrantes

- Nicolás Ortiz
- Daniel Gómez
- Daniel Barrera
