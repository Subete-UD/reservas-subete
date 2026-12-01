import { Router } from "express";
import { cancelar, confirmar, consultar } from "../controllers/operaciones-reserva.controller";
import { actualizarEstado, crearReservaPendiente, eliminarReserva, listarReservas, obtenerReservaPorId } from "../controllers/reservas.controller";
import { validarCuerpo, validarConsulta, validarParametros } from "../middlewares/validation.middleware";
import { actualizarEstadoReservaSchema, crearReservaSchema, listarReservasQuerySchema, reservaIdParamSchema } from "../validators/reserva.validators";
import { cancelarReservaSchema, confirmarReservaSchema, consultarOperacionSchema } from "../validators/reserva.validators";

export const reservasRouter = Router();

reservasRouter.get("/", validarConsulta(listarReservasQuerySchema), listarReservas);
reservasRouter.get("/operaciones/:idOperacion", validarParametros(consultarOperacionSchema), consultar);
reservasRouter.get("/:id", validarParametros(reservaIdParamSchema), obtenerReservaPorId);
reservasRouter.post("/", validarCuerpo(crearReservaSchema), crearReservaPendiente);
reservasRouter.post("/confirmadas", validarCuerpo(confirmarReservaSchema), confirmar);
reservasRouter.post("/:id/cancelaciones", validarParametros(reservaIdParamSchema), validarCuerpo(cancelarReservaSchema), cancelar);
reservasRouter.patch("/:id/estado", validarParametros(reservaIdParamSchema), validarCuerpo(actualizarEstadoReservaSchema), actualizarEstado);
reservasRouter.delete("/:id", validarParametros(reservaIdParamSchema), eliminarReserva);
