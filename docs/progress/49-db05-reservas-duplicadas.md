# DB05 · Detección de reservas duplicadas

Issue #49 y PR #91. La suite verifica que el MID consulte activas del pasajero en la ruta después de validar ruta y reputación y antes de descontar cupos o crear una reserva. Un resultado con una pendiente o confirmada devuelve 409 reserva_duplicada. Una lista vacía permite continuar. Los errores 502, 503 o inesperados interrumpen el flujo antes de modificar cupos.

Las pruebas inyectan dependencias simuladas. La garantía concurrente de PostgreSQL y la integración real se verifican por separado. Esta entrega conserva la lógica de negocio existente.
