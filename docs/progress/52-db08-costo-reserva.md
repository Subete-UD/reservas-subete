# DB08 · Cálculo del costo de reserva

Issue #52. La rama `feat/52-db08-costo-reserva` parte de `feat/51-db07-distancia-costo` en `2466d90`, porque DB07 aún no está fusionado en `main`.

El MID calcula el costo con `precioTotalRuta * (distanciaTramo / distanciaTotal) / cuposTotales * cuposReservados` en pesos colombianos. El nuevo helper `apps/reservas-mid/src/services/costo-reserva.ts` usa distancias internas en metros enteros y aritmética racional con `BigInt`, por lo que el redondeo al centavo es `HALF_UP` exacto y no depende de `Math.round` sobre números binarios.

La semántica queda alineada con `redondearMontoHalfUp` de DG10, que sigue en `origin/feature/DG10-montos` sin fusionar. No se importa código del CRUD ni se modificó esa aplicación. `calcularDesglose()` conserva la aproximación de DB07, con `distanciaTramo = distanciaTotal`, pero el helper acepta un tramo parcial para cuando Rutas amplíe su contrato.

Se actualizaron el contrato MID y la guía de integración para documentar que `precioTotalRuta` es entero en COP y que `costoCalculado` usa dos decimales con `HALF_UP` decimal. Las pruebas cubren tramo completo, tramo parcial, límites exactos de medio centavo, importes grandes, trazado sin longitud y la integración con la reserva.

Verificación: `npm run build`, `npm test` con 138 pruebas del CRUD y 258 del MID (396 en total), Redocly 2.82.0 con un aviso preexistente de `localhost` en el contrato MID y `git diff --check`. No se ejecutó el stack Docker ni una integración real por gateway.

Pendiente: abrir el PR temporal contra `feat/51-db07-distancia-costo`; después de fusionar DB07, rebasar sobre `main` y cambiar la base del PR a `main`. La representación común de montos con DG10 queda pendiente de que esa rama se fusione y se valide la paridad en integración.
