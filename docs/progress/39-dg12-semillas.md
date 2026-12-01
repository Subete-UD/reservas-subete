# DG12 · Semilla local de Reservas

El comando `npm run seed:local --workspace=apps/reservas-crud` carga las 18 reservas de la semilla definitiva en una transacción. Por defecto requiere una base local cuyo nombre termine en `_test`, distinta de la operativa, y migraciones aplicadas. Se conservan filas existentes por ID. Para cargarla intencionalmente en la base local normal, el script admite `--target=development`, que solo acepta la base `reservas` en `localhost`, `127.0.0.1`, `::1` o el host interno `postgres`; cualquier otro destino se rechaza. Para obtener exactamente esta versión de los fixtures, usa una base desechable nueva.

| Estado | Cantidad | Casos |
| --- | ---: | --- |
| Completada | 14 | `res-0001` a `res-0014`, con los participantes que usa B en las calificaciones. |
| Pendiente | 2 | `res-demo-01` y `res-demo-02`. |
| Confirmada | 1 | `res-demo-03`. |
| Cancelada | 1 | `res-demo-04`, con penalización del 50 %. |

Los fixtures usan IDs, conductores y ubicaciones de A. Cada reserva ocupa un cupo y usa el costo del tramo completo. Las fechas fijas hacen reproducible la carga local. La semilla cubre las referencias de calificaciones de B. El resultado de las insignias depende también del conteo de viajes por rol, las calificaciones y la tasa de cancelación.

## Contraste con A y B

| Ruta de A | Conductor en A y rol en B | Reservas completadas y pasajero | Precio total / capacidad → costo de un cupo |
| --- | --- | --- | --- |
| `ruta-0001` | `usr-01`, conductor | `res-0001` → `usr-05`, `res-0002` → `usr-08`, `res-0003` → `usr-09` | 12.000 / 3 → 4.000 COP |
| `ruta-0002` | `usr-02`, ambos | `res-0010` → `usr-05`, `res-0011` → `usr-10`, `res-0012` → `usr-11`, `res-0013` → `usr-06` | 14.000 / 4 → 3.500 COP |
| `ruta-0003` | `usr-03`, conductor | `res-0006` → `usr-06` | 10.000 / 2 → 5.000 COP |
| `ruta-0004` | `usr-04`, conductor | `res-0014` → `usr-07` | 9.000 / 3 → 3.000 COP |
| `ruta-0013` | `usr-01`, conductor | `res-0004` → `usr-10`, `res-0005` → `usr-11` | 12.000 / 3 → 4.000 COP |
| `ruta-0015` | `usr-03`, conductor | `res-0007` → `usr-08`, `res-0008` → `usr-09`, `res-0009` → `usr-12` | 15.000 / 6 → 2.500 COP |

Los pasajeros de los cuatro fixtures `res-demo-*` existen en B. Las parejas de ruta y pasajero activas son distintas. La semilla contiene 18 filas porque las 14 reservas completadas exigidas por las referencias de B ya exceden las diez previstas en el enunciado. Se conservan cuatro casos para los demás estados.

A calcula salidas futuras desde el día de carga en Bogotá. Sus primeras tres rutas parten con disponibilidad completa. En particular, `ruta-0003` parte con dos cupos de dos, aunque `res-demo-03` está confirmada en la semilla local. Para el clúster se necesitan rutas históricas para las calificaciones y un estado de cupos acordado para cualquier reserva activa. La correspondencia de IDs y participantes no certifica esa consistencia temporal o de inventario.

[Semilla de Rutas](https://github.com/Subete-UD/trip-forge/blob/d8789d00d874f0e5ed781e1592aa7919a4ecac90/cmd/seed/semilla.go) · [Semilla de Perfiles y calificaciones](https://github.com/Subete-UD/Subete-ServicePyC-TSNode/blob/5dd34ca44160574dce4cc4c014d87e507a9488eb/services/crud-api/src/db/migraciones/0003-datos-semilla.ts)

Verificado en PostgreSQL 16 desechable: la primera ejecución insertó 18 reservas, la segunda insertó cero y la consulta confirmó la distribución y los 14 IDs consecutivos de calificaciones. Se retiró el contenedor de pruebas. La protección de destinos sigue siendo la misma que se verificó en la versión inicial con un host externo.
