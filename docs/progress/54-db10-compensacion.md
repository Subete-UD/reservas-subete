# DB10 · Compensación ante fallo de guardado

Issue #54. La rama `feat/54-db10-compensacion` parte de `feat/53-db09-persistencia-confirmada` en `f64b32f`, porque DB09 aún no está fusionado en `main`.

La compensación básica ya existía desde DB06. DB10 hace explícito su resultado y cubre los bordes de devolución parcial e incertidumbre. El servicio conserva el UUID generado antes del descuento, no compensa cuando la escritura queda `operacion_pendiente_conciliacion` y devuelve únicamente la cantidad de cupos cuyo `PATCH -1` fue confirmado.

`devolverCupos()` ahora devuelve `{ devueltos, incierto }`. Cada cupo recibe como máximo un `PATCH +1`; no hay reintentos automáticos. Un `+1` confirmado suma a `devueltos`. Un resultado ambiguo (502, transporte, timeout o respuesta incompatible) marca `incierto` y la compensación continúa con los cupos restantes, sin repetir el mismo cupo. Un fallo definitivo no suma y tampoco se reintenta.

Si la compensación queda incompleta, `reservarCupo()` responde 503 `compensacion_fallida` con `idOperacion`, `cuposDevueltos`, `cuposNoDevueltos` y `resultadoIncierto: true` cuando exista incertidumbre. Si todas las devoluciones se confirman, se conserva el error original del guardado. La devolución de cupos de cancelación mantiene su comportamiento; su recuperación queda para DB15/DB16.

Las cinco pruebas nuevas en `apps/reservas-mid/tests/reservas-db10.test.js` cubren devolución exacta de dos cupos, fallo de un descuento posterior, escritura pendiente sin devolución, fallo definitivo de una devolución con otra confirmada y continuación tras un resultado ambiguo sin reintentos.

Se actualizaron `docs/INTEGRATION_GUIDE.md` y la viñeta de compensación del `README.md`. No se modificaron los contratos OpenAPI porque `detalle` ya admite campos adicionales y no se añadió un código de error nuevo.

Verificación: `npm run build`, `npm test` con 138 pruebas del CRUD y 273 del MID (411 en total), Redocly 2.82.0 con cuatro avisos preexistentes de licencia y `localhost` en ambos contratos, y `git diff --check`. No se ejecutó el stack Docker ni una integración real por gateway.

Pendiente: abrir el PR temporal contra `feat/53-db09-persistencia-confirmada`; después de fusionar DB07, DB08 y DB09, rebasar sobre `main` y cambiar la base del PR. La integración real sigue bloqueada por `origin/feature/DG13-persistencia-interna` y los acuerdos de idempotencia de cupos de N18. La recuperación entre reinicios y la conciliación persistente permanecen en DB16.
