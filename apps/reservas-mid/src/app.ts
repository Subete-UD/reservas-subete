import express, { type Express } from "express";
import { crearServiciosReservasSimulados } from "./config/servicios";
import { manejadorErrores } from "./middlewares/errores.middleware";
import { gatewayMiddleware } from "./middlewares/gateway.middleware";
import { crearReservasRouter } from "./routes/reservas.routes";
import type { ServiciosReservas } from "./services/reservas.service";

interface OpcionesApp {
  servicios?: ServiciosReservas;
}

export function createApp(opciones: OpcionesApp = {}): Express {
  const servicios = opciones.servicios ?? crearServiciosReservasSimulados();
  const app = express();

  app.get("/health", (_req, res) => {
    res.status(200).json({
      service: "reservas-mid",
      status: "OK"
    });
  });

  app.use(gatewayMiddleware);
  app.use(express.json());
  app.use("/reservas", crearReservasRouter(servicios));
  app.use(manejadorErrores);

  return app;
}

export default createApp();
