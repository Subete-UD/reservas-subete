# DB01 · Validadores y estructura inicial del MID

Issue #45 y PR #87. Se exigen rutaId, pasajeroId, cupos, abordaje y descenso en la solicitud de reserva. Los validadores rechazan campos desconocidos y devuelven errores por campo para body o params. El gateway protege las rutas y /health permanece público.

La rama añade controladores, servicios con dependencias inyectadas y middleware de errores para reserva y cancelación. La resolución del conflicto conserva el endpoint de clima de main. Los simuladores de Rutas, Reputación y CRUD se inyectan expresamente en pruebas. Sin servicios reales, las solicitudes válidas de reserva y cancelación reciben 503. La distancia y el costo simulados quedan en cero como parte del prototipo. Restan conectar los clientes reales y verificar los contratos y efectos de negocio en sus tareas.

La entrega original registró 281 pruebas locales aprobadas, incluidas ocho pruebas nuevas de DB01. La resolución también comprueba que el arranque normal no acepte escrituras simuladas.
