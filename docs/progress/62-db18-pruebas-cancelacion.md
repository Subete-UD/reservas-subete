# DB18 · Pruebas unitarias de cancelación

Issue #62. La rama `feat/62-db18-pruebas-cancelacion` parte de `feat/61-db17-pruebas-reserva` sobre la cadena actual de trabajo.

Se añadió `apps/reservas-mid/tests/reservas-db18.test.js` para cubrir brechas N19/DB18 de cancelación sin duplicar innecesariamente DB12–DB14. Las pruebas usan servicios simulados y el adaptador CRUD en memoria; no hacen llamadas reales a gateway ni base de datos.

Cobertura agregada:
- **Penalización y atomicidad**: costo `10.03` COP con cancelación tardía produce penalización `5.02` (HALF_UP), persiste la cancelación antes de devolver cupos y responde 200 con `cuposLiberados`.
- **Idempotencia/efectos**: repetición tras cancelación persistida no genera nuevas escrituras ni devoluciones (409 `estado_reserva_invalido` en nueva cancelación).
- **Errores diferenciados**: 404 `reserva_no_encontrada`, 409 `estado_reserva_invalido` y 503 `operacion_pendiente_conciliacion` con `detalle.idOperacion` UUID original; la conciliación no libera cupos.
- **Fallo parcial**: ante rechazo definitivo en un cupo intermedio responde 503 `compensacion_fallida`; el reintento devuelve solo cupos pendientes y mantiene una sola escritura de cancelación.
- **Idempotencia CRUD**: replay idéntico 200 sin escritura adicional, 409 `conflicto_idempotencia` al cambiar datos con mismo UUID, y 409 `reserva_ya_cancelada` al usar UUID nuevo sobre reserva cancelada.

No se modificó código de producción ni contratos OpenAPI. DB16 sigue pendiente como dependencia declarada del issue para recuperación durable entre reinicios; esta suite cubre la lógica observable actual.

Verificación: `npm run build --workspace=apps/reservas-mid` OK. `npm test --workspace=apps/reservas-mid` OK: 22 suites, 313 pruebas. No se hizo commit, push ni PR.
