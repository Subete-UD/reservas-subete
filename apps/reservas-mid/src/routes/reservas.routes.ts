import { Router } from "express";
import { validarCuerpo, validarParametros } from "../middlewares/validation.middleware";
import type { ServiciosReservas } from "../services/reservas.service";
import {
  reservaIdParamsSchema,
  solicitudReservaSchema
} from "../validators/reserva.validators";
import { crearReservasController } from "../controllers/reservas.controller";

export function crearReservasRouter(servicios: ServiciosReservas): Router {
  const controlador = crearReservasController(servicios);
  const router = Router();

  router.post("/reservar-cupo", validarCuerpo(solicitudReservaSchema), controlador.reservarCupo);
  router.post("/:id/cancelar", validarParametros(reservaIdParamsSchema), controlador.cancelarReserva);

  return router;
}
