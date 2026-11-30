const express = require("express");
const { once } = require("node:events");
const { ZodError } = require("zod");
const { createGatewayClientFromEnv } = require("../dist/clients/gateway.client");
const { createReservasCrudClient } = require("../dist/clients/reservas-crud.client");

const idOperacion = "A5905F07-7868-48E9-8360-8A4EBE308649";
const datos = {
  ruta_id: "ruta-1", pasajero_id: "pasajero-1", conductor_id: "conductor-1",
  cupos: 1, abordaje: "Campus", descenso: "Parque", costo: 107.29
};
const reserva = {
  ...datos, id: "reserva-1", estado: "confirmada", penalizacion: 0,
  creado_en: "2026-11-28T12:00:00Z", actualizado_en: "2026-11-28T12:00:00Z"
};
let server, origin, requests, reply;

beforeAll(async () => {
  const gateway = express();
  gateway.use(express.json());
  gateway.post("/token", (_req, res) => res.json({ access_token: "test-access-token", expires_in: 60 }));
  gateway.use((req, res) => {
    requests.push({
      path: req.path, query: req.query, method: req.method, body: req.body,
      authorization: req.get("authorization"), internal: req.get("x-gateway-secret")
    });
    reply(req, res);
  });
  server = gateway.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve, reject) => {
  server.close((error) => error ? reject(error) : resolve());
}));

beforeEach(() => {
  requests = [];
  reply = (_req, res) => res.json(reserva);
});

function client(overrides = {}) {
  return createReservasCrudClient(createGatewayClientFromEnv({
    GATEWAY_URL: origin,
    GATEWAY_CLIENT_ID: "fixture-mid",
    GATEWAY_CLIENT_SECRET: "fixture-client-secret",
    GATEWAY_TIMEOUT_MS: "1000",
    GATEWAY_READ_RETRIES: "1",
    ...overrides
  }));
}

test("consulta por ID codificado y únicamente envía el bearer al gateway", async () => {
  await expect(client().obtenerReserva("reserva?#")).resolves.toEqual(reserva);
  expect(requests).toEqual([expect.objectContaining({
    method: "GET", path: "/reservas/reserva%3F%23", authorization: "Bearer test-access-token",
    internal: undefined
  })]);
});

test("consulta activas con los filtros y la página exactos", async () => {
  const page = { data: [reserva], pagination: { page: 1, limit: 1, total: 1, totalPages: 1 } };
  reply = (_req, res) => res.json(page);
  await expect(client().consultarActivas("pasajero-1", "ruta-1")).resolves.toEqual(page);
  expect(requests).toEqual([expect.objectContaining({
    method: "GET", path: "/reservas",
    query: { usuarioId: "pasajero-1", rutaId: "ruta-1", estado: "activa", page: "1", limit: "1" }
  })]);
});

test("distingue confirmación 201 y replay 200 con estado posterior y conserva el UUID", async () => {
  const entrada = { ...datos, idOperacion };
  const servicio = client();
  reply = (_req, res) => res.status(201).json(reserva);
  await expect(servicio.confirmarReserva(entrada)).resolves.toEqual({ status: 201, reserva });
  const actual = { ...reserva, estado: "cancelada" };
  reply = (_req, res) => res.json(actual);
  await expect(servicio.confirmarReserva(entrada)).resolves.toEqual({ status: 200, reserva: actual });
  expect(requests).toEqual(Array.from({ length: 2 }, () => expect.objectContaining({
    method: "POST", path: "/reservas/confirmadas", body: entrada
  })));
});

test.each(["cancelada", "completada"])("devuelve el estado actual %s al consultar la operación", async (estado) => {
  reply = (_req, res) => res.json({ ...reserva, estado });
  await expect(client().consultarOperacion(idOperacion)).resolves.toMatchObject({ estado });
  expect(requests).toEqual([expect.objectContaining({ method: "GET", path: `/reservas/operaciones/${idOperacion}` })]);
});

test("conserva el 404 de operación y su error sin clasificarlo como rechazo definitivo", async () => {
  reply = (_req, res) => res.status(404).json({ codigo: "operacion_no_encontrada", mensaje: "No existe." });
  await expect(client().consultarOperacion(idOperacion)).rejects.toMatchObject({
    status: 404, kind: "http", codigo: "operacion_no_encontrada", mensaje: "No existe.", detalle: undefined
  });
  expect(requests).toHaveLength(1);
});

test("envía exactamente un POST por cancelación, también en el replay explícito", async () => {
  const entrada = { idOperacion, penalizacion: 53.65 };
  const cancelada = { ...reserva, estado: "cancelada", penalizacion: 53.65 };
  reply = (_req, res) => res.json(cancelada);
  const servicio = client();
  await expect(servicio.cancelarReserva(reserva.id, entrada)).resolves.toEqual(cancelada);
  await expect(servicio.cancelarReserva(reserva.id, entrada)).resolves.toEqual(cancelada);
  expect(requests).toEqual(Array.from({ length: 2 }, () => expect.objectContaining({
    method: "POST", path: "/reservas/reserva-1/cancelaciones", body: entrada
  })));
});

test.each([
  [409, { codigo: "conflicto_idempotencia", mensaje: "UUID ya usado.", detalle: { idOperacion } }],
  [503, { codigo: "operacion_pendiente_conciliacion", mensaje: "Resultado pendiente.", detalle: { idOperacion } }],
  [503, { codigo: "dependencia_indisponible", mensaje: "Servicio no disponible." }]
])("preserva el error %i de escritura sin repetirla", async (status, body) => {
  reply = (_req, res) => res.status(status).json(body);
  await expect(client().confirmarReserva({ ...datos, idOperacion })).rejects.toMatchObject({ status, kind: "http", ...body });
  expect(requests).toHaveLength(1);
});

test.each([401, 403])("distingue error HTTP de autorización %i y no repite la escritura", async (status) => {
  reply = (_req, res) => res.sendStatus(status);
  await expect(client().cancelarReserva(reserva.id, { idOperacion, penalizacion: 1 }))
    .rejects.toMatchObject({ status, stage: "request", kind: "http" });
  expect(requests).toHaveLength(1);
});

test.each([
  ["timeout", (_req, _res) => {}],
  ["transport", (req, _res) => req.socket.destroy()]
])("distingue %s sin reenviar una escritura", async (kind, handler) => {
  reply = handler;
  await expect(client({ GATEWAY_TIMEOUT_MS: "300" }).confirmarReserva({ ...datos, idOperacion }))
    .rejects.toMatchObject({ status: 503, kind, stage: "request" });
  expect(requests).toHaveLength(1);
});

test.each([
  (c) => c.obtenerReserva("../directo"),
  (c) => c.consultarActivas("", "ruta-1"),
  (c) => c.consultarOperacion("no-uuid"),
  (c) => c.confirmarReserva({ ...datos, idOperacion, conductor_id: null }),
  (c) => c.confirmarReserva({ ...datos, idOperacion, costo: 1.234 }),
  (c) => c.cancelarReserva("reserva-1", { idOperacion, penalizacion: -1 })
])("rechaza entradas inválidas antes de enviar solicitudes", async (invoke) => {
  await expect(invoke(client())).rejects.toBeInstanceOf(ZodError);
  expect(requests).toHaveLength(0);
});

test.each([
  { conductor_id: null }, { conductor_id: undefined }, { estado: "activa" },
  { costo: "10.00" }, { penalizacion: 1.234 }, { creado_en: "inválida" }
])("rechaza una Reserva incompatible: %p", async (fields) => {
  reply = (_req, res) => res.json({ ...reserva, ...fields });
  await expect(client().obtenerReserva(reserva.id)).rejects.toMatchObject({
    status: 502, kind: "incompatible", codigo: "respuesta_dependencia_incompatible"
  });
});

test("rechaza paginación incompatible y códigos exitosos ajenos al contrato", async () => {
  reply = (_req, res) => res.json({ data: [], pagination: { page: 1, limit: 2, total: 0, totalPages: 0 } });
  await expect(client().consultarActivas("pasajero-1", "ruta-1")).rejects.toMatchObject({ status: 502 });
  reply = (_req, res) => res.status(202).json(reserva);
  await expect(client().confirmarReserva({ ...datos, idOperacion })).rejects.toMatchObject({ status: 502 });
});

test("no redirige una escritura a otra ruta ni acepta una URL directa de fallback", async () => {
  reply = (_req, res) => res.redirect(307, `${origin}/directo`);
  await expect(client().confirmarReserva({ ...datos, idOperacion })).rejects.toMatchObject({ status: 503 });
  expect(requests.map(({ path }) => path)).toEqual(["/reservas/confirmadas"]);
  expect(() => client({ GATEWAY_URL: "", CRUD_URL: origin })).toThrow("GATEWAY_URL");
});
