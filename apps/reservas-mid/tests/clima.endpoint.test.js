const { createServer } = require("node:http");
const { once } = require("node:events");
const request = require("supertest");
const { createApp } = require("../dist/app");
const { crearConsultaClimaDesdeEntorno } = require("../dist/services/clima.service");

const salida = "2026-11-23T22:35:00-05:00";
const hora = "2026-11-24T03:00:00.000Z";
const seconds = Date.parse(hora) / 1000;
const reserva = {
  id: "reserva-1", ruta_id: "ruta-1", pasajero_id: "persona-1", conductor_id: "persona-2",
  cupos: 1, abordaje: "Universidad", descenso: "Parque", costo: 4000, penalizacion: 0,
  estado: "confirmada", creado_en: "2026-11-20T00:00:00Z", actualizado_en: "2026-11-20T00:00:00Z"
};
const coordinates = [-74.0645, 4.6486];
const origen = { nombre: "Campus", punto: { type: "Point", coordinates } };
const destino = { nombre: "Parque", punto: { type: "Point", coordinates: [-74.1, 4.7] } };
const ruta = {
  id: "ruta-1", conductorId: "persona-2", origen, destino,
  trazado: { type: "LineString", coordinates: [coordinates, destino.punto.coordinates] },
  salida, cuposTotales: 4, cuposDisponibles: 2, precioTotal: 8000, estado: "abierta"
};
const secretoInterno = "fixture-ingress-secret";
let gateway, proveedor, requests, weatherCalls, respondReserva, respondRuta, respondWeather, app, clock;
let previousSecret;

function json(res, data, status = 200) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

function weatherPayload(temperature = [15, 18.5, 22]) {
  return {
    hourly_units: { temperature_2m: "\u00b0C", precipitation_probability: "%" },
    hourly: {
      time: [seconds - 3600, seconds, seconds + 3600],
      temperature_2m: temperature,
      precipitation_probability: [0, 75, 90],
      weather_code: [0, 63, 97]
    }
  };
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

beforeAll(async () => {
  gateway = createServer((req, res) => {
    if (req.url === "/token") {
      json(res, { access_token: "fixture-access-token", expires_in: 60 });
      return;
    }
    requests.push({ method: req.method, path: req.url, headers: req.headers });
    if (req.url.startsWith("/reservas/")) respondReserva(req, res);
    else if (req.url.startsWith("/rutas/")) respondRuta(req, res);
    else json(res, {}, 404);
  });
  proveedor = createServer((req, res) => {
    weatherCalls.push({ url: req.url, method: req.method, headers: req.headers });
    respondWeather(req, res);
  });
  await Promise.all([listen(gateway), listen(proveedor)]);
});

beforeEach(() => {
  previousSecret = process.env.GATEWAY_INTERNAL_SECRET;
  process.env.GATEWAY_INTERNAL_SECRET = secretoInterno;
  clock = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-23T18:00:00Z"));
  requests = [];
  weatherCalls = [];
  respondReserva = (_req, res) => json(res, reserva);
  respondRuta = (_req, res) => json(res, ruta);
  respondWeather = (_req, res) => json(res, weatherPayload());
  app = createApp(crearConsultaClimaDesdeEntorno({
    GATEWAY_URL: `http://127.0.0.1:${gateway.address().port}`,
    GATEWAY_CLIENT_ID: "fixture-mid",
    GATEWAY_CLIENT_SECRET: "fixture-client-secret",
    GATEWAY_READ_RETRIES: "0",
    OPEN_METEO_BASE_URL: `http://127.0.0.1:${proveedor.address().port}`,
    OPEN_METEO_TIMEOUT_MS: "100",
    OPEN_METEO_MAX_RETRIES: "0"
  }));
});

afterEach(() => {
  clock.mockRestore();
  if (previousSecret === undefined) delete process.env.GATEWAY_INTERNAL_SECRET;
  else process.env.GATEWAY_INTERNAL_SECRET = previousSecret;
});

afterAll(async () => {
  await Promise.all([gateway, proveedor].map((server) => new Promise((resolve) => server.close(resolve))));
});

const get = (path = "/reservas/reserva-1/clima") =>
  request(app).get(path).set("x-gateway-secret", secretoInterno);

test("selecciona la hora del origen tras el cambio de fecha UTC y conserva la salida local", async () => {
  const res = await get().expect(200);
  expect(res.body).toEqual({
    disponible: true, reservaId: reserva.id, salida, fechaHoraPronostico: hora,
    temperatura: 18.5, probabilidadPrecipitacion: 75, codigoMeteorologico: 63,
    condicion: "Lluvia moderada"
  });
  expect(requests.map(({ method, path }) => [method, path])).toEqual([
    ["GET", "/reservas/reserva-1"], ["GET", "/rutas/ruta-1"]
  ]);
  for (const { headers } of requests) {
    expect(headers.authorization).toBe("Bearer fixture-access-token");
    expect(headers["x-gateway-secret"]).toBeUndefined();
  }
  expect(weatherCalls).toHaveLength(1);
  const weather = weatherCalls[0];
  expect(weather.method).toBe("GET");
  expect(weather.headers.authorization).toBeUndefined();
  expect(weather.headers["x-gateway-secret"]).toBeUndefined();
  const url = new URL(weather.url, "http://127.0.0.1");
  expect(url.pathname).toBe("/v1/forecast");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    latitude: String(coordinates[1]), longitude: String(coordinates[0]),
    timezone: "GMT", timeformat: "unixtime", forecast_days: "2",
    hourly: "temperature_2m,precipitation_probability,weather_code"
  });
});

test.each([
  ["sin_datos", (_req, res) => json(res, weatherPayload([15, null, 22]))],
  ["respuesta_invalida", (_req, res) => res.end("{")],
  ["proveedor_no_disponible", (_req, res) => json(res, {}, 503)],
  ["timeout", () => {}]
])("degrada %s a 200 sin adjuntar valores meteorológicos", async (motivo, responder) => {
  respondWeather = responder;
  const res = await get().expect(200);
  expect(res.body).toEqual({ disponible: false, reservaId: reserva.id, salida, motivo, mensaje: expect.any(String) });
  expect(weatherCalls).toHaveLength(1);
});

test.each([
  ["reserva", 404, "reserva_no_encontrada", 1],
  ["ruta", 404, "ruta_no_encontrada", 2],
  ["reserva", 503, "servicio_no_disponible", 1],
  ["ruta", 503, "servicio_no_disponible", 2]
])("propaga el estado de %s %i sin consultar el pronóstico", async (dependency, status, codigo, count) => {
  const responder = (_req, res) => json(res, { codigo, mensaje: "Dependencia simulada." }, status);
  if (dependency === "reserva") respondReserva = responder;
  else respondRuta = responder;
  const res = await get().expect(status);
  expect(res.body).toMatchObject({ codigo });
  expect(res.body.disponible).toBeUndefined();
  expect(requests).toHaveLength(count);
  expect(weatherCalls).toHaveLength(0);
});

test.each([
  ["reserva", { ...reserva, conductor_id: null }, 1],
  ["reserva", { ...reserva, conductor_id: undefined }, 1],
  ["ruta", { ...ruta, salida: "2026-11-23T22:35:00" }, 2],
  ["ruta", { ...ruta, origen: { ...origen, punto: { type: "Point", coordinates: [4, -120] } } }, 2]
])("rechaza una respuesta incompatible de %s sin consultar Open-Meteo", async (dependency, body, count) => {
  const responder = (_req, res) => json(res, body);
  if (dependency === "reserva") respondReserva = responder;
  else respondRuta = responder;
  const res = await get().expect(502);
  expect(res.body.codigo).toBe("respuesta_dependencia_incompatible");
  expect(requests).toHaveLength(count);
  expect(weatherCalls).toHaveLength(0);
});

test.each(["a%2Fb", "%ZZ"])("rechaza el identificador inválido %s antes de llamar al gateway", async (id) => {
  const res = await get(`/reservas/${id}/clima`).expect(400);
  expect(res.body.codigo).toBe("solicitud_invalida");
  expect(requests).toHaveLength(0);
  expect(weatherCalls).toHaveLength(0);
});

test("la ruta exige la cabecera interna", async () => {
  await request(app).get("/reservas/reserva-1/clima").expect(401);
  expect(requests).toHaveLength(0);
  expect(weatherCalls).toHaveLength(0);
});

test("un error inesperado se informa como 500 sanitizado", async () => {
  app = createApp(async () => { throw new Error("detalle interno de prueba"); });
  const res = await get().expect(500);
  expect(res.body).toEqual({ codigo: "error_interno", mensaje: "Ocurrió un error interno en el servicio." });
});
