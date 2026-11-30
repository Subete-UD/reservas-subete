import type { Order } from "sequelize";
import { redondearMontoHalfUp, Reserva, type ReservaCreationAttributes } from "../models/Reserva";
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

export function construirWhereReservas(consulta: ListarReservasQueryInput): Record<string, string> {
  const where: Record<string, string> = {};

  if (consulta.usuarioId !== undefined) {
    where.pasajero_id = consulta.usuarioId;
  }
  if (consulta.rutaId !== undefined) {
    where.ruta_id = consulta.rutaId;
  }
  if (consulta.estado !== undefined) {
    where.estado = consulta.estado;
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
  return Reserva.create({
    ...atributos,
    costo: Number(redondearMontoHalfUp(atributos.costo)),
    ...(atributos.penalizacion === undefined ? {} : { penalizacion: Number(redondearMontoHalfUp(atributos.penalizacion)) }),
    estado: "pendiente"
  });
}

export async function actualizarEstadoReserva(id: string, estado: EstadoReserva): Promise<FilaReserva | null> {
  const reserva = await Reserva.findByPk(id);
  if (reserva === null) return null;
  return reserva.update({ estado });
}

export async function eliminarReservaPendiente(id: string): Promise<number> {
  return Reserva.destroy({ where: { id, estado: "pendiente" } });
}
