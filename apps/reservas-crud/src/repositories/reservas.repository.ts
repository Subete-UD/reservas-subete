import type { Order } from "sequelize";
import { Reserva, type ReservaCreationAttributes } from "../models/Reserva";
import type { EstadoReserva } from "../models/estados";
import type { ListarReservasQueryInput } from "../validators/reserva.validators";

type FilaReserva = InstanceType<typeof Reserva>;

export interface ResultadoListarReservas {
  rows: FilaReserva[];
  total: number;
}

const ORDEN_RESERVAS: Order = [
  ["creado_en", "DESC"],
  ["id", "ASC"]
];

export function construirWhereReservas(consulta: ListarReservasQueryInput): Record<string, unknown> {
  const where: Record<string, unknown> = {};

  if (consulta.usuarioId !== undefined) {
    where.pasajero_id = consulta.usuarioId;
  }
  if (consulta.rutaId !== undefined) {
    where.ruta_id = consulta.rutaId;
  }
  if (consulta.estado !== undefined) {
    where.estado = consulta.estado;
  }
  if (consulta.activa === true) {
    where.estado = ["pendiente", "confirmada"];
  }

  return where;
}

export async function consultarReservas(consulta: ListarReservasQueryInput): Promise<ResultadoListarReservas> {
  const { rows, count } = await Reserva.findAndCountAll({
    where: construirWhereReservas(consulta),
    limit: consulta.limit,
    offset: (consulta.page - 1) * consulta.limit,
    order: ORDEN_RESERVAS
  });

  return { rows, total: count };
}

export async function consultarReservaPorId(id: string): Promise<FilaReserva | null> {
  return Reserva.findByPk(id);
}

export async function crearReserva(atributos: ReservaCreationAttributes): Promise<FilaReserva> {
  return Reserva.create({ ...atributos, estado: "pendiente" });
}

export async function actualizarEstadoReserva(id: string, anterior: EstadoReserva, estado: EstadoReserva): Promise<FilaReserva | null> {
  const [, [reserva]] = await Reserva.update({ estado }, {
    where: { id, estado: anterior },
    returning: true
  });
  return reserva ?? null;
}

export async function eliminarReservaPendiente(id: string): Promise<number> {
  return Reserva.destroy({ where: { id, estado: "pendiente" } });
}
