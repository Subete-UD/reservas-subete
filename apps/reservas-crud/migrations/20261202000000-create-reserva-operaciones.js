"use strict";
const { DataTypes } = require("sequelize");
module.exports = {
  async up(qi) {
    await qi.createTable("reserva_operaciones", {
      id_operacion: { type: DataTypes.UUID, primaryKey: true },
      reserva_id: { type: DataTypes.STRING, allowNull: false, references: { model: "reservas", key: "id" } },
      tipo: { type: DataTypes.STRING, allowNull: false },
      datos: { type: DataTypes.JSONB, allowNull: false },
      creado_en: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
    });
    await qi.addIndex("reserva_operaciones", ["reserva_id", "tipo"], { unique: true, name: "reserva_operacion_tipo_unico" });
  },
  async down(qi) { await qi.dropTable("reserva_operaciones"); }
};
