# DB06 · Descuento de cupos

Issue #50 y PR #94. El servicio genera un UUID antes del descuento. El rechazo definitivo conserva su error y compensa solo los cupos confirmados. Si el descuento tiene resultado incierto por respuesta incompatible, fallo de red o timeout, devuelve 503 operacion_pendiente_conciliacion con detalle.idOperacion y evita crear o compensar la reserva en ese momento.

Seis pruebas con dependencias simuladas cubren un cupo y verifican rechazo, compensación, incertidumbre y persistencia del UUID en caso de éxito. N18 conserva el acuerdo de idempotencia y conciliación con Rutas, incluido el caso de varios cupos. El arranque normal sigue sin habilitar escrituras sin servicios reales inyectados.
