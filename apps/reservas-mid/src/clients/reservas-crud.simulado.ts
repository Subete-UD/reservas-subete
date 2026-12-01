import { ErrorNegocio } from "../errors/errores";
import type {
  ClienteReservasCrud,
  DatosCrearReserva,
  Reserva
} from "../services/reservas.service";

export function crearClienteReservasCrudSimulado(
  reservasIniciales: Reserva[] = []
): ClienteReservasCrud {
  const reservas = new Map<string, Reserva>();
  const operaciones = new Map<string, string>();
  for (const reserva of reservasIniciales) {
    reservas.set(reserva.id, { ...reserva });
  }
  let consecutivo = 1;

  return {
    async listarActivas(filtros) {
      return [...reservas.values()].filter((reserva) =>
        reserva.pasajero_id === filtros.usuarioId &&
        reserva.ruta_id === filtros.rutaId &&
        (reserva.estado === "pendiente" || reserva.estado === "confirmada")
      );
    },

    async crearReserva(datos: DatosCrearReserva) {
      const fecha = new Date().toISOString();
      const reserva: Reserva = {
        id: `res-simulada-${consecutivo}`,
        ...datos,
        estado: "confirmada",
        penalizacion: 0,
        creado_en: fecha,
        actualizado_en: fecha
      };
      consecutivo += 1;
      reservas.set(reserva.id, reserva);
      operaciones.set(reserva.id, datos.idOperacion);
      return reserva;
    },

    async buscarPorId(id) {
      const reserva = reservas.get(id);
      return reserva ? { ...reserva } : undefined;
    },

    async consultarOperacion(idOperacion) {
      for (const [reservaId, operacion] of operaciones) {
        if (operacion === idOperacion) {
          const reserva = reservas.get(reservaId);
          return reserva ? { ...reserva } : undefined;
        }
      }
      return undefined;
    },

    async cancelarReserva(id, penalizacion, idOperacion) {
      const reserva = reservas.get(id);
      if (!reserva) {
        throw new ErrorNegocio(404, "reserva_no_encontrada", "No se encontró la reserva solicitada.");
      }
      if (reserva.estado === "cancelada" || reserva.estado === "completada") {
        throw new ErrorNegocio(409, "estado_reserva_invalido", "La reserva no puede cancelarse.");
      }

      const cancelada: Reserva = { ...reserva, estado: "cancelada", penalizacion, actualizado_en: new Date().toISOString() };
      reservas.set(id, cancelada);
      operaciones.set(id, idOperacion);
      return cancelada;
    }
  };
}
