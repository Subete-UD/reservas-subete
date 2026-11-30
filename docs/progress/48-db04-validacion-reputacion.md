# DB04 · Validación de reputación

Issue #48 y PR #90. La suite verifica la regla existente del MID: tras consultar la ruta, una insignia en_observacion devuelve 403 usuario_bloqueado, antes de consultar reservas activas o descontar cupos. Las demás insignias admitidas permiten continuar. Los fallos de Reputación 404, 502 y 503 se propagan según su estado.

Las pruebas inyectan dependencias simuladas. El gateway real, sus scopes y la integración quedan pendientes de N18/N21.
