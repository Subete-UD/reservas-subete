"use strict";

const { DataTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    const [[resultado]] = await queryInterface.sequelize.query(
      'SELECT COUNT(*)::integer AS total FROM "reservas";'
    );
    if (resultado.total > 0) {
      throw new Error("No se puede agregar conductor_id sin migrar las reservas existentes.");
    }

    await queryInterface.addColumn("reservas", "conductor_id", {
      type: DataTypes.STRING,
      allowNull: false
    });
    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX "reservas_activas_ruta_pasajero" ON "reservas" ("ruta_id", "pasajero_id") WHERE "estado" IN (\'pendiente\', \'confirmada\');'
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS "reservas_activas_ruta_pasajero";');
    await queryInterface.removeColumn("reservas", "conductor_id");
  }
};
