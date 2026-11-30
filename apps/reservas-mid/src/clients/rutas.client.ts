import { z } from "zod";
import { isoDateTimeWithOffset } from "../validation/iso-datetime";
import { parseGatewayResponse, resourceId, type GatewayTransport } from "./gateway-resource";

const coordenadas = z.tuple([
  z.number().finite().min(-180).max(180),
  z.number().finite().min(-90).max(90)
]);
const lugar = z.object({
  nombre: z.string().min(1),
  punto: z.object({
    type: z.literal("Point"),
    coordinates: coordenadas
  })
});
const estadoRuta = z.enum(["abierta", "llena", "cerrada"]);
const cuposDisponibles = z.number().int().min(0).max(6);

// Esquema contrastado con api/rutas-crud.openapi.yaml del Grupo A.
const rutaSchema = z.object({
  id: resourceId,
  conductorId: resourceId,
  origen: lugar,
  destino: lugar,
  trazado: z.object({
    type: z.literal("LineString"),
    coordinates: z.array(coordenadas).min(2)
  }),
  salida: isoDateTimeWithOffset,
  cuposTotales: z.number().int().min(1).max(6),
  cuposDisponibles,
  precioTotal: z.number().int().nonnegative(),
  estado: estadoRuta
}).refine((ruta) => ruta.cuposDisponibles <= ruta.cuposTotales, {
  path: ["cuposDisponibles"],
  error: "Los cupos disponibles superan los cupos totales."
});

const deltaSchema = z.number().int().min(-6).max(6).refine((delta) => delta !== 0);

export type Ruta = z.infer<typeof rutaSchema>;
export type ActualizacionCupos = Pick<Ruta, "cuposDisponibles" | "estado">;

export function createRutasClient(gateway: GatewayTransport) {
  return {
    async obtenerRuta(rutaId: string): Promise<Ruta> {
      const id = encodeURIComponent(resourceId.parse(rutaId));
      const response = await gateway.request({ method: "GET", path: `/rutas/${id}` });
      return parseGatewayResponse(rutaSchema, response);
    },

    async actualizarCupos(rutaId: string, delta: number): Promise<ActualizacionCupos> {
      const id = encodeURIComponent(resourceId.parse(rutaId));
      const data = { delta: deltaSchema.parse(delta) };
      const response = await gateway.request({ method: "PATCH", path: `/rutas/${id}/cupos`, data });
      const { cuposDisponibles, estado } = parseGatewayResponse(rutaSchema, response);
      return { cuposDisponibles, estado };
    }
  };
}
