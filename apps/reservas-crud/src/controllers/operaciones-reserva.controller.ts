import type { RequestHandler, Response } from "express";
import { ConnectionError, TimeoutError } from "sequelize";
import type { CancelarReservaInput, ConfirmarReservaInput } from "../validators/reserva.validators";
import { serializarReserva } from "./reservas.controller";

type Repositorio = typeof import("../repositories/operaciones-reserva.repository");

function operacion(responder: (response: Response, repositorio: Repositorio) => Promise<void>): RequestHandler {
  return async (_req, res, next) => {
    let repositorio: Repositorio | undefined;
    try {
      repositorio = await import("../repositories/operaciones-reserva.repository");
      await responder(res, repositorio);
    } catch (error) {
      if (repositorio && error instanceof repositorio.ErrorOperacionReserva) {
        res.status(error.status).json({ codigo: error.codigo, mensaje: error.message, detalle: {} });
      } else if (error instanceof ConnectionError || error instanceof TimeoutError) {
        res.status(503).json({ codigo: "servicio_no_disponible", mensaje: "Persistencia no disponible.", detalle: {} });
      } else {
        next(error);
      }
    }
  };
}

function datosValidados<T>(res: Response, origen: "body" | "params"): T {
  const datos = res.locals.validated?.[origen];
  if (datos === undefined) throw new Error("No se encontraron los datos validados de la operación.");
  return datos as T;
}

export const confirmar = operacion(async (res, repositorio) => {
  const resultado = await repositorio.confirmarReservaInterna(datosValidados<ConfirmarReservaInput>(res, "body"));
  res.status(resultado.nueva ? 201 : 200).json(serializarReserva(resultado.reserva));
});

export const consultar = operacion(async (res, repositorio) => {
  const { idOperacion } = datosValidados<{ idOperacion: string }>(res, "params");
  const reserva = await repositorio.buscarConfirmacion(idOperacion);
  if (!reserva) {
    throw new repositorio.ErrorOperacionReserva(404, "operacion_no_encontrada", "La operación no existe.");
  }
  res.status(200).json(serializarReserva(reserva));
});

export const cancelar = operacion(async (res, repositorio) => {
  const resultado = await repositorio.cancelarReservaInterna(
    datosValidados<{ id: string }>(res, "params").id, datosValidados<CancelarReservaInput>(res, "body")
  );
  res.status(200).json({ ...serializarReserva(resultado.reserva), cuposDescontados: resultado.cuposDescontados });
});
