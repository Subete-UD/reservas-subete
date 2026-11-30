import { Router } from "express";
import { actualizarEstado, cancelarInterna, confirmarInterna, consultarOperacion, crearReservaPendiente, eliminarReserva, listarReservas } from "../controllers/reservas.controller";
import { validarCuerpo, validarConsulta, validarParametros } from "../middlewares/validation.middleware";
import { actualizarEstadoReservaSchema, cancelarReservaSchema, confirmarReservaSchema, crearReservaSchema, listarReservasQuerySchema, reservaIdParamSchema } from "../validators/reserva.validators";

export const reservasRouter = Router();

reservasRouter.get("/", validarConsulta(listarReservasQuerySchema), listarReservas);
reservasRouter.post("/", validarCuerpo(crearReservaSchema), crearReservaPendiente);
reservasRouter.patch("/:id/estado", validarParametros(reservaIdParamSchema), validarCuerpo(actualizarEstadoReservaSchema), actualizarEstado);
reservasRouter.delete("/:id", validarParametros(reservaIdParamSchema), eliminarReserva);
reservasRouter.post("/confirmadas", validarCuerpo(confirmarReservaSchema), confirmarInterna);
reservasRouter.get("/operaciones/:idOperacion", consultarOperacion);
reservasRouter.post("/:id/cancelaciones", validarParametros(reservaIdParamSchema), validarCuerpo(cancelarReservaSchema), cancelarInterna);
