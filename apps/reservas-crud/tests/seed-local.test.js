const { destinoSemilla, validarDestinoDesarrollo } = require("../scripts/seed-local.cjs");

describe("semilla local", () => {
  test("usa la base de pruebas por defecto", () => {
    expect(destinoSemilla([])).toBe("test");
  });

  test("permite seleccionar desarrollo explícitamente", () => {
    expect(destinoSemilla(["--target=development"])).toBe("development");
  });

  test("rechaza opciones no reconocidas", () => {
    expect(() => destinoSemilla(["--target=production"])).toThrow("Uso:");
  });

  test("permite únicamente la base reservas en un host local", () => {
    expect(() => validarDestinoDesarrollo({
      database: "reservas",
      url: "postgresql://reservas:clave@postgres:5432/reservas"
    })).not.toThrow();
  });

  test("rechaza bases distintas de reservas", () => {
    expect(() => validarDestinoDesarrollo({
      database: "reservas_test",
      host: "postgres"
    })).toThrow('solo permite la base local "reservas"');
  });

  test("rechaza hosts remotos aunque la base se llame reservas", () => {
    expect(() => validarDestinoDesarrollo({
      database: "reservas",
      url: "postgresql://reservas:clave@database.example.com:5432/reservas"
    })).toThrow("no permite el host");
  });
});
