const semilla = require("../migrations/20261201000000-seed-reservas");

describe("Semilla de reservas", () => {
  test("inserta diez reservas en estados variados", async () => {
    const queryInterface = { bulkInsert: jest.fn(async () => undefined) };

    await semilla.up(queryInterface);

    const [tabla, filas] = queryInterface.bulkInsert.mock.calls[0];
    expect(tabla).toBe("reservas");
    expect(filas).toHaveLength(10);
    expect(new Set(filas.map(({ id }) => id)).size).toBe(10);
    expect(new Set(filas.map(({ estado }) => estado))).toEqual(
      new Set(["pendiente", "confirmada", "cancelada", "completada"])
    );
    for (const fila of filas) {
      expect(fila.conductor_id).toMatch(/^usr-\d+$/);
      expect(fila.pasajero_id).toMatch(/^usr-\d+$/);
      expect(fila.costo).toBeGreaterThanOrEqual(0);
    }
  });

  test("revierte únicamente las diez reservas semilla", async () => {
    const queryInterface = { bulkDelete: jest.fn(async () => undefined) };

    await semilla.down(queryInterface);

    expect(queryInterface.bulkDelete).toHaveBeenCalledWith(
      "reservas",
      { id: expect.arrayContaining(["res-0001", "res-0010"]) }
    );
  });
});
