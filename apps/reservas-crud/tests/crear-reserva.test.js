process.env.DATABASE_URL = "postgresql://usuario:clave-secreta@127.0.0.1:5432/reservas_prueba";
process.env.GATEWAY_INTERNAL_SECRET = "secreto-prueba";

const request = require("supertest");
const { Reserva } = require("../dist/models/Reserva");
const app = require("../dist/app").default;

const SECRETO = "secreto-prueba";
const cuerpo = {
  ruta_id: "ruta-1",
  pasajero_id: "usr-1",
  conductor_id: "usr-2",
  cupos: 1,
  abordaje: "Universidad",
  descenso: "Chapinero",
  costo: 25.5
};

function instanciaReserva(overrides = {}) {
  return Reserva.build({
    id: "res-1",
    ...cuerpo,
    estado: "pendiente",
    penalizacion: "0.00",
    creado_en: new Date("2026-01-02T03:04:05.000Z"),
    actualizado_en: new Date("2026-01-02T03:04:05.000Z"),
    ...overrides
  }, { raw: true, isNewRecord: false });
}

describe("POST /reservas", () => {
  let spy;

  beforeEach(() => {
    spy = jest.spyOn(Reserva, "create").mockResolvedValue(instanciaReserva());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("crea una reserva pendiente y devuelve 201", async () => {
    const res = await request(app)
      .post("/reservas")
      .set("x-gateway-secret", SECRETO)
      .send(cuerpo)
      .expect(201);

    expect(res.body.conductor_id).toBe("usr-2");
    expect(res.body.estado).toBe("pendiente");
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      id: expect.any(String),
      ...cuerpo,
      estado: "pendiente"
    }));
  });

  test("rechaza conductor_id ausente antes de persistir", async () => {
    const res = await request(app)
      .post("/reservas")
      .set("x-gateway-secret", SECRETO)
      .send({ ...cuerpo, conductor_id: undefined })
      .expect(400);

    expect(res.body.codigo).toBe("solicitud_invalida");
    expect(res.body.detalle.origen).toBe("body");
    expect(spy).not.toHaveBeenCalled();
  });

  test("devuelve 409 para una reserva activa duplicada", async () => {
    spy.mockRejectedValue(Object.assign(new Error("duplicate"), { code: "23505" }));

    const res = await request(app)
      .post("/reservas")
      .set("x-gateway-secret", SECRETO)
      .send(cuerpo)
      .expect(409);

    expect(res.body.codigo).toBe("reserva_activa_duplicada");
  });
});
