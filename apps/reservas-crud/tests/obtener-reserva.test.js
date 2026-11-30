process.env.DATABASE_URL = "postgresql://usuario:clave-secreta@127.0.0.1:5432/reservas_prueba";
process.env.GATEWAY_INTERNAL_SECRET = "secreto-prueba";

const request = require("supertest");
const { Reserva } = require("../dist/models/Reserva");
const app = require("../dist/app").default;

const SECRETO = "secreto-prueba";

function instanciaReserva(overrides = {}) {
  return Reserva.build({
    id: "res-1",
    ruta_id: "ruta-1",
    pasajero_id: "usr-1",
    conductor_id: "conductor-1",
    cupos: 1,
    abordaje: "Universidad",
    descenso: "Chapinero",
    costo: "25.50",
    estado: "pendiente",
    penalizacion: "0.00",
    creado_en: new Date("2026-01-02T03:04:05.000Z"),
    actualizado_en: new Date("2026-01-03T04:05:06.000Z"),
    ...overrides
  }, { raw: true, isNewRecord: false });
}

describe("GET /reservas/:id", () => {
  let spy;

  beforeEach(() => {
    spy = jest.spyOn(Reserva, "findByPk").mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("devuelve el detalle serializado con 200", async () => {
    spy.mockResolvedValue(instanciaReserva());

    const res = await request(app)
      .get("/reservas/res-1")
      .set("x-gateway-secret", SECRETO)
      .expect(200);

    expect(res.body).toEqual({
      id: "res-1",
      ruta_id: "ruta-1",
      pasajero_id: "usr-1",
      conductor_id: "conductor-1",
      cupos: 1,
      abordaje: "Universidad",
      descenso: "Chapinero",
      costo: 25.5,
      estado: "pendiente",
      penalizacion: 0,
      creado_en: "2026-01-02T03:04:05.000Z",
      actualizado_en: "2026-01-03T04:05:06.000Z"
    });
    expect(spy).toHaveBeenCalledWith("res-1");
  });

  test("devuelve 404 cuando la reserva no existe", async () => {
    const res = await request(app)
      .get("/reservas/res-inexistente")
      .set("x-gateway-secret", SECRETO)
      .expect(404);

    expect(res.body).toEqual({
      codigo: "recurso_no_encontrado",
      mensaje: "La reserva no existe.",
      detalle: {}
    });
    expect(spy).toHaveBeenCalledWith("res-inexistente");
  });

  test("rechaza un identificador inválido antes de consultar", async () => {
    const res = await request(app)
      .get("/reservas/%20")
      .set("x-gateway-secret", SECRETO)
      .expect(400);

    expect(res.body.codigo).toBe("solicitud_invalida");
    expect(res.body.detalle.origen).toBe("params");
    expect(spy).not.toHaveBeenCalled();
  });

  test("requiere la cabecera del gateway", async () => {
    await request(app).get("/reservas/res-1").expect(401);
    expect(spy).not.toHaveBeenCalled();
  });
});
