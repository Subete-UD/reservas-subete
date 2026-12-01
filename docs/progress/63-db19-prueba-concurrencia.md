# DB19 · Prueba de concurrencia

Issue #63. Rama `feat/63-db19-prueba-concurrencia` desde `feat/62-db18-pruebas-cancelacion`.

## Script

`scripts/db19-concurrencia-ultimo-cupo.mjs` envía dos `POST /reservas/reservar-cupo` concurrentes contra el clúster/gateway real y exige exactamente un `201` y un `409`.

```bash
DB19_BASE_URL=https://<gateway>/reservas \
DB19_RUTA_ID=<ruta-con-1-cupo> \
DB19_PASAJERO_A=<pasajero-a> \
DB19_PASAJERO_B=<pasajero-b> \
DB19_BEARER_TOKEN=<jwt-opcional> \
DB19_GATEWAY_SECRET=<secret-opcional> \
node scripts/db19-concurrencia-ultimo-cupo.mjs
```

Variables: `DB19_BASE_URL`/`BASE_URL`, `DB19_RUTA_ID`, `DB19_PASAJERO_A`, `DB19_PASAJERO_B`, `DB19_CUPOS` (default 1), `DB19_ABORDAJE`, `DB19_DESCENSO`, `DB19_BEARER_TOKEN`, `DB19_GATEWAY_SECRET`.

Fixture requerido (aislado): ruta abierta con 1 cupo disponible, dos pasajeros válidos no en observación, conductor efectivo y salida controlada. La semilla publicada no garantiza esta combinación.

## Pruebas Jest

`apps/reservas-mid/tests/reservas-db19.test.js` cubre con dependencias simuladas:
- Último cupo: dos pasajeros concurrentes obtienen 201 y 409, una sola reserva creada y cupo queda en 0.
- Misma pareja pasajero/ruta concurrente: no crea más de una activa y solo descuenta una vez.
- Resultado ambiguo concurrente: conserva un solo efecto de escritura y no dispara compensación/devolución extra.

## Verificación

`npm run build --workspace=apps/reservas-mid` OK. `node --check scripts/db19-concurrencia-ultimo-cupo.mjs` OK. `npm test --workspace=apps/reservas-mid` OK (23 suites, 316 pruebas). No se ejecutó validación real contra clúster (dependencia externa). No se modificaron contratos OpenAPI.
