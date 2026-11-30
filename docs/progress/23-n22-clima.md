## N22 — Clima de una reserva en el MID

GET /reservas/{id}/clima valida el ID y consulta por gateway la Reserva v0.2 y su ruta. Elige las coordenadas del origen, siguiendo el ejemplo de la guía; el requisito oficial pide clima a la hora de salida y no especifica el punto. El cliente Open-Meteo existente toma la hora UTC que contiene ruta.salida, y el MID conserva el offset original en la respuesta. Distingue 404, 502 y 503 previos de un 200 degradado del proveedor.

Compilación y 318 pruebas locales aprobadas, incluidas 17 del endpoint contra gateway y proveedor HTTP simulados. N19 (#78) y N20 (#79) están integrados en main. El PR #80 se dirige a main y valida allí los checks obligatorios. Falta comprobar contratos definitivos, routing y autorización real con N18/N21.
