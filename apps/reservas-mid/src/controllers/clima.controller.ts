import type { RequestHandler } from "express";
import { GatewayError } from "../clients/gateway.client";
import { reservaIdSchema } from "../clients/reservas-crud.client";
import type { ConsultaClima } from "../services/clima.service";

export function crearControladorClima(consultarClima: ConsultaClima): RequestHandler {
  return async (req, res) => {
    const id = reservaIdSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ codigo: "solicitud_invalida", mensaje: "El identificador de reserva no es válido." });
      return;
    }

    try {
      res.status(200).json(await consultarClima(id.data));
    } catch (error) {
      if (error instanceof GatewayError) {
        if (error.stage === "request" && error.status === 404) {
          res.status(404).json({
            codigo: error.codigo ?? "recurso_no_encontrado",
            mensaje: error.mensaje ?? "No se encontró la reserva o su ruta.",
            detalle: error.detalle
          });
          return;
        }
        if (error.kind === "incompatible") {
          res.status(502).json({
            codigo: "respuesta_dependencia_incompatible",
            mensaje: "La dependencia devolvió una respuesta incompatible."
          });
          return;
        }
        res.status(503).json({
          codigo: "servicio_no_disponible",
          mensaje: "No fue posible consultar la reserva o su ruta."
        });
        return;
      }
      res.status(500).json({ codigo: "error_interno", mensaje: "Ocurrió un error interno en el servicio." });
    }
  };
}
