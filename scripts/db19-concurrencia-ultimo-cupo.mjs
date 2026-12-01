#!/usr/bin/env node

const baseUrl = process.env.DB19_BASE_URL ?? process.env.BASE_URL;
const rutaId = process.env.DB19_RUTA_ID;
const pasajeroA = process.env.DB19_PASAJERO_A;
const pasajeroB = process.env.DB19_PASAJERO_B;
const cupos = Number(process.env.DB19_CUPOS ?? "1");
const abordaje = process.env.DB19_ABORDAJE ?? "Origen";
const descenso = process.env.DB19_DESCENSO ?? "Destino";
const token = process.env.DB19_BEARER_TOKEN;
const gatewaySecret = process.env.DB19_GATEWAY_SECRET;

function uso() {
  console.error(`Uso:
  DB19_BASE_URL=https://gateway/clase \\
  DB19_RUTA_ID=<uuid/ruta> DB19_PASAJERO_A=<id> DB19_PASAJERO_B=<id> \\
  [DB19_CUPOS=1] [DB19_ABORDAJE=Origen] [DB19_DESCENSO=Destino] \\
  [DB19_BEARER_TOKEN=<jwt>] [DB19_GATEWAY_SECRET=<secret>] \\
  node scripts/db19-concurrencia-ultimo-cupo.mjs

El script envía dos POST /reservas/reservar-cupo concurrentes y exige exactamente un 201 y un 409.`);
}

for (const [nombre, valor] of Object.entries({ DB19_BASE_URL: baseUrl, DB19_RUTA_ID: rutaId, DB19_PASAJERO_A: pasajeroA, DB19_PASAJERO_B: pasajeroB })) {
  if (!valor) {
    uso();
    throw new Error(`Falta ${nombre}.`);
  }
}
if (!Number.isInteger(cupos) || cupos < 1) {
  throw new Error("DB19_CUPOS debe ser un entero positivo.");
}

const headers = { "content-type": "application/json" };
if (token) headers.authorization = `Bearer ${token}`;
if (gatewaySecret) headers["x-gateway-secret"] = gatewaySecret;

async function reservar(pasajeroId) {
  const response = await fetch(new URL("/reservas/reservar-cupo", baseUrl), {
    method: "POST",
    headers,
    body: JSON.stringify({ rutaId, pasajeroId, cupos, abordaje, descenso })
  });
  const texto = await response.text();
  let body;
  try { body = texto ? JSON.parse(texto) : undefined; } catch { body = texto; }
  return { pasajeroId, status: response.status, body };
}

const [a, b] = await Promise.all([reservar(pasajeroA), reservar(pasajeroB)]);
const statuses = [a.status, b.status].sort((x, y) => x - y);
console.log(JSON.stringify({ statuses, resultados: [a, b] }, null, 2));

if (statuses[0] !== 201 || statuses[1] !== 409) {
  throw new Error(`Resultado inesperado: se esperaba [201,409] y se obtuvo [${statuses.join(",")}].`);
}
