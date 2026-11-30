import type { ActualizacionCupos, Ruta } from "../clients/rutas.client";
import type { PuntajeReputacion } from "../clients/reputacion.client";
import { crearClienteReservasCrudSimulado } from "../clients/reservas-crud.simulado";
import { ErrorNegocio } from "../errors/errores";
import {
  crearServiciosReservas,
  type ClienteReputacionServicio,
  type ClienteRutasServicio,
  type ServiciosReservas
} from "../services/reservas.service";

function crearRutaSimulada(rutaId: string): Ruta {
  return {
    id: rutaId,
    conductorId: "cond-simulado",
    origen: {
      nombre: "Origen simulado",
      punto: { type: "Point", coordinates: [-74.07, 4.6] }
    },
    destino: {
      nombre: "Destino simulado",
      punto: { type: "Point", coordinates: [-74.07, 4.65] }
    },
    trazado: {
      type: "LineString",
      coordinates: [[-74.07, 4.6], [-74.07, 4.65]]
    },
    salida: new Date(Date.now() + 86_400_000).toISOString(),
    cuposTotales: 6,
    cuposDisponibles: 6,
    precioTotal: 12_000,
    estado: "abierta"
  };
}

export function crearServiciosReservasSimulados(
  opciones: {
    ahora?: () => Date;
    minutosCancelacionTardia?: number;
  } = {}
): ServiciosReservas {
  const rutasSimuladas = new Map<string, Ruta>();

  async function obtenerRuta(rutaId: string): Promise<Ruta> {
    let ruta = rutasSimuladas.get(rutaId);
    if (!ruta) {
      ruta = crearRutaSimulada(rutaId);
      rutasSimuladas.set(rutaId, ruta);
    }
    return { ...ruta };
  }

  const rutas: ClienteRutasServicio = {
    obtenerRuta,

    async actualizarCupos(rutaId: string, delta: number): Promise<ActualizacionCupos> {
      if (delta !== -1 && delta !== 1) {
        throw new ErrorNegocio(503, "delta_no_soportado", "El simulador solo admite deltas de un cupo.");
      }
      const ruta = await obtenerRuta(rutaId);
      const cuposDisponibles = ruta.cuposDisponibles + delta;
      if (cuposDisponibles < 0 || cuposDisponibles > ruta.cuposTotales) {
        throw new ErrorNegocio(409, "cupos_no_disponibles", "No hay cupos disponibles en la ruta.");
      }
      const estado = cuposDisponibles === 0 ? "llena" : "abierta";
      const actualizada: Ruta = { ...ruta, cuposDisponibles, estado };
      rutasSimuladas.set(rutaId, actualizada);
      return { cuposDisponibles, estado };
    }
  };

  const reputacion: ClienteReputacionServicio = {
    async obtenerPuntaje(): Promise<PuntajeReputacion> {
      return {
        puntaje: 4.5,
        insignia: "confiable",
        viajesCompletados: 10,
        tasaCancelacion: 0.1,
        totalCalificaciones: 10
      };
    }
  };

  return crearServiciosReservas({
    rutas,
    reputacion,
    reservasCrud: crearClienteReservasCrudSimulado(),
    ahora: opciones.ahora,
    minutosCancelacionTardia: opciones.minutosCancelacionTardia
  });
}
