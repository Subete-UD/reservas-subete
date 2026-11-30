# Progreso de reservas-subete

## Preparación del CD (N24)

La rama de [N24](https://github.com/Subete-UD/reservas-subete/issues/25) incorpora el workflow CD con OIDC, publicación de las dos imágenes por SHA, migración puntual y prueba de humo en el entorno interno. La variable de repositorio `RESERVAS_CD_ENABLED` debe habilitarse después de autorizar el primer despliegue. El pipeline registra la fase que falla y deja la decisión de recuperación fuera del workflow.

Pasaron 273 pruebas de Jest, compilación, Redocly, actionlint y la construcción local de ambas imágenes. Una simulación verificó el orden del pipeline y que una migración fallida impide desplegar. El script de humo respondió según lo esperado ante dos servicios HTTP simulados y una URL inválida. No se ejecutó el workflow en GitHub ni se operó sobre Azure.

Azure CLI confirmó el Environment de Container Apps sin VNet, ambas apps con ingreso interno, el ACR y la identidad federada. La base de Reservas y los dos Jobs faltan. Queda por aprobar la conectividad privada y el alcance de permisos de esos Jobs, y comprobar la ruta del gateway antes de habilitar el pipeline. El issue permanece abierto.

## Preparación de PostgreSQL administrado (N23)

La rama de [N23](https://github.com/Subete-UD/reservas-subete/issues/24) prepara la conexión del CRUD a Azure con las variables existentes y TLS obligatorio para el FQDN de Azure PostgreSQL. La imagen final incorpora las migraciones existentes y su CLI para una ejecución puntual. El MID conserva el acceso HTTP mediante el gateway.

Pasaron la compilación de ambos workspaces, 273 pruebas de Jest y la validación de Docker Compose. En Docker, con PostgreSQL 16.11 desechable y TLS, la verificación del esquema falló antes de migrar y pasó después. Repetir la migración dejó el esquema al día. El driver rechazó una CA no confiable y un hostname incorrecto. El CRUD respondió 200 en `/health` y en el listado con cabecera válida, y 401 para el listado sin cabecera.

Quedan por confirmar en Azure la base lógica, los usuarios y sus permisos, las referencias a secretos y la salida autorizada desde Container Apps. La prueba local no valida la conectividad de Azure ni su cadena de certificados. El issue permanece abierto.

La inclusión del CLI en la imagen final conserva las versiones e integridades del lockfile. `npm audit --omit=dev` salió con código 1 y reportó siete entradas moderadas, incluidas las dos de Sequelize/uuid y cinco del árbol del CLI. Queda pendiente evaluar esos avisos antes del despliegue.

La auditoría repetida confirmó tres avisos subyacentes. En la API, Sequelize 6.37.8 incorpora uuid 8.3.2. En el CLI 6.6.5, js-beautify y editorconfig propagan avisos de glob 10.5.0 y minimatch 9.0.9. El arranque HTTP carece de llamadas al CLI. Las migraciones recorren archivos incluidos en la imagen, con rutas controladas por el repositorio. Esa separación limita la exposición esperada y deja los paquetes instalados. No se aplicaron cambios de versión. Se debe decidir si se acepta el riesgo para la demostración o se separa el artefacto de migración del de la API. [Aviso de uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq) · [Aviso de glob](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) · [Aviso de minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249)

## Línea base

La inspección anterior identificó `main` alineada con la referencia local `origin/main`, con el árbol limpio y el último commit `eac501e` (`docs: define OpenAPI contracts for reservations`). Al iniciar la documentación de contexto, Git mostraba `docs/REQUIREMENTS.md` y `docs/GENERAL_REQUIREMENTS.md` como archivos locales sin seguimiento.

## Formalización de Scrumban (N15)

El [issue #16](https://github.com/NicoXtreme/reservas-subete/issues/16) sigue abierto. El [tablero de GitHub Projects](https://github.com/users/NicoXtreme/projects/1/views/1) ya está configurado. La rama `docs/16-scrumban-methodology` contiene la [metodología](METHODOLOGY.md), las reglas de colaboración y la [plantilla de acta](meetings/TEMPLATE.md). La publicación, la revisión y el CI del PR quedan pendientes.

La compilación de ambos workspaces y las 160 pruebas pasaron localmente. También se comprobaron las rutas y los enlaces de la documentación.

Este avance es independiente de N14 ([issue #15](https://github.com/NicoXtreme/reservas-subete/issues/15)). Si ambos PR coinciden en este registro al integrarse, se conservará esta sección de N15 junto con la entrada de N14 y sus decisiones pendientes sobre OpenAPI. Cada PR debe revisarse y verificarse con ambos aportes preservados.

## Disponible

- Monorepo con npm Workspaces y dependencias instaladas.
- Aplicaciones Express con TypeScript en `apps/reservas-crud` y `apps/reservas-mid`, cada una con `GET /health` implementado. Los puertos locales por defecto son `3001` y `3002`, respectivamente.
- Scripts npm para desarrollo, compilación y pruebas, archivo `.env.example` y README inicial.
- Borradores OpenAPI 3.0.3 en `contracts/reservas-crud.yaml` y `contracts/reservas-mid.yaml`.
- Contexto de trabajo registrado en [AGENTS.md](../AGENTS.md), el [plan de desarrollo](DEVELOPMENT_PLAN.md) y este registro.
- [Guía técnica de integración](INTEGRATION_GUIDE.md) con los componentes disponibles, ejemplos TypeScript y los acuerdos pendientes con el CRUD de Reservas y los otros grupos.
- Middleware de seguridad en ambas aplicaciones. `GET /health` permanece público y las rutas de negocio se registran después del middleware.
- Cliente HTTP genérico del gateway en el MID. Solicita tokens con Client Credentials, reutiliza el token en memoria hasta poco antes de su vencimiento y comparte la renovación entre solicitudes concurrentes.
- Clientes tipados de Rutas y Reputación en el MID. Usan el cliente inyectado del gateway para consultar rutas y puntajes y actualizar cupos. Zod valida los parámetros y las respuestas.
- Implementación del cliente independiente de Open-Meteo completa, con consulta horaria en UTC, caché local acotado y resultado tipado de indisponibilidad. La ficha del proveedor está en el README y el borrador OpenAPI declara la degradación.
- Dockerfiles multietapa para el CRUD y el MID y configuración local de Docker Compose con PostgreSQL 16 y volumen persistente. PostgreSQL queda en una red privada compartida solo con el CRUD.
- Configuración de `sequelize-cli` y migración inicial de la tabla `reservas`, documentadas en el README.
- Workflow de integración continua para pull requests dirigidos a `main` y ejecuciones manuales. Valida la compilación, las pruebas, los contratos OpenAPI y el stack Docker con credenciales desechables.

## Pendiente de implementación

- Verificación de los clientes de Rutas y Reputación con el gateway real y sus OpenAPI definitivos. El cliente del CRUD propio queda pendiente de acordar con Daniel Gómez.
- Datos semilla y endpoints del CRUD. La conexión PostgreSQL con Sequelize quedó configurada en DG01, el modelo de reservas en DG02 y las migraciones en DG03.
- Migraciones, datos semilla y endpoints del CRUD. La conexión PostgreSQL con Sequelize quedó configurada en DG01 y el modelo de reservas en DG02.
- Migraciones, datos semilla y endpoints del CRUD. La conexión PostgreSQL con Sequelize quedó configurada en DG01.
- Deuda técnica de DG01: "Habilitar validación de certificado (rejectUnauthorized: true) con la CA de Azure". Registro histórico de la revisión del PR #67; la rama de DG01 ya la corrigió con `rejectUnauthorized: true` y `DB_SSL_CA`.
- Endpoints de negocio del MID, reglas de reserva y cancelación, concurrencia y recuperación ante fallos parciales.
- Integraciones reales a través del gateway y conexión de `GET /reservas/{id}/clima` con el cliente de Open-Meteo una vez disponibles los accesos a los CRUD de Reservas y Rutas.
- Pruebas de negocio e integración, protección de `main`, pipeline de despliegue y validación de punta a punta.

La [sección 4 del enunciado general](GENERAL_REQUIREMENTS.md#4-reglas-de-arquitectura) confirma que toda comunicación entre servicios independientes pasa por el gateway, incluidas las llamadas del MID de Reservas a su propio CRUD. Las operaciones y los scopes para ese acceso siguen pendientes de acuerdo.

Las [decisiones de integración pendientes](DEVELOPMENT_PLAN.md#decisiones-pendientes) condicionan la revisión de los contratos. Consultar los [requisitos oficiales](REQUIREMENTS.md) al retomar el desarrollo.

Los esquemas iniciales de Rutas y Reputación se basan en las secciones 4.1 y 5.2 de los requisitos oficiales. El cliente acepta `delta: -1` y `delta: 1` y espera provisionalmente `cuposDisponibles` y `estado` en la respuesta de PATCH. Está pendiente contrastar esa respuesta, los demás esquemas y el manejo de varios cupos con los OpenAPI definitivos de los grupos A y B.

### Decisiones pendientes de los contratos OpenAPI

- Acordar cómo exponer el origen del gateway y representar la cabecera interna definitiva. Los contratos declaran JWT Bearer para el acceso vía gateway. La comprobación de la cabecera y sus respuestas de seguridad se explican como comportamiento interno, a la espera de acordar cuáles se exponen a los consumidores.
- Confirmar si `detalle` será obligatorio en el formato común de errores. Ambos contratos lo dejan opcional. El middleware lo incluye y el cliente del gateway lo exige para conservar el cuerpo de un error de negocio.
- Implementar las operaciones CRUD–MID acordadas en la sección 3 del README y confirmar sus scopes en N18. El borrador del CRUD crea reservas pendientes mediante POST y el PATCH documentado solo recibe el estado.
- Confirmar la representación geográfica de abordaje y descenso, el método de cálculo de distancia y la semántica para descontar o devolver varios cupos. La integración del endpoint de clima con los CRUD de Reservas y Rutas también sigue pendiente.

## Siguiente tarea de Nicolás Ortiz

Como líder del Grupo C, Nicolás coordina a Daniel Gómez y Daniel Barrera, representa a Reservas ante los líderes de los otros grupos y está a cargo de la arquitectura, la seguridad, el cliente HTTP del gateway, Open-Meteo, los contratos OpenAPI y la coordinación de integraciones de Reservas.

Los tres grupos tienen pendiente acordar quién liderará el gateway centralizado y cómo se distribuirá su implementación. El gateway se implementará fuera de `reservas-subete`.

Nicolás debe confirmar con el clúster la URL y el contrato del endpoint de tokens, además del nombre definitivo de la cabecera interna. El cliente usa provisionalmente `POST /token` con cuerpo de formulario y respuesta `access_token` y `expires_in` en segundos. La ruta y el formato de envío se configuran por entorno. La fábrica admite un contrato alternativo para adaptar el envío y la lectura de la respuesta.

El cliente del gateway envía credenciales solo al endpoint de tokens y usa Bearer para las operaciones del gateway. Admite rutas con raíz en el origen configurado y desactiva redirecciones y proxies de entorno. La cabecera interna `x-gateway-secret` corresponde al tráfico del gateway hacia los servicios. El cliente de Open-Meteo consulta directamente al proveedor externo sin credenciales del clúster.

## Registro de tareas

| Tarea | Resultado | Verificación |
| --- | --- | --- |
| Crear documentación de contexto | Se añadieron `AGENTS.md`, `docs/DEVELOPMENT_PLAN.md` y `docs/PROGRESS.md`. | Revisión documental. Compilación y pruebas de aplicación sin ejecutar porque el cambio es documental. |
| Implementar el middleware de seguridad | CRUD y MID validan la cabecera interna con `timingSafeEqual` después de verificar la longitud en bytes. Las pruebas usan una ruta registrada solo en Jest. | `npm run build` terminó con código 0 en ambos workspaces. `npm test` terminó con código 0 y aprobó 16 de 16 pruebas con Jest y Supertest, 8 por aplicación. |
| Implementar el cliente HTTP y la gestión de tokens | Solo las lecturas seguras pueden repetirse tras un 401 o un 503. Ante un 401, las lecturas que usaron el mismo token comparten la renovación y cada una se repite como máximo una vez. Ante un 503, el máximo se configura con `GATEWAY_READ_RETRIES`. Las escrituras se envían una sola vez. El error `409 sin_cupos` conserva estado, código, mensaje y detalle cuando el cuerpo es seguro. | `npm run build` terminó correctamente en ambos workspaces. `npm test` aprobó 56 de 56 pruebas, incluidas 40 del cliente con un gateway HTTP simulado. |
| Implementar el cliente de Open-Meteo | Selecciona la hora UTC que contiene la salida, verifica el horizonte de 16 días y valida las series y unidades del proveedor. Implementa plazos por intento y para la consulta completa, reintentos transitorios y caché por instancia con deduplicación concurrente. El endpoint de clima queda pendiente. | `npm run build` compiló ambos workspaces. `npm test` aprobó 100 de 100 pruebas, incluidas 44 de clima con un proveedor HTTP simulado. |
| Corregir la organización del proyecto | Nicolás lidera el Grupo C. La designación del líder del gateway centralizado y el reparto de su implementación siguen pendientes entre los tres grupos. | Revisión documental y `git diff --check`. |
| Implementar los clientes de Rutas y Reputación | Los clientes codifican los identificadores, usan exclusivamente el gateway y preservan sus errores, incluido `409 sin_cupos`. Una respuesta exitosa incompatible se reporta como 502. PATCH se envía una sola vez, incluso si la respuesta no se puede interpretar. | `npm run build` compiló ambos workspaces. `npm test` aprobó 156 de 156 pruebas, incluidas 56 nuevas con el transporte del gateway simulado. |
| Preparar la infraestructura Docker | Imágenes de Node.js 22 y Compose con redes separadas para las APIs y PostgreSQL. El CRUD espera el healthcheck de PostgreSQL. La integración de la aplicación con la base, las migraciones y los seeders siguen pendientes. | `npm run build` compiló ambos workspaces, `npm test` aprobó 156 de 156 pruebas, `git diff --check` terminó sin errores y `docker compose config --quiet` validó Compose. El motor Linux de Docker Desktop no estaba accesible. Quedan pendientes la construcción de imágenes y las comprobaciones con contenedores en ejecución. |
| Verificar la infraestructura Docker en ejecución | Se construyeron ambas imágenes y se arrancó un proyecto de prueba aislado con credenciales locales. Se añadió `init: true` a las dos APIs tras observar una salida 137 al detenerlas. En la repetición ambas terminaron por SIGTERM (143), PostgreSQL salió con 0 y el volumen se conservó. | Docker Engine 28.5.1. Compose válido, 3 de 3 contenedores sanos, ambos `GET /health` con 200 y ambos `GET /reservas` sin cabecera con 401. Las APIs ejecutaron Node con UID efectivo 1000. PostgreSQL 16.11 aceptó conexiones según `pg_isready`. El puerto interno fue alcanzable desde el CRUD y quedó bloqueado desde el MID, sin publicación al host. Los logs no mostraron fallos de arranque. `npm run build`, 156 de 156 pruebas con `npm test` y `git diff --check` completados. |
| Preparar la integración continua | Se añadieron dos jobs secuenciales para compilar y probar el monorepo, validar OpenAPI, construir las imágenes y probar el stack. Se acordó omitir el disparador `push` conforme al enunciado general. GitHub Actions y la protección de rama se verificarán después de publicar el workflow. | Compilación local correcta, 156 de 156 pruebas aprobadas, `git diff --check` y actionlint 1.7.12 sin errores. Redocly validó ambos contratos con 10 advertencias de `localhost` y `operationId`. Al reproducir localmente el job de Docker, los tres contenedores quedaron sanos, ambas APIs dieron 200 en `/health` y 401 sin cabecera interna, y se eliminaron los contenedores y volúmenes del proyecto temporal. |
| Registrar la ejecución remota de CI Reservas #2 | Ejecución manual mediante `workflow_dispatch` en `main`. Estado `Success` y duración total de 1 minuto y 20 segundos. | Confirmación visual del usuario en GitHub Actions. **Compilación, pruebas y OpenAPI** terminó con éxito en 30 segundos y **Docker Compose y pruebas HTTP** terminó con éxito en 38 segundos. |
| Actualizar Zod por seguridad | En `security/upgrade-zod` se actualizó Zod de 3.25.76 a 4.6.7 en ambos workspaces. El MID declara explícitamente claves de texto para `detalle` y conserva las fechas ISO con segundos omitidos u offsets compactos al validar con Zod 4. No se cambiaron los contratos públicos. | `npm run build` compiló ambos servicios. `npm test` aprobó las 156 pruebas existentes y cuatro de regresión (160 de 160). `git diff --check` terminó sin errores. Se reconstruyeron ambas imágenes, se confirmó Zod 4.6.7 dentro de los contenedores y los tres healthchecks pasaron. Ambas APIs respondieron 200 en `/health` y 401 sin cabecera interna. Los contenedores de prueba se detuvieron y se conservó su volumen. |
| Verificar la fusión de la actualización de seguridad | El [PR #1](https://github.com/NicoXtreme/reservas-subete/pull/1) de `security/upgrade-zod` a `main` se fusionó en `c55fd47`. GitHub Actions confirmó el éxito de [Compilación, pruebas y OpenAPI](https://github.com/NicoXtreme/reservas-subete/actions/runs/45314103838/job/138176645729) y [Docker Compose y pruebas HTTP](https://github.com/NicoXtreme/reservas-subete/actions/runs/45314103838/job/138176836070). | Tras `git pull --ff-only origin main`, `npm ci` completó la instalación y `npm ls zod --all` confirmó Zod 4.6.7 en ambos workspaces. `npm run build` compiló ambos servicios y `npm test` aprobó 160 de 160 pruebas. `npm audit --omit=dev` confirmó que el aviso de Zod ya no aparece. Siguen las dos entradas moderadas de Sequelize y uuid. |
| Documentar las integraciones del Grupo C | Se añadió [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md) con las firmas reales, el uso de una instancia compartida del gateway y los acuerdos pendientes para el CRUD propio. | Los cinco ejemplos TypeScript pasaron la comprobación estática en modo estricto, se revisaron los enlaces locales y `git diff --check` terminó sin errores. |
| Configurar conexión PostgreSQL con Sequelize (DG01) | Se añadió `apps/reservas-crud/src/config/database.ts`. Valida `DATABASE_URL` o `DB_*`, configura dialecto, pool, SSL y logging, y expone `testConnection()` con mensajes legibles para conexión rechazada, credenciales inválidas, base inexistente y timeout, sin registrarse contraseñas. El arranque comprueba la conexión antes de `listen` y termina con código 1 si falla. Con el ajuste para Azure, `DB_SSL=true` envía `ssl.require` con `rejectUnauthorized: false`; README y `.env.example` advierten que desactiva la validación del certificado y recomiendan validación estricta cuando sea posible. Se ampliaron las pruebas unitarias sin BD real y se registró como deuda técnica "Habilitar validación de certificado (rejectUnauthorized: true) con la CA de Azure". La tarea declara responsable a @xLufero99; [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) sigue asignando la persistencia a Daniel Gómez y la discrepancia queda registrada para confirmación del equipo. | `npm ci` instaló las dependencias después de detectar `tsc` ausente. `npm run build` terminó con código 0 en ambos workspaces. `npm test` terminó con código 0: 24 de 24 en `reservas-crud` (incluida la prueba SSL nueva) y 152 de 152 en `reservas-mid`, 176 en total. No hay script `lint` de código; Redocly CLI 2.82.0 validó ambos contratos OpenAPI con 10 advertencias preexistentes (`localhost` y `operationId`). `git diff --check` terminó sin errores. No se ejecutó el stack Docker. |
| Implementar modelo de reservas (DG02) | Se añadió `apps/reservas-crud/src/models/Reserva.ts` usando la instancia Sequelize de DG01, sin cambiar `database.ts`, `app.ts` ni `server.ts`. La tabla `reservas` contiene los campos de 6.1; los tipos Sequelize y las validaciones numéricas se tomaron del borrador OpenAPI, con `estado` limitado a `pendiente`, `confirmada`, `cancelada` y `completada` y valor por defecto `pendiente`, `penalizacion` con valor por defecto `0`, y `creado_en`/`actualizado_en` gestionados por Sequelize. No se añadieron claves únicas, foráneas ni índices porque 6.1 no las define. La tarea declara responsable a @xLufero99 y el equipo autorizó la intervención a pesar del reparto previo de [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). | `npm run build` terminó con código 0 en ambos workspaces. `npm test` terminó con código 0: 29 de 29 en `reservas-crud` (5 pruebas nuevas del modelo sin BD real) y 152 de 152 en `reservas-mid`, 181 en total. No hay script `lint` de código. No se ejecutó el stack Docker ni se usó una BD real. |
| Implementar migraciones (DG03) | Se añadió `sequelize-cli` 6.6.5 como dependencia de desarrollo, `.sequelizerc`, `config/config.js`, los scripts `migrate`/`migrate:undo` y la migración `migrations/20261126000000-create-reservas.js` en `apps/reservas-crud`. La migración crea `reservas` con los mismos campos, tipos, nulabilidad, claves primarias y valores por defecto que el modelo de DG02; `costo` y `penalizacion` usan `DECIMAL(10, 2)` y `down` elimina la tabla y después el tipo ENUM `enum_reservas_estado`. El CLI y `src/config/database.ts` comparten `src/config/db-common.ts`, compilado a `dist/config`, para cargar el `.env` de la raíz por ruta absoluta, configurar TLS estricto y seleccionar el entorno. Las validaciones `min` siguen siendo de aplicación, no `CHECK` de PostgreSQL. | `npm ci` instaló las dependencias. `npm run build` terminó con código 0 en ambos workspaces y `npm test` aprobó 56 de 56 en `reservas-crud` y 152 de 152 en `reservas-mid`, 208 en total. Las pruebas simuladas verifican `up`, el orden de `down`, el selector de entorno, la guardia, la ruta de `.env` y TLS. No hay script `lint` de código. La ejecución real de `migrate → undo:all → migrate` contra PostgreSQL **no se ejecutó**: no había `.env`, motor Docker ni `psql` disponibles. Los diez datos semilla de la sección 6.1 quedan pendientes y fuera de DG03. |
| Implementar modelo de reservas (DG02) | Se añadió `apps/reservas-crud/src/models/Reserva.ts` usando la instancia Sequelize de DG01, sin cambiar `database.ts`, `app.ts` ni `server.ts`. La tabla `reservas` contiene los campos de 6.1; los tipos Sequelize y las validaciones numéricas se tomaron del borrador OpenAPI, con `estado` limitado a `pendiente`, `confirmada`, `cancelada` y `completada` y valor por defecto `pendiente`, `penalizacion` con valor por defecto `0`, y `creado_en`/`actualizado_en` gestionados por Sequelize. No se añadieron claves únicas, foráneas ni índices porque 6.1 no las define. La tarea declara responsable a @xLufero99 y el equipo autorizó la intervención a pesar del reparto previo de [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). | `npm ci` instaló las dependencias con dos avisos moderados preexistentes en Sequelize y `uuid`. `npm run build` terminó con código 0 en ambos workspaces. `npm test` terminó con código 0: 39 de 39 en `reservas-crud` y 152 de 152 en `reservas-mid`, 191 en total. No hay script `lint` de código. No se ejecutó el stack Docker ni se usó una BD real. |
| Ajustar el manejo de montos DECIMAL del modelo de reservas (DG02) | La sección 6.1 de [REQUIREMENTS.md](REQUIREMENTS.md#61-api-crud-reservas-postgresql) no fija precisión, así que `costo` y `penalizacion` usan `DataTypes.DECIMAL(10, 2)`. Se añadieron `MontoDecimalBD`, `ReservaFilaBD` y `normalizarMonto`, además de getters que exponen ambos campos como `number` sin setter ni `raw: true`. `undefined` devuelve `undefined`; `null`, cadena vacía y valores no finitos lanzan errores claros; los negativos no se rechazan en el getter y siguen sujetos a `validate: { min: 0 }`. No se modificaron los contratos OpenAPI. | `npm ci` instaló las dependencias con dos avisos moderados preexistentes en Sequelize y `uuid`. `npm run build` compiló ambos workspaces con código 0. `npm test` aprobó 39 de 39 en `reservas-crud` y 152 de 152 en `reservas-mid`, 191 en total. `git diff --check` y `git grep -n MARCADORES_DE_CONFLICTO` terminaron sin coincidencias. No se abrió ni cerró el PR; la rama DG03 posterior alineó la migración con `DECIMAL(10, 2)`. |
| Aislar la base de pruebas y unificar la configuración del CLI (DG03) | Se integró `feature/DG02-modelo-reservas` en `feature/DG03-migraciones` con merge normal (`cd11a07`), conservando todas las filas del registro. El nuevo `apps/reservas-crud/src/config/db-common.ts` centraliza la carga única del `.env` de la raíz por ruta absoluta, `dialectOptions()` con `rejectUnauthorized: true`, conversión de `\n` en `DB_SSL_CA`, lectura de URL sin recortar ni `sslmode=` y el selector de entorno. `config/config.js` usa el módulo compilado en `dist/config`, expone `development`, `test` y `production` por separado y valida la base de pruebas antes de cualquier operación con `--env test`, sin inspeccionar `process.argv`. Los scripts `migrate:test`, `migrate:undo`, `migrate:undo:test` y `migrate:undo:all` usan `--env test` y compilan con hooks `premigrate*`; no usan `NODE_ENV=`. El módulo quedó dentro de `src/config` porque el Dockerfile solo copia `src` a la compilación y `dist` al runtime. | `npm ci` instaló las dependencias. `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 56 de 56 en `reservas-crud` y 152 de 152 en `reservas-mid`, 208 en total, incluidas las pruebas nuevas de ruta `.env`, selector, guardia, TLS sin validación desactivada, rechazo de `sslmode`, scripts y `up`/`down` simulados. `node -e "require('./dist/config/database')"` terminó con `modulo-ok`; `node dist/server.js` cargó los módulos y solo falló al conectar con PostgreSQL, como era esperable sin base. `dist/config/db-common.js` existe tras la compilación; el build de Docker no se ejecutó porque el motor no estaba disponible. El ciclo real contra PostgreSQL sigue sin ejecutarse. |
| Configurar conexión PostgreSQL con Sequelize (DG01) | Se añadió `apps/reservas-crud/src/config/database.ts`. Valida `DATABASE_URL` o `DB_*`, configura dialecto, pool, SSL y logging, y expone `testConnection()` con mensajes legibles para conexión rechazada, credenciales inválidas, base inexistente y timeout, sin registrarse contraseñas. El arranque comprueba la conexión antes de `listen` y termina con código 1 si falla. `DB_SSL=true` envía `ssl.require` con `rejectUnauthorized: true` y, si se define `DB_SSL_CA`, convierte los `\n` literales del PEM en saltos de línea reales. `DB_PASSWORD` se usa sin recortar y `DATABASE_URL` se pasa a Sequelize sin recortar. README y `.env.example` documentan la validación estricta. Se ampliaron las pruebas unitarias sin BD real. La tarea declara responsable a @xLufero99; [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) sigue asignando la persistencia a Daniel Gómez y la discrepancia queda registrada para confirmación del equipo. | `npm ci` instaló las dependencias después de detectar `tsc` ausente. `npm run build` terminó con código 0 en ambos workspaces. `npm test` terminó con código 0: 24 de 24 en `reservas-crud` (incluida la prueba SSL nueva) y 152 de 152 en `reservas-mid`, 176 en total. No hay script `lint` de código; Redocly CLI 2.82.0 validó ambos contratos OpenAPI con 10 advertencias preexistentes (`localhost` y `operationId`). `git diff --check` terminó sin errores. No se ejecutó el stack Docker. |
| Corregir la configuración TLS y de credenciales de DG01 | Tras la revisión del PR #67, `DB_SSL=true` usa `rejectUnauthorized: true`, admite `DB_SSL_CA` con PEM y convierte los `\n` literales en saltos de línea. `DB_PASSWORD` conserva los espacios y `DATABASE_URL` se pasa a Sequelize sin recortar. Se actualizaron `.env.example`, README y las pruebas de regresión. | `npm ci` instaló las dependencias con dos avisos moderados preexistentes en Sequelize y `uuid`. `npm run build` compiló ambos workspaces con código 0. `npm test` aprobó 28 de 28 en `reservas-crud` y 152 de 152 en `reservas-mid`, 180 en total. `git diff --check` terminó sin errores. No se ejecutó el stack Docker ni se abrió o cerró el PR. |
| Mejorar la documentación de los contratos OpenAPI | Se añadieron ocho `operationId` únicos (cinco en CRUD y tres en MID) y se aclararon las descripciones, la autenticación a través del gateway y la degradación de Open-Meteo. Se conservaron las dos URLs locales para desarrollo y diagnóstico. | Redocly CLI 2.82.0 con `--extends minimal`, como en CI, pasó de diez advertencias a dos. Las ocho corregidas eran identificadores ausentes y las dos restantes corresponden a `localhost`. Ambos contratos son válidos. La comparación del YAML con HEAD confirmó que los únicos cambios fueron `description` y `operationId`. `npm run build`, 160 de 160 pruebas y `git diff --check` completados. |

La validación de Docker comprueba el arranque y la conectividad de red. DG01 incorpora y verifica localmente la comprobación efectiva de la conexión en el arranque del CRUD: la compilación y las pruebas pasaron, pero el stack Docker con PostgreSQL no se ejecutó en esta entrega. Las migraciones quedaron implementadas en DG03, pero su ejecución real y los seeders siguen pendientes. `npm ci` informó dos vulnerabilidades moderadas en las dependencias de producción ya fijadas en el lockfile, correspondientes a Sequelize y `uuid`. El lockfile se conservó.

Antes de la actualización, `npm audit --omit=dev` reportó tres entradas, dos moderadas y una alta. Después de migrar a Zod 4.6.7, el aviso [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) desapareció. La auditoría sigue devolviendo código 1 por dos entradas moderadas del mismo aviso:

- `sequelize@6.37.8` es directa en el CRUD y `uuid@8.3.2` es su dependencia transitiva. Ambas entradas son moderadas y corresponden al mismo aviso de integridad en `uuid`. Las versiones compatibles consultadas de Sequelize conservan `uuid@^8.3.2`, y la corrección aplicable más cercana es `uuid@11.1.1`. El CRUD ya tiene el modelo y las migraciones de reservas, pero todavía carece de seeders, así que la exposición debe evaluarse al integrar la persistencia. [Aviso de uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq)

La auditoría se ejecutó en modo de consulta. El cambio de los manifiestos y del lockfile se limitó a Zod. Las entradas de Sequelize y uuid conservan sus versiones.

### Seguimiento de revisión DG01

La URL de conexión quedó sin parámetros de consulta para preservar TLS. Pasaron compilación, 182 pruebas locales y validación OpenAPI.

### Seguimiento de revisión DG02

Se incorporó la corrección de TLS de DG01. Pasaron compilación, 193 pruebas locales y validación OpenAPI.

### Seguimiento de revisión DG03

La guardia comprueba el destino operativo y la reversión usa una transacción. Falta el ciclo contra PostgreSQL real. Pasaron compilación, 209 pruebas locales y validación OpenAPI.

## DG04 - Validadores CRUD (pendiente de PR)

- Rama: `feature/DG04-validadores` creada desde `origin/feature/DG02-modelo-reservas` (`eddf82c`).
- Se movió `ESTADOS_RESERVA` y `EstadoReserva` a `apps/reservas-crud/src/models/estados.ts` (sin Sequelize/database). `Reserva.ts` los importa/reexporta; sin cambio de comportamiento.
- Validadores Zod en `apps/reservas-crud/src/validators/reserva.validators.ts`: creación `.strict()` (ids `/^[^\s\x00-\x1f\x7f]+$/` max 100 sin trim; `abordaje/descenso` trim min 1 max 200 y rechazo de caracteres de control; `cupos` entero 1..2147483647; `costo` finito 0..99999999.99 máx 2 decimales con `Math.round(valor*100)/100===valor`; rechaza id/estado/penalizacion/timestamps/desconocidos), PATCH estado solo enum, id param, consulta con defaults `page=1 limit=10`, rangos `page 1..1000000 limit 1..100`, rechazo de arrays/objetos/repetidos/vacíos/desconocidos antes de coaccionar. Exporta `transicionPermitida` (6.1) sin conectarla a endpoint.
- Middlewares `validarCuerpo/validarParametros/validarConsulta` en `apps/reservas-crud/src/middlewares/validation.middleware.ts`: `safeParse`, datos en `res.locals.validated.{body,params,query}`, sin tocar `req.query`; 400 `solicitud_invalida` con `detalle.origen` y `errores[{campo,motivo}]`, máx 20 errores/campo 100 chars, sin eco de valores ni stack. `unrecognized_keys` devuelve motivo fijo sin nombres de campos.
- `app.ts`: error handler mínimo después de rutas; errores de body-parser/status 4xx -> 400 `solicitud_invalida`; otros errores -> `console.error` solo `name/message` y respuesta 500 `error_interno` genérico sin stack. `/health` público y 401/403 gateway sin cambios.
- Pruebas nuevas: `tests/validators.test.js` y `tests/error-handler.test.js`. Cubren casos válidos, límites, campos prohibidos, ids inválidos/control chars, consultas inválidas, JSON malformado, 415, 16 transiciones, ausencia de `stack`/eco y no logueo de cuerpo en 500.

**Conteos reales**: verificación final en ejecución.

**Pendientes**: conectar `transicionPermitida` al endpoint PATCH (409); costo máximo/decimales más estrictos que el contrato (proponer cambio en contrato); cupo máximo 2147483647 más estricto que el contrato (proponer cambio); parámetros desconocidos rechazados en consulta (ya aplicado, decisión más estricta).

### Seguimiento de revisión DG04

OpenAPI declara las restricciones de los validadores. Pasaron compilación, 237 pruebas locales y validación OpenAPI.

## DG05 - GET /reservas

- Rama `feature/DG05-get-reservas` creada desde `origin/feature/DG04-validadores` (`a070dc3`) con autorización explícita del usuario. Es una excepción acordada a [AGENTS.md](../AGENTS.md): `origin/main` sigue en `fc97f37` y aún no contiene DG01-DG04, por lo que la rama DG05 apila sobre DG04 sin tocar `main`, DG02 ni DG03.
- Se añadieron `src/routes/reservas.routes.ts`, `src/controllers/reservas.controller.ts` y `src/repositories/reservas.repository.ts`. `app.ts` monta `/reservas` después de `gatewayMiddleware` y `express.json()`, antes de `manejadorErrores`.
- La ruta usa `validarConsulta(listarReservasQuerySchema)` y el controlador lee solo `res.locals.validated.query`. El repositorio construye un `where` explícito (`usuarioId → pasajero_id`, `rutaId → ruta_id`, `estado`) y llama a `Reserva.findAndCountAll` con `limit`, `offset = (page - 1) * limit` y orden `creado_en DESC, id ASC`, sin `raw`.
- La respuesta 200 es `{ data, pagination: { page, limit, total, totalPages } }`, con `totalPages = Math.ceil(total / limit)` y `0` cuando `total` es `0`. Una página fuera de rango devuelve `data: []` con el `total` real. El contrato no define orden ni cabeceras; no se agregaron cabeceras.
- La serialización usa `get({ plain: true })`, mantiene los nombres snake_case del contrato, convierte a ISO solo las fechas que son instancias de `Date` y conserva `costo`/`penalizacion` como `number` gracias a los getters del modelo. Los errores de base de datos llegan a `next(error)` y terminan en 500 genérico.
- `manejadorErrores` ahora registra solo `nombre` y `code` de Postgres cuando `code` es string; ya no registra `message` ni stack. Se actualizó `tests/error-handler.test.js` para verificarlo.
- Pruebas: `tests/listar-reservas.test.js` usa Supertest con el `gatewayMiddleware` real, `DATABASE_URL` ficticia, el modelo real y `jest.spyOn(Reserva, "findAndCountAll")` con instancias creadas por `Reserva.build(..., { raw: true, isNewRecord: false })`. Cubre defaults, filtros individuales y combinados, `where` sin claves extra, offset, página fuera de rango, lista vacía, montos numéricos, fechas `Date` y string, consultas inválidas sin llamar al modelo, 401 sin cabecera, 500 sin mensaje ni stack y orden/ausencia de `raw`. Los tests existentes de gateway, errores y validadores mockean `../dist/models/Reserva` para no cargar `database.ts`.
- Discrepancias registradas sin corregir: la operación del contrato declara solo 200 y 400, aunque la implementación ya responde 401/403 por gateway y 500 genérico; `usuarioId` es opcional en el contrato, así que los consumidores del CRUD (el MID) deben enviarlo siempre; el validador sigue siendo más estricto que el contrato en `page` máximo, IDs y parámetros desconocidos.
- No se probó la consulta contra PostgreSQL real. No hay índices en `pasajero_id`, `ruta_id` ni `estado`; crearlos queda como tarea aparte.

**Conteos reales**: `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 99 de 99 pruebas en `reservas-crud` (7 suites, incluidas 16 nuevas de DG05) y 152 de 152 en `reservas-mid` (5 suites): 251 en total. No hay script `lint` de código.


### Seguimiento de revisión DG05

OpenAPI declara los errores del listado. Falta verificar el listado autenticado con PostgreSQL desechable. Pasaron compilación, 253 pruebas locales y validación OpenAPI.
## N23 y N24 — Infraestructura y entrega privada de Reservas

| Evidencia | Resultado |
| --- | --- |
| Red y PostgreSQL | Entorno interno `cae-subete-reservas`, perfil Consumption. Private Endpoint `10.221.32.68`. La ejecución `job-reservas-pg-diagnostico-sejc4zv` verificó DNS, TCP 5432 y TLS 1.3 con cadena y hostname. El Job temporal se retiró. |
| Base y roles | Azure confirmó `reservas_db`. El bootstrap `job-reservas-pg-bootstrap-1enupts` terminó en `Succeeded` y se retiró el Job temporal. La autenticación independiente de los roles y la migración todavía requieren ejecución. |
| Artefactos iniciales | CRUD `sha256:16b9857393f9d6daf6efa71fb0e347e4684a83ab0927ff2b7362a858844e2e1d`. MID `sha256:eaf81dfee44c0dc09457dd4a709fc640bb5b500e32fd61b6247231d7c584ed20`. Ambos publicados en `acrsubetereservas`, etiqueta `83783ab79bab00b2667f85225a867b1097a57901`. |
| Validaciones locales | Compilación exitosa y 273 pruebas aprobadas (121 CRUD y 152 MID). Redocly 2.82.0 validó ambos contratos con dos advertencias conocidas de localhost. Se construyeron ambas imágenes. |
| CD | Preparado para publicar los artefactos del commit fusionado, verificar los digests, migrar y ejecutar el smoke privado. El interruptor de producción permanece desactivado mientras se comprueban los recursos y permisos. |

Para el aprovisionamiento inicial, el operador ejecuta `& .github/scripts/bootstrap-reservas.ps1` desde la raíz autenticado en Azure. Introduce las dos contraseñas de los roles en prompts ocultos. El script emplea un cuerpo HTTPS en memoria y referencias a secretos de Container Apps y Jobs. Si una ejecución queda incierta o aparecen recursos con esos nombres, comprueba su estado antes de repetir. Conserva los IDs, revisiones y resultados sanitizados.

El MID puede arrancar y servir `/health` sin una URL de gateway. La integración de negocio requiere el gateway del clúster y su configuración real. La primera ejecución automatizada exige la revisión del PR, las verificaciones de CI y la habilitación de `RESERVAS_CD_ENABLED` a nivel de repositorio una vez verificado el aprovisionamiento.

## Evaluación de Sequelize y uuid (N17)

El [issue #18](https://github.com/Subete-UD/reservas-subete/issues/18) queda abierto. La [evaluación de seguridad](SECURITY.md) registra que ambas auditorías devolvieron código 1 con dos entradas moderadas de un mismo aviso. El árbol instalado se verificó con código 0. No se encontró una ruta HTTP hacia las funciones afectadas en la base evaluada y la exposición queda sin determinar. Se recomienda conservar Sequelize 6, revisar el alcance al integrar persistencia y reevaluar una actualización compatible. Las dependencias conservan sus versiones.

`npm run build` y `npm test` devolvieron código 0, con 160 de 160 pruebas aprobadas. La evaluación no incluyó Docker ni pruebas de persistencia contra PostgreSQL.

La revalidación del 2026-11-26 mantuvo los resultados de auditoría. La evaluación registra por separado el hallazgo histórico de DG01 en el [PR #67](https://github.com/Subete-UD/reservas-subete/pull/67): el cambio revisado desactivaba la validación del servidor al habilitar TLS. El hallazgo corresponde a la configuración propuesta en ese PR y no al aviso de las dependencias.

Al integrar DG01, main incorporó la validación del certificado con rejectUnauthorized: true. La evaluación de N17 conserva el alcance y los resultados de la fecha en que se realizó.
## N19 — Contrato v0.2 de Reservas

El README presenta las operaciones y el objeto Reserva aceptados por el Grupo C, la matriz de N19 y las diferencias con los OpenAPI vigentes. El alta confirmada separada, la unicidad de reservas activas, la cancelación atómica y la recuperación ante resultados ambiguos se registran como acuerdos de diseño.

Nicolás comunicó la aceptación de ambos Daniel sobre filtro de activas, tres rutas internas, UUID e idempotencia, retención, recuperación, conciliación, COP con HALF_UP, cancelación atómica y reglas de participantes. El README conserva el contrato y distingue estas decisiones de la implementación actual.

Nicolás confirmó que nunca se ha creado una reserva. El contrato requiere conductor_id como string obligatorio y no nulo desde toda alta, pendiente o confirmada. Aún falta incorporarlo al esquema, modelo, OpenAPI y pruebas. Nicolás comunicó la aceptación de ambos Daniel sobre el cuerpo del 503 de conciliación, la comparación idempotente de datos originales, la lectura del estado actual por UUID y la prohibición de cancelar por PATCH público. El contrato interno quedó acordado y su implementación sigue pendiente. N18 conserva scopes, routing, conectividad, idempotencia de cupos y notificaciones de reasignación con A. La aceptación comunicada no equivale a aprobación formal del PR #78.

Compilación correcta, 273 pruebas aprobadas (121 CRUD y 152 MID), Redocly sin errores con dos advertencias conocidas de localhost, enlaces y anclas locales comprobados, y diff documental sin errores de espacios.

## DB01 - Validadores y estructura inicial del MID (issue #45)

- Rama `feature/45-DB01-implementar-validadores-del-mid` creada desde `main` local actualizado (`origin/main` vía `git pull --ff-only`). No se incorporaron las ramas abiertas de Daniel. Sin commit, push ni PR.
- Se añadieron `src/validators/reserva.validators.ts` y `src/middlewares/validation.middleware.ts`. El cuerpo de reserva exige `rutaId`, `pasajeroId`, `cupos`, `abordaje` y `descenso`, rechaza campos desconocidos y devuelve errores por campo en `detalle.errores` con `origen: body` o `params`. Los IDs admiten como máximo 100 caracteres sin espacios ni caracteres de control.
- Se añadieron `src/services/reservas.service.ts`, `src/controllers/reservas.controller.ts`, `src/routes/reservas.routes.ts`, `src/errors/errores.ts` y `src/middlewares/errores.middleware.ts`. `app.ts` monta `POST /reservas/reservar-cupo` y `POST /reservas/:id/cancelar` después del `gatewayMiddleware` y `express.json()`; `/health` sigue público.
- Los servicios usan dependencias inyectadas. `src/config/servicios.ts` y `src/clients/reservas-crud.simulado.ts` proporcionan rutas, reputación y persistencia simuladas para esta primera entrega; no hay acceso directo a PostgreSQL ni llamadas a servicios A o B.
- La reserva valida que la ruta esté abierta, que el pasajero no esté en observación y que no exista reserva activa previa. Descuenta los cupos uno a uno, crea la reserva y devuelve cupos si falla cualquier paso posterior. La cancelación calcula penalización del 50% si faltan menos de 60 minutos y libera los cupos; ese plazo y el reloj son configurables en el simulador. El costo y la distancia quedan en cero con `metodoDistancia: pendiente_acuerdo` hasta acordar el cálculo.
- `tests/reservas.test.js` cubre reserva correcta, duplicados, errores de cuerpo y parámetros, campos desconocidos, cancelación, reserva inexistente y falta de cupos con compensación.
- No se modificaron los contratos OpenAPI. Sigue pendiente documentar el `400` de cancelación y acordar cómo persistir una reserva confirmada y su penalización en el CRUD propio.

**Conteos reales**: `npm install --no-audit --no-fund` instaló las dependencias del workspace porque `node_modules` estaba vacío; el lockfile no cambió. `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 281 de 281 pruebas (121 en `reservas-crud` y 160 en `reservas-mid`, con 8 pruebas nuevas de DB01). `git diff --check` terminó sin errores. No hay script `lint` de código. No se ejecutaron Redocly, Docker ni pruebas de integración reales.

**Pendientes**: reemplazar los puertos simulados por clientes reales vía gateway; acordar operaciones y scopes del CRUD propio; definir cálculo de distancia y costo, semántica de varios cupos y persistencia de penalizaciones; revisar y aprobar el PR por otro integrante antes de fusionar.

## N20 — Cliente tipado del CRUD de Reservas

El MID incorpora cinco operaciones del CRUD a través del gateway: detalle, primera página de activas, persistencia confirmada, consulta de operación y cancelación interna. La validación exige un conductor en toda Reserva. Se conserva el UUID suministrado. El transporte distingue 201/200, conserva errores seguros y separa HTTP, fallo de red, timeout y respuesta incompatible. Las escrituras se envían una vez por invocación.

Verificación local: compilación y 301 pruebas aprobadas, incluidas 28 nuevas con un gateway HTTP simulado. La suite no acredita conectividad ni autorización en el clúster. La rama toma como referencia el contrato de N19 del PR #78 en 2b7d7a2. N19 ya está integrado en main. Quedan pendientes los acuerdos de N18 y la disponibilidad de las operaciones v0.2 del CRUD.

## DB02 - Integración de clientes HTTP en los servicios de negocio (issue #46)

- Rama `feature/46-DB02-integrar-clientes-http-en-servicios-de-negocio` creada desde `origin/feature/45-DB01-implementar-validadores-del-mid` y publicada. Se fusionaron `origin/main` en `ae9d2be` y `origin/feat/21-reservas-crud-client` en `671ed68`; los conflictos de `docs/PROGRESS.md` se resolvieron conservando las secciones N19, DB01 y N20.
- `src/services/reservas.service.ts` genera `idOperacion` UUID en cada confirmación, obtiene `conductor_id` desde la ruta y lo envía al CRUD. La respuesta HTTP pública conserva su forma anterior: no expone `conductor_id` ni `idOperacion`. La cancelación reutiliza el UUID de la reserva cuando está disponible. Cuando la escritura queda pendiente de conciliación, no se devuelven cupos.
- `src/clients/reservas-crud.adapter.ts` adapta `createReservasCrudClient` al puerto del servicio: activas con `estado=activa&page=1&limit=1`, confirmación, consulta por UUID, búsqueda por id y cancelación. Los errores ambiguos (503, red, timeout, incompatible o conflicto de idempotencia) se reconcilian con `GET /reservas/operaciones/{idOperacion}`; la ausencia aislada se convierte en `503 operacion_pendiente_conciliacion` con `detalle.idOperacion`.
- `src/config/servicios.ts` añade `crearServiciosReservasDesdeEnv`: sin `GATEWAY_URL`, `GATEWAY_CLIENT_ID` o `GATEWAY_CLIENT_SECRET` conserva el modo simulado; con configuración completa usa una sola instancia de `createGatewayClientFromEnv` para Rutas, Reputación y CRUD propio. `src/server.ts` inyecta esos servicios en `createApp`.
- `src/clients/reservas-crud.simulado.ts` registra el UUID por reserva para soportar `consultarOperacion` sin servidor externo.
- `tests/reservas-db02.test.js` añade 11 pruebas: UUID y conductor enviados al CRUD, ausencia de compensación ante resultado pendiente, reutilización del UUID en cancelación, traducción de la página de activas, reconciliación exitosa y fallida del adaptador, 404 aislado, cancelación ambigua, cableado de un único gateway simulado y conservación del modo simulado sin configuración.
- No se modificaron los contratos OpenAPI ni `docs/INTEGRATION_GUIDE.md`. No se acredita conectividad, scopes ni autorización del gateway real.

**Conteos reales**: `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 320 de 320 pruebas (121 en `reservas-crud` y 199 en `reservas-mid`, con 11 nuevas de DB02). `git diff --check` terminó sin errores. No hay script `lint` de código. No se ejecutaron Redocly, Docker ni pruebas de integración reales.

**Pendientes**: verificar scopes/routing de N18, contratos definitivos de N21, reintentos de escritura, concurrencia, persistencia de penalizaciones, cálculo de distancia/costo y revisión/aprobación del PR por otro integrante antes de fusionar.

## DB03 - Validación de ruta y disponibilidad (issue #47)

- Rama `feature/47-DB03-validacion-de-ruta-y-disponibilidad` creada desde `origin/feature/46-DB02-integrar-clientes-http-en-servicios-de-negocio`. `origin/main` ya estaba incluido y no generó merge adicional.
- `src/services/reservas.service.ts` valida la ruta antes de cualquier otra regla. Un 404 del cliente de Rutas se convierte en `404 ruta_no_encontrada` con `detalle.rutaId`; cualquier estado distinto de `abierta`, incluido `llena`, responde `409 ruta_cerrada`. Las respuestas 502 incompatibles y 503 de la dependencia se propagan sin transformarlas en errores de ruta.
- Se conserva el conductor efectivo de Rutas para la persistencia del CRUD. Una lectura ordinaria no actualiza participantes ni sustituye la notificación de reasignación de N18.
- `tests/reservas-db03.test.js` añade 6 pruebas HTTP: 404 de Rutas, estados `llena` y `cerrada`, propagación de 502 y 503, ausencia de llamadas posteriores en los fallos y aceptación de ruta abierta con `conductor_id` enviado al CRUD.
- No se modificaron los contratos OpenAPI ni `docs/INTEGRATION_GUIDE.md`. No se acredita conectividad ni scopes reales del gateway.

**Conteos reales**: `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 326 de 326 pruebas (121 en `reservas-crud` y 205 en `reservas-mid`, con 6 nuevas de DB03). `git diff --check` terminó sin errores. No hay script `lint` de código. No se ejecutaron Redocly, Docker ni pruebas de integración reales.

**Pendientes**: revisión/aprobación del PR, verificación de N18, concurrencia sobre cupos, notificación de reasignación y cierre del issue solo con evidencia verificable.

## DB04 - Validación de reputación (issue #48)

- Rama `feature/48-DB04-validacion-de-reputacion` creada desde `origin/feature/47-DB03-validacion-de-ruta-y-disponibilidad`. `origin/main` ya estaba incluido y no generó merge adicional.
- La regla ya estaba implementada en `src/services/reservas.service.ts`: después de validar la ruta, `obtenerPuntaje(pasajeroId)` bloquea con `403 usuario_bloqueado` cuando la insignia es `en_observacion`. DB04 no duplica la regla ni introduce bloqueos por puntaje ni `tasaCancelacion`.
- El 404 de Reputación se propaga tal cual como dependencia, sin convertirlo en `pasajero_no_encontrado`. Las respuestas 502 incompatibles y 503 también se propagan, conforme a `docs/INTEGRATION_GUIDE.md`.
- `tests/reservas-db04.test.js` añade 7 pruebas HTTP: 403 exacta para `en_observacion` sin consultar activas ni descontar cupos, orden Ruta antes que Reputación, continuidad de la reserva para `nuevo`, `confiable` y `regular`, y propagación de 404, 502 y 503.
- No se modificaron los contratos OpenAPI ni `docs/INTEGRATION_GUIDE.md`. No se acredita conectividad ni scopes reales del gateway.

**Conteos reales**: `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 333 de 333 pruebas (121 en `reservas-crud` y 212 en `reservas-mid`, con 7 nuevas de DB04). `git diff --check` terminó sin errores. No hay script `lint` de código. No se ejecutaron Redocly, Docker ni pruebas de integración reales.

**Pendientes**: revisión/aprobación del PR, verificación de N18, concurrencia sobre cupos, notificación de reasignación y cierre del issue solo con evidencia verificable.

## DB05 - Detección de reservas duplicadas (issue #49)

- Rama `feature/49-DB05-deteccion-de-reservas-duplicadas` creada desde `origin/feature/48-DB04-validacion-de-reputacion`. `origin/main` ya estaba incluido y no generó merge adicional.
- La regla ya estaba implementada en `src/services/reservas.service.ts`: tras validar ruta y reputación, `listarActivas({ usuarioId, rutaId })` consulta las activas antes de descontar cupos; cualquier elemento devuelto responde `409 reserva_duplicada`. DB05 no duplica la regla ni inventa una garantía de PostgreSQL.
- Solo un 200 con `data` vacía, traducido por el adaptador N20 a lista vacía, permite continuar. Los errores 503, 502 incompatible y cualquier otra excepción de la consulta se propagan sin descontar cupos ni crear la reserva.
- `tests/reservas-db05.test.js` añade 6 pruebas HTTP: activas `pendiente` y `confirmada`, orden Reputación → activas → cupos → creación, propagación de 503 y 502, y 500 controlado ante excepción genérica.
- La garantía concurrente pasajero–ruta sigue dependiendo de DG11 (#38), que continúa abierto y es responsabilidad de Daniel Gómez. No se modificó el CRUD, los contratos OpenAPI, `README.md` ni `docs/INTEGRATION_GUIDE.md`. No se acredita conectividad ni scopes reales del gateway.

**Conteos reales**: `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 339 de 339 pruebas (121 en `reservas-crud` y 218 en `reservas-mid`, con 6 nuevas de DB05). `git diff --check` terminó sin errores. No hay script `lint` de código. No se ejecutaron Redocly, Docker ni pruebas de integración reales.

**Pendientes**: DG11 para la garantía concurrente en PostgreSQL, revisión/aprobación del PR, verificación de N18, notificación de reasignación y cierre del issue solo con evidencia verificable.

## DB06 - Descuento de cupos (issue #50)

- Rama `feature/50-DB06-descuento-de-cupos` creada desde `origin/feature/49-DB05-deteccion-de-reservas-duplicadas`. `origin/main` avanzó y se fusionó en `0ca56cf`; el conflicto de `docs/PROGRESS.md` se resolvió conservando DB01–DB05 y la verificación actualizada de N20.
- `src/services/reservas.service.ts` genera el UUID antes de descontar y clasifica el fallo de `PATCH /rutas/{id}/cupos`. Los rechazos definitivos, incluido `409 sin_cupos`, conservan el error original; si ya hubo cupos confirmados, se compensan con `delta: 1`.
- Una respuesta 502 incompatible, de transporte o timeout se considera incierta: no se devuelven cupos, no se crea la reserva y se responde `503 operacion_pendiente_conciliacion` con `detalle.idOperacion`. No se acredita que A pueda conciliar ese UUID; la idempotencia de cupos permanece en N18.
- `tests/reservas-db06.test.js` añade 6 pruebas HTTP con un solo cupo por caso: 409 `sin_cupos`, refund del cupo ante rechazo definitivo posterior, tres variantes inciertas sin compensación ni creación, y descuento correcto con el UUID enviado al CRUD. El acuerdo de Rutas para varios cupos sigue pendiente.
- No se modificaron los contratos OpenAPI, `README.md` ni `docs/INTEGRATION_GUIDE.md`. No se acredita conectividad ni scopes reales del gateway.

**Conteos reales**: `npm run build` terminó con código 0 en ambos workspaces. `npm test` aprobó 345 de 345 pruebas (121 en `reservas-crud` y 224 en `reservas-mid`, con 6 nuevas de DB06). `git diff --check` terminó sin errores. No hay script `lint` de código. No se ejecutaron Redocly, Docker ni pruebas de integración reales.

**Pendientes**: N18 para la idempotencia y conciliación de cupos con A, acuerdo de Rutas para varios cupos, revisión/aprobación del PR y cierre del issue solo con evidencia verificable.
