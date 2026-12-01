# DB11 · Flujo completo de POST /reservas/reservar-cupo

Issue #55. La rama `feat/55-db11-reservar-cupo` parte de `feat/54-db10-compensacion` en `d632e00`, porque la pila DB07–DB10 aún no está fusionada en `main`.

La funcionalidad del endpoint ya estaba implementada entre DB02 y DB10: validación del cuerpo, consulta de ruta, bloqueo por reputación, detección de reserva activa, descuento de cupos, cálculo de costo, persistencia confirmada con UUID y compensación ante fallos. DB11 no requirió cambiar código de producción; consolida la evidencia del flujo completo y del contrato público.

La prueba nueva en `apps/reservas-mid/tests/reservas-db11.test.js` usa `createApp` con servicios inyectados y una petición HTTP real al endpoint. Verifica el orden oficial completo: `obtenerRuta`, `obtenerPuntaje`, `listarActivas`, un `PATCH -1` por cupo y `crearReserva`. También comprueba que la confirmación recibe `conductor_id` obtenido de Rutas, el UUID de operación, el costo calculado y los datos de la solicitud.

La respuesta `201` se valida con el contrato público exacto: mensaje, reserva y desglose de costo. Se comprueba que la reserva no exponga `conductor_id`, `idOperacion` ni las marcas `creado_en`/`actualizado_en` aunque el CRUD las devuelva, y que el orden de las dependencias no se altere.

No se modificaron los contratos OpenAPI porque la actualización integral del contrato corresponde a DB20. La integración real por gateway sigue bloqueada por DG13.

Verificación: `npm run build`, `npm test` con 138 pruebas del CRUD y 274 del MID (412 en total), Redocly 2.82.0 con los mismos cuatro avisos preexistentes de licencia y `localhost` en ambos contratos, y `git diff --check`. No se ejecutó el stack Docker ni una integración real por gateway.

Pendiente: abrir el PR temporal contra `feat/54-db10-compensacion`; después de fusionar DB07–DB10, rebasar sobre `main` y cambiar la base del PR. La recuperación persistente permanece en DB16, la actualización del contrato en DB20 y el acuerdo de varios cupos con Rutas en N18/DG11.
