# N26 · Cierre de desarrollo de Reservas

La rama reúne los ajustes de [DB11](https://github.com/Subete-UD/reservas-subete/issues/55), [DB15](https://github.com/Subete-UD/reservas-subete/issues/59), [DG13](https://github.com/Subete-UD/reservas-subete/issues/40) y [DB20](https://github.com/Subete-UD/reservas-subete/issues/64) necesarios para conciliar el código y los OpenAPI con [el contrato v0.2](../../README.md#3-descripción-de-las-apis).

## Cambios verificables

- El MID devuelve la reserva confirmada con `conductor_id`, `creado_en` y `actualizado_en`. Las fechas se toman de la respuesta validada del CRUD. El UUID operativo permanece interno.
- El CRUD acepta el filtro contractual `estado=activa` y conserva el alias `activa=true`. Las operaciones internas de confirmación, consulta y cancelación usan un registro transaccional de UUID en PostgreSQL. Un replay idéntico conserva el estado actual de la reserva. Reutilizar el UUID con otros datos o para otra operación devuelve 409.
- La cancelación guarda estado y penalización en la misma transacción. El PATCH público compara el estado leído al actualizar para evitar sobrescribir una cancelación concurrente. El MID recupera cancelaciones ambiguas repitiendo la misma operación con su UUID. El GET de operación del CRUD sigue limitado a confirmaciones.
- El MID devuelve únicamente cupos correspondientes a reservas confirmadas. Una reserva pendiente creada por el CRUD no descontó cupos. La prueba HTTP de cancelación cubre el cuerpo de éxito y verifica que una nueva solicitud no vuelva a liberar cupos.

## Evidencia y condiciones de cierre

| Tarea | Evidencia y condición restante |
| --- | --- |
| DB07 y DB08 | Pruebas de distancia y costo en `reservas-db07.test.js` y `reservas-db08.test.js`. El cálculo usa la aproximación documentada hasta que Rutas publique coordenadas de paradas. |
| DB11 y DB15 | `reservas-db11.test.js` y `reservas-db14.test.js` cubren por HTTP la forma de 201 y 200 con dependencias simuladas. |
| DB17 | La carga útil, reputación, duplicados, descuento, costo, confirmación y compensación se prueban en las suites `reservas-db03` a `reservas-db11`. El PR #113 no incorporó una suite distinta a `main`. |
| DB14 y DB16 | La cancelación interna devuelve `cuposDescontados` según el registro durable de confirmación del CRUD. Un alta pendiente promovida por el PATCH público no tiene ese registro y libera cero cupos. El progreso de devoluciones del MID sigue por instancia. Si un ajuste queda ambiguo, no se reenvía automáticamente. |
| N21, N25 y DB19 | Las pruebas locales y el script de concurrencia acreditan el comportamiento con fixtures. Queda verificar contra el gateway autorizado y las revisiones reales de A, B y C. Consulta la [matriz de N25](26-n25-integracion-gateway.md). |

Antes de publicar las rutas internas, el equipo del gateway debe comprobar que solo el cliente autorizado del MID puede invocarlas. La cabecera interna autentica el salto al CRUD; la autorización del cliente corresponde al gateway. En producción, la identidad de escritura del CRUD requiere permisos mínimos sobre `reservas` y `operaciones_reserva`. El smoke vigente comprueba que su rol de lectura carece de escrituras; habilitar escrituras requiere acordar y desplegar por separado la política de roles y actualizar esa comprobación. La rama no modifica Azure, el gateway ni el tablero.

El inventario de solo lectura encontró revisiones listas de CRUD y MID en Azure. El MID desplegado solo tenía configurada la cabecera interna y carecía de las variables `GATEWAY_*` del cliente. El repositorio del clúster ya contiene los OpenAPI de Reservas, sin un despliegue registrado en GitHub ni un entorno autorizado confirmado para ejecutar la demostración.

El [generador del clúster revisado](https://github.com/Subete-UD/Cluster-Subete-viajes-compartidos/blob/41dab4fff8960a47676d910d2ea0f3b72eef6d98/gateway/generar-config.js) construye rutas públicas con el prefijo del archivo de contrato e inyecta `X-Gateway-Secret`. Reservas usa rutas relativas como `/reservas` y `/rutas`. La publicación del mapa definitivo debe resolver esa diferencia y confirmar el alcance de cada operación interna.

Para reproducir las pruebas transaccionales, usar PostgreSQL 16 desechable con puerto publicado únicamente en `127.0.0.1` y un nombre de base terminado en `_test`. Apuntar `DATABASE_URL_TEST` y `RESERVAS_OPERACIONES_TEST_URL` a esa misma instancia y ejecutar `npm run migrate:test --workspace=apps/reservas-crud` seguido de `npm exec --workspace=apps/reservas-crud -- jest --runInBand tests/operaciones-reserva.test.js`. La ejecución habitual de Jest omite esas pruebas si falta la URL explícita.

Validación local: compilación de ambos workspaces, 460 pruebas de la suite habitual y 5 del pipeline. En el contenedor desechable pasaron las tres migraciones, el verificador de esquema y las tres pruebas HTTP de confirmación concurrente, idempotencia, cancelación y validación. El contenedor se retiró. Redocly 2.82.0 validó ambos OpenAPI con cuatro advertencias (dos de localhost y dos de rutas ambiguas). Cada par de rutas señalado usa métodos HTTP distintos. No se ejecutó una prueba contra el gateway ni PostgreSQL de producción.

## Contraste con el enunciado y el plan

| Requisito | Estado y evidencia |
| --- | --- |
| Arquitectura y seguridad (§4 del enunciado general) | Solo el CRUD accede a PostgreSQL. El MID usa clientes por gateway y Client Credentials. Las pruebas HTTP locales acreditan la cabecera interna. Faltan credenciales, enrutamiento y autorización real del clúster. |
| CRUD y semilla (plan de Reservas CRUD) | Operaciones, filtros, idempotencia y migraciones comprobados localmente. La [semilla](39-dg12-semillas.md) cubre los cuatro estados y las 14 referencias de B con 18 filas, frente a las diez previstas. El plan y el enunciado del clúster describen transiciones a cancelada en el CRUD. El acuerdo v0.2 concentra esa escritura en la operación interna y conserva el rechazo por PATCH público. |
| MID, cupos y recuperación (plan de Reservas MID) | Los tests cubren reserva, cancelación, costo, penalización, último cupo y duplicados en simulación. La recuperación durable de cupos y la trazabilidad del descuento por PATCH público permanecen pendientes en DB14/DB16. |
| Open-Meteo (plan del Grupo C) | Cliente documentado y degradación cubierta por las pruebas de clima. |
| CI/CD y pruebas (§8–10 del enunciado general) | Los workflows usan `pull_request`. CI compila, prueba, valida OpenAPI y comprueba Docker. CD valida el SHA, publica, migra y ejecuta el smoke tras fusión. Esta rama aún no tiene ejecución remota. |
| Entrega y demostración (§11 del enunciado general) | Reservas conserva README, OpenAPI y tablero. La demostración real por gateway y sus resultados no se acreditan con esta revisión. Nicolás autorizó omitir por ahora la prueba contra el clúster. Eso no sustituye el requisito académico de demostración. |

La revisión repitió las 460 pruebas habituales y las cinco de CD. También pasó `actionlint`. En Compose se construyeron ambas imágenes y se aplicó `migrate:release` al PostgreSQL aislado. CRUD y MID devolvieron 200 en `/health` y 401 sin cabecera en `/reservas`. Con cabecera válida, el listado de activas devolvió 200 y consultó PostgreSQL. Se retiraron los contenedores, redes y volumen de la prueba.

## Procedencia de cupos y comprobación de producción

El [contrato de Rutas revisado](https://github.com/Subete-UD/trip-forge/blob/d8789d00d874f0e5ed781e1592aa7919a4ecac90/api/rutas-crud.openapi.yaml) aplica cada delta en una escritura condicional y declara pendiente la idempotencia. Consultar un saldo no permite atribuir un cambio a una operación concreta si hubo otras reservas concurrentes. El registro de devoluciones por instancia aún debe migrar a almacenamiento durable para recuperar pasos confirmados tras reinicios. Resolver ajustes externos ambiguos exige un mecanismo de Rutas.

La revisión lista de CRUD consultada coincide con el [CD exitoso](https://github.com/Subete-UD/reservas-subete/actions/runs/46573740332). Su smoke exige SELECT y ausencia de INSERT, UPDATE y DELETE sobre reservas. El CD exitoso acredita el rol de lectura para esa ejecución. Para habilitar escrituras se necesitan permisos de CRUD sobre reservas y de lectura y alta sobre las operaciones, y un smoke que compruebe esos permisos. Esta revisión no cambió los roles ni ejecutó SQL en Azure.

Se conservan las 18 [reservas semilla](39-dg12-semillas.md) por decisión de Nicolás. La diferencia frente a las diez descritas en el enunciado queda registrada.

La validación de procedencia superó la compilación, 461 pruebas habituales y cuatro pruebas HTTP con PostgreSQL desechable. Una confirmó que el PATCH público seguido de cancelación acredita cero cupos y otra comprobó la devolución respaldada por la confirmación interna. Redocly terminó con las cuatro advertencias ya registradas y pasó `git diff --check`.
