import { randomUUID } from "node:crypto";
import { DataTypes, UniqueConstraintError, type Model, type Transaction } from "sequelize";
import { sequelize } from "../config/database";
import { Reserva } from "../models/Reserva";
import type { ConfirmarReservaInput, CancelarReservaInput } from "../validators/reserva.validators";

interface Operacion {
  id: string;
  reserva_id: string;
  tipo: "confirmacion" | "cancelacion";
  datos: Record<string, unknown>;
}

const OperacionReserva = sequelize.define<Model<Operacion, Operacion>>("OperacionReserva", {
  id: { type: DataTypes.UUID, primaryKey: true },
  reserva_id: { type: DataTypes.STRING, allowNull: false },
  tipo: { type: DataTypes.STRING(20), allowNull: false },
  datos: { type: DataTypes.JSONB, allowNull: false }
}, { tableName: "operaciones_reserva", timestamps: false });

export class ErrorOperacionReserva extends Error {
  constructor(readonly status: 404 | 409, readonly codigo: string, mensaje: string) {
    super(mensaje);
  }
}

async function aplicarOperacion(
  id: string,
  tipo: Operacion["tipo"],
  datos: Operacion["datos"],
  aplicar: (transaction: Transaction) => Promise<InstanceType<typeof Reserva>>
) {
  return sequelize.transaction(async (transaction) => {
    // Serializa el UUID incluso mientras no exista una fila de operación.
    await sequelize.query("SELECT pg_advisory_xact_lock(hashtextextended($id, 0))", {
      bind: { id }, transaction
    });
    const existente = await OperacionReserva.findByPk(id, { transaction });
    if (existente) {
      const original = existente.get({ plain: true });
      const coincide = Object.keys(datos).every((clave) => datos[clave] === original.datos[clave]);
      if (original.tipo !== tipo || !coincide) {
        throw new ErrorOperacionReserva(409, "conflicto_idempotencia", "El UUID ya identifica otra operación.");
      }
      const reserva = await Reserva.findByPk(original.reserva_id, { transaction, rejectOnEmpty: true });
      return { nueva: false, reserva };
    }

    const reserva = await aplicar(transaction);
    await OperacionReserva.create({ id, tipo, datos, reserva_id: reserva.getDataValue("id") }, { transaction });
    return { nueva: true, reserva };
  });
}

export async function confirmarReservaInterna({ idOperacion, ...datos }: ConfirmarReservaInput) {
  try {
    return await aplicarOperacion(idOperacion, "confirmacion", datos, (transaction) =>
      Reserva.create({ ...datos, id: randomUUID(), estado: "confirmada" }, { transaction }));
  } catch (error) {
    if (error instanceof UniqueConstraintError &&
      (error.parent as { constraint?: string }).constraint === "reservas_activas_ruta_pasajero") {
      throw new ErrorOperacionReserva(409, "reserva_activa_duplicada", "Ya existe una reserva activa para el pasajero y la ruta.");
    }
    throw error;
  }
}

export async function buscarConfirmacion(idOperacion: string) {
  const operacion = await OperacionReserva.findByPk(idOperacion);
  if (operacion?.getDataValue("tipo") !== "confirmacion") return null;
  return Reserva.findByPk(operacion.getDataValue("reserva_id"));
}

export async function cancelarReservaInterna(reservaId: string, { idOperacion, penalizacion }: CancelarReservaInput) {
  const resultado = await aplicarOperacion(idOperacion, "cancelacion", { reservaId, penalizacion }, async (transaction) => {
    const reserva = await Reserva.findByPk(reservaId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!reserva) throw new ErrorOperacionReserva(404, "recurso_no_encontrado", "La reserva no existe.");
    const estado = reserva.getDataValue("estado");
    if (estado !== "pendiente" && estado !== "confirmada") {
      throw new ErrorOperacionReserva(409, "estado_reserva_invalido", "La reserva no puede cancelarse.");
    }
    return reserva.update({ estado: "cancelada", penalizacion }, { transaction });
  });
  const confirmacion = await OperacionReserva.findOne({
    where: { reserva_id: reservaId, tipo: "confirmacion" }
  });
  // Una promoción mediante el PATCH público no registra un descuento en Rutas.
  return { ...resultado, cuposDescontados: confirmacion ? resultado.reserva.getDataValue("cupos") : 0 };
}
