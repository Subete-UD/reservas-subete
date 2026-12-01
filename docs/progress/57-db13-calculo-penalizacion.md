# DB13 · Cálculo de penalización

Issue #57. La rama `feat/57-db13-calculo-penalizacion` parte de `main` en `b1c81d6`.

La cancelación aplicaba `Math.round(costo * 0.5 * 100) / 100`. Ese cálculo podía perder el medio centavo por la representación binaria del importe. DB13 sustituye el redondeo por `calcularPenalizacionCancelacion()`, que convierte el costo a centavos enteros y reutiliza `redondearDivisionHalfUp(centavos, 2n)`. El resultado conserva dos decimales en COP y redondea el medio centavo hacia arriba.

La regla temporal se mantiene: hay cancelación tardía solo cuando faltan menos minutos que el umbral; la igualdad no aplica penalización. `CANCELACION_TARDIA_MIN` se lee en `crearServiciosReservasDesdeEnv`, vale 60 por defecto y debe ser un entero no negativo. Las opciones inyectadas conservan prioridad para pruebas y composición. `crearServiciosReservas` también rechaza umbrales negativos o fraccionarios.

Se actualizaron `.env.example`, `docker-compose.yml`, el README y `docs/INTEGRATION_GUIDE.md`. No se modificaron los contratos OpenAPI ni la persistencia atómica de cancelaciones.

Las 18 pruebas nuevas de `apps/reservas-mid/tests/reservas-db13.test.js` cubren el redondeo de medio centavo, importes grandes, costos inválidos, los límites de 59/60/61 minutos, un umbral personalizado de 30 minutos, la lectura de `CANCELACION_TARDIA_MIN` mediante un gateway HTTP local, el valor por defecto y los valores de entorno inválidos.

Verificación: `npm run build` terminó con código 0. `npm test` aprobó 141 pruebas del CRUD y 276 del MID, 417 en total. Redocly 2.82.0 validó ambos contratos con cuatro avisos preexistentes de `localhost` y rutas ambiguas. `git diff --check` no reportó errores. `docker compose config --quiet` no se ejecutó porque Docker no está instalado en el entorno. No se ejecutó el stack ni una integración real por gateway.

Pendiente: publicar la rama, crear el PR contra `main` y solicitar revisión. El replay idempotente de la cancelación interna y la devolución única de cupos siguen en DB14 y DB16. La integración real depende de DG13 y del gateway del clúster.
