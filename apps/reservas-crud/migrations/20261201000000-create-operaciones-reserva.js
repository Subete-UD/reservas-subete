"use strict";

const { DataTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.createTable("operaciones_reserva", {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
      reserva_id: {
        type: DataTypes.STRING,
        allowNull: false,
        references: { model: "reservas", key: "id" },
        onDelete: "CASCADE"
      },
      tipo: { type: DataTypes.STRING(20), allowNull: false },
      datos: { type: DataTypes.JSONB, allowNull: false }
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("operaciones_reserva");
  }
};
