const fs = require("node:fs");
const path = require("node:path");

describe("DG15 — simulación de integración PostgreSQL/Docker", () => {
  test("Compose define PostgreSQL 16, CRUD y healthchecks", () => {
    const compose = fs.readFileSync(path.resolve(__dirname, "../../../docker-compose.yml"), "utf8");
    expect(compose).toMatch(/image:\s*postgres:16/);
    expect(compose).toMatch(/reservas-crud:/);
    expect(compose).toMatch(/condition:\s*service_healthy/);
    expect(compose).toMatch(/healthcheck:/);
  });

  test("las migraciones principales existen y mantienen el campo conductor obligatorio", () => {
    const dir = path.resolve(__dirname, "../migrations");
    const nombres = fs.readdirSync(dir).sort();
    expect(nombres).toContain("20261126000000-create-reservas.js");
    expect(nombres).toContain("20261130000000-add-conductor-id.js");
    const migracion = fs.readFileSync(path.join(dir, "20261130000000-add-conductor-id.js"), "utf8");
    expect(migracion).toMatch(/conductor_id/);
    expect(migracion).toMatch(/allowNull:\s*false/);
  });

  test("el contrato de errores conserva codigo, mensaje y detalle", () => {
    const controlador = fs.readFileSync(path.resolve(__dirname, "../src/controllers/reservas.controller.ts"), "utf8");
    expect(controlador).toMatch(/codigo:/);
    expect(controlador).toMatch(/mensaje:/);
    expect(controlador).toMatch(/detalle:/);
  });
});
