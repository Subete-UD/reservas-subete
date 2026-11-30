# DB09 · Persistencia de la reserva confirmada

Issue #53. La rama `feat/53-db09-persistencia-confirmada` parte de `feat/52-db08-costo-reserva` en `529f19d`, porque DB08 aún no está fusionado en `main`.

La base de DB09 ya existía: el MID genera el UUID antes de descontar cupos, envía `conductor_id` obtenido de Rutas, calcula el costo y confirma mediante `POST /reservas/confirmadas` del gateway. Esta tarea endurece la persistencia y deja evidencia de los casos de idempotencia y conciliación.

El adaptador `apps/reservas-mid/src/clients/reservas-crud.adapter.ts` ahora acepta `201` y `200` solo si la reserva devuelta coincide con ruta, pasajero, conductor, cupos, abordaje, descenso y costo. Los importes se comparan por centavos enteros para evitar diferencias de punto flotante. Un `409 conflicto_idempotencia` de escritura se propaga y ya no se trata como resultado ambiguo.

Ante `503`, error de transporte, timeout o respuesta incompatible, el adaptador consulta `GET /reservas/operaciones/{idOperacion}` con el UUID original del MID. No reutiliza un UUID distinto que pueda venir en el detalle del error. Si la consulta falla o el estado esperado no coincide, conserva `operacion_pendiente_conciliacion`; si recupera una reserva con datos distintos, responde `409 conflicto_idempotencia`. La cancelación exige además estado `cancelada` y la penalización esperada. La compensación automática sigue fuera de alcance y queda para DB10.

Las diez pruebas nuevas en `apps/reservas-mid/tests/reservas-db09.test.js` cubren contrato exacto con UUID original, replay `200` idéntico, replay `200` con datos distintos, `409` de escritura y cancelación sin reconciliación, conciliación ambigua con UUID original, datos recuperados distintos, `GET` 404 pendiente y cancelación ambigua con penalización correcta o distinta.

Se actualizó `docs/INTEGRATION_GUIDE.md`. No se modificaron los contratos OpenAPI porque el contrato interno del CRUD ya estaba documentado en el README.

Verificación: `npm run build`, `npm test` con 138 pruebas del CRUD y 268 del MID (406 en total), Redocly 2.82.0 con cuatro avisos preexistentes de licencia y `localhost` en ambos contratos, y `git diff --check`. No se ejecutó el stack Docker ni una integración real por gateway.

Pendiente: abrir el PR temporal contra `feat/52-db08-costo-reserva`; después de fusionar DB07 y DB08, rebasar sobre `main` y cambiar la base del PR. La validación integrada real sigue bloqueada por `origin/feature/DG13-persistencia-interna`. La compensación automática permanece en DB10.
