# DB03 · Validación de ruta y disponibilidad

Issue #47 y PR #89. El MID consulta la ruta antes de ejecutar las otras reglas de reserva. Una ruta inexistente devuelve 404 ruta_no_encontrada. Una ruta llena o cerrada devuelve 409 ruta_cerrada. Los fallos 502 y 503 de la dependencia se conservan. Con la ruta abierta, el flujo utiliza el conductor de Rutas al preparar la persistencia.

La suite de DB03 comprueba esos casos con dependencias HTTP simuladas y verifica que un fallo de ruta no dispare llamadas posteriores. La integración con el gateway real sigue pendiente. La resolución conserva el arranque de main y el bloqueo 503 de escrituras no conectadas a servicios reales.
