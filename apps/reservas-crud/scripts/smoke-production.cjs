const { setTimeout: esperar } = require("node:timers/promises");
const { randomUUID } = require("node:crypto");
const { sequelize } = require("../dist/config/database");

function destino(variable) {
  try {
    const url = new URL(process.env[variable]);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error();
    }
    return new URL("/health", url);
  } catch {
    throw new Error(`Configura un origen HTTP válido en ${variable}.`);
  }
}

async function verificar(servicio, url) {
  for (let intento = 0; intento < 12; intento++) {
    try {
      const respuesta = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(5000)
      });
      await respuesta.body?.cancel();
      if (respuesta.status === 200) {
        console.log(`${servicio} /health 200.`);
        return;
      }
    } catch {
      // Una revisión con cero réplicas puede demorar en responder.
    }
    if (intento < 11) await esperar(5000);
  }
  throw new Error(`${servicio} no respondió 200 en /health.`);
}

async function main() {
  const crud = destino("SMOKE_CRUD_URL");
  const mid = destino("SMOKE_MID_URL");
  await Promise.all([verificar("CRUD", crud), verificar("MID", mid)]);
  const secreto = process.env.GATEWAY_INTERNAL_SECRET;
  if (!secreto?.trim()) throw new Error("Falta el secreto interno para el smoke.");
  const reservas = new URL("/reservas", crud);
  for (const [estado, cabecera, codigo] of [
    [401, {}, "cabecera_gateway_ausente"],
    [403, { "x-gateway-secret": randomUUID() }, "cabecera_gateway_invalida"],
    [200, { "x-gateway-secret": secreto }]
  ]) {
    const respuesta = await fetch(reservas, {
      headers: cabecera,
      redirect: "manual",
      signal: AbortSignal.timeout(5000)
    });
    const cuerpo = await respuesta.json();
    if (respuesta.status !== estado || (codigo && cuerpo?.codigo !== codigo)) {
      throw new Error(`GET /reservas no cumplió la comprobación ${estado}.`);
    }
    console.log(`CRUD GET /reservas ${estado}.`);
  }

  try {
    const modo = process.env.SMOKE_DB_MODE ?? "lectura";
    if (!["lectura", "escritura"].includes(modo)) throw new Error("Modo de smoke inválido.");
    await sequelize.query("SELECT id FROM public.reservas LIMIT 1", { logging: false });
    const permisos = modo === "escritura" ? `
        AND has_table_privilege(current_user, 'public.reservas', 'INSERT')
        AND has_table_privilege(current_user, 'public.reservas', 'UPDATE')
        AND has_table_privilege(current_user, 'public.reservas', 'DELETE')
        AND has_table_privilege(current_user, 'public.operaciones_reserva', 'SELECT')
        AND has_table_privilege(current_user, 'public.operaciones_reserva', 'INSERT')
        AND NOT has_any_column_privilege(current_user, 'public.operaciones_reserva', 'UPDATE')
        AND NOT has_table_privilege(current_user, 'public.operaciones_reserva', 'DELETE,TRUNCATE')
    ` : `
        AND NOT has_any_column_privilege(current_user, 'public.reservas', 'INSERT,UPDATE')
        AND NOT has_table_privilege(current_user, 'public.reservas', 'DELETE')
    `;
    const [filas] = await sequelize.query(`
      SELECT current_user = 'reservas_app' AND current_database() = 'reservas_db'
        AND (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid())
        AND has_table_privilege(current_user, 'public.reservas', 'SELECT')
        AND NOT has_table_privilege(current_user, 'public.reservas', 'TRUNCATE')
        ${permisos}
        AND NOT has_schema_privilege(current_user, 'public', 'CREATE') AS valido
    `, { logging: false });
    if (filas[0]?.valido !== true) throw new Error("Permisos, identidad o TLS inesperados.");
    console.log(`PostgreSQL: lectura real, TLS y permisos para modo ${modo} verificados.`);
  } finally {
    await sequelize.close();
  }
}

void main().catch(() => {
  console.error("Falló el smoke privado. Revisa la última comprobación completada.");
  process.exitCode = 1;
});
