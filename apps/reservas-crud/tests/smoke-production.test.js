const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const smoke = fs.readFileSync(path.join(__dirname, "../scripts/smoke-production.cjs"), "utf8");

async function runSmoke(mode, valid = true) {
  const queries = [];
  const fakeProcess = {
    env: {
      SMOKE_CRUD_URL: "https://crud.example.test",
      SMOKE_MID_URL: "https://mid.example.test",
      GATEWAY_INTERNAL_SECRET: "test-only",
      ...(mode === undefined ? {} : { SMOKE_DB_MODE: mode })
    }
  };
  const sequelize = {
    async query(sql) {
      queries.push(sql);
      return queries.length === 1 ? [[]] : [[{ valido: valid }]];
    },
    close: jest.fn()
  };
  const fetch = jest.fn(async (url, options) => {
    if (url.pathname === "/health") return { status: 200 };
    const header = options.headers["x-gateway-secret"];
    if (!header) return { status: 401, json: async () => ({ codigo: "cabecera_gateway_ausente" }) };
    if (header === "test-only") return { status: 200, json: async () => ({ data: [] }) };
    return { status: 403, json: async () => ({ codigo: "cabecera_gateway_invalida" }) };
  });
  const logs = { log: jest.fn(), error: jest.fn() };
  await vm.runInNewContext(smoke.replace("void main().catch", "main().catch"), {
    require: (name) => name === "../dist/config/database" ? { sequelize } : require(name),
    URL, AbortSignal, fetch, process: fakeProcess, console: logs
  });
  return { queries, fakeProcess, sequelize, fetch, logs };
}

test.each([undefined, "lectura"])("conserva los permisos de solo lectura con modo %s", async (mode) => {
  const result = await runSmoke(mode);
  const [read, privileges] = result.queries;
  expect(read).toContain("SELECT id FROM public.reservas");
  expect(privileges).toContain("NOT has_any_column_privilege(current_user, 'public.reservas', 'INSERT,UPDATE')");
  expect(privileges).toContain("NOT has_table_privilege(current_user, 'public.reservas', 'DELETE')");
  expect(privileges).not.toContain("public.operaciones_reserva");
  expect(result.fetch).toHaveBeenCalledTimes(5);
  expect(result.fakeProcess.exitCode).toBeUndefined();
  expect(result.sequelize.close).toHaveBeenCalledTimes(1);
});

test("verifica los permisos minimos de escritura sin modificar datos", async () => {
  const { queries, fakeProcess } = await runSmoke("escritura");
  const [, privileges] = queries;
  for (const permission of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
    expect(privileges).toContain("AND has_table_privilege(current_user, 'public.reservas', '" + permission + "')");
  }
  for (const permission of ["SELECT", "INSERT"]) {
    expect(privileges).toContain("AND has_table_privilege(current_user, 'public.operaciones_reserva', '" + permission + "')");
  }
  expect(privileges).toContain("NOT has_any_column_privilege(current_user, 'public.operaciones_reserva', 'UPDATE')");
  expect(privileges).toContain("NOT has_table_privilege(current_user, 'public.operaciones_reserva', 'DELETE,TRUNCATE')");
  expect(privileges).toContain("NOT has_schema_privilege(current_user, 'public', 'CREATE')");
  expect(privileges).toContain("pg_stat_ssl");
  expect(queries.every((sql) => /^\s*SELECT\b/.test(sql))).toBe(true);
  expect(fakeProcess.exitCode).toBeUndefined();
});

test.each(["lectura", "escritura"])("falla si PostgreSQL rechaza las condiciones del modo %s", async (mode) => {
  const { fakeProcess, sequelize, logs } = await runSmoke(mode, false);
  expect(fakeProcess.exitCode).toBe(1);
  expect(logs.error).toHaveBeenCalledTimes(1);
  expect(sequelize.close).toHaveBeenCalledTimes(1);
});

test("rechaza un modo desconocido antes de consultar PostgreSQL", async () => {
  const { queries, fakeProcess, sequelize } = await runSmoke("otro");
  expect(queries).toEqual([]);
  expect(fakeProcess.exitCode).toBe(1);
  expect(sequelize.close).toHaveBeenCalledTimes(1);
});
