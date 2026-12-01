# DB12 · Validaciones de cancelación

Issue #56. La rama `feat/56-db12-validaciones-cancelacion` parte de `main` en `b1c81d6`, que ya incluye DB07, DB08, DG15, DG16 y DG17.

La cancelación ya respondía 404 cuando la reserva no existía y 409 cuando estaba `cancelada` o `completada`. DB12 consolida esas validaciones y separa la ausencia de la reserva de los fallos de dependencia.

El servicio ahora distingue un 404 de la reserva de un 404 de Rutas. El primero conserva `404 reserva_no_encontrada`; el segundo se traduce a `503 servicio_no_disponible` para no presentar una ruta ausente como una reserva inexistente. Un 404 de la escritura interna de cancelación también se traduce a `404 reserva_no_encontrada`. Los estados se validan antes de consultar la ruta y de invocar la escritura interna, por lo que una reserva cancelada o completada no produce efectos adicionales.

Las siete pruebas nuevas en `apps/reservas-mid/tests/reservas-db12.test.js` cubren ausencia de reserva, 409 para `cancelada` y `completada`, 503 de la consulta de la reserva, 404 de la ruta convertido a 503, 404 de la escritura convertido a 404 controlado y 503 de conciliación sin liberar cupos. La prueba de conciliación conserva `detalle.idOperacion`.

Se actualizó `docs/INTEGRATION_GUIDE.md` con la distinción entre 404, 409, 503 y el límite de DB14/DB16 para el replay idempotente y la devolución única. No se modificaron los contratos OpenAPI.

Verificación: `npm run build`, `npm test` con 141 pruebas del CRUD y 265 del MID (406 en total), Redocly 2.82.0 con seis avisos en los contratos (licencia y `localhost` en ambos, más dos rutas ambiguas del CRUD) y `git diff --check`. No se ejecutó el stack Docker ni una integración real por gateway.

Pendiente: crear el PR contra `main` y solicitar revisión. El replay idempotente de una cancelación interna con el mismo UUID y la devolución de cupos sin duplicados pertenecen a DB14 y DB16. La integración real sigue sujeta a DG13 y al gateway del clúster.
