import type { Order } from "sequelize";
import { randomUUID } from "node:crypto";
import { sequelize } from "../config/database";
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

export async function confirmarReservaInterna(input: any) {
  return sequelize.transaction(async (t) => {
    const [ops] = await sequelize.query("SELECT id_operacion, reserva_id, datos FROM reserva_operaciones WHERE id_operacion = :id FOR UPDATE", { replacements: { id: input.idOperacion }, transaction: t });
    const dato = { ruta_id: input.ruta_id, pasajero_id: input.pasajero_id, conductor_id: input.conductor_id, cupos: input.cupos, abordaje: input.abordaje, descenso: input.descenso, costo: Number(redondearMontoHalfUp(input.costo)) };
    if ((ops as any[]).length) { if (JSON.stringify((ops as any[])[0].datos) !== JSON.stringify(dato)) throw Object.assign(new Error(), { code: "conflicto_idempotencia" }); return { reserva: await consultarReservaPorId((ops as any[])[0].reserva_id), creada: false }; }
    const id = randomUUID();
    await Reserva.create({ id, ...dato, estado: "confirmada" }, { transaction: t });
    await sequelize.query("INSERT INTO reserva_operaciones (id_operacion,reserva_id,tipo,datos) VALUES (:op,:id,'confirmacion',CAST(:datos AS jsonb))", { replacements: { op: input.idOperacion, id, datos: JSON.stringify(dato) }, transaction: t });
    return { reserva: await consultarReservaPorId(id), creada: true };
  });
}

export async function consultarOperacionInterna(id: string) {
  const [rows] = await sequelize.query("SELECT reserva_id FROM reserva_operaciones WHERE id_operacion = :id", { replacements: { id } });
  return (rows as any[])[0] ? consultarReservaPorId((rows as any[])[0].reserva_id) : null;
}

export async function cancelarReservaInterna(id: string, input: any) {
  return sequelize.transaction(async (t) => {
    const reserva = await Reserva.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!reserva) return null;
    const dato = { reserva_id: id, penalizacion: Number(redondearMontoHalfUp(input.penalizacion)) };
    const [ops] = await sequelize.query("SELECT datos FROM reserva_operaciones WHERE id_operacion = :op FOR UPDATE", { replacements: { op: input.idOperacion }, transaction: t });
    if ((ops as any[]).length) { if (JSON.stringify((ops as any[])[0].datos) !== JSON.stringify(dato)) throw Object.assign(new Error(), { code: "conflicto_idempotencia" }); return reserva; }
    if ((reserva.get("estado") as string) === "cancelada") throw Object.assign(new Error(), { code: "reserva_ya_cancelada" });
    await reserva.update({ estado: "cancelada", penalizacion: dato.penalizacion }, { transaction: t });
    await sequelize.query("INSERT INTO reserva_operaciones (id_operacion,reserva_id,tipo,datos) VALUES (:op,:id,'cancelacion',CAST(:datos AS jsonb))", { replacements: { op: input.idOperacion, id, datos: JSON.stringify(dato) }, transaction: t });
    return reserva;
  });
}
