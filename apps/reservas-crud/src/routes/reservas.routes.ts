import { Router } from "express";
import { actualizarEstado, crearReservaPendiente, eliminarReserva, listarReservas, obtenerReservaPorId } from "../controllers/reservas.controller";
import { validarCuerpo, validarConsulta, validarParametros } from "../middlewares/validation.middleware";
import { actualizarEstadoReservaSchema, crearReservaSchema, listarReservasQuerySchema, reservaIdParamSchema } from "../validators/reserva.validators";

export const reservasRouter = Router();

reservasRouter.get("/", validarConsulta(listarReservasQuerySchema), listarReservas);
reservasRouter.get("/:id", validarParametros(reservaIdParamSchema), obtenerReservaPorId);
reservasRouter.post("/", validarCuerpo(crearReservaSchema), crearReservaPendiente);
reservasRouter.patch("/:id/estado", validarParametros(reservaIdParamSchema), validarCuerpo(actualizarEstadoReservaSchema), actualizarEstado);
reservasRouter.delete("/:id", validarParametros(reservaIdParamSchema), eliminarReserva);
