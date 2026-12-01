import { z } from "zod";
import { createGatewayClientFromEnv, GatewayError } from "./gateway.client";
import { parseGatewayResponse, resourceId } from "./gateway-resource";

type ReservasTransport = Pick<ReturnType<typeof createGatewayClientFromEnv>, "requestWithStatus">;

export const reservaIdSchema = resourceId.refine((id) => id.length <= 100 && !/\s/.test(id));
const punto = z.string().trim().min(1).max(200).regex(/^[^\u0000-\u001F\u007F]+$/u);
const importe = z.number().nonnegative().max(99_999_999.99).multipleOf(0.01);
const idOperacion = z.uuid();
const estado = z.enum(["pendiente", "confirmada", "cancelada", "completada"]);

const datosReserva = z.object({
  ruta_id: reservaIdSchema,
  pasajero_id: reservaIdSchema,
  conductor_id: reservaIdSchema,
  cupos: z.number().int().min(1).max(2_147_483_647),
  abordaje: punto,
  descenso: punto,
  costo: importe
});

const confirmar = datosReserva.extend({ idOperacion }).strict();
const cancelar = z.strictObject({ idOperacion, penalizacion: importe });
const reserva = datosReserva.extend({
  id: reservaIdSchema,
  estado,
  penalizacion: importe,
  creado_en: z.iso.datetime({ offset: true }),
  actualizado_en: z.iso.datetime({ offset: true })
});
const activa = reserva.extend({ estado: z.enum(["pendiente", "confirmada"]) });
const cancelada = reserva.extend({
  estado: z.literal("cancelada"),
  cuposDescontados: z.number().int().nonnegative().optional()
}).refine((resultado) => (resultado.cuposDescontados ?? 0) <= resultado.cupos);
const paginaActivas = z.object({
  data: z.array(activa).max(1),
  pagination: z.object({
    page: z.literal(1),
    limit: z.literal(1),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative()
  })
});

export type Reserva = z.infer<typeof reserva>;
export type PaginaReservasActivas = z.infer<typeof paginaActivas>;
export type ConfirmarReserva = z.infer<typeof confirmar>;
export type CancelarReserva = z.infer<typeof cancelar>;
export type ConfirmacionReserva = { status: 200 | 201; reserva: Reserva };

function estadoIncompatible(): never {
  throw new GatewayError(502, "request", {
    codigo: "respuesta_dependencia_incompatible",
    mensaje: "La dependencia devolvió un estado incompatible."
  }, "incompatible");
}

export function createReservasCrudClient(gateway: ReservasTransport) {
  return {
    async obtenerReserva(reservaId: string): Promise<Reserva> {
      const id = encodeURIComponent(reservaIdSchema.parse(reservaId));
      const response = await gateway.requestWithStatus({ method: "GET", path: `/reservas/${id}` });
      if (response.status !== 200) estadoIncompatible();
      return parseGatewayResponse(reserva, response.data);
    },

    async consultarActivas(usuarioId: string, rutaId: string): Promise<PaginaReservasActivas> {
      const response = await gateway.requestWithStatus({
        method: "GET",
        path: "/reservas",
        params: {
          usuarioId: reservaIdSchema.parse(usuarioId),
          rutaId: reservaIdSchema.parse(rutaId),
          estado: "activa",
          page: 1,
          limit: 1
        }
      });
      if (response.status !== 200) estadoIncompatible();
      return parseGatewayResponse(paginaActivas, response.data);
    },

    async confirmarReserva(entrada: ConfirmarReserva): Promise<ConfirmacionReserva> {
      const { status, data } = await gateway.requestWithStatus({
        method: "POST", path: "/reservas/confirmadas", data: confirmar.parse(entrada)
      });
      if (status !== 200 && status !== 201) estadoIncompatible();
      const schema = status === 201 ? reserva.extend({ estado: z.literal("confirmada") }) : reserva;
      return { status, reserva: parseGatewayResponse(schema, data) };
    },

    async consultarOperacion(operacionId: string): Promise<Reserva> {
      const id = idOperacion.parse(operacionId);
      const response = await gateway.requestWithStatus({
        method: "GET", path: `/reservas/operaciones/${id}`
      });
      if (response.status !== 200) estadoIncompatible();
      return parseGatewayResponse(reserva, response.data);
    },

    async cancelarReserva(reservaId: string, entrada: CancelarReserva): Promise<z.infer<typeof cancelada>> {
      const id = encodeURIComponent(reservaIdSchema.parse(reservaId));
      const response = await gateway.requestWithStatus({
        method: "POST", path: `/reservas/${id}/cancelaciones`, data: cancelar.parse(entrada)
      });
      if (response.status !== 200) estadoIncompatible();
      return parseGatewayResponse(cancelada, response.data);
    }
  };
}
