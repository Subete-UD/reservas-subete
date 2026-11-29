const { setTimeout: esperar } = require("node:timers/promises");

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
}

void main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
