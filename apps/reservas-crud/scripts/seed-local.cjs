const { QueryTypes, Sequelize } = require("sequelize");

const hostsLocales = new Set(["localhost", "127.0.0.1", "::1", "postgres"]);

const rutas = {
  "ruta-0001": { conductor: "usr-01", origen: "Chapinero", destino: "Universidad", costo: 4000 },
  "ruta-0002": { conductor: "usr-02", origen: "Calle 72", destino: "Universidad", costo: 3500 },
  "ruta-0003": { conductor: "usr-03", origen: "Suba", destino: "Universidad", costo: 5000 },
  "ruta-0004": { conductor: "usr-04", origen: "Chapinero", destino: "Calle 100", costo: 3000 },
  "ruta-0013": { conductor: "usr-01", origen: "Chapinero", destino: "Universidad", costo: 4000 },
  "ruta-0015": { conductor: "usr-03", origen: "Chapinero", destino: "Universidad", costo: 2500 }
};

const filas = [
  ["res-0001", "ruta-0001", "usr-05", "completada", false],
  ["res-0002", "ruta-0001", "usr-08", "completada", false],
  ["res-0003", "ruta-0001", "usr-09", "completada", false],
  ["res-0004", "ruta-0013", "usr-10", "completada", false],
  ["res-0005", "ruta-0013", "usr-11", "completada", false],
  ["res-0006", "ruta-0003", "usr-06", "completada", false],
  ["res-0007", "ruta-0015", "usr-08", "completada", false],
  ["res-0008", "ruta-0015", "usr-09", "completada", false],
  ["res-0009", "ruta-0015", "usr-12", "completada", false],
  ["res-0010", "ruta-0002", "usr-05", "completada", false],
  ["res-0011", "ruta-0002", "usr-10", "completada", false],
  ["res-0012", "ruta-0002", "usr-11", "completada", false],
  ["res-0013", "ruta-0002", "usr-06", "completada", false],
  ["res-0014", "ruta-0004", "usr-07", "completada", false],
  ["res-demo-01", "ruta-0001", "usr-09", "pendiente", false],
  ["res-demo-02", "ruta-0002", "usr-10", "pendiente", false],
  ["res-demo-03", "ruta-0003", "usr-08", "confirmada", false],
  ["res-demo-04", "ruta-0004", "usr-09", "cancelada", true]
];

function destinoSemilla(argumentos) {
  if (argumentos.length === 0) return "test";
  if (argumentos.length === 1 && argumentos[0] === "--target=development") return "development";
  throw new Error("Uso: node seed-local.cjs [--target=development].");
}

function validarDestinoDesarrollo(config) {
  const host = (config.url ? new URL(config.url).hostname : config.host ?? "")
    .replace(/^\[|\]$/g, "")
    .toLowerCase();

  if (config.database !== "reservas") {
    throw new Error('La semilla de desarrollo solo permite la base local "reservas".');
  }
  if (!hostsLocales.has(host)) {
    throw new Error(`La semilla de desarrollo no permite el host "${host || "desconocido"}".`);
  }
}

async function sembrar(argumentos = process.argv.slice(2)) {
  const destino = destinoSemilla(argumentos);
  const configuraciones = require("../config/config");
  const config = destino === "test" ? configuraciones.test : configuraciones.development;

  if (destino === "development") validarDestinoDesarrollo(config);

  const db = config.url
    ? new Sequelize(config.url, { ...config, logging: false })
    : new Sequelize({ ...config, logging: false });
  try {
    const insertadas = await db.transaction(async (transaction) => {
      let total = 0;
      for (const [id, rutaId, pasajeroId, estado, tardia] of filas) {
        const { conductor, origen, destino, costo } = rutas[rutaId];
        const nuevas = await db.query(
          `INSERT INTO "reservas"
            ("id", "ruta_id", "pasajero_id", "conductor_id", "cupos", "abordaje",
             "descenso", "costo", "estado", "penalizacion", "creado_en", "actualizado_en")
           VALUES ($id, $rutaId, $pasajeroId, $conductor, 1, $origen,
                   $destino, $costo, $estado, $penalizacion, $creado, $actualizado)
           ON CONFLICT ("id") DO NOTHING RETURNING "id"`,
          {
            bind: {
              id, rutaId, pasajeroId, conductor, origen, destino, costo, estado,
              penalizacion: tardia ? costo / 2 : 0,
              creado: "2026-11-20T11:00:00Z",
              actualizado: estado === "pendiente" ? "2026-11-20T11:00:00Z" : "2026-11-20T12:00:00Z"
            },
            transaction,
            type: QueryTypes.SELECT
          }
        );
        total += nuevas.length;
      }
      return total;
    });
    console.log(`Reservas semilla nuevas: ${insertadas} de ${filas.length}.`);
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  void sembrar().catch(() => {
    console.error("No se pudo cargar la semilla. Comprueba la conexión local y que las migraciones estén aplicadas.");
    process.exitCode = 1;
  });
}

module.exports = { destinoSemilla, validarDestinoDesarrollo };
