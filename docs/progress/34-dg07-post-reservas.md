## DG07 - POST /reservas

- Rama `feature/DG07-post-reservas` creada desde `main` actualizada.
- El POST valida `ruta_id`, `pasajero_id`, `conductor_id`, cupos, ubicaciones y costo. Genera el identificador, fuerza el estado `pendiente` y devuelve 201 con la reserva persistida.
- Se añadió el conflicto 409 `reserva_activa_duplicada` respaldado por un índice único parcial para reservas `pendiente` y `confirmada`.
- Se incorporó la migración de `conductor_id`. Si una base existente contiene reservas, la migración se detiene para exigir una asignación real de conductores antes de volver obligatorio el campo.
- Se actualizaron el modelo, el contrato CRUD, la serialización y las pruebas. `npm test --workspace=apps/reservas-crud -- --runInBand` aprobó 124 pruebas. La consulta contra PostgreSQL real no se ejecutó.

### Seguimiento de revisión DG07

El detalle de DG06 queda registrado con el serializador compartido y devuelve conductor_id junto con el resto de la reserva.

Resolución del PR #82: compilación correcta, 330 pruebas aprobadas, prueba de conductor_id en el GET de detalle y Redocly sin errores con dos advertencias de localhost.
