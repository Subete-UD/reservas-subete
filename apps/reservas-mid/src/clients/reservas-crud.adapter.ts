import { randomUUID } from "node:crypto";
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

function centavos(valor: number): number {
  return Math.round(valor * 100);
}

function conflictoIdempotencia(idOperacion: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    "conflicto_idempotencia",
    "La operación ya existe con datos distintos.",
    { idOperacion }
  );
}

function verificarConfirmacion(reserva: ReservaCrud, datos: DatosCrearReserva): void {
  const coincide =
    reserva.ruta_id === datos.ruta_id &&
    reserva.pasajero_id === datos.pasajero_id &&
    reserva.conductor_id === datos.conductor_id &&
    reserva.cupos === datos.cupos &&
    reserva.abordaje === datos.abordaje &&
    reserva.descenso === datos.descenso &&
    centavos(reserva.costo) === centavos(datos.costo);

  if (!coincide) {
    throw conflictoIdempotencia(datos.idOperacion);
  }
}

function verificarCancelacion(
  reserva: ReservaCrud,
  id: string,
  penalizacion: number,
  idOperacion: string
): void {
  if (reserva.id !== id || centavos(reserva.penalizacion) !== centavos(penalizacion)) {
    throw conflictoIdempotencia(idOperacion);
  }
}

function esAmbiguo(error: unknown): boolean {
  if (!(error instanceof GatewayError)) return false;
  return error.status === 503 ||
    error.kind === "transport" ||
    error.kind === "timeout" ||
    error.kind === "incompatible";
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
    verificar: (reserva: ReservaCrud) => void,
    estadoEsperado?: EstadoReserva
  ): Promise<Reserva> {
    let actual: ReservaCrud;
    try {
      actual = await cliente.consultarOperacion(idOperacion);
    } catch (error) {
      throw lanzarPendiente(idOperacion, error);
    }

    if (estadoEsperado && actual.estado !== estadoEsperado) {
      throw lanzarPendiente(idOperacion, new Error("estado_no_confirmado"));
    }

    verificar(actual);
    return aReservaInterna(actual, idOperacion);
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
        verificarConfirmacion(reserva, datos);
        return aReservaInterna(reserva, datos.idOperacion);
      } catch (error) {
        if (!esAmbiguo(error)) throw error;
        return reconciliar(
          datos.idOperacion,
          (actual) => verificarConfirmacion(actual, datos)
        );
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
        verificarCancelacion(cancelada, id, penalizacion, idOperacion);
        return aReservaInterna(cancelada, idOperacion);
      } catch (error) {
        if (!esAmbiguo(error)) throw error;
        return reconciliar(
          idOperacion,
          (actual) => verificarCancelacion(actual, id, penalizacion, idOperacion),
          "cancelada"
        );
      }
    }
  };
}
