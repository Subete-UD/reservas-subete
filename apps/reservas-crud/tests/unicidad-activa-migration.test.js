const migracion = require("../migrations/20261130000000-add-conductor-id");

function queryInterfaceFalso(total = 0) {
  return {
    addColumn: jest.fn(async () => undefined),
    removeColumn: jest.fn(async () => undefined),
    sequelize: {
      query: jest.fn(async () => [[{ total }]])
    }
  };
}

describe("Migración de unicidad de reservas activas", () => {
  test("agrega conductor_id y un índice parcial pendiente/confirmada", async () => {
    const queryInterface = queryInterfaceFalso();

    await migracion.up(queryInterface);

    expect(queryInterface.addColumn).toHaveBeenCalledWith("reservas", "conductor_id", expect.objectContaining({ allowNull: false }));
    expect(queryInterface.sequelize.query).toHaveBeenLastCalledWith(
      expect.stringContaining("CREATE UNIQUE INDEX \"reservas_activas_ruta_pasajero\"")
    );
    expect(queryInterface.sequelize.query.mock.calls.at(-1)[0]).toContain("'pendiente', 'confirmada'");
  });

  test("detiene la migración si ya existen reservas sin conductor asignado", async () => {
    const queryInterface = queryInterfaceFalso(1);

    await expect(migracion.up(queryInterface)).rejects.toThrow("migrar las reservas existentes");
    expect(queryInterface.addColumn).not.toHaveBeenCalled();
  });
});
