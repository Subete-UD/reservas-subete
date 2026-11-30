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
      const reserva: Reserva = {
        id: `res-simulada-${consecutivo}`,
        ...datos,
        estado: "confirmada",
        penalizacion: 0
      };
      consecutivo += 1;
      reservas.set(reserva.id, reserva);
      return reserva;
    },

    async buscarPorId(id) {
      const reserva = reservas.get(id);
      return reserva ? { ...reserva } : undefined;
    },

    async cancelarReserva(id, penalizacion) {
      const reserva = reservas.get(id);
      if (!reserva) {
        throw new ErrorNegocio(404, "reserva_no_encontrada", "No se encontró la reserva solicitada.");
      }
      if (reserva.estado === "cancelada" || reserva.estado === "completada") {
        throw new ErrorNegocio(409, "estado_reserva_invalido", "La reserva no puede cancelarse.");
      }

      const cancelada: Reserva = { ...reserva, estado: "cancelada", penalizacion };
      reservas.set(id, cancelada);
      return cancelada;
    }
  };
}
