import express, { type ErrorRequestHandler } from "express";
import { GatewayError } from "./clients/gateway.client";
import { crearControladorClima } from "./controllers/clima.controller";
import { ErrorNegocio } from "./errors/errores";
import { manejadorErrores } from "./middlewares/errores.middleware";
import { crearReservasRouter } from "./routes/reservas.routes";
import type { ServiciosReservas } from "./services/reservas.service";
import { gatewayMiddleware } from "./middlewares/gateway.middleware";
import { crearConsultaClimaDesdeEntorno, type ConsultaClima } from "./services/clima.service";

const manejarIdMalCodificado: ErrorRequestHandler = (error, _req, res, next) => {
  if (!(error instanceof URIError)) return next(error);
  res.status(400).json({ codigo: "solicitud_invalida", mensaje: "El identificador de reserva no es válido." });
};

async function reservaNoDisponible(): Promise<never> {
  throw new ErrorNegocio(503, "servicio_no_disponible", "La operación de reserva no está disponible.");
}

const reservasNoDisponibles: ServiciosReservas = {
  reservarCupo: reservaNoDisponible,
  cancelarReserva: reservaNoDisponible
};

export function createApp(consultaClima?: ConsultaClima, servicios: ServiciosReservas = reservasNoDisponibles) {
  const app = express();
  app.get("/health", (_req, res) => res.status(200).json({ service: "reservas-mid", status: "OK" }));

  app.use(gatewayMiddleware);
  app.use(express.json());
  app.get("/reservas/:id/clima", crearControladorClima(async (id) => {
    if (!consultaClima) {
      try {
        consultaClima = crearConsultaClimaDesdeEntorno();
      } catch {
        throw new GatewayError(503, "token");
      }
    }
    return consultaClima(id);
  }));
  app.use("/reservas", crearReservasRouter(servicios));
  app.use(manejarIdMalCodificado);
  app.use(manejadorErrores);
  return app;
}

export default createApp();
