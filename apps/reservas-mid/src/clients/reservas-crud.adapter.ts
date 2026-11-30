import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ErrorNegocio } from "../errors/errores";
import type {
  ClienteReservasCrud,
  DatosCrearReserva,
  EstadoReserva,
  Reserva
} from "../services/reservas.service";
import { GatewayError } from "./gateway.client";
import { createReservasCrudClient, type Reserva as ReservaCrud } from "./reservas-crud.client";

type ClienteCrud = ReturnType<typeof createReservasCrudClient>;

function aReservaInterna(reserva: ReservaCrud, idOperacion?: string): Reserva {
  return {
    id: reserva.id,
    ruta_id: reserva.ruta_id,
    pasajero_id: reserva.pasajero_id,
    conductor_id: reserva.conductor_id,
    cupos: reserva.cupos,
    abordaje: reserva.abordaje,
    descenso: reserva.descenso,
    costo: reserva.costo,
    estado: reserva.estado,
    penalizacion: reserva.penalizacion,
    idOperacion: idOperacion ?? randomUUID()
  };
}

function idOperacionDe(error: unknown): string | undefined {
  if (!(error instanceof GatewayError)) return undefined;
  const resultado = z.uuid().safeParse(error.detalle?.idOperacion);
  return resultado.success ? resultado.data : undefined;
}

function esAmbiguo(error: unknown): boolean {
  if (!(error instanceof GatewayError)) return false;
  return error.status === 503 ||
    error.kind === "transport" ||
    error.kind === "timeout" ||
    error.kind === "incompatible" ||
    (error.status === 409 && error.codigo === "conflicto_idempotencia");
}

function lanzarPendiente(idOperacion: string, error: unknown): never {
  if (error instanceof ErrorNegocio && error.codigo === "operacion_pendiente_conciliacion") {
    throw error;
  }
  throw new ErrorNegocio(
    503,
    "operacion_pendiente_conciliacion",
    "No fue posible confirmar el resultado de la operación.",
    { idOperacion }
  );
}

export function crearAdaptadorReservasCrud(cliente: ClienteCrud): ClienteReservasCrud {
  async function reconciliar(
    idOperacion: string,
    estadoEsperado?: EstadoReserva
  ): Promise<Reserva> {
    try {
      const actual = await cliente.consultarOperacion(idOperacion);
      if (estadoEsperado && actual.estado !== estadoEsperado) {
        throw new Error("estado_no_confirmado");
      }
      return aReservaInterna(actual, idOperacion);
    } catch (error) {
      throw lanzarPendiente(idOperacion, error);
    }
  }

  return {
    async listarActivas(filtros) {
      const pagina = await cliente.consultarActivas(filtros.usuarioId, filtros.rutaId);
      return pagina.data.map((reserva) => aReservaInterna(reserva));
    },

    async crearReserva(datos: DatosCrearReserva) {
      try {
        const { reserva } = await cliente.confirmarReserva({
          ruta_id: datos.ruta_id,
          pasajero_id: datos.pasajero_id,
          conductor_id: datos.conductor_id,
          cupos: datos.cupos,
          abordaje: datos.abordaje,
          descenso: datos.descenso,
          costo: datos.costo,
          idOperacion: datos.idOperacion
        });
        return aReservaInterna(reserva, datos.idOperacion);
      } catch (error) {
        if (!esAmbiguo(error)) throw error;
        return reconciliar(idOperacionDe(error) ?? datos.idOperacion);
      }
    },

    async buscarPorId(id) {
      try {
        return aReservaInterna(await cliente.obtenerReserva(id));
      } catch (error) {
        if (error instanceof GatewayError && error.status === 404) return undefined;
        throw error;
      }
    },

    async consultarOperacion(idOperacion) {
      try {
        return aReservaInterna(await cliente.consultarOperacion(idOperacion), idOperacion);
      } catch (error) {
        if (error instanceof GatewayError && error.status === 404) return undefined;
        throw error;
      }
    },

    async cancelarReserva(id, penalizacion, idOperacion) {
      try {
        const cancelada = await cliente.cancelarReserva(id, { idOperacion, penalizacion });
        return aReservaInterna(cancelada, idOperacion);
      } catch (error) {
        if (!esAmbiguo(error)) throw error;
        return reconciliar(idOperacionDe(error) ?? idOperacion, "cancelada");
      }
    }
  };
}
