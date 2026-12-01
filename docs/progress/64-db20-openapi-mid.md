# DB20 · Actualizar contrato OpenAPI del MID

Issue #64. Rama `feat/64-db20-openapi-mid` desde `feat/63-db19-prueba-concurrencia`.

## Cambios

- Actualicé `contracts/reservas-mid.yaml` para reflejar el comportamiento actual de `reservas-mid`.
- `POST /reservas/reservar-cupo`: documenta orden de validaciones, 400/403/404/409/503, códigos de negocio (`usuario_bloqueado`, `ruta_no_encontrada`, `ruta_cerrada`, `reserva_duplicada`, `sin_cupos`), conciliación `operacion_pendiente_conciliacion` con `detalle.idOperacion` y compensación fallida `compensacion_fallida`.
- `POST /reservas/{id}/cancelar`: documenta 400/404/409/503, `estado_reserva_invalido`, penalización HALF_UP en COP, UUID nuevo de cancelación, no duplicar efectos, conciliación con `detalle.idOperacion` original y compensación fallida por devolución incompleta.
- `Error.detalle` ahora describe campos de conciliación/compensación (`idOperacion`, `cuposDevueltos`, `cuposNoDevueltos`, `resultadoIncierto`).
- Se conservó el contrato de clima de N22 sin cambios funcionales.

## Límites

- DB15 y DB16 siguen pendientes por dependencias; el contrato describe el comportamiento implementado actualmente y los errores de recuperación ya presentes en servicio.
- Scopes/routing externo definitivo y cabecera interna definitiva siguen pendientes de N18.
- No se modificaron contratos CRUD.

## Verificación

- `npm run build --workspace=apps/reservas-mid` OK.
- `npm test --workspace=apps/reservas-mid` OK (23 suites, 316 pruebas).
- `npx @redocly/cli@latest lint contracts/reservas-mid.yaml contracts/reservas-crud.yaml --extends=minimal` OK con 4 warnings preexistentes (localhost y rutas ambiguas del CRUD).
- `git diff --check` pendiente de ejecución final antes de commit.
