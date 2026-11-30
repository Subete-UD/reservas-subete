import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ErrorNegocio } from "../errors/errores";
import type { ServiciosReservas } from "../services/reservas.service";
import type { SolicitudReserva } from "../validators/reserva.validators";

type ManejadorAsync = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asincrono(manejador: ManejadorAsync): RequestHandler {
  return (req, res, next) => {
    manejador(req, res, next).catch(next);
  };
}

export function crearReservasController(servicios: ServiciosReservas) {
  return {
    reservarCupo: asincrono(async (_req, res) => {
      const solicitud = res.locals.validated?.body as SolicitudReserva | undefined;
      if (!solicitud) {
        throw new ErrorNegocio(500, "validacion_no_aplicada", "No se validó el cuerpo de la solicitud.");
      }

      const resultado = await servicios.reservarCupo(solicitud);
      res.status(201).json(resultado);
    }),

    cancelarReserva: asincrono(async (_req, res) => {
      const params = res.locals.validated?.params as { id: string } | undefined;
      if (!params) {
        throw new ErrorNegocio(500, "validacion_no_aplicada", "No se validaron los parámetros de la solicitud.");
      }

      const resultado = await servicios.cancelarReserva(params.id);
      res.status(200).json(resultado);
    })
  };
}
