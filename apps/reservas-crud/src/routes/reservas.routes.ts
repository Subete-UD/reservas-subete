import { Router } from "express";
import { listarReservas, obtenerReservaPorId } from "../controllers/reservas.controller";
import { validarConsulta, validarParametros } from "../middlewares/validation.middleware";
import { listarReservasQuerySchema, reservaIdParamSchema } from "../validators/reserva.validators";

export const reservasRouter = Router();

reservasRouter.get("/", validarConsulta(listarReservasQuerySchema), listarReservas);
reservasRouter.get("/:id", validarParametros(reservaIdParamSchema), obtenerReservaPorId);
