process.env.DATABASE_URL = "postgresql://usuario:clave-secreta@127.0.0.1:5432/reservas_prueba";
process.env.GATEWAY_INTERNAL_SECRET = "secreto-prueba";

const request = require("supertest");
const { Reserva } = require("../dist/models/Reserva");
const app = require("../dist/app").default;

const SECRETO = "secreto-prueba";

function instanciaReserva(estado = "pendiente") {
  const reserva = Reserva.build({
    id: "res-1",
    ruta_id: "ruta-1",
    pasajero_id: "usr-1",
    conductor_id: "usr-2",
    cupos: 1,
    abordaje: "Universidad",
    descenso: "Chapinero",
    costo: "25.50",
    estado,
    penalizacion: "0.00",
    creado_en: new Date("2026-01-02T03:04:05.000Z"),
    actualizado_en: new Date("2026-01-03T04:05:06.000Z")
  }, { raw: true, isNewRecord: false });
  jest.spyOn(reserva, "update").mockImplementation(async (cambio) => {
    reserva.set(cambio);
    return reserva;
  });
  return reserva;
}

describe("PATCH /reservas/:id/estado", () => {
  let spy;

  afterEach(() => jest.restoreAllMocks());

  test.each([
    ["pendiente", "confirmada"],
    ["confirmada", "completada"]
  ])("aplica %s -> %s", async (actual, nuevo) => {
    const reserva = instanciaReserva(actual);
    spy = jest.spyOn(Reserva, "findByPk").mockResolvedValue(reserva);
    const escribir = jest.spyOn(Reserva, "update").mockResolvedValue([1, [instanciaReserva(nuevo)]]);

    const res = await request(app)
      .patch("/reservas/res-1/estado")
      .set("x-gateway-secret", SECRETO)
      .send({ estado: nuevo })
      .expect(200);

    expect(res.body.estado).toBe(nuevo);
    expect(escribir).toHaveBeenCalledWith(
      { estado: nuevo }, { where: { id: "res-1", estado: actual }, returning: true }
    );
    expect(spy).toHaveBeenCalledWith("res-1");
  });

  test("rechaza cancelación desde el CRUD", async () => {
    const reserva = instanciaReserva("pendiente");
    jest.spyOn(Reserva, "findByPk").mockResolvedValue(reserva);

    const res = await request(app)
      .patch("/reservas/res-1/estado")
      .set("x-gateway-secret", SECRETO)
      .send({ estado: "cancelada" })
      .expect(409);

    expect(res.body.codigo).toBe("cancelacion_requiere_mid");
    expect(reserva.update).not.toHaveBeenCalled();
  });

  test("rechaza una transición inválida", async () => {
    const reserva = instanciaReserva("completada");
    jest.spyOn(Reserva, "findByPk").mockResolvedValue(reserva);

    const res = await request(app)
      .patch("/reservas/res-1/estado")
      .set("x-gateway-secret", SECRETO)
      .send({ estado: "confirmada" })
      .expect(409);

    expect(res.body.codigo).toBe("transicion_estado_invalida");
    expect(reserva.update).not.toHaveBeenCalled();
  });

  test("devuelve 404 si la reserva no existe", async () => {
    jest.spyOn(Reserva, "findByPk").mockResolvedValue(null);

    const res = await request(app)
      .patch("/reservas/res-inexistente/estado")
      .set("x-gateway-secret", SECRETO)
      .send({ estado: "confirmada" })
      .expect(404);

    expect(res.body.codigo).toBe("recurso_no_encontrado");
  });
});
