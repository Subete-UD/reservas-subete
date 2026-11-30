import { Router } from "express";
import { crearReservaPendiente, listarReservas } from "../controllers/reservas.controller";
import { validarCuerpo, validarConsulta } from "../middlewares/validation.middleware";
import { crearReservaSchema, listarReservasQuerySchema } from "../validators/reserva.validators";

export const reservasRouter = Router();

reservasRouter.get("/", validarConsulta(listarReservasQuerySchema), listarReservas);
reservasRouter.post("/", validarCuerpo(crearReservaSchema), crearReservaPendiente);
