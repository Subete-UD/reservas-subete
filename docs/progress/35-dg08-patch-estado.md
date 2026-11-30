## DG08 - PATCH /reservas/{id}/estado

- Rama `feature/DG08-patch-estado` creada sobre DG07 para conservar el modelo con `conductor_id` mientras DG07 está en revisión.
- Se implementaron las transiciones públicas `pendiente -> confirmada` y `confirmada -> completada`.
- El CRUD responde 409 `cancelacion_requiere_mid` para cualquier cancelación y 409 `transicion_estado_invalida` para transiciones no permitidas.
- Se cubren respuestas 200, 404, 409 y validación de parámetros y cuerpo. La operación conserva los participantes de la reserva.
