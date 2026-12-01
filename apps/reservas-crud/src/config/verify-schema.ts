import { readdir } from "node:fs/promises";
import path from "node:path";
import { QueryTypes } from "sequelize";
import { Reserva } from "../models/Reserva";
import { sequelize } from "./database";

async function verificarEsquema(): Promise<void> {
  try {
    const archivos = await readdir(path.resolve(__dirname, "../../migrations"));
    const migraciones = archivos.filter((archivo) => archivo.endsWith(".js"));
    const ejecutadas = await sequelize.query<{ name: string }>(
      'SELECT "name" FROM "SequelizeMeta"',
      { type: QueryTypes.SELECT, logging: false }
    );
    const nombres = new Set(ejecutadas.map(({ name }) => name));

    if (!migraciones.length || migraciones.some((nombre) => !nombres.has(nombre))) {
      throw new Error("El artefacto no contiene migraciones o hay migraciones pendientes.");
    }

    await Reserva.findOne({ logging: false });
    await sequelize.query('SELECT "id", "reserva_id", "tipo", "datos" FROM "operaciones_reserva" LIMIT 0', {
      logging: false
    });
    console.log("Migraciones aplicadas y tablas de reservas y operaciones consultables.");
  } finally {
    await sequelize.close();
  }
}

void verificarEsquema().catch(() => {
  console.error("No se pudo verificar el esquema de Reservas.");
  process.exitCode = 1;
});
