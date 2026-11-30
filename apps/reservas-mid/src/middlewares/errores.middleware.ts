import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { GatewayError } from "../clients/gateway.client";
import { ErrorNegocio } from "../errors/errores";
import { CODIGO_SOLICITUD_INVALIDA, formatearErroresZod } from "../validators/reserva.validators";

function responderGatewayError(error: GatewayError, res: Response): void {
  const codigos: Record<number, string> = {
    404: "recurso_no_encontrado",
    409: "conflicto_dependencia",
    502: "respuesta_dependencia_incompatible",
    503: "servicio_no_disponible"
  };
  const mensajes: Record<number, string> = {
    404: "No se encontró el recurso solicitado en una dependencia.",
    409: "La dependencia rechazó la operación.",
    502: "La dependencia devolvió una respuesta incompatible.",
    503: "Una dependencia no está disponible."
  };

  const codigo = error.codigo ?? codigos[error.status] ?? "error_dependencia";
  const mensaje = error.mensaje ?? mensajes[error.status] ?? "La dependencia no pudo completar la operación.";
  res.status(error.status).json({ codigo, mensaje, detalle: error.detalle ?? {} });
}

export function manejadorErrores(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ErrorNegocio) {
    res.status(error.status).json({
      codigo: error.codigo,
      mensaje: error.message,
      detalle: error.detalle
    });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      codigo: CODIGO_SOLICITUD_INVALIDA,
      mensaje: "La solicitud contiene datos inválidos.",
      detalle: { origen: "body", errores: formatearErroresZod(error) }
    });
    return;
  }

  if (error instanceof GatewayError) {
    responderGatewayError(error, res);
    return;
  }

  const err = error as { type?: unknown; status?: unknown; name?: string; code?: unknown };
  const esErrorBodyParser =
    typeof err?.type === "string" &&
    typeof err?.status === "number" &&
    err.status >= 400 &&
    err.status < 500;
  if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large" || esErrorBodyParser) {
    res.status(400).json({
      codigo: CODIGO_SOLICITUD_INVALIDA,
      mensaje: "La solicitud contiene datos inválidos.",
      detalle: {
        origen: "body",
        errores: [{ campo: "body", motivo: "JSON inválido o cuerpo no procesable." }]
      }
    });
    return;
  }

  const codigo = typeof err?.code === "string" ? err.code : undefined;
  console.error("Error no controlado en reservas-mid", {
    nombre: err?.name ?? "Error",
    ...(codigo === undefined ? {} : { code: codigo })
  });

  res.status(500).json({
    codigo: "error_interno",
    mensaje: "Ocurrió un error interno en el servicio.",
    detalle: {}
  });
}
