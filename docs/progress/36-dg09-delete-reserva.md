# DG09 · Eliminar una reserva pendiente

El CRUD responde 204 sin cuerpo al eliminar una pendiente, 404 si no existe y 409 si no está pendiente. La escritura condiciona el borrado al estado pendiente para cubrir cambios concurrentes de estado. El PR #84 integró el cambio de Daniel Gómez en la rama de DG08. Este seguimiento lleva únicamente DG09 a main y conserva el detalle y el cambio de estado ya integrados.
