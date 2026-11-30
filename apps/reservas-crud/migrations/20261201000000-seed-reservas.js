"use strict";

const reservas = [
  ["res-0001", "ruta-0001", "usr-12", "usr-01", 1, "Universidad", "Chapinero", 4000, "pendiente", 0],
  ["res-0002", "ruta-0002", "usr-13", "usr-02", 1, "Portal Norte", "Universidad", 4500, "confirmada", 0],
  ["res-0003", "ruta-0003", "usr-14", "usr-03", 1, "Suba", "Universidad", 3500, "completada", 0],
  ["res-0004", "ruta-0004", "usr-15", "usr-04", 1, "Engativa", "Universidad", 3000, "cancelada", 500],
  ["res-0005", "ruta-0005", "usr-16", "usr-05", 2, "Kennedy", "Universidad", 5200, "pendiente", 0],
  ["res-0006", "ruta-0006", "usr-17", "usr-06", 1, "Bosa", "Universidad", 4800, "confirmada", 0],
  ["res-0007", "ruta-0008", "usr-18", "usr-08", 1, "Fontibon", "Universidad", 3900, "completada", 0],
  ["res-0008", "ruta-0009", "usr-19", "usr-09", 1, "Teusaquillo", "Universidad", 2800, "cancelada", 300],
  ["res-0009", "ruta-0010", "usr-20", "usr-10", 3, "Usme", "Universidad", 6000, "pendiente", 0],
  ["res-0010", "ruta-0011", "usr-21", "usr-11", 1, "Ciudad Bolivar", "Universidad", 4300, "confirmada", 0]
].map(([id, ruta_id, pasajero_id, conductor_id, cupos, abordaje, descenso, costo, estado, penalizacion]) => ({
  id,
  ruta_id,
  pasajero_id,
  conductor_id,
  cupos,
  abordaje,
  descenso,
  costo,
  estado,
  penalizacion,
  creado_en: new Date("2026-01-01T12:00:00.000Z"),
  actualizado_en: new Date("2026-01-01T12:00:00.000Z")
}));

module.exports = {
  async up(queryInterface) {
    await queryInterface.bulkInsert("reservas", reservas);
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete("reservas", {
      id: reservas.map(({ id }) => id)
    });
  }
};
