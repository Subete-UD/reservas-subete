# DB07 · Distancia del tramo y costo proporcional

Issue #51. La rama `feat/51-db07-distancia-costo` parte de `origin/main` en `9e5e6d6`, después de N21 y N25.

El MID calcula la longitud geodésica del `LineString` con Haversine y un radio terrestre de `6_371_000` metros. Publica las distancias en kilómetros con hasta tres decimales. Mientras Rutas no exponga puntos para las paradas intermedias, `distanciaTramo` se aproxima a `distanciaTotal`; `abordaje` y `descenso` se conservan como texto y no intervienen en el cálculo.

El costo usa `precioTotalRuta * (distanciaTramo / distanciaTotal) / cuposTotales * cuposReservados` y se redondea a dos decimales. Para la ruta simulada de 5.56 km, 12.000 COP y 2 de 6 cupos, el resultado es 4.000 COP. Un trazado de longitud cero devuelve distancias y costo en cero con `metodoDistancia: "trazado_sin_longitud"` para evitar una división por cero.

Se actualizaron el contrato MID y la guía de integración para documentar la aproximación, las unidades y el método. La representación de paradas intermedias y una distancia parcial exacta siguen pendientes de una ampliación del contrato de Rutas.

Verificación: `npm run build`, `npm test` con 138 pruebas del CRUD y 252 del MID (390 en total), Redocly 2.82.0 con los dos avisos preexistentes de `localhost` y `git diff --check`. No se ejecutó el stack Docker ni una integración real por gateway.
