# DB14 · Cancelación y devolución de cupos

Issue #58. La rama `feat/58-db14-cancelacion-devolucion` parte de `feat/57-db13-calculo-penalizacion` y también integra la cadena DB09–DB12 para reutilizar la persistencia confirmada, la clasificación de devoluciones inciertas y las validaciones de cancelación.

`cancelarReserva()` genera un `idOperacion` UUID v4 nuevo para cada cancelación, distinto del UUID de creación. Antes de devolver cupos verifica el estado actual, obtiene la ruta, calcula la penalización con la regla DB13 y persiste la cancelación mediante `POST /reservas/{id}/cancelaciones`. Si la persistencia queda `operacion_pendiente_conciliacion`, el MID conserva el mismo UUID y consulta la operación antes de reintentar la escritura.

El progreso se mantiene en memoria dentro de la instancia: operación en curso, `idOperacion`, penalización, cupos requeridos, confirmados e inciertos, y si la cancelación ya quedó persistida. Las solicitudes concurrentes sobre la misma reserva se coalescen al mismo resultado. Los cupos confirmados no se devuelven otra vez; un cupo con resultado ambiguo no se reintenta automáticamente. Tras un fallo definitivo en un cupo intermedio, el próximo intento reutiliza el mismo UUID y reintenta solo cupos pendientes seguros. La recuperación durable entre reinicios queda fuera de alcance y corresponde a DB16.

Se preservan los límites existentes: 404 de reserva al cancelar sigue siendo `404 reserva_no_encontrada`; 404 de ruta se traduce a `503 servicio_no_disponible`; `cancelada` y `completada` responden `409 estado_reserva_invalido` antes de consultar Rutas; una conciliación pendiente conserva `idOperacion` y no libera cupos. No se modificaron contratos OpenAPI ni CRUD.

Pruebas nuevas en `apps/reservas-mid/tests/reservas-db14.test.js`: UUID nuevo y devolución única por cupo, coalescing concurrente, reintento solo de cupos pendientes seguros tras rechazo definitivo, no reintento ante cupo incierto, conservación de UUID/progreso en conciliación pendiente, recuperación cuando la cancelación ya quedó persistida antes de devolver cupos, ausencia de devoluciones ante fallo definitivo de persistencia, 409 en nueva cancelación sin devolver cupos y replay idempotente del adaptador CRUD (200 sin escritura adicional, 409 por conflicto y 409 por UUID nuevo sobre reserva cancelada).

Se actualizó `apps/reservas-mid/tests/reservas-db02.test.js` para reflejar que la cancelación ya no reutiliza el UUID de creación, y `apps/reservas-mid/tests/reservas-db13.test.js` para aceptar el UUID nuevo de cancelación.

Verificación: `npm run build --workspace=apps/reservas-mid` OK. `npm test --workspace=apps/reservas-mid` OK: 21 suites, 308 pruebas. `git diff --check` limpio. Redocly y stack Docker no se ejecutaron en esta sesión. No se hizo commit, push ni PR.
