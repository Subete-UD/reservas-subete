# DB02 · Integración de clientes HTTP en el MID

Issue #46 y PR #88. La fábrica crearServiciosReservasDesdeEnv comparte el gateway entre Rutas, Reputación y el CRUD propio. El adaptador consume el cliente tipado de N20 para activas, búsqueda, confirmación, cancelación y tratamiento de resultados ambiguos. La fábrica exige configuración completa. Los simuladores se inyectan explícitamente en pruebas.

Se conserva el arranque de main, con salud y clima disponibles y respuestas 503 para escrituras sin servicios reales inyectados. Activarlas queda pendiente del cálculo de costo, los UUID separados por operación, la recuperación de cancelaciones y los efectos de cupos, además de los acuerdos de N18/N21. El GET de operaciones acordado solo recupera creaciones confirmadas y no demuestra el resultado de una cancelación.
